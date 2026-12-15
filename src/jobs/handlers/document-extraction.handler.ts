import type { Job } from "bullmq";
import { z } from "zod";
import { pdfExtractionRunner } from "@/infrastructure/files/pdf-extraction-runner";
import type { ExtractionRunnerAdapter } from "@/infrastructure/files/pdf-extraction-runner";
import {
  getPrismaClient,
  type PrismaClient,
} from "@/infrastructure/database/prisma";
import {
  QUEUE_NAMES,
  enqueueJob,
} from "@/infrastructure/queue/queues";
import { storageAdapter } from "@/infrastructure/storage/s3-storage.adapter";
import type { ObjectStorageAdapter } from "@/infrastructure/storage/storage.interface";
import { logger } from "@/lib/logger";
import {
  RetryableExtractionError,
  executeExtractionBatch,
  finalizeExhaustedExtractionBatch,
} from "@/lib/research/extraction/paper-extraction.service";
import {
  reconcilePendingExtractions,
  type ReconcilePendingExtractionsDeps,
} from "./reconcile-pending-extractions";

const ExtractPaperFilePayloadSchema = z.object({
  kind: z.literal("EXTRACT_PAPER_FILE").optional(),
  paperId: z.string().uuid(),
  paperFileId: z.string().uuid(),
  storageKey: z.string().min(1).max(512),
  generationId: z.string().uuid().optional(),
  runToken: z.string().uuid().optional(),
  batchIndex: z.number().int().min(1).optional(),
  retryMode: z.enum(["FAILED_ONLY", "FULL"]).optional(),
  requestId: z.string().optional(),
});

const ReconcileExtractionsPayloadSchema = z.object({
  kind: z.literal("RECONCILE_PENDING_EXTRACTIONS"),
  requestId: z.string().optional(),
});

export interface DocumentExtractionHandlerDeps {
  prisma?: PrismaClient;
  storage?: ObjectStorageAdapter;
  enqueue?: typeof enqueueJob;
  runner?: ExtractionRunnerAdapter;
  ocrPageLimit?: number;
  now?: () => number;
  reconcileDeps?: ReconcilePendingExtractionsDeps;
}

export function createDocumentExtractionHandler(
  deps: DocumentExtractionHandlerDeps = {},
) {
  return async (job: Job): Promise<unknown> => {
    const rawKind = (job.data as { kind?: unknown } | undefined)?.kind;

    if (rawKind === "RECONCILE_PENDING_EXTRACTIONS") {
      const parsed = ReconcileExtractionsPayloadSchema.parse(job.data);
      return reconcilePendingExtractions({
        ...(deps.prisma ? { prisma: deps.prisma } : {}),
        ...(deps.storage ? { storage: deps.storage } : {}),
        ...(deps.enqueue ? { enqueue: deps.enqueue } : {}),
        ...(deps.now ? { now: deps.now } : {}),
        ...deps.reconcileDeps,
        ...(parsed.requestId ? { requestId: parsed.requestId } : {}),
      });
    }

    const parsed = ExtractPaperFilePayloadSchema.parse(job.data);
    return executeExtractionBatch(
      {
        paperId: parsed.paperId,
        paperFileId: parsed.paperFileId,
        storageKey: parsed.storageKey,
        generationId: parsed.generationId,
        runToken: parsed.runToken,
        batchIndex: parsed.batchIndex,
        retryMode: parsed.retryMode,
        requestId: parsed.requestId,
        attemptsMade: job.attemptsMade,
      },
      {
        prisma: deps.prisma,
        storage: deps.storage,
        enqueue: deps.enqueue,
        runner: deps.runner ?? pdfExtractionRunner,
        ocrPageLimit: deps.ocrPageLimit,
        now: deps.now,
      },
    );
  };
}

export async function handleTerminalExtractionFailure(
  job: Job | undefined,
  err: Error,
  deps: {
    prisma?: PrismaClient;
    storage?: ObjectStorageAdapter;
    enqueue?: typeof enqueueJob;
    now?: () => number;
  } = {},
): Promise<void> {
  if (!job) {
    return;
  }

  const maxAttempts = job.opts?.attempts ?? 3;
  if (job.attemptsMade < maxAttempts) {
    return;
  }

  const data = job.data as
    | {
        kind?: string;
        paperId?: string;
        paperFileId?: string;
        generationId?: string;
        runToken?: string;
        requestId?: string;
      }
    | undefined;

  if (
    !data ||
    (data.kind !== undefined && data.kind !== "EXTRACT_PAPER_FILE") ||
    !data.paperId ||
    !data.paperFileId
  ) {
    return;
  }

  const generationId =
    data.generationId ??
    (err instanceof RetryableExtractionError ? err.generationId : undefined);
  const runToken =
    data.runToken ??
    (err instanceof RetryableExtractionError ? err.runToken : undefined);

  try {
    await finalizeExhaustedExtractionBatch(
      {
        paperId: data.paperId,
        paperFileId: data.paperFileId,
        generationId,
        runToken,
        attemptsMade: job.attemptsMade,
        requestId: data.requestId,
      },
      {
        prisma: deps.prisma ?? getPrismaClient(),
        storage: deps.storage ?? storageAdapter,
        enqueue: deps.enqueue ?? enqueueJob,
        now: deps.now,
      },
    );
  } catch (finalizeErr) {
    logger.error(
      {
        queueName: QUEUE_NAMES.DOCUMENT_EXTRACTION,
        jobId: job.id,
        paperFileId: data.paperFileId,
        errorName:
          finalizeErr instanceof Error ? finalizeErr.name : "UnknownError",
      },
      "Failed to finalize exhausted extraction batch",
    );
  }
}
