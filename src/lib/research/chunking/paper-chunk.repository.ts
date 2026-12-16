import { FileAccessType, FileScanStatus, Prisma } from "@prisma/client";
import type {
  PrismaQueryClient,
  PrismaTransactionClient,
} from "@/infrastructure/database/prisma";
import type { ExtractionMetadataSummary } from "@/lib/research/extraction/extraction-limits";
import { parsePaperChunkMetadata, type PaperChunkMetadataV1 } from "./chunking-limits";
import type { ChunkingDraftChunk } from "./academic-chunker";

export interface StoredPaperChunkRow {
  id: string;
  paperId: string;
  paperFileId: string;
  section: string | null;
  content: string;
  pageNumber: number | null;
  chunkIndex: number;
  metadata: Prisma.JsonValue | null;
}

export interface PendingChunkReconcileCandidate {
  id: string;
  paperId: string;
  storageKey: string;
  accessType: FileAccessType;
  checksumSha256: string;
  scanStatus: FileScanStatus;
  extractionStatus: "COMPLETED" | "PARTIAL";
  extractionArtifactKey: string | null;
  extractionMetadata: Prisma.JsonValue | null;
  extractedAt: Date | null;
  createdAt: Date;
}

export interface ChunkSwapCitationReconciler {
  (input: {
    tx: PrismaTransactionClient;
    paperId: string;
    paperFileId: string;
    oldChunks: readonly StoredPaperChunkRow[];
    newChunks: readonly StoredPaperChunkRow[];
    actorUserId?: string | null;
    requestId?: string;
  }): Promise<{ reanchoredCount: number; detachedCount: number }>;
}

export async function findChunksByFileId(
  db: PrismaQueryClient,
  paperFileId: string,
): Promise<StoredPaperChunkRow[]> {
  return db.paperChunk.findMany({
    where: { paperFileId },
    orderBy: { chunkIndex: "asc" },
    select: {
      id: true,
      paperId: true,
      paperFileId: true,
      section: true,
      content: true,
      pageNumber: true,
      chunkIndex: true,
      metadata: true,
    },
  });
}

export async function findFirstChunkForFile(
  db: PrismaQueryClient,
  paperFileId: string,
): Promise<{
  id: string;
  chunkIndex: number;
  metadata: Prisma.JsonValue | null;
} | null> {
  return db.paperChunk.findFirst({
    where: { paperFileId },
    orderBy: { chunkIndex: "asc" },
    select: {
      id: true,
      chunkIndex: true,
      metadata: true,
    },
  });
}

export async function countChunksByFileId(
  db: PrismaQueryClient,
  paperFileId: string,
): Promise<number> {
  return db.paperChunk.count({
    where: { paperFileId },
  });
}

/**
 * Checks idempotency against actual persisted `paper_chunks` rows and `PaperFile` metadata.
 */
export async function hasCurrentGenerationChunks(
  db: PrismaQueryClient,
  paperFileId: string,
  extractionGenerationId: string,
  chunkerVersion: string,
): Promise<boolean> {
  const first = await findFirstChunkForFile(db, paperFileId);
  if (!first) {
    return false;
  }
  const meta = parsePaperChunkMetadata(first.metadata);
  if (!meta) {
    return false;
  }
  return (
    meta.extractionGenerationId === extractionGenerationId &&
    meta.chunkerVersion === chunkerVersion
  );
}

/**
 * Atomically replaces chunks for a `PaperFile` inside an active Level-1 locked transaction.
 * When old chunks exist, inserts replacement chunks with negative temporary `chunkIndex` values
 * (`-(i + 1)`), reconciles any referencing `EvidenceCitation` rows while both sets of UUIDs exist
 * in PostgreSQL, deletes old chunks (`chunk_index >= 0`), and flips negative indices to `0..N-1`.
 */
export async function replaceFileChunksAtomically(
  tx: PrismaTransactionClient,
  input: {
    paperId: string;
    paperFileId: string;
    draftChunks: readonly ChunkingDraftChunk[];
    actorUserId?: string | null;
    requestId?: string;
    reconcileCitations?: ChunkSwapCitationReconciler;
  },
): Promise<{
  insertedChunks: StoredPaperChunkRow[];
  replacedCount: number;
  reanchoredCount: number;
  detachedCount: number;
}> {
  const existingChunks = await findChunksByFileId(tx, input.paperFileId);

  if (existingChunks.length === 0) {
    const insertedChunks: StoredPaperChunkRow[] = [];
    for (const draft of input.draftChunks) {
      const created = await tx.paperChunk.create({
        data: {
          paperId: input.paperId,
          paperFileId: input.paperFileId,
          section: draft.section,
          content: draft.content,
          pageNumber: draft.pageNumber,
          chunkIndex: draft.chunkIndex,
          metadata: draft.metadata as unknown as Prisma.InputJsonValue,
        },
        select: {
          id: true,
          paperId: true,
          paperFileId: true,
          section: true,
          content: true,
          pageNumber: true,
          chunkIndex: true,
          metadata: true,
        },
      });
      insertedChunks.push(created);
    }

    return {
      insertedChunks,
      replacedCount: 0,
      reanchoredCount: 0,
      detachedCount: 0,
    };
  }

  // Stage replacement rows with temporary negative chunkIndex (`-(i + 1)`) so both old and new UUIDs
  // coexist validly during EvidenceCitation re-anchoring inside the same transaction.
  const stagedChunks: StoredPaperChunkRow[] = [];
  for (let i = 0; i < input.draftChunks.length; i += 1) {
    const draft = input.draftChunks[i]!;
    const created = await tx.paperChunk.create({
      data: {
        paperId: input.paperId,
        paperFileId: input.paperFileId,
        section: draft.section,
        content: draft.content,
        pageNumber: draft.pageNumber,
        chunkIndex: -(i + 1),
        metadata: draft.metadata as unknown as Prisma.InputJsonValue,
      },
      select: {
        id: true,
        paperId: true,
        paperFileId: true,
        section: true,
        content: true,
        pageNumber: true,
        chunkIndex: true,
        metadata: true,
      },
    });
    stagedChunks.push({
      ...created,
      chunkIndex: i,
    });
  }

  let reanchoredCount = 0;
  let detachedCount = 0;
  if (input.reconcileCitations) {
    const citRes = await input.reconcileCitations({
      tx,
      paperId: input.paperId,
      paperFileId: input.paperFileId,
      oldChunks: existingChunks,
      newChunks: stagedChunks,
      actorUserId: input.actorUserId,
      requestId: input.requestId,
    });
    reanchoredCount = citRes.reanchoredCount;
    detachedCount = citRes.detachedCount;
  }

  await tx.paperChunk.deleteMany({
    where: {
      paperFileId: input.paperFileId,
      chunkIndex: { gte: 0 },
    },
  });

  if (stagedChunks.length > 0) {
    await tx.$executeRaw(
      Prisma.sql`
        UPDATE paper_chunks
        SET chunk_index = (-chunk_index) - 1
        WHERE paper_file_id = ${input.paperFileId}::uuid
          AND chunk_index < 0
      `,
    );
  }

  return {
    insertedChunks: stagedChunks,
    replacedCount: existingChunks.length,
    reanchoredCount,
    detachedCount,
  };
}

export async function updatePaperFileChunkingMetadata(
  tx: PrismaTransactionClient,
  paperFileId: string,
  nextMeta: ExtractionMetadataSummary,
): Promise<void> {
  await tx.paperFile.update({
    where: { id: paperFileId },
    data: {
      extractionMetadata: nextMeta as unknown as Prisma.InputJsonValue,
    },
  });
}

export interface PaginatedChunkQueryInput {
  paperId: string;
  visibleFileIds: readonly string[];
  section?: string;
  pageNumber?: number;
  skip: number;
  take: number;
}

export async function queryVisiblePaperChunks(
  db: PrismaQueryClient,
  input: PaginatedChunkQueryInput,
): Promise<{
  items: StoredPaperChunkRow[];
  totalCount: number;
}> {
  if (input.visibleFileIds.length === 0) {
    return { items: [], totalCount: 0 };
  }

  const where: Prisma.PaperChunkWhereInput = {
    paperId: input.paperId,
    paperFileId: { in: [...input.visibleFileIds] },
    ...(input.section
      ? { section: { contains: input.section, mode: "insensitive" } }
      : {}),
    ...(input.pageNumber !== undefined
      ? { pageNumber: input.pageNumber }
      : {}),
  };

  const [items, totalCount] = await Promise.all([
    db.paperChunk.findMany({
      where,
      orderBy: [{ paperFileId: "asc" }, { chunkIndex: "asc" }],
      skip: input.skip,
      take: input.take,
      select: {
        id: true,
        paperId: true,
        paperFileId: true,
        section: true,
        content: true,
        pageNumber: true,
        chunkIndex: true,
        metadata: true,
      },
    }),
    db.paperChunk.count({ where }),
  ]);

  return { items, totalCount };
}

export async function fetchPendingChunkReconcileBatch(
  db: PrismaQueryClient,
  input: {
    pendingCutoffDate: Date;
    staleProcessingCutoffDate: Date;
    limit: number;
    cursorCreatedAt: Date | null;
    cursorId: string | null;
  },
): Promise<PendingChunkReconcileCandidate[]> {
  if (input.cursorCreatedAt && input.cursorId) {
    return db.$queryRaw<PendingChunkReconcileCandidate[]>(
      Prisma.sql`
        SELECT
          pf.id,
          pf.paper_id AS "paperId",
          pf.storage_key AS "storageKey",
          pf.access_type AS "accessType",
          pf.checksum_sha256 AS "checksumSha256",
          pf.scan_status AS "scanStatus",
          pf.extraction_status AS "extractionStatus",
          pf.extraction_artifact_key AS "extractionArtifactKey",
          pf.extraction_metadata AS "extractionMetadata",
          pf.extracted_at AS "extractedAt",
          pf.created_at AS "createdAt"
        FROM paper_files pf
        WHERE pf.scan_status = 'CLEAN'
          AND pf.access_type <> 'RESTRICTED_REFERENCE'
          AND pf.extraction_status IN ('COMPLETED', 'PARTIAL')
          AND pf.extraction_artifact_key IS NOT NULL
          AND COALESCE(pf.extraction_metadata->'chunking'->>'lastError', '') NOT LIKE 'MANUAL_REQUIRED:%'
          AND COALESCE(pf.extraction_metadata->'chunking'->>'lastError', '') NOT LIKE 'TERMINAL:%'
          AND (
            (
              pf.extraction_metadata->'chunking'->>'status' = 'PENDING'
              AND COALESCE(pf.extracted_at, pf.created_at) < ${input.pendingCutoffDate}
            )
            OR (
              pf.extraction_metadata->'chunking'->>'status' = 'PROCESSING'
              AND (pf.extraction_metadata->'chunking'->>'startedAt')::timestamptz < ${input.staleProcessingCutoffDate}
            )
            OR (
              pf.extraction_metadata->'chunking' IS NULL
              AND COALESCE(pf.extracted_at, pf.created_at) < ${input.pendingCutoffDate}
              AND NOT EXISTS (
                SELECT 1
                FROM paper_chunks pc
                WHERE pc.paper_file_id = pf.id
              )
            )
          )
          AND (pf.created_at, pf.id) > (${input.cursorCreatedAt}, ${input.cursorId}::uuid)
        ORDER BY pf.created_at ASC, pf.id ASC
        LIMIT ${input.limit}
      `,
    );
  }

  return db.$queryRaw<PendingChunkReconcileCandidate[]>(
    Prisma.sql`
      SELECT
        pf.id,
        pf.paper_id AS "paperId",
        pf.storage_key AS "storageKey",
        pf.access_type AS "accessType",
        pf.checksum_sha256 AS "checksumSha256",
        pf.scan_status AS "scanStatus",
        pf.extraction_status AS "extractionStatus",
        pf.extraction_artifact_key AS "extractionArtifactKey",
        pf.extraction_metadata AS "extractionMetadata",
        pf.extracted_at AS "extractedAt",
        pf.created_at AS "createdAt"
      FROM paper_files pf
      WHERE pf.scan_status = 'CLEAN'
        AND pf.access_type <> 'RESTRICTED_REFERENCE'
        AND pf.extraction_status IN ('COMPLETED', 'PARTIAL')
        AND pf.extraction_artifact_key IS NOT NULL
        AND COALESCE(pf.extraction_metadata->'chunking'->>'lastError', '') NOT LIKE 'MANUAL_REQUIRED:%'
        AND COALESCE(pf.extraction_metadata->'chunking'->>'lastError', '') NOT LIKE 'TERMINAL:%'
        AND (
          (
            pf.extraction_metadata->'chunking'->>'status' = 'PENDING'
            AND COALESCE(pf.extracted_at, pf.created_at) < ${input.pendingCutoffDate}
          )
          OR (
            pf.extraction_metadata->'chunking'->>'status' = 'PROCESSING'
            AND (pf.extraction_metadata->'chunking'->>'startedAt')::timestamptz < ${input.staleProcessingCutoffDate}
          )
          OR (
            pf.extraction_metadata->'chunking' IS NULL
            AND COALESCE(pf.extracted_at, pf.created_at) < ${input.pendingCutoffDate}
            AND NOT EXISTS (
              SELECT 1
              FROM paper_chunks pc
              WHERE pc.paper_file_id = pf.id
            )
          )
        )
      ORDER BY pf.created_at ASC, pf.id ASC
      LIMIT ${input.limit}
    `,
  );
}

export function extractParsedChunkMetadata(
  row: Pick<StoredPaperChunkRow, "metadata">,
): PaperChunkMetadataV1 | null {
  return parsePaperChunkMetadata(row.metadata);
}
