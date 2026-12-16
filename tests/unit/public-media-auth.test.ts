// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  MAX_PUBLIC_MEDIA_BYTES,
  PUBLIC_MEDIA_CACHE_CONTROL,
  PUBLIC_MEDIA_READ_TIMEOUT_MS,
  detectVerifiedRasterMime,
  loadAuthorizedPublicMedia,
  normalizeAndValidateMediaRequestSegments,
  type PublicMediaAuthDb,
} from "@/lib/research/media/public-media.service";

const VALID_PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const VALID_JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const VALID_WEBP_BYTES = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);

const { rateLimitMock, loadMediaMock } = vi.hoisted(() => ({
  rateLimitMock: vi.fn(),
  loadMediaMock: vi.fn(),
}));

vi.mock("@/lib/api/rate-limit", () => ({
  enforcePublicReadRateLimit: rateLimitMock,
}));

vi.mock("@/lib/research/media/public-media.service", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/lib/research/media/public-media.service")
  >();
  return {
    ...actual,
    loadAuthorizedPublicMedia: loadMediaMock,
  };
});

import {
  GET as getPublicMediaRoute,
  HEAD as headPublicMediaRoute,
} from "@/app/media/[...key]/route";

describe("Phase 2.4D Gate 2A/2B: Public Media Authorization & Cache Revocation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rateLimitMock.mockResolvedValue(undefined);
  });

  it("rejects traversal paths and unsupported non-raster formats (SVG, HTML, JS, PDF)", () => {
    expect(() =>
      normalizeAndValidateMediaRequestSegments(["..", "secret.png"]),
    ).toThrowError(AppError);
    expect(() =>
      normalizeAndValidateMediaRequestSegments(["%2e%2e", "secret.png"]),
    ).toThrowError(AppError);
    expect(() =>
      normalizeAndValidateMediaRequestSegments(["deep-dives", "vector.svg"]),
    ).toThrowError(expect.objectContaining({ statusCode: 415 }));
    expect(() =>
      normalizeAndValidateMediaRequestSegments(["deep-dives", "page.html"]),
    ).toThrowError(expect.objectContaining({ statusCode: 415 }));
    expect(() =>
      normalizeAndValidateMediaRequestSegments(["deep-dives", "doc.pdf"]),
    ).toThrowError(expect.objectContaining({ statusCode: 415 }));

    expect(
      normalizeAndValidateMediaRequestSegments([
        "knowvia-media",
        "deep-dives",
        "cover.webp",
      ]),
    ).toEqual({
      bareKey: "deep-dives/cover.webp",
      prefixedKey: "knowvia-media/deep-dives/cover.webp",
      expectedMime: "image/webp",
    });
  });

  it("validates exact magic bytes matching JPEG, PNG, and WebP and rejects spoofed extensions", async () => {
    expect(detectVerifiedRasterMime(VALID_JPEG_BYTES)).toBe("image/jpeg");
    expect(detectVerifiedRasterMime(VALID_PNG_BYTES)).toBe("image/png");
    expect(detectVerifiedRasterMime(VALID_WEBP_BYTES)).toBe("image/webp");
    expect(
      detectVerifiedRasterMime(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'></svg>")),
    ).toBeNull();
    expect(detectVerifiedRasterMime(Buffer.from("%PDF-1.7"))).toBeNull();

    const actualService = await vi.importActual<
      typeof import("@/lib/research/media/public-media.service")
    >("@/lib/research/media/public-media.service");

    const authorizedDb: PublicMediaAuthDb = {
      $queryRaw: vi.fn().mockResolvedValue([{ is_authorized: true }]),
    };
    const spoofedStorage = {
      getObjectBuffer: vi
        .fn()
        .mockResolvedValue(Buffer.from("<svg><script>alert(1)</script></svg>")),
    };

    await expect(
      actualService.loadAuthorizedPublicMedia(["deep-dives", "diagram.png"], {
        db: authorizedDb,
        storage: spoofedStorage,
      }),
    ).rejects.toMatchObject({ statusCode: 415 });
  });

  it("denies unpublished/orphaned keys (404), fails closed on DB error (503), and enforces bucket/size/timeout", async () => {
    const actualService = await vi.importActual<
      typeof import("@/lib/research/media/public-media.service")
    >("@/lib/research/media/public-media.service");

    const storageSpy = vi.fn().mockResolvedValue(VALID_PNG_BYTES);

    // 1. Draft / unpublished / orphaned asset -> 404 before S3 is even called
    const deniedDb: PublicMediaAuthDb = {
      $queryRaw: vi.fn().mockResolvedValue([{ is_authorized: false }]),
    };
    await expect(
      actualService.loadAuthorizedPublicMedia(["deep-dives", "draft.png"], {
        db: deniedDb,
        storage: { getObjectBuffer: storageSpy },
      }),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(storageSpy).not.toHaveBeenCalled();

    // 2. Database error -> fail closed 503
    const failingDb: PublicMediaAuthDb = {
      $queryRaw: vi.fn().mockRejectedValue(new Error("DB connection lost")),
    };
    await expect(
      actualService.loadAuthorizedPublicMedia(["deep-dives", "cover.png"], {
        db: failingDb,
        storage: { getObjectBuffer: storageSpy },
      }),
    ).rejects.toMatchObject({ statusCode: 503 });
    expect(storageSpy).not.toHaveBeenCalled();

    // 3. Published asset -> reads strictly from bucket "media" with 10 MiB limit and 5s timeout
    const okDb: PublicMediaAuthDb = {
      $queryRaw: vi.fn().mockResolvedValue([{ is_authorized: true }]),
    };
    const okRes = await actualService.loadAuthorizedPublicMedia(
      ["deep-dives", "cover.png"],
      {
        db: okDb,
        storage: { getObjectBuffer: storageSpy },
      },
    );
    expect(okRes.contentType).toBe("image/png");
    expect(storageSpy).toHaveBeenCalledWith({
      bucket: "media",
      storageKey: "deep-dives/cover.png",
      maxBytes: MAX_PUBLIC_MEDIA_BYTES,
      timeoutMs: PUBLIC_MEDIA_READ_TIMEOUT_MS,
    });

    // 4. Subsequent request after Deep Dive unpublished immediately denies access at origin
    const unpublishedDb: PublicMediaAuthDb = {
      $queryRaw: vi.fn().mockResolvedValue([{ is_authorized: false }]),
    };
    await expect(
      actualService.loadAuthorizedPublicMedia(["deep-dives", "cover.png"], {
        db: unpublishedDb,
        storage: { getObjectBuffer: storageSpy },
      }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it("route handler returns security headers on GET and HEAD and short cache TTL", async () => {
    loadMediaMock.mockResolvedValue({
      buffer: VALID_WEBP_BYTES,
      contentType: "image/webp",
      byteLength: VALID_WEBP_BYTES.byteLength,
      normalizedKey: "deep-dives/cover.webp",
    });

    const getRes = await getPublicMediaRoute(
      new NextRequest("http://localhost:3000/media/deep-dives/cover.webp"),
      { params: Promise.resolve({ key: ["deep-dives", "cover.webp"] }) },
    );
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get("content-type")).toBe("image/webp");
    expect(getRes.headers.get("cache-control")).toBe(PUBLIC_MEDIA_CACHE_CONTROL);
    expect(getRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(getRes.headers.get("content-security-policy")).toBe(
      "default-src 'none'",
    );

    const headRes = await headPublicMediaRoute(
      new NextRequest("http://localhost:3000/media/deep-dives/cover.webp", {
        method: "HEAD",
      }),
      { params: Promise.resolve({ key: ["deep-dives", "cover.webp"] }) },
    );
    expect(headRes.status).toBe(200);
    expect(headRes.headers.get("content-length")).toBe(
      String(VALID_WEBP_BYTES.byteLength),
    );
    expect(loadAuthorizedPublicMedia).toBeDefined();
  });
});
