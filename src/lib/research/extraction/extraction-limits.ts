import { z } from "zod";
import { validateStorageKey } from "@/infrastructure/storage/s3-storage.adapter";
import { sanitizeScanError } from "@/lib/research/files/file-limits";

export const EXTRACTION_MAX_PAGES = 2_000;
export const OCR_MAX_PAGES_PER_JOB = 60;
export const OCR_RENDER_DPI = 200;
export const OCR_MAX_CANVAS_PIXELS = 16_000_000;
export const OCR_LOW_CONFIDENCE_THRESHOLD = 45;
export const MIN_TEXT_CHARS_FOR_TEXT_LAYER = 40;
export const MAX_GARBLED_CHAR_RATIO = 0.15;
export const MIN_DOCUMENT_USABLE_CHARS = 50;

export const EXTRACTION_PER_PAGE_OCR_TIMEOUT_MS = 25_000;
export const EXTRACTION_BATCH_TIMEOUT_MS = 300_000;
export const EXTRACTION_STALE_LEASE_MS = 600_000;
/**
 * Limits ONLY V8 old-generation JS heap inside the extraction child process.
 * Total OS RSS includes off-heap Skia (`@napi-rs/canvas`) and WASM (`tesseract.js`) allocations.
 */
export const EXTRACTION_CHILD_MAX_OLD_SPACE_MB = 512;

export const EXTRACTION_DEFAULT_CONCURRENCY = 2;
export const EXTRACTION_MAX_CONCURRENCY_CEILING = 3;

export const EXTRACTION_RECONCILE_INTERVAL_MS = 300_000;
export const EXTRACTION_RECONCILE_GRACE_PERIOD_MS = 120_000;
export const EXTRACTION_RECONCILE_BATCH_SIZE = 50;
export const EXTRACTION_RECONCILE_MAX_BATCHES_PER_SWEEP = 10;
export const EXTRACTION_RECONCILE_SWEEP_TIME_BUDGET_MS = 60_000;
export const EXTRACTION_RECONCILE_MAX_AUTO_ATTEMPTS = 3;
export const EXTRACTION_RECONCILE_MAX_AUTO_AGE_MS = 24 * 60 * 60 * 1000;

export const ExtractedPageMethodSchema = z.enum([
  "TEXT_LAYER",
  "OCR",
  "EMPTY",
  "FAILED",
  "PENDING_OCR",
]);
export type ExtractedPageMethod = z.infer<typeof ExtractedPageMethodSchema>;

export const ExtractionPageWarningSchema = z
  .enum([
    "LOW_CONFIDENCE",
    "OCR_TIMEOUT",
    "OCR_ERROR",
    "OCR_PAGE_PIXEL_LIMIT",
    "BATCH_RETRY_EXHAUSTED",
    "GARBLED_TEXT_FALLBACK",
    "TOO_FEW_CHARS",
  ])
  .nullable();
export type ExtractionPageWarning = z.infer<typeof ExtractionPageWarningSchema>;

export const ExtractionOverallMethodSchema = z.enum([
  "TEXT_LAYER",
  "OCR",
  "HYBRID",
  "EMPTY",
]);
export type ExtractionOverallMethod = z.infer<typeof ExtractionOverallMethodSchema>;

export const ExtractedPageSchema = z.object({
  pageNumber: z.number().int().min(1),
  method: ExtractedPageMethodSchema,
  charCount: z.number().int().min(0),
  alnumCount: z.number().int().min(0),
  ocrConfidence: z.number().min(0).max(100).nullable(),
  warning: ExtractionPageWarningSchema,
  text: z.string(),
});
export type ExtractedPage = z.infer<typeof ExtractedPageSchema>;

export const ExtractionDocumentV1Schema = z.object({
  schemaVersion: z.literal(1),
  paperId: z.string().uuid(),
  paperFileId: z.string().uuid(),
  checksumSha256: z.string().length(64),
  generationId: z.string().uuid(),
  overallMethod: ExtractionOverallMethodSchema,
  pageCount: z.number().int().min(1),
  batchCountCompleted: z.number().int().min(1),
  usablePageCount: z.number().int().min(0),
  emptyPageCount: z.number().int().min(0),
  failedPageCount: z.number().int().min(0),
  pendingOcrPageCount: z.number().int().min(0),
  lowConfidencePageCount: z.number().int().min(0),
  avgOcrConfidence: z.number().min(0).max(100).nullable(),
  usableCharsTotal: z.number().int().min(0),
  extractedAt: z.string().datetime(),
  pages: z.array(ExtractedPageSchema),
});
export type ExtractionDocumentV1 = z.infer<typeof ExtractionDocumentV1Schema>;

export const ExtractionTelemetrySchema = z.object({
  durationMs: z.number().min(0),
  osMaxRssMb: z.number().min(0),
  heapUsedMb: z.number().min(0),
  batchOcrProcessed: z.number().int().min(0),
});
export type ExtractionTelemetry = z.infer<typeof ExtractionTelemetrySchema>;

export const ChunkingStatusSchema = z.enum([
  "PENDING",
  "PROCESSING",
  "COMPLETED",
  "SKIPPED_NO_TEXT",
  "FAILED",
]);
export type ChunkingStatus = z.infer<typeof ChunkingStatusSchema>;

export const ChunkingMetadataSummarySchema = z.object({
  status: ChunkingStatusSchema,
  chunkerVersion: z.string().min(1).max(32),
  chunkGenerationId: z.string().uuid(),
  extractionGenerationId: z.string().uuid(),
  activeRunToken: z.string().uuid().nullable(),
  chunkCount: z.number().int().min(0),
  totalChunkChars: z.number().int().min(0),
  partialCoverage: z.boolean(),
  startedAt: z.string().datetime().nullable(),
  completedAt: z.string().datetime().nullable(),
  lastError: z.string().max(500).nullable(),
  reconcileAttempts: z.number().int().min(0).optional(),
});
export type ChunkingMetadataSummary = z.infer<
  typeof ChunkingMetadataSummarySchema
>;

export const ExtractionMetadataSummarySchema = z.object({
  schemaVersion: z.literal(1),
  generationId: z.string().uuid(),
  activeRunToken: z.string().uuid().nullable(),
  batchIndex: z.number().int().min(1),
  pageCount: z.number().int().min(0).nullable(),
  textLayerPages: z.number().int().min(0),
  ocrPages: z.number().int().min(0),
  emptyPages: z.number().int().min(0),
  failedPages: z.number().int().min(0),
  pendingOcrPages: z.number().int().min(0),
  lowConfidencePages: z.number().int().min(0),
  avgOcrConfidence: z.number().min(0).max(100).nullable(),
  usableCharsTotal: z.number().int().min(0),
  retryMode: z.enum(["FAILED_ONLY", "FULL"]).optional(),
  terminalReason: z.string().nullable().optional(),
  reconcileAttempts: z.number().int().min(0).optional(),
  lastTelemetry: ExtractionTelemetrySchema.optional(),
  chunking: ChunkingMetadataSummarySchema.optional(),
});
export type ExtractionMetadataSummary = z.infer<
  typeof ExtractionMetadataSummarySchema
>;

export function buildPaperExtractionArtifactKey(
  paperId: string,
  fileId: string,
  runToken: string,
): string {
  return validateStorageKey(
    `papers/${paperId}/extractions/${fileId}/${runToken}.json`,
  );
}

export function resolveExtractionMaxConcurrency(): number {
  const raw = process.env.EXTRACTION_MAX_CONCURRENCY;
  if (!raw) {
    return EXTRACTION_DEFAULT_CONCURRENCY;
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return EXTRACTION_DEFAULT_CONCURRENCY;
  }
  return Math.min(parsed, EXTRACTION_MAX_CONCURRENCY_CEILING);
}

export function sanitizeExtractionError(raw: string): string {
  return sanitizeScanError(raw);
}

export function formatRetryableExtractionError(
  reasonCode: string,
  attempt: number,
): string {
  const safeReason = sanitizeExtractionError(reasonCode)
    .replace(/^RETRYABLE:/, "")
    .replace(/:attempt=\d+$/, "");
  const normalizedAttempt = Math.max(0, Math.floor(attempt));
  return sanitizeExtractionError(
    `RETRYABLE:${safeReason}:attempt=${normalizedAttempt}`,
  );
}

export function formatManualRequiredExtractionError(
  reasonCode: string,
  attempt: number,
): string {
  const safeReason = sanitizeExtractionError(reasonCode)
    .replace(/^MANUAL_REQUIRED:/, "")
    .replace(/:attempt=\d+$/, "");
  const normalizedAttempt = Math.max(0, Math.floor(attempt));
  return sanitizeExtractionError(
    `MANUAL_REQUIRED:${safeReason}:attempt=${normalizedAttempt}`,
  );
}

export function formatTerminalExtractionError(reasonCode: string): string {
  const safeReason = sanitizeExtractionError(reasonCode).replace(
    /^TERMINAL:/,
    "",
  );
  return sanitizeExtractionError(`TERMINAL:${safeReason}`);
}

export function parseExtractionAttempt(
  extractionError: string | null | undefined,
): number {
  if (!extractionError) {
    return 0;
  }
  const match = /:attempt=(\d+)\b/.exec(extractionError);
  if (!match) {
    return 0;
  }
  const parsed = Number.parseInt(match[1] ?? "0", 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

export function isManualOrTerminalExtractionError(
  extractionError: string | null | undefined,
): boolean {
  if (!extractionError) {
    return false;
  }
  return (
    extractionError.startsWith("MANUAL_REQUIRED:") ||
    extractionError.startsWith("TERMINAL:")
  );
}

export function parseExtractionMetadata(
  raw: unknown,
): ExtractionMetadataSummary | null {
  const parsed = ExtractionMetadataSummarySchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
