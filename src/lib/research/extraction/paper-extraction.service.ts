import { randomUUID } from "node:crypto";
import type { FileExtractionStatus, RoleName } from "@prisma/client";
import { lockPapersInOrder } from "@/infrastructure/database/locking";
import {
  getPrismaClient,
  type PrismaClient,
} from "@/infrastructure/database/prisma";
import type { ExtractionRunnerAdapter } from "@/infrastructure/files/pdf-extraction-runner";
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
import { recordPaperAuditLog } from "@/lib/research/files/audit-log.service";
import { MAX_PDF_UPLOAD_BYTES } from "@/lib/research/files/file-limits";
import {
  findPaperFileById,
  findPaperFileForUpdate,
  type PaperFileRow,
} from "@/lib/research/files/paper-file.repository";
import { buildCleanupDeduplicationId } from "@/lib/research/files/paper-file.service";
import {
  EXTRACTION_STALE_LEASE_MS,
  ExtractionDocumentV1Schema,
  type ExtractionDocumentV1,
  type ExtractionMetadataSummary,
  type ExtractionOverallMethod,
  buildPaperExtractionArtifactKey,
  formatManualRequiredExtractionError,
  formatRetryableExtractionError,
  parseExtractionMetadata,
} from "./extraction-limits";
import {
  buildExtractionMetadataSummary,
  finalizePendingPagesAsExhausted,
  recalculateExtractionMetrics,
  resolveTerminalDocumentOutcome,
} from "./text-normalizer";

export type ExtractionRetryMode = "FAILED_ONLY" | "FULL";

export interface PaperExtractionServiceDeps {
  prisma?: PrismaClient;
  storage?: ObjectStorageAdapter;
  enqueue?: typeof enqueueJob;
  queueInspector?: DeduplicatedQueueInspectLike;
  runner?: ExtractionRunnerAdapter;
  ocrPageLimit?: number;
  now?: () => number;
}

export class RetryableExtractionError extends Error {
  readonly generationId: string;
  readonly runToken: string;
  readonly reasonCode: string;

  constructor(input: {
    message: string;
    generationId: string;
    runToken: string;
    reasonCode: string;
  }) {
    super(input.message);
    this.name = "RetryableExtractionError";
    this.generationId = input.generationId;
    this.runToken = input.runToken;
    this.reasonCode = input.reasonCode;
  }
}

export async function compensateOrphanExtractionArtifact(
  storage: Pick<ObjectStorageAdapter, "deleteObject">,
  enqueue: typeof enqueueJob,
  artifactKey: string,
  reason: string,
  paperFileId?: string,
  requestId?: string,
): Promise<boolean> {
  try {
    await storage.deleteObject({ bucket: "uploads", storageKey: artifactKey });
    return true;
  } catch (error) {
    logger.warn(
      {
        artifactKey,
        reason,
        errorName: error instanceof Error ? error.name : "UnknownError",
      },
      "Immediate extraction artifact cleanup failed; scheduling CLEANUP_ORPHAN_OBJECT",
    );
    await enqueue(
      QUEUE_NAMES.PAPER_INGESTION,
      {
        kind: "CLEANUP_ORPHAN_OBJECT",
        bucket: "uploads",
        storageKey: artifactKey,
        reason,
        ...(paperFileId ? { paperFileId } : {}),
        ...(requestId ? { requestId } : {}),
      },
      {
        deduplication: {
          id: buildCleanupDeduplicationId(artifactKey),
        },
      },
    ).catch((enqueueErr) => {
      logger.error(
        {
          artifactKey,
          reason,
          errorName:
            enqueueErr instanceof Error ? enqueueErr.name : "UnknownError",
        },
        "Failed to schedule extraction artifact orphan cleanup",
      );
    });
    return false;
  }
}

export async function scheduleAutomaticExtractionAfterScanClean(
  input: {
    paperId: string;
    paperFileId: string;
    storageKey: string;
    requestId?: string;
  },
  enqueue: typeof enqueueJob = enqueueJob,
): Promise<void> {
  try {
    await enqueue(
      QUEUE_NAMES.DOCUMENT_EXTRACTION,
      {
        kind: "EXTRACT_PAPER_FILE",
        paperId: input.paperId,
        paperFileId: input.paperFileId,
        storageKey: input.storageKey,
        ...(input.requestId ? { requestId: input.requestId } : {}),
      },
      {
        deduplication: {
          id: `extract:${input.paperFileId}`,
        },
      },
    );
  } catch (error) {
    logger.warn(
      {
        paperId: input.paperId,
        paperFileId: input.paperFileId,
        errorName: error instanceof Error ? error.name : "UnknownError",
      },
      "Post-CLEAN automatic DOCUMENT_EXTRACTION enqueue failed; reconciler will recover",
    );
  }
}

function buildBatchDeduplicationId(
  fileId: string,
  generationId: string,
  batchIndex: number,
): string {
  return `extract:${fileId}:${generationId}:b${batchIndex}`;
}

async function isExtractionJobActiveInQueue(
  queueInspector: DeduplicatedQueueInspectLike,
  fileId: string,
  meta: ExtractionMetadataSummary | null,
): Promise<boolean> {
  const candidates = [`extract:${fileId}`];
  if (meta?.generationId && meta.batchIndex) {
    candidates.push(
      buildBatchDeduplicationId(fileId, meta.generationId, meta.batchIndex),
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

export async function requestManualExtraction(
  input: {
    paperId: string;
    fileId: string;
    actorUserId: string;
    actorRoles: readonly RoleName[];
    retryMode?: ExtractionRetryMode;
    requestId?: string;
  },
  deps: PaperExtractionServiceDeps = {},
): Promise<{
  queued: boolean;
  alreadyInFlight: boolean;
  alreadyCompleted: boolean;
  fileId: string;
  extractionStatus: FileExtractionStatus;
  retryMode: ExtractionRetryMode;
}> {
  const prisma = deps.prisma ?? getPrismaClient();
  const enqueue = deps.enqueue ?? enqueueJob;
  const queueInspector =
    deps.queueInspector ?? getQueue(QUEUE_NAMES.DOCUMENT_EXTRACTION);
  const nowFn = deps.now ?? Date.now;

  const isAdmin = input.actorRoles.includes("ADMIN");
  const isEditorOrAdmin = isAdmin || input.actorRoles.includes("EDITOR");
  const requestedMode: ExtractionRetryMode = input.retryMode ?? "FAILED_ONLY";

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
        "Restricted reference files cannot be extracted.",
        { statusCode: 403 },
      );
    }

    if (row.accessType === "USER_UPLOAD") {
      const isOwner =
        row.uploadedBy !== null && row.uploadedBy === input.actorUserId;
      if (!isOwner && !isAdmin) {
        throw new AppError(
          "FORBIDDEN",
          "You do not have permission to extract this private file.",
          { statusCode: 403 },
        );
      }
    } else if (!isEditorOrAdmin) {
      throw new AppError(
        "FORBIDDEN",
        "Only editors or administrators may trigger extraction on shared files.",
        { statusCode: 403 },
      );
    }

    if (row.scanStatus !== "CLEAN") {
      throw new AppError(
        "INVALID_STATE_TRANSITION",
        "Only CLEAN files may be queued for extraction.",
        {
          statusCode: 409,
          details: [{ scanStatus: row.scanStatus }],
        },
      );
    }

    const existingMeta = parseExtractionMetadata(row.extractionMetadata);

    if (row.extractionStatus === "PROCESSING") {
      const inFlight = await isExtractionJobActiveInQueue(
        queueInspector,
        row.id,
        existingMeta,
      );
      const isFresh =
        row.extractionStartedAt !== null &&
        nowFn() - row.extractionStartedAt.getTime() < EXTRACTION_STALE_LEASE_MS;
      if (inFlight || isFresh) {
        return {
          outcome: "IN_FLIGHT" as const,
          row,
          effectiveMode: requestedMode,
        };
      }
    }

    if (row.extractionStatus === "COMPLETED" && requestedMode !== "FULL") {
      return {
        outcome: "COMPLETED" as const,
        row,
        effectiveMode: requestedMode,
      };
    }

    const effectiveMode: ExtractionRetryMode =
      requestedMode === "FULL" || !row.extractionArtifactKey
        ? "FULL"
        : "FAILED_ONLY";

    const newGenerationId = randomUUID();
    const newRunToken = randomUUID();

    const nextMeta = buildExtractionMetadataSummary({
      generationId: newGenerationId,
      activeRunToken: newRunToken,
      batchIndex: 1,
      metrics: {
        overallMethod: "EMPTY",
        pageCount: existingMeta?.pageCount ?? 0,
        textLayerPages: existingMeta?.textLayerPages ?? 0,
        ocrPages: existingMeta?.ocrPages ?? 0,
        emptyPageCount: existingMeta?.emptyPages ?? 0,
        failedPageCount: existingMeta?.failedPages ?? 0,
        pendingOcrPageCount: existingMeta?.pendingOcrPages ?? 0,
        usablePageCount:
          (existingMeta?.textLayerPages ?? 0) + (existingMeta?.ocrPages ?? 0),
        lowConfidencePageCount: existingMeta?.lowConfidencePages ?? 0,
        avgOcrConfidence: existingMeta?.avgOcrConfidence ?? null,
        usableCharsTotal: existingMeta?.usableCharsTotal ?? 0,
      },
      retryMode: effectiveMode,
      terminalReason: null,
      reconcileAttempts: 0,
    });

    await tx.paperFile.update({
      where: { id: row.id },
      data: {
        extractionStatus: "PENDING",
        extractionError: null,
        extractionStartedAt: null,
        extractionMetadata: nextMeta,
      },
    });

    await recordPaperAuditLog(tx, {
      actorUserId: input.actorUserId,
      action: "PAPER_FILE_MANUAL_EXTRACTION",
      entityType: "PaperFile",
      entityId: row.id,
      beforeState: {
        extractionStatus: row.extractionStatus,
        extractionError: row.extractionError,
      },
      afterState: {
        extractionStatus: "PENDING",
        retryMode: effectiveMode,
        generationId: newGenerationId,
      },
      requestId: input.requestId,
    });

    return {
      outcome: "QUEUED" as const,
      row,
      generationId: newGenerationId,
      runToken: newRunToken,
      effectiveMode,
    };
  });

  if (txResult.outcome === "IN_FLIGHT") {
    return {
      queued: false,
      alreadyInFlight: true,
      alreadyCompleted: false,
      fileId: txResult.row.id,
      extractionStatus: txResult.row.extractionStatus,
      retryMode: txResult.effectiveMode,
    };
  }

  if (txResult.outcome === "COMPLETED") {
    return {
      queued: false,
      alreadyInFlight: false,
      alreadyCompleted: true,
      fileId: txResult.row.id,
      extractionStatus: txResult.row.extractionStatus,
      retryMode: txResult.effectiveMode,
    };
  }

  await enqueue(
    QUEUE_NAMES.DOCUMENT_EXTRACTION,
    {
      kind: "EXTRACT_PAPER_FILE",
      paperId: txResult.row.paperId,
      paperFileId: txResult.row.id,
      storageKey: txResult.row.storageKey,
      generationId: txResult.generationId,
      runToken: txResult.runToken,
      batchIndex: 1,
      retryMode: txResult.effectiveMode,
      ...(input.requestId ? { requestId: input.requestId } : {}),
    },
    {
      deduplication: {
        id: buildBatchDeduplicationId(
          txResult.row.id,
          txResult.generationId,
          1,
        ),
      },
    },
  );

  return {
    queued: true,
    alreadyInFlight: false,
    alreadyCompleted: false,
    fileId: txResult.row.id,
    extractionStatus: "PENDING",
    retryMode: txResult.effectiveMode,
  };
}

async function loadValidatedCheckpoint(
  storage: ObjectStorageAdapter,
  artifactKey: string | null,
  expectedChecksum: string,
): Promise<ExtractionDocumentV1 | null> {
  if (!artifactKey) {
    return null;
  }
  try {
    const buf = await storage.getObjectBuffer({
      bucket: "uploads",
      storageKey: artifactKey,
      maxBytes: MAX_PDF_UPLOAD_BYTES,
    });
    const parsedJson = JSON.parse(buf.toString("utf8")) as unknown;
    const validated = ExtractionDocumentV1Schema.safeParse(parsedJson);
    if (!validated.success) {
      return null;
    }
    if (validated.data.checksumSha256 !== expectedChecksum) {
      return null;
    }
    return validated.data;
  } catch {
    return null;
  }
}

function prepareDocumentForFailedOnlyRetry(
  doc: ExtractionDocumentV1,
): ExtractionDocumentV1 {
  return {
    ...doc,
    pages: doc.pages.map((page) =>
      page.method === "FAILED"
        ? {
            pageNumber: page.pageNumber,
            method: "PENDING_OCR" as const,
            charCount: 0,
            alnumCount: 0,
            ocrConfidence: null,
            warning: null,
            text: "",
          }
        : page,
    ),
  };
}

export async function executeExtractionBatch(
  input: {
    paperId: string;
    paperFileId: string;
    storageKey: string;
    generationId?: string;
    runToken?: string;
    batchIndex?: number;
    retryMode?: ExtractionRetryMode;
    requestId?: string;
    attemptsMade?: number;
  },
  deps: PaperExtractionServiceDeps & { runner: ExtractionRunnerAdapter },
): Promise<
  | { status: "NOOP"; reason: string }
  | { status: "BATCH_CONTINUING"; nextBatchIndex: number; generationId: string }
  | {
      status: "COMPLETED" | "PARTIAL" | "FAILED";
      reasonCode?: string | null;
      generationId: string;
    }
> {
  const prisma = deps.prisma ?? getPrismaClient();
  const storage = deps.storage ?? storageAdapter;
  const enqueue = deps.enqueue ?? enqueueJob;
  const nowFn = deps.now ?? Date.now;
  const attempt = input.attemptsMade ?? 0;

  // Step 1: Atomic DB Claim Transaction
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

    const existingMeta = parseExtractionMetadata(row.extractionMetadata);

    if (input.generationId && input.runToken) {
      if (
        row.extractionStatus !== "PENDING" &&
        row.extractionStatus !== "PROCESSING"
      ) {
        return {
          action: "NOOP" as const,
          reason: `ALREADY_${row.extractionStatus}`,
        };
      }

      if (
        existingMeta &&
        (existingMeta.generationId !== input.generationId ||
          existingMeta.activeRunToken !== input.runToken)
      ) {
        return { action: "NOOP" as const, reason: "STALE_JOB_TOKEN" };
      }
    } else {
      if (
        row.extractionStatus === "COMPLETED" ||
        row.extractionStatus === "PARTIAL" ||
        row.extractionStatus === "FAILED"
      ) {
        return {
          action: "NOOP" as const,
          reason: `ALREADY_${row.extractionStatus}`,
        };
      }

      if (
        row.extractionStatus === "PROCESSING" &&
        row.extractionStartedAt !== null &&
        nowFn() - row.extractionStartedAt.getTime() < EXTRACTION_STALE_LEASE_MS &&
        attempt === 0
      ) {
        return { action: "NOOP" as const, reason: "ALREADY_PROCESSING" };
      }
    }

    const generationId =
      input.generationId ?? existingMeta?.generationId ?? randomUUID();
    const runToken =
      input.runToken ?? existingMeta?.activeRunToken ?? randomUUID();
    const batchIndex = input.batchIndex ?? existingMeta?.batchIndex ?? 1;
    const retryMode =
      input.retryMode ?? existingMeta?.retryMode ?? ("FAILED_ONLY" as const);

    const claimMeta = buildExtractionMetadataSummary({
      generationId,
      activeRunToken: runToken,
      batchIndex,
      metrics: {
        overallMethod: "EMPTY",
        pageCount: existingMeta?.pageCount ?? 0,
        textLayerPages: existingMeta?.textLayerPages ?? 0,
        ocrPages: existingMeta?.ocrPages ?? 0,
        emptyPageCount: existingMeta?.emptyPages ?? 0,
        failedPageCount: existingMeta?.failedPages ?? 0,
        pendingOcrPageCount: existingMeta?.pendingOcrPages ?? 0,
        usablePageCount:
          (existingMeta?.textLayerPages ?? 0) + (existingMeta?.ocrPages ?? 0),
        lowConfidencePageCount: existingMeta?.lowConfidencePages ?? 0,
        avgOcrConfidence: existingMeta?.avgOcrConfidence ?? null,
        usableCharsTotal: existingMeta?.usableCharsTotal ?? 0,
      },
      retryMode,
      terminalReason: null,
      reconcileAttempts: existingMeta?.reconcileAttempts ?? 0,
      lastTelemetry: existingMeta?.lastTelemetry,
    });

    await tx.paperFile.update({
      where: { id: row.id },
      data: {
        extractionStatus: "PROCESSING",
        extractionStartedAt: new Date(nowFn()),
        extractionMetadata: claimMeta,
      },
    });

    return {
      action: "CLAIMED" as const,
      row,
      generationId,
      runToken,
      batchIndex,
      retryMode,
      previousArtifactKey: row.extractionArtifactKey,
    };
  });

  if (claim.action === "NOOP") {
    return { status: "NOOP", reason: claim.reason };
  }

  const recordRetryableFailureAndThrow = async (
    reasonCode: string,
    message: string,
  ): Promise<never> => {
    const errText = formatRetryableExtractionError(reasonCode, attempt + 1);
    await prisma
      .$transaction(async (tx) => {
        const locked = await findPaperFileForUpdate(
          tx,
          input.paperId,
          input.paperFileId,
        );
        if (!locked || locked.extractionStatus !== "PROCESSING") {
          return;
        }
        const meta = parseExtractionMetadata(locked.extractionMetadata);
        if (
          meta?.generationId !== claim.generationId ||
          meta?.activeRunToken !== claim.runToken
        ) {
          return;
        }
        await tx.paperFile.update({
          where: { id: locked.id },
          data: { extractionError: errText },
        });
      })
      .catch(() => undefined);

    throw new RetryableExtractionError({
      message,
      generationId: claim.generationId,
      runToken: claim.runToken,
      reasonCode,
    });
  };

  // Step 2: Load PDF & optional checkpoint from private S3
  let pdfBuffer: Buffer;
  try {
    pdfBuffer = await storage.getObjectBuffer({
      bucket: "uploads",
      storageKey: claim.row.storageKey,
      maxBytes: MAX_PDF_UPLOAD_BYTES,
    });
  } catch (error) {
    if (isAppError(error) && error.statusCode === 404) {
      await commitTerminalFailureWithoutArtifact(
        prisma,
        {
          paperId: claim.row.paperId,
          paperFileId: claim.row.id,
          generationId: claim.generationId,
          runToken: claim.runToken,
          batchIndex: claim.batchIndex,
          reasonCode: "STORAGE_OBJECT_MISSING",
          requestId: input.requestId,
          attemptsMade: attempt + 1,
          now: new Date(nowFn()),
        },
      );
      return {
        status: "FAILED",
        reasonCode: "STORAGE_OBJECT_MISSING",
        generationId: claim.generationId,
      };
    }

    return recordRetryableFailureAndThrow(
      "STORAGE_UNAVAILABLE",
      error instanceof Error ? error.message : "Storage retrieval failed.",
    );
  }

  let checkpointDocument: ExtractionDocumentV1 | null = null;
  if (
    claim.previousArtifactKey &&
    (claim.batchIndex > 1 || claim.retryMode === "FAILED_ONLY")
  ) {
    const loaded = await loadValidatedCheckpoint(
      storage,
      claim.previousArtifactKey,
      claim.row.checksumSha256,
    );
    if (loaded) {
      checkpointDocument =
        claim.batchIndex === 1 && claim.retryMode === "FAILED_ONLY"
          ? prepareDocumentForFailedOnlyRetry(loaded)
          : loaded;
    }
  }

  // Step 3: Run isolated OS child extraction batch
  const runResult = await deps.runner.extractBatch({
    pdfBuffer,
    checkpointDocument,
    ...(deps.ocrPageLimit !== undefined
      ? { ocrPageLimit: deps.ocrPageLimit }
      : {}),
  });

  if (runResult.outcome === "RETRYABLE_FAILURE") {
    return recordRetryableFailureAndThrow(
      runResult.reasonCode,
      `Retryable extraction failure: ${runResult.reasonCode}`,
    );
  }

  if (runResult.outcome === "FAILED_TERMINAL") {
    await commitTerminalFailureWithoutArtifact(prisma, {
      paperId: claim.row.paperId,
      paperFileId: claim.row.id,
      generationId: claim.generationId,
      runToken: claim.runToken,
      batchIndex: claim.batchIndex,
      reasonCode: runResult.reasonCode,
      telemetry: runResult.telemetry,
      requestId: input.requestId,
      attemptsMade: attempt + 1,
      now: new Date(nowFn()),
    });
    return {
      status: "FAILED",
      reasonCode: runResult.reasonCode,
      generationId: claim.generationId,
    };
  }

  // Step 4: Build versioned ExtractionDocumentV1 snapshot & upload BEFORE DB commit
  const metrics = recalculateExtractionMetrics(runResult.pages);
  const hasMoreOcrPages = metrics.pendingOcrPageCount > 0;
  const terminalOutcome = hasMoreOcrPages
    ? null
    : resolveTerminalDocumentOutcome(metrics);

  const nowDate = new Date(nowFn());
  const snapshotDoc = ExtractionDocumentV1Schema.parse({
    schemaVersion: 1,
    paperId: claim.row.paperId,
    paperFileId: claim.row.id,
    checksumSha256: claim.row.checksumSha256,
    generationId: claim.generationId,
    overallMethod: metrics.overallMethod,
    pageCount: metrics.pageCount,
    batchCountCompleted: claim.batchIndex,
    usablePageCount: metrics.usablePageCount,
    emptyPageCount: metrics.emptyPageCount,
    failedPageCount: metrics.failedPageCount,
    pendingOcrPageCount: metrics.pendingOcrPageCount,
    lowConfidencePageCount: metrics.lowConfidencePageCount,
    avgOcrConfidence: metrics.avgOcrConfidence,
    usableCharsTotal: metrics.usableCharsTotal,
    extractedAt: nowDate.toISOString(),
    pages: runResult.pages,
  });

  const newArtifactKey = buildPaperExtractionArtifactKey(
    claim.row.paperId,
    claim.row.id,
    claim.runToken,
  );

  try {
    await storage.uploadObject({
      bucket: "uploads",
      storageKey: newArtifactKey,
      body: Buffer.from(JSON.stringify(snapshotDoc), "utf8"),
      contentType: "application/json",
    });
  } catch (uploadErr) {
    return recordRetryableFailureAndThrow(
      "STORAGE_UNAVAILABLE",
      uploadErr instanceof Error
        ? uploadErr.message
        : "Failed to persist extraction artifact.",
    );
  }

  // Step 5: Atomic DB Commit Transaction
  const commitResult = await prisma.$transaction(async (tx) => {
    const paperLock = await lockPapersInOrder(tx, [claim.row.paperId]);
    if (!paperLock.allLocked) {
      return { committed: false as const, reason: "PAPER_DELETED" };
    }

    const locked = await findPaperFileForUpdate(
      tx,
      claim.row.paperId,
      claim.row.id,
    );
    if (!locked) {
      return { committed: false as const, reason: "FILE_DELETED" };
    }

    if (
      locked.scanStatus !== "CLEAN" ||
      locked.extractionStatus !== "PROCESSING"
    ) {
      return {
        committed: false as const,
        reason: `INVALID_STATE_${locked.scanStatus}_${locked.extractionStatus}`,
      };
    }

    const lockedMeta = parseExtractionMetadata(locked.extractionMetadata);
    if (
      lockedMeta?.generationId !== claim.generationId ||
      lockedMeta?.activeRunToken !== claim.runToken
    ) {
      return { committed: false as const, reason: "STALE_JOB_SUPERSEDED" };
    }

    if (hasMoreOcrPages) {
      const nextBatchIndex = claim.batchIndex + 1;
      const nextRunToken = randomUUID();
      const nextMeta = buildExtractionMetadataSummary({
        generationId: claim.generationId,
        activeRunToken: nextRunToken,
        batchIndex: nextBatchIndex,
        metrics,
        retryMode: claim.retryMode,
        terminalReason: null,
        reconcileAttempts: 0,
        lastTelemetry: runResult.telemetry,
      });

      await tx.paperFile.update({
        where: { id: locked.id },
        data: {
          extractionStatus: "PROCESSING",
          extractionArtifactKey: newArtifactKey,
          extractionStartedAt: nowDate,
          extractionError: null,
          extractionMetadata: nextMeta,
        },
      });

      return {
        committed: true as const,
        hasMoreOcrPages: true as const,
        nextBatchIndex,
        nextRunToken,
        previousArtifactKey: locked.extractionArtifactKey,
      };
    }

    const finalOutcome = terminalOutcome!;
    const finalError = finalOutcome.reasonCode
      ? formatManualRequiredExtractionError(finalOutcome.reasonCode, attempt)
      : null;

    const finalMeta = buildExtractionMetadataSummary({
      generationId: claim.generationId,
      activeRunToken: null,
      batchIndex: claim.batchIndex,
      metrics,
      retryMode: claim.retryMode,
      terminalReason: finalOutcome.reasonCode,
      reconcileAttempts: 0,
      lastTelemetry: runResult.telemetry,
    });

    await tx.paperFile.update({
      where: { id: locked.id },
      data: {
        extractionStatus: finalOutcome.extractionStatus,
        extractionMethod: finalOutcome.extractionMethod,
        extractionArtifactKey: newArtifactKey,
        extractionError: finalError,
        extractedAt: nowDate,
        extractionMetadata: finalMeta,
      },
    });

    const auditAction =
      finalOutcome.extractionStatus === "COMPLETED"
        ? "PAPER_FILE_EXTRACTION_COMPLETED"
        : finalOutcome.extractionStatus === "PARTIAL"
          ? "PAPER_FILE_EXTRACTION_PARTIAL"
          : "PAPER_FILE_EXTRACTION_FAILED";

    await recordPaperAuditLog(tx, {
      actorUserId: null,
      action: auditAction,
      entityType: "PaperFile",
      entityId: locked.id,
      beforeState: { extractionStatus: "PROCESSING" },
      afterState: {
        extractionStatus: finalOutcome.extractionStatus,
        extractionMethod: finalOutcome.extractionMethod,
        generationId: claim.generationId,
        pageCount: metrics.pageCount,
        usableCharsTotal: metrics.usableCharsTotal,
        failedPageCount: metrics.failedPageCount,
        pendingOcrPageCount: 0,
        avgOcrConfidence: metrics.avgOcrConfidence,
      },
      requestId: input.requestId,
    });

    return {
      committed: true as const,
      hasMoreOcrPages: false as const,
      terminalOutcome: finalOutcome,
      previousArtifactKey: locked.extractionArtifactKey,
    };
  });

  // Step 6: Post-Commit S3 Cleanup & Continuation Enqueue
  if (!commitResult.committed) {
    await compensateOrphanExtractionArtifact(
      storage,
      enqueue,
      newArtifactKey,
      `EXTRACTION_ABORTED_${commitResult.reason}`,
      claim.row.id,
      input.requestId,
    );
    return { status: "NOOP", reason: commitResult.reason };
  }

  if (
    commitResult.previousArtifactKey &&
    commitResult.previousArtifactKey !== newArtifactKey
  ) {
    await compensateOrphanExtractionArtifact(
      storage,
      enqueue,
      commitResult.previousArtifactKey,
      "SUPERSEDED_EXTRACTION_CHECKPOINT",
      claim.row.id,
      input.requestId,
    );
  }

  if (commitResult.hasMoreOcrPages) {
    try {
      await enqueue(
        QUEUE_NAMES.DOCUMENT_EXTRACTION,
        {
          kind: "EXTRACT_PAPER_FILE",
          paperId: claim.row.paperId,
          paperFileId: claim.row.id,
          storageKey: claim.row.storageKey,
          generationId: claim.generationId,
          runToken: commitResult.nextRunToken,
          batchIndex: commitResult.nextBatchIndex,
          retryMode: claim.retryMode,
          ...(input.requestId ? { requestId: input.requestId } : {}),
        },
        {
          deduplication: {
            id: buildBatchDeduplicationId(
              claim.row.id,
              claim.generationId,
              commitResult.nextBatchIndex,
            ),
          },
        },
      );
    } catch (enqueueErr) {
      logger.warn(
        {
          paperFileId: claim.row.id,
          generationId: claim.generationId,
          nextBatchIndex: commitResult.nextBatchIndex,
          errorName:
            enqueueErr instanceof Error ? enqueueErr.name : "UnknownError",
        },
        "Continuation batch enqueue failed after checkpoint commit; reconciler will recover",
      );
    }

    return {
      status: "BATCH_CONTINUING",
      nextBatchIndex: commitResult.nextBatchIndex,
      generationId: claim.generationId,
    };
  }

  return {
    status: commitResult.terminalOutcome.extractionStatus,
    reasonCode: commitResult.terminalOutcome.reasonCode,
    generationId: claim.generationId,
  };
}

async function commitTerminalFailureWithoutArtifact(
  prisma: PrismaClient,
  input: {
    paperId: string;
    paperFileId: string;
    generationId: string;
    runToken: string;
    batchIndex: number;
    reasonCode: string;
    attemptsMade: number;
    telemetry?: ExtractionMetadataSummary["lastTelemetry"];
    requestId?: string;
    now: Date;
  },
): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const paperLock = await lockPapersInOrder(tx, [input.paperId]);
    if (!paperLock.allLocked) {
      return false;
    }

    const locked = await findPaperFileForUpdate(
      tx,
      input.paperId,
      input.paperFileId,
    );
    if (
      !locked ||
      locked.scanStatus !== "CLEAN" ||
      locked.extractionStatus !== "PROCESSING"
    ) {
      return false;
    }

    const lockedMeta = parseExtractionMetadata(locked.extractionMetadata);
    if (
      lockedMeta?.generationId !== input.generationId ||
      lockedMeta?.activeRunToken !== input.runToken
    ) {
      return false;
    }

    const errText = formatManualRequiredExtractionError(
      input.reasonCode,
      input.attemptsMade,
    );
    const meta = buildExtractionMetadataSummary({
      generationId: input.generationId,
      activeRunToken: null,
      batchIndex: input.batchIndex,
      metrics: {
        overallMethod: "EMPTY",
        pageCount: lockedMeta?.pageCount ?? 0,
        textLayerPages: 0,
        ocrPages: 0,
        emptyPageCount: 0,
        failedPageCount: lockedMeta?.pageCount ?? 0,
        pendingOcrPageCount: 0,
        usablePageCount: 0,
        lowConfidencePageCount: 0,
        avgOcrConfidence: null,
        usableCharsTotal: 0,
      },
      terminalReason: input.reasonCode,
      reconcileAttempts: 0,
      ...(input.telemetry ? { lastTelemetry: input.telemetry } : {}),
    });

    await tx.paperFile.update({
      where: { id: locked.id },
      data: {
        extractionStatus: "FAILED",
        extractionError: errText,
        extractedAt: input.now,
        extractionMetadata: meta,
      },
    });

    await recordPaperAuditLog(tx, {
      actorUserId: null,
      action: "PAPER_FILE_EXTRACTION_FAILED",
      entityType: "PaperFile",
      entityId: locked.id,
      beforeState: { extractionStatus: "PROCESSING" },
      afterState: {
        extractionStatus: "FAILED",
        extractionError: errText,
        generationId: input.generationId,
        pendingOcrPageCount: 0,
      },
      requestId: input.requestId,
    });

    return true;
  });
}

/**
 * Design v1.2 Section 6.B: Terminal consistency finalizer when a batch exhausts all retries.
 * Ensures `pendingOcrPageCount = 0`, marks unfinished `PENDING_OCR` pages as `FAILED`, preserves all
 * successful pages, rejects stale/duplicate failure events, retains old checkpoint until commit succeeds,
 * and never modifies `PaperFile.scanStatus`.
 */
export async function finalizeExhaustedExtractionBatch(
  input: {
    paperId: string;
    paperFileId: string;
    generationId?: string;
    runToken?: string;
    attemptsMade: number;
    requestId?: string;
  },
  deps: PaperExtractionServiceDeps = {},
): Promise<
  | { status: "NOOP"; reason: string }
  | { status: "PARTIAL" | "FAILED"; pendingOcrPageCount: 0; failedPageCount: number }
> {
  const prisma = deps.prisma ?? getPrismaClient();
  const storage = deps.storage ?? storageAdapter;
  const enqueue = deps.enqueue ?? enqueueJob;
  const nowFn = deps.now ?? Date.now;
  const nowDate = new Date(nowFn());

  // Step 1: Pre-check current DB state BEFORE touching S3
  const current = await findPaperFileById(
    prisma,
    input.paperId,
    input.paperFileId,
  );
  if (!current) {
    return { status: "NOOP", reason: "FILE_NOT_FOUND" };
  }
  if (current.scanStatus !== "CLEAN") {
    return { status: "NOOP", reason: `SCAN_${current.scanStatus}` };
  }
  if (current.extractionStatus !== "PROCESSING") {
    return {
      status: "NOOP",
      reason: `ALREADY_${current.extractionStatus}`,
    };
  }

  const currentMeta = parseExtractionMetadata(current.extractionMetadata);
  if (
    !input.generationId ||
    !input.runToken ||
    currentMeta?.generationId !== input.generationId ||
    currentMeta?.activeRunToken !== input.runToken
  ) {
    return { status: "NOOP", reason: "STALE_OR_UNMATCHED_TOKEN" };
  }

  // Step 2: Finalize prior checkpoint in S3 at a NEW versioned key (keep old checkpoint intact until DB commits!)
  const previousArtifactKey = current.extractionArtifactKey;
  const existingCheckpoint = await loadValidatedCheckpoint(
    storage,
    previousArtifactKey,
    current.checksumSha256,
  );

  let newTerminalArtifactKey: string | null = null;
  let finalizedMetrics: {
    overallMethod: ExtractionOverallMethod;
    pageCount: number;
    textLayerPages: number;
    ocrPages: number;
    emptyPageCount: number;
    failedPageCount: number;
    pendingOcrPageCount: number;
    usablePageCount: number;
    lowConfidencePageCount: number;
    avgOcrConfidence: number | null;
    usableCharsTotal: number;
  } = {
    overallMethod: "EMPTY",
    pageCount: currentMeta.pageCount ?? 0,
    textLayerPages: 0,
    ocrPages: 0,
    emptyPageCount: 0,
    failedPageCount: currentMeta.pageCount ?? 0,
    pendingOcrPageCount: 0,
    usablePageCount: 0,
    lowConfidencePageCount: 0,
    avgOcrConfidence: null,
    usableCharsTotal: 0,
  };
  let terminalStatus: "PARTIAL" | "FAILED" = "FAILED";
  let extractionMethodToPersist: string | null = null;

  if (existingCheckpoint) {
    const finalized = finalizePendingPagesAsExhausted(
      existingCheckpoint,
      nowDate.toISOString(),
    );
    const validatedDoc = ExtractionDocumentV1Schema.parse(finalized.document);

    const terminalRunToken = randomUUID();
    newTerminalArtifactKey = buildPaperExtractionArtifactKey(
      current.paperId,
      current.id,
      terminalRunToken,
    );

    await storage.uploadObject({
      bucket: "uploads",
      storageKey: newTerminalArtifactKey,
      body: Buffer.from(JSON.stringify(validatedDoc), "utf8"),
      contentType: "application/json",
    });

    finalizedMetrics = {
      overallMethod: finalized.metrics.overallMethod,
      pageCount: finalized.metrics.pageCount,
      textLayerPages: finalized.metrics.textLayerPages,
      ocrPages: finalized.metrics.ocrPages,
      emptyPageCount: finalized.metrics.emptyPageCount,
      failedPageCount: finalized.metrics.failedPageCount,
      pendingOcrPageCount: 0,
      usablePageCount: finalized.metrics.usablePageCount,
      lowConfidencePageCount: finalized.metrics.lowConfidencePageCount,
      avgOcrConfidence: finalized.metrics.avgOcrConfidence,
      usableCharsTotal: finalized.metrics.usableCharsTotal,
    };
    terminalStatus =
      finalized.outcome.extractionStatus === "PARTIAL" ? "PARTIAL" : "FAILED";
    extractionMethodToPersist = finalized.outcome.extractionMethod;
  }

  // Step 3: Atomic DB Commit Transaction with Lock & Re-validation
  const errText = formatManualRequiredExtractionError(
    "BATCH_RETRY_EXHAUSTED",
    input.attemptsMade,
  );

  const txResult = await prisma.$transaction(async (tx) => {
    const paperLock = await lockPapersInOrder(tx, [input.paperId]);
    if (!paperLock.allLocked) {
      return { committed: false as const, reason: "PAPER_DELETED" };
    }

    const locked = await findPaperFileForUpdate(
      tx,
      input.paperId,
      input.paperFileId,
    );
    if (!locked) {
      return { committed: false as const, reason: "FILE_DELETED" };
    }
    if (
      locked.scanStatus !== "CLEAN" ||
      locked.extractionStatus !== "PROCESSING"
    ) {
      return {
        committed: false as const,
        reason: `INVALID_STATE_${locked.scanStatus}_${locked.extractionStatus}`,
      };
    }

    const lockedMeta = parseExtractionMetadata(locked.extractionMetadata);
    if (
      !lockedMeta ||
      !input.generationId ||
      !input.runToken ||
      lockedMeta.generationId !== input.generationId ||
      lockedMeta.activeRunToken !== input.runToken
    ) {
      return { committed: false as const, reason: "STALE_OR_UNMATCHED_TOKEN" };
    }

    const activeGenerationId = input.generationId;

    const nextSummary = buildExtractionMetadataSummary({
      generationId: activeGenerationId,
      activeRunToken: null,
      batchIndex: lockedMeta.batchIndex,
      metrics: finalizedMetrics,
      retryMode: lockedMeta.retryMode,
      terminalReason: "BATCH_RETRY_EXHAUSTED",
      reconcileAttempts: lockedMeta.reconcileAttempts ?? 0,
      lastTelemetry: lockedMeta.lastTelemetry,
    });

    await tx.paperFile.update({
      where: { id: locked.id },
      data: {
        extractionStatus: terminalStatus,
        extractionMethod: extractionMethodToPersist,
        ...(newTerminalArtifactKey
          ? { extractionArtifactKey: newTerminalArtifactKey }
          : {}),
        extractionError: errText,
        extractedAt: nowDate,
        extractionMetadata: nextSummary,
      },
    });

    await recordPaperAuditLog(tx, {
      actorUserId: null,
      action:
        terminalStatus === "PARTIAL"
          ? "PAPER_FILE_EXTRACTION_PARTIAL"
          : "PAPER_FILE_EXTRACTION_FAILED",
      entityType: "PaperFile",
      entityId: locked.id,
      beforeState: {
        extractionStatus: "PROCESSING",
        previousArtifactKey: locked.extractionArtifactKey,
      },
      afterState: {
        extractionStatus: terminalStatus,
        extractionMethod: extractionMethodToPersist,
        extractionError: errText,
        generationId: input.generationId,
        pendingOcrPageCount: 0,
        failedPageCount: finalizedMetrics.failedPageCount,
        usableCharsTotal: finalizedMetrics.usableCharsTotal,
      },
      requestId: input.requestId,
    });

    return {
      committed: true as const,
      previousArtifactKey: locked.extractionArtifactKey,
    };
  });

  // Step 4: Post-Commit Cleanup Only
  if (!txResult.committed) {
    if (newTerminalArtifactKey) {
      await compensateOrphanExtractionArtifact(
        storage,
        enqueue,
        newTerminalArtifactKey,
        `EXHAUSTED_FINALIZE_ABORTED_${txResult.reason}`,
        input.paperFileId,
        input.requestId,
      );
    }
    return { status: "NOOP", reason: txResult.reason };
  }

  if (
    newTerminalArtifactKey &&
    txResult.previousArtifactKey &&
    txResult.previousArtifactKey !== newTerminalArtifactKey
  ) {
    await compensateOrphanExtractionArtifact(
      storage,
      enqueue,
      txResult.previousArtifactKey,
      "EXHAUSTED_CHECKPOINT_REPLACED",
      input.paperFileId,
      input.requestId,
    );
  }

  return {
    status: terminalStatus,
    pendingOcrPageCount: 0,
    failedPageCount: finalizedMetrics.failedPageCount,
  };
}

async function loadStrictlyValidatedExtractionArtifact(
  file: PaperFileRow,
  storage: ObjectStorageAdapter,
  expectedGenerationId?: string,
): Promise<ExtractionDocumentV1> {
  if (file.accessType === "RESTRICTED_REFERENCE") {
    throw new AppError(
      "FORBIDDEN",
      "Extraction artifacts are not permitted for restricted references.",
      { statusCode: 403 },
    );
  }

  if (file.scanStatus !== "CLEAN") {
    throw new AppError(
      "INVALID_STATE_TRANSITION",
      "Document extraction is unavailable because security scan is not CLEAN.",
      { statusCode: 409 },
    );
  }

  if (
    file.extractionStatus !== "COMPLETED" &&
    file.extractionStatus !== "PARTIAL"
  ) {
    throw new AppError(
      "INVALID_STATE_TRANSITION",
      "Document extraction artifact is only accessible after COMPLETED or PARTIAL extraction.",
      {
        statusCode: 409,
        details: [{ extractionStatus: file.extractionStatus }],
      },
    );
  }

  if (!file.extractionArtifactKey) {
    throw new AppError("NOT_FOUND", "No extraction artifact is available.", {
      statusCode: 404,
    });
  }

  const fileMeta = parseExtractionMetadata(file.extractionMetadata);
  if (expectedGenerationId && fileMeta && fileMeta.generationId !== expectedGenerationId) {
    throw new AppError(
      "CONFLICT",
      "Extraction generation does not match the active file extraction generation.",
      { statusCode: 409 },
    );
  }

  const buf = await storage.getObjectBuffer({
    bucket: "uploads",
    storageKey: file.extractionArtifactKey,
    maxBytes: MAX_PDF_UPLOAD_BYTES,
  });

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(buf.toString("utf8"));
  } catch (err) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Stored extraction artifact contains malformed JSON.",
      { cause: err },
    );
  }

  const parsed = ExtractionDocumentV1Schema.safeParse(parsedJson);
  if (!parsed.success) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Stored extraction artifact failed schema validation.",
    );
  }

  const doc = parsed.data;
  if (
    doc.paperId !== file.paperId ||
    doc.paperFileId !== file.id ||
    doc.checksumSha256 !== file.checksumSha256 ||
    doc.pendingOcrPageCount !== 0 ||
    (fileMeta && doc.generationId !== fileMeta.generationId) ||
    (expectedGenerationId && doc.generationId !== expectedGenerationId)
  ) {
    throw new AppError(
      "CONFLICT",
      "Stored extraction artifact failed identity, checksum, or generation integrity verification.",
      { statusCode: 409 },
    );
  }

  return doc;
}

/**
 * Worker-facing verified extraction artifact loader for Phase 2.4C chunking.
 * Enforces CLEAN scan, COMPLETED/PARTIAL status, zero pending OCR pages, identity,
 * checksumSha256, and generationId matching against the locked PaperFile row.
 */
export async function readValidatedExtractionArtifactForChunking(
  input: {
    file: PaperFileRow;
    expectedGenerationId?: string;
  },
  deps: Pick<PaperExtractionServiceDeps, "storage"> = {},
): Promise<ExtractionDocumentV1> {
  const storage = deps.storage ?? storageAdapter;
  return loadStrictlyValidatedExtractionArtifact(
    input.file,
    storage,
    input.expectedGenerationId,
  );
}

/**
 * Internal server-side accessor for Phase 2.4C chunking and verification.
 */
export async function readPaperFileExtractionArtifact(
  input: {
    paperId: string;
    fileId: string;
    viewerUserId: string | null;
    viewerRoles?: readonly RoleName[];
  },
  deps: Pick<PaperExtractionServiceDeps, "prisma" | "storage"> = {},
): Promise<{ file: PaperFileRow; document: ExtractionDocumentV1 }> {
  const prisma = deps.prisma ?? getPrismaClient();
  const storage = deps.storage ?? storageAdapter;
  const roles = input.viewerRoles ?? [];
  const isAdmin = roles.includes("ADMIN");

  const file = await findPaperFileById(prisma, input.paperId, input.fileId);
  if (!file) {
    throw new AppError("NOT_FOUND", "Paper file was not found.", {
      statusCode: 404,
    });
  }

  if (file.accessType === "RESTRICTED_REFERENCE") {
    throw new AppError(
      "FORBIDDEN",
      "Extraction artifacts are not permitted for restricted references.",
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
        "You do not have permission to read this extraction artifact.",
        { statusCode: 403 },
      );
    }
  }

  const document = await loadStrictlyValidatedExtractionArtifact(file, storage);
  return { file, document };
}
