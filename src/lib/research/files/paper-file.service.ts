import { createHash, randomUUID } from "node:crypto";
import {
  FileAccessType,
  FileExtractionStatus,
  FileScanStatus,
  PaperProvider,
  Prisma,
  type RoleName,
} from "@prisma/client";
import { isPaperReferencedInDeepDives } from "@/infrastructure/database/citation-integrity";
import {
  lockPapersInOrder,
  lockUserForQuota,
} from "@/infrastructure/database/locking";
import {
  getPrismaClient,
  type PrismaClient,
} from "@/infrastructure/database/prisma";
import {
  fetchExternalPdfSafely,
  type SsrfSafeDownloadResult,
} from "@/infrastructure/files/ssrf-safe-pdf-fetcher";
import { OpenAlexProvider } from "@/infrastructure/providers/openalex";
import type { NormalizedPaperMetadata } from "@/infrastructure/providers/provider.types";
import { UnpaywallProvider } from "@/infrastructure/providers/unpaywall";
import {
  QUEUE_NAMES,
  enqueueJob,
  getQueue,
  isDeduplicatedJobInFlight,
  type DeduplicatedQueueInspectLike,
} from "@/infrastructure/queue/queues";
import {
  buildPaperFileStorageKey,
  storageAdapter,
} from "@/infrastructure/storage/s3-storage.adapter";
import type { ObjectStorageAdapter } from "@/infrastructure/storage/storage.interface";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger";
import {
  type ChunkingStatus,
  parseExtractionMetadata,
} from "@/lib/research/extraction/extraction-limits";
import { detachCitationsBeforePaperFileDeletion } from "@/lib/research/evidence/evidence-citation.service";
import { recordPaperAuditLog, recordPaperAuditLogSafe } from "./audit-log.service";
import {
  MAX_PDF_UPLOAD_BYTES,
  MAX_USER_UPLOAD_FILES,
  MAX_USER_UPLOAD_TOTAL_BYTES,
  RIGHTS_ATTESTATION_VERSION,
  SIGNED_URL_DEFAULT_TTL_SECONDS,
  formatRetryableScanError,
  sanitizeScanError,
} from "./file-limits";
import {
  evaluateStorageLicensePolicy,
  sanitizeProvenanceUrl,
} from "./legal-license-policy";
import {
  createPaperFileRecord,
  findDuplicateSharedOaFile,
  findDuplicateUserUpload,
  findExistingSharedOaFile,
  findPaperFileById,
  findPaperFileForUpdate,
  findPaperForAcquisition,
  getActiveUserQuotaUsage,
  listVisiblePaperFiles,
  type PaperFileRow,
} from "./paper-file.repository";
import { validatePdfBufferIngress } from "./pdf-ingress-validator";

export interface PublicPaperFileExtractionSummaryDto {
  pageCount: number | null;
  textLayerPages: number;
  ocrPages: number;
  emptyPages: number;
  failedPages: number;
  pendingOcrPages: number;
  lowConfidencePages: number;
  avgOcrConfidence: number | null;
  usableCharsTotal: number;
}

export interface PublicPaperFileChunkSummaryDto {
  status: ChunkingStatus;
  chunkCount: number;
  totalChunkChars: number;
  chunkerVersion: string;
  partialCoverage: boolean;
  chunkedAt: string | null;
  chunkError: string | null;
}

export interface PublicPaperFileDto {
  id: string;
  paperId: string;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  checksumSha256: string;
  accessType: FileAccessType;
  license: string | null;
  sourceProvider: PaperProvider | null;
  sourceUrl: string | null;
  scanStatus: FileScanStatus;
  scanError: string | null;
  scannedAt: string | null;
  extractionStatus: FileExtractionStatus;
  extractionMethod: string | null;
  extractionError: string | null;
  extractedAt: string | null;
  extractionSummary: PublicPaperFileExtractionSummaryDto | null;
  chunkSummary: PublicPaperFileChunkSummaryDto | null;
  ready: boolean;
  isOwner: boolean;
  createdAt: string;
}

export type TakedownStage =
  | "ACCEPTED"
  | "ACCESS_BLOCKED"
  | "PHYSICALLY_DELETED"
  | "FULLY_COMPLETED";

export interface PaperFileServiceDeps {
  prisma?: PrismaClient;
  storage?: ObjectStorageAdapter;
  enqueue?: typeof enqueueJob;
  queueInspector?: DeduplicatedQueueInspectLike;
  unpaywall?: Pick<UnpaywallProvider, "hasConfiguredEmail" | "fetchPaperByExternalId">;
  openAlex?: Pick<OpenAlexProvider, "fetchPaperByExternalId">;
  fetchExternalPdf?: (url: string) => Promise<SsrfSafeDownloadResult>;
}

export function buildCleanupDeduplicationId(storageKey: string): string {
  const hash = createHash("sha256").update(storageKey).digest("hex").slice(0, 24);
  return `cleanup:${hash}`;
}

export function toPublicPaperFileDto(
  row: PaperFileRow,
  viewerUserId: string | null,
  includeScanError: boolean = false,
): PublicPaperFileDto {
  const isOwner =
    row.accessType === "USER_UPLOAD" &&
    row.uploadedBy !== null &&
    viewerUserId !== null &&
    row.uploadedBy === viewerUserId;

  const canSeeScanError =
    includeScanError || isOwner || row.scanStatus !== "CLEAN";

  const extractionStatus = row.extractionStatus ?? "PENDING";
  const canSeeExtractionError =
    includeScanError || isOwner || extractionStatus !== "COMPLETED";
  const parsedExtractionMeta = parseExtractionMetadata(row.extractionMetadata);
  const chunkingMeta = parsedExtractionMeta?.chunking;
  const canSeeChunkError =
    includeScanError || isOwner || (chunkingMeta && chunkingMeta.status !== "COMPLETED");

  return {
    id: row.id,
    paperId: row.paperId,
    originalFilename: row.originalFilename,
    mimeType: row.mimeType,
    fileSize: row.fileSize,
    checksumSha256: row.checksumSha256,
    accessType: row.accessType,
    license: row.license,
    sourceProvider: row.sourceProvider,
    sourceUrl: row.sourceUrl,
    scanStatus: row.scanStatus,
    scanError:
      canSeeScanError && row.scanError ? sanitizeScanError(row.scanError) : null,
    scannedAt: row.scannedAt ? row.scannedAt.toISOString() : null,
    extractionStatus,
    extractionMethod: row.extractionMethod ?? null,
    extractionError:
      canSeeExtractionError && row.extractionError
        ? sanitizeScanError(row.extractionError)
        : null,
    extractedAt: row.extractedAt ? row.extractedAt.toISOString() : null,
    extractionSummary: parsedExtractionMeta
      ? {
          pageCount: parsedExtractionMeta.pageCount,
          textLayerPages: parsedExtractionMeta.textLayerPages,
          ocrPages: parsedExtractionMeta.ocrPages,
          emptyPages: parsedExtractionMeta.emptyPages,
          failedPages: parsedExtractionMeta.failedPages,
          pendingOcrPages: parsedExtractionMeta.pendingOcrPages,
          lowConfidencePages: parsedExtractionMeta.lowConfidencePages,
          avgOcrConfidence: parsedExtractionMeta.avgOcrConfidence,
          usableCharsTotal: parsedExtractionMeta.usableCharsTotal,
        }
      : null,
    chunkSummary: chunkingMeta
      ? {
          status: chunkingMeta.status,
          chunkCount: chunkingMeta.chunkCount,
          totalChunkChars: chunkingMeta.totalChunkChars,
          chunkerVersion: chunkingMeta.chunkerVersion,
          partialCoverage: chunkingMeta.partialCoverage,
          chunkedAt: chunkingMeta.completedAt,
          chunkError:
            canSeeChunkError && chunkingMeta.lastError
              ? sanitizeScanError(chunkingMeta.lastError)
              : null,
        }
      : null,
    ready: row.scanStatus === "CLEAN",
    isOwner,
    createdAt: row.createdAt.toISOString(),
  };
}

async function compensateOrphanStorageObject(
  storage: ObjectStorageAdapter,
  enqueue: typeof enqueueJob,
  storageKey: string,
  reason: string,
  paperFileId?: string,
  requestId?: string,
): Promise<boolean> {
  try {
    await storage.deleteObject({ bucket: "uploads", storageKey });
    return true;
  } catch (error) {
    logger.warn(
      {
        storageKey,
        reason,
        errorName: error instanceof Error ? error.name : "UnknownError",
      },
      "Immediate storage cleanup failed; enqueuing CLEANUP_ORPHAN_OBJECT",
    );
    try {
      await enqueue(
        QUEUE_NAMES.PAPER_INGESTION,
        {
          kind: "CLEANUP_ORPHAN_OBJECT",
          bucket: "uploads",
          storageKey,
          reason,
          ...(paperFileId ? { paperFileId } : {}),
          ...(requestId ? { requestId } : {}),
        },
        {
          deduplication: {
            id: buildCleanupDeduplicationId(storageKey),
          },
        },
      );
    } catch (enqueueErr) {
      logger.error(
        {
          storageKey,
          reason,
          errorName:
            enqueueErr instanceof Error ? enqueueErr.name : "UnknownError",
        },
        "Failed to enqueue CLEANUP_ORPHAN_OBJECT fallback",
      );
    }
    return false;
  }
}

export async function listPaperFilesForViewer(
  input: {
    paperId: string;
    viewerUserId: string | null;
    includePendingForOwner?: boolean;
  },
  deps: PaperFileServiceDeps = {},
): Promise<{ files: PublicPaperFileDto[] }> {
  const prisma = deps.prisma ?? getPrismaClient();
  const paper = await prisma.paper.findUnique({
    where: { id: input.paperId },
    select: { id: true },
  });

  if (!paper) {
    throw new AppError("NOT_FOUND", "Paper was not found.", { statusCode: 404 });
  }

  const rows = await listVisiblePaperFiles(
    prisma,
    input.paperId,
    input.viewerUserId,
    input.includePendingForOwner ?? true,
  );

  return {
    files: rows.map((row) => toPublicPaperFileDto(row, input.viewerUserId)),
  };
}

export async function uploadUserPdfForPaper(
  input: {
    paperId: string;
    userId: string;
    rightsAttested: boolean;
    buffer: Buffer;
    originalFilename?: string;
    declaredMimeType?: string;
    requestId?: string;
  },
  deps: PaperFileServiceDeps = {},
): Promise<{
  status: "PENDING_SCAN" | "READY";
  deduplicated: boolean;
  file: PublicPaperFileDto;
}> {
  if (input.rightsAttested !== true) {
    throw new AppError(
      "VALIDATION_ERROR",
      "RIGHTS_ATTESTATION_REQUIRED: You must confirm lawful rights before uploading a PDF.",
      { statusCode: 400 },
    );
  }

  const prisma = deps.prisma ?? getPrismaClient();
  const storage = deps.storage ?? storageAdapter;
  const enqueue = deps.enqueue ?? enqueueJob;

  const paperExists = await prisma.paper.findUnique({
    where: { id: input.paperId },
    select: { id: true },
  });
  if (!paperExists) {
    throw new AppError("NOT_FOUND", "Paper was not found.", { statusCode: 404 });
  }

  const validated = validatePdfBufferIngress({
    buffer: input.buffer,
    originalFilename: input.originalFilename,
    declaredMimeType: input.declaredMimeType,
  });

  const newFileId = randomUUID();
  const storageKey = buildPaperFileStorageKey(input.paperId, newFileId);
  const attestedAt = new Date().toISOString();

  await storage.uploadObject({
    bucket: "uploads",
    storageKey,
    body: validated.buffer,
    contentType: validated.mimeType,
    maxBytes: MAX_PDF_UPLOAD_BYTES,
    metadata: {
      paperid: input.paperId,
      accesstype: "USER_UPLOAD",
      checksumsha256: validated.checksumSha256,
    },
  });

  let createdOrExisting: PaperFileRow;
  let deduplicated = false;

  try {
    const txResult = await prisma.$transaction(async (tx) => {
      // Global Lock Ordering Protocol: Level 0 (users) -> Level 1 (papers)
      const userLocked = await lockUserForQuota(tx, input.userId);
      if (!userLocked) {
        throw new AppError("UNAUTHORIZED", "Authenticated user account not found.", {
          statusCode: 401,
        });
      }

      const paperLock = await lockPapersInOrder(tx, [input.paperId]);
      if (!paperLock.allLocked) {
        throw new AppError("NOT_FOUND", "Paper was not found.", {
          statusCode: 404,
        });
      }

      const existingDuplicate = await findDuplicateUserUpload(
        tx,
        input.paperId,
        input.userId,
        validated.checksumSha256,
      );
      if (existingDuplicate) {
        await recordPaperAuditLog(tx, {
          actorUserId: input.userId,
          action: "PAPER_FILE_UPLOAD_DEDUPLICATED",
          entityType: "PaperFile",
          entityId: existingDuplicate.id,
          afterState: {
            paperId: input.paperId,
            checksumSha256: validated.checksumSha256,
            scanStatus: existingDuplicate.scanStatus,
          },
          requestId: input.requestId,
        });
        return { row: existingDuplicate, deduplicated: true };
      }

      const quota = await getActiveUserQuotaUsage(tx, input.userId);
      if (quota.fileCount >= MAX_USER_UPLOAD_FILES) {
        throw new AppError(
          "QUOTA_EXCEEDED",
          `Personal upload file limit reached (${MAX_USER_UPLOAD_FILES} active files maximum).`,
          {
            statusCode: 422,
            details: [
              {
                code: "MAX_USER_UPLOAD_FILES",
                limitFiles: MAX_USER_UPLOAD_FILES,
                activeFiles: quota.fileCount,
              },
            ],
          },
        );
      }

      if (quota.totalBytes + validated.fileSize > MAX_USER_UPLOAD_TOTAL_BYTES) {
        throw new AppError(
          "QUOTA_EXCEEDED",
          "Personal upload storage quota exceeded (250 MiB maximum).",
          {
            statusCode: 422,
            details: [
              {
                code: "MAX_USER_UPLOAD_TOTAL_BYTES",
                limitBytes: MAX_USER_UPLOAD_TOTAL_BYTES,
                activeBytes: quota.totalBytes,
                incomingBytes: validated.fileSize,
              },
            ],
          },
        );
      }

      // v1.2 Semantics: direct USER_UPLOAD stores sourceProvider = null, sourceUrl = null
      const inserted = await createPaperFileRecord(tx, {
        id: newFileId,
        paperId: input.paperId,
        storageKey,
        originalFilename: validated.originalFilename,
        mimeType: validated.mimeType,
        fileSize: validated.fileSize,
        checksumSha256: validated.checksumSha256,
        accessType: "USER_UPLOAD",
        license: null,
        sourceProvider: null,
        sourceUrl: null,
        uploadedBy: input.userId,
      });

      await recordPaperAuditLog(tx, {
        actorUserId: input.userId,
        action: "PAPER_FILE_UPLOAD_QUEUED",
        entityType: "PaperFile",
        entityId: inserted.id,
        afterState: {
          paperId: input.paperId,
          accessType: "USER_UPLOAD",
          checksumSha256: inserted.checksumSha256,
          fileSize: inserted.fileSize,
          rightsAttested: true,
          attestationVersion: RIGHTS_ATTESTATION_VERSION,
          attestedAt,
        },
        requestId: input.requestId,
      });

      return { row: inserted, deduplicated: false };
    });

    createdOrExisting = txResult.row;
    deduplicated = txResult.deduplicated;

    if (deduplicated) {
      await compensateOrphanStorageObject(
        storage,
        enqueue,
        storageKey,
        "UPLOAD_DEDUPLICATED",
        createdOrExisting.id,
        input.requestId,
      );
    }
  } catch (error) {
    await compensateOrphanStorageObject(
      storage,
      enqueue,
      storageKey,
      "UPLOAD_DB_TX_FAILED",
      newFileId,
      input.requestId,
    );

    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      const winner = await findDuplicateUserUpload(
        prisma,
        input.paperId,
        input.userId,
        validated.checksumSha256,
      );
      if (winner) {
        return {
          status: winner.scanStatus === "CLEAN" ? "READY" : "PENDING_SCAN",
          deduplicated: true,
          file: toPublicPaperFileDto(winner, input.userId, true),
        };
      }
    }

    throw error;
  }

  if (createdOrExisting.scanStatus === "PENDING") {
    try {
      await enqueue(
        QUEUE_NAMES.PAPER_INGESTION,
        {
          kind: "SCAN_PAPER_FILE",
          paperId: input.paperId,
          paperFileId: createdOrExisting.id,
          storageKey: createdOrExisting.storageKey,
          requestedByUserId: input.userId,
          ...(input.requestId ? { requestId: input.requestId } : {}),
        },
        {
          deduplication: {
            id: `scan:${createdOrExisting.id}`,
          },
        },
      );
    } catch (enqueueErr) {
      const scanError = formatRetryableScanError("SCAN_ENQUEUE_FAILED", 0);
      await prisma.paperFile
        .updateMany({
          where: { id: createdOrExisting.id, scanStatus: "PENDING" },
          data: { scanError },
        })
        .catch(() => undefined);

      logger.error(
        {
          paperFileId: createdOrExisting.id,
          errorName:
            enqueueErr instanceof Error ? enqueueErr.name : "UnknownError",
        },
        "Failed to enqueue scan job after upload commit",
      );

      throw new AppError(
        "SERVICE_UNAVAILABLE",
        "File was stored in quarantine, but the security scanner queue is temporarily unavailable. Retry via rescan or wait for automatic recovery.",
        { statusCode: 503, cause: enqueueErr },
      );
    }
  }

  return {
    status:
      createdOrExisting.scanStatus === "CLEAN" ? "READY" : "PENDING_SCAN",
    deduplicated,
    file: toPublicPaperFileDto(createdOrExisting, input.userId, true),
  };
}

interface ResolvedLegalPdfCandidate {
  provider: Extract<PaperProvider, "UNPAYWALL" | "OPENALEX">;
  ephemeralDownloadUrl: string | null;
  landingPageUrl: string | null;
  license: string | null;
  oaStatus: string | null;
  isOpenAccess: boolean | null;
}

async function resolveExternalCandidate(
  paper: NonNullable<Awaited<ReturnType<typeof findPaperForAcquisition>>>,
  preferredProvider: "UNPAYWALL" | "OPENALEX" | undefined,
  deps: PaperFileServiceDeps,
  requestId?: string,
): Promise<ResolvedLegalPdfCandidate | null> {
  const unpaywall = deps.unpaywall ?? new UnpaywallProvider();
  const openAlex = deps.openAlex ?? new OpenAlexProvider();
  const openAlexId = paper.externalIds.find(
    (item) => item.provider === "OPENALEX",
  )?.externalId;

  const toCandidate = (
    meta: NormalizedPaperMetadata,
    provider: "UNPAYWALL" | "OPENALEX",
  ): ResolvedLegalPdfCandidate => ({
    provider,
    ephemeralDownloadUrl: meta.pdfUrl ?? meta.openAccess.oaUrl ?? null,
    landingPageUrl: meta.landingPageUrl ?? paper.landingPageUrl,
    license: meta.openAccess.license,
    oaStatus: meta.openAccess.status,
    isOpenAccess: meta.openAccess.isOpenAccess,
  });

  const tryUnpaywall = async (): Promise<ResolvedLegalPdfCandidate | null> => {
    if (!paper.doi || !unpaywall.hasConfiguredEmail()) {
      return null;
    }
    const meta = await unpaywall.fetchPaperByExternalId(paper.doi, { requestId });
    return meta ? toCandidate(meta, "UNPAYWALL") : null;
  };

  const tryOpenAlex = async (): Promise<ResolvedLegalPdfCandidate | null> => {
    if (!openAlexId) {
      return null;
    }
    const meta = await openAlex.fetchPaperByExternalId(openAlexId, {
      requestId,
    });
    return meta ? toCandidate(meta, "OPENALEX") : null;
  };

  const order =
    preferredProvider === "OPENALEX"
      ? [tryOpenAlex, tryUnpaywall]
      : [tryUnpaywall, tryOpenAlex];

  let fallbackMetadataOnly: ResolvedLegalPdfCandidate | null = null;
  for (const fetcher of order) {
    try {
      const candidate = await fetcher();
      if (!candidate) {
        continue;
      }
      if (candidate.ephemeralDownloadUrl) {
        return candidate;
      }
      fallbackMetadataOnly = fallbackMetadataOnly ?? candidate;
    } catch (error) {
      logger.warn(
        {
          paperId: paper.id,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
        "External provider resolution attempt failed",
      );
    }
  }

  return fallbackMetadataOnly;
}

export async function requestExternalPdfAcquisition(
  input: {
    paperId: string;
    userId: string;
    preferredProvider?: "UNPAYWALL" | "OPENALEX";
    requestId?: string;
  },
  deps: PaperFileServiceDeps = {},
): Promise<
  | { status: "READY"; file: PublicPaperFileDto }
  | {
      status: "QUEUED";
      jobId?: string;
      deduplicationId?: string;
      file?: PublicPaperFileDto;
    }
> {
  const prisma = deps.prisma ?? getPrismaClient();
  const enqueue = deps.enqueue ?? enqueueJob;

  const paper = await findPaperForAcquisition(prisma, input.paperId);
  if (!paper) {
    throw new AppError("NOT_FOUND", "Paper was not found.", { statusCode: 404 });
  }

  const existingShared = await findExistingSharedOaFile(prisma, input.paperId);
  if (existingShared?.scanStatus === "CLEAN") {
    return {
      status: "READY",
      file: toPublicPaperFileDto(existingShared, input.userId),
    };
  }
  if (existingShared?.scanStatus === "PENDING") {
    return {
      status: "QUEUED",
      deduplicationId: `scan:${existingShared.id}`,
      file: toPublicPaperFileDto(existingShared, input.userId),
    };
  }

  const candidate = await resolveExternalCandidate(
    paper,
    input.preferredProvider,
    deps,
    input.requestId,
  );

  if (!candidate) {
    throw new AppError(
      "LICENSE_NOT_PERMITTED",
      "No legal open-access PDF source is available for local storage. Use the external source link instead.",
      {
        statusCode: 422,
        details: [
          {
            reason: "NO_EXTERNAL_OA_SOURCE",
            fallbackUrl: sanitizeProvenanceUrl(paper.landingPageUrl),
            oaStatus: paper.openAccess === false ? "closed" : "unknown",
            license: null,
          },
        ],
      },
    );
  }

  const licenseDecision = evaluateStorageLicensePolicy({
    license: candidate.license,
    oaStatus: candidate.oaStatus,
    isOpenAccess: candidate.isOpenAccess,
  });

  if (!licenseDecision.allowed || !candidate.ephemeralDownloadUrl) {
    const safeFallback = sanitizeProvenanceUrl(
      candidate.landingPageUrl ?? paper.landingPageUrl,
    );
    await recordPaperAuditLogSafe(prisma, {
      actorUserId: input.userId,
      action: "PAPER_FILE_ACQUIRE_LINK_OUT_ONLY",
      entityType: "Paper",
      entityId: input.paperId,
      afterState: {
        provider: candidate.provider,
        license: licenseDecision.allowed
          ? licenseDecision.canonicalLicense
          : licenseDecision.normalizedLicense,
        oaStatus: candidate.oaStatus,
        reason: licenseDecision.allowed
          ? "MISSING_PDF_DOWNLOAD_URL"
          : licenseDecision.reason,
        fallbackUrl: safeFallback,
      },
      requestId: input.requestId,
    });

    throw new AppError(
      "LICENSE_NOT_PERMITTED",
      "Document license does not permit local caching. Please open the original external source.",
      {
        statusCode: 422,
        details: [
          {
            reason: licenseDecision.allowed
              ? "MISSING_PDF_DOWNLOAD_URL"
              : licenseDecision.reason,
            fallbackUrl: safeFallback,
            oaStatus: candidate.oaStatus,
            license: licenseDecision.allowed
              ? licenseDecision.canonicalLicense
              : licenseDecision.normalizedLicense,
          },
        ],
      },
    );
  }

  const deduplicationId = `acquire:${input.paperId}`;
  const enqueued = await enqueue(
    QUEUE_NAMES.PAPER_INGESTION,
    {
      kind: "ACQUIRE_EXTERNAL_PDF",
      paperId: input.paperId,
      requestedByUserId: input.userId,
      ...(input.preferredProvider
        ? { preferredProvider: input.preferredProvider }
        : {}),
      ...(input.requestId ? { requestId: input.requestId } : {}),
    },
    {
      deduplication: { id: deduplicationId },
    },
  );

  await recordPaperAuditLogSafe(prisma, {
    actorUserId: input.userId,
    action: "PAPER_FILE_ACQUIRE_QUEUED",
    entityType: "Paper",
    entityId: input.paperId,
    afterState: {
      provider: candidate.provider,
      license: licenseDecision.canonicalLicense,
      deduplicationId,
      jobId: enqueued.id ?? null,
    },
    requestId: input.requestId,
  });

  return {
    status: "QUEUED",
    jobId: enqueued.id,
    deduplicationId,
  };
}

export async function executeExternalPdfAcquisition(
  input: {
    paperId: string;
    requestedByUserId?: string;
    preferredProvider?: "UNPAYWALL" | "OPENALEX";
    requestId?: string;
  },
  deps: PaperFileServiceDeps = {},
): Promise<{
  status: "ALREADY_EXISTS" | "LINK_OUT_ONLY" | "QUEUED_SCAN";
  paperFileId?: string;
  reason?: string;
}> {
  const prisma = deps.prisma ?? getPrismaClient();
  const storage = deps.storage ?? storageAdapter;
  const enqueue = deps.enqueue ?? enqueueJob;
  const fetcher = deps.fetchExternalPdf ?? fetchExternalPdfSafely;

  const existingShared = await findExistingSharedOaFile(prisma, input.paperId);
  if (existingShared) {
    return { status: "ALREADY_EXISTS", paperFileId: existingShared.id };
  }

  const paper = await findPaperForAcquisition(prisma, input.paperId);
  if (!paper) {
    return { status: "LINK_OUT_ONLY", reason: "PAPER_NOT_FOUND" };
  }

  const candidate = await resolveExternalCandidate(
    paper,
    input.preferredProvider,
    deps,
    input.requestId,
  );
  if (!candidate || !candidate.ephemeralDownloadUrl) {
    return { status: "LINK_OUT_ONLY", reason: "NO_EXTERNAL_OA_SOURCE" };
  }

  const licenseDecision = evaluateStorageLicensePolicy({
    license: candidate.license,
    oaStatus: candidate.oaStatus,
    isOpenAccess: candidate.isOpenAccess,
  });
  if (!licenseDecision.allowed) {
    await recordPaperAuditLogSafe(prisma, {
      actorUserId: input.requestedByUserId ?? null,
      action: "PAPER_FILE_ACQUIRE_LINK_OUT_ONLY",
      entityType: "Paper",
      entityId: input.paperId,
      afterState: {
        provider: candidate.provider,
        license: licenseDecision.normalizedLicense,
        oaStatus: candidate.oaStatus,
        reason: licenseDecision.reason,
      },
      requestId: input.requestId,
    });
    return { status: "LINK_OUT_ONLY", reason: licenseDecision.reason };
  }

  // Ephemeral download URL stays strictly in memory.
  const downloaded = await fetcher(candidate.ephemeralDownloadUrl);
  const safeProvenanceUrl = sanitizeProvenanceUrl(
    candidate.ephemeralDownloadUrl,
    candidate.landingPageUrl ?? paper.landingPageUrl,
  );

  const fileId = randomUUID();
  const storageKey = buildPaperFileStorageKey(input.paperId, fileId);
  const safeFilename = `${(paper.doi ?? paper.id).replace(/[^a-zA-Z0-9._-]+/g, "_")}.pdf`.slice(
    0,
    120,
  );

  await storage.uploadObject({
    bucket: "uploads",
    storageKey,
    body: downloaded.buffer,
    contentType: "application/pdf",
    maxBytes: MAX_PDF_UPLOAD_BYTES,
    metadata: {
      paperid: input.paperId,
      accesstype: licenseDecision.accessType,
      checksumsha256: downloaded.checksumSha256,
    },
  });

  let storedRow: PaperFileRow;
  let deduplicated = false;

  try {
    const txRes = await prisma.$transaction(async (tx) => {
      const lockRes = await lockPapersInOrder(tx, [input.paperId]);
      if (!lockRes.allLocked) {
        throw new AppError("NOT_FOUND", "Paper was not found.", {
          statusCode: 404,
        });
      }

      const duplicate = await findDuplicateSharedOaFile(
        tx,
        input.paperId,
        downloaded.checksumSha256,
      );
      if (duplicate) {
        return { row: duplicate, deduplicated: true };
      }

      const inserted = await createPaperFileRecord(tx, {
        id: fileId,
        paperId: input.paperId,
        storageKey,
        originalFilename: safeFilename,
        mimeType: "application/pdf",
        fileSize: downloaded.fileSize,
        checksumSha256: downloaded.checksumSha256,
        accessType: licenseDecision.accessType,
        license: licenseDecision.canonicalLicense,
        sourceProvider: candidate.provider,
        sourceUrl: safeProvenanceUrl,
        uploadedBy: null,
      });

      await recordPaperAuditLog(tx, {
        actorUserId: input.requestedByUserId ?? null,
        action: "PAPER_FILE_ACQUIRED",
        entityType: "PaperFile",
        entityId: inserted.id,
        afterState: {
          paperId: input.paperId,
          accessType: inserted.accessType,
          license: inserted.license,
          sourceProvider: inserted.sourceProvider,
          sourceUrl: inserted.sourceUrl,
          checksumSha256: inserted.checksumSha256,
          fileSize: inserted.fileSize,
        },
        requestId: input.requestId,
      });

      return { row: inserted, deduplicated: false };
    });

    storedRow = txRes.row;
    deduplicated = txRes.deduplicated;

    if (deduplicated) {
      await compensateOrphanStorageObject(
        storage,
        enqueue,
        storageKey,
        "ACQUIRE_DEDUPLICATED",
        storedRow.id,
        input.requestId,
      );
    }
  } catch (error) {
    await compensateOrphanStorageObject(
      storage,
      enqueue,
      storageKey,
      "ACQUIRE_DB_TX_FAILED",
      fileId,
      input.requestId,
    );

    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      const winner = await findDuplicateSharedOaFile(
        prisma,
        input.paperId,
        downloaded.checksumSha256,
      );
      if (winner) {
        return { status: "ALREADY_EXISTS", paperFileId: winner.id };
      }
    }

    throw error;
  }

  if (storedRow.scanStatus === "PENDING") {
    await enqueue(
      QUEUE_NAMES.PAPER_INGESTION,
      {
        kind: "SCAN_PAPER_FILE",
        paperId: input.paperId,
        paperFileId: storedRow.id,
        storageKey: storedRow.storageKey,
        ...(input.requestedByUserId
          ? { requestedByUserId: input.requestedByUserId }
          : {}),
        ...(input.requestId ? { requestId: input.requestId } : {}),
      },
      {
        deduplication: { id: `scan:${storedRow.id}` },
      },
    );
  }

  return { status: "QUEUED_SCAN", paperFileId: storedRow.id };
}

export async function issuePaperFileAccessUrl(
  input: {
    paperId: string;
    fileId: string;
    viewerUserId: string | null;
    viewerRoles?: readonly RoleName[];
    disposition?: "inline" | "attachment";
    requestId?: string;
  },
  deps: PaperFileServiceDeps = {},
): Promise<{
  accessUrl: string;
  expiresInSeconds: number;
  mimeType: "application/pdf";
  filename: string;
}> {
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
      "Local file access is not permitted for restricted references.",
      { statusCode: 403 },
    );
  }

  let isAdminModerationAccess = false;
  if (file.accessType === "USER_UPLOAD") {
    if (!input.viewerUserId) {
      throw new AppError("UNAUTHORIZED", "Authentication is required.", {
        statusCode: 401,
      });
    }
    const isOwner =
      file.uploadedBy !== null && file.uploadedBy === input.viewerUserId;
    if (!isOwner) {
      if (isAdmin) {
        isAdminModerationAccess = true;
      } else {
        throw new AppError(
          "FORBIDDEN",
          "You do not have permission to access this private document.",
          { statusCode: 403 },
        );
      }
    }
  }

  if (file.scanStatus !== "CLEAN") {
    throw new AppError(
      "INVALID_STATE_TRANSITION",
      "Document is not available for access until security scanning passes.",
      {
        statusCode: 409,
        details: [{ scanStatus: file.scanStatus }],
      },
    );
  }

  const disposition = input.disposition ?? "inline";
  const accessUrl = await storage.getSignedDownloadUrl({
    bucket: "uploads",
    storageKey: file.storageKey,
    expiresInSeconds: SIGNED_URL_DEFAULT_TTL_SECONDS,
    filename: file.originalFilename,
    disposition,
    contentType: "application/pdf",
  });

  if (isAdminModerationAccess) {
    await recordPaperAuditLog(prisma, {
      actorUserId: input.viewerUserId,
      action: "PAPER_FILE_ADMIN_ACCESS",
      entityType: "PaperFile",
      entityId: file.id,
      afterState: {
        paperId: input.paperId,
        accessType: file.accessType,
        disposition,
      },
      requestId: input.requestId,
    });
  } else {
    await recordPaperAuditLogSafe(prisma, {
      actorUserId: input.viewerUserId,
      action: "PAPER_FILE_ACCESS_ISSUED",
      entityType: "PaperFile",
      entityId: file.id,
      afterState: {
        paperId: input.paperId,
        accessType: file.accessType,
        disposition,
      },
      requestId: input.requestId,
    });
  }

  return {
    accessUrl,
    expiresInSeconds: SIGNED_URL_DEFAULT_TTL_SECONDS,
    mimeType: "application/pdf",
    filename: file.originalFilename,
  };
}

export async function requestManualRescan(
  input: {
    paperId: string;
    fileId: string;
    actorUserId: string;
    actorRoles: readonly RoleName[];
    requestId?: string;
  },
  deps: PaperFileServiceDeps = {},
): Promise<{
  queued: boolean;
  alreadyInFlight: boolean;
  fileId: string;
  scanStatus: FileScanStatus;
}> {
  const prisma = deps.prisma ?? getPrismaClient();
  const enqueue = deps.enqueue ?? enqueueJob;
  const queueInspector =
    deps.queueInspector ?? getQueue(QUEUE_NAMES.PAPER_INGESTION);

  const isEditorOrAdmin =
    input.actorRoles.includes("ADMIN") || input.actorRoles.includes("EDITOR");

  const txResult = await prisma.$transaction(async (tx) => {
    const row = await findPaperFileForUpdate(tx, input.paperId, input.fileId);
    if (!row) {
      throw new AppError("NOT_FOUND", "Paper file was not found.", {
        statusCode: 404,
      });
    }

    if (row.accessType === "USER_UPLOAD") {
      const isOwner =
        row.uploadedBy !== null && row.uploadedBy === input.actorUserId;
      if (!isOwner && !isEditorOrAdmin) {
        throw new AppError(
          "FORBIDDEN",
          "You do not have permission to rescan this file.",
          { statusCode: 403 },
        );
      }
    } else if (!isEditorOrAdmin) {
      throw new AppError(
        "FORBIDDEN",
        "Only editors or administrators may rescan shared files.",
        { statusCode: 403 },
      );
    }

    if (row.scanStatus !== "PENDING") {
      throw new AppError(
        "INVALID_STATE_TRANSITION",
        "Only PENDING files may be queued for rescanning.",
        {
          statusCode: 409,
          details: [{ scanStatus: row.scanStatus }],
        },
      );
    }

    const dedupStatus = await isDeduplicatedJobInFlight(
      queueInspector,
      `scan:${row.id}`,
    );
    if (dedupStatus.inFlight) {
      return {
        alreadyInFlight: true,
        row,
      };
    }

    const nextScanError = formatRetryableScanError("MANUAL_RESCAN_QUEUED", 0);
    await tx.paperFile.update({
      where: { id: row.id },
      data: { scanError: nextScanError },
    });

    await recordPaperAuditLog(tx, {
      actorUserId: input.actorUserId,
      action: "PAPER_FILE_MANUAL_RESCAN",
      entityType: "PaperFile",
      entityId: row.id,
      beforeState: { scanError: row.scanError },
      afterState: { scanError: nextScanError },
      requestId: input.requestId,
    });

    return {
      alreadyInFlight: false,
      row,
    };
  });

  if (txResult.alreadyInFlight) {
    return {
      queued: false,
      alreadyInFlight: true,
      fileId: txResult.row.id,
      scanStatus: "PENDING",
    };
  }

  try {
    await enqueue(
      QUEUE_NAMES.PAPER_INGESTION,
      {
        kind: "SCAN_PAPER_FILE",
        paperId: input.paperId,
        paperFileId: txResult.row.id,
        storageKey: txResult.row.storageKey,
        requestedByUserId: input.actorUserId,
        ...(input.requestId ? { requestId: input.requestId } : {}),
      },
      {
        deduplication: { id: `scan:${txResult.row.id}` },
      },
    );
  } catch (enqueueErr) {
    const failedError = formatRetryableScanError("SCAN_ENQUEUE_FAILED", 0);
    await prisma.paperFile
      .updateMany({
        where: { id: txResult.row.id, scanStatus: "PENDING" },
        data: { scanError: failedError },
      })
      .catch(() => undefined);

    throw new AppError(
      "SERVICE_UNAVAILABLE",
      "Security scanner queue is currently unavailable.",
      { statusCode: 503, cause: enqueueErr },
    );
  }

  return {
    queued: true,
    alreadyInFlight: false,
    fileId: txResult.row.id,
    scanStatus: "PENDING",
  };
}

export async function deletePaperFile(
  input: {
    paperId: string;
    fileId: string;
    actorUserId: string;
    actorRoles: readonly RoleName[];
    takedownReason?: string;
    referenceId?: string;
    requestId?: string;
  },
  deps: PaperFileServiceDeps = {},
): Promise<{
  deleted: true;
  fileId: string;
  storageDeleted: boolean;
  takedownStage: TakedownStage;
}> {
  const prisma = deps.prisma ?? getPrismaClient();
  const storage = deps.storage ?? storageAdapter;
  const enqueue = deps.enqueue ?? enqueueJob;

  const isAdmin = input.actorRoles.includes("ADMIN");
  const isEditorOrAdmin = isAdmin || input.actorRoles.includes("EDITOR");
  const sanitizedReason = input.takedownReason
    ? sanitizeScanError(input.takedownReason)
    : undefined;
  const sanitizedRef = input.referenceId
    ? sanitizeScanError(input.referenceId).slice(0, 120)
    : undefined;

  const deletedFile = await prisma.$transaction(async (tx) => {
    const existing = await findPaperFileById(tx, input.paperId, input.fileId);
    if (!existing) {
      throw new AppError("NOT_FOUND", "Paper file was not found.", {
        statusCode: 404,
      });
    }

    if (existing.accessType === "USER_UPLOAD") {
      const isOwner =
        existing.uploadedBy !== null &&
        existing.uploadedBy === input.actorUserId;
      if (!isOwner && !isAdmin) {
        throw new AppError(
          "FORBIDDEN",
          "You do not have permission to delete this file.",
          { statusCode: 403 },
        );
      }
      await lockUserForQuota(tx, existing.uploadedBy ?? input.actorUserId);
    } else if (!isEditorOrAdmin) {
      throw new AppError(
        "FORBIDDEN",
        "Only editors or administrators may remove shared repository files.",
        { statusCode: 403 },
      );
    }

    const paperLock = await lockPapersInOrder(tx, [input.paperId]);
    if (!paperLock.allLocked) {
      throw new AppError("NOT_FOUND", "Paper was not found.", {
        statusCode: 404,
      });
    }

    const lockedRow = await findPaperFileById(tx, input.paperId, input.fileId);
    if (!lockedRow) {
      throw new AppError("NOT_FOUND", "Paper file was not found.", {
        statusCode: 404,
      });
    }

    const isTakedownAction =
      Boolean(sanitizedReason || sanitizedRef) ||
      lockedRow.accessType === "OPEN_ACCESS" ||
      lockedRow.accessType === "PUBLIC_DOMAIN" ||
      (isAdmin && lockedRow.uploadedBy !== input.actorUserId);

    // Detach any referencing EvidenceCitation rows, downgrade non-REJECTED statuses to PENDING,
    // and write AuditLog before deleting PaperFile (composite FK cascades remaining PaperChunks).
    await detachCitationsBeforePaperFileDeletion(tx, {
      paperFileId: lockedRow.id,
      actorUserId: input.actorUserId,
      requestId: input.requestId,
    });

    await tx.paperFile.delete({
      where: { id: lockedRow.id },
    });

    await recordPaperAuditLog(tx, {
      actorUserId: input.actorUserId,
      action: isTakedownAction
        ? "PAPER_FILE_TAKEDOWN_DELETED"
        : "PAPER_FILE_DELETED",
      entityType: "PaperFile",
      entityId: lockedRow.id,
      beforeState: {
        paperId: lockedRow.paperId,
        accessType: lockedRow.accessType,
        license: lockedRow.license,
        sourceProvider: lockedRow.sourceProvider,
        sourceUrl: lockedRow.sourceUrl,
        checksumSha256: lockedRow.checksumSha256,
        fileSize: lockedRow.fileSize,
        scanStatus: lockedRow.scanStatus,
        uploadedBy: lockedRow.uploadedBy,
      },
      afterState: {
        takedownStage: "ACCESS_BLOCKED",
        ...(sanitizedReason ? { takedownReason: sanitizedReason } : {}),
        ...(sanitizedRef ? { referenceId: sanitizedRef } : {}),
      },
      requestId: input.requestId,
    });

    return lockedRow;
  });

  // Post-commit physical deletion only (PDF object + extraction artifact if present).
  if (deletedFile.extractionArtifactKey) {
    await compensateOrphanStorageObject(
      storage,
      enqueue,
      deletedFile.extractionArtifactKey,
      "PAPER_FILE_DELETED_EXTRACTION_ARTIFACT",
      deletedFile.id,
      input.requestId,
    );
  }

  try {
    await storage.deleteObject({
      bucket: "uploads",
      storageKey: deletedFile.storageKey,
    });

    await recordPaperAuditLogSafe(prisma, {
      actorUserId: input.actorUserId,
      action: "PAPER_FILE_STORAGE_CLEANED",
      entityType: "PaperFile",
      entityId: deletedFile.id,
      afterState: {
        takedownStage: "PHYSICALLY_DELETED",
        storageDeleted: true,
        paperId: deletedFile.paperId,
      },
      requestId: input.requestId,
    });

    return {
      deleted: true,
      fileId: deletedFile.id,
      storageDeleted: true,
      takedownStage: "FULLY_COMPLETED",
    };
  } catch (error) {
    logger.warn(
      {
        paperFileId: deletedFile.id,
        storageKey: deletedFile.storageKey,
        errorName: error instanceof Error ? error.name : "UnknownError",
      },
      "Post-commit storage deletion failed; scheduling background cleanup",
    );

    await enqueue(
      QUEUE_NAMES.PAPER_INGESTION,
      {
        kind: "CLEANUP_ORPHAN_OBJECT",
        bucket: "uploads",
        storageKey: deletedFile.storageKey,
        reason: "TAKEDOWN_POST_COMMIT_DELETE_FAILED",
        paperFileId: deletedFile.id,
        ...(input.requestId ? { requestId: input.requestId } : {}),
      },
      {
        deduplication: {
          id: buildCleanupDeduplicationId(deletedFile.storageKey),
        },
      },
    ).catch((enqueueErr) => {
      logger.error(
        {
          paperFileId: deletedFile.id,
          errorName:
            enqueueErr instanceof Error ? enqueueErr.name : "UnknownError",
        },
        "Failed to schedule cleanup after takedown S3 deletion error",
      );
    });

    return {
      deleted: true,
      fileId: deletedFile.id,
      storageDeleted: false,
      takedownStage: "ACCESS_BLOCKED",
    };
  }
}

export async function deletePaperSafely(
  input: {
    paperId: string;
    actorUserId: string;
    requestId?: string;
  },
  deps: PaperFileServiceDeps = {},
): Promise<{
  deleted: true;
  paperId: string;
  deletedFileCount: number;
  storageCleanedCount: number;
}> {
  const prisma = deps.prisma ?? getPrismaClient();
  const storage = deps.storage ?? storageAdapter;
  const enqueue = deps.enqueue ?? enqueueJob;

  const deletedStorageKeys = await prisma.$transaction(async (tx) => {
    const lockRes = await lockPapersInOrder(tx, [input.paperId]);
    if (!lockRes.allLocked) {
      throw new AppError("NOT_FOUND", "Paper was not found.", {
        statusCode: 404,
      });
    }

    const [deepDiveCount, comparisonCount, jsonbReferenced] = await Promise.all([
      tx.deepDive.count({ where: { paperId: input.paperId } }),
      tx.analysisRunPaper.count({ where: { paperId: input.paperId } }),
      isPaperReferencedInDeepDives(input.paperId, tx),
    ]);

    if (deepDiveCount > 0 || comparisonCount > 0 || jsonbReferenced) {
      throw new AppError(
        "CONFLICT",
        "Paper cannot be deleted while referenced in Deep Dives or comparison runs.",
        {
          statusCode: 409,
          details: [{ deepDiveCount, comparisonCount, jsonbReferenced }],
        },
      );
    }

    const files = await tx.paperFile.findMany({
      where: { paperId: input.paperId },
      select: { id: true, storageKey: true, extractionArtifactKey: true },
    });

    await tx.paper.delete({
      where: { id: input.paperId },
    });

    await recordPaperAuditLog(tx, {
      actorUserId: input.actorUserId,
      action: "PAPER_DELETED",
      entityType: "Paper",
      entityId: input.paperId,
      beforeState: {
        fileCount: files.length,
        fileIds: files.map((f) => f.id),
      },
      afterState: {
        deleted: true,
      },
      requestId: input.requestId,
    });

    return files;
  });

  let storageCleanedCount = 0;
  for (const file of deletedStorageKeys) {
    const cleaned = await compensateOrphanStorageObject(
      storage,
      enqueue,
      file.storageKey,
      "PAPER_DELETED",
      file.id,
      input.requestId,
    );
    if (cleaned) {
      storageCleanedCount += 1;
    }
    if (file.extractionArtifactKey) {
      await compensateOrphanStorageObject(
        storage,
        enqueue,
        file.extractionArtifactKey,
        "PAPER_DELETED_EXTRACTION_ARTIFACT",
        file.id,
        input.requestId,
      );
    }
  }

  return {
    deleted: true,
    paperId: input.paperId,
    deletedFileCount: deletedStorageKeys.length,
    storageCleanedCount,
  };
}
