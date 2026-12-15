import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  EXTRACTION_BATCH_TIMEOUT_MS,
  EXTRACTION_CHILD_MAX_OLD_SPACE_MB,
  EXTRACTION_MAX_PAGES,
  EXTRACTION_PER_PAGE_OCR_TIMEOUT_MS,
  MAX_GARBLED_CHAR_RATIO,
  MIN_TEXT_CHARS_FOR_TEXT_LAYER,
  OCR_LOW_CONFIDENCE_THRESHOLD,
  OCR_MAX_CANVAS_PIXELS,
  OCR_MAX_PAGES_PER_JOB,
  OCR_RENDER_DPI,
  type ExtractedPage,
  type ExtractionDocumentV1,
  type ExtractionTelemetry,
  resolveExtractionMaxConcurrency,
} from "@/lib/research/extraction/extraction-limits";

export interface ExtractionRunnerInput {
  pdfBuffer: Buffer;
  checkpointDocument?: ExtractionDocumentV1 | null;
  ocrPageLimit?: number;
  batchTimeoutMs?: number;
  perPageOcrTimeoutMs?: number;
  simulateHangMs?: number;
}

export type ExtractionRunnerResult =
  | {
      outcome: "BATCH_OK";
      pages: ExtractedPage[];
      telemetry: ExtractionTelemetry;
    }
  | {
      outcome: "FAILED_TERMINAL";
      reasonCode: "PDF_CONTENT_UNREADABLE" | "UNSUPPORTED_PDF_FEATURE" | "PDF_PAGE_LIMIT_EXCEEDED";
      telemetry?: ExtractionTelemetry;
    }
  | {
      outcome: "RETRYABLE_FAILURE";
      reasonCode: "EXTRACTION_TIMEOUT" | "EXTRACTION_OOM" | "EXTRACTION_CRASHED";
      details?: Record<string, unknown>;
    };

export interface ExtractionRunnerAdapter {
  readonly name: string;
  extractBatch(input: ExtractionRunnerInput): Promise<ExtractionRunnerResult>;
}

export interface ExtractionTelemetryHooks {
  onAcquire?(activeCount: number): void;
  onRelease?(activeCount: number): void;
  onChildTerminated?(pid: number | undefined): void;
}

/**
 * Process-local semaphore bounding concurrent OS extraction child processes (`default = 2`).
 */
export class ExtractionConcurrencySemaphore {
  private active = 0;
  private readonly waiters: Array<() => void> = [];
  private readonly maxConcurrency: number;
  private readonly hooks?: ExtractionTelemetryHooks;

  constructor(maxConcurrency?: number, hooks?: ExtractionTelemetryHooks) {
    this.maxConcurrency = maxConcurrency ?? resolveExtractionMaxConcurrency();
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

const activeExtractionChildren = new Set<ChildProcess>();

export function terminateProcessTree(
  child: ChildProcess,
  platform: NodeJS.Platform = process.platform,
): void {
  if (child.exitCode !== null) {
    return;
  }

  try {
    child.kill("SIGTERM");
  } catch {
    // ignore
  }

  try {
    child.kill("SIGKILL");
  } catch {
    // ignore
  }

  if (platform === "win32" && typeof child.pid === "number" && child.pid > 0) {
    try {
      const killer = spawn(
        "taskkill",
        ["/T", "/F", "/PID", String(child.pid)],
        {
          stdio: "ignore",
          shell: false,
          windowsHide: true,
        },
      );
      killer.unref();
    } catch {
      // ignore if taskkill cannot execute
    }
  }
}

export async function terminateAllActiveExtractionChildren(): Promise<void> {
  for (const child of activeExtractionChildren) {
    terminateProcessTree(child);
  }
  activeExtractionChildren.clear();
}

export function resolveDefaultPdfExtractionProcessPath(): string {
  const candidates = [
    path.resolve(
      process.cwd(),
      "src",
      "infrastructure",
      "files",
      "pdf-extraction-process.mjs",
    ),
    path.resolve(
      process.cwd(),
      "knowvia",
      "src",
      "infrastructure",
      "files",
      "pdf-extraction-process.mjs",
    ),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return candidates[0]!;
}

export interface PdfExtractionRunnerOptions {
  batchTimeoutMs?: number;
  perPageOcrTimeoutMs?: number;
  maxPages?: number;
  ocrPageLimit?: number;
  renderDpi?: number;
  maxCanvasPixels?: number;
  maxOldSpaceMb?: number;
  semaphore?: ExtractionConcurrencySemaphore;
  processScriptPath?: string;
  hooks?: ExtractionTelemetryHooks;
}

export class PdfExtractionRunner implements ExtractionRunnerAdapter {
  readonly name = "pdf-extraction-child-runner";

  private readonly batchTimeoutMs: number;
  private readonly perPageOcrTimeoutMs: number;
  private readonly maxPages: number;
  private readonly defaultOcrPageLimit: number;
  private readonly renderDpi: number;
  private readonly maxCanvasPixels: number;
  private readonly maxOldSpaceMb: number;
  private readonly semaphore: ExtractionConcurrencySemaphore;
  private readonly processScriptPath: string;
  private readonly hooks?: ExtractionTelemetryHooks;

  constructor(options: PdfExtractionRunnerOptions = {}) {
    this.batchTimeoutMs = options.batchTimeoutMs ?? EXTRACTION_BATCH_TIMEOUT_MS;
    this.perPageOcrTimeoutMs =
      options.perPageOcrTimeoutMs ?? EXTRACTION_PER_PAGE_OCR_TIMEOUT_MS;
    this.maxPages = options.maxPages ?? EXTRACTION_MAX_PAGES;
    this.defaultOcrPageLimit = options.ocrPageLimit ?? OCR_MAX_PAGES_PER_JOB;
    this.renderDpi = options.renderDpi ?? OCR_RENDER_DPI;
    this.maxCanvasPixels = options.maxCanvasPixels ?? OCR_MAX_CANVAS_PIXELS;
    this.maxOldSpaceMb =
      options.maxOldSpaceMb ?? EXTRACTION_CHILD_MAX_OLD_SPACE_MB;
    this.hooks = options.hooks;
    this.semaphore =
      options.semaphore ??
      new ExtractionConcurrencySemaphore(
        resolveExtractionMaxConcurrency(),
        options.hooks,
      );
    this.processScriptPath =
      options.processScriptPath ?? resolveDefaultPdfExtractionProcessPath();
  }

  async extractBatch(
    input: ExtractionRunnerInput,
  ): Promise<ExtractionRunnerResult> {
    return this.semaphore.runExclusive(() => this.runInChildProcess(input));
  }

  private runInChildProcess(
    input: ExtractionRunnerInput,
  ): Promise<ExtractionRunnerResult> {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "knowvia-extract-"));
    const pdfPath = path.join(tempDir, "input.pdf");
    const checkpointJsonPath = path.join(tempDir, "checkpoint.json");
    const inputMetaPath = path.join(tempDir, "config.json");
    const outputPath = path.join(tempDir, "output.json");

    const cleanupTempDir = () => {
      try {
        fs.rmSync(tempDir, { recursive: true, force: true });
      } catch {
        // best-effort temp cleanup
      }
    };

    try {
      fs.writeFileSync(pdfPath, input.pdfBuffer);
      if (input.checkpointDocument) {
        fs.writeFileSync(
          checkpointJsonPath,
          JSON.stringify(input.checkpointDocument),
        );
      }

      fs.writeFileSync(
        inputMetaPath,
        JSON.stringify({
          pdfPath,
          checkpointJsonPath: input.checkpointDocument
            ? checkpointJsonPath
            : null,
          maxPages: this.maxPages,
          ocrPageLimit: input.ocrPageLimit ?? this.defaultOcrPageLimit,
          renderDpi: this.renderDpi,
          maxCanvasPixels: this.maxCanvasPixels,
          minTextCharsForTextLayer: MIN_TEXT_CHARS_FOR_TEXT_LAYER,
          maxGarbledRatio: MAX_GARBLED_CHAR_RATIO,
          lowConfidenceThreshold: OCR_LOW_CONFIDENCE_THRESHOLD,
          perPageOcrTimeoutMs:
            input.perPageOcrTimeoutMs ?? this.perPageOcrTimeoutMs,
          ...(input.simulateHangMs
            ? { simulateHangMs: input.simulateHangMs }
            : {}),
        }),
      );
    } catch (ioError) {
      cleanupTempDir();
      return Promise.resolve({
        outcome: "RETRYABLE_FAILURE",
        reasonCode: "EXTRACTION_CRASHED",
        details: {
          stage: "TEMP_WRITE",
          errorName: ioError instanceof Error ? ioError.name : "Error",
        },
      });
    }

    return new Promise<ExtractionRunnerResult>((resolve) => {
      const timeoutMs = input.batchTimeoutMs ?? this.batchTimeoutMs;
      let settled = false;
      let timedOut = false;
      let stderrTail = "";

      let child: ChildProcess;
      try {
        child = spawn(
          process.execPath,
          [
            `--max-old-space-size=${this.maxOldSpaceMb}`,
            this.processScriptPath,
            "--input",
            inputMetaPath,
            "--output",
            outputPath,
          ],
          {
            cwd: process.cwd(),
            stdio: ["ignore", "ignore", "pipe"],
            shell: false,
            windowsHide: true,
          },
        );
      } catch (spawnErr) {
        cleanupTempDir();
        resolve({
          outcome: "RETRYABLE_FAILURE",
          reasonCode: "EXTRACTION_CRASHED",
          details: {
            stage: "SPAWN",
            errorName: spawnErr instanceof Error ? spawnErr.name : "Error",
          },
        });
        return;
      }

      activeExtractionChildren.add(child);
      child.stderr?.on("data", (chunk: Buffer) => {
        stderrTail = (stderrTail + chunk.toString("utf8")).slice(-2000);
      });

      const settle = (result: ExtractionRunnerResult) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        activeExtractionChildren.delete(child);
        cleanupTempDir();
        resolve(result);
      };

      const timer = setTimeout(() => {
        timedOut = true;
        this.hooks?.onChildTerminated?.(child.pid);
        terminateProcessTree(child);
        settle({
          outcome: "RETRYABLE_FAILURE",
          reasonCode: "EXTRACTION_TIMEOUT",
          details: { timeoutMs },
        });
      }, timeoutMs);
      timer.unref?.();

      child.once("error", (err) => {
        const lower = (err.message ?? "").toLowerCase();
        settle({
          outcome: "RETRYABLE_FAILURE",
          reasonCode: lower.includes("memory")
            ? "EXTRACTION_OOM"
            : "EXTRACTION_CRASHED",
          details: { errorName: err.name },
        });
      });

      child.once("exit", (code, signal) => {
        if (settled) {
          return;
        }
        if (timedOut) {
          settle({
            outcome: "RETRYABLE_FAILURE",
            reasonCode: "EXTRACTION_TIMEOUT",
            details: { timeoutMs, signal },
          });
          return;
        }

        const lowerErr = stderrTail.toLowerCase();
        const isOom =
          lowerErr.includes("heap out of memory") ||
          lowerErr.includes("err_worker_out_of_memory") ||
          code === 134;

        if (code !== 0 || !fs.existsSync(outputPath)) {
          settle({
            outcome: "RETRYABLE_FAILURE",
            reasonCode: isOom ? "EXTRACTION_OOM" : "EXTRACTION_CRASHED",
            details: { exitCode: code, signal },
          });
          return;
        }

        try {
          const parsed = JSON.parse(fs.readFileSync(outputPath, "utf8")) as {
            outcome?: string;
            reasonCode?:
              | "PDF_CONTENT_UNREADABLE"
              | "UNSUPPORTED_PDF_FEATURE"
              | "PDF_PAGE_LIMIT_EXCEEDED";
            pages?: ExtractedPage[];
            telemetry?: ExtractionTelemetry;
          };

          if (parsed.outcome === "FAILED_TERMINAL") {
            settle({
              outcome: "FAILED_TERMINAL",
              reasonCode: parsed.reasonCode ?? "PDF_CONTENT_UNREADABLE",
              telemetry: parsed.telemetry,
            });
            return;
          }

          if (
            parsed.outcome === "BATCH_OK" &&
            Array.isArray(parsed.pages) &&
            parsed.telemetry
          ) {
            settle({
              outcome: "BATCH_OK",
              pages: parsed.pages,
              telemetry: parsed.telemetry,
            });
            return;
          }
        } catch {
          // fall through to retryable crash
        }

        settle({
          outcome: "RETRYABLE_FAILURE",
          reasonCode: "EXTRACTION_CRASHED",
          details: { reason: "INVALID_OUTPUT_PAYLOAD" },
        });
      });
    });
  }
}

export const defaultExtractionSemaphore = new ExtractionConcurrencySemaphore();
export const pdfExtractionRunner = new PdfExtractionRunner({
  semaphore: defaultExtractionSemaphore,
});
