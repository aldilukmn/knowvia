import { z } from "zod";
import { sanitizeScanError } from "@/lib/research/files/file-limits";

export const CHUNKER_VERSION = "2.4c-v1" as const;

export const CHUNK_TARGET_CHARS = 1_200;
export const CHUNK_HARD_MAX_CHARS = 1_800;
export const CHUNK_MIN_CHARS = 250;
export const CHUNK_OVERLAP_CHARS = 200;
export const CHUNK_SECTION_MAX_LENGTH = 120;

export const CHUNK_RECONCILE_GRACE_PERIOD_MS = 120_000;
export const CHUNK_RECONCILE_BATCH_SIZE = 50;
export const CHUNK_RECONCILE_MAX_BATCHES_PER_SWEEP = 10;
export const CHUNK_RECONCILE_SWEEP_TIME_BUDGET_MS = 60_000;
export const CHUNK_RECONCILE_MAX_AUTO_ATTEMPTS = 3;
export const CHUNK_RECONCILE_MAX_AUTO_AGE_MS = 24 * 60 * 60 * 1000;

export const OffsetPrecisionSchema = z.enum([
  "EXACT",
  "APPROXIMATE",
  "UNAVAILABLE",
]);
export type OffsetPrecision = z.infer<typeof OffsetPrecisionSchema>;

export const SourceSegmentOriginSchema = z.enum([
  "VERBATIM",
  "DEHYPHENATED",
  "NORMALIZED",
  "SYNTHETIC_SEPARATOR",
]);
export type SourceSegmentOrigin = z.infer<typeof SourceSegmentOriginSchema>;

export const PaperChunkSourcePageSpanSchema = z.object({
  pageNumber: z.number().int().min(1),
  method: z.enum(["TEXT_LAYER", "OCR"]),
  ocrConfidence: z.number().min(0).max(100).nullable(),
  chunkCharStart: z.number().int().min(0),
  chunkCharEnd: z.number().int().min(0),
  sourceCharStart: z.number().int().min(0).nullable(),
  sourceCharEnd: z.number().int().min(0).nullable(),
  precision: OffsetPrecisionSchema,
  includesOverlap: z.boolean(),
});
export type PaperChunkSourcePageSpan = z.infer<
  typeof PaperChunkSourcePageSpanSchema
>;

export const PaperChunkSourceSegmentSchema = z.object({
  chunkCharStart: z.number().int().min(0),
  chunkCharEnd: z.number().int().min(0),
  pageNumber: z.number().int().min(1).nullable(),
  sourceCharStart: z.number().int().min(0).nullable(),
  sourceCharEnd: z.number().int().min(0).nullable(),
  precision: OffsetPrecisionSchema,
  origin: SourceSegmentOriginSchema,
  isOverlap: z.boolean(),
});
export type PaperChunkSourceSegment = z.infer<
  typeof PaperChunkSourceSegmentSchema
>;

export const PaperChunkOverlapSchema = z.object({
  hasOverlapPrefix: z.boolean(),
  overlapCharCount: z.number().int().min(0),
  bodyCharStart: z.number().int().min(0),
  sourceChunkIndex: z.number().int().min(0).nullable(),
});
export type PaperChunkOverlap = z.infer<typeof PaperChunkOverlapSchema>;

export const PaperChunkBlockTypeSchema = z.enum([
  "PROSE",
  "REFERENCES",
  "TABLE_LIKE",
  "EQUATION_HEAVY",
  "FOOTNOTE_LIKE",
  "APPENDIX",
]);
export type PaperChunkBlockType = z.infer<typeof PaperChunkBlockTypeSchema>;

export const PaperChunkMetadataV1Schema = z.object({
  schemaVersion: z.literal(1),
  chunkerVersion: z.literal(CHUNKER_VERSION),
  chunkGenerationId: z.string().uuid(),
  extractionGenerationId: z.string().uuid(),
  extractionArtifactKey: z.string().min(1).max(512),
  fileChecksumSha256: z.string().length(64),
  extractionStatusAtChunking: z.enum(["COMPLETED", "PARTIAL"]),
  startPage: z.number().int().min(1),
  endPage: z.number().int().min(1),
  sourcePages: z.array(PaperChunkSourcePageSpanSchema).min(1),
  sourceSegments: z.array(PaperChunkSourceSegmentSchema).min(1),
  overlap: PaperChunkOverlapSchema,
  headingFull: z.string().max(300).nullable(),
  blockType: PaperChunkBlockTypeSchema,
  charCount: z.number().int().min(1),
  tokenEstimate: z.number().int().min(1),
  contentSha256: z.string().length(64),
  partialExtractionCoverage: z.boolean(),
  createdAt: z.string().datetime(),
});
export type PaperChunkMetadataV1 = z.infer<typeof PaperChunkMetadataV1Schema>;

/**
 * Truncates section headings cleanly to `CHUNK_SECTION_MAX_LENGTH` UTF-16 code units
 * without splitting a UTF-16 surrogate pair.
 */
export function truncateSectionName(
  rawSection: string | null | undefined,
): string {
  const normalized = (rawSection ?? "").trim().replace(/\s+/g, " ");
  if (normalized.length === 0) {
    return "Document";
  }
  if (normalized.length <= CHUNK_SECTION_MAX_LENGTH) {
    return normalized;
  }
  let end = CHUNK_SECTION_MAX_LENGTH;
  const lastCode = normalized.charCodeAt(end - 1);
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
    end -= 1;
  }
  return normalized.slice(0, end).trimEnd() || "Document";
}

/**
 * Ensures any UTF-16 slice offset never cuts inside a surrogate pair.
 */
export function clampUtf16Boundary(text: string, index: number): number {
  if (index <= 0) {
    return 0;
  }
  if (index >= text.length) {
    return text.length;
  }
  const prev = text.charCodeAt(index - 1);
  const curr = text.charCodeAt(index);
  if (prev >= 0xd800 && prev <= 0xdbff && curr >= 0xdc00 && curr <= 0xdfff) {
    return index - 1;
  }
  return index;
}

export function sanitizeChunkError(raw: string): string {
  return sanitizeScanError(raw);
}

export function formatRetryableChunkError(
  reasonCode: string,
  attempt: number,
): string {
  const safeReason = sanitizeChunkError(reasonCode)
    .replace(/^RETRYABLE:/, "")
    .replace(/:attempt=\d+$/, "");
  const normalizedAttempt = Math.max(0, Math.floor(attempt));
  return sanitizeChunkError(
    `RETRYABLE:${safeReason}:attempt=${normalizedAttempt}`,
  );
}

export function formatManualRequiredChunkError(
  reasonCode: string,
  attempt: number,
): string {
  const safeReason = sanitizeChunkError(reasonCode)
    .replace(/^MANUAL_REQUIRED:/, "")
    .replace(/:attempt=\d+$/, "");
  const normalizedAttempt = Math.max(0, Math.floor(attempt));
  return sanitizeChunkError(
    `MANUAL_REQUIRED:${safeReason}:attempt=${normalizedAttempt}`,
  );
}

export function formatTerminalChunkError(reasonCode: string): string {
  const safeReason = sanitizeChunkError(reasonCode).replace(/^TERMINAL:/, "");
  return sanitizeChunkError(`TERMINAL:${safeReason}`);
}

export function isManualOrTerminalChunkError(
  chunkError: string | null | undefined,
): boolean {
  if (!chunkError) {
    return false;
  }
  return (
    chunkError.startsWith("MANUAL_REQUIRED:") ||
    chunkError.startsWith("TERMINAL:")
  );
}

export function parsePaperChunkMetadata(
  raw: unknown,
): PaperChunkMetadataV1 | null {
  const parsed = PaperChunkMetadataV1Schema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
