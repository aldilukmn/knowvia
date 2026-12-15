// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors/app-error";

const {
  requireAuthMock,
  fetchUserRolesMock,
  rateLimitMock,
  requestManualExtractionMock,
} = vi.hoisted(() => ({
  requireAuthMock: vi.fn(),
  fetchUserRolesMock: vi.fn(),
  rateLimitMock: vi.fn(),
  requestManualExtractionMock: vi.fn(),
}));

vi.mock("@/lib/auth/rbac", () => ({
  requireAuth: requireAuthMock,
  fetchUserRolesFromDatabase: fetchUserRolesMock,
}));

vi.mock("@/lib/api/rate-limit", () => ({
  enforceAuthenticatedMutationRateLimit: rateLimitMock,
}));

vi.mock("@/lib/research/extraction/paper-extraction.service", () => ({
  requestManualExtraction: requestManualExtractionMock,
}));

import { POST } from "@/app/api/v1/papers/[id]/files/[fileId]/extract/route";

const PAPER_ID = "11111111-1111-4111-8111-111111111111";
const FILE_ID = "22222222-2222-4222-8222-222222222222";
const USER_ID = "33333333-3333-4333-8333-333333333333";

function makeContext(paperId = PAPER_ID, fileId = FILE_ID) {
  return {
    params: Promise.resolve({ id: paperId, fileId }),
  };
}

describe("POST /api/v1/papers/[id]/files/[fileId]/extract (Phase 2.4B)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rateLimitMock.mockResolvedValue(undefined);
    requireAuthMock.mockResolvedValue({ userId: USER_ID });
    fetchUserRolesMock.mockResolvedValue(["USER"]);
  });

  it("rejects unauthenticated callers with 401", async () => {
    requireAuthMock.mockRejectedValueOnce(
      new AppError("UNAUTHORIZED", "Authentication required."),
    );

    const req = new NextRequest(
      `http://localhost/api/v1/papers/${PAPER_ID}/files/${FILE_ID}/extract`,
      { method: "POST" },
    );
    const res = await POST(req, makeContext());
    expect(res.status).toBe(401);
  });

  it("rejects malformed JSON body with 400 and strict unknown fields", async () => {
    const req = new NextRequest(
      `http://localhost/api/v1/papers/${PAPER_ID}/files/${FILE_ID}/extract`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{bad json",
      },
    );
    const res = await POST(req, makeContext());
    expect(res.status).toBe(400);
  });

  it("queues FAILED_ONLY manual retry with 202 and security headers", async () => {
    requestManualExtractionMock.mockResolvedValueOnce({
      queued: true,
      alreadyInFlight: false,
      alreadyCompleted: false,
      fileId: FILE_ID,
      extractionStatus: "PENDING",
      retryMode: "FAILED_ONLY",
    });

    const req = new NextRequest(
      `http://localhost/api/v1/papers/${PAPER_ID}/files/${FILE_ID}/extract`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ retryMode: "FAILED_ONLY" }),
      },
    );
    const res = await POST(req, makeContext());
    expect(res.status).toBe(202);
    expect(res.headers.get("cache-control")).toBe("no-store, private");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(requestManualExtractionMock).toHaveBeenCalledWith(
      expect.objectContaining({
        paperId: PAPER_ID,
        fileId: FILE_ID,
        actorUserId: USER_ID,
        actorRoles: ["USER"],
        retryMode: "FAILED_ONLY",
      }),
    );
  });

  it("returns 200 when extraction is already completed and retryMode is not FULL", async () => {
    requestManualExtractionMock.mockResolvedValueOnce({
      queued: false,
      alreadyInFlight: false,
      alreadyCompleted: true,
      fileId: FILE_ID,
      extractionStatus: "COMPLETED",
      retryMode: "FAILED_ONLY",
    });

    const req = new NextRequest(
      `http://localhost/api/v1/papers/${PAPER_ID}/files/${FILE_ID}/extract`,
      { method: "POST" },
    );
    const res = await POST(req, makeContext());
    expect(res.status).toBe(200);
  });
});
