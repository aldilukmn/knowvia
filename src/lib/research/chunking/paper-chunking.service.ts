import { randomUUID } from "node:crypto";
import type { RoleName } from "@prisma/client";
import { lockPapersInOrder } from "@/infrastructure/database/locking";
import {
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
import { AppError, isAppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger";
import {
  type ChunkingMetadataSummary,
  type ChunkingStatus,
  type ExtractionMetadataSummary,
  parseExtractionMetadata,
} from "@/lib/research/extraction/extraction-limits";
import { readValidatedExtractionArtifactForChunking } from "@/lib/research/extraction/paper-extraction.service";
import { reconcileCitationsOnChunkSwap } from "@/lib/research/evidence/evidence-citation.service";
import { recordPaperAuditLog } from "@/lib/research/files/audit-log.service";
import {
  findPaperFileById,
  findPaperFileForUpdate,
  listVisiblePaperFiles,
} from "@/lib/research/files/paper-file.repository";
import { chunkExtractionDocument } from "./academic-chunker";
import {
  CHUNKER_VERSION,
  CHUNK_RECONCILE_BATCH_SIZE,
  formatManualRequiredChunkError,
  formatRetryableChunkError,
  formatTerminalChunkError,
  type PaperChunkBlockType,
  type PaperChunkSourcePageSpan,
} from "./chunking-limits";
import {
  type ChunkSwapCitationReconciler,
  extractParsedChunkMetadata,
  hasCurrentGenerationChunks,
  queryVisiblePaperChunks,
  replaceFileChunksAtomically,
  updatePaperFileChunkingMetadata,
} from "./paper-chunk.repository";

export const CHUNK_STALE_LEASE_MS = 300_000;

export interface PaperChunkingServiceDeps {
  prisma?: PrismaClient;
  storage?: ObjectStorageAdapter;
  enqueue?: typeof enqueueJob;
  queueInspector?: DeduplicatedQueueInspectLike;
  reconcileCitations?: ChunkSwapCitationReconciler;
  now?: () => number;
}

export interface PublicPaperChunkDto {
  id: string;
  paperId: string;
  paperFileId: string;
  chunkIndex: number;
  section: string | null;
  headingFull: string | null;
  pageNumber: number | null;
  startPage: number | null;
  endPage: number | null;
  sourcePagesSummary: Array<
    Pick<
      PaperChunkSourcePageSpan,
      "pageNumber" | "method" | "ocrConfidence" | "precision" | "includesOverlap"
    >
  >;
  blockType: PaperChunkBlockType | null;
  content: string;
  overlapCharCount: number;
  partialExtractionCoverage: boolean;
  createdAt: string | null;
}

export class RetryableChunkingError extends Error {
  readonly chunkGenerationId: string;
  readonly extractionGenerationId: string;
  readonly runToken: string;
  readonly reasonCode: string;

  constructor(input: {
    message: string;
    chunkGenerationId: string;
    extractionGenerationId: string;
    runToken: string;
    reasonCode: string;
  }) {
    super(input.message);
    this.name = "RetryableChunkingError";
    this.chunkGenerationId = input.chunkGenerationId;
    this.extractionGenerationId = input.extractionGenerationId;
    this.runToken = input.runToken;
    this.reasonCode = input.reasonCode;
  }
}

export function buildAutoChunkDeduplicationId(
  paperFileId: string,
  extractionGenerationId: string,
): string {
  return `chunk:${paperFileId}:${extractionGenerationId}:${CHUNKER_VERSION}`;
}

export function buildManualChunkDeduplicationId(
  paperFileId: string,
  chunkGenerationId: string,
): string {
  return `chunk:${paperFileId}:manual:${chunkGenerationId}`;
}

function buildUpdatedExtractionMetaWithChunking(
  existing: ExtractionMetadataSummary | null,
  fallbackExtractionGenId: string,
  chunking: ChunkingMetadataSummary,
): ExtractionMetadataSummary {
  if (existing) {
    return {
      ...existing,
      chunking,
    };
  }
  return {
    schemaVersion: 1,
    generationId: fallbackExtractionGenId,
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
    chunking,
  };
}

async function isChunkingJobActiveInQueue(
  queueInspector: DeduplicatedQueueInspectLike,
  fileId: string,
  extractionGenId: string | undefined,
  chunkMeta: ChunkingMetadataSummary | undefined,
): Promise<boolean> {
  const candidates: string[] = [];
  if (extractionGenId) {
    candidates.push(buildAutoChunkDeduplicationId(fileId, extractionGenId));
  }
  if (chunkMeta?.chunkGenerationId) {
    candidates.push(
      buildManualChunkDeduplicationId(fileId, chunkMeta.chunkGenerationId),
    );
  }

  for (const dedupId of candidates) {
    const state = await isDeduplicatedJobInFlight(queueInspector, dedupId);
    if (state.inFlight) {
      return true;
    }
  }
  return false;
}

export async function scheduleAutomaticChunkingAfterExtraction(
  input: {
    paperId: string;
    paperFileId: string;
    extractionGenerationId: string;
    requestId?: string;
  },
  enqueue: typeof enqueueJob = enqueueJob,
): Promise<void> {
  try {
    await enqueue(
      QUEUE_NAMES.DOCUMENT_EXTRACTION,
      {
        kind: "CHUNK_PAPER_FILE",
        paperId: input.paperId,
        paperFileId: input.paperFileId,
        extractionGenerationId: input.extractionGenerationId,
        forceRechunk: false,
        ...(input.requestId ? { requestId: input.requestId } : {}),
      },
      {
        deduplication: {
          id: buildAutoChunkDeduplicationId(
            input.paperFileId,
            input.extractionGenerationId,
          ),
        },
      },
    );
  } catch (error) {
    logger.warn(
      {
        paperId: input.paperId,
        paperFileId: input.paperFileId,
        extractionGenerationId: input.extractionGenerationId,
        errorName: error instanceof Error ? error.name : "UnknownError",
      },
      "Post-extraction automatic CHUNK_PAPER_FILE enqueue failed; reconciler will recover",
    );
  }
}

export async function requestManualChunking(
  input: {
    paperId: string;
    fileId: string;
    actorUserId: string;
    actorRoles: readonly RoleName[];
    forceRechunk?: boolean;
    requestId?: string;
  },
  deps: PaperChunkingServiceDeps = {},
): Promise<{
  queued: boolean;
  alreadyInFlight: boolean;
  alreadyCompleted: boolean;
  fileId: string;
  chunkStatus: ChunkingStatus;
  forceRechunk: boolean;
}> {
  const prisma = deps.prisma ?? getPrismaClient();
  const enqueue = deps.enqueue ?? enqueueJob;
  const queueInspector =
    deps.queueInspector ?? getQueue(QUEUE_NAMES.DOCUMENT_EXTRACTION);
  const nowFn = deps.now ?? Date.now;
  const forceRechunk = input.forceRechunk ?? false;

  const isAdmin = input.actorRoles.includes("ADMIN");
  const isEditorOrAdmin = isAdmin || input.actorRoles.includes("EDITOR");

  const txResult = await prisma.$transaction(async (tx) => {
    const row = await findPaperFileForUpdate(tx, input.paperId, input.fileId);
    if (!row) {
      throw new AppError("NOT_FOUND", "Paper file was not found.", {
        statusCode: 404,
      });
    }

    if (row.accessType === "RESTRICTED_REFERENCE") {
      throw new AppError(
        "FORBIDDEN",
        "Restricted reference files cannot be chunked.",
        { statusCode: 403 },
      );
    }

    if (row.accessType === "USER_UPLOAD") {
      const isOwner =
        row.uploadedBy !== null && row.uploadedBy === input.actorUserId;
      if (!isOwner && !isAdmin) {
        throw new AppError(
          "FORBIDDEN",
          "You do not have permission to chunk this private file.",
          { statusCode: 403 },
        );
      }
    } else if (!isEditorOrAdmin) {
      throw new AppError(
        "FORBIDDEN",
        "Only editors or administrators may trigger chunking on shared files.",
        { statusCode: 403 },
      );
    }

    if (row.scanStatus !== "CLEAN") {
      throw new AppError(
        "INVALID_STATE_TRANSITION",
        "Only CLEAN files may be queued for chunking.",
        {
          statusCode: 409,
          details: [{ scanStatus: row.scanStatus }],
        },
      );
    }

    if (
      row.extractionStatus !== "COMPLETED" &&
      row.extractionStatus !== "PARTIAL"
    ) {
      throw new AppError(
        "INVALID_STATE_TRANSITION",
        "Files can only be chunked after COMPLETED or PARTIAL extraction.",
        {
          statusCode: 409,
          details: [{ extractionStatus: row.extractionStatus }],
        },
      );
    }

    if (!row.extractionArtifactKey) {
      throw new AppError(
        "INVALID_STATE_TRANSITION",
        "Extraction artifact is missing for this file.",
        { statusCode: 409 },
      );
    }

    const fileMeta = parseExtractionMetadata(row.extractionMetadata);
    const extractionGenerationId = fileMeta?.generationId ?? randomUUID();
    const existingChunking = fileMeta?.chunking;

    if (existingChunking?.status === "PROCESSING") {
      const inFlight = await isChunkingJobActiveInQueue(
        queueInspector,
        row.id,
        extractionGenerationId,
        existingChunking,
      );
      const startedMs = existingChunking.startedAt
        ? Date.parse(existingChunking.startedAt)
        : 0;
      const isFresh =
        Number.isFinite(startedMs) && nowFn() - startedMs < CHUNK_STALE_LEASE_MS;
      if (inFlight || isFresh) {
        return {
          outcome: "IN_FLIGHT" as const,
          row,
          chunkStatus: existingChunking.status,
        };
      }
    }

    if (!forceRechunk && existingChunking?.status === "COMPLETED") {
      const currentReady = await hasCurrentGenerationChunks(
        tx,
        row.id,
        extractionGenerationId,
        CHUNKER_VERSION,
      );
      if (currentReady) {
        return {
          outcome: "COMPLETED" as const,
          row,
          chunkStatus: "COMPLETED" as const,
        };
      }
    }

    const chunkGenerationId = randomUUID();
    const runToken = randomUUID();
    const nextChunking: ChunkingMetadataSummary = {
      status: "PENDING",
      chunkerVersion: CHUNKER_VERSION,
      chunkGenerationId,
      extractionGenerationId,
      activeRunToken: runToken,
      chunkCount: existingChunking?.chunkCount ?? 0,
      totalChunkChars: existingChunking?.totalChunkChars ?? 0,
      partialCoverage: row.extractionStatus === "PARTIAL",
      startedAt: null,
      completedAt: existingChunking?.completedAt ?? null,
      lastError: null,
      reconcileAttempts: 0,
    };

    const nextMeta = buildUpdatedExtractionMetaWithChunking(
      fileMeta,
      extractionGenerationId,
      nextChunking,
    );

    await updatePaperFileChunkingMetadata(tx, row.id, nextMeta);

    await recordPaperAuditLog(tx, {
      actorUserId: input.actorUserId,
      action: "PAPER_FILE_CHUNKING_QUEUED",
      entityType: "PaperFile",
      entityId: row.id,
      beforeState: {
        chunkStatus: existingChunking?.status ?? null,
        chunkGenerationId: existingChunking?.chunkGenerationId ?? null,
      },
      afterState: {
        chunkStatus: "PENDING",
        chunkGenerationId,
        extractionGenerationId,
        forceRechunk,
      },
      requestId: input.requestId,
    });

    return {
      outcome: "QUEUED" as const,
      row,
      extractionGenerationId,
      chunkGenerationId,
      runToken,
    };
  });

  if (txResult.outcome === "IN_FLIGHT") {
    return {
      queued: false,
      alreadyInFlight: true,
      alreadyCompleted: false,
      fileId: txResult.row.id,
      chunkStatus: txResult.chunkStatus,
      forceRechunk,
    };
  }

  if (txResult.outcome === "COMPLETED") {
    return {
      queued: false,
      alreadyInFlight: false,
      alreadyCompleted: true,
      fileId: txResult.row.id,
      chunkStatus: "COMPLETED",
      forceRechunk,
    };
  }

  await enqueue(
    QUEUE_NAMES.DOCUMENT_EXTRACTION,
    {
      kind: "CHUNK_PAPER_FILE",
      paperId: txResult.row.paperId,
      paperFileId: txResult.row.id,
      extractionGenerationId: txResult.extractionGenerationId,
      chunkGenerationId: txResult.chunkGenerationId,
      runToken: txResult.runToken,
      forceRechunk,
      requestedByUserId: input.actorUserId,
      ...(input.requestId ? { requestId: input.requestId } : {}),
    },
    {
      deduplication: {
        id: forceRechunk
          ? buildManualChunkDeduplicationId(
              txResult.row.id,
              txResult.chunkGenerationId,
            )
          : buildAutoChunkDeduplicationId(
              txResult.row.id,
              txResult.extractionGenerationId,
            ),
      },
    },
  );

  return {
    queued: true,
    alreadyInFlight: false,
    alreadyCompleted: false,
    fileId: txResult.row.id,
    chunkStatus: "PENDING",
    forceRechunk,
  };
}

export async function executePaperChunkingJob(
  input: {
    paperId: string;
    paperFileId: string;
    extractionGenerationId?: string;
    chunkGenerationId?: string;
    runToken?: string;
    forceRechunk?: boolean;
    requestedByUserId?: string;
    requestId?: string;
    attemptsMade?: number;
  },
  deps: PaperChunkingServiceDeps = {},
): Promise<
  | { status: "NOOP"; reason: string }
  | { status: "SKIPPED_NO_TEXT"; chunkGenerationId: string }
  | {
      status: "COMPLETED";
      chunkGenerationId: string;
      chunkCount: number;
      replacedCount: number;
      reanchoredCount: number;
      detachedCount: number;
    }
> {
  const prisma = deps.prisma ?? getPrismaClient();
  const storage = deps.storage ?? storageAdapter;
  const nowFn = deps.now ?? Date.now;
  const attempt = input.attemptsMade ?? 0;
  const forceRechunk = input.forceRechunk ?? false;

  // Step 1: Atomic Claim Transaction
  const claim = await prisma.$transaction(async (tx) => {
    const lockRes = await lockPapersInOrder(tx, [input.paperId]);
    if (!lockRes.allLocked) {
      return { action: "NOOP" as const, reason: "PAPER_NOT_FOUND" };
    }

    const row = await findPaperFileForUpdate(
      tx,
      input.paperId,
      input.paperFileId,
    );
    if (!row) {
      return { action: "NOOP" as const, reason: "FILE_NOT_FOUND" };
    }

    if (row.scanStatus !== "CLEAN") {
      return { action: "NOOP" as const, reason: `SCAN_${row.scanStatus}` };
    }

    if (row.accessType === "RESTRICTED_REFERENCE") {
      return { action: "NOOP" as const, reason: "RESTRICTED_REFERENCE" };
    }

    if (
      row.extractionStatus !== "COMPLETED" &&
      row.extractionStatus !== "PARTIAL"
    ) {
      return {
        action: "NOOP" as const,
        reason: `EXTRACTION_${row.extractionStatus}`,
      };
    }

    if (!row.extractionArtifactKey) {
      return { action: "NOOP" as const, reason: "MISSING_ARTIFACT_KEY" };
    }

    const fileMeta = parseExtractionMetadata(row.extractionMetadata);
    const activeExtractionGenId = fileMeta?.generationId;
    if (
      input.extractionGenerationId &&
      activeExtractionGenId &&
      activeExtractionGenId !== input.extractionGenerationId
    ) {
      return { action: "NOOP" as const, reason: "STALE_EXTRACTION_GENERATION" };
    }

    const existingChunking = fileMeta?.chunking;
    if (
      input.runToken &&
      existingChunking?.activeRunToken &&
      existingChunking.activeRunToken !== input.runToken
    ) {
      return { action: "NOOP" as const, reason: "STALE_CHUNK_RUN_TOKEN" };
    }

    if (
      input.chunkGenerationId &&
      existingChunking?.chunkGenerationId &&
      existingChunking.chunkGenerationId !== input.chunkGenerationId &&
      existingChunking.status === "PROCESSING"
    ) {
      return { action: "NOOP" as const, reason: "STALE_CHUNK_GENERATION" };
    }

    const effectiveExtractionGenId =
      activeExtractionGenId ?? input.extractionGenerationId ?? randomUUID();

    if (
      !forceRechunk &&
      existingChunking?.status === "COMPLETED" &&
      (await hasCurrentGenerationChunks(
        tx,
        row.id,
        effectiveExtractionGenId,
        CHUNKER_VERSION,
      ))
    ) {
      return {
        action: "NOOP" as const,
        reason: "ALREADY_CHUNKED_CURRENT_VERSION",
      };
    }

    if (
      existingChunking?.status === "PROCESSING" &&
      attempt === 0 &&
      !input.runToken
    ) {
      const startedMs = existingChunking.startedAt
        ? Date.parse(existingChunking.startedAt)
        : 0;
      if (
        Number.isFinite(startedMs) &&
        nowFn() - startedMs < CHUNK_STALE_LEASE_MS
      ) {
        return { action: "NOOP" as const, reason: "ALREADY_PROCESSING" };
      }
    }

    const chunkGenerationId =
      input.chunkGenerationId ??
      existingChunking?.chunkGenerationId ??
      randomUUID();
    const runToken = input.runToken ?? randomUUID();
    const nowIso = new Date(nowFn()).toISOString();

    const claimedChunking: ChunkingMetadataSummary = {
      status: "PROCESSING",
      chunkerVersion: CHUNKER_VERSION,
      chunkGenerationId,
      extractionGenerationId: effectiveExtractionGenId,
      activeRunToken: runToken,
      chunkCount: existingChunking?.chunkCount ?? 0,
      totalChunkChars: existingChunking?.totalChunkChars ?? 0,
      partialCoverage: row.extractionStatus === "PARTIAL",
      startedAt: nowIso,
      completedAt: existingChunking?.completedAt ?? null,
      lastError: null,
      reconcileAttempts: existingChunking?.reconcileAttempts ?? 0,
    };

    const nextMeta = buildUpdatedExtractionMetaWithChunking(
      fileMeta,
      effectiveExtractionGenId,
      claimedChunking,
    );

    await updatePaperFileChunkingMetadata(tx, row.id, nextMeta);

    return {
      action: "CLAIMED" as const,
      row,
      extractionGenerationId: effectiveExtractionGenId,
      chunkGenerationId,
      runToken,
    };
  });

  if (claim.action === "NOOP") {
    return { status: "NOOP", reason: claim.reason };
  }

  const recordRetryableFailure = async (
    reasonCode: string,
    message: string,
  ): Promise<never> => {
    const errText = formatRetryableChunkError(reasonCode, attempt + 1);
    await prisma
      .$transaction(async (tx) => {
        const locked = await findPaperFileForUpdate(
          tx,
          input.paperId,
          input.paperFileId,
        );
        if (!locked) {
          return;
        }
        const meta = parseExtractionMetadata(locked.extractionMetadata);
        if (meta?.chunking?.activeRunToken !== claim.runToken) {
          return;
        }
        await updatePaperFileChunkingMetadata(
          tx,
          locked.id,
          buildUpdatedExtractionMetaWithChunking(
            meta,
            claim.extractionGenerationId,
            {
              ...meta.chunking,
              lastError: errText,
            },
          ),
        );
      })
      .catch(() => undefined);

    throw new RetryableChunkingError({
      message,
      chunkGenerationId: claim.chunkGenerationId,
      extractionGenerationId: claim.extractionGenerationId,
      runToken: claim.runToken,
      reasonCode,
    });
  };

  const recordTerminalFailure = async (reasonCode: string): Promise<void> => {
    const errText = formatTerminalChunkError(reasonCode);
    await prisma.$transaction(async (tx) => {
      const lockRes = await lockPapersInOrder(tx, [input.paperId]);
      if (!lockRes.allLocked) {
        return;
      }
      const locked = await findPaperFileForUpdate(
        tx,
        input.paperId,
        input.paperFileId,
      );
      if (!locked) {
        return;
      }
      const meta = parseExtractionMetadata(locked.extractionMetadata);
      if (meta?.chunking?.activeRunToken !== claim.runToken) {
        return;
      }
      await updatePaperFileChunkingMetadata(
        tx,
        locked.id,
        buildUpdatedExtractionMetaWithChunking(
          meta,
          claim.extractionGenerationId,
          {
            ...meta.chunking,
            status: "FAILED",
            activeRunToken: null,
            lastError: errText,
          },
        ),
      );
      await recordPaperAuditLog(tx, {
        actorUserId: input.requestedByUserId ?? null,
        action: "PAPER_FILE_CHUNKING_FAILED",
        entityType: "PaperFile",
        entityId: locked.id,
        beforeState: { chunkStatus: "PROCESSING" },
        afterState: {
          chunkStatus: "FAILED",
          lastError: errText,
          chunkGenerationId: claim.chunkGenerationId,
        },
        requestId: input.requestId,
      });
    });
  };

  // Step 2: Load & Strictly Verify ExtractionDocumentV1 + Deterministic Chunking in memory
  let doc;
  try {
    doc = await readValidatedExtractionArtifactForChunking(
      {
        file: claim.row,
        expectedGenerationId: claim.extractionGenerationId,
      },
      { storage },
    );
  } catch (error) {
    if (isAppError(error) && (error.statusCode === 404 || error.statusCode === 409)) {
      const code =
        error.statusCode === 404 ? "ARTIFACT_MISSING" : "ARTIFACT_INTEGRITY_ERROR";
      await recordTerminalFailure(code);
      return { status: "NOOP", reason: code };
    }
    if (
      isAppError(error) &&
      error.code === "INTERNAL_ERROR" &&
      /malformed|schema validation/i.test(error.message)
    ) {
      await recordTerminalFailure("ARTIFACT_INVALID");
      return { status: "NOOP", reason: "ARTIFACT_INVALID" };
    }

    return recordRetryableFailure(
      "STORAGE_UNAVAILABLE",
      error instanceof Error ? error.message : "Failed to load extraction artifact.",
    );
  }

  const nowIso = new Date(nowFn()).toISOString();
  const chunkingResult = chunkExtractionDocument(doc, {
    chunkGenerationId: claim.chunkGenerationId,
    extractionArtifactKey: claim.row.extractionArtifactKey!,
    extractionStatusAtChunking:
      claim.row.extractionStatus === "PARTIAL" ? "PARTIAL" : "COMPLETED",
    createdAt: nowIso,
  });

  // Step 3: Atomic Swap & State Commit Transaction (Preserving existing chunks on abort/rollback!)
  const commitResult = await prisma.$transaction(async (tx) => {
    const paperLock = await lockPapersInOrder(tx, [input.paperId]);
    if (!paperLock.allLocked) {
      return { outcome: "NOOP" as const, reason: "PAPER_DELETED" };
    }

    const locked = await findPaperFileForUpdate(
      tx,
      input.paperId,
      input.paperFileId,
    );
    if (!locked) {
      return { outcome: "NOOP" as const, reason: "FILE_DELETED" };
    }

    if (
      locked.scanStatus !== "CLEAN" ||
      locked.accessType === "RESTRICTED_REFERENCE" ||
      (locked.extractionStatus !== "COMPLETED" &&
        locked.extractionStatus !== "PARTIAL")
    ) {
      return {
        outcome: "NOOP" as const,
        reason: `INVALID_STATE_${locked.scanStatus}_${locked.extractionStatus}`,
      };
    }

    const lockedMeta = parseExtractionMetadata(locked.extractionMetadata);
    if (
      lockedMeta?.generationId !== claim.extractionGenerationId ||
      lockedMeta.chunking?.activeRunToken !== claim.runToken ||
      lockedMeta.chunking?.status !== "PROCESSING"
    ) {
      return { outcome: "NOOP" as const, reason: "STALE_JOB_SUPERSEDED" };
    }

    if (chunkingResult.chunks.length === 0) {
      const skippedChunking: ChunkingMetadataSummary = {
        status: "SKIPPED_NO_TEXT",
        chunkerVersion: CHUNKER_VERSION,
        chunkGenerationId: claim.chunkGenerationId,
        extractionGenerationId: claim.extractionGenerationId,
        activeRunToken: null,
        chunkCount: 0,
        totalChunkChars: 0,
        partialCoverage:
          locked.extractionStatus === "PARTIAL" ||
          chunkingResult.missingPages.length > 0,
        startedAt: lockedMeta.chunking.startedAt,
        completedAt: nowIso,
        lastError: null,
        reconcileAttempts: 0,
      };
      await updatePaperFileChunkingMetadata(
        tx,
        locked.id,
        buildUpdatedExtractionMetaWithChunking(
          lockedMeta,
          claim.extractionGenerationId,
          skippedChunking,
        ),
      );
      await recordPaperAuditLog(tx, {
        actorUserId: input.requestedByUserId ?? null,
        action: "PAPER_FILE_CHUNKING_SKIPPED_NO_TEXT",
        entityType: "PaperFile",
        entityId: locked.id,
        beforeState: { chunkStatus: "PROCESSING" },
        afterState: {
          chunkStatus: "SKIPPED_NO_TEXT",
          chunkGenerationId: claim.chunkGenerationId,
        },
        requestId: input.requestId,
      });

      return { outcome: "SKIPPED_NO_TEXT" as const };
    }

    const swapRes = await replaceFileChunksAtomically(tx, {
      paperId: locked.paperId,
      paperFileId: locked.id,
      draftChunks: chunkingResult.chunks,
      actorUserId: input.requestedByUserId ?? null,
      requestId: input.requestId,
      reconcileCitations:
        deps.reconcileCitations ?? reconcileCitationsOnChunkSwap,
    });

    const completedChunking: ChunkingMetadataSummary = {
      status: "COMPLETED",
      chunkerVersion: CHUNKER_VERSION,
      chunkGenerationId: claim.chunkGenerationId,
      extractionGenerationId: claim.extractionGenerationId,
      activeRunToken: null,
      chunkCount: swapRes.insertedChunks.length,
      totalChunkChars: chunkingResult.totalChunkChars,
      partialCoverage:
        locked.extractionStatus === "PARTIAL" ||
        chunkingResult.missingPages.length > 0,
      startedAt: lockedMeta.chunking.startedAt,
      completedAt: nowIso,
      lastError: null,
      reconcileAttempts: 0,
    };

    await updatePaperFileChunkingMetadata(
      tx,
      locked.id,
      buildUpdatedExtractionMetaWithChunking(
        lockedMeta,
        claim.extractionGenerationId,
        completedChunking,
      ),
    );

    await recordPaperAuditLog(tx, {
      actorUserId: input.requestedByUserId ?? null,
      action: "PAPER_FILE_CHUNKING_COMPLETED",
      entityType: "PaperFile",
      entityId: locked.id,
      beforeState: {
        chunkStatus: "PROCESSING",
        replacedChunkCount: swapRes.replacedCount,
      },
      afterState: {
        chunkStatus: "COMPLETED",
        chunkerVersion: CHUNKER_VERSION,
        chunkGenerationId: claim.chunkGenerationId,
        extractionGenerationId: claim.extractionGenerationId,
        chunkCount: swapRes.insertedChunks.length,
        totalChunkChars: chunkingResult.totalChunkChars,
        reanchoredCitations: swapRes.reanchoredCount,
        detachedCitations: swapRes.detachedCount,
      },
      requestId: input.requestId,
    });

    return {
      outcome: "COMPLETED" as const,
      chunkCount: swapRes.insertedChunks.length,
      replacedCount: swapRes.replacedCount,
      reanchoredCount: swapRes.reanchoredCount,
      detachedCount: swapRes.detachedCount,
    };
  });

  if (commitResult.outcome === "NOOP") {
    return { status: "NOOP", reason: commitResult.reason };
  }

  if (commitResult.outcome === "SKIPPED_NO_TEXT") {
    return {
      status: "SKIPPED_NO_TEXT",
      chunkGenerationId: claim.chunkGenerationId,
    };
  }

  return {
    status: "COMPLETED",
    chunkGenerationId: claim.chunkGenerationId,
    chunkCount: commitResult.chunkCount,
    replacedCount: commitResult.replacedCount,
    reanchoredCount: commitResult.reanchoredCount,
    detachedCount: commitResult.detachedCount,
  };
}

export async function finalizeExhaustedChunkingJob(
  input: {
    paperId: string;
    paperFileId: string;
    extractionGenerationId?: string;
    runToken?: string;
    attemptsMade: number;
    requestId?: string;
  },
  deps: PaperChunkingServiceDeps = {},
): Promise<{ status: "NOOP"; reason: string } | { status: "FAILED" }> {
  const prisma = deps.prisma ?? getPrismaClient();
  const errText = formatManualRequiredChunkError(
    "CHUNK_RETRY_EXHAUSTED",
    input.attemptsMade,
  );

  return prisma.$transaction(async (tx) => {
    const lockRes = await lockPapersInOrder(tx, [input.paperId]);
    if (!lockRes.allLocked) {
      return { status: "NOOP" as const, reason: "PAPER_NOT_FOUND" };
    }

    const locked = await findPaperFileForUpdate(
      tx,
      input.paperId,
      input.paperFileId,
    );
    if (!locked) {
      return { status: "NOOP" as const, reason: "FILE_NOT_FOUND" };
    }

    const meta = parseExtractionMetadata(locked.extractionMetadata);
    const chunking = meta?.chunking;
    if (!chunking || chunking.status !== "PROCESSING") {
      return { status: "NOOP" as const, reason: "NOT_PROCESSING" };
    }

    if (
      (input.extractionGenerationId &&
        meta.generationId !== input.extractionGenerationId) ||
      (input.runToken && chunking.activeRunToken !== input.runToken)
    ) {
      return { status: "NOOP" as const, reason: "STALE_OR_UNMATCHED_TOKEN" };
    }

    await updatePaperFileChunkingMetadata(
      tx,
      locked.id,
      buildUpdatedExtractionMetaWithChunking(meta, meta.generationId, {
        ...chunking,
        status: "FAILED",
        activeRunToken: null,
        lastError: errText,
      }),
    );

    await recordPaperAuditLog(tx, {
      actorUserId: null,
      action: "PAPER_FILE_CHUNKING_FAILED",
      entityType: "PaperFile",
      entityId: locked.id,
      beforeState: { chunkStatus: "PROCESSING" },
      afterState: {
        chunkStatus: "FAILED",
        lastError: errText,
        chunkGenerationId: chunking.chunkGenerationId,
      },
      requestId: input.requestId,
    });

    return { status: "FAILED" as const };
  });
}

export async function listPaperChunksForViewer(
  input: {
    paperId: string;
    viewerUserId: string | null;
    viewerRoles?: readonly RoleName[];
    fileId?: string;
    section?: string;
    pageNumber?: number;
    page?: number;
    perPage?: number;
  },
  deps: Pick<PaperChunkingServiceDeps, "prisma"> = {},
): Promise<{
  items: PublicPaperChunkDto[];
  pagination: {
    page: number;
    perPage: number;
    totalCount: number;
    hasNextPage: boolean;
  };
}> {
  const prisma = deps.prisma ?? getPrismaClient();
  const isAdmin = input.viewerRoles?.includes("ADMIN") ?? false;

  const paper = await prisma.paper.findUnique({
    where: { id: input.paperId },
    select: { id: true },
  });
  if (!paper) {
    throw new AppError("NOT_FOUND", "Paper was not found.", { statusCode: 404 });
  }

  let visibleFileIds: string[];

  if (input.fileId) {
    const file = await findPaperFileById(prisma, input.paperId, input.fileId);
    if (!file) {
      throw new AppError("NOT_FOUND", "Paper file was not found.", {
        statusCode: 404,
      });
    }

    if (file.accessType === "RESTRICTED_REFERENCE") {
      throw new AppError(
        "FORBIDDEN",
        "Chunks are not permitted for restricted reference files.",
        { statusCode: 403 },
      );
    }

    if (file.accessType === "USER_UPLOAD") {
      if (!input.viewerUserId) {
        throw new AppError("UNAUTHORIZED", "Authentication is required.", {
          statusCode: 401,
        });
      }
      const isOwner =
        file.uploadedBy !== null && file.uploadedBy === input.viewerUserId;
      if (!isOwner && !isAdmin) {
        throw new AppError(
          "FORBIDDEN",
          "You do not have permission to view chunks of this private file.",
          { statusCode: 403 },
        );
      }
    }

    if (file.scanStatus !== "CLEAN") {
      throw new AppError(
        "INVALID_STATE_TRANSITION",
        "Chunks are unavailable because security scan is not CLEAN.",
        { statusCode: 409 },
      );
    }

    visibleFileIds = [file.id];
  } else {
    const visibleFiles = await listVisiblePaperFiles(
      prisma,
      input.paperId,
      input.viewerUserId,
      false,
    );
    visibleFileIds = visibleFiles
      .filter(
        (f) =>
          f.scanStatus === "CLEAN" && f.accessType !== "RESTRICTED_REFERENCE",
      )
      .map((f) => f.id);
  }

  const page = Math.max(1, input.page ?? 1);
  const perPage = Math.min(CHUNK_RECONCILE_BATCH_SIZE, Math.max(1, input.perPage ?? 20));
  const skip = (page - 1) * perPage;

  const { items: rows, totalCount } = await queryVisiblePaperChunks(prisma, {
    paperId: input.paperId,
    visibleFileIds,
    section: input.section,
    pageNumber: input.pageNumber,
    skip,
    take: perPage,
  });

  const items: PublicPaperChunkDto[] = rows.map((row) => {
    const meta = extractParsedChunkMetadata(row);
    return {
      id: row.id,
      paperId: row.paperId,
      paperFileId: row.paperFileId,
      chunkIndex: row.chunkIndex,
      section: row.section,
      headingFull: meta?.headingFull ?? row.section,
      pageNumber: row.pageNumber,
      startPage: meta?.startPage ?? row.pageNumber,
      endPage: meta?.endPage ?? row.pageNumber,
      sourcePagesSummary: (meta?.sourcePages ?? []).map((sp) => ({
        pageNumber: sp.pageNumber,
        method: sp.method,
        ocrConfidence: sp.ocrConfidence,
        precision: sp.precision,
        includesOverlap: sp.includesOverlap,
      })),
      blockType: meta?.blockType ?? null,
      content: row.content,
      overlapCharCount: meta?.overlap.overlapCharCount ?? 0,
      partialExtractionCoverage: meta?.partialExtractionCoverage ?? false,
      createdAt: meta?.createdAt ?? null,
    };
  });

  return {
    items,
    pagination: {
      page,
      perPage,
      totalCount,
      hasNextPage: skip + items.length < totalCount,
    },
  };
}
