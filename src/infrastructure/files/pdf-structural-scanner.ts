import fs from "node:fs";
import path from "node:path";
import { Worker } from "node:worker_threads";
import type {
  FileScannerAdapter,
  FileScannerInput,
  ScanOutcome,
} from "@/lib/research/files/file-scanner.interface";
import {
  MAX_PDF_UPLOAD_BYTES,
  SCANNER_MAX_DECOMPRESSED_BYTES,
  SCANNER_MAX_INDIRECT_OBJECTS,
  SCANNER_MAX_NESTING_DEPTH,
  SCANNER_MAX_PAGES,
  SCANNER_TIMEOUT_MS,
  SCANNER_WORKER_MAX_OLD_GEN_MB,
  SCANNER_WORKER_MAX_YOUNG_GEN_MB,
  resolveScannerMaxConcurrency,
} from "@/lib/research/files/file-limits";

export interface ScannerTelemetryHooks {
  onAcquire?(activeCount: number): void;
  onRelease?(activeCount: number): void;
  onWorkerTerminated?(): void;
}

/**
 * Process-local concurrency gate separating CPU/memory-heavy PDF parsing slots
 * (`SCANNER_MAX_CONCURRENCY = 2` default) from the higher `PAPER_INGESTION`
 * BullMQ queue concurrency (`5`). Note: process-local to the single Node worker.
 */
export class ScannerConcurrencySemaphore {
  private active = 0;
  private readonly waiters: Array<() => void> = [];
  private readonly maxConcurrency: number;
  private readonly hooks?: ScannerTelemetryHooks;

  constructor(maxConcurrency?: number, hooks?: ScannerTelemetryHooks) {
    this.maxConcurrency = maxConcurrency ?? resolveScannerMaxConcurrency();
    this.hooks = hooks;
  }

  get activeCount(): number {
    return this.active;
  }

  get limit(): number {
    return this.maxConcurrency;
  }

  async runExclusive<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= this.maxConcurrency) {
      await new Promise<void>((resolve) => {
        this.waiters.push(resolve);
      });
    }

    this.active += 1;
    this.hooks?.onAcquire?.(this.active);

    try {
      return await task();
    } finally {
      this.active -= 1;
      this.hooks?.onRelease?.(this.active);
      const next = this.waiters.shift();
      if (next) {
        next();
      }
    }
  }
}

export function resolveDefaultPdfScannerWorkerPath(): string {
  const candidates = [
    path.resolve(
      process.cwd(),
      "src",
      "infrastructure",
      "files",
      "pdf-scanner-thread.mjs",
    ),
    path.resolve(
      process.cwd(),
      "knowvia",
      "src",
      "infrastructure",
      "files",
      "pdf-scanner-thread.mjs",
    ),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return candidates[0]!;
}

export interface PdfStructuralScannerOptions {
  timeoutMs?: number;
  maxPages?: number;
  maxIndirectObjects?: number;
  maxNestingDepth?: number;
  maxDecompressedBytes?: number;
  maxOldGenerationSizeMb?: number;
  maxYoungGenerationSizeMb?: number;
  semaphore?: ScannerConcurrencySemaphore;
  workerScriptPath?: string;
  hooks?: ScannerTelemetryHooks;
}

export class PdfStructuralScanner implements FileScannerAdapter {
  readonly name = "pdf-structural-scanner";

  private readonly timeoutMs: number;
  private readonly maxPages: number;
  private readonly maxIndirectObjects: number;
  private readonly maxNestingDepth: number;
  private readonly maxDecompressedBytes: number;
  private readonly maxOldGenerationSizeMb: number;
  private readonly maxYoungGenerationSizeMb: number;
  private readonly semaphore: ScannerConcurrencySemaphore;
  private readonly workerScriptPath: string;
  private readonly hooks?: ScannerTelemetryHooks;

  constructor(options: PdfStructuralScannerOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? SCANNER_TIMEOUT_MS;
    this.maxPages = options.maxPages ?? SCANNER_MAX_PAGES;
    this.maxIndirectObjects =
      options.maxIndirectObjects ?? SCANNER_MAX_INDIRECT_OBJECTS;
    this.maxNestingDepth = options.maxNestingDepth ?? SCANNER_MAX_NESTING_DEPTH;
    this.maxDecompressedBytes =
      options.maxDecompressedBytes ?? SCANNER_MAX_DECOMPRESSED_BYTES;
    this.maxOldGenerationSizeMb =
      options.maxOldGenerationSizeMb ?? SCANNER_WORKER_MAX_OLD_GEN_MB;
    this.maxYoungGenerationSizeMb =
      options.maxYoungGenerationSizeMb ?? SCANNER_WORKER_MAX_YOUNG_GEN_MB;
    this.hooks = options.hooks;
    this.semaphore =
      options.semaphore ??
      new ScannerConcurrencySemaphore(
        resolveScannerMaxConcurrency(),
        options.hooks,
      );
    this.workerScriptPath =
      options.workerScriptPath ?? resolveDefaultPdfScannerWorkerPath();
  }

  async scan(input: FileScannerInput): Promise<ScanOutcome> {
    if (input.buffer.byteLength > MAX_PDF_UPLOAD_BYTES) {
      return {
        verdict: "REJECTED",
        reasonCode: "PDF_TOO_LARGE",
        details: {
          byteLength: input.buffer.byteLength,
          maxBytes: MAX_PDF_UPLOAD_BYTES,
        },
      };
    }

    if (input.buffer.byteLength === 0) {
      return {
        verdict: "REJECTED",
        reasonCode: "PDF_EMPTY",
        details: { byteLength: 0 },
      };
    }

    return this.semaphore.runExclusive(() => this.runInIsolatedWorker(input.buffer));
  }

  private runInIsolatedWorker(sourceBuffer: Buffer): Promise<ScanOutcome> {
    return new Promise<ScanOutcome>((resolve) => {
      // Copy into an owned standalone ArrayBuffer so it can be transferred zero-copy
      // (`transferList`) to the isolated worker thread without detaching caller buffers.
      const transferableBytes = new Uint8Array(sourceBuffer.byteLength);
      transferableBytes.set(sourceBuffer);

      let settled = false;
      let worker: Worker;

      try {
        worker = new Worker(this.workerScriptPath, {
          workerData: {
            pdfBytes: transferableBytes,
            maxPages: this.maxPages,
            maxIndirectObjects: this.maxIndirectObjects,
            maxNestingDepth: this.maxNestingDepth,
            maxDecompressedBytes: this.maxDecompressedBytes,
          },
          transferList: [transferableBytes.buffer],
          resourceLimits: {
            maxOldGenerationSizeMb: this.maxOldGenerationSizeMb,
            maxYoungGenerationSizeMb: this.maxYoungGenerationSizeMb,
          },
        });
      } catch (error) {
        resolve({
          verdict: "INDETERMINATE",
          reasonCode: "SCANNER_UNAVAILABLE",
          details: {
            errorName: error instanceof Error ? error.name : "UnknownError",
          },
        });
        return;
      }

      const timer = setTimeout(() => {
        if (settled) {
          return;
        }
        this.hooks?.onWorkerTerminated?.();
        void worker.terminate().catch(() => undefined);
        settle({
          verdict: "INDETERMINATE",
          reasonCode: "SCANNER_TIMEOUT",
          details: { timeoutMs: this.timeoutMs },
        });
      }, this.timeoutMs);
      timer.unref?.();

      const settle = (outcome: ScanOutcome) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        resolve(outcome);
      };

      worker.once("message", (outcome: ScanOutcome) => {
        if (
          outcome &&
          (outcome.verdict === "CLEAN" ||
            outcome.verdict === "REJECTED" ||
            outcome.verdict === "INDETERMINATE")
        ) {
          settle(outcome);
        } else {
          settle({
            verdict: "INDETERMINATE",
            reasonCode: "SCANNER_CRASHED",
            details: { reason: "INVALID_WORKER_OUTCOME" },
          });
        }
        void worker.terminate().catch(() => undefined);
      });

      worker.once("error", (error: Error & { code?: string }) => {
        const isOom =
          error?.code === "ERR_WORKER_OUT_OF_MEMORY" ||
          (error?.message ?? "").toLowerCase().includes("out of memory");
        settle({
          verdict: "INDETERMINATE",
          reasonCode: isOom ? "SCANNER_OOM" : "SCANNER_CRASHED",
          details: {
            errorCode: error?.code,
            errorName: error?.name ?? "Error",
          },
        });
      });

      worker.once("exit", (code) => {
        if (!settled) {
          settle({
            verdict: "INDETERMINATE",
            reasonCode: "SCANNER_CRASHED",
            details: { exitCode: code },
          });
        }
      });
    });
  }
}

export const defaultScannerSemaphore = new ScannerConcurrencySemaphore();
export const pdfStructuralScanner = new PdfStructuralScanner({
  semaphore: defaultScannerSemaphore,
});
