import { Prisma } from "@prisma/client";
import {
  createReconcilerLockClient,
  getPrismaClient,
  type PrismaClient,
} from "@/infrastructure/database/prisma";
import {
  QUEUE_NAMES,
  enqueueJob,
  getQueue,
  isDeduplicatedJobInFlight,
  type DeduplicatedQueueInspectLike,
} from "@/infrastructure/queue/queues";
import { storageAdapter } from "@/infrastructure/storage/s3-storage.adapter";
import type { ObjectStorageAdapter } from "@/infrastructure/storage/storage.interface";
import { logger } from "@/lib/logger";
import { recordPaperAuditLog } from "@/lib/research/files/audit-log.service";
import {
  RECONCILE_BATCH_SIZE,
  RECONCILE_GRACE_PERIOD_MS,
  RECONCILE_MAX_AUTO_AGE_MS,
  RECONCILE_MAX_AUTO_ATTEMPTS,
  RECONCILE_MAX_BATCHES_PER_SWEEP,
  RECONCILE_SWEEP_TIME_BUDGET_MS,
  formatManualRequiredScanError,
  formatRetryableScanError,
  isManualOrTerminalScanError,
  parseRetryAttempt,
} from "@/lib/research/files/file-limits";
import {
  fetchPendingReconcileBatch,
  findPaperFileForUpdateSkipLocked,
} from "@/lib/research/files/paper-file.repository";

let reconciliationInFlight = false;

export interface ReconcilePendingScansResult {
  status:
    | "COMPLETED"
    | "SKIPPED_IN_FLIGHT"
    | "SKIPPED_ADVISORY_LOCK"
    | "ABORTED_QUEUE_UNAVAILABLE";
  inspectedCount: number;
  requeuedCount: number;
  rejectedMissingCount: number;
  exhaustedCount: number;
  skippedActiveCount: number;
  batchesProcessed: number;
}

export interface ReconcilePendingScansDeps {
  prisma?: PrismaClient;
  createLockClient?: () => PrismaClient;
  storage?: Pick<ObjectStorageAdapter, "inspectObjectStatus">;
  enqueue?: typeof enqueueJob;
  queueInspector?: DeduplicatedQueueInspectLike;
  now?: () => number;
  batchSize?: number;
  maxBatches?: number;
  timeBudgetMs?: number;
}

export function resetReconcilerInFlightForTests(): void {
  reconciliationInFlight = false;
}

async function tryAcquireSweepAdvisoryLock(
  lockClient: PrismaClient,
): Promise<boolean> {
  const rows = await lockClient.$queryRaw<Array<{ acquired: boolean }>>(
    Prisma.sql`SELECT pg_try_advisory_lock(hashtext('knowvia:reconcile_pending_scans')) AS acquired`,
  );
  return Boolean(rows[0]?.acquired);
}

async function releaseSweepAdvisoryLock(lockClient: PrismaClient): Promise<void> {
  await lockClient.$queryRaw(
    Prisma.sql`SELECT pg_advisory_unlock(hashtext('knowvia:reconcile_pending_scans'))`,
  );
}

export async function reconcilePendingScans(
  deps: ReconcilePendingScansDeps = {},
): Promise<ReconcilePendingScansResult> {
  if (reconciliationInFlight) {
    return {
      status: "SKIPPED_IN_FLIGHT",
      inspectedCount: 0,
      requeuedCount: 0,
      rejectedMissingCount: 0,
      exhaustedCount: 0,
      skippedActiveCount: 0,
      batchesProcessed: 0,
    };
  }

  reconciliationInFlight = true;
  const prisma = deps.prisma ?? getPrismaClient();
  const lockClient = (deps.createLockClient ?? createReconcilerLockClient)();
  const storage = deps.storage ?? storageAdapter;
  const enqueue = deps.enqueue ?? enqueueJob;
  const nowFn = deps.now ?? Date.now;
  const batchSize = deps.batchSize ?? RECONCILE_BATCH_SIZE;
  const maxBatches = deps.maxBatches ?? RECONCILE_MAX_BATCHES_PER_SWEEP;
  const timeBudgetMs = deps.timeBudgetMs ?? RECONCILE_SWEEP_TIME_BUDGET_MS;

  let lockAcquired = false;

  try {
    lockAcquired = await tryAcquireSweepAdvisoryLock(lockClient);
    if (!lockAcquired) {
      return {
        status: "SKIPPED_ADVISORY_LOCK",
        inspectedCount: 0,
        requeuedCount: 0,
        rejectedMissingCount: 0,
        exhaustedCount: 0,
        skippedActiveCount: 0,
        batchesProcessed: 0,
      };
    }

    const queueInspector =
      deps.queueInspector ?? getQueue(QUEUE_NAMES.PAPER_INGESTION);

    const sweepStart = nowFn();
    const cutoffDate = new Date(sweepStart - RECONCILE_GRACE_PERIOD_MS);
    let cursorCreatedAt: Date | null = null;
    let cursorId: string | null = null;

    let inspectedCount = 0;
    let requeuedCount = 0;
    let rejectedMissingCount = 0;
    let exhaustedCount = 0;
    let skippedActiveCount = 0;
    let batchesProcessed = 0;
    let abortedQueueUnavailable = false;

    for (let batch = 0; batch < maxBatches; batch += 1) {
      if (nowFn() - sweepStart >= timeBudgetMs) {
        break;
      }

      const candidates = await fetchPendingReconcileBatch(prisma, {
        cutoffDate,
        limit: batchSize,
        cursorCreatedAt,
        cursorId,
      });

      if (candidates.length === 0) {
        break;
      }

      batchesProcessed += 1;

      for (const candidate of candidates) {
        if (nowFn() - sweepStart >= timeBudgetMs) {
          break;
        }

        cursorCreatedAt = candidate.createdAt;
        cursorId = candidate.id;
        inspectedCount += 1;

        const dedupId = `scan:${candidate.id}`;
        const preflightFlight = await isDeduplicatedJobInFlight(
          queueInspector,
          dedupId,
        );
        if (preflightFlight.inFlight) {
          skippedActiveCount += 1;
          continue;
        }

        const storageCheck = await storage.inspectObjectStatus({
          bucket: "uploads",
          storageKey: candidate.storageKey,
        });

        if (storageCheck.status === "NOT_FOUND") {
          const markedRejected = await prisma.$transaction(async (tx) => {
            const lockedRow = await findPaperFileForUpdateSkipLocked(
              tx,
              candidate.id,
            );
            if (!lockedRow || lockedRow.scanStatus !== "PENDING") {
              return false;
            }
            const safeErr = "STORAGE_OBJECT_MISSING";
            await tx.paperFile.update({
              where: { id: lockedRow.id },
              data: {
                scanStatus: "REJECTED",
                scannedAt: new Date(nowFn()),
                scanError: safeErr,
              },
            });
            await recordPaperAuditLog(tx, {
              actorUserId: null,
              action: "PAPER_FILE_SCAN_REJECTED",
              entityType: "PaperFile",
              entityId: lockedRow.id,
              beforeState: {
                scanStatus: lockedRow.scanStatus,
                scanError: lockedRow.scanError,
              },
              afterState: {
                scanStatus: "REJECTED",
                scanError: safeErr,
              },
            });
            return true;
          });

          if (markedRejected) {
            rejectedMissingCount += 1;
          }
          continue;
        }

        if (storageCheck.status === "PERMISSION_DENIED") {
          await prisma.$transaction(async (tx) => {
            const lockedRow = await findPaperFileForUpdateSkipLocked(
              tx,
              candidate.id,
            );
            if (!lockedRow || lockedRow.scanStatus !== "PENDING") {
              return;
            }
            const attempt = parseRetryAttempt(lockedRow.scanError);
            const manualErr = formatManualRequiredScanError(
              "STORAGE_PERMISSION_DENIED",
              attempt,
            );
            await tx.paperFile.update({
              where: { id: lockedRow.id },
              data: { scanError: manualErr },
            });
            await recordPaperAuditLog(tx, {
              actorUserId: null,
              action: "PAPER_FILE_SCAN_RECONCILIATION_EXHAUSTED",
              entityType: "PaperFile",
              entityId: lockedRow.id,
              beforeState: { scanError: lockedRow.scanError },
              afterState: { scanError: manualErr, storageStatus: "PERMISSION_DENIED" },
            });
          });
          exhaustedCount += 1;
          continue;
        }

        if (
          storageCheck.status === "UNAVAILABLE" ||
          storageCheck.status === "TIMEOUT" ||
          storageCheck.status === "STORAGE_ERROR"
        ) {
          // Temporary storage failures NEVER mark REJECTED and NEVER exhaust retry accounting.
          await prisma.$transaction(async (tx) => {
            const lockedRow = await findPaperFileForUpdateSkipLocked(
              tx,
              candidate.id,
            );
            if (!lockedRow || lockedRow.scanStatus !== "PENDING") {
              return;
            }
            const attempt = parseRetryAttempt(lockedRow.scanError);
            const reason =
              storageCheck.status === "UNAVAILABLE"
                ? "STORAGE_UNAVAILABLE"
                : storageCheck.status === "TIMEOUT"
                  ? "STORAGE_TIMEOUT"
                  : "STORAGE_ERROR";
            await tx.paperFile.update({
              where: { id: lockedRow.id },
              data: {
                scanError: formatRetryableScanError(reason, attempt),
              },
            });
          });
          continue;
        }

        // storageCheck.status === "EXISTS" -> race-safe row lock + atomic attempt increment
        const plan = await prisma.$transaction(async (tx) => {
          const lockedRow = await findPaperFileForUpdateSkipLocked(
            tx,
            candidate.id,
          );
          if (
            !lockedRow ||
            lockedRow.scanStatus !== "PENDING" ||
            isManualOrTerminalScanError(lockedRow.scanError)
          ) {
            return { action: "SKIP" as const };
          }

          const inFlightCheck = await isDeduplicatedJobInFlight(
            queueInspector,
            dedupId,
          );
          if (inFlightCheck.inFlight) {
            return { action: "SKIP_ACTIVE" as const };
          }

          const attempt = parseRetryAttempt(lockedRow.scanError);
          const ageMs = nowFn() - lockedRow.createdAt.getTime();
          if (
            attempt >= RECONCILE_MAX_AUTO_ATTEMPTS ||
            ageMs > RECONCILE_MAX_AUTO_AGE_MS
          ) {
            const manualErr = formatManualRequiredScanError(
              "SCAN_RETRY_EXHAUSTED",
              attempt,
            );
            await tx.paperFile.update({
              where: { id: lockedRow.id },
              data: { scanError: manualErr },
            });
            await recordPaperAuditLog(tx, {
              actorUserId: null,
              action: "PAPER_FILE_SCAN_RECONCILIATION_EXHAUSTED",
              entityType: "PaperFile",
              entityId: lockedRow.id,
              beforeState: { scanError: lockedRow.scanError },
              afterState: { scanError: manualErr, ageMs },
            });
            return { action: "EXHAUSTED" as const };
          }

          const nextAttempt = attempt + 1;
          const queuedErr = formatRetryableScanError(
            "RECONCILE_QUEUED",
            nextAttempt,
          );
          await tx.paperFile.update({
            where: { id: lockedRow.id },
            data: { scanError: queuedErr },
          });
          await recordPaperAuditLog(tx, {
            actorUserId: null,
            action: "PAPER_FILE_SCAN_RECONCILED",
            entityType: "PaperFile",
            entityId: lockedRow.id,
            beforeState: { scanError: lockedRow.scanError },
            afterState: {
              attempt: nextAttempt,
              deduplicationId: dedupId,
              uploadedBy: lockedRow.uploadedBy,
            },
          });

          return {
            action: "ENQUEUE" as const,
            paperId: lockedRow.paperId,
            paperFileId: lockedRow.id,
            storageKey: lockedRow.storageKey,
            requestedByUserId: lockedRow.uploadedBy ?? undefined,
          };
        });

        if (plan.action === "SKIP_ACTIVE") {
          skippedActiveCount += 1;
          continue;
        }
        if (plan.action === "EXHAUSTED") {
          exhaustedCount += 1;
          continue;
        }
        if (plan.action !== "ENQUEUE") {
          continue;
        }

        try {
          await enqueue(
            QUEUE_NAMES.PAPER_INGESTION,
            {
              kind: "SCAN_PAPER_FILE",
              paperId: plan.paperId,
              paperFileId: plan.paperFileId,
              storageKey: plan.storageKey,
              ...(plan.requestedByUserId
                ? { requestedByUserId: plan.requestedByUserId }
                : {}),
            },
            {
              deduplication: { id: dedupId },
            },
          );
          requeuedCount += 1;
        } catch (enqueueErr) {
          logger.error(
            {
              paperFileId: plan.paperFileId,
              errorName:
                enqueueErr instanceof Error ? enqueueErr.name : "UnknownError",
            },
            "Reconciler aborted sweep after Redis enqueue failure",
          );
          abortedQueueUnavailable = true;
          break;
        }
      }

      if (abortedQueueUnavailable || candidates.length < batchSize) {
        break;
      }
    }

    return {
      status: abortedQueueUnavailable ? "ABORTED_QUEUE_UNAVAILABLE" : "COMPLETED",
      inspectedCount,
      requeuedCount,
      rejectedMissingCount,
      exhaustedCount,
      skippedActiveCount,
      batchesProcessed,
    };
  } finally {
    if (lockAcquired) {
      await releaseSweepAdvisoryLock(lockClient).catch(() => undefined);
    }
    await lockClient.$disconnect().catch(() => undefined);
    reconciliationInFlight = false;
  }
}
