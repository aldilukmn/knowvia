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
import type { ChunkSwapCitationReconciler } from "@/lib/research/chunking/paper-chunk.repository";
import {
  RetryableChunkingError,
  executePaperChunkingJob,
  finalizeExhaustedChunkingJob,
  scheduleAutomaticChunkingAfterExtraction,
} from "@/lib/research/chunking/paper-chunking.service";
import {
  RetryableExtractionError,
  executeExtractionBatch,
  finalizeExhaustedExtractionBatch,
} from "@/lib/research/extraction/paper-extraction.service";
import {
  reconcilePendingChunks,
  type ReconcilePendingChunksDeps,
} from "./reconcile-pending-chunks";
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

const ChunkPaperFilePayloadSchema = z.object({
  kind: z.literal("CHUNK_PAPER_FILE"),
  paperId: z.string().uuid(),
  paperFileId: z.string().uuid(),
  extractionGenerationId: z.string().uuid().optional(),
  chunkGenerationId: z.string().uuid().optional(),
  runToken: z.string().uuid().optional(),
  forceRechunk: z.boolean().optional(),
  requestedByUserId: z.string().uuid().optional(),
  requestId: z.string().optional(),
});

const ReconcileChunksPayloadSchema = z.object({
  kind: z.literal("RECONCILE_PENDING_CHUNKS"),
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
  reconcileChunksDeps?: ReconcilePendingChunksDeps;
  reconcileCitations?: ChunkSwapCitationReconciler;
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

    if (rawKind === "RECONCILE_PENDING_CHUNKS") {
      const parsed = ReconcileChunksPayloadSchema.parse(job.data);
      return reconcilePendingChunks({
        ...(deps.prisma ? { prisma: deps.prisma } : {}),
        ...(deps.enqueue ? { enqueue: deps.enqueue } : {}),
        ...(deps.now ? { now: deps.now } : {}),
        ...deps.reconcileChunksDeps,
        ...(parsed.requestId ? { requestId: parsed.requestId } : {}),
      });
    }

    if (rawKind === "CHUNK_PAPER_FILE") {
      const parsed = ChunkPaperFilePayloadSchema.parse(job.data);
      return executePaperChunkingJob(
        {
          paperId: parsed.paperId,
          paperFileId: parsed.paperFileId,
          extractionGenerationId: parsed.extractionGenerationId,
          chunkGenerationId: parsed.chunkGenerationId,
          runToken: parsed.runToken,
          forceRechunk: parsed.forceRechunk,
          requestedByUserId: parsed.requestedByUserId,
          requestId: parsed.requestId,
          attemptsMade: job.attemptsMade,
        },
        {
          prisma: deps.prisma,
          storage: deps.storage,
          enqueue: deps.enqueue,
          reconcileCitations: deps.reconcileCitations,
          now: deps.now,
        },
      );
    }

    const parsed = ExtractPaperFilePayloadSchema.parse(job.data);
    const extractionResult = await executeExtractionBatch(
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

    if (
      extractionResult.status === "COMPLETED" ||
      extractionResult.status === "PARTIAL"
    ) {
      await scheduleAutomaticChunkingAfterExtraction(
        {
          paperId: parsed.paperId,
          paperFileId: parsed.paperFileId,
          extractionGenerationId: extractionResult.generationId,
          requestId: parsed.requestId,
        },
        deps.enqueue ?? enqueueJob,
      );
    }

    return extractionResult;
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
        extractionGenerationId?: string;
        runToken?: string;
        requestId?: string;
      }
    | undefined;

  if (!data || !data.paperId || !data.paperFileId) {
    return;
  }

  if (data.kind === "CHUNK_PAPER_FILE") {
    const extractionGenerationId =
      data.extractionGenerationId ??
      (err instanceof RetryableChunkingError
        ? err.extractionGenerationId
        : undefined);
    const runToken =
      data.runToken ??
      (err instanceof RetryableChunkingError ? err.runToken : undefined);

    try {
      await finalizeExhaustedChunkingJob(
        {
          paperId: data.paperId,
          paperFileId: data.paperFileId,
          extractionGenerationId,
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
        "Failed to finalize exhausted chunking job",
      );
    }
    return;
  }

  if (data.kind !== undefined && data.kind !== "EXTRACT_PAPER_FILE") {
    return;
  }

  const generationId =
    data.generationId ??
    (err instanceof RetryableExtractionError ? err.generationId : undefined);
  const runToken =
    data.runToken ??
    (err instanceof RetryableExtractionError ? err.runToken : undefined);

  try {
    const finalized = await finalizeExhaustedExtractionBatch(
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

    if (finalized.status === "PARTIAL" && generationId) {
      await scheduleAutomaticChunkingAfterExtraction(
        {
          paperId: data.paperId,
          paperFileId: data.paperFileId,
          extractionGenerationId: generationId,
          requestId: data.requestId,
        },
        deps.enqueue ?? enqueueJob,
      );
    }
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
