// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import { createCanvas } from "@napi-rs/canvas";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  ExtractionConcurrencySemaphore,
  PdfExtractionRunner,
} from "@/infrastructure/files/pdf-extraction-runner";

function renderScannedTextPng(lines: string[], title: string): Buffer {
  const width = 1240;
  const height = 1754;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = "#111111";
  ctx.font = "bold 40px sans-serif";
  ctx.fillText(title, 90, 140);

  ctx.font = "28px sans-serif";
  let y = 230;
  for (const line of lines) {
    ctx.fillText(line, 90, y);
    y += 52;
  }

  return canvas.toBuffer("image/png");
}

async function createDigitalPdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);

  doc
    .addPage([595, 842])
    .drawText(
      "Halaman Satu: Ekstraksi teks digital penelitian ilmiah Knowvia bahasa Indonesia.",
      { x: 50, y: 760, size: 12, font },
    );
  doc
    .addPage([595, 842])
    .drawText(
      "Page Two: English digital text layer extraction preserves exact page provenance.",
      { x: 50, y: 760, size: 12, font },
    );

  return Buffer.from(await doc.save());
}

async function createMixedPdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);

  doc
    .addPage([595, 842])
    .drawText(
      "Halaman satu memiliki lapisan teks digital asli tanpa perlu OCR ulang.",
      { x: 50, y: 760, size: 12, font },
    );

  const img2 = await doc.embedPng(
    renderScannedTextPng(
      [
        "Bukti empiris menunjukkan penelitian terbuka meningkatkan literasi.",
        "Optical character recognition extracts bilingual scanned pages offline.",
      ],
      "SCANNED MIXED PAGE",
    ),
  );
  doc.addPage([595, 842]).drawImage(img2, { x: 0, y: 0, width: 595, height: 842 });

  const img3 = await doc.embedPng(
    renderScannedTextPng(
      [
        "Halaman ketiga adalah halaman scan tambahan untuk uji batching.",
      ],
      "SCANNED PAGE THREE",
    ),
  );
  doc.addPage([595, 842]).drawImage(img3, { x: 0, y: 0, width: 595, height: 842 });

  return Buffer.from(await doc.save());
}

describe("PdfExtractionRunner OS Child Process, Offline OCR & Controls (Phase 2.4B)", () => {
  it("extracts digital PDF text layers cleanly with page numbers and zero temp leakage", async () => {
    const runner = new PdfExtractionRunner();
    const pdfBuffer = await createDigitalPdf();

    const result = await runner.extractBatch({ pdfBuffer });
    expect(result.outcome).toBe("BATCH_OK");
    if (result.outcome !== "BATCH_OK") return;

    expect(result.pages).toHaveLength(2);
    expect(result.pages[0]?.pageNumber).toBe(1);
    expect(result.pages[0]?.method).toBe("TEXT_LAYER");
    expect(result.pages[0]?.text).toContain("bahasa Indonesia");
    expect(result.pages[1]?.pageNumber).toBe(2);
    expect(result.pages[1]?.method).toBe("TEXT_LAYER");
    expect(result.pages[1]?.text).toContain("Page Two");
    expect(result.telemetry.batchOcrProcessed).toBe(0);
    expect(result.telemetry.osMaxRssMb).toBeGreaterThan(0);

    const leftoverDirs = fs
      .readdirSync(os.tmpdir())
      .filter((name) => name.startsWith("knowvia-extract-"));
    expect(leftoverDirs).toHaveLength(0);
  }, 20_000);

  it("extracts mixed PDFs page by page using offline eng+ind OCR and supports multi-batch checkpoint continuation", async () => {
    const runner = new PdfExtractionRunner({ ocrPageLimit: 1 });
    const pdfBuffer = await createMixedPdf();

    // Batch 1: Page 1 TEXT_LAYER, Page 2 OCR (limit 1), Page 3 remains PENDING_OCR
    const batch1 = await runner.extractBatch({ pdfBuffer });
    expect(batch1.outcome).toBe("BATCH_OK");
    if (batch1.outcome !== "BATCH_OK") return;

    expect(batch1.pages).toHaveLength(3);
    expect(batch1.pages[0]?.method).toBe("TEXT_LAYER");
    expect(batch1.pages[1]?.method).toBe("OCR");
    expect(batch1.pages[1]?.ocrConfidence).toBeGreaterThan(50);
    expect(batch1.pages[1]?.text.toLowerCase()).toMatch(/literasi|bilingual|scanned/);
    expect(batch1.pages[2]?.method).toBe("PENDING_OCR");
    expect(batch1.telemetry.batchOcrProcessed).toBe(1);

    // Batch 2: Resumes from Batch 1 checkpoint, processes only Page 3 OCR
    const batch2 = await runner.extractBatch({
      pdfBuffer,
      checkpointDocument: {
        schemaVersion: 1,
        paperId: "11111111-1111-4111-8111-111111111111",
        paperFileId: "22222222-2222-4222-8222-222222222222",
        checksumSha256: "a".repeat(64),
        generationId: "33333333-3333-4333-8333-333333333333",
        overallMethod: "HYBRID",
        pageCount: 3,
        batchCountCompleted: 1,
        usablePageCount: 2,
        emptyPageCount: 0,
        failedPageCount: 0,
        pendingOcrPageCount: 1,
        lowConfidencePageCount: 0,
        avgOcrConfidence: batch1.pages[1]?.ocrConfidence ?? null,
        usableCharsTotal: 150,
        extractedAt: new Date().toISOString(),
        pages: batch1.pages,
      },
    });
    expect(batch2.outcome).toBe("BATCH_OK");
    if (batch2.outcome !== "BATCH_OK") return;

    expect(batch2.pages[0]).toEqual(batch1.pages[0]);
    expect(batch2.pages[1]).toEqual(batch1.pages[1]);
    expect(batch2.pages[2]?.method).toBe("OCR");
    expect(batch2.pages[2]?.text.toLowerCase()).toMatch(/ketiga|batching|scanned/);
    expect(batch2.telemetry.batchOcrProcessed).toBe(1);
  }, 60_000);

  it("enforces timeout termination, semaphore concurrency <= 2, and temp cleanup", async () => {
    let observedMaxActive = 0;
    const sem = new ExtractionConcurrencySemaphore(2, {
      onAcquire: (active) => {
        if (active > observedMaxActive) observedMaxActive = active;
      },
    });

    await Promise.all(
      Array.from({ length: 5 }, () =>
        sem.runExclusive(async () => {
          await new Promise((r) => setTimeout(r, 25));
        }),
      ),
    );
    expect(observedMaxActive).toBe(2);

    const runner = new PdfExtractionRunner({ batchTimeoutMs: 1_200 });
    const hangResult = await runner.extractBatch({
      pdfBuffer: Buffer.from("%PDF-1.7\n%%EOF\n"),
      simulateHangMs: 30_000,
    });
    expect(hangResult.outcome).toBe("RETRYABLE_FAILURE");
    if (hangResult.outcome === "RETRYABLE_FAILURE") {
      expect(hangResult.reasonCode).toBe("EXTRACTION_TIMEOUT");
    }

    const leftoverDirs = fs
      .readdirSync(os.tmpdir())
      .filter((name) => name.startsWith("knowvia-extract-"));
    expect(leftoverDirs).toHaveLength(0);
    expect(
      fs.readdirSync(process.cwd()).filter((f) => f.endsWith(".traineddata")),
    ).toHaveLength(0);
  }, 20_000);
});
