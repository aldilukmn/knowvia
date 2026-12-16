import type { Prisma } from "@prisma/client";
import type { PrismaQueryClient } from "@/infrastructure/database/prisma";
import { logger } from "@/lib/logger";
import { sanitizeProvenanceUrl } from "./legal-license-policy";

export type PaperFileAuditAction =
  | "PAPER_FILE_UPLOAD_QUEUED"
  | "PAPER_FILE_UPLOAD_DEDUPLICATED"
  | "PAPER_FILE_ACQUIRE_QUEUED"
  | "PAPER_FILE_ACQUIRE_LINK_OUT_ONLY"
  | "PAPER_FILE_ACQUIRED"
  | "PAPER_FILE_SCAN_CLEAN"
  | "PAPER_FILE_SCAN_REJECTED"
  | "PAPER_FILE_SCAN_FAILED"
  | "PAPER_FILE_SCAN_RECONCILED"
  | "PAPER_FILE_SCAN_RECONCILIATION_EXHAUSTED"
  | "PAPER_FILE_MANUAL_RESCAN"
  | "PAPER_FILE_ACCESS_ISSUED"
  | "PAPER_FILE_ADMIN_ACCESS"
  | "PAPER_FILE_DELETED"
  | "PAPER_FILE_TAKEDOWN_DELETED"
  | "PAPER_FILE_STORAGE_CLEANED"
  | "PAPER_FILE_EXTRACTION_QUEUED"
  | "PAPER_FILE_EXTRACTION_COMPLETED"
  | "PAPER_FILE_EXTRACTION_PARTIAL"
  | "PAPER_FILE_EXTRACTION_FAILED"
  | "PAPER_FILE_MANUAL_EXTRACTION"
  | "PAPER_FILE_EXTRACTION_RECONCILED"
  | "PAPER_FILE_EXTRACTION_RECONCILIATION_EXHAUSTED"
  | "PAPER_FILE_EXTRACTION_ARTIFACT_CLEANED"
  | "PAPER_FILE_CHUNKING_QUEUED"
  | "PAPER_FILE_CHUNKING_COMPLETED"
  | "PAPER_FILE_CHUNKING_SKIPPED_NO_TEXT"
  | "PAPER_FILE_CHUNKING_FAILED"
  | "PAPER_FILE_CHUNKING_RECONCILED"
  | "PAPER_FILE_CHUNKING_RECONCILIATION_EXHAUSTED"
  | "EVIDENCE_CITATION_CREATED_FROM_CHUNK"
  | "EVIDENCE_CITATION_CHUNK_REANCHORED"
  | "EVIDENCE_CITATION_REVERIFICATION_REQUIRED"
  | "PAPER_DELETED"
  | "WORKSPACE_COLLECTION_CREATED"
  | "WORKSPACE_COLLECTION_DELETED"
  | "WORKSPACE_COLLECTION_VISIBILITY_REJECTED"
  | "WORKSPACE_READING_HISTORY_CLEARED";

export interface RecordAuditLogInput {
  actorUserId: string | null;
  action: PaperFileAuditAction;
  entityType:
    | "PaperFile"
    | "Paper"
    | "EvidenceCitation"
    | "PaperChunk"
    | "Collection"
    | "ReadingHistory";
  entityId: string;
  beforeState?: Record<string, unknown> | null;
  afterState?: Record<string, unknown> | null;
  requestId?: string | null;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function sanitizeAuditValue(key: string, value: unknown): unknown {
  if (value === undefined) {
    return undefined;
  }
  const lowerKey = key.toLowerCase();
  if (
    lowerKey.includes("password") ||
    lowerKey.includes("secret") ||
    lowerKey.includes("cookie") ||
    lowerKey === "accessurl" ||
    lowerKey === "signedurl" ||
    lowerKey === "ephemeraldownloadurl" ||
    lowerKey === "content" ||
    lowerKey === "notecontent" ||
    lowerKey === "description" ||
    lowerKey === "originalfilename" ||
    lowerKey === "filename"
  ) {
    return "[REDACTED]";
  }
  if (
    typeof value === "string" &&
    (lowerKey === "sourceurl" || lowerKey === "fallbackurl")
  ) {
    return sanitizeProvenanceUrl(value) ?? "[REDACTED]";
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeAuditValue(key, item));
  }
  if (value !== null && typeof value === "object") {
    return sanitizeAuditRecord(value as Record<string, unknown>);
  }
  return value;
}

function sanitizeAuditRecord(
  record: Record<string, unknown> | null | undefined,
): Prisma.InputJsonValue | undefined {
  if (!record) {
    return undefined;
  }
  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    const cleanVal = sanitizeAuditValue(key, value);
    if (cleanVal !== undefined) {
      sanitized[key] = cleanVal;
    }
  }
  return sanitized as Prisma.InputJsonValue;
}

export async function recordPaperAuditLog(
  db: PrismaQueryClient,
  input: RecordAuditLogInput,
): Promise<void> {
  const safeRequestId =
    input.requestId && UUID_REGEX.test(input.requestId)
      ? input.requestId
      : null;

  await db.auditLog.create({
    data: {
      actorUserId: input.actorUserId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      ...(input.beforeState
        ? { beforeState: sanitizeAuditRecord(input.beforeState) }
        : {}),
      ...(input.afterState
        ? { afterState: sanitizeAuditRecord(input.afterState) }
        : {}),
      requestId: safeRequestId,
    },
  });
}

export async function recordPaperAuditLogSafe(
  db: PrismaQueryClient,
  input: RecordAuditLogInput,
): Promise<void> {
  try {
    await recordPaperAuditLog(db, input);
  } catch (error) {
    logger.warn(
      {
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        errorName: error instanceof Error ? error.name : "UnknownError",
      },
      "Non-blocking audit log write failed",
    );
  }
}
