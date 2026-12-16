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
import { logger } from "@/lib/logger";
import {
  CHUNKER_VERSION,
  CHUNK_RECONCILE_BATCH_SIZE,
  CHUNK_RECONCILE_GRACE_PERIOD_MS,
  CHUNK_RECONCILE_MAX_AUTO_AGE_MS,
  CHUNK_RECONCILE_MAX_AUTO_ATTEMPTS,
  CHUNK_RECONCILE_MAX_BATCHES_PER_SWEEP,
  CHUNK_RECONCILE_SWEEP_TIME_BUDGET_MS,
  formatManualRequiredChunkError,
  formatRetryableChunkError,
  isManualOrTerminalChunkError,
} from "@/lib/research/chunking/chunking-limits";
import {
  fetchPendingChunkReconcileBatch,
  hasCurrentGenerationChunks,
  updatePaperFileChunkingMetadata,
} from "@/lib/research/chunking/paper-chunk.repository";
import {
  CHUNK_STALE_LEASE_MS,
  buildAutoChunkDeduplicationId,
  buildManualChunkDeduplicationId,
} from "@/lib/research/chunking/paper-chunking.service";
import { parseExtractionMetadata } from "@/lib/research/extraction/extraction-limits";
import { recordPaperAuditLog } from "@/lib/research/files/audit-log.service";
import { findPaperFileForUpdateSkipLocked } from "@/lib/research/files/paper-file.repository";

let chunkReconcileInFlight = false;

export interface ReconcilePendingChunksResult {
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

export interface ReconcilePendingChunksDeps {
  prisma?: PrismaClient;
  createLockClient?: () => PrismaClient;
  enqueue?: typeof enqueueJob;
  queueInspector?: DeduplicatedQueueInspectLike;
  now?: () => number;
  batchSize?: number;
  maxBatches?: number;
  timeBudgetMs?: number;
  requestId?: string;
}

export function resetChunkReconcilerInFlightForTests(): void {
  chunkReconcileInFlight = false;
}

async function tryAcquireChunkSweepAdvisoryLock(
  lockClient: PrismaClient,
): Promise<boolean> {
  const rows = await lockClient.$queryRaw<Array<{ acquired: boolean }>>(
    Prisma.sql`SELECT pg_try_advisory_lock(hashtext('knowvia:reconcile_pending_chunks')) AS acquired`,
  );
  return Boolean(rows[0]?.acquired);
}

async function releaseChunkSweepAdvisoryLock(
  lockClient: PrismaClient,
): Promise<void> {
  await lockClient.$queryRaw(
    Prisma.sql`SELECT pg_advisory_unlock(hashtext('knowvia:reconcile_pending_chunks'))`,
  );
}

export async function reconcilePendingChunks(
  deps: ReconcilePendingChunksDeps = {},
): Promise<ReconcilePendingChunksResult> {
  if (chunkReconcileInFlight) {
    return {
      status: "SKIPPED_IN_FLIGHT",
      inspectedCount: 0,
      requeuedCount: 0,
      exhaustedCount: 0,
      skippedActiveCount: 0,
      batchesProcessed: 0,
    };
  }

  chunkReconcileInFlight = true;
  const prisma = deps.prisma ?? getPrismaClient();
  const lockClient = (deps.createLockClient ?? createReconcilerLockClient)();
  const enqueue = deps.enqueue ?? enqueueJob;
  const nowFn = deps.now ?? Date.now;
  const batchSize = deps.batchSize ?? CHUNK_RECONCILE_BATCH_SIZE;
  const maxBatches = deps.maxBatches ?? CHUNK_RECONCILE_MAX_BATCHES_PER_SWEEP;
  const timeBudgetMs = deps.timeBudgetMs ?? CHUNK_RECONCILE_SWEEP_TIME_BUDGET_MS;

  let lockAcquired = false;

  try {
    lockAcquired = await tryAcquireChunkSweepAdvisoryLock(lockClient);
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
      sweepStart - CHUNK_RECONCILE_GRACE_PERIOD_MS,
    );
    const staleProcessingCutoffDate = new Date(
      sweepStart - CHUNK_STALE_LEASE_MS,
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

      const candidates = await fetchPendingChunkReconcileBatch(prisma, {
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
        const existingChunking = existingMeta?.chunking;

        const dedupCandidates: string[] = [];
        if (existingMeta?.generationId) {
          dedupCandidates.push(
            buildAutoChunkDeduplicationId(
              candidate.id,
              existingMeta.generationId,
            ),
          );
        }
        if (existingChunking?.chunkGenerationId) {
          dedupCandidates.push(
            buildManualChunkDeduplicationId(
              candidate.id,
              existingChunking.chunkGenerationId,
            ),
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
            lockedRow.accessType === "RESTRICTED_REFERENCE" ||
            (lockedRow.extractionStatus !== "COMPLETED" &&
              lockedRow.extractionStatus !== "PARTIAL") ||
            !lockedRow.extractionArtifactKey
          ) {
            return { action: "SKIP" as const };
          }

          const lockedMeta = parseExtractionMetadata(
            lockedRow.extractionMetadata,
          );
          const chunkMeta = lockedMeta?.chunking;
          if (isManualOrTerminalChunkError(chunkMeta?.lastError)) {
            return { action: "SKIP" as const };
          }

          const extractionGenId = lockedMeta?.generationId ?? randomUUID();
          if (
            chunkMeta?.status === "COMPLETED" &&
            (await hasCurrentGenerationChunks(
              tx,
              lockedRow.id,
              extractionGenId,
              CHUNKER_VERSION,
            ))
          ) {
            return { action: "SKIP" as const };
          }

          const attempts = chunkMeta?.reconcileAttempts ?? 0;
          const ageRef =
            lockedRow.extractedAt?.getTime() ?? lockedRow.createdAt.getTime();
          const ageMs = nowFn() - ageRef;

          if (
            attempts >= CHUNK_RECONCILE_MAX_AUTO_ATTEMPTS ||
            ageMs > CHUNK_RECONCILE_MAX_AUTO_AGE_MS
          ) {
            const exhaustedErr = formatManualRequiredChunkError(
              "CHUNK_RECONCILIATION_EXHAUSTED",
              attempts,
            );
            const nextChunkGenId = chunkMeta?.chunkGenerationId ?? randomUUID();
            await updatePaperFileChunkingMetadata(tx, lockedRow.id, {
              ...(lockedMeta ?? {
                schemaVersion: 1,
                generationId: extractionGenId,
                activeRunToken: null,
                batchIndex: 1,
                pageCount: null,
                textLayerPages: 0,
                ocrPages: 0,
                emptyPages: 0,
                failedPages: 0,
                pendingOcrPages: 0,
                lowConfidencePages: 0,
                avgOcrConfidence: null,
                usableCharsTotal: 0,
              }),
              chunking: {
                status: "FAILED",
                chunkerVersion: CHUNKER_VERSION,
                chunkGenerationId: nextChunkGenId,
                extractionGenerationId: extractionGenId,
                activeRunToken: null,
                chunkCount: chunkMeta?.chunkCount ?? 0,
                totalChunkChars: chunkMeta?.totalChunkChars ?? 0,
                partialCoverage: lockedRow.extractionStatus === "PARTIAL",
                startedAt: chunkMeta?.startedAt ?? null,
                completedAt: chunkMeta?.completedAt ?? null,
                lastError: exhaustedErr,
                reconcileAttempts: attempts,
              },
            });

            await recordPaperAuditLog(tx, {
              actorUserId: null,
              action: "PAPER_FILE_CHUNKING_RECONCILIATION_EXHAUSTED",
              entityType: "PaperFile",
              entityId: lockedRow.id,
              beforeState: { chunkStatus: chunkMeta?.status ?? null },
              afterState: {
                chunkStatus: "FAILED",
                lastError: exhaustedErr,
              },
            });

            return { action: "EXHAUSTED" as const };
          }

          const nextAttempts = attempts + 1;
          const chunkGenerationId = chunkMeta?.chunkGenerationId ?? randomUUID();
          const runToken = randomUUID();
          const retryErr = formatRetryableChunkError(
            "CHUNK_RECONCILED",
            nextAttempts,
          );

          await updatePaperFileChunkingMetadata(tx, lockedRow.id, {
            ...(lockedMeta ?? {
              schemaVersion: 1,
              generationId: extractionGenId,
              activeRunToken: null,
              batchIndex: 1,
              pageCount: null,
              textLayerPages: 0,
              ocrPages: 0,
              emptyPages: 0,
              failedPages: 0,
              pendingOcrPages: 0,
              lowConfidencePages: 0,
              avgOcrConfidence: null,
              usableCharsTotal: 0,
            }),
            chunking: {
              status: "PENDING",
              chunkerVersion: CHUNKER_VERSION,
              chunkGenerationId,
              extractionGenerationId: extractionGenId,
              activeRunToken: runToken,
              chunkCount: chunkMeta?.chunkCount ?? 0,
              totalChunkChars: chunkMeta?.totalChunkChars ?? 0,
              partialCoverage: lockedRow.extractionStatus === "PARTIAL",
              startedAt: null,
              completedAt: chunkMeta?.completedAt ?? null,
              lastError: retryErr,
              reconcileAttempts: nextAttempts,
            },
          });

          await recordPaperAuditLog(tx, {
            actorUserId: null,
            action: "PAPER_FILE_CHUNKING_RECONCILED",
            entityType: "PaperFile",
            entityId: lockedRow.id,
            beforeState: {
              chunkStatus: chunkMeta?.status ?? null,
              reconcileAttempts: attempts,
            },
            afterState: {
              chunkStatus: "PENDING",
              chunkGenerationId,
              extractionGenerationId: extractionGenId,
              reconcileAttempts: nextAttempts,
            },
          });

          return {
            action: "REQUEUE" as const,
            row: lockedRow,
            extractionGenerationId: extractionGenId,
            chunkGenerationId,
            runToken,
          };
        });

        if (plan.action === "EXHAUSTED") {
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
              kind: "CHUNK_PAPER_FILE",
              paperId: plan.row.paperId,
              paperFileId: plan.row.id,
              extractionGenerationId: plan.extractionGenerationId,
              chunkGenerationId: plan.chunkGenerationId,
              runToken: plan.runToken,
              forceRechunk: false,
              ...(deps.requestId ? { requestId: deps.requestId } : {}),
            },
            {
              deduplication: {
                id: buildManualChunkDeduplicationId(
                  plan.row.id,
                  plan.chunkGenerationId,
                ),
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
            "Aborting chunk reconciler sweep because Redis/BullMQ enqueue failed",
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
      await releaseChunkSweepAdvisoryLock(lockClient).catch(() => undefined);
    }
    await lockClient.$disconnect().catch(() => undefined);
    chunkReconcileInFlight = false;
  }
}
