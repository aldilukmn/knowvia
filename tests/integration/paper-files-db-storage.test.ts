import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { PDFDocument } from "pdf-lib";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { normalizeLocalDatabaseUrl } from "@/infrastructure/database/prisma";
import {
  buildPaperFileStorageKey,
  S3StorageAdapter,
} from "@/infrastructure/storage/s3-storage.adapter";
import { pdfStructuralScanner } from "@/infrastructure/files/pdf-structural-scanner";
import { AppError } from "@/lib/errors/app-error";
import {
  MAX_USER_UPLOAD_FILES,
} from "@/lib/research/files/file-limits";
import {
  deletePaperFile,
  executeExternalPdfAcquisition,
  issuePaperFileAccessUrl,
  uploadUserPdfForPaper,
} from "@/lib/research/files/paper-file.service";
import { createPaperIngestionHandler } from "@/jobs/handlers/paper-ingestion.handler";
import { hashPassword } from "@/lib/auth/password";

function loadLocalEnv(): void {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!process.env.DATABASE_URL && fs.existsSync(envPath)) {
    process.loadEnvFile(envPath);
  }
}

loadLocalEnv();

const RUN_ID = randomUUID().replace(/-/g, "").slice(0, 8);
const SEED_PAPER_IDS = [
  "50000000-0000-4000-8000-000000000001",
  "50000000-0000-4000-8000-000000000002",
  "50000000-0000-4000-8000-000000000003",
] as const;

async function makeCleanPdfBuffer(label: string): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 600]);
  page.drawText(`Knowvia Integration Test ${RUN_ID} ${label}`);
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

describe("Phase 2.4A PostgreSQL 16 + Live MinIO Integration", () => {
  let prisma: PrismaClient;
  const storage = new S3StorageAdapter();
  const createdPaperIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdStorageKeys: string[] = [];

  beforeAll(async () => {
    prisma = new PrismaClient({
      datasourceUrl: normalizeLocalDatabaseUrl(process.env.DATABASE_URL!),
    });
    await prisma.$connect();
  });

  afterAll(async () => {
    for (const key of createdStorageKeys) {
      await storage.deleteObject({ bucket: "uploads", storageKey: key }).catch(() => undefined);
    }
    if (createdPaperIds.length > 0) {
      await prisma.evidenceCitation.deleteMany({
        where: { paperId: { in: createdPaperIds } },
      });
      await prisma.paperFile.deleteMany({
        where: { paperId: { in: createdPaperIds } },
      });
      await prisma.paper.deleteMany({
        where: { id: { in: createdPaperIds } },
      });
    }
    if (createdUserIds.length > 0) {
      await prisma.auditLog.deleteMany({
        where: { actorUserId: { in: createdUserIds } },
      });
      await prisma.userRole.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }

    const seedCount = await prisma.paper.count({
      where: { id: { in: [...SEED_PAPER_IDS] } },
    });
    expect(seedCount).toBe(3);

    await prisma.$disconnect();
  });

  async function createTestUser(tag: string) {
    const userId = randomUUID();
    await prisma.user.create({
      data: {
        id: userId,
        email: `p24a-${RUN_ID}-${tag}@knowvia.test`,
        name: `Test User ${tag}`,
        passwordHash: await hashPassword("TestPassword123!"),
        preferredLanguage: "en",
      },
    });
    createdUserIds.push(userId);
    return userId;
  }

  async function createTestPaper(tag: string) {
    const paperId = randomUUID();
    await prisma.paper.create({
      data: {
        id: paperId,
        doi: `10.9999/p24a-${RUN_ID}-${tag}`,
        title: `Phase 2.4A Test Paper ${RUN_ID} ${tag}`,
        openAccess: true,
      },
    });
    createdPaperIds.push(paperId);
    return paperId;
  }

  it("enforces partial unique indexes on paper_files (OA uniqueness, multi-user isolation, REJECTED non-blocking)", async () => {
    const paperId = await createTestPaper("puidx");
    const userA = await createTestUser("puidx-a");
    const userB = await createTestUser("puidx-b");
    const checksum = "a".repeat(64);

    // 1. Two OPEN_ACCESS files with same checksum & PENDING/CLEAN -> blocked by paper_files_shared_checksum_uidx
    await prisma.paperFile.create({
      data: {
        id: randomUUID(),
        paperId,
        storageKey: buildPaperFileStorageKey(paperId, randomUUID()),
        originalFilename: "oa1.pdf",
        mimeType: "application/pdf",
        fileSize: 100,
        checksumSha256: checksum,
        accessType: "OPEN_ACCESS",
        license: "CC-BY-4.0",
        scanStatus: "CLEAN",
      },
    });

    await expect(
      prisma.paperFile.create({
        data: {
          id: randomUUID(),
          paperId,
          storageKey: buildPaperFileStorageKey(paperId, randomUUID()),
          originalFilename: "oa2.pdf",
          mimeType: "application/pdf",
          fileSize: 100,
          checksumSha256: checksum,
          accessType: "PUBLIC_DOMAIN",
          license: "CC0-1.0",
          scanStatus: "PENDING",
        },
      }),
    ).rejects.toThrow();

    // 2. User A and User B CAN store USER_UPLOAD with identical checksum on the same paper
    await prisma.paperFile.create({
      data: {
        id: randomUUID(),
        paperId,
        storageKey: buildPaperFileStorageKey(paperId, randomUUID()),
        originalFilename: "ua.pdf",
        mimeType: "application/pdf",
        fileSize: 100,
        checksumSha256: checksum,
        accessType: "USER_UPLOAD",
        scanStatus: "CLEAN",
        uploadedBy: userA,
      },
    });
    const userBFile = await prisma.paperFile.create({
      data: {
        id: randomUUID(),
        paperId,
        storageKey: buildPaperFileStorageKey(paperId, randomUUID()),
        originalFilename: "ub.pdf",
        mimeType: "application/pdf",
        fileSize: 100,
        checksumSha256: checksum,
        accessType: "USER_UPLOAD",
        scanStatus: "REJECTED",
        uploadedBy: userB,
      },
    });
    expect(userBFile.scanStatus).toBe("REJECTED");

    // 3. User B REJECTED row must not block a fresh upload with the same checksum
    const userBRetry = await prisma.paperFile.create({
      data: {
        id: randomUUID(),
        paperId,
        storageKey: buildPaperFileStorageKey(paperId, randomUUID()),
        originalFilename: "ub-retry.pdf",
        mimeType: "application/pdf",
        fileSize: 100,
        checksumSha256: checksum,
        accessType: "USER_UPLOAD",
        scanStatus: "PENDING",
        uploadedBy: userB,
      },
    });
    expect(userBRetry.scanStatus).toBe("PENDING");
  });

  it("handles concurrent duplicate upload, Level 0 cross-paper 25-file quota, and DB tx S3 compensation on live MinIO", async () => {
    const userId = await createTestUser("quota");
    const paperA = await createTestPaper("quota-a");
    const paperB = await createTestPaper("quota-b");
    const pdfBuffer = await makeCleanPdfBuffer("dup");
    const enqueueMock = vi.fn().mockResolvedValue({ id: "job-noop", queueName: "paper-ingestion" });

    // 1. Concurrent duplicate upload -> single row + S3 compensation
    const [res1, res2] = await Promise.all([
      uploadUserPdfForPaper(
        {
          paperId: paperA,
          userId,
          rightsAttested: true,
          buffer: pdfBuffer,
          originalFilename: "concurrent-dup.pdf",
        },
        { prisma, storage, enqueue: enqueueMock },
      ),
      uploadUserPdfForPaper(
        {
          paperId: paperA,
          userId,
          rightsAttested: true,
          buffer: pdfBuffer,
          originalFilename: "concurrent-dup.pdf",
        },
        { prisma, storage, enqueue: enqueueMock },
      ),
    ]);

    expect(res1.file.id).toBe(res2.file.id);
    expect([res1.deduplicated, res2.deduplicated]).toContain(true);
    expect(res1.file.sourceProvider).toBeNull();
    expect(res1.file.sourceUrl).toBeNull();

    const fileRow = await prisma.paperFile.findUniqueOrThrow({
      where: { id: res1.file.id },
    });
    createdStorageKeys.push(fileRow.storageKey);

    // 2. Seed 23 more CLEAN files so user has 24 active USER_UPLOAD files + 1 REJECTED (ignored by quota)
    for (let i = 0; i < MAX_USER_UPLOAD_FILES - 2; i += 1) {
      await prisma.paperFile.create({
        data: {
          id: randomUUID(),
          paperId: paperA,
          storageKey: buildPaperFileStorageKey(paperA, randomUUID()),
          originalFilename: `fill-${i}.pdf`,
          mimeType: "application/pdf",
          fileSize: 1024,
          checksumSha256: `${i.toString(16).padStart(2, "0")}${"b".repeat(62)}`,
          accessType: "USER_UPLOAD",
          scanStatus: "CLEAN",
          uploadedBy: userId,
        },
      });
    }
    await prisma.paperFile.create({
      data: {
        id: randomUUID(),
        paperId: paperA,
        storageKey: buildPaperFileStorageKey(paperA, randomUUID()),
        originalFilename: "rejected-ignored.pdf",
        mimeType: "application/pdf",
        fileSize: 5_000_000,
        checksumSha256: "c".repeat(64),
        accessType: "USER_UPLOAD",
        scanStatus: "REJECTED",
        uploadedBy: userId,
      },
    });

    const uniquePdfA = await makeCleanPdfBuffer("25th-slot-A");
    const uniquePdfB = await makeCleanPdfBuffer("25th-slot-B");

    // Fire 2 parallel uploads at Paper A and Paper B when 24/25 slots used -> Level 0 users lock allows exactly 1
    const parallelOutcomes = await Promise.allSettled([
      uploadUserPdfForPaper(
        {
          paperId: paperA,
          userId,
          rightsAttested: true,
          buffer: uniquePdfA,
          originalFilename: "slot-a.pdf",
        },
        { prisma, storage, enqueue: enqueueMock },
      ),
      uploadUserPdfForPaper(
        {
          paperId: paperB,
          userId,
          rightsAttested: true,
          buffer: uniquePdfB,
          originalFilename: "slot-b.pdf",
        },
        { prisma, storage, enqueue: enqueueMock },
      ),
    ]);

    const fulfilled = parallelOutcomes.filter((r) => r.status === "fulfilled");
    const rejected = parallelOutcomes.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
      code: "QUOTA_EXCEEDED",
      statusCode: 422,
    });

    const winnerId = (fulfilled[0] as PromiseFulfilledResult<typeof res1>).value.file.id;
    const winnerRow = await prisma.paperFile.findUniqueOrThrow({ where: { id: winnerId } });
    createdStorageKeys.push(winnerRow.storageKey);

    // 3. DB compensation check: upload to a nonexistent paper? Upload after paper delete or failing tx
    // Simulate DB failure after PutObject by supplying a fake paper row during initial check:
    const missingPaperId = randomUUID();
    const compensationSpy = vi.spyOn(storage, "uploadObject");
    await expect(
      uploadUserPdfForPaper(
        {
          paperId: missingPaperId,
          userId,
          rightsAttested: true,
          buffer: uniquePdfA,
        },
        {
          prisma: {
            paper: { findUnique: vi.fn().mockResolvedValue({ id: missingPaperId }) },
            $transaction: prisma.$transaction.bind(prisma),
          } as unknown as PrismaClient,
          storage,
          enqueue: enqueueMock,
        },
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    const uploadedCall = compensationSpy.mock.results.at(-1);
    if (uploadedCall?.type === "return") {
      const uploadedMeta = await uploadedCall.value;
      expect(
        await storage.objectExists({
          bucket: "uploads",
          storageKey: uploadedMeta.storageKey,
        }),
      ).toBe(false);
    }
    compensationSpy.mockRestore();
  });

  it("verifies live MinIO private bucket (403 unsigned), actual HTTP GET signed response headers, scan CLEAN/REJECTED, and 4-stage takedown preserving EvidenceCitation", async () => {
    const paperId = await createTestPaper("minio-live");
    const adminId = await createTestUser("minio-admin");
    const pdfBytes = await makeCleanPdfBuffer("live-minio");
    const enqueueMock = vi.fn().mockResolvedValue({ id: "scan-job", queueName: "paper-ingestion" });

    const uploaded = await uploadUserPdfForPaper(
      {
        paperId,
        userId: adminId,
        rightsAttested: true,
        buffer: pdfBytes,
        originalFilename: "live-reader-check.pdf",
      },
      { prisma, storage, enqueue: enqueueMock },
    );
    const dbFile = await prisma.paperFile.findUniqueOrThrow({
      where: { id: uploaded.file.id },
    });
    createdStorageKeys.push(dbFile.storageKey);

    // Direct unsigned HTTP access to MinIO bucket MUST fail with 403 Forbidden
    const endpoint = process.env.S3_ENDPOINT ?? "http://127.0.0.1:9000";
    const uploadsBucket = process.env.S3_BUCKET_UPLOADS ?? "knowvia-uploads";
    const unsignedUrl = `${endpoint.replace(/\/$/, "")}/${uploadsBucket}/${dbFile.storageKey}`;
    const unsignedResp = await fetch(unsignedUrl);
    expect(unsignedResp.status).toBe(403);

    // Run real worker scan handler (PDF -> CLEAN)
    const handler = createPaperIngestionHandler({
      prisma,
      storage,
      scanner: pdfStructuralScanner,
      enqueue: enqueueMock,
    });
    await handler({
      id: "scan-real-1",
      attemptsMade: 0,
      opts: { attempts: 3 },
      data: {
        kind: "SCAN_PAPER_FILE",
        paperId,
        paperFileId: dbFile.id,
        storageKey: dbFile.storageKey,
      },
    } as never);

    const scannedRow = await prisma.paperFile.findUniqueOrThrow({
      where: { id: dbFile.id },
    });
    expect(scannedRow.scanStatus).toBe("CLEAN");
    expect(scannedRow.scannedAt).not.toBeNull();

    // Generate signed URL and execute REAL HTTP GET against live MinIO/pgsty-silo container
    const accessInfo = await issuePaperFileAccessUrl(
      {
        paperId,
        fileId: dbFile.id,
        viewerUserId: adminId,
        disposition: "inline",
      },
      { prisma, storage },
    );
    expect(accessInfo.expiresInSeconds).toBe(120);

    const signedResp = await fetch(accessInfo.accessUrl);
    expect(signedResp.status).toBe(200);
    expect(signedResp.headers.get("content-type")).toBe("application/pdf");
    expect(signedResp.headers.get("content-disposition")).toContain(
      'filename="live-reader-check.pdf"',
    );
    const actualCacheControl = signedResp.headers.get("cache-control");
    expect(actualCacheControl).not.toBeNull();
    // Log exact live cache-control header returned by local container for honest reporting
    console.info("LIVE_MINIO_CACHE_CONTROL_HEADER:", actualCacheControl);
    const fetchedBytes = Buffer.from(await signedResp.arrayBuffer());
    expect(fetchedBytes.equals(pdfBytes)).toBe(true);

    // Create a linked PaperChunk + EvidenceCitation and verify 4-stage takedown preserves EvidenceCitation
    const run = await prisma.analysisRun.create({
      data: {
        id: randomUUID(),
        paperId,
        userId: adminId,
        analysisType: "PAPER_ANALYSIS",
        status: "COMPLETED",
        modelProvider: "mock",
        modelName: "mock-research-v1",
        promptVersion: "v1.0.0",
        language: "en",
      },
    });
    const section = await prisma.analysisSection.create({
      data: {
        id: randomUUID(),
        analysisRunId: run.id,
        sectionType: "FINDINGS",
        simpleContent: "Simple summary",
        detailedContent: "Detailed summary",
        academicContent: "Academic summary",
      },
    });
    const chunk = await prisma.paperChunk.create({
      data: {
        id: randomUUID(),
        paperId,
        paperFileId: dbFile.id,
        chunkIndex: 0,
        content: "Observed clinical effect size d = 0.64.",
        pageNumber: 7,
      },
    });
    const citation = await prisma.evidenceCitation.create({
      data: {
        id: randomUUID(),
        analysisSectionId: section.id,
        paperId,
        paperChunkId: chunk.id,
        claim: "Structured retrieval improves retention.",
        quote: "Observed clinical effect size d = 0.64.",
        pageNumber: 7,
        verificationStatus: "VERIFIED",
      },
    });

    const takedownRes = await deletePaperFile(
      {
        paperId,
        fileId: dbFile.id,
        actorUserId: adminId,
        actorRoles: ["ADMIN"],
        takedownReason: "Publisher request #2026-01",
      },
      { prisma, storage, enqueue: enqueueMock },
    );
    expect(takedownRes).toEqual({
      deleted: true,
      fileId: dbFile.id,
      storageDeleted: true,
      takedownStage: "FULLY_COMPLETED",
    });

    // Previously issued signed URL now returns 404 from live MinIO because physical object was deleted
    const postDeleteResp = await fetch(accessInfo.accessUrl);
    expect(postDeleteResp.status).toBe(404);

    // PaperChunk cascaded away, EvidenceCitation quote/pageNumber preserved with paperChunkId=null
    const remainingChunk = await prisma.paperChunk.findUnique({
      where: { id: chunk.id },
    });
    expect(remainingChunk).toBeNull();

    const preservedCitation = await prisma.evidenceCitation.findUniqueOrThrow({
      where: { id: citation.id },
    });
    expect(preservedCitation.paperChunkId).toBeNull();
    expect(preservedCitation.quote).toBe("Observed clinical effect size d = 0.64.");
    expect(preservedCitation.pageNumber).toBe(7);

    // Verify failed post-commit S3 delete scenario -> ACCESS_BLOCKED + cleanup job completes PHYSICALLY_DELETED
    const ephemeralSecretUrl =
      "https://publisher-cdn.example.org/doc.pdf?token=topsecret123&X-Amz-Signature=sig123";
    const acqRes = await executeExternalPdfAcquisition(
      { paperId, requestedByUserId: adminId },
      {
        prisma,
        storage,
        enqueue: enqueueMock,
        unpaywall: {
          hasConfiguredEmail: () => true,
          fetchPaperByExternalId: vi.fn().mockResolvedValue({
            provider: "UNPAYWALL",
            externalId: `10.9999/p24a-${RUN_ID}-minio-live`,
            doi: `10.9999/p24a-${RUN_ID}-minio-live`,
            title: "Acquired Test",
            subtitle: null,
            abstract: null,
            publicationYear: 2025,
            publicationDate: null,
            publisher: null,
            journalName: null,
            volume: null,
            issue: null,
            pageRange: null,
            paperType: null,
            language: null,
            authors: [],
            citationCount: null,
            openAccess: {
              isOpenAccess: true,
              status: "gold",
              oaUrl: ephemeralSecretUrl,
              license: "cc-by-4.0",
            },
            landingPageUrl: "https://publisher-cdn.example.org/landing",
            pdfUrl: ephemeralSecretUrl,
            sourceUrl: "https://api.unpaywall.org/v2/test",
            provenance: {
              provider: "UNPAYWALL",
              retrievedAt: new Date().toISOString(),
              externalId: "test",
              sourceUrl: "https://api.unpaywall.org/v2/test",
              fieldsProvided: ["openAccess"],
            },
          }),
        },
        fetchExternalPdf: vi.fn().mockResolvedValue({
          buffer: pdfBytes,
          fileSize: pdfBytes.byteLength,
          checksumSha256: uploaded.file.checksumSha256,
          redirectCount: 0,
          finalEphemeralUrl: ephemeralSecretUrl,
        }),
      },
    );
    expect(acqRes.status).toBe("QUEUED_SCAN");
    const acqFile = await prisma.paperFile.findUniqueOrThrow({
      where: { id: acqRes.paperFileId! },
    });
    createdStorageKeys.push(acqFile.storageKey);
    expect(acqFile.sourceProvider).toBe("UNPAYWALL");
    // Provenance URL stripped signed query parameters and fell back to landing page
    expect(acqFile.sourceUrl).toBe("https://publisher-cdn.example.org/landing");
    expect(acqFile.sourceUrl).not.toContain("topsecret123");

    // Simulate post-commit deleteObject failure during takedown
    const failOnceStorage = new S3StorageAdapter();
    vi.spyOn(failOnceStorage, "deleteObject").mockRejectedValueOnce(
      new AppError("SERVICE_UNAVAILABLE", "Simulated S3 outage"),
    );
    const failedS3Takedown = await deletePaperFile(
      {
        paperId,
        fileId: acqFile.id,
        actorUserId: adminId,
        actorRoles: ["ADMIN"],
        takedownReason: "S3 outage takedown test",
      },
      { prisma, storage: failOnceStorage, enqueue: enqueueMock },
    );
    expect(failedS3Takedown).toEqual({
      deleted: true,
      fileId: acqFile.id,
      storageDeleted: false,
      takedownStage: "ACCESS_BLOCKED",
    });
    expect(
      await storage.objectExists({ bucket: "uploads", storageKey: acqFile.storageKey }),
    ).toBe(true);

    // Execute queued CLEANUP_ORPHAN_OBJECT handler to physically remove from MinIO
    await handler({
      id: "cleanup-1",
      attemptsMade: 0,
      opts: { attempts: 3 },
      data: {
        kind: "CLEANUP_ORPHAN_OBJECT",
        bucket: "uploads",
        storageKey: acqFile.storageKey,
        reason: "TAKEDOWN_POST_COMMIT_DELETE_FAILED",
        paperFileId: acqFile.id,
      },
    } as never);
    expect(
      await storage.objectExists({ bucket: "uploads", storageKey: acqFile.storageKey }),
    ).toBe(false);

    // Ensure AuditLog never persisted ephemeral tokens
    const relatedAudits = await prisma.auditLog.findMany({
      where: { entityId: acqFile.id },
    });
    const serializedAudits = JSON.stringify(relatedAudits);
    expect(serializedAudits).not.toContain("topsecret123");
    expect(serializedAudits).not.toContain("X-Amz-Signature");
    expect(serializedAudits).toContain("PAPER_FILE_STORAGE_CLEANED");
  });
});
