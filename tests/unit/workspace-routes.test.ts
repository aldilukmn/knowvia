// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors/app-error";

const { requireAuthMock, consumeRateLimitMock, serviceMock } = vi.hoisted(
  () => ({
    requireAuthMock: vi.fn(),
    consumeRateLimitMock: vi.fn(),
    serviceMock: {
      getWorkspaceSummary: vi.fn(),
      getTargetState: vi.fn(),
      listBookmarks: vi.fn(),
      addBookmark: vi.fn(),
      removeBookmarkByTarget: vi.fn(),
      removeBookmarkById: vi.fn(),
      listCollections: vi.fn(),
      createCollection: vi.fn(),
      getCollectionDetail: vi.fn(),
      updateCollection: vi.fn(),
      deleteCollection: vi.fn(),
      addPaperToCollection: vi.fn(),
      removePaperFromCollection: vi.fn(),
      listNotes: vi.fn(),
      createNote: vi.fn(),
      updateNote: vi.fn(),
      deleteNote: vi.fn(),
      listReadingHistory: vi.fn(),
      recordReadingHistory: vi.fn(),
      deleteReadingHistoryItem: vi.fn(),
      clearAllReadingHistory: vi.fn(),
      listUserUploadedFiles: vi.fn(),
    },
  }),
);

vi.mock("@/config/env", () => ({
  getServerEnv: () => ({
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL ?? "https://knowvia.app",
    NODE_ENV: "test",
  }),
  getClientEnv: () => ({
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL ?? "https://knowvia.app",
  }),
}));

vi.mock("@/lib/auth/rbac", () => ({
  requireAuth: requireAuthMock,
}));

vi.mock("@/infrastructure/cache/rate-limiter", () => ({
  rateLimiter: {
    consume: consumeRateLimitMock,
  },
}));

vi.mock("@/lib/research/workspace/workspace.service", () => ({
  WorkspaceService: function MockWorkspaceService() {
    return serviceMock;
  },
}));

import robots from "@/app/robots";
import { GET as getSummary } from "@/app/api/v1/workspace/summary/route";
import { GET as getTargetState } from "@/app/api/v1/workspace/target-state/route";
import {
  DELETE as deleteBookmarkTarget,
  GET as listBookmarks,
  POST as postBookmark,
} from "@/app/api/v1/workspace/bookmarks/route";
import { DELETE as deleteBookmarkId } from "@/app/api/v1/workspace/bookmarks/[id]/route";
import {
  GET as listCollections,
  POST as postCollection,
} from "@/app/api/v1/workspace/collections/route";
import {
  DELETE as deleteCollection,
  GET as getCollectionDetail,
  PATCH as patchCollection,
} from "@/app/api/v1/workspace/collections/[id]/route";
import { POST as postCollectionItem } from "@/app/api/v1/workspace/collections/[id]/items/route";
import { DELETE as deleteCollectionItem } from "@/app/api/v1/workspace/collections/[id]/items/[paperId]/route";
import {
  GET as listNotes,
  POST as postNote,
} from "@/app/api/v1/workspace/notes/route";
import {
  DELETE as deleteNote,
  PATCH as patchNote,
} from "@/app/api/v1/workspace/notes/[id]/route";
import {
  DELETE as clearHistory,
  GET as listHistory,
  POST as postHistory,
} from "@/app/api/v1/workspace/reading-history/route";
import { DELETE as deleteHistoryItem } from "@/app/api/v1/workspace/reading-history/[id]/route";
import { GET as listFiles } from "@/app/api/v1/workspace/files/route";

const USER_A = "11111111-1111-4111-8111-111111111111";
const ID_1 = "22222222-2222-4222-8222-222222222222";
const PAPER_1 = "33333333-3333-4333-8333-333333333333";

function makeReq(
  url: string,
  options: {
    method?: string;
    body?: string;
    headers?: Record<string, string>;
  } = {},
) {
  const headers = new Headers(options.headers);
  if (
    options.method &&
    options.method !== "GET" &&
    !headers.has("origin")
  ) {
    headers.set("origin", "https://knowvia.app");
  }
  if (options.body && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  return new NextRequest(url, {
    method: options.method ?? "GET",
    headers,
    ...(options.body ? { body: options.body } : {}),
  });
}

function expectPrivateHeaders(res: Response) {
  expect(res.headers.get("cache-control")).toBe(
    "private, no-store, no-cache, must-revalidate",
  );
  expect(res.headers.get("pragma")).toBe("no-cache");
  expect(res.headers.get("vary")).toBe("Cookie");
  expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
}

describe("Phase 2.5 Gate 2: Workspace REST APIs & Privacy Headers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_APP_URL = "https://knowvia.app";
    requireAuthMock.mockResolvedValue({ userId: USER_A, roles: ["USER"] });
    consumeRateLimitMock.mockResolvedValue({
      allowed: true,
      degraded: false,
      retryAfterSeconds: 0,
      limit: 60,
    });
  });

  it("rejects unauthenticated requests (401) across workspace endpoints and preserves private headers", async () => {
    requireAuthMock.mockRejectedValue(
      new AppError("UNAUTHORIZED", "Authentication required.", {
        statusCode: 401,
      }),
    );

    const ctxEmpty = { params: Promise.resolve({}) };
    const ctxId = { params: Promise.resolve({ id: ID_1 }) };
    const ctxItem = { params: Promise.resolve({ id: ID_1, paperId: PAPER_1 }) };

    const responses = await Promise.all([
      getSummary(makeReq("https://knowvia.app/api/v1/workspace/summary"), ctxEmpty),
      getTargetState(
        makeReq(`https://knowvia.app/api/v1/workspace/target-state?paperId=${PAPER_1}`),
        ctxEmpty,
      ),
      listBookmarks(makeReq("https://knowvia.app/api/v1/workspace/bookmarks"), ctxEmpty),
      postBookmark(
        makeReq("https://knowvia.app/api/v1/workspace/bookmarks", {
          method: "POST",
          body: JSON.stringify({ paperId: PAPER_1 }),
        }),
        ctxEmpty,
      ),
      deleteBookmarkId(
        makeReq(`https://knowvia.app/api/v1/workspace/bookmarks/${ID_1}`, {
          method: "DELETE",
        }),
        ctxId,
      ),
      listCollections(makeReq("https://knowvia.app/api/v1/workspace/collections"), ctxEmpty),
      getCollectionDetail(
        makeReq(`https://knowvia.app/api/v1/workspace/collections/${ID_1}`),
        ctxId,
      ),
      postCollectionItem(
        makeReq(`https://knowvia.app/api/v1/workspace/collections/${ID_1}/items`, {
          method: "POST",
          body: JSON.stringify({ paperId: PAPER_1 }),
        }),
        ctxId,
      ),
      deleteCollectionItem(
        makeReq(`https://knowvia.app/api/v1/workspace/collections/${ID_1}/items/${PAPER_1}`, {
          method: "DELETE",
        }),
        ctxItem,
      ),
      listNotes(makeReq("https://knowvia.app/api/v1/workspace/notes"), ctxEmpty),
      patchNote(
        makeReq(`https://knowvia.app/api/v1/workspace/notes/${ID_1}`, {
          method: "PATCH",
          body: JSON.stringify({
            content: "x",
            expectedUpdatedAt: "2026-12-16T00:00:00.000Z",
          }),
        }),
        ctxId,
      ),
      listHistory(makeReq("https://knowvia.app/api/v1/workspace/reading-history"), ctxEmpty),
      deleteHistoryItem(
        makeReq(`https://knowvia.app/api/v1/workspace/reading-history/${ID_1}`, {
          method: "DELETE",
        }),
        ctxId,
      ),
      listFiles(makeReq("https://knowvia.app/api/v1/workspace/files"), ctxEmpty),
    ]);

    for (const res of responses) {
      expect(res.status).toBe(401);
      expectPrivateHeaders(res);
    }
  });

  it("enforces same-origin on mutations (403) and distinguishes 64 KiB vs 256 KiB payload limits (413)", async () => {
    const crossOriginRes = await patchCollection(
      makeReq(`https://knowvia.app/api/v1/workspace/collections/${ID_1}`, {
        method: "PATCH",
        headers: { origin: "https://evil.example" },
        body: JSON.stringify({ name: "Hijack" }),
      }),
      { params: Promise.resolve({ id: ID_1 }) },
    );
    expect(crossOriginRes.status).toBe(403);
    expectPrivateHeaders(crossOriginRes);

    // > 64 KiB rejected on general workspace route (collections)
    const bigGeneralBody = JSON.stringify({ name: "a".repeat(70_000) });
    const tooLargeColRes = await postCollection(
      makeReq("https://knowvia.app/api/v1/workspace/collections", {
        method: "POST",
        body: bigGeneralBody,
      }),
      { params: Promise.resolve({}) },
    );
    expect(tooLargeColRes.status).toBe(413);
    expect((await tooLargeColRes.json()).error.code).toBe("PAYLOAD_TOO_LARGE");

    // 90 KiB UTF-8 payload ACCEPTED by 256 KiB Notes limit and forwarded to service
    serviceMock.createNote.mockResolvedValue({
      id: ID_1,
      targetType: "PAPER",
      paperId: PAPER_1,
      deepDiveId: null,
      content: "nota",
      createdAt: "2026-12-16T00:00:00.000Z",
      updatedAt: "2026-12-16T00:00:00.000Z",
      targetTitle: "Paper",
      deepDiveSlug: null,
    });
    const note90KiB = JSON.stringify({
      paperId: PAPER_1,
      content: "\u{1F600}".repeat(20_000), // 80,000 UTF-8 bytes (>64 KiB, <256 KiB)
    });
    const acceptedNoteRes = await postNote(
      makeReq("https://knowvia.app/api/v1/workspace/notes", {
        method: "POST",
        body: note90KiB,
      }),
      { params: Promise.resolve({}) },
    );
    expect(acceptedNoteRes.status).toBe(201);
    expectPrivateHeaders(acceptedNoteRes);

    // > 256 KiB rejected with 413 on Notes PATCH
    const oversizedNoteRes = await patchNote(
      makeReq(`https://knowvia.app/api/v1/workspace/notes/${ID_1}`, {
        method: "PATCH",
        body: JSON.stringify({
          content: "n".repeat(270_000),
          expectedUpdatedAt: "2026-12-16T00:00:00.000Z",
        }),
      }),
      { params: Promise.resolve({ id: ID_1 }) },
    );
    expect(oversizedNoteRes.status).toBe(413);
  });

  it("propagates opaque 404, 409 conflict, 201 vs 200 idempotent inserts, and 503 vs fail-open reading-history", async () => {
    serviceMock.getCollectionDetail.mockRejectedValue(
      new AppError("NOT_FOUND", "Collection not found.", { statusCode: 404 }),
    );
    const notFoundRes = await getCollectionDetail(
      makeReq(`https://knowvia.app/api/v1/workspace/collections/${ID_1}`),
      { params: Promise.resolve({ id: ID_1 }) },
    );
    expect(notFoundRes.status).toBe(404);

    serviceMock.updateNote.mockRejectedValue(
      new AppError("CONFLICT", "Modified elsewhere.", {
        statusCode: 409,
        details: [{ currentUpdatedAt: "2026-12-16T02:00:00.000Z" }],
      }),
    );
    const conflictRes = await patchNote(
      makeReq(`https://knowvia.app/api/v1/workspace/notes/${ID_1}`, {
        method: "PATCH",
        body: JSON.stringify({
          content: "stale edit",
          expectedUpdatedAt: "2026-12-16T00:00:00.000Z",
        }),
      }),
      { params: Promise.resolve({ id: ID_1 }) },
    );
    expect(conflictRes.status).toBe(409);

    serviceMock.addBookmark.mockResolvedValueOnce({
      inserted: true,
      bookmark: { id: ID_1 },
    });
    const bm201 = await postBookmark(
      makeReq("https://knowvia.app/api/v1/workspace/bookmarks", {
        method: "POST",
        body: JSON.stringify({ paperId: PAPER_1 }),
      }),
      { params: Promise.resolve({}) },
    );
    expect(bm201.status).toBe(201);

    serviceMock.addBookmark.mockResolvedValueOnce({
      inserted: false,
      bookmark: { id: ID_1 },
    });
    const bm200 = await postBookmark(
      makeReq("https://knowvia.app/api/v1/workspace/bookmarks", {
        method: "POST",
        body: JSON.stringify({ paperId: PAPER_1 }),
      }),
      { params: Promise.resolve({}) },
    );
    expect(bm200.status).toBe(200);

    // General workspace mutation fails closed (503) when rate limiter degrades
    consumeRateLimitMock.mockResolvedValueOnce({
      allowed: false,
      degraded: true,
      retryAfterSeconds: 60,
      limit: 60,
    });
    const failClosedRes = await deleteNote(
      makeReq(`https://knowvia.app/api/v1/workspace/notes/${ID_1}`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: ID_1 }) },
    );
    expect(failClosedRes.status).toBe(503);

    // Reading History uses failMode: "open" -> succeeds if rate limiter allows on degrade
    serviceMock.recordReadingHistory.mockResolvedValue({
      id: ID_1,
      lastReadAt: "2026-12-16T03:00:00.000Z",
    });
    const histOkRes = await postHistory(
      makeReq("https://knowvia.app/api/v1/workspace/reading-history", {
        method: "POST",
        body: JSON.stringify({ paperId: PAPER_1 }),
      }),
      { params: Promise.resolve({}) },
    );
    expect(histOkRes.status).toBe(200);
    expect(consumeRateLimitMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ failMode: "open" }),
    );

    // Reading History fails honestly with 503 if Postgres itself is unreachable
    const dbDownErr = Object.assign(new Error("Can't reach database"), {
      name: "PrismaClientInitializationError",
    });
    serviceMock.recordReadingHistory.mockRejectedValueOnce(dbDownErr);
    const histDbDownRes = await postHistory(
      makeReq("https://knowvia.app/api/v1/workspace/reading-history", {
        method: "POST",
        body: JSON.stringify({ paperId: PAPER_1 }),
      }),
      { params: Promise.resolve({}) },
    );
    expect(histDbDownRes.status).toBe(503);
    expectPrivateHeaders(histDbDownRes);
  });

  it("handles delete targets, collection cleanup, uploaded files without storageKey, and robots disallow", async () => {
    serviceMock.removeBookmarkByTarget.mockResolvedValue(undefined);
    serviceMock.deleteCollection.mockResolvedValue(undefined);
    serviceMock.clearAllReadingHistory.mockResolvedValue({ clearedCount: 3 });
    serviceMock.listUserUploadedFiles.mockResolvedValue({
      items: [
        {
          id: ID_1,
          paperId: PAPER_1,
          originalFilename: "study.pdf",
          mimeType: "application/pdf",
          fileSize: 1024,
          accessType: "USER_UPLOAD",
          scanStatus: "CLEAN",
          extractionStatus: "COMPLETED",
          ready: true,
          createdAt: "2026-12-16T00:00:00.000Z",
          paper: {
            id: PAPER_1,
            title: "Study",
            doi: null,
            publicationYear: 2026,
          },
        },
      ],
      pagination: { page: 1, perPage: 20, totalCount: 1, hasNextPage: false },
      quota: {
        fileCount: 1,
        maxFiles: 25,
        totalBytes: 1024,
        maxBytes: 262_144_000,
      },
    });

    const delBmRes = await deleteBookmarkTarget(
      makeReq(
        `https://knowvia.app/api/v1/workspace/bookmarks?paperId=${PAPER_1}`,
        { method: "DELETE" },
      ),
      { params: Promise.resolve({}) },
    );
    expect(delBmRes.status).toBe(200);

    const delColRes = await deleteCollection(
      makeReq(`https://knowvia.app/api/v1/workspace/collections/${ID_1}`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: ID_1 }) },
    );
    expect(delColRes.status).toBe(200);

    const clrHistRes = await clearHistory(
      makeReq("https://knowvia.app/api/v1/workspace/reading-history", {
        method: "DELETE",
      }),
      { params: Promise.resolve({}) },
    );
    expect(clrHistRes.status).toBe(200);
    expect((await clrHistRes.json()).data).toEqual({ clearedCount: 3 });

    const filesRes = await listFiles(
      makeReq("https://knowvia.app/api/v1/workspace/files"),
      { params: Promise.resolve({}) },
    );
    expect(filesRes.status).toBe(200);
    expectPrivateHeaders(filesRes);
    const filesJson = await filesRes.json();
    expect(JSON.stringify(filesJson)).not.toContain("storageKey");

    const robotsRules = robots();
    const rule = Array.isArray(robotsRules.rules)
      ? robotsRules.rules[0]
      : robotsRules.rules;
    expect(rule?.disallow).toEqual(
      expect.arrayContaining([
        "/id/my-research",
        "/en/my-research",
        "/id/collections",
        "/en/collections",
        "/id/bookmarks",
        "/en/bookmarks",
      ]),
    );
  });
});
