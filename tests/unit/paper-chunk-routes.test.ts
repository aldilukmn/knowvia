// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors/app-error";

const {
  authMock,
  requireAuthMock,
  fetchUserRolesMock,
  mutationRateLimitMock,
  publicRateLimitMock,
  requestManualChunkingMock,
  listPaperChunksForViewerMock,
} = vi.hoisted(() => ({
  authMock: vi.fn(),
  requireAuthMock: vi.fn(),
  fetchUserRolesMock: vi.fn(),
  mutationRateLimitMock: vi.fn(),
  publicRateLimitMock: vi.fn(),
  requestManualChunkingMock: vi.fn(),
  listPaperChunksForViewerMock: vi.fn(),
}));

vi.mock("@/lib/auth/auth", () => ({
  auth: authMock,
}));

vi.mock("@/lib/auth/rbac", () => ({
  requireAuth: requireAuthMock,
  fetchUserRolesFromDatabase: fetchUserRolesMock,
}));

vi.mock("@/lib/api/rate-limit", () => ({
  enforceAuthenticatedMutationRateLimit: mutationRateLimitMock,
  enforcePublicReadRateLimit: publicRateLimitMock,
}));

vi.mock("@/lib/research/chunking/paper-chunking.service", () => ({
  requestManualChunking: requestManualChunkingMock,
  listPaperChunksForViewer: listPaperChunksForViewerMock,
}));

import { POST as chunkPost } from "@/app/api/v1/papers/[id]/files/[fileId]/chunk/route";
import { GET as chunksGet } from "@/app/api/v1/papers/[id]/chunks/route";

const PAPER_ID = "11111111-1111-4111-8111-111111111111";
const FILE_ID = "22222222-2222-4222-8222-222222222222";
const USER_ID = "33333333-3333-4333-8333-333333333333";

describe("Phase 2.4C Chunk API Routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mutationRateLimitMock.mockResolvedValue(undefined);
    publicRateLimitMock.mockResolvedValue(undefined);
    requireAuthMock.mockResolvedValue({ userId: USER_ID });
    fetchUserRolesMock.mockResolvedValue(["USER"]);
    authMock.mockResolvedValue(null);
  });

  it("POST .../chunk returns 401 unauthenticated, 202 queued, and 200 when alreadyCompleted", async () => {
    requireAuthMock.mockRejectedValueOnce(
      new AppError("UNAUTHORIZED", "Authentication required."),
    );
    const unauthReq = new NextRequest(
      `http://localhost/api/v1/papers/${PAPER_ID}/files/${FILE_ID}/chunk`,
      { method: "POST" },
    );
    const unauthRes = await chunkPost(unauthReq, {
      params: Promise.resolve({ id: PAPER_ID, fileId: FILE_ID }),
    });
    expect(unauthRes.status).toBe(401);

    requestManualChunkingMock.mockResolvedValueOnce({
      queued: true,
      alreadyInFlight: false,
      alreadyCompleted: false,
      fileId: FILE_ID,
      chunkStatus: "PENDING",
      forceRechunk: true,
    });
    const req202 = new NextRequest(
      `http://localhost/api/v1/papers/${PAPER_ID}/files/${FILE_ID}/chunk`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ forceRechunk: true }),
      },
    );
    const res202 = await chunkPost(req202, {
      params: Promise.resolve({ id: PAPER_ID, fileId: FILE_ID }),
    });
    expect(res202.status).toBe(202);
    expect(res202.headers.get("cache-control")).toBe("no-store, private");

    requestManualChunkingMock.mockResolvedValueOnce({
      queued: false,
      alreadyInFlight: false,
      alreadyCompleted: true,
      fileId: FILE_ID,
      chunkStatus: "COMPLETED",
      forceRechunk: false,
    });
    const req200 = new NextRequest(
      `http://localhost/api/v1/papers/${PAPER_ID}/files/${FILE_ID}/chunk`,
      { method: "POST" },
    );
    const res200 = await chunkPost(req200, {
      params: Promise.resolve({ id: PAPER_ID, fileId: FILE_ID }),
    });
    expect(res200.status).toBe(200);
  });

  it("GET .../chunks passes validated query params and privacy headers", async () => {
    authMock.mockResolvedValueOnce({ user: { id: USER_ID } });
    fetchUserRolesMock.mockResolvedValueOnce(["EDITOR"]);
    listPaperChunksForViewerMock.mockResolvedValueOnce({
      items: [],
      pagination: { page: 1, perPage: 10, totalCount: 0, hasNextPage: false },
    });

    const req = new NextRequest(
      `http://localhost/api/v1/papers/${PAPER_ID}/chunks?fileId=${FILE_ID}&page=1&perPage=10&pageNumber=2&section=Methods`,
      { method: "GET" },
    );
    const res = await chunksGet(req, {
      params: Promise.resolve({ id: PAPER_ID }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(listPaperChunksForViewerMock).toHaveBeenCalledWith({
      paperId: PAPER_ID,
      viewerUserId: USER_ID,
      viewerRoles: ["EDITOR"],
      fileId: FILE_ID,
      section: "Methods",
      pageNumber: 2,
      page: 1,
      perPage: 10,
    });
  });
});
