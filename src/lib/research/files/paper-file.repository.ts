import {
  FileAccessType,
  FileExtractionStatus,
  FileScanStatus,
  PaperProvider,
  Prisma,
} from "@prisma/client";
import type {
  PrismaQueryClient,
  PrismaTransactionClient,
} from "@/infrastructure/database/prisma";

export interface PaperAcquisitionLookupRow {
  id: string;
  doi: string | null;
  title: string;
  landingPageUrl: string | null;
  openAccess: boolean | null;
  externalIds: Array<{
    provider: PaperProvider;
    externalId: string;
    sourceUrl: string | null;
  }>;
}

export interface PaperFileRow {
  id: string;
  paperId: string;
  storageKey: string;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  checksumSha256: string;
  accessType: FileAccessType;
  license: string | null;
  sourceProvider: PaperProvider | null;
  sourceUrl: string | null;
  scanStatus: FileScanStatus;
  scannedAt: Date | null;
  scanError: string | null;
  extractionStatus: FileExtractionStatus;
  extractionMethod: string | null;
  extractionArtifactKey: string | null;
  extractionMetadata: Prisma.JsonValue | null;
  extractionError: string | null;
  extractionStartedAt: Date | null;
  extractedAt: Date | null;
  uploadedBy: string | null;
  createdAt: Date;
}

export interface PendingExtractionReconcileCandidate {
  id: string;
  paperId: string;
  storageKey: string;
  accessType: FileAccessType;
  checksumSha256: string;
  scanStatus: FileScanStatus;
  extractionStatus: FileExtractionStatus;
  extractionArtifactKey: string | null;
  extractionMetadata: Prisma.JsonValue | null;
  extractionError: string | null;
  extractionStartedAt: Date | null;
  scannedAt: Date | null;
  createdAt: Date;
}

export interface PendingReconcileCandidate {
  id: string;
  paperId: string;
  storageKey: string;
  accessType: FileAccessType;
  uploadedBy: string | null;
  scanStatus: FileScanStatus;
  scanError: string | null;
  createdAt: Date;
}

export async function findPaperForAcquisition(
  db: PrismaQueryClient,
  paperId: string,
): Promise<PaperAcquisitionLookupRow | null> {
  return db.paper.findUnique({
    where: { id: paperId },
    select: {
      id: true,
      doi: true,
      title: true,
      landingPageUrl: true,
      openAccess: true,
      externalIds: {
        where: {
          provider: {
            in: ["OPENALEX", "UNPAYWALL", "CROSSREF"],
          },
        },
        select: {
          provider: true,
          externalId: true,
          sourceUrl: true,
        },
      },
    },
  });
}

export async function findPaperFileById(
  db: PrismaQueryClient,
  paperId: string,
  fileId: string,
): Promise<PaperFileRow | null> {
  return db.paperFile.findFirst({
    where: {
      id: fileId,
      paperId,
    },
  });
}

export async function findPaperFileForUpdate(
  tx: PrismaTransactionClient,
  paperId: string,
  fileId: string,
): Promise<PaperFileRow | null> {
  const rows = await tx.$queryRaw<PaperFileRow[]>(
    Prisma.sql`
      SELECT
        id,
        paper_id AS "paperId",
        storage_key AS "storageKey",
        original_filename AS "originalFilename",
        mime_type AS "mimeType",
        file_size AS "fileSize",
        checksum_sha256 AS "checksumSha256",
        access_type AS "accessType",
        license,
        source_provider AS "sourceProvider",
        source_url AS "sourceUrl",
        scan_status AS "scanStatus",
        scanned_at AS "scannedAt",
        scan_error AS "scanError",
        extraction_status AS "extractionStatus",
        extraction_method AS "extractionMethod",
        extraction_artifact_key AS "extractionArtifactKey",
        extraction_metadata AS "extractionMetadata",
        extraction_error AS "extractionError",
        extraction_started_at AS "extractionStartedAt",
        extracted_at AS "extractedAt",
        uploaded_by AS "uploadedBy",
        created_at AS "createdAt"
      FROM paper_files
      WHERE id = ${fileId}::uuid
        AND paper_id = ${paperId}::uuid
      FOR UPDATE
    `,
  );

  return rows[0] ?? null;
}

export async function findPaperFileForUpdateSkipLocked(
  tx: PrismaTransactionClient,
  fileId: string,
): Promise<PaperFileRow | null> {
  const rows = await tx.$queryRaw<PaperFileRow[]>(
    Prisma.sql`
      SELECT
        id,
        paper_id AS "paperId",
        storage_key AS "storageKey",
        original_filename AS "originalFilename",
        mime_type AS "mimeType",
        file_size AS "fileSize",
        checksum_sha256 AS "checksumSha256",
        access_type AS "accessType",
        license,
        source_provider AS "sourceProvider",
        source_url AS "sourceUrl",
        scan_status AS "scanStatus",
        scanned_at AS "scannedAt",
        scan_error AS "scanError",
        extraction_status AS "extractionStatus",
        extraction_method AS "extractionMethod",
        extraction_artifact_key AS "extractionArtifactKey",
        extraction_metadata AS "extractionMetadata",
        extraction_error AS "extractionError",
        extraction_started_at AS "extractionStartedAt",
        extracted_at AS "extractedAt",
        uploaded_by AS "uploadedBy",
        created_at AS "createdAt"
      FROM paper_files
      WHERE id = ${fileId}::uuid
      FOR UPDATE SKIP LOCKED
    `,
  );

  return rows[0] ?? null;
}

export async function listVisiblePaperFiles(
  db: PrismaQueryClient,
  paperId: string,
  viewerUserId: string | null,
  includePendingForOwner: boolean = true,
): Promise<PaperFileRow[]> {
  if (!viewerUserId) {
    return db.paperFile.findMany({
      where: {
        paperId,
        accessType: {
          in: ["OPEN_ACCESS", "PUBLIC_DOMAIN"],
        },
        scanStatus: "CLEAN",
      },
      orderBy: { createdAt: "desc" },
    });
  }

  return db.paperFile.findMany({
    where: {
      paperId,
      OR: [
        {
          accessType: {
            in: ["OPEN_ACCESS", "PUBLIC_DOMAIN"],
          },
          scanStatus: "CLEAN",
        },
        {
          accessType: "USER_UPLOAD",
          uploadedBy: viewerUserId,
          ...(includePendingForOwner
            ? {}
            : { scanStatus: "CLEAN" }),
        },
      ],
    },
    orderBy: { createdAt: "desc" },
  });
}

export async function findExistingSharedOaFile(
  db: PrismaQueryClient,
  paperId: string,
): Promise<PaperFileRow | null> {
  const candidates = await db.paperFile.findMany({
    where: {
      paperId,
      accessType: {
        in: ["OPEN_ACCESS", "PUBLIC_DOMAIN"],
      },
      scanStatus: {
        in: ["CLEAN", "PENDING"],
      },
    },
    orderBy: { createdAt: "desc" },
    take: 5,
  });

  return (
    candidates.find((row) => row.scanStatus === "CLEAN") ??
    candidates[0] ??
    null
  );
}

export async function findDuplicateUserUpload(
  db: PrismaQueryClient,
  paperId: string,
  userId: string,
  checksumSha256: string,
): Promise<PaperFileRow | null> {
  return db.paperFile.findFirst({
    where: {
      paperId,
      uploadedBy: userId,
      checksumSha256,
      accessType: "USER_UPLOAD",
      scanStatus: {
        not: "REJECTED",
      },
    },
  });
}

export async function findDuplicateSharedOaFile(
  db: PrismaQueryClient,
  paperId: string,
  checksumSha256: string,
): Promise<PaperFileRow | null> {
  return db.paperFile.findFirst({
    where: {
      paperId,
      checksumSha256,
      accessType: {
        in: ["OPEN_ACCESS", "PUBLIC_DOMAIN"],
      },
      scanStatus: {
        not: "REJECTED",
      },
    },
  });
}

export async function getActiveUserQuotaUsage(
  tx: PrismaTransactionClient,
  userId: string,
): Promise<{ fileCount: number; totalBytes: number }> {
  const rows = await tx.$queryRaw<
    Array<{ file_count: bigint | number; total_bytes: bigint | number }>
  >(
    Prisma.sql`
      SELECT
        COUNT(*)::bigint AS file_count,
        COALESCE(SUM(file_size), 0)::bigint AS total_bytes
      FROM paper_files
      WHERE uploaded_by = ${userId}::uuid
        AND access_type = 'USER_UPLOAD'
        AND scan_status IN ('PENDING', 'CLEAN')
    `,
  );

  const row = rows[0];
  return {
    fileCount: Number(row?.file_count ?? 0),
    totalBytes: Number(row?.total_bytes ?? 0),
  };
}

export async function createPaperFileRecord(
  tx: PrismaTransactionClient,
  input: {
    id: string;
    paperId: string;
    storageKey: string;
    originalFilename: string;
    mimeType: string;
    fileSize: number;
    checksumSha256: string;
    accessType: FileAccessType;
    license: string | null;
    sourceProvider: PaperProvider | null;
    sourceUrl: string | null;
    uploadedBy: string | null;
  },
): Promise<PaperFileRow> {
  return tx.paperFile.create({
    data: {
      id: input.id,
      paperId: input.paperId,
      storageKey: input.storageKey,
      originalFilename: input.originalFilename,
      mimeType: input.mimeType,
      fileSize: input.fileSize,
      checksumSha256: input.checksumSha256,
      accessType: input.accessType,
      license: input.license,
      sourceProvider: input.sourceProvider,
      sourceUrl: input.sourceUrl,
      scanStatus: "PENDING",
      uploadedBy: input.uploadedBy,
    },
  });
}

export async function markPaperFileScanClean(
  db: PrismaQueryClient,
  fileId: string,
  scannedAt: Date = new Date(),
): Promise<boolean> {
  const result = await db.paperFile.updateMany({
    where: {
      id: fileId,
      scanStatus: "PENDING",
    },
    data: {
      scanStatus: "CLEAN",
      scannedAt,
      scanError: null,
    },
  });
  return result.count > 0;
}

export async function markPaperFileScanRejected(
  db: PrismaQueryClient,
  fileId: string,
  scanError: string,
  scannedAt: Date = new Date(),
): Promise<boolean> {
  const result = await db.paperFile.updateMany({
    where: {
      id: fileId,
      scanStatus: "PENDING",
    },
    data: {
      scanStatus: "REJECTED",
      scannedAt,
      scanError,
    },
  });
  return result.count > 0;
}

export async function updatePendingScanError(
  db: PrismaQueryClient,
  fileId: string,
  scanError: string,
): Promise<boolean> {
  const result = await db.paperFile.updateMany({
    where: {
      id: fileId,
      scanStatus: "PENDING",
    },
    data: {
      scanError,
    },
  });
  return result.count > 0;
}

export async function countPaperFilesByStorageKey(
  db: PrismaQueryClient,
  storageKey: string,
): Promise<number> {
  return db.paperFile.count({
    where: { storageKey },
  });
}

export async function fetchPendingReconcileBatch(
  db: PrismaQueryClient,
  input: {
    cutoffDate: Date;
    limit: number;
    cursorCreatedAt: Date | null;
    cursorId: string | null;
  },
): Promise<PendingReconcileCandidate[]> {
  if (input.cursorCreatedAt && input.cursorId) {
    return db.$queryRaw<PendingReconcileCandidate[]>(
      Prisma.sql`
        SELECT
          id,
          paper_id AS "paperId",
          storage_key AS "storageKey",
          access_type AS "accessType",
          uploaded_by AS "uploadedBy",
          scan_status AS "scanStatus",
          scan_error AS "scanError",
          created_at AS "createdAt"
        FROM paper_files
        WHERE scan_status = 'PENDING'
          AND created_at < ${input.cutoffDate}
          AND (
            scan_error IS NULL
            OR (
              scan_error NOT LIKE 'MANUAL_REQUIRED:%'
              AND scan_error NOT LIKE 'TERMINAL:%'
            )
          )
          AND (created_at, id) > (${input.cursorCreatedAt}, ${input.cursorId}::uuid)
        ORDER BY created_at ASC, id ASC
        LIMIT ${input.limit}
      `,
    );
  }

  return db.$queryRaw<PendingReconcileCandidate[]>(
    Prisma.sql`
      SELECT
        id,
        paper_id AS "paperId",
        storage_key AS "storageKey",
        access_type AS "accessType",
        uploaded_by AS "uploadedBy",
        scan_status AS "scanStatus",
        scan_error AS "scanError",
        created_at AS "createdAt"
      FROM paper_files
      WHERE scan_status = 'PENDING'
        AND created_at < ${input.cutoffDate}
        AND (
          scan_error IS NULL
          OR (
            scan_error NOT LIKE 'MANUAL_REQUIRED:%'
            AND scan_error NOT LIKE 'TERMINAL:%'
          )
        )
      ORDER BY created_at ASC, id ASC
      LIMIT ${input.limit}
    `,
  );
}

export async function fetchPendingExtractionReconcileBatch(
  db: PrismaQueryClient,
  input: {
    pendingCutoffDate: Date;
    staleProcessingCutoffDate: Date;
    limit: number;
    cursorCreatedAt: Date | null;
    cursorId: string | null;
  },
): Promise<PendingExtractionReconcileCandidate[]> {
  if (input.cursorCreatedAt && input.cursorId) {
    return db.$queryRaw<PendingExtractionReconcileCandidate[]>(
      Prisma.sql`
        SELECT
          id,
          paper_id AS "paperId",
          storage_key AS "storageKey",
          access_type AS "accessType",
          checksum_sha256 AS "checksumSha256",
          scan_status AS "scanStatus",
          extraction_status AS "extractionStatus",
          extraction_artifact_key AS "extractionArtifactKey",
          extraction_metadata AS "extractionMetadata",
          extraction_error AS "extractionError",
          extraction_started_at AS "extractionStartedAt",
          scanned_at AS "scannedAt",
          created_at AS "createdAt"
        FROM paper_files
        WHERE scan_status = 'CLEAN'
          AND access_type <> 'RESTRICTED_REFERENCE'
          AND (
            (
              extraction_status = 'PENDING'
              AND COALESCE(scanned_at, created_at) < ${input.pendingCutoffDate}
            )
            OR (
              extraction_status = 'PROCESSING'
              AND COALESCE(extraction_started_at, scanned_at, created_at) < ${input.staleProcessingCutoffDate}
            )
          )
          AND (
            extraction_error IS NULL
            OR (
              extraction_error NOT LIKE 'MANUAL_REQUIRED:%'
              AND extraction_error NOT LIKE 'TERMINAL:%'
            )
          )
          AND (created_at, id) > (${input.cursorCreatedAt}, ${input.cursorId}::uuid)
        ORDER BY created_at ASC, id ASC
        LIMIT ${input.limit}
      `,
    );
  }

  return db.$queryRaw<PendingExtractionReconcileCandidate[]>(
    Prisma.sql`
      SELECT
        id,
        paper_id AS "paperId",
        storage_key AS "storageKey",
        access_type AS "accessType",
        checksum_sha256 AS "checksumSha256",
        scan_status AS "scanStatus",
        extraction_status AS "extractionStatus",
        extraction_artifact_key AS "extractionArtifactKey",
        extraction_metadata AS "extractionMetadata",
        extraction_error AS "extractionError",
        extraction_started_at AS "extractionStartedAt",
        scanned_at AS "scannedAt",
        created_at AS "createdAt"
      FROM paper_files
      WHERE scan_status = 'CLEAN'
        AND access_type <> 'RESTRICTED_REFERENCE'
        AND (
          (
            extraction_status = 'PENDING'
            AND COALESCE(scanned_at, created_at) < ${input.pendingCutoffDate}
          )
          OR (
            extraction_status = 'PROCESSING'
            AND COALESCE(extraction_started_at, scanned_at, created_at) < ${input.staleProcessingCutoffDate}
          )
        )
        AND (
          extraction_error IS NULL
          OR (
            extraction_error NOT LIKE 'MANUAL_REQUIRED:%'
            AND extraction_error NOT LIKE 'TERMINAL:%'
          )
        )
      ORDER BY created_at ASC, id ASC
      LIMIT ${input.limit}
    `,
  );
}
