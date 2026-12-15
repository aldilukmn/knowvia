// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PDFDocument, PDFName } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  PdfStructuralScanner,
  ScannerConcurrencySemaphore,
} from "@/infrastructure/files/pdf-structural-scanner";

async function buildSyntheticCleanPdf(withPageDestinationOpenAction = false): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([600, 800]);
  page.drawText("Knowvia synthetic test document");

  if (withPageDestinationOpenAction) {
    const dest = doc.context.obj([page.ref, PDFName.of("XYZ"), 0, 800, null]);
    doc.catalog.set(PDFName.of("OpenAction"), dest);
  }

  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

async function buildSyntheticActivePdf(
  kind:
    | "javascript"
    | "launch"
    | "openaction-js"
    | "openaction-uri"
    | "embedded-file"
    | "aa"
    | "empty",
): Promise<Buffer> {
  if (kind === "empty") {
    return Buffer.from(
      "%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Count 0 /Kids [] >>\nendobj\nxref\n0 3\n0000000000 65535 f \n0000000009 00000 n \n0000000058 00000 n \ntrailer\n<< /Size 3 /Root 1 0 R >>\nstartxref\n109\n%%EOF\n",
      "latin1",
    );
  }
  const doc = await PDFDocument.create();
  doc.addPage([600, 800]);

  if (kind === "javascript") {
    const jsAction = doc.context.obj({
      Type: "Action",
      S: "JavaScript",
      JS: doc.context.obj("app.alert('xss')"),
    });
    doc.catalog.set(PDFName.of("Names"), doc.context.obj({ JavaScript: jsAction }));
  } else if (kind === "launch") {
    const launchAction = doc.context.obj({
      Type: "Action",
      S: "Launch",
      F: doc.context.obj("cmd.exe"),
    });
    doc.catalog.set(PDFName.of("OpenAction"), launchAction);
  } else if (kind === "openaction-js") {
    const jsAction = doc.context.obj({
      Type: "Action",
      S: "JavaScript",
    });
    doc.catalog.set(PDFName.of("OpenAction"), jsAction);
  } else if (kind === "openaction-uri") {
    const uriAction = doc.context.obj({
      Type: "Action",
      S: "URI",
    });
    doc.catalog.set(PDFName.of("OpenAction"), uriAction);
  } else if (kind === "embedded-file") {
    const embedded = doc.context.obj({
      Type: "Filespec",
      F: doc.context.obj("payload.exe"),
    });
    doc.catalog.set(
      PDFName.of("Names"),
      doc.context.obj({ EmbeddedFiles: embedded }),
    );
  } else if (kind === "aa") {
    doc.catalog.set(PDFName.of("AA"), doc.context.obj({ O: doc.context.obj({}) }));
  }

  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

async function buildSyntheticObjStmJavaScriptPdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.addPage([600, 800]);
  const jsAction = doc.context.obj({
    Type: "Action",
    S: "JavaScript",
    JS: doc.context.obj("app.alert('hidden-in-objstm')"),
  });
  doc.catalog.set(PDFName.of("OpenAction"), jsAction);
  // Save using PDF 1.5+ compressed /ObjStm object streams
  return Buffer.from(await doc.save({ useObjectStreams: true }));
}

async function buildSyntheticFlateBombPdf(uncompressedBytesSize: number): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.addPage([600, 800]);
  const zeros = new Uint8Array(uncompressedBytesSize).fill(0x41);
  const bombStream = doc.context.flateStream(zeros);
  const ref = doc.context.register(bombStream);
  doc.catalog.set(PDFName.of("BombRef"), ref);
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

describe("PDF Structural Scanner & Isolated Worker Threads (Phase 2.4A)", () => {
  const scanner = new PdfStructuralScanner({
    timeoutMs: 15_000,
    semaphore: new ScannerConcurrencySemaphore(2),
  });

  it("accepts clean synthetic PDFs including legitimate page-destination OpenAction arrays", async () => {
    const clean = await buildSyntheticCleanPdf(false);
    const out1 = await scanner.scan({
      buffer: clean,
      paperId: "11111111-1111-4111-8111-111111111111",
      paperFileId: "22222222-2222-4222-8222-222222222222",
    });
    expect(out1.verdict).toBe("CLEAN");

    const withDest = await buildSyntheticCleanPdf(true);
    const out2 = await scanner.scan({
      buffer: withDest,
      paperId: "11111111-1111-4111-8111-111111111111",
      paperFileId: "33333333-3333-4333-8333-333333333333",
    });
    expect(out2.verdict).toBe("CLEAN");
  }, 20_000);

  it("rejects malformed, encrypted, and empty synthetic PDFs", async () => {
    const empty = await buildSyntheticActivePdf("empty");
    expect(
      await scanner.scan({ buffer: empty, paperId: "p1", paperFileId: "f1" }),
    ).toMatchObject({ verdict: "REJECTED", reasonCode: "PDF_EMPTY" });

    const malformed = Buffer.from("%PDF-1.7\ncorrupted-xref-garbage\n%%EOF", "latin1");
    expect(
      await scanner.scan({ buffer: malformed, paperId: "p1", paperFileId: "f2" }),
    ).toMatchObject({ verdict: "REJECTED", reasonCode: "PDF_MALFORMED" });

    const encryptedFake = Buffer.from(
      "%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Count 1 /Kids [3 0 R] >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>\nendobj\n4 0 obj\n<< /Filter /Standard /V 2 /R 3 /Length 128 /O (abc) /U (def) /P -4 >>\nendobj\ntrailer\n<< /Size 5 /Root 1 0 R /Encrypt 4 0 R >>\n%%EOF\n",
      "latin1",
    );
    const encRes = await scanner.scan({
      buffer: encryptedFake,
      paperId: "p1",
      paperFileId: "f3",
    });
    expect(encRes).toMatchObject({ verdict: "REJECTED", reasonCode: "PDF_ENCRYPTED" });
  }, 20_000);

  it("rejects active content (/JavaScript, /Launch, /AA, /EmbeddedFiles, /OpenAction actions, and /ObjStm)", async () => {
    const kinds = [
      "javascript",
      "launch",
      "openaction-js",
      "openaction-uri",
      "embedded-file",
      "aa",
    ] as const;

    const outcomes = await Promise.all(
      kinds.map(async (kind) => {
        const pdf = await buildSyntheticActivePdf(kind);
        return scanner.scan({
          buffer: pdf,
          paperId: "p1",
          paperFileId: `f-${kind}`,
        });
      }),
    );

    for (const outcome of outcomes) {
      expect(outcome.verdict).toBe("REJECTED");
    }

    const objStmJsPdf = await buildSyntheticObjStmJavaScriptPdf();
    const objStmOutcome = await scanner.scan({
      buffer: objStmJsPdf,
      paperId: "p1",
      paperFileId: "f-objstm",
    });
    expect(objStmOutcome.verdict).toBe("REJECTED");
  }, 25_000);

  it("rejects decompression bombs and indirect object complexity explosions", async () => {
    const tightScanner = new PdfStructuralScanner({
      maxDecompressedBytes: 2048,
      maxIndirectObjects: 15,
      semaphore: new ScannerConcurrencySemaphore(2),
    });

    const bombPdf = await buildSyntheticFlateBombPdf(64 * 1024);
    const bombOutcome = await tightScanner.scan({
      buffer: bombPdf,
      paperId: "p1",
      paperFileId: "f-bomb",
    });
    expect(bombOutcome).toMatchObject({
      verdict: "REJECTED",
      reasonCode: "PDF_DECOMPRESSION_BOMB",
    });

    const doc = await PDFDocument.create();
    for (let i = 0; i < 20; i += 1) {
      doc.addPage([200, 200]);
    }
    const complexPdf = Buffer.from(await doc.save({ useObjectStreams: false }));
    const complexityOutcome = await tightScanner.scan({
      buffer: complexPdf,
      paperId: "p1",
      paperFileId: "f-complex",
    });
    expect(complexityOutcome).toMatchObject({
      verdict: "REJECTED",
      reasonCode: "PDF_COMPLEXITY_LIMIT",
    });
  }, 20_000);

  it("enforces worker timeout, calls worker.terminate(), and fails closed (INDETERMINATE, never CLEAN)", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "knowvia-scan-test-"));
    const hangWorker = path.join(tmpDir, "hang-worker.mjs");
    const crashWorker = path.join(tmpDir, "crash-worker.mjs");

    fs.writeFileSync(
      hangWorker,
      "setInterval(() => {}, 1000);\n",
      "utf8",
    );
    fs.writeFileSync(
      crashWorker,
      "throw new Error('Synthetic scanner crash');\n",
      "utf8",
    );

    let terminatedCount = 0;
    const validPdf = await buildSyntheticCleanPdf(false);

    try {
      const timeoutScanner = new PdfStructuralScanner({
        timeoutMs: 150,
        workerScriptPath: hangWorker,
        semaphore: new ScannerConcurrencySemaphore(1, {
          onWorkerTerminated: () => {
            terminatedCount += 1;
          },
        }),
        hooks: {
          onWorkerTerminated: () => {
            terminatedCount += 1;
          },
        },
      });

      const timeoutRes = await timeoutScanner.scan({
        buffer: validPdf,
        paperId: "p1",
        paperFileId: "f-timeout",
      });
      expect(timeoutRes).toMatchObject({
        verdict: "INDETERMINATE",
        reasonCode: "SCANNER_TIMEOUT",
      });
      expect(terminatedCount).toBeGreaterThanOrEqual(1);

      const crashScanner = new PdfStructuralScanner({
        timeoutMs: 2000,
        workerScriptPath: crashWorker,
        semaphore: new ScannerConcurrencySemaphore(1),
      });
      const crashRes = await crashScanner.scan({
        buffer: validPdf,
        paperId: "p1",
        paperFileId: "f-crash",
      });
      expect(crashRes).toMatchObject({
        verdict: "INDETERMINATE",
        reasonCode: "SCANNER_CRASHED",
      });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
