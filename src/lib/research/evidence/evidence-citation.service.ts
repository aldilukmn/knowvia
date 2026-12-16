import type { VerificationStatus } from "@prisma/client";
import { z } from "zod";
import { lockPapersInOrder } from "@/infrastructure/database/locking";
import {
  getPrismaClient,
  type PrismaClient,
  type PrismaTransactionClient,
} from "@/infrastructure/database/prisma";
import { AppError } from "@/lib/errors/app-error";
import { parsePaperChunkMetadata } from "@/lib/research/chunking/chunking-limits";
import type { ChunkSwapCitationReconciler } from "@/lib/research/chunking/paper-chunk.repository";
import { recordPaperAuditLog } from "@/lib/research/files/audit-log.service";

const UuidSchema = z.string().uuid();

export interface CreateChunkEvidenceCitationInput {
  analysisSectionId: string;
  paperId: string;
  paperChunkId: string;
  claim: string;
  quote: string;
  pageNumber?: number;
  actorUserId?: string | null;
  requestId?: string;
}

export interface StoredEvidenceCitationRecord {
  id: string;
  analysisSectionId: string;
  paperId: string;
  paperChunkId: string | null;
  pageNumber: number | null;
  quote: string;
  claim: string;
  verificationStatus: VerificationStatus;
  createdAt: Date;
}

export function normalizeEvidenceTextForMatch(raw: string): string {
  return raw.normalize("NFC").replace(/\s+/g, " ").trim();
}

/**
 * Creates an `EvidenceCitation` strictly grounded in an existing `PaperChunk` and
 * `AnalysisSection -> AnalysisRun`. Always initializes `verificationStatus = "PENDING"`.
 */
export async function createChunkEvidenceCitation(
  input: CreateChunkEvidenceCitationInput,
  deps: { prisma?: PrismaClient } = {},
): Promise<StoredEvidenceCitationRecord> {
  if (
    !UuidSchema.safeParse(input.analysisSectionId).success ||
    !UuidSchema.safeParse(input.paperId).success ||
    !UuidSchema.safeParse(input.paperChunkId).success
  ) {
    throw new AppError(
      "VALIDATION_ERROR",
      "analysisSectionId, paperId, and paperChunkId must be valid UUIDs.",
      { statusCode: 400 },
    );
  }

  const trimmedClaim = input.claim.normalize("NFC").trim();
  const trimmedQuote = input.quote.normalize("NFC").trim();
  const normalizedQuote = normalizeEvidenceTextForMatch(trimmedQuote);

  if (trimmedClaim.length === 0 || normalizedQuote.length === 0) {
    throw new AppError(
      "VALIDATION_ERROR",
      "claim and quote must be non-empty.",
      { statusCode: 400 },
    );
  }

  if (
    input.pageNumber !== undefined &&
    (!Number.isInteger(input.pageNumber) || input.pageNumber < 1)
  ) {
    throw new AppError(
      "VALIDATION_ERROR",
      "pageNumber must be a positive integer.",
      { statusCode: 400 },
    );
  }

  const prisma = deps.prisma ?? getPrismaClient();

  return prisma.$transaction(async (tx) => {
    const paperLock = await lockPapersInOrder(tx, [input.paperId]);
    if (!paperLock.allLocked) {
      throw new AppError("NOT_FOUND", "Paper was not found.", {
        statusCode: 404,
      });
    }

    const chunk = await tx.paperChunk.findUnique({
      where: { id: input.paperChunkId },
      select: {
        id: true,
        paperId: true,
        paperFileId: true,
        content: true,
        pageNumber: true,
        metadata: true,
        paperFile: {
          select: {
            id: true,
            accessType: true,
            scanStatus: true,
          },
        },
      },
    });

    if (!chunk) {
      throw new AppError("NOT_FOUND", "PaperChunk was not found.", {
        statusCode: 404,
      });
    }

    if (chunk.paperId !== input.paperId) {
      throw new AppError(
        "VALIDATION_ERROR",
        "CROSS_PAPER_EVIDENCE_FORBIDDEN: PaperChunk belongs to a different paper.",
        { statusCode: 422 },
      );
    }

    if (!chunk.paperFile) {
      throw new AppError("NOT_FOUND", "Parent PaperFile was not found.", {
        statusCode: 404,
      });
    }

    if (chunk.paperFile.accessType === "RESTRICTED_REFERENCE") {
      throw new AppError(
        "FORBIDDEN",
        "Restricted reference files cannot be cited as evidence.",
        { statusCode: 403 },
      );
    }

    if (chunk.paperFile.scanStatus !== "CLEAN") {
      throw new AppError(
        "INVALID_STATE_TRANSITION",
        "Only CLEAN paper files may be cited as evidence.",
        { statusCode: 409 },
      );
    }

    const analysisSection = await tx.analysisSection.findUnique({
      where: { id: input.analysisSectionId },
      select: {
        id: true,
        analysisRun: {
          select: {
            id: true,
            paperId: true,
            analysisType: true,
            comparisonItems: {
              select: { paperId: true },
            },
          },
        },
      },
    });

    if (!analysisSection) {
      throw new AppError("NOT_FOUND", "AnalysisSection was not found.", {
        statusCode: 404,
      });
    }

    const run = analysisSection.analysisRun;
    const isAllowedPaper =
      run.analysisType === "COMPARISON"
        ? run.comparisonItems.some((item) => item.paperId === input.paperId)
        : run.paperId === input.paperId;

    if (!isAllowedPaper) {
      throw new AppError(
        "VALIDATION_ERROR",
        "PROVENANCE_INTEGRITY_ERROR: Paper does not belong to the target AnalysisRun.",
        { statusCode: 422 },
      );
    }

    const normalizedChunkContent = normalizeEvidenceTextForMatch(chunk.content);
    if (!normalizedChunkContent.includes(normalizedQuote)) {
      throw new AppError(
        "VALIDATION_ERROR",
        "QUOTE_NOT_FOUND_IN_CHUNK: Exact normalized quote must appear inside the target PaperChunk.",
        { statusCode: 422 },
      );
    }

    const chunkMeta = parsePaperChunkMetadata(chunk.metadata);
    const rangeStart = chunkMeta?.startPage ?? chunk.pageNumber;
    const rangeEnd = chunkMeta?.endPage ?? chunk.pageNumber;

    if (
      input.pageNumber !== undefined &&
      rangeStart !== null &&
      rangeEnd !== null &&
      (input.pageNumber < rangeStart || input.pageNumber > rangeEnd)
    ) {
      throw new AppError(
        "VALIDATION_ERROR",
        `pageNumber ${input.pageNumber} falls outside PaperChunk page range [${rangeStart}, ${rangeEnd}].`,
        { statusCode: 422 },
      );
    }

    const resolvedPageNumber = input.pageNumber ?? chunk.pageNumber ?? null;

    const created = await tx.evidenceCitation.create({
      data: {
        analysisSectionId: input.analysisSectionId,
        paperId: input.paperId,
        paperChunkId: chunk.id,
        pageNumber: resolvedPageNumber,
        quote: trimmedQuote,
        claim: trimmedClaim,
        verificationStatus: "PENDING",
      },
      select: {
        id: true,
        analysisSectionId: true,
        paperId: true,
        paperChunkId: true,
        pageNumber: true,
        quote: true,
        claim: true,
        verificationStatus: true,
        createdAt: true,
      },
    });

    await recordPaperAuditLog(tx, {
      actorUserId: input.actorUserId ?? null,
      action: "EVIDENCE_CITATION_CREATED_FROM_CHUNK",
      entityType: "EvidenceCitation",
      entityId: created.id,
      afterState: {
        paperId: created.paperId,
        paperChunkId: created.paperChunkId,
        analysisSectionId: created.analysisSectionId,
        pageNumber: created.pageNumber,
        verificationStatus: created.verificationStatus,
      },
      requestId: input.requestId,
    });

    return created;
  });
}

interface CandidateReanchorChunk {
  id: string;
  pageNumber: number | null;
  startPage: number | null;
  endPage: number | null;
  fullNorm: string;
  bodyNorm: string;
}

/**
 * Re-anchors existing `EvidenceCitation` pointers when chunks of a `PaperFile` are replaced.
 * - Identical full quote match: updates `paperChunkId` cleanly (preferring non-overlap body & overlapping page)
 *   and preserves existing `verificationStatus`.
 * - No full match / material extraction divergence: detaches `paperChunkId = NULL`, downgrades non-`REJECTED`
 *   statuses (including `VERIFIED` & `UNVERIFIED`) to `PENDING` (`REJECTED` stays `REJECTED`), preserves
 *   `quote`/`claim`/`pageNumber`, and writes `EVIDENCE_CITATION_REVERIFICATION_REQUIRED` AuditLog.
 */
export const reconcileCitationsOnChunkSwap: ChunkSwapCitationReconciler = async ({
  tx,
  paperFileId,
  oldChunks,
  newChunks,
  actorUserId,
  requestId,
}) => {
  const oldChunkIds = oldChunks.map((c) => c.id);
  if (oldChunkIds.length === 0) {
    return { reanchoredCount: 0, detachedCount: 0 };
  }

  const referencing = await tx.evidenceCitation.findMany({
    where: { paperChunkId: { in: oldChunkIds } },
    select: {
      id: true,
      paperId: true,
      paperChunkId: true,
      pageNumber: true,
      quote: true,
      verificationStatus: true,
    },
  });

  if (referencing.length === 0) {
    return { reanchoredCount: 0, detachedCount: 0 };
  }

  const candidates: CandidateReanchorChunk[] = newChunks.map((nc) => {
    const meta = parsePaperChunkMetadata(nc.metadata);
    const bodyStart = meta?.overlap.bodyCharStart ?? 0;
    return {
      id: nc.id,
      pageNumber: nc.pageNumber,
      startPage: meta?.startPage ?? nc.pageNumber,
      endPage: meta?.endPage ?? nc.pageNumber,
      fullNorm: normalizeEvidenceTextForMatch(nc.content),
      bodyNorm: normalizeEvidenceTextForMatch(nc.content.slice(bodyStart)),
    };
  });

  let reanchoredCount = 0;
  let detachedCount = 0;

  for (const citation of referencing) {
    const quoteNorm = normalizeEvidenceTextForMatch(citation.quote);
    let bestMatch: CandidateReanchorChunk | null = null;
    let bestScore = -1;

    if (quoteNorm.length > 0) {
      for (const cand of candidates) {
        const inFull = cand.fullNorm.includes(quoteNorm);
        if (!inFull) {
          continue;
        }
        const inBody = cand.bodyNorm.includes(quoteNorm);
        const pageOverlaps =
          citation.pageNumber !== null &&
          cand.startPage !== null &&
          cand.endPage !== null &&
          citation.pageNumber >= cand.startPage &&
          citation.pageNumber <= cand.endPage;

        let score = 1;
        if (inBody && pageOverlaps) score = 4;
        else if (inBody) score = 3;
        else if (pageOverlaps) score = 2;

        if (score > bestScore) {
          bestScore = score;
          bestMatch = cand;
          if (score === 4) {
            break;
          }
        }
      }
    }

    if (bestMatch) {
      await tx.evidenceCitation.update({
        where: { id: citation.id },
        data: { paperChunkId: bestMatch.id },
      });

      await recordPaperAuditLog(tx, {
        actorUserId: actorUserId ?? null,
        action: "EVIDENCE_CITATION_CHUNK_REANCHORED",
        entityType: "EvidenceCitation",
        entityId: citation.id,
        beforeState: {
          paperChunkId: citation.paperChunkId,
          verificationStatus: citation.verificationStatus,
        },
        afterState: {
          paperChunkId: bestMatch.id,
          verificationStatus: citation.verificationStatus,
          reason: "RECHUNK_QUOTE_MATCHED_IDENTICAL",
        },
        requestId,
      });

      reanchoredCount += 1;
      continue;
    }

    const nextStatus: VerificationStatus =
      citation.verificationStatus === "REJECTED" ? "REJECTED" : "PENDING";

    await tx.evidenceCitation.update({
      where: { id: citation.id },
      data: {
        paperChunkId: null,
        verificationStatus: nextStatus,
      },
    });

    await recordPaperAuditLog(tx, {
      actorUserId: actorUserId ?? null,
      action: "EVIDENCE_CITATION_REVERIFICATION_REQUIRED",
      entityType: "EvidenceCitation",
      entityId: citation.id,
      beforeState: {
        paperChunkId: citation.paperChunkId,
        paperFileId,
        verificationStatus: citation.verificationStatus,
      },
      afterState: {
        paperChunkId: null,
        verificationStatus: nextStatus,
        reason: "RECHUNK_UNMATCHED_OR_EXTRACTION_CHANGED",
        editorialReviewRequired: citation.verificationStatus !== "REJECTED",
      },
      requestId,
    });

    detachedCount += 1;
  }

  return { reanchoredCount, detachedCount };
};

/**
 * Executed before deleting a `PaperFile` inside an active Level-1 locked transaction:
 * explicitly detaches any `EvidenceCitation` pointing to its chunks, downgrades any non-`REJECTED`
 * status (`VERIFIED`, `UNVERIFIED`, etc.) to `PENDING`, and logs full `AuditLog` provenance.
 */
export async function detachCitationsBeforePaperFileDeletion(
  tx: PrismaTransactionClient,
  input: {
    paperFileId: string;
    actorUserId: string | null;
    requestId?: string;
  },
): Promise<number> {
  const referencing = await tx.evidenceCitation.findMany({
    where: {
      paperChunk: {
        paperFileId: input.paperFileId,
      },
    },
    select: {
      id: true,
      paperChunkId: true,
      verificationStatus: true,
    },
  });

  if (referencing.length === 0) {
    return 0;
  }

  for (const citation of referencing) {
    const nextStatus: VerificationStatus =
      citation.verificationStatus === "REJECTED" ? "REJECTED" : "PENDING";

    await tx.evidenceCitation.update({
      where: { id: citation.id },
      data: {
        paperChunkId: null,
        verificationStatus: nextStatus,
      },
    });

    await recordPaperAuditLog(tx, {
      actorUserId: input.actorUserId,
      action: "EVIDENCE_CITATION_REVERIFICATION_REQUIRED",
      entityType: "EvidenceCitation",
      entityId: citation.id,
      beforeState: {
        paperChunkId: citation.paperChunkId,
        paperFileId: input.paperFileId,
        verificationStatus: citation.verificationStatus,
      },
      afterState: {
        paperChunkId: null,
        verificationStatus: nextStatus,
        editorialReviewRequired: true,
        reason: "SOURCE_FILE_DELETED",
      },
      requestId: input.requestId,
    });
  }

  return referencing.length;
}
