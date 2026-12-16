// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  GENERAL_WORKSPACE_MAX_BODY_BYTES,
  NOTES_WORKSPACE_MAX_BODY_BYTES,
  readBoundedJsonBody,
} from "@/lib/api/request-body";
import { assertSameOriginMutationRequest } from "@/lib/api/same-origin";

const { auditMock, loggerMock, realAuditRef } = vi.hoisted(() => ({
  auditMock: vi.fn().mockResolvedValue(undefined),
  loggerMock: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
  realAuditRef: {
    recordPaperAuditLog: null as null | (typeof import("@/lib/research/files/audit-log.service"))["recordPaperAuditLog"],
  },
}));

vi.mock("@/lib/research/files/audit-log.service", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("@/lib/research/files/audit-log.service")
    >();
  realAuditRef.recordPaperAuditLog = actual.recordPaperAuditLog;
  return {
    ...actual,
    recordPaperAuditLogSafe: auditMock,
  };
});

vi.mock("@/lib/logger", () => ({
  logger: loggerMock,
}));

import { WorkspaceService } from "@/lib/research/workspace/workspace.service";
import type { WorkspaceRepository } from "@/lib/research/workspace/workspace.repository";

const USER_A = "11111111-1111-4111-8111-111111111111";
const PAPER_1 = "22222222-2222-4222-8222-222222222222";
const DEEP_DIVE_1 = "33333333-3333-4333-8333-333333333333";
const COLLECTION_1 = "44444444-4444-4444-8444-444444444444";
const NOTE_1 = "55555555-5555-4555-8555-555555555555";

function makeByteStreamRequest(
  chunks: Uint8Array[],
  options: { method?: string; contentLength?: string | null } = {},
): Request {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(chunk);
      }
      controller.close();
    },
  });
  const headers = new Headers({
    "content-type": "application/json",
  });
  if (options.contentLength) {
    headers.set("content-length", options.contentLength);
  }
  return new Request("https://knowvia.app/api/v1/workspace/notes", {
    method: options.method ?? "POST",
    headers,
    body: stream,
    // @ts-expect-error Node fetch Request duplex option for streaming body
    duplex: "half",
  });
}

function makeStreamRequest(
  chunks: string[],
  options: { method?: string; contentLength?: string | null } = {},
): Request {
  const encoder = new TextEncoder();
  return makeByteStreamRequest(
    chunks.map((chunk) => encoder.encode(chunk)),
    options,
  );
}

describe("Phase 2.5 Gate 1: Request body limits, Same-Origin guard, and WorkspaceService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_APP_URL = "https://knowvia.app";
  });

  describe("readBoundedJsonBody (64 KiB general vs 256 KiB Notes)", () => {
    it("accepts a JSON payload up to 64 KiB and rejects >64 KiB via Content-Length or chunked stream", async () => {
      const okPayload = JSON.stringify({ name: "a".repeat(100) });
      const okReq = makeStreamRequest([okPayload]);
      await expect(
        readBoundedJsonBody<{ name: string }>(
          okReq,
          GENERAL_WORKSPACE_MAX_BODY_BYTES,
        ),
      ).resolves.toEqual({ name: "a".repeat(100) });

      const headerRejectReq = makeStreamRequest(['{"name":"small"}'], {
        contentLength: String(GENERAL_WORKSPACE_MAX_BODY_BYTES + 1),
      });
      await expect(
        readBoundedJsonBody(headerRejectReq, GENERAL_WORKSPACE_MAX_BODY_BYTES),
      ).rejects.toMatchObject({
        code: "PAYLOAD_TOO_LARGE",
        statusCode: 413,
      });

      const part = "x".repeat(20_000);
      const streamRejectReq = makeStreamRequest([
        '{"name":"',
        part,
        part,
        part,
        part,
        '"}',
      ]);
      await expect(
        readBoundedJsonBody(streamRejectReq, GENERAL_WORKSPACE_MAX_BODY_BYTES),
      ).rejects.toMatchObject({
        code: "PAYLOAD_TOO_LARGE",
        statusCode: 413,
      });
    });

    it("allows a multi-byte UTF-8 Note payload >64 KiB and <=256 KiB on Notes limit, but rejects >256 KiB", async () => {
      // 20,000 4-byte emoji/CJK characters = 80,000 UTF-8 bytes (> 64 KiB, < 256 KiB)
      const richContent = "\u{1F600}".repeat(20_000);
      const bodyStr = JSON.stringify({
        paperId: PAPER_1,
        content: richContent,
      });
      const byteLength = Buffer.byteLength(bodyStr, "utf8");
      expect(byteLength).toBeGreaterThan(GENERAL_WORKSPACE_MAX_BODY_BYTES);
      expect(byteLength).toBeLessThan(NOTES_WORKSPACE_MAX_BODY_BYTES);

      const fullBytes = new TextEncoder().encode(bodyStr);
      const acceptedReq = makeByteStreamRequest([
        fullBytes.subarray(0, 40_000),
        fullBytes.subarray(40_000),
      ]);
      const parsed = await readBoundedJsonBody<{ content: string }>(
        acceptedReq,
        NOTES_WORKSPACE_MAX_BODY_BYTES,
      );
      expect(parsed.content).toBe(richContent);

      const oversizedChunk = "b".repeat(70_000);
      const oversizedNotesReq = makeStreamRequest([
        '{"content":"',
        oversizedChunk,
        oversizedChunk,
        oversizedChunk,
        oversizedChunk,
        '"}',
      ]);
      await expect(
        readBoundedJsonBody(oversizedNotesReq, NOTES_WORKSPACE_MAX_BODY_BYTES),
      ).rejects.toMatchObject({
        code: "PAYLOAD_TOO_LARGE",
        statusCode: 413,
      });
    });

    it("rejects malformed JSON and invalid Content-Length with 400 VALIDATION_ERROR", async () => {
      const badHeaderReq = makeStreamRequest(['{"ok":true}'], {
        contentLength: "abc",
      });
      await expect(readBoundedJsonBody(badHeaderReq)).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
        statusCode: 400,
      });

      const badJsonReq = makeStreamRequest(["{not-valid-json"]);
      await expect(readBoundedJsonBody(badJsonReq)).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
        statusCode: 400,
      });
    });
  });

  describe("assertSameOriginMutationRequest (POST, PATCH, DELETE)", () => {
    it("allows same-origin POST, PATCH, and DELETE requests and blocks cross-origin or missing Origin/Referer", () => {
      for (const method of ["POST", "PATCH", "DELETE"] as const) {
        const validReq = new NextRequest("https://knowvia.app/api/v1/workspace/notes", {
          method,
          headers: { origin: "https://knowvia.app" },
        });
        expect(assertSameOriginMutationRequest(validReq)).toEqual({
          expectedOrigin: "https://knowvia.app",
          validatedBy: "origin",
        });

        const missingHeadersReq = new NextRequest(
          "https://knowvia.app/api/v1/workspace/notes",
          { method },
        );
        expect(() => assertSameOriginMutationRequest(missingHeadersReq)).toThrowError(
          AppError,
        );

        const crossOriginReq = new NextRequest(
          "https://knowvia.app/api/v1/workspace/notes",
          {
            method,
            headers: {
              origin: "https://evil.example",
              host: "knowvia.app",
              "x-forwarded-host": "knowvia.app",
            },
          },
        );
        try {
          assertSameOriginMutationRequest(crossOriginReq);
          expect.unreachable("Should fail cross-origin");
        } catch (err) {
          expect(err).toBeInstanceOf(AppError);
          expect((err as AppError).statusCode).toBe(403);
        }
      }
    });

    it("fails closed on unsupported HTTP method or invalid configured origin", () => {
      const getReq = new NextRequest("https://knowvia.app/api/v1/workspace/notes", {
        method: "GET",
        headers: { origin: "https://knowvia.app" },
      });
      expect(() => assertSameOriginMutationRequest(getReq)).toThrowError(
        expect.objectContaining({ code: "FORBIDDEN", statusCode: 403 }),
      );

      const postReq = new NextRequest("https://knowvia.app/api/v1/workspace/notes", {
        method: "POST",
        headers: { origin: "https://knowvia.app" },
      });
      expect(() =>
        assertSameOriginMutationRequest(postReq, {
          expectedAppUrl: "not-a-valid-origin",
        }),
      ).toThrowError(AppError);
    });
  });

  describe("WorkspaceService privacy, visibility, optimistic lock & audit logging", () => {
    function makeMockRepo(overrides: Partial<WorkspaceRepository> = {}) {
      return {
        verifyTargetExists: vi.fn().mockResolvedValue("PAPER"),
        createPrivateCollection: vi.fn().mockResolvedValue({
          id: COLLECTION_1,
          name: "Cognitive Science",
          description: "Sensitive research notes on my cohort",
          visibility: "PRIVATE",
          itemCount: 0,
          createdAt: "2026-12-16T00:00:00.000Z",
          updatedAt: "2026-12-16T00:00:00.000Z",
        }),
        getOwnedCollectionDetail: vi.fn().mockResolvedValue(null),
        updateOwnedCollection: vi.fn().mockResolvedValue(null),
        deleteOwnedCollection: vi.fn().mockResolvedValue(true),
        addPaperToOwnedCollection: vi.fn().mockResolvedValue(null),
        removePaperFromOwnedCollection: vi
          .fn()
          .mockResolvedValue("NOT_FOUND_COLLECTION"),
        createNote: vi.fn().mockResolvedValue({
          id: NOTE_1,
          targetType: "PAPER",
          paperId: PAPER_1,
          deepDiveId: null,
          content: "SECRET NOTE TEXT",
          createdAt: "2026-12-16T00:00:00.000Z",
          updatedAt: "2026-12-16T00:00:00.000Z",
          targetTitle: "Sample Paper",
          deepDiveSlug: null,
        }),
        updateOwnedNoteWithConcurrency: vi.fn().mockResolvedValue({
          status: "CONFLICT",
          currentUpdatedAt: new Date("2026-12-16T01:00:00.000Z"),
        }),
        clearAllReadingHistory: vi.fn().mockResolvedValue(7),
        ...overrides,
      } as unknown as WorkspaceRepository;
    }

    it("rejects PUBLIC visibility on collection create/update and audits rejection without storing private content", async () => {
      const repo = makeMockRepo();
      const service = new WorkspaceService(repo, {} as never);

      await expect(
        service.createCollection(
          USER_A,
          { name: "My Public Try", visibility: "PUBLIC" },
          { requestId: "req-pub-1" },
        ),
      ).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
        statusCode: 400,
      });

      expect(auditMock).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          actorUserId: USER_A,
          action: "WORKSPACE_COLLECTION_VISIBILITY_REJECTED",
          entityType: "Collection",
          requestId: "req-pub-1",
        }),
      );
      expect(repo.createPrivateCollection).not.toHaveBeenCalled();

      await expect(
        service.updateCollection(
          USER_A,
          COLLECTION_1,
          { visibility: "PUBLIC" },
          { requestId: "req-pub-2" },
        ),
      ).rejects.toMatchObject({ statusCode: 400 });
    });

    it("records WORKSPACE_COLLECTION_CREATED & DELETED and WORKSPACE_READING_HISTORY_CLEARED without logging descriptions or note text", async () => {
      const repo = makeMockRepo();
      const service = new WorkspaceService(repo, {} as never);

      await service.createCollection(
        USER_A,
        {
          name: "Private Archive",
          description: "CONFIDENTIAL_DESCRIPTION_DO_NOT_LOG",
        },
        { requestId: "req-col-1" },
      );

      await service.createNote(
        USER_A,
        {
          paperId: PAPER_1,
          content: "CONFIDENTIAL_NOTE_BODY_DO_NOT_LOG",
        },
        { requestId: "req-note-1" },
      );

      await service.deleteCollection(USER_A, COLLECTION_1, {
        requestId: "req-col-del",
      });
      await service.clearAllReadingHistory(USER_A, {
        requestId: "req-hist-clr",
      });

      const allLoggedStrings = JSON.stringify([
        ...loggerMock.info.mock.calls,
        ...loggerMock.warn.mock.calls,
        ...auditMock.mock.calls,
      ]);
      expect(allLoggedStrings).not.toContain("CONFIDENTIAL_DESCRIPTION_DO_NOT_LOG");
      expect(allLoggedStrings).not.toContain("CONFIDENTIAL_NOTE_BODY_DO_NOT_LOG");

      expect(auditMock).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          action: "WORKSPACE_COLLECTION_CREATED",
          entityId: COLLECTION_1,
        }),
      );
      expect(auditMock).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          action: "WORKSPACE_COLLECTION_DELETED",
          entityId: COLLECTION_1,
        }),
      );
      expect(auditMock).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          action: "WORKSPACE_READING_HISTORY_CLEARED",
          afterState: { clearedCount: 7 },
        }),
      );
    });

    it("enforces XOR target rules, NOTE 20,000 char ceiling, and 409 CONFLICT on stale expectedUpdatedAt", async () => {
      const repo = makeMockRepo();
      const service = new WorkspaceService(repo, {} as never);

      await expect(
        service.createNote(USER_A, {
          paperId: PAPER_1,
          deepDiveId: DEEP_DIVE_1,
          content: "Both targets",
        }),
      ).rejects.toMatchObject({ code: "VALIDATION_ERROR", statusCode: 400 });

      await expect(
        service.createNote(USER_A, {
          paperId: PAPER_1,
          content: "z".repeat(20_001),
        }),
      ).rejects.toMatchObject({ code: "VALIDATION_ERROR", statusCode: 400 });

      await expect(
        service.updateNote(USER_A, NOTE_1, {
          content: "Updated content",
          expectedUpdatedAt: "2026-12-16T00:00:00.000Z",
        }),
      ).rejects.toMatchObject({
        code: "CONFLICT",
        statusCode: 409,
        details: [{ currentUpdatedAt: "2026-12-16T01:00:00.000Z" }],
      });
    });

    it("returns opaque 404 NOT_FOUND on non-owned collection access and redacts sensitive keys in audit log persistence", async () => {
      const repo = makeMockRepo();
      const service = new WorkspaceService(repo, {} as never);

      await expect(
        service.getCollectionDetail(USER_A, COLLECTION_1, {}),
      ).rejects.toMatchObject({
        code: "NOT_FOUND",
        statusCode: 404,
      });

      const createMock = vi.fn().mockResolvedValue({ id: "log-1" });
      await realAuditRef.recordPaperAuditLog!(
        { auditLog: { create: createMock } } as never,
        {
          actorUserId: USER_A,
          action: "WORKSPACE_COLLECTION_CREATED",
          entityType: "Collection",
          entityId: COLLECTION_1,
          afterState: {
            visibility: "PRIVATE",
            content: "secret",
            noteContent: "secret",
            description: "secret",
            originalFilename: "private.pdf",
          },
        },
      );
      expect(createMock).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            afterState: {
              visibility: "PRIVATE",
              content: "[REDACTED]",
              noteContent: "[REDACTED]",
              description: "[REDACTED]",
              originalFilename: "[REDACTED]",
            },
          }),
        }),
      );
    });
  });
});
