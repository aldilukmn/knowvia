import type { Job } from "bullmq";
import { z } from "zod";
import {
  getPrismaClient,
  type PrismaClient,
} from "@/infrastructure/database/prisma";
import { pdfStructuralScanner } from "@/infrastructure/files/pdf-structural-scanner";
import {
  QUEUE_NAMES,
  enqueueJob,
} from "@/infrastructure/queue/queues";
import { storageAdapter } from "@/infrastructure/storage/s3-storage.adapter";
import type { ObjectStorageAdapter } from "@/infrastructure/storage/storage.interface";
import { isAppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger";
import { recordPaperAuditLog } from "@/lib/research/files/audit-log.service";
import { scheduleAutomaticExtractionAfterScanClean } from "@/lib/research/extraction/paper-extraction.service";
import {
  MAX_PDF_UPLOAD_BYTES,
  formatRetryableScanError,
  parseRetryAttempt,
  sanitizeScanError,
} from "@/lib/research/files/file-limits";
import type { FileScannerAdapter } from "@/lib/research/files/file-scanner.interface";
import {
  countPaperFilesByStorageKey,
  findPaperFileById,
  markPaperFileScanClean,
  markPaperFileScanRejected,
  updatePendingScanError,
} from "@/lib/research/files/paper-file.repository";
import {
  buildCleanupDeduplicationId,
  executeExternalPdfAcquisition,
  type PaperFileServiceDeps,
} from "@/lib/research/files/paper-file.service";
import {
  reconcilePendingScans,
  type ReconcilePendingScansDeps,
} from "./reconcile-pending-scans";

const ScanPaperFilePayloadSchema = z.object({
  kind: z.literal("SCAN_PAPER_FILE"),
  paperId: z.string().uuid(),
  paperFileId: z.string().uuid(),
  storageKey: z.string().min(1).max(512),
  requestedByUserId: z.string().uuid().optional(),
  requestId: z.string().optional(),
});

const AcquireExternalPdfPayloadSchema = z.object({
  kind: z.literal("ACQUIRE_EXTERNAL_PDF"),
  paperId: z.string().uuid(),
  requestedByUserId: z.string().uuid().optional(),
  preferredProvider: z.enum(["UNPAYWALL", "OPENALEX"]).optional(),
  requestId: z.string().optional(),
});

const CleanupOrphanObjectPayloadSchema = z.object({
  kind: z.literal("CLEANUP_ORPHAN_OBJECT"),
  bucket: z.literal("uploads"),
  storageKey: z.string().min(1).max(512),
  reason: z.string().min(1).max(200),
  paperFileId: z.string().uuid().optional(),
  requestId: z.string().optional(),
});

const ReconcilePendingScansPayloadSchema = z.object({
  kind: z.literal("RECONCILE_PENDING_SCANS"),
  requestId: z.string().optional(),
});

export const PaperIngestionPayloadSchema = z.discriminatedUnion("kind", [
  ScanPaperFilePayloadSchema,
  AcquireExternalPdfPayloadSchema,
  CleanupOrphanObjectPayloadSchema,
  ReconcilePendingScansPayloadSchema,
]);

export interface PaperIngestionHandlerDeps {
  prisma?: PrismaClient;
  storage?: ObjectStorageAdapter;
  scanner?: FileScannerAdapter;
  enqueue?: typeof enqueueJob;
  acquisitionDeps?: PaperFileServiceDeps;
  reconcileDeps?: ReconcilePendingScansDeps;
}

async function handleScanPaperFile(
  payload: z.infer<typeof ScanPaperFilePayloadSchema>,
  deps: PaperIngestionHandlerDeps,
) {
  const prisma = deps.prisma ?? getPrismaClient();
  const storage = deps.storage ?? storageAdapter;
  const scanner = deps.scanner ?? pdfStructuralScanner;
  const enqueue = deps.enqueue ?? enqueueJob;

  const existing = await findPaperFileById(
    prisma,
    payload.paperId,
    payload.paperFileId,
  );
  if (!existing || existing.scanStatus !== "PENDING") {
    return {
      status: "NOOP",
      reason: existing ? `ALREADY_${existing.scanStatus}` : "FILE_NOT_FOUND",
    };
  }

  const attemptCount = parseRetryAttempt(existing.scanError);

  let buffer: Buffer;
  try {
    buffer = await storage.getObjectBuffer({
      bucket: "uploads",
      storageKey: existing.storageKey,
      maxBytes: MAX_PDF_UPLOAD_BYTES,
    });
  } catch (error) {
    if (isAppError(error) && error.statusCode === 404) {
      const updated = await markPaperFileScanRejected(
        prisma,
        existing.id,
        "STORAGE_OBJECT_MISSING",
      );
      if (updated) {
        await recordPaperAuditLog(prisma, {
          actorUserId: null,
          action: "PAPER_FILE_SCAN_REJECTED",
          entityType: "PaperFile",
          entityId: existing.id,
          beforeState: { scanStatus: "PENDING" },
          afterState: {
            scanStatus: "REJECTED",
            scanError: "STORAGE_OBJECT_MISSING",
          },
          requestId: payload.requestId,
        });
      }
      return { status: "REJECTED", reasonCode: "STORAGE_OBJECT_MISSING" };
    }

    if (isAppError(error) && error.code === "PAYLOAD_TOO_LARGE") {
      const updated = await markPaperFileScanRejected(
        prisma,
        existing.id,
        "PDF_TOO_LARGE",
      );
      if (updated) {
        await recordPaperAuditLog(prisma, {
          actorUserId: null,
          action: "PAPER_FILE_SCAN_REJECTED",
          entityType: "PaperFile",
          entityId: existing.id,
          beforeState: { scanStatus: "PENDING" },
          afterState: { scanStatus: "REJECTED", scanError: "PDF_TOO_LARGE" },
          requestId: payload.requestId,
        });
        await storage
          .deleteObject({ bucket: "uploads", storageKey: existing.storageKey })
          .catch(() => undefined);
      }
      return { status: "REJECTED", reasonCode: "PDF_TOO_LARGE" };
    }

    await updatePendingScanError(
      prisma,
      existing.id,
      formatRetryableScanError("STORAGE_UNAVAILABLE", attemptCount),
    ).catch(() => undefined);
    throw error;
  }

  const outcome = await scanner.scan({
    buffer,
    paperId: existing.paperId,
    paperFileId: existing.id,
  });

  if (outcome.verdict === "CLEAN") {
    const now = new Date();
    const transitioned = await prisma.$transaction(async (tx) => {
      const updated = await markPaperFileScanClean(tx, existing.id, now);
      if (!updated) {
        return false;
      }
      await recordPaperAuditLog(tx, {
        actorUserId: null,
        action: "PAPER_FILE_SCAN_CLEAN",
        entityType: "PaperFile",
        entityId: existing.id,
        beforeState: { scanStatus: "PENDING" },
        afterState: {
          scanStatus: "CLEAN",
          pageCount: outcome.details.pageCount,
          engine: outcome.details.engine,
        },
        requestId: payload.requestId,
      });
      return true;
    });

    if (transitioned) {
      await scheduleAutomaticExtractionAfterScanClean(
        {
          paperId: existing.paperId,
          paperFileId: existing.id,
          storageKey: existing.storageKey,
          requestId: payload.requestId,
        },
        enqueue,
      );
    }

    return {
      status: transitioned ? "CLEAN" : "NOOP",
      pageCount: outcome.details.pageCount,
    };
  }

  if (outcome.verdict === "REJECTED") {
    const safeReason = sanitizeScanError(outcome.reasonCode);
    const now = new Date();
    const transitioned = await prisma.$transaction(async (tx) => {
      const updated = await markPaperFileScanRejected(
        tx,
        existing.id,
        safeReason,
        now,
      );
      if (!updated) {
        return false;
      }
      await recordPaperAuditLog(tx, {
        actorUserId: null,
        action: "PAPER_FILE_SCAN_REJECTED",
        entityType: "PaperFile",
        entityId: existing.id,
        beforeState: { scanStatus: "PENDING" },
        afterState: {
          scanStatus: "REJECTED",
          scanError: safeReason,
        },
        requestId: payload.requestId,
      });
      return true;
    });

    if (transitioned) {
      try {
        await storage.deleteObject({
          bucket: "uploads",
          storageKey: existing.storageKey,
        });
        await recordPaperAuditLog(prisma, {
          actorUserId: null,
          action: "PAPER_FILE_STORAGE_CLEANED",
          entityType: "PaperFile",
          entityId: existing.id,
          afterState: { reason: "SCAN_REJECTED_CLEANUP" },
          requestId: payload.requestId,
        }).catch(() => undefined);
      } catch {
        await enqueue(
          QUEUE_NAMES.PAPER_INGESTION,
          {
            kind: "CLEANUP_ORPHAN_OBJECT",
            bucket: "uploads",
            storageKey: existing.storageKey,
            reason: "SCAN_REJECTED_DELETE_FAILED",
            paperFileId: existing.id,
            ...(payload.requestId ? { requestId: payload.requestId } : {}),
          },
          {
            deduplication: {
              id: buildCleanupDeduplicationId(existing.storageKey),
            },
          },
        ).catch(() => undefined);
      }
    }

    // Non-retryable security/format rejection resolves cleanly (NO BullMQ retries).
    return { status: "REJECTED", reasonCode: safeReason };
  }

  // INDETERMINATE -> fail-closed: remain PENDING, record RETRYABLE code, throw for BullMQ retry.
  const retryErr = formatRetryableScanError(outcome.reasonCode, attemptCount);
  await updatePendingScanError(prisma, existing.id, retryErr).catch(
    () => undefined,
  );
  throw new Error(retryErr);
}

async function handleCleanupOrphanObject(
  payload: z.infer<typeof CleanupOrphanObjectPayloadSchema>,
  deps: PaperIngestionHandlerDeps,
) {
  const prisma = deps.prisma ?? getPrismaClient();
  const storage = deps.storage ?? storageAdapter;

  const refCount = await countPaperFilesByStorageKey(prisma, payload.storageKey);
  if (refCount > 0) {
    logger.warn(
      {
        storageKey: payload.storageKey,
        refCount,
      },
      "Skipping orphan cleanup because storageKey is still referenced in database",
    );
    return { status: "SKIPPED_REFERENCED", refCount };
  }

  await storage.deleteObject({
    bucket: payload.bucket,
    storageKey: payload.storageKey,
  });

  if (payload.paperFileId) {
    await recordPaperAuditLog(prisma, {
      actorUserId: null,
      action: "PAPER_FILE_STORAGE_CLEANED",
      entityType: "PaperFile",
      entityId: payload.paperFileId,
      afterState: {
        takedownStage: "PHYSICALLY_DELETED",
        reason: payload.reason,
        storageKey: payload.storageKey,
      },
      requestId: payload.requestId,
    }).catch(() => undefined);
  }

  return { status: "CLEANED", storageKey: payload.storageKey };
}

export function createPaperIngestionHandler(
  deps: PaperIngestionHandlerDeps = {},
) {
  return async (job: Job): Promise<unknown> => {
    const rawKind = (job.data as { kind?: unknown } | undefined)?.kind;
    if (!rawKind) {
      logger.info(
        { jobId: job.id, attempt: job.attemptsMade + 1 },
        "Legacy paper-ingestion job acknowledged without action",
      );
      return { status: "LEGACY_ACKNOWLEDGED", jobId: job.id };
    }

    const parsed = PaperIngestionPayloadSchema.parse(job.data);

    switch (parsed.kind) {
      case "SCAN_PAPER_FILE":
        return handleScanPaperFile(parsed, deps);
      case "ACQUIRE_EXTERNAL_PDF":
        return executeExternalPdfAcquisition(parsed, {
          ...(deps.prisma ? { prisma: deps.prisma } : {}),
          ...(deps.storage ? { storage: deps.storage } : {}),
          ...(deps.enqueue ? { enqueue: deps.enqueue } : {}),
          ...deps.acquisitionDeps,
        });
      case "CLEANUP_ORPHAN_OBJECT":
        return handleCleanupOrphanObject(parsed, deps);
      case "RECONCILE_PENDING_SCANS":
        return reconcilePendingScans({
          ...(deps.prisma ? { prisma: deps.prisma } : {}),
          ...(deps.storage ? { storage: deps.storage } : {}),
          ...(deps.enqueue ? { enqueue: deps.enqueue } : {}),
          ...deps.reconcileDeps,
        });
    }
  };
}

export async function recordTerminalScanFailureAudit(
  job: Job | undefined,
  err: Error,
  prisma: PrismaClient = getPrismaClient(),
): Promise<void> {
  if (!job) {
    return;
  }
  const maxAttempts = job.opts?.attempts ?? 3;
  if (job.attemptsMade < maxAttempts) {
    return;
  }
  const data = job.data as { kind?: string; paperFileId?: string; requestId?: string } | undefined;
  if (data?.kind !== "SCAN_PAPER_FILE" || !data.paperFileId) {
    return;
  }

  try {
    const safeError = sanitizeScanError(err.message || err.name);
    await recordPaperAuditLog(prisma, {
      actorUserId: null,
      action: "PAPER_FILE_SCAN_FAILED",
      entityType: "PaperFile",
      entityId: data.paperFileId,
      afterState: {
        jobId: job.id ?? null,
        attemptsMade: job.attemptsMade,
        scanError: safeError,
      },
      requestId: data.requestId,
    });
  } catch (auditErr) {
    logger.warn(
      {
        paperFileId: data.paperFileId,
        errorName: auditErr instanceof Error ? auditErr.name : "UnknownError",
      },
      "Failed to record terminal scan failure audit log",
    );
  }
}
