import { randomUUID } from "node:crypto";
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
import {
  EXTRACTION_RECONCILE_BATCH_SIZE,
  EXTRACTION_RECONCILE_GRACE_PERIOD_MS,
  EXTRACTION_RECONCILE_MAX_AUTO_AGE_MS,
  EXTRACTION_RECONCILE_MAX_AUTO_ATTEMPTS,
  EXTRACTION_RECONCILE_MAX_BATCHES_PER_SWEEP,
  EXTRACTION_RECONCILE_SWEEP_TIME_BUDGET_MS,
  EXTRACTION_STALE_LEASE_MS,
  formatManualRequiredExtractionError,
  formatRetryableExtractionError,
  isManualOrTerminalExtractionError,
  parseExtractionMetadata,
} from "@/lib/research/extraction/extraction-limits";
import { finalizeExhaustedExtractionBatch } from "@/lib/research/extraction/paper-extraction.service";
import { buildExtractionMetadataSummary } from "@/lib/research/extraction/text-normalizer";
import { recordPaperAuditLog } from "@/lib/research/files/audit-log.service";
import {
  fetchPendingExtractionReconcileBatch,
  findPaperFileForUpdateSkipLocked,
} from "@/lib/research/files/paper-file.repository";

let extractionReconcileInFlight = false;

export interface ReconcilePendingExtractionsResult {
  status:
    | "COMPLETED"
    | "SKIPPED_IN_FLIGHT"
    | "SKIPPED_ADVISORY_LOCK"
    | "ABORTED_QUEUE_UNAVAILABLE";
  inspectedCount: number;
  requeuedCount: number;
  exhaustedCount: number;
  skippedActiveCount: number;
  batchesProcessed: number;
}

export interface ReconcilePendingExtractionsDeps {
  prisma?: PrismaClient;
  createLockClient?: () => PrismaClient;
  storage?: ObjectStorageAdapter;
  enqueue?: typeof enqueueJob;
  queueInspector?: DeduplicatedQueueInspectLike;
  now?: () => number;
  batchSize?: number;
  maxBatches?: number;
  timeBudgetMs?: number;
  requestId?: string;
}

export function resetExtractionReconcilerInFlightForTests(): void {
  extractionReconcileInFlight = false;
}

async function tryAcquireExtractionSweepAdvisoryLock(
  lockClient: PrismaClient,
): Promise<boolean> {
  const rows = await lockClient.$queryRaw<Array<{ acquired: boolean }>>(
    Prisma.sql`SELECT pg_try_advisory_lock(hashtext('knowvia:reconcile_pending_extractions')) AS acquired`,
  );
  return Boolean(rows[0]?.acquired);
}

async function releaseExtractionSweepAdvisoryLock(
  lockClient: PrismaClient,
): Promise<void> {
  await lockClient.$queryRaw(
    Prisma.sql`SELECT pg_advisory_unlock(hashtext('knowvia:reconcile_pending_extractions'))`,
  );
}

export async function reconcilePendingExtractions(
  deps: ReconcilePendingExtractionsDeps = {},
): Promise<ReconcilePendingExtractionsResult> {
  if (extractionReconcileInFlight) {
    return {
      status: "SKIPPED_IN_FLIGHT",
      inspectedCount: 0,
      requeuedCount: 0,
      exhaustedCount: 0,
      skippedActiveCount: 0,
      batchesProcessed: 0,
    };
  }

  extractionReconcileInFlight = true;
  const prisma = deps.prisma ?? getPrismaClient();
  const lockClient = (deps.createLockClient ?? createReconcilerLockClient)();
  const storage = deps.storage ?? storageAdapter;
  const enqueue = deps.enqueue ?? enqueueJob;
  const nowFn = deps.now ?? Date.now;
  const batchSize = deps.batchSize ?? EXTRACTION_RECONCILE_BATCH_SIZE;
  const maxBatches = deps.maxBatches ?? EXTRACTION_RECONCILE_MAX_BATCHES_PER_SWEEP;
  const timeBudgetMs =
    deps.timeBudgetMs ?? EXTRACTION_RECONCILE_SWEEP_TIME_BUDGET_MS;

  let lockAcquired = false;

  try {
    lockAcquired = await tryAcquireExtractionSweepAdvisoryLock(lockClient);
    if (!lockAcquired) {
      return {
        status: "SKIPPED_ADVISORY_LOCK",
        inspectedCount: 0,
        requeuedCount: 0,
        exhaustedCount: 0,
        skippedActiveCount: 0,
        batchesProcessed: 0,
      };
    }

    const queueInspector =
      deps.queueInspector ?? getQueue(QUEUE_NAMES.DOCUMENT_EXTRACTION);

    const sweepStart = nowFn();
    const pendingCutoffDate = new Date(
      sweepStart - EXTRACTION_RECONCILE_GRACE_PERIOD_MS,
    );
    const staleProcessingCutoffDate = new Date(
      sweepStart - EXTRACTION_STALE_LEASE_MS,
    );

    let cursorCreatedAt: Date | null = null;
    let cursorId: string | null = null;
    let inspectedCount = 0;
    let requeuedCount = 0;
    let exhaustedCount = 0;
    let skippedActiveCount = 0;
    let batchesProcessed = 0;
    let abortedQueueUnavailable = false;

    for (let batch = 0; batch < maxBatches; batch += 1) {
      if (nowFn() - sweepStart >= timeBudgetMs) {
        break;
      }

      const candidates = await fetchPendingExtractionReconcileBatch(prisma, {
        pendingCutoffDate,
        staleProcessingCutoffDate,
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

        const existingMeta = parseExtractionMetadata(
          candidate.extractionMetadata,
        );
        const dedupCandidates = [`extract:${candidate.id}`];
        if (existingMeta?.generationId && existingMeta.batchIndex) {
          dedupCandidates.push(
            `extract:${candidate.id}:${existingMeta.generationId}:b${existingMeta.batchIndex}`,
          );
        }

        let inFlight = false;
        for (const dedupId of dedupCandidates) {
          const check = await isDeduplicatedJobInFlight(queueInspector, dedupId);
          if (check.inFlight) {
            inFlight = true;
            break;
          }
        }
        if (inFlight) {
          skippedActiveCount += 1;
          continue;
        }

        const plan = await prisma.$transaction(async (tx) => {
          const lockedRow = await findPaperFileForUpdateSkipLocked(
            tx,
            candidate.id,
          );
          if (
            !lockedRow ||
            lockedRow.scanStatus !== "CLEAN" ||
            (lockedRow.extractionStatus !== "PENDING" &&
              lockedRow.extractionStatus !== "PROCESSING") ||
            isManualOrTerminalExtractionError(lockedRow.extractionError)
          ) {
            return { action: "SKIP" as const };
          }

          const lockedMeta = parseExtractionMetadata(
            lockedRow.extractionMetadata,
          );
          const attempts = lockedMeta?.reconcileAttempts ?? 0;
          const ageRef =
            lockedRow.scannedAt?.getTime() ?? lockedRow.createdAt.getTime();
          const ageMs = nowFn() - ageRef;

          if (
            attempts >= EXTRACTION_RECONCILE_MAX_AUTO_ATTEMPTS ||
            ageMs > EXTRACTION_RECONCILE_MAX_AUTO_AGE_MS
          ) {
            if (lockedRow.extractionStatus === "PENDING") {
              const exhaustedErr = formatManualRequiredExtractionError(
                "EXTRACTION_RECONCILIATION_EXHAUSTED",
                attempts,
              );
              await tx.paperFile.update({
                where: { id: lockedRow.id },
                data: {
                  extractionStatus: "FAILED",
                  extractionError: exhaustedErr,
                  extractedAt: new Date(nowFn()),
                },
              });
              await recordPaperAuditLog(tx, {
                actorUserId: null,
                action: "PAPER_FILE_EXTRACTION_RECONCILIATION_EXHAUSTED",
                entityType: "PaperFile",
                entityId: lockedRow.id,
                beforeState: { extractionStatus: lockedRow.extractionStatus },
                afterState: {
                  extractionStatus: "FAILED",
                  extractionError: exhaustedErr,
                },
              });
              return { action: "EXHAUSTED_PENDING" as const };
            }

            return {
              action: "FINALIZE_STALE_PROCESSING" as const,
              row: lockedRow,
              generationId: lockedMeta?.generationId,
              runToken: lockedMeta?.activeRunToken ?? undefined,
              attempts,
            };
          }

          const generationId = lockedMeta?.generationId ?? randomUUID();
          const batchIndex = lockedMeta?.batchIndex ?? 1;
          const nextRunToken = randomUUID();
          const nextAttempts = attempts + 1;

          const nextMeta = buildExtractionMetadataSummary({
            generationId,
            activeRunToken: nextRunToken,
            batchIndex,
            metrics: {
              overallMethod: "EMPTY",
              pageCount: lockedMeta?.pageCount ?? 0,
              textLayerPages: lockedMeta?.textLayerPages ?? 0,
              ocrPages: lockedMeta?.ocrPages ?? 0,
              emptyPageCount: lockedMeta?.emptyPages ?? 0,
              failedPageCount: lockedMeta?.failedPages ?? 0,
              pendingOcrPageCount: lockedMeta?.pendingOcrPages ?? 0,
              usablePageCount:
                (lockedMeta?.textLayerPages ?? 0) + (lockedMeta?.ocrPages ?? 0),
              lowConfidencePageCount: lockedMeta?.lowConfidencePages ?? 0,
              avgOcrConfidence: lockedMeta?.avgOcrConfidence ?? null,
              usableCharsTotal: lockedMeta?.usableCharsTotal ?? 0,
            },
            retryMode: lockedMeta?.retryMode,
            terminalReason: null,
            reconcileAttempts: nextAttempts,
            lastTelemetry: lockedMeta?.lastTelemetry,
          });

          const retryErr = formatRetryableExtractionError(
            "EXTRACTION_RECONCILED",
            nextAttempts,
          );

          await tx.paperFile.update({
            where: { id: lockedRow.id },
            data: {
              extractionStatus: "PENDING",
              extractionStartedAt: null,
              extractionError: retryErr,
              extractionMetadata: nextMeta,
            },
          });

          await recordPaperAuditLog(tx, {
            actorUserId: null,
            action: "PAPER_FILE_EXTRACTION_RECONCILED",
            entityType: "PaperFile",
            entityId: lockedRow.id,
            beforeState: {
              extractionStatus: lockedRow.extractionStatus,
              reconcileAttempts: attempts,
            },
            afterState: {
              extractionStatus: "PENDING",
              generationId,
              batchIndex,
              reconcileAttempts: nextAttempts,
            },
          });

          return {
            action: "REQUEUE" as const,
            row: lockedRow,
            generationId,
            runToken: nextRunToken,
            batchIndex,
            retryMode: lockedMeta?.retryMode,
          };
        });

        if (plan.action === "EXHAUSTED_PENDING") {
          exhaustedCount += 1;
          continue;
        }

        if (plan.action === "FINALIZE_STALE_PROCESSING") {
          await finalizeExhaustedExtractionBatch(
            {
              paperId: plan.row.paperId,
              paperFileId: plan.row.id,
              generationId: plan.generationId,
              runToken: plan.runToken,
              attemptsMade: plan.attempts,
              requestId: deps.requestId,
            },
            { prisma, storage, enqueue, now: nowFn },
          );
          exhaustedCount += 1;
          continue;
        }

        if (plan.action !== "REQUEUE") {
          continue;
        }

        try {
          await enqueue(
            QUEUE_NAMES.DOCUMENT_EXTRACTION,
            {
              kind: "EXTRACT_PAPER_FILE",
              paperId: plan.row.paperId,
              paperFileId: plan.row.id,
              storageKey: plan.row.storageKey,
              generationId: plan.generationId,
              runToken: plan.runToken,
              batchIndex: plan.batchIndex,
              retryMode: plan.retryMode,
              ...(deps.requestId ? { requestId: deps.requestId } : {}),
            },
            {
              deduplication: {
                id: `extract:${plan.row.id}:${plan.generationId}:b${plan.batchIndex}`,
              },
            },
          );
          requeuedCount += 1;
        } catch (enqueueErr) {
          logger.error(
            {
              paperFileId: plan.row.id,
              errorName:
                enqueueErr instanceof Error ? enqueueErr.name : "UnknownError",
            },
            "Aborting extraction reconciler sweep because Redis/BullMQ enqueue failed",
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
      status: abortedQueueUnavailable
        ? "ABORTED_QUEUE_UNAVAILABLE"
        : "COMPLETED",
      inspectedCount,
      requeuedCount,
      exhaustedCount,
      skippedActiveCount,
      batchesProcessed,
    };
  } finally {
    if (lockAcquired) {
      await releaseExtractionSweepAdvisoryLock(lockClient).catch(() => undefined);
    }
    await lockClient.$disconnect().catch(() => undefined);
    extractionReconcileInFlight = false;
  }
}
