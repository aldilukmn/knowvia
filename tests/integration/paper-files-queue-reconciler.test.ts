import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { Queue, Worker } from "bullmq";
import { PDFDocument, PDFName } from "pdf-lib";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  buildSingleConnectionDatabaseUrl,
  normalizeLocalDatabaseUrl,
} from "@/infrastructure/database/prisma";
import {
  enqueueJob,
  getBullMqConnectionOptions,
  QUEUE_NAMES,
} from "@/infrastructure/queue/queues";
import { buildPaperFileStorageKey, S3StorageAdapter } from "@/infrastructure/storage/s3-storage.adapter";
import type { ObjectStorageAdapter } from "@/infrastructure/storage/storage.interface";
import { createPaperIngestionHandler } from "@/jobs/handlers/paper-ingestion.handler";
import {
  reconcilePendingScans,
  resetReconcilerInFlightForTests,
} from "@/jobs/handlers/reconcile-pending-scans";
import { registerReconcileJobScheduler } from "@/jobs/worker";
import { hashPassword } from "@/lib/auth/password";
import { computeSha256Hex } from "@/lib/research/files/pdf-ingress-validator";
import { requestManualRescan } from "@/lib/research/files/paper-file.service";

function loadLocalEnv(): void {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!process.env.DATABASE_URL && fs.existsSync(envPath)) {
    process.loadEnvFile(envPath);
  }
}

loadLocalEnv();

const RUN_ID = randomUUID().replace(/-/g, "").slice(0, 8);

async function makeCleanPdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.addPage([300, 400]).drawText(`Queue test ${RUN_ID}`);
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

async function makeJsPdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.addPage([300, 400]);
  doc.catalog.set(
    PDFName.of("OpenAction"),
    doc.context.obj({ Type: "Action", S: "JavaScript", JS: doc.context.obj("1+1") }),
  );
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

describe("Phase 2.4A BullMQ Deduplication, Scheduler & Reconciler Integration", () => {
  let prisma: PrismaClient;
  const storage = new S3StorageAdapter();
  const createdPaperIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdStorageKeys: string[] = [];

  const createLockClient = () =>
    new PrismaClient({
      datasourceUrl: buildSingleConnectionDatabaseUrl(process.env.DATABASE_URL!),
    });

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
      await prisma.paperFile.deleteMany({ where: { paperId: { in: createdPaperIds } } });
      await prisma.paper.deleteMany({ where: { id: { in: createdPaperIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.auditLog.deleteMany({ where: { actorUserId: { in: createdUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await prisma.$disconnect();
  });

  it("allows /rescan after a failed job remains in Redis removeOnFail history and never retries active-content rejections", async () => {
    const connection = getBullMqConnectionOptions();
    const testQueueName = `p24a-test-${RUN_ID}`;
    const queue = new Queue(testQueueName, {
      connection,
      defaultJobOptions: {
        attempts: 2,
        backoff: { type: "fixed", delay: 50 },
        removeOnComplete: { count: 100 },
        removeOnFail: { count: 500 },
      },
    });

    const userId = randomUUID();
    await prisma.user.create({
      data: {
        id: userId,
        email: `q-${RUN_ID}@knowvia.test`,
        passwordHash: await hashPassword("Secret123!"),
      },
    });
    createdUserIds.push(userId);

    const paperId = randomUUID();
    await prisma.paper.create({
      data: {
        id: paperId,
        doi: `10.9999/q-${RUN_ID}`,
        title: `Queue Reconcile Paper ${RUN_ID}`,
      },
    });
    createdPaperIds.push(paperId);

    const cleanPdf = await makeCleanPdf();
    const fileId = randomUUID();
    const storageKey = buildPaperFileStorageKey(paperId, fileId);
    createdStorageKeys.push(storageKey);

    await storage.uploadObject({
      bucket: "uploads",
      storageKey,
      body: cleanPdf,
      contentType: "application/pdf",
    });

    await prisma.paperFile.create({
      data: {
        id: fileId,
        paperId,
        storageKey,
        originalFilename: "retry-after-fail.pdf",
        mimeType: "application/pdf",
        fileSize: cleanPdf.byteLength,
        checksumSha256: computeSha256Hex(cleanPdf),
        accessType: "USER_UPLOAD",
        scanStatus: "PENDING",
        uploadedBy: userId,
      },
    });

    let simulateScanOutage = true;
    const realHandler = createPaperIngestionHandler({ prisma, storage });

    const processedEvents: Array<{ id?: string; result?: unknown }> = [];
    const worker = new Worker(
      testQueueName,
      async (job) => {
        if (simulateScanOutage) {
          throw new Error("SCANNER_UNAVAILABLE");
        }
        const out = await realHandler(job);
        processedEvents.push({ id: job.id, result: out });
        return out;
      },
      { connection, concurrency: 2 },
    );

    try {
      const dedupId = `scan:${fileId}`;
      const firstJob = await queue.add(
        "SCAN_PAPER_FILE",
        { kind: "SCAN_PAPER_FILE", paperId, paperFileId: fileId, storageKey },
        { deduplication: { id: dedupId } },
      );

      // Duplicate add while active/waiting is deduplicated to the SAME job ID
      const dupJob = await queue.add(
        "SCAN_PAPER_FILE",
        { kind: "SCAN_PAPER_FILE", paperId, paperFileId: fileId, storageKey },
        { deduplication: { id: dedupId } },
      );
      expect(dupJob.id).toBe(firstJob.id);

      // Wait until firstJob finishes both attempts into Redis `failed` retention set (removeOnFail: 500)
      for (let i = 0; i < 60; i += 1) {
        const state = await queue.getJobState(firstJob.id!);
        if (state === "failed") break;
        await new Promise((r) => setTimeout(r, 100));
      }
      expect(await queue.getJobState(firstJob.id!)).toBe("failed");

      // Now scanner recovers -> manual /rescan must enqueue cleanly EVEN THOUGH failed job stays in Redis
      simulateScanOutage = false;
      const rescanRes = await requestManualRescan(
        {
          paperId,
          fileId,
          actorUserId: userId,
          actorRoles: ["USER"],
        },
        {
          prisma,
          queueInspector: queue,
          enqueue: (async (_qName, data, opts) => {
            const j = await queue.add(
              "SCAN_PAPER_FILE",
              data,
              opts?.deduplication ? { deduplication: opts.deduplication } : undefined,
            );
            return { id: j.id, queueName: _qName };
          }) as typeof enqueueJob,
        },
      );
      expect(rescanRes.queued).toBe(true);

      for (let i = 0; i < 60; i += 1) {
        const row = await prisma.paperFile.findUniqueOrThrow({ where: { id: fileId } });
        if (row.scanStatus === "CLEAN") break;
        await new Promise((r) => setTimeout(r, 100));
      }

      const cleanedRow = await prisma.paperFile.findUniqueOrThrow({ where: { id: fileId } });
      expect(cleanedRow.scanStatus).toBe("CLEAN");

      // Active-content rejection test: JS PDF -> REJECTED immediately with attemptsMade === 0 retry loop
      const jsPdf = await makeJsPdf();
      const badFileId = randomUUID();
      const badKey = buildPaperFileStorageKey(paperId, badFileId);
      createdStorageKeys.push(badKey);
      await storage.uploadObject({
        bucket: "uploads",
        storageKey: badKey,
        body: jsPdf,
        contentType: "application/pdf",
      });
      await prisma.paperFile.create({
        data: {
          id: badFileId,
          paperId,
          storageKey: badKey,
          originalFilename: "active-js.pdf",
          mimeType: "application/pdf",
          fileSize: jsPdf.byteLength,
          checksumSha256: computeSha256Hex(jsPdf),
          accessType: "USER_UPLOAD",
          scanStatus: "PENDING",
          uploadedBy: userId,
        },
      });

      const jsJob = await queue.add(
        "SCAN_PAPER_FILE",
        { kind: "SCAN_PAPER_FILE", paperId, paperFileId: badFileId, storageKey: badKey },
        { deduplication: { id: `scan:${badFileId}` } },
      );

      for (let i = 0; i < 60; i += 1) {
        const st = await queue.getJobState(jsJob.id!);
        if (st === "completed" || st === "failed") break;
        await new Promise((r) => setTimeout(r, 100));
      }
      // Security rejection completes cleanly (NOT failed/retried) and sets REJECTED
      expect(await queue.getJobState(jsJob.id!)).toBe("completed");
      const badRow = await prisma.paperFile.findUniqueOrThrow({ where: { id: badFileId } });
      expect(badRow.scanStatus).toBe("REJECTED");

      // /rescan must reject REJECTED files with 409
      await expect(
        requestManualRescan(
          { paperId, fileId: badFileId, actorUserId: userId, actorRoles: ["USER"] },
          { prisma, queueInspector: queue },
        ),
      ).rejects.toMatchObject({ statusCode: 409 });
    } finally {
      await worker.close();
      await queue.obliterate({ force: true });
      await queue.close();
    }
  });

  it("verifies Job Scheduler idempotency, dedicated connection_limit=1 advisory lock, keyset pagination, and S3 error classification", async () => {
    const connection = getBullMqConnectionOptions();
    const realQueue = new Queue(QUEUE_NAMES.PAPER_INGESTION, { connection });

    try {
      await registerReconcileJobScheduler(connection);
      await registerReconcileJobScheduler(connection);
      const schedulers = await realQueue.getJobSchedulers();
      const matching = schedulers.filter(
        (s) => s.key === "reconcile-pending-scans",
      );
      expect(matching).toHaveLength(1);
      const byKey = await realQueue.getJobScheduler("reconcile-pending-scans");
      expect(byKey?.name).toBe("RECONCILE_PENDING_SCANS");
      await realQueue.removeJobScheduler("reconcile-pending-scans");
    } finally {
      await realQueue.close();
    }

    // Parallel advisory lock contention test across two separate connection_limit=1 lock clients:
    const holderClient = createLockClient();
    await holderClient.$executeRaw`SELECT pg_advisory_lock(hashtext('knowvia:reconcile_pending_scans'))`;
    resetReconcilerInFlightForTests();

    try {
      const skippedRes = await reconcilePendingScans({
        prisma,
        createLockClient,
        storage,
        queueInspector: {
          getDeduplicationJobId: vi.fn().mockResolvedValue(null),
          getJobState: vi.fn().mockResolvedValue("unknown"),
        },
      });
      expect(skippedRes.status).toBe("SKIPPED_ADVISORY_LOCK");
    } finally {
      await holderClient.$queryRaw`SELECT pg_advisory_unlock(hashtext('knowvia:reconcile_pending_scans'))`;
      await holderClient.$disconnect();
    }

    // Create 3 old PENDING files to test keyset pagination (batchSize=2) + S3 404 vs 503 classification + attempt=3 exhaustion
    const paperId = randomUUID();
    await prisma.paper.create({
      data: { id: paperId, doi: `10.9999/rec-${RUN_ID}`, title: `Reconcile Batch ${RUN_ID}` },
    });
    createdPaperIds.push(paperId);

    const oldDate = new Date(Date.now() - 10 * 60_000);
    const fMissingId = randomUUID();
    const fUnavailableId = randomUUID();
    const fExistsId = randomUUID();
    const keyMissing = buildPaperFileStorageKey(paperId, fMissingId);
    const keyUnavail = buildPaperFileStorageKey(paperId, fUnavailableId);
    const keyExists = buildPaperFileStorageKey(paperId, fExistsId);

    await prisma.paperFile.createMany({
      data: [
        {
          id: fMissingId,
          paperId,
          storageKey: keyMissing,
          originalFilename: "missing-404.pdf",
          mimeType: "application/pdf",
          fileSize: 100,
          checksumSha256: "1".repeat(64),
          accessType: "OPEN_ACCESS",
          scanStatus: "PENDING",
          createdAt: new Date(oldDate.getTime() + 1000),
        },
        {
          id: fUnavailableId,
          paperId,
          storageKey: keyUnavail,
          originalFilename: "unavail-503.pdf",
          mimeType: "application/pdf",
          fileSize: 100,
          checksumSha256: "2".repeat(64),
          accessType: "OPEN_ACCESS",
          scanStatus: "PENDING",
          createdAt: new Date(oldDate.getTime() + 2000),
        },
        {
          id: fExistsId,
          paperId,
          storageKey: keyExists,
          originalFilename: "exists-queued.pdf",
          mimeType: "application/pdf",
          fileSize: 100,
          checksumSha256: "3".repeat(64),
          accessType: "OPEN_ACCESS",
          scanStatus: "PENDING",
          scanError: "RETRYABLE:SCANNER_TIMEOUT:attempt=2",
          createdAt: new Date(oldDate.getTime() + 3000),
        },
      ],
    });

    const mockStorage: Pick<ObjectStorageAdapter, "inspectObjectStatus"> = {
      inspectObjectStatus: vi.fn(async ({ storageKey }) => {
        if (storageKey === keyMissing) {
          return { status: "NOT_FOUND" as const, httpStatusCode: 404 };
        }
        if (storageKey === keyUnavail) {
          return { status: "UNAVAILABLE" as const, httpStatusCode: 503 };
        }
        return { status: "EXISTS" as const, httpStatusCode: 200 };
      }),
    };

    const enqueuedIds: string[] = [];
    resetReconcilerInFlightForTests();
    const sweep1 = await reconcilePendingScans({
      prisma,
      createLockClient,
      storage: mockStorage,
      batchSize: 2,
      maxBatches: 10,
      queueInspector: {
        getDeduplicationJobId: vi.fn().mockResolvedValue(null),
        getJobState: vi.fn().mockResolvedValue("unknown"),
      },
      enqueue: vi.fn(async (qName, data) => {
        if ("paperFileId" in data) enqueuedIds.push(data.paperFileId);
        return { id: "rec-job-1", queueName: qName };
      }) as unknown as typeof enqueueJob,
    });

    expect(sweep1.status).toBe("COMPLETED");
    expect(sweep1.rejectedMissingCount).toBe(1);
    expect(sweep1.requeuedCount).toBe(1);
    expect(sweep1.batchesProcessed).toBeGreaterThanOrEqual(2);
    expect(enqueuedIds).toEqual([fExistsId]);

    const rowMissing = await prisma.paperFile.findUniqueOrThrow({ where: { id: fMissingId } });
    expect(rowMissing.scanStatus).toBe("REJECTED");
    expect(rowMissing.scanError).toBe("STORAGE_OBJECT_MISSING");

    // 503 temporary outage MUST remain PENDING (never REJECTED)
    const rowUnavail = await prisma.paperFile.findUniqueOrThrow({ where: { id: fUnavailableId } });
    expect(rowUnavail.scanStatus).toBe("PENDING");
    expect(rowUnavail.scanError).toContain("RETRYABLE:STORAGE_UNAVAILABLE");

    // fExists now at attempt=3; next sweep marks it MANUAL_REQUIRED:SCAN_RETRY_EXHAUSTED
    resetReconcilerInFlightForTests();
    const sweep2 = await reconcilePendingScans({
      prisma,
      createLockClient,
      storage: mockStorage,
      batchSize: 10,
      queueInspector: {
        getDeduplicationJobId: vi.fn().mockResolvedValue(null),
        getJobState: vi.fn().mockResolvedValue("unknown"),
      },
      enqueue: vi.fn(),
    });
    expect(sweep2.exhaustedCount).toBe(1);
    const rowExistsExhausted = await prisma.paperFile.findUniqueOrThrow({ where: { id: fExistsId } });
    expect(rowExistsExhausted.scanStatus).toBe("PENDING");
    expect(rowExistsExhausted.scanError).toMatch(/^MANUAL_REQUIRED:SCAN_RETRY_EXHAUSTED/);
  });
});
