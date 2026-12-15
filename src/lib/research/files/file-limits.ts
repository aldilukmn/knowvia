export const MAX_PDF_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MiB = 26,214,400 bytes
export const MAX_USER_UPLOAD_FILES = 25;
export const MAX_USER_UPLOAD_TOTAL_BYTES = 250 * 1024 * 1024; // 250 MiB = 262,144,000 bytes

export const SIGNED_URL_DEFAULT_TTL_SECONDS = 120;
export const SIGNED_URL_MAX_TTL_SECONDS = 300;

export const SCANNER_TIMEOUT_MS = 15_000;
export const SCANNER_MAX_PAGES = 2_000;
export const SCANNER_MAX_INDIRECT_OBJECTS = 100_000;
export const SCANNER_MAX_NESTING_DEPTH = 64;
export const SCANNER_MAX_DECOMPRESSED_BYTES = 64 * 1024 * 1024; // 64 MiB = 67,108,864 bytes
export const SCANNER_WORKER_MAX_OLD_GEN_MB = 256;
export const SCANNER_WORKER_MAX_YOUNG_GEN_MB = 64;
export const SCANNER_DEFAULT_CONCURRENCY = 2;
export const SCANNER_MAX_CONCURRENCY_CEILING = 4;

export const EXTERNAL_FETCH_TIMEOUT_MS = 20_000;
export const EXTERNAL_FETCH_SOCKET_TIMEOUT_MS = 15_000;
export const EXTERNAL_FETCH_MAX_REDIRECTS = 5;

export const RECONCILE_INTERVAL_MS = 300_000; // 5 minutes
export const RECONCILE_GRACE_PERIOD_MS = 120_000; // 2 minutes
export const RECONCILE_BATCH_SIZE = 50;
export const RECONCILE_MAX_BATCHES_PER_SWEEP = 10;
export const RECONCILE_SWEEP_TIME_BUDGET_MS = 60_000;
export const RECONCILE_MAX_AUTO_ATTEMPTS = 3;
export const RECONCILE_MAX_AUTO_AGE_MS = 24 * 60 * 60 * 1000;

export const RIGHTS_ATTESTATION_VERSION = "v1";

export type RetryClass =
  | "RETRYABLE"
  | "NON_RETRYABLE_REJECT"
  | "MANUAL_REQUIRED";

export function sanitizeScanError(raw: string): string {
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/https?:\/\/\S+/gi, "[URL_REDACTED]")
    .trim();
  return (cleaned || "UNKNOWN_SCAN_ERROR").slice(0, 500);
}

export function formatRetryableScanError(
  reasonCode: string,
  attempt: number,
): string {
  const safeReason = sanitizeScanError(reasonCode)
    .replace(/^RETRYABLE:/, "")
    .replace(/:attempt=\d+$/, "");
  const normalizedAttempt = Math.max(0, Math.floor(attempt));
  return sanitizeScanError(
    `RETRYABLE:${safeReason}:attempt=${normalizedAttempt}`,
  );
}

export function formatManualRequiredScanError(
  reasonCode: string,
  attempt: number,
): string {
  const safeReason = sanitizeScanError(reasonCode)
    .replace(/^MANUAL_REQUIRED:/, "")
    .replace(/:attempt=\d+$/, "");
  const normalizedAttempt = Math.max(0, Math.floor(attempt));
  return sanitizeScanError(
    `MANUAL_REQUIRED:${safeReason}:attempt=${normalizedAttempt}`,
  );
}

export function parseRetryAttempt(scanError: string | null | undefined): number {
  if (!scanError) {
    return 0;
  }
  const match = /:attempt=(\d+)\b/.exec(scanError);
  if (!match) {
    return 0;
  }
  const parsed = Number.parseInt(match[1] ?? "0", 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

export function isManualOrTerminalScanError(
  scanError: string | null | undefined,
): boolean {
  if (!scanError) {
    return false;
  }
  return (
    scanError.startsWith("MANUAL_REQUIRED:") || scanError.startsWith("TERMINAL:")
  );
}

export function resolveScannerMaxConcurrency(): number {
  const raw = process.env.SCANNER_MAX_CONCURRENCY;
  if (!raw) {
    return SCANNER_DEFAULT_CONCURRENCY;
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return SCANNER_DEFAULT_CONCURRENCY;
  }
  return Math.min(parsed, SCANNER_MAX_CONCURRENCY_CEILING);
}
