// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors/app-error";

const {
  publicReadLimitMock,
  publicMutationLimitMock,
  previewMock,
  ingestMock,
  getDetailMock,
} = vi.hoisted(() => ({
  publicReadLimitMock: vi.fn(),
  publicMutationLimitMock: vi.fn(),
  previewMock: vi.fn(),
  ingestMock: vi.fn(),
  getDetailMock: vi.fn(),
}));

vi.mock("@/lib/api/rate-limit", () => ({
  enforcePublicReadRateLimit: publicReadLimitMock,
  enforcePublicMutationRateLimit: publicMutationLimitMock,
}));

vi.mock("@/lib/research/papers", () => ({
  previewExternalPaperReadOnly: previewMock,
  resolveAndIngestExternalPaper: ingestMock,
  getPublicPaperDetailById: getDetailMock,
}));

import {
  GET as getExternalApi,
  POST as postExternalApi,
} from "@/app/api/v1/papers/external/[provider]/[...externalId]/route";
import { assertSameOriginPostRequest } from "@/lib/api/same-origin";
import type { PaperIdentityDb } from "@/infrastructure/database/paper-identity.repository";
import type { ResearchProviderAdapter } from "@/infrastructure/providers/provider.interface";
import { previewExternalPaperReadOnly } from "@/lib/research/papers/paper-ingestion.service";

function makeContext(provider: string, externalId: string[]) {
  return {
    params: Promise.resolve({ provider, externalId }),
  };
}

describe("Phase 2.4D Gate 1A: Strict Same-Origin Validation & Read-Only GET Ingestion Guard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_APP_URL = "https://knowvia.app";
    publicReadLimitMock.mockResolvedValue(undefined);
    publicMutationLimitMock.mockResolvedValue(undefined);
  });

  it("validates Origin strictly against configured NEXT_PUBLIC_APP_URL and ignores spoofed Host/X-Forwarded-Host", () => {
    const validOriginReq = new NextRequest(
      "https://evil.example/api/v1/papers/external/OPENALEX/W1",
      {
        method: "POST",
        headers: {
          origin: "https://knowvia.app",
          host: "evil.example",
          "x-forwarded-host": "attacker.example",
        },
      },
    );
    expect(assertSameOriginPostRequest(validOriginReq)).toEqual({
      expectedOrigin: "https://knowvia.app",
      validatedBy: "origin",
    });

    const spoofedHostCrossOriginReq = new NextRequest(
      "https://knowvia.app/api/v1/papers/external/OPENALEX/W1",
      {
        method: "POST",
        headers: {
          origin: "https://attacker.example",
          host: "knowvia.app",
          "x-forwarded-host": "knowvia.app",
        },
      },
    );
    expect(() => assertSameOriginPostRequest(spoofedHostCrossOriginReq)).toThrowError(
      AppError,
    );
    try {
      assertSameOriginPostRequest(spoofedHostCrossOriginReq);
    } catch (err) {
      expect((err as AppError).statusCode).toBe(403);
    }

    const nullOriginReq = new NextRequest(
      "https://knowvia.app/api/v1/papers/external/OPENALEX/W1",
      {
        method: "POST",
        headers: { origin: "null" },
      },
    );
    expect(() => assertSameOriginPostRequest(nullOriginReq)).toThrowError(
      expect.objectContaining({ statusCode: 403 }),
    );
  });

  it("handles missing Origin with Referer fallback and fails closed when BOTH headers are missing", () => {
    const validRefererReq = new NextRequest(
      "https://knowvia.app/api/v1/papers/external/OPENALEX/W1",
      {
        method: "POST",
        headers: { referer: "https://knowvia.app/id/papers/external/OPENALEX/W1" },
      },
    );
    expect(assertSameOriginPostRequest(validRefererReq)).toEqual({
      expectedOrigin: "https://knowvia.app",
      validatedBy: "referer",
    });

    const badRefererReq = new NextRequest(
      "https://knowvia.app/api/v1/papers/external/OPENALEX/W1",
      {
        method: "POST",
        headers: { referer: "https://evil.example/phish" },
      },
    );
    expect(() => assertSameOriginPostRequest(badRefererReq)).toThrowError(
      expect.objectContaining({ statusCode: 403 }),
    );

    const noHeadersReq = new NextRequest(
      "https://knowvia.app/api/v1/papers/external/OPENALEX/W1",
      { method: "POST" },
    );
    expect(() => assertSameOriginPostRequest(noHeadersReq)).toThrowError(
      expect.objectContaining({ statusCode: 403 }),
    );
  });

  it("ensures GET route and previewExternalPaperReadOnly perform zero database writes", async () => {
    const createSpy = vi.fn();
    const updateSpy = vi.fn();
    const readOnlyDb = {
      paperExternalId: {
        findUnique: vi.fn().mockResolvedValue(null),
      },
      paper: {
        findUnique: createSpy,
        create: createSpy,
        update: updateSpy,
      },
    } as unknown as PaperIdentityDb;

    const adapter: ResearchProviderAdapter = {
      provider: "OPENALEX",
      role: "PRIMARY_DISCOVERY",
      displayName: "OpenAlex",
      searchPapers: vi.fn(),
      fetchPaperByExternalId: vi.fn().mockResolvedValue({
        provider: "OPENALEX",
        externalId: "W990001001",
        sourceUrl: "https://openalex.org/W990001001",
        retrievedAt: "2026-12-16T00:00:00.000Z",
        title: "Read-Only Preview Test",
        abstract: null,
        doi: "10.1000/readonly",
        publicationYear: 2025,
        publicationDate: null,
        publisher: null,
        journalName: null,
        paperType: null,
        language: "en",
        citationCount: 0,
        openAccess: {
          isOpenAccess: null,
          status: null,
          license: null,
          pdfUrl: null,
        },
        landingPageUrl: null,
        authors: [],
        topics: [],
        rawPayloadSummary: undefined,
      }),
    };

    const actualService = await vi.importActual<
      typeof import("@/lib/research/papers/paper-ingestion.service")
    >("@/lib/research/papers/paper-ingestion.service");

    const previewRes = await actualService.previewExternalPaperReadOnly(
      "OPENALEX",
      "W990001001",
      {
        db: readOnlyDb,
        primaryProvider: adapter,
      },
    );

    expect(previewRes.status).toBe("EXTERNAL_PREVIEW");
    expect(previewRes.paperId).toBeNull();
    expect(createSpy).not.toHaveBeenCalled();
    expect(updateSpy).not.toHaveBeenCalled();

    // API GET invokes read-only preview, never ingestion
    previewMock.mockResolvedValueOnce(previewRes);
    const getRes = await getExternalApi(
      new NextRequest("https://knowvia.app/api/v1/papers/external/OPENALEX/W990001001"),
      makeContext("OPENALEX", ["W990001001"]),
    );
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(previewMock).toHaveBeenCalledTimes(1);
    expect(ingestMock).not.toHaveBeenCalled();
  });

  it("enforces same-origin BEFORE rate limiting and executes idempotent POST ingestion", async () => {
    // Non-browser POST missing both Origin and Referer fails 403 without even touching rateLimiter or ingest
    const nonBrowserPost = new NextRequest(
      "https://knowvia.app/api/v1/papers/external/OPENALEX/W100",
      { method: "POST" },
    );
    const blockedRes = await postExternalApi(
      nonBrowserPost,
      makeContext("OPENALEX", ["W100"]),
    );
    expect(blockedRes.status).toBe(403);
    expect(publicMutationLimitMock).not.toHaveBeenCalled();
    expect(ingestMock).not.toHaveBeenCalled();

    // Rate limiting works independently when origin succeeds
    publicMutationLimitMock.mockRejectedValueOnce(
      new AppError("RATE_LIMITED", "Too many requests", { statusCode: 429 }),
    );
    const rateLimitedPost = new NextRequest(
      "https://knowvia.app/api/v1/papers/external/OPENALEX/W100",
      {
        method: "POST",
        headers: { origin: "https://knowvia.app" },
      },
    );
    const rlRes = await postExternalApi(
      rateLimitedPost,
      makeContext("OPENALEX", ["W100"]),
    );
    expect(rlRes.status).toBe(429);
    expect(ingestMock).not.toHaveBeenCalled();

    // Created -> 201, Repeated Reused -> 200
    ingestMock.mockResolvedValueOnce({
      status: "READY",
      action: "CREATED",
      paperId: "50000000-0000-4000-8000-000000000099",
      provider: "OPENALEX",
      externalId: "W100",
    });
    getDetailMock.mockResolvedValueOnce({
      id: "50000000-0000-4000-8000-000000000099",
      title: "Ingested Paper",
    });
    const createdRes = await postExternalApi(
      new NextRequest(
        "https://knowvia.app/api/v1/papers/external/OPENALEX/W100",
        {
          method: "POST",
          headers: { origin: "https://knowvia.app", "content-type": "application/json" },
          body: "{}",
        },
      ),
      makeContext("OPENALEX", ["W100"]),
    );
    expect(createdRes.status).toBe(201);

    ingestMock.mockResolvedValueOnce({
      status: "READY",
      action: "REUSED",
      paperId: "50000000-0000-4000-8000-000000000099",
      provider: "OPENALEX",
      externalId: "W100",
    });
    getDetailMock.mockResolvedValueOnce({
      id: "50000000-0000-4000-8000-000000000099",
      title: "Ingested Paper",
    });
    const reusedRes = await postExternalApi(
      new NextRequest(
        "https://knowvia.app/api/v1/papers/external/OPENALEX/W100",
        {
          method: "POST",
          headers: { origin: "https://knowvia.app" },
        },
      ),
      makeContext("OPENALEX", ["W100"]),
    );
    expect(reusedRes.status).toBe(200);
    expect(previewExternalPaperReadOnly).toBeDefined();
  });
});
