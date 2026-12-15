import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { PDFDocument, PDFName } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  PdfStructuralScanner,
  ScannerConcurrencySemaphore,
} from "@/infrastructure/files/pdf-structural-scanner";

async function makeLargeCleanPdf(pages: number): Promise<Buffer> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i += 1) {
    const page = doc.addPage([600, 800]);
    page.drawText(`Knowvia Load Test Page ${i + 1}`);
  }
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

async function makeBombPdf(uncompressedBytes: number): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.addPage([400, 400]);
  const payload = new Uint8Array(uncompressedBytes).fill(0x42);
  const stream = doc.context.flateStream(payload);
  const ref = doc.context.register(stream);
  doc.catalog.set(PDFName.of("BombRef"), ref);
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

describe("Phase 2.4A Scanner Load & Resource Isolation Test (v1.2 Spec)", () => {
  it("keeps concurrent scanner workers <= 2, RSS < 1.2 GB, event loop lag p95 < 250ms, and terminates hanging workers at 15s", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "knowvia-load-"));
    const hangWorkerPath = path.join(tmpDir, "hang-15s.mjs");
    fs.writeFileSync(hangWorkerPath, "setInterval(() => {}, 1000);\n", "utf8");

    let maxObservedActive = 0;
    const semaphore = new ScannerConcurrencySemaphore(2, {
      onAcquire: (activeCount) => {
        if (activeCount > maxObservedActive) {
          maxObservedActive = activeCount;
        }
      },
    });

    const scanner = new PdfStructuralScanner({
      timeoutMs: 15_000,
      maxDecompressedBytes: 64 * 1024 * 1024,
      semaphore,
    });

    const hangingScanner = new PdfStructuralScanner({
      timeoutMs: 15_000,
      semaphore,
      workerScriptPath: hangWorkerPath,
    });

    const baselineRss = process.memoryUsage().rss;
    let peakRss = baselineRss;
    const sampler = setInterval(() => {
      const rss = process.memoryUsage().rss;
      if (rss > peakRss) {
        peakRss = rss;
      }
    }, 100);

    const elMonitor = monitorEventLoopDelay({ resolution: 20 });
    elMonitor.enable();

    try {
      const cleanSmall = await makeLargeCleanPdf(25);
      const cleanMedium = await makeLargeCleanPdf(80);
      // 70 MiB uncompressed stream exceeds 64 MiB decompression budget cleanly
      const bombPdf = await makeBombPdf(70 * 1024 * 1024);

      const hangStart = Date.now();
      const hangPromise = hangingScanner
        .scan({
          buffer: cleanSmall,
          paperId: "11111111-1111-4111-8111-111111111111",
          paperFileId: "hang-job-01",
        })
        .then((res) => ({
          outcome: res,
          elapsedMs: Date.now() - hangStart,
        }));

      // Run 9 real scanner jobs (clean + decompression bombs) concurrently alongside the hanging job (total = 10 mixed jobs)
      const regularPromises = Array.from({ length: 9 }, (_, idx) => {
        const isBomb = idx % 3 === 2;
        const buf = isBomb ? bombPdf : idx % 2 === 0 ? cleanSmall : cleanMedium;
        return scanner.scan({
          buffer: buf,
          paperId: "11111111-1111-4111-8111-111111111111",
          paperFileId: `load-job-${idx}`,
        });
      });

      const [regularResults, hangResult] = await Promise.all([
        Promise.all(regularPromises),
        hangPromise,
      ]);

      // Verify clean vs decompression-bomb verdicts (zero false CLEAN on bombs or timeout)
      regularResults.forEach((res, idx) => {
        if (idx % 3 === 2) {
          expect(res).toMatchObject({
            verdict: "REJECTED",
            reasonCode: "PDF_DECOMPRESSION_BOMB",
          });
        } else {
          expect(res.verdict).toBe("CLEAN");
        }
      });

      expect(hangResult.outcome).toMatchObject({
        verdict: "INDETERMINATE",
        reasonCode: "SCANNER_TIMEOUT",
      });
      expect(hangResult.elapsedMs).toBeGreaterThanOrEqual(14_000);
      expect(hangResult.elapsedMs).toBeLessThanOrEqual(16_500);

      // Concurrency bound <= 2
      expect(maxObservedActive).toBeLessThanOrEqual(2);

      // Peak RSS < 1.2 GB (1,288,490,188 bytes)
      expect(peakRss).toBeLessThan(1.2 * 1024 * 1024 * 1024);

      // Event loop lag p95 < 250ms
      const p95LagMs = elMonitor.percentile(95) / 1e6;
      expect(p95LagMs).toBeLessThan(250);

      // Wait briefly for GC/thread release and verify recovery
      if (typeof global.gc === "function") {
        global.gc();
      }
      await new Promise((r) => setTimeout(r, 1500));
      const postDrainRss = process.memoryUsage().rss;
      expect(postDrainRss).toBeLessThan(1.2 * 1024 * 1024 * 1024);

      console.info(
        JSON.stringify({
          baselineRssMb: Math.round(baselineRss / 1048576),
          peakRssMb: Math.round(peakRss / 1048576),
          postDrainRssMb: Math.round(postDrainRss / 1048576),
          maxObservedActive,
          hangElapsedMs: hangResult.elapsedMs,
          eventLoopLagP95Ms: Number(p95LagMs.toFixed(2)),
        }),
      );
    } finally {
      clearInterval(sampler);
      elMonitor.disable();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }, 45_000);
});
