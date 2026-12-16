import { describe, expect, it, vi } from "vitest";
import type { ObjectStorageAdapter } from "@/infrastructure/storage/storage.interface";
import { AppError } from "@/lib/errors/app-error";
import {
  deletePaperFile,
  issuePaperFileAccessUrl,
  uploadUserPdfForPaper,
} from "@/lib/research/files/paper-file.service";

const PAPER_ID = "11111111-1111-4111-8111-111111111111";
const FILE_ID = "22222222-2222-4222-8222-222222222222";
const OWNER_ID = "33333333-3333-4333-8333-333333333333";
const OTHER_USER_ID = "44444444-4444-4444-8444-444444444444";
const ADMIN_ID = "55555555-5555-4555-8555-555555555555";

function makeStorageMock(overrides: Partial<ObjectStorageAdapter> = {}): ObjectStorageAdapter {
  return {
    uploadObject: vi.fn().mockResolvedValue({
      bucketName: "knowvia-uploads",
      storageKey: `papers/${PAPER_ID}/${FILE_ID}.pdf`,
    }),
    deleteObject: vi.fn().mockResolvedValue(undefined),
    objectExists: vi.fn().mockResolvedValue(true),
    inspectObjectStatus: vi.fn().mockResolvedValue({ status: "EXISTS", httpStatusCode: 200 }),
    getObjectBuffer: vi.fn().mockResolvedValue(Buffer.from("%PDF-1.7\n%%EOF\n")),
    getSignedDownloadUrl: vi
      .fn()
      .mockResolvedValue("http://127.0.0.1:9000/knowvia-uploads/file.pdf?X-Amz-Signature=sig"),
    ...overrides,
  };
}

describe("PaperFile Service Authorization, Attestation, SourceProvider & Takedown (Phase 2.4A)", () => {
  it("rejects user uploads when rightsAttested !== true without touching S3 or DB", async () => {
    const storage = makeStorageMock();
    const prisma = {
      paper: { findUnique: vi.fn() },
    } as never;

    await expect(
      uploadUserPdfForPaper(
        {
          paperId: PAPER_ID,
          userId: OWNER_ID,
          rightsAttested: false,
          buffer: Buffer.from("%PDF-1.7\n%%EOF\n", "latin1"),
        },
        { prisma, storage },
      ),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      statusCode: 400,
    });

    expect(storage.uploadObject).not.toHaveBeenCalled();
  });

  it("sets sourceProvider=null and sourceUrl=null on direct USER_UPLOAD", async () => {
    const storage = makeStorageMock();
    const enqueue = vi.fn().mockResolvedValue({ id: "job-1", queueName: "paper-ingestion" });

    let capturedCreateData: Record<string, unknown> | undefined;
    const tx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: OWNER_ID }]) // lockUserForQuota
        .mockResolvedValueOnce([{ id: PAPER_ID }]) // lockPapersInOrder
        .mockResolvedValueOnce([{ file_count: BigInt(0), total_bytes: BigInt(0) }]), // quota
      paperFile: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn(async ({ data }) => {
          capturedCreateData = data;
          return {
            ...data,
            scanStatus: "PENDING",
            scannedAt: null,
            scanError: null,
            createdAt: new Date("2026-12-15T12:00:00Z"),
          };
        }),
      },
      auditLog: {
        create: vi.fn().mockResolvedValue({}),
      },
    };

    const prisma = {
      paper: { findUnique: vi.fn().mockResolvedValue({ id: PAPER_ID }) },
      $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
    } as never;

    const result = await uploadUserPdfForPaper(
      {
        paperId: PAPER_ID,
        userId: OWNER_ID,
        rightsAttested: true,
        buffer: Buffer.from("%PDF-1.7\n%%EOF\n", "latin1"),
        originalFilename: "my-upload.pdf",
      },
      { prisma, storage, enqueue },
    );

    expect(capturedCreateData?.accessType).toBe("USER_UPLOAD");
    expect(capturedCreateData?.sourceProvider).toBeNull();
    expect(capturedCreateData?.sourceUrl).toBeNull();
    expect(result.file.sourceProvider).toBeNull();
    expect(result.file.ready).toBe(false);
  });

  it("enforces strict ownership, fail-closed uploadedBy=null, and CLEAN-only signed access", async () => {
    const storage = makeStorageMock();
    const auditCreates: Array<Record<string, unknown>> = [];

    const makePrismaForFile = (fileRow: Record<string, unknown> | null) =>
      ({
        paperFile: { findFirst: vi.fn().mockResolvedValue(fileRow) },
        auditLog: {
          create: vi.fn(async ({ data }) => {
            auditCreates.push(data);
            return data;
          }),
        },
      }) as never;

    // PENDING -> 409
    await expect(
      issuePaperFileAccessUrl(
        { paperId: PAPER_ID, fileId: FILE_ID, viewerUserId: OWNER_ID },
        {
          prisma: makePrismaForFile({
            id: FILE_ID,
            paperId: PAPER_ID,
            storageKey: "papers/p/f.pdf",
            originalFilename: "f.pdf",
            accessType: "USER_UPLOAD",
            scanStatus: "PENDING",
            uploadedBy: OWNER_ID,
          }),
          storage,
        },
      ),
    ).rejects.toMatchObject({ statusCode: 409, code: "INVALID_STATE_TRANSITION" });

    // Other user on USER_UPLOAD -> 403
    await expect(
      issuePaperFileAccessUrl(
        { paperId: PAPER_ID, fileId: FILE_ID, viewerUserId: OTHER_USER_ID },
        {
          prisma: makePrismaForFile({
            id: FILE_ID,
            paperId: PAPER_ID,
            storageKey: "papers/p/f.pdf",
            originalFilename: "f.pdf",
            accessType: "USER_UPLOAD",
            scanStatus: "CLEAN",
            uploadedBy: OWNER_ID,
          }),
          storage,
        },
      ),
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });

    // USER_UPLOAD with uploadedBy=null -> fail closed 403
    await expect(
      issuePaperFileAccessUrl(
        { paperId: PAPER_ID, fileId: FILE_ID, viewerUserId: OTHER_USER_ID },
        {
          prisma: makePrismaForFile({
            id: FILE_ID,
            paperId: PAPER_ID,
            storageKey: "papers/p/f.pdf",
            originalFilename: "f.pdf",
            accessType: "USER_UPLOAD",
            scanStatus: "CLEAN",
            uploadedBy: null,
          }),
          storage,
        },
      ),
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });

    // ADMIN moderation access -> succeeds & records PAPER_FILE_ADMIN_ACCESS
    const adminRes = await issuePaperFileAccessUrl(
      {
        paperId: PAPER_ID,
        fileId: FILE_ID,
        viewerUserId: ADMIN_ID,
        viewerRoles: ["ADMIN"],
      },
      {
        prisma: makePrismaForFile({
          id: FILE_ID,
          paperId: PAPER_ID,
          storageKey: "papers/p/f.pdf",
          originalFilename: "f.pdf",
          accessType: "USER_UPLOAD",
          scanStatus: "CLEAN",
          uploadedBy: OWNER_ID,
        }),
        storage,
      },
    );
    expect(adminRes.expiresInSeconds).toBe(120);
    expect(auditCreates.some((a) => a.action === "PAPER_FILE_ADMIN_ACCESS")).toBe(
      true,
    );
  });

  it("handles 4-stage takedown lifecycle for both sync S3 success and fallback ACCESS_BLOCKED", async () => {
    const oaFile = {
      id: FILE_ID,
      paperId: PAPER_ID,
      storageKey: `papers/${PAPER_ID}/${FILE_ID}.pdf`,
      originalFilename: "oa.pdf",
      mimeType: "application/pdf",
      fileSize: 1234,
      checksumSha256: "a".repeat(64),
      accessType: "OPEN_ACCESS",
      license: "CC-BY-4.0",
      sourceProvider: "UNPAYWALL",
      sourceUrl: "https://example.org/oa",
      scanStatus: "CLEAN",
      scannedAt: new Date(),
      scanError: null,
      uploadedBy: null,
      createdAt: new Date(),
    };

    const enqueue = vi.fn().mockResolvedValue({ id: "cleanup-1", queueName: "paper-ingestion" });
    const makePrisma = () => {
      const tx = {
        $queryRaw: vi.fn().mockResolvedValue([{ id: PAPER_ID }]),
        paperFile: {
          findFirst: vi.fn().mockResolvedValue(oaFile),
          delete: vi.fn().mockResolvedValue(oaFile),
        },
        evidenceCitation: {
          findMany: vi.fn().mockResolvedValue([]),
        },
        auditLog: { create: vi.fn().mockResolvedValue({}) },
      };
      return {
        $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
        auditLog: { create: vi.fn().mockResolvedValue({}) },
      } as never;
    };

    // Scenario 1: sync delete succeeds
    const syncRes = await deletePaperFile(
      {
        paperId: PAPER_ID,
        fileId: FILE_ID,
        actorUserId: ADMIN_ID,
        actorRoles: ["ADMIN"],
        takedownReason: "Copyright dispute #42",
      },
      { prisma: makePrisma(), storage: makeStorageMock(), enqueue },
    );
    expect(syncRes).toEqual({
      deleted: true,
      fileId: FILE_ID,
      storageDeleted: true,
      takedownStage: "FULLY_COMPLETED",
    });

    // Scenario 2: post-commit S3 delete fails -> ACCESS_BLOCKED + cleanup job queued
    const failingStorage = makeStorageMock({
      deleteObject: vi
        .fn()
        .mockRejectedValue(new AppError("SERVICE_UNAVAILABLE", "S3 down")),
    });
    const asyncRes = await deletePaperFile(
      {
        paperId: PAPER_ID,
        fileId: FILE_ID,
        actorUserId: ADMIN_ID,
        actorRoles: ["ADMIN"],
        takedownReason: "Copyright dispute #43",
      },
      { prisma: makePrisma(), storage: failingStorage, enqueue },
    );
    expect(asyncRes).toEqual({
      deleted: true,
      fileId: FILE_ID,
      storageDeleted: false,
      takedownStage: "ACCESS_BLOCKED",
    });
    expect(enqueue).toHaveBeenCalledTimes(1);
  });
});
