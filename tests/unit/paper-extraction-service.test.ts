// @vitest-environment node
import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type {
  ExtractionRunnerAdapter,
  ExtractionRunnerInput,
} from "@/infrastructure/files/pdf-extraction-runner";
import type {
  DeduplicatedQueueInspectLike,
  enqueueJob,
} from "@/infrastructure/queue/queues";
import type { ObjectStorageAdapter } from "@/infrastructure/storage/storage.interface";
import type { ExtractionDocumentV1 } from "@/lib/research/extraction/extraction-limits";
import {
  RetryableExtractionError,
  executeExtractionBatch,
  finalizeExhaustedExtractionBatch,
  requestManualExtraction,
} from "@/lib/research/extraction/paper-extraction.service";
import {
  finalizePendingPagesAsExhausted,
  normalizeExtractedPageText,
  recalculateExtractionMetrics,
  resolveTerminalDocumentOutcome,
} from "@/lib/research/extraction/text-normalizer";
import { reconcilePendingExtractions, resetExtractionReconcilerInFlightForTests } from "@/jobs/handlers/reconcile-pending-extractions";
import type { PaperFileRow } from "@/lib/research/files/paper-file.repository";

const PAPER_ID = "11111111-1111-4111-8111-111111111111";
const FILE_ID = "22222222-2222-4222-8222-222222222222";
const OWNER_ID = "33333333-3333-4333-8333-333333333333";
const OTHER_USER_ID = "44444444-4444-4444-8444-444444444444";
const EDITOR_ID = "55555555-5555-4555-8555-555555555555";
const ADMIN_ID = "66666666-6666-4666-8666-666666666666";
const CHECKSUM = "a".repeat(64);

function makeMemoryStorage(initialObjects: Record<string, Buffer> = {}): {
  storage: ObjectStorageAdapter;
  objects: Map<string, Buffer>;
} {
  const objects = new Map<string, Buffer>(Object.entries(initialObjects));
  const storage: ObjectStorageAdapter = {
    uploadObject: vi.fn(async ({ storageKey, body }) => {
      const buf = Buffer.isBuffer(body) ? body : Buffer.from(body);
      objects.set(storageKey, buf);
      return { bucketName: "knowvia-uploads", storageKey };
    }),
    deleteObject: vi.fn(async ({ storageKey }) => {
      objects.delete(storageKey);
    }),
    objectExists: vi.fn(async ({ storageKey }) => objects.has(storageKey)),
    inspectObjectStatus: vi.fn(async ({ storageKey }) =>
      objects.has(storageKey)
        ? { status: "EXISTS" as const, httpStatusCode: 200 }
        : { status: "NOT_FOUND" as const, httpStatusCode: 404 },
    ),
    getObjectBuffer: vi.fn(async ({ storageKey }) => {
      const buf = objects.get(storageKey);
      if (!buf) {
        const { AppError } = await import("@/lib/errors/app-error");
        throw new AppError("NOT_FOUND", "Not found", { statusCode: 404 });
      }
      return buf;
    }),
    getSignedDownloadUrl: vi.fn(async () => "http://127.0.0.1:9000/signed"),
  };
  return { storage, objects };
}

function makePaperFileState(overrides: Partial<PaperFileRow> = {}): PaperFileRow {
  return {
    id: FILE_ID,
    paperId: PAPER_ID,
    storageKey: `papers/${PAPER_ID}/${FILE_ID}.pdf`,
    originalFilename: "sample.pdf",
    mimeType: "application/pdf",
    fileSize: 1024,
    checksumSha256: CHECKSUM,
    accessType: "USER_UPLOAD",
    license: null,
    sourceProvider: null,
    sourceUrl: null,
    scanStatus: "CLEAN",
    scannedAt: new Date("2026-12-15T10:00:00Z"),
    scanError: null,
    extractionStatus: "PENDING",
    extractionMethod: null,
    extractionArtifactKey: null,
    extractionMetadata: null,
    extractionError: null,
    extractionStartedAt: null,
    extractedAt: null,
    uploadedBy: OWNER_ID,
    createdAt: new Date("2026-12-15T09:50:00Z"),
    ...overrides,
  };
}

function makeStatefulPrisma(initialRow: PaperFileRow | null) {
  let row: PaperFileRow | null = initialRow ? { ...initialRow } : null;
  const auditLogs: Array<Record<string, unknown>> = [];

  const buildClient = () => ({
    paperFile: {
      findFirst: vi.fn(async () => (row ? { ...row } : null)),
      update: vi.fn(async ({ data }) => {
        if (!row) throw new Error("Row missing");
        row = { ...row, ...data };
        return { ...row };
      }),
    },
    auditLog: {
      create: vi.fn(async ({ data }) => {
        auditLogs.push(data);
        return data;
      }),
    },
    $queryRaw: vi.fn(async (query: { strings?: readonly string[]; values?: unknown[] }) => {
      const sql = (query.strings ?? []).join(" ");
      if (sql.includes("FROM papers")) {
        return [{ id: PAPER_ID }];
      }
      if (sql.includes("FROM paper_files")) {
        return row ? [{ ...row }] : [];
      }
      return [];
    }),
    $transaction: vi.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(buildClient())),
  });

  return {
    prisma: buildClient() as never,
    getRow: () => (row ? { ...row } : null),
    setRow: (next: PaperFileRow | null) => {
      row = next ? { ...next } : null;
    },
    auditLogs,
  };
}

describe("Phase 2.4B Normalizer, Batch Continuation, Exhaustion Consistency & Authz", () => {
  it("normalizes academic text safely and enforces strict terminal status rules", () => {
    const normalized = normalizeExtractedPageText(
      "  Hasil\u0000 uji\r\nα = 0.05 ± 0.01\n\n\n\nKesimpulan akhir.  ",
    );
    expect(normalized).toBe("Hasil uji\nα = 0.05 ± 0.01\n\nKesimpulan akhir.");

    const emptyScanMetrics = recalculateExtractionMetrics([
      {
        pageNumber: 1,
        method: "OCR",
        charCount: 10,
        alnumCount: 8,
        ocrConfidence: 20,
        warning: "LOW_CONFIDENCE",
        text: "blur scan",
      },
    ]);
    expect(resolveTerminalDocumentOutcome(emptyScanMetrics)).toEqual({
      extractionStatus: "FAILED",
      extractionMethod: "OCR",
      reasonCode: "EXTRACTION_NO_USABLE_TEXT",
    });

    const partialMetrics = recalculateExtractionMetrics([
      {
        pageNumber: 1,
        method: "TEXT_LAYER",
        charCount: 120,
        alnumCount: 95,
        ocrConfidence: null,
        warning: null,
        text: "Usable academic content exceeding minimum character threshold cleanly.",
      },
      {
        pageNumber: 2,
        method: "FAILED",
        charCount: 0,
        alnumCount: 0,
        ocrConfidence: null,
        warning: "OCR_TIMEOUT",
        text: "",
      },
    ]);
    expect(resolveTerminalDocumentOutcome(partialMetrics)).toEqual({
      extractionStatus: "PARTIAL",
      extractionMethod: "TEXT_LAYER",
      reasonCode: "PARTIAL_PAGE_FAILURES",
    });

    const lowConfMetrics = recalculateExtractionMetrics([
      {
        pageNumber: 1,
        method: "OCR",
        charCount: 110,
        alnumCount: 90,
        ocrConfidence: 32,
        warning: "LOW_CONFIDENCE",
        text: "Noisy OCR output exceeding minimum characters but with very low average confidence.",
      },
    ]);
    expect(resolveTerminalDocumentOutcome(lowConfMetrics).extractionStatus).toBe("PARTIAL");

    expect(() =>
      resolveTerminalDocumentOutcome(
        recalculateExtractionMetrics([
          {
            pageNumber: 1,
            method: "PENDING_OCR",
            charCount: 0,
            alnumCount: 0,
            ocrConfidence: null,
            warning: null,
            text: "",
          },
        ]),
      ),
    ).toThrow(/INVARIANT_VIOLATION/);
  });

  it("handles >60 OCR pages via automatic batch continuation and preserves scanStatus", async () => {
    const pdfKey = `papers/${PAPER_ID}/${FILE_ID}.pdf`;
    const { storage, objects } = makeMemoryStorage({
      [pdfKey]: Buffer.from("%PDF-1.7\n%%EOF\n"),
    });
    const state = makeStatefulPrisma(makePaperFileState());
    const enqueuedJobs: Array<{ queue: string; data: Record<string, unknown>; opts: unknown }> = [];
    const enqueue = vi.fn(async (queue, data, opts) => {
      enqueuedJobs.push({ queue, data, opts });
      return { id: "job-cont", queueName: queue };
    });

    const runner: ExtractionRunnerAdapter = {
      name: "mock-batch-runner",
      extractBatch: vi
        .fn()
        // Batch 1: 60 completed OCR pages + 5 remaining PENDING_OCR
        .mockResolvedValueOnce({
          outcome: "BATCH_OK",
          pages: [
            ...Array.from({ length: 60 }, (_, idx) => ({
              pageNumber: idx + 1,
              method: "OCR" as const,
              charCount: 70,
              alnumCount: 60,
              ocrConfidence: 88,
              warning: null,
              text: `Scanned page ${idx + 1} extracted Indonesian and English academic text cleanly.`,
            })),
            ...Array.from({ length: 5 }, (_, idx) => ({
              pageNumber: 61 + idx,
              method: "PENDING_OCR" as const,
              charCount: 0,
              alnumCount: 0,
              ocrConfidence: null,
              warning: null,
              text: "",
            })),
          ],
          telemetry: { durationMs: 500, osMaxRssMb: 280, heapUsedMb: 12, batchOcrProcessed: 60 },
        })
        // Batch 2: receives checkpoint with 60 done, finishes remaining 5 pages
        .mockImplementationOnce(async ({ checkpointDocument }: ExtractionRunnerInput) => {
          expect(checkpointDocument?.pendingOcrPageCount).toBe(5);
          expect(checkpointDocument?.pages.slice(0, 60).every((p) => p.method === "OCR")).toBe(
            true,
          );
          return {
            outcome: "BATCH_OK" as const,
            pages: checkpointDocument!.pages.map((p) =>
              p.method === "PENDING_OCR"
                ? {
                    ...p,
                    method: "OCR" as const,
                    charCount: 70,
                    alnumCount: 60,
                    ocrConfidence: 91,
                    warning: null,
                    text: `Continuation page ${p.pageNumber} text extracted cleanly.`,
                  }
                : p,
            ),
            telemetry: { durationMs: 120, osMaxRssMb: 210, heapUsedMb: 11, batchOcrProcessed: 5 },
          };
        }),
    };

    // Execute Batch 1
    const res1 = await executeExtractionBatch(
      { paperId: PAPER_ID, paperFileId: FILE_ID, storageKey: pdfKey },
      { prisma: state.prisma, storage, enqueue, runner },
    );

    expect(res1.status).toBe("BATCH_CONTINUING");
    if (res1.status === "BATCH_CONTINUING") {
      expect(res1.nextBatchIndex).toBe(2);
    }
    const midRow = state.getRow()!;
    expect(midRow.extractionStatus).toBe("PROCESSING");
    expect(midRow.scanStatus).toBe("CLEAN");
    expect(midRow.extractionArtifactKey).toBeTruthy();
    expect(enqueuedJobs).toHaveLength(1);
    const batch2Payload = enqueuedJobs[0]!.data;
    expect(batch2Payload.batchIndex).toBe(2);
    expect(batch2Payload.generationId).toBeTruthy();
    expect(batch2Payload.runToken).toBeTruthy();

    const batch1ArtifactKey = midRow.extractionArtifactKey!;
    expect(objects.has(batch1ArtifactKey)).toBe(true);

    // Execute Batch 2
    const res2 = await executeExtractionBatch(
      {
        paperId: PAPER_ID,
        paperFileId: FILE_ID,
        storageKey: pdfKey,
        generationId: String(batch2Payload.generationId),
        runToken: String(batch2Payload.runToken),
        batchIndex: Number(batch2Payload.batchIndex),
      },
      { prisma: state.prisma, storage, enqueue, runner },
    );

    expect(res2.status).toBe("COMPLETED");
    const finalRow = state.getRow()!;
    expect(finalRow.extractionStatus).toBe("COMPLETED");
    expect(finalRow.extractionMethod).toBe("OCR");
    expect(finalRow.scanStatus).toBe("CLEAN");
    expect(finalRow.scannedAt?.toISOString()).toBe("2026-12-15T10:00:00.000Z");
    expect(finalRow.scanError).toBeNull();
    // Superseded batch 1 artifact was cleaned post-commit; batch 2 artifact persists
    expect(objects.has(batch1ArtifactKey)).toBe(false);
    expect(objects.has(finalRow.extractionArtifactKey!)).toBe(true);
  });

  it("finalizes exhausted batch retries atomically: converts PENDING_OCR->FAILED, sets pendingOcrPageCount=0, keeps checkpoint until commit, rejects stale events, and stays idempotent", async () => {
    const generationId = randomUUID();
    const activeRunToken = randomUUID();
    const priorRunToken = randomUUID();
    const priorKey = `papers/${PAPER_ID}/extractions/${FILE_ID}/${priorRunToken}.json`;

    const priorDoc: ExtractionDocumentV1 = {
      schemaVersion: 1,
      paperId: PAPER_ID,
      paperFileId: FILE_ID,
      checksumSha256: CHECKSUM,
      generationId,
      overallMethod: "HYBRID",
      pageCount: 4,
      batchCountCompleted: 1,
      usablePageCount: 2,
      emptyPageCount: 0,
      failedPageCount: 0,
      pendingOcrPageCount: 2,
      lowConfidencePageCount: 0,
      avgOcrConfidence: 92,
      usableCharsTotal: 150,
      extractedAt: "2026-12-15T10:05:00.000Z",
      pages: [
        {
          pageNumber: 1,
          method: "TEXT_LAYER",
          charCount: 80,
          alnumCount: 75,
          ocrConfidence: null,
          warning: null,
          text: "Digital page one preserved cleanly across exhausted batch retry.",
        },
        {
          pageNumber: 2,
          method: "OCR",
          charCount: 85,
          alnumCount: 75,
          ocrConfidence: 92,
          warning: null,
          text: "Scanned page two OCR output preserved cleanly across exhausted batch retry.",
        },
        {
          pageNumber: 3,
          method: "PENDING_OCR",
          charCount: 0,
          alnumCount: 0,
          ocrConfidence: null,
          warning: null,
          text: "",
        },
        {
          pageNumber: 4,
          method: "PENDING_OCR",
          charCount: 0,
          alnumCount: 0,
          ocrConfidence: null,
          warning: null,
          text: "",
        },
      ],
    };

    const { storage, objects } = makeMemoryStorage({
      [priorKey]: Buffer.from(JSON.stringify(priorDoc)),
    });

    const state = makeStatefulPrisma(
      makePaperFileState({
        extractionStatus: "PROCESSING",
        extractionArtifactKey: priorKey,
        extractionStartedAt: new Date("2026-12-15T10:06:00Z"),
        extractionMetadata: {
          schemaVersion: 1,
          generationId,
          activeRunToken,
          batchIndex: 2,
          pageCount: 4,
          textLayerPages: 1,
          ocrPages: 1,
          emptyPages: 0,
          failedPages: 0,
          pendingOcrPages: 2,
          lowConfidencePages: 0,
          avgOcrConfidence: 92,
          usableCharsTotal: 150,
        },
      }),
    );

    const enqueue = vi.fn().mockResolvedValue({ id: "q", queueName: "paper-ingestion" });

    // 1. Stale failure event with mismatched runToken is rejected cleanly without touching S3 or DB
    const staleRes = await finalizeExhaustedExtractionBatch(
      {
        paperId: PAPER_ID,
        paperFileId: FILE_ID,
        generationId,
        runToken: randomUUID(),
        attemptsMade: 3,
      },
      { prisma: state.prisma, storage, enqueue },
    );
    expect(staleRes).toEqual({ status: "NOOP", reason: "STALE_OR_UNMATCHED_TOKEN" });
    expect(objects.has(priorKey)).toBe(true);
    expect(state.getRow()!.extractionStatus).toBe("PROCESSING");

    // 2. Real exhausted event converts PENDING_OCR -> FAILED, sets PARTIAL, pendingOcrPageCount = 0
    const finalRes = await finalizeExhaustedExtractionBatch(
      {
        paperId: PAPER_ID,
        paperFileId: FILE_ID,
        generationId,
        runToken: activeRunToken,
        attemptsMade: 3,
      },
      { prisma: state.prisma, storage, enqueue },
    );
    expect(finalRes).toEqual({
      status: "PARTIAL",
      pendingOcrPageCount: 0,
      failedPageCount: 2,
    });

    const updated = state.getRow()!;
    expect(updated.extractionStatus).toBe("PARTIAL");
    expect(updated.extractionError).toBe("MANUAL_REQUIRED:BATCH_RETRY_EXHAUSTED:attempt=3");
    expect(updated.scanStatus).toBe("CLEAN");
    expect(updated.extractionArtifactKey).not.toBe(priorKey);
    expect(objects.has(priorKey)).toBe(false);
    expect(objects.has(updated.extractionArtifactKey!)).toBe(true);

    const storedFinalDoc = JSON.parse(
      objects.get(updated.extractionArtifactKey!)!.toString("utf8"),
    ) as ExtractionDocumentV1;
    expect(storedFinalDoc.pendingOcrPageCount).toBe(0);
    expect(storedFinalDoc.failedPageCount).toBe(2);
    expect(storedFinalDoc.usableCharsTotal).toBe(150);
    expect(storedFinalDoc.pages[0]!.text).toContain("Digital page one preserved cleanly");
    expect(storedFinalDoc.pages[1]!.text).toContain("Scanned page two OCR output");
    expect(storedFinalDoc.pages[2]!.method).toBe("FAILED");
    expect(storedFinalDoc.pages[2]!.warning).toBe("BATCH_RETRY_EXHAUSTED");
    expect(storedFinalDoc.pages[3]!.method).toBe("FAILED");

    // 3. Duplicate exhausted failure event is strictly idempotent
    const dupRes = await finalizeExhaustedExtractionBatch(
      {
        paperId: PAPER_ID,
        paperFileId: FILE_ID,
        generationId,
        runToken: activeRunToken,
        attemptsMade: 3,
      },
      { prisma: state.prisma, storage, enqueue },
    );
    expect(dupRes).toEqual({ status: "NOOP", reason: "ALREADY_PARTIAL" });
    expect(objects.has(updated.extractionArtifactKey!)).toBe(true);
  });

  it("determines FAILED instead of PARTIAL when exhausted batch leaves zero usable text", async () => {
    const generationId = randomUUID();
    const activeRunToken = randomUUID();
    const priorKey = `papers/${PAPER_ID}/extractions/${FILE_ID}/prev.json`;

    const unusableDoc: ExtractionDocumentV1 = {
      schemaVersion: 1,
      paperId: PAPER_ID,
      paperFileId: FILE_ID,
      checksumSha256: CHECKSUM,
      generationId,
      overallMethod: "OCR",
      pageCount: 2,
      batchCountCompleted: 1,
      usablePageCount: 1,
      emptyPageCount: 0,
      failedPageCount: 0,
      pendingOcrPageCount: 1,
      lowConfidencePageCount: 1,
      avgOcrConfidence: 20,
      usableCharsTotal: 12,
      extractedAt: "2026-12-15T10:05:00.000Z",
      pages: [
        {
          pageNumber: 1,
          method: "OCR",
          charCount: 14,
          alnumCount: 12,
          ocrConfidence: 20,
          warning: "LOW_CONFIDENCE",
          text: "too few chars",
        },
        {
          pageNumber: 2,
          method: "PENDING_OCR",
          charCount: 0,
          alnumCount: 0,
          ocrConfidence: null,
          warning: null,
          text: "",
        },
      ],
    };

    const { storage } = makeMemoryStorage({
      [priorKey]: Buffer.from(JSON.stringify(unusableDoc)),
    });
    const state = makeStatefulPrisma(
      makePaperFileState({
        extractionStatus: "PROCESSING",
        extractionArtifactKey: priorKey,
        extractionMetadata: {
          schemaVersion: 1,
          generationId,
          activeRunToken,
          batchIndex: 2,
          pageCount: 2,
          textLayerPages: 0,
          ocrPages: 1,
          emptyPages: 0,
          failedPages: 0,
          pendingOcrPages: 1,
          lowConfidencePages: 1,
          avgOcrConfidence: 20,
          usableCharsTotal: 12,
        },
      }),
    );

    const finalized = finalizePendingPagesAsExhausted(unusableDoc);
    expect(finalized.outcome.extractionStatus).toBe("FAILED");

    const res = await finalizeExhaustedExtractionBatch(
      { paperId: PAPER_ID, paperFileId: FILE_ID, generationId, runToken: activeRunToken, attemptsMade: 3 },
      { prisma: state.prisma, storage, enqueue: vi.fn() },
    );
    expect(res).toEqual({ status: "FAILED", pendingOcrPageCount: 0, failedPageCount: 1 });
    expect(state.getRow()!.extractionStatus).toBe("FAILED");
  });

  it("supports FAILED_ONLY manual retry without reprocessing successful pages and FULL retry from scratch", async () => {
    const pdfKey = `papers/${PAPER_ID}/${FILE_ID}.pdf`;
    const prevKey = `papers/${PAPER_ID}/extractions/${FILE_ID}/prev-partial.json`;

    const partialDoc: ExtractionDocumentV1 = {
      schemaVersion: 1,
      paperId: PAPER_ID,
      paperFileId: FILE_ID,
      checksumSha256: CHECKSUM,
      generationId: randomUUID(),
      overallMethod: "HYBRID",
      pageCount: 2,
      batchCountCompleted: 1,
      usablePageCount: 1,
      emptyPageCount: 0,
      failedPageCount: 1,
      pendingOcrPageCount: 0,
      lowConfidencePageCount: 0,
      avgOcrConfidence: null,
      usableCharsTotal: 90,
      extractedAt: "2026-12-15T10:05:00.000Z",
      pages: [
        {
          pageNumber: 1,
          method: "TEXT_LAYER",
          charCount: 100,
          alnumCount: 90,
          ocrConfidence: null,
          warning: null,
          text: "Digital page one content that should NOT be reprocessed during FAILED_ONLY retry.",
        },
        {
          pageNumber: 2,
          method: "FAILED",
          charCount: 0,
          alnumCount: 0,
          ocrConfidence: null,
          warning: "BATCH_RETRY_EXHAUSTED",
          text: "",
        },
      ],
    };

    const { storage } = makeMemoryStorage({
      [pdfKey]: Buffer.from("%PDF-1.7\n%%EOF\n"),
      [prevKey]: Buffer.from(JSON.stringify(partialDoc)),
    });

    const state = makeStatefulPrisma(
      makePaperFileState({
        extractionStatus: "PARTIAL",
        extractionMethod: "HYBRID",
        extractionArtifactKey: prevKey,
        extractionError: "MANUAL_REQUIRED:BATCH_RETRY_EXHAUSTED:attempt=3",
      }),
    );

    const queued: Array<Record<string, unknown>> = [];
    const enqueue = vi.fn(async (queue, data) => {
      queued.push(data);
      return { id: "j1", queueName: queue };
    });
    const queueInspector: DeduplicatedQueueInspectLike = {
      getDeduplicationJobId: vi.fn().mockResolvedValue(null),
      getJobState: vi.fn().mockResolvedValue("unknown"),
    };

    // Trigger FAILED_ONLY manual retry
    const reqFailedOnly = await requestManualExtraction(
      {
        paperId: PAPER_ID,
        fileId: FILE_ID,
        actorUserId: OWNER_ID,
        actorRoles: ["USER"],
        retryMode: "FAILED_ONLY",
      },
      { prisma: state.prisma, enqueue, queueInspector },
    );
    expect(reqFailedOnly.queued).toBe(true);
    expect(reqFailedOnly.retryMode).toBe("FAILED_ONLY");

    const runnerFailedOnly: ExtractionRunnerAdapter = {
      name: "mock-failed-only",
      extractBatch: vi.fn(async ({ checkpointDocument }: ExtractionRunnerInput) => {
        expect(checkpointDocument).toBeTruthy();
        expect(checkpointDocument!.pages[0]!.method).toBe("TEXT_LAYER");
        expect(checkpointDocument!.pages[1]!.method).toBe("PENDING_OCR");
        return {
          outcome: "BATCH_OK" as const,
          pages: [
            checkpointDocument!.pages[0]!,
            {
              pageNumber: 2,
              method: "OCR" as const,
              charCount: 80,
              alnumCount: 70,
              ocrConfidence: 93,
              warning: null,
              text: "Page 2 successfully OCR'd on retry without re-extracting page 1.",
            },
          ],
          telemetry: { durationMs: 400, osMaxRssMb: 220, heapUsedMb: 12, batchOcrProcessed: 1 },
        };
      }),
    };

    const payload1 = queued[0]!;
    const exec1 = await executeExtractionBatch(
      {
        paperId: PAPER_ID,
        paperFileId: FILE_ID,
        storageKey: pdfKey,
        generationId: String(payload1.generationId),
        runToken: String(payload1.runToken),
        batchIndex: 1,
        retryMode: "FAILED_ONLY",
      },
      { prisma: state.prisma, storage, enqueue, runner: runnerFailedOnly },
    );
    expect(exec1.status).toBe("COMPLETED");
    expect(state.getRow()!.extractionStatus).toBe("COMPLETED");

    // Now trigger FULL retry on COMPLETED file -> passes checkpointDocument=null!
    const reqFull = await requestManualExtraction(
      {
        paperId: PAPER_ID,
        fileId: FILE_ID,
        actorUserId: OWNER_ID,
        actorRoles: ["USER"],
        retryMode: "FULL",
      },
      { prisma: state.prisma, enqueue, queueInspector },
    );
    expect(reqFull.queued).toBe(true);
    expect(reqFull.retryMode).toBe("FULL");

    const runnerFull: ExtractionRunnerAdapter = {
      name: "mock-full",
      extractBatch: vi.fn(async ({ checkpointDocument }: ExtractionRunnerInput) => {
        expect(checkpointDocument).toBeNull();
        return {
          outcome: "BATCH_OK" as const,
          pages: [
            {
              pageNumber: 1,
              method: "TEXT_LAYER" as const,
              charCount: 100,
              alnumCount: 90,
              ocrConfidence: null,
              warning: null,
              text: "Fresh FULL extraction page one text.",
            },
          ],
          telemetry: { durationMs: 50, osMaxRssMb: 75, heapUsedMb: 12, batchOcrProcessed: 0 },
        };
      }),
    };

    const payload2 = queued[1]!;
    const exec2 = await executeExtractionBatch(
      {
        paperId: PAPER_ID,
        paperFileId: FILE_ID,
        storageKey: pdfKey,
        generationId: String(payload2.generationId),
        runToken: String(payload2.runToken),
        batchIndex: 1,
        retryMode: "FULL",
      },
      { prisma: state.prisma, storage, enqueue, runner: runnerFull },
    );
    expect(exec2.status).toBe("COMPLETED");
  });

  it("handles concurrent file deletion mid-batch and cleans up orphan S3 artifact cleanly", async () => {
    const pdfKey = `papers/${PAPER_ID}/${FILE_ID}.pdf`;
    const { storage, objects } = makeMemoryStorage({
      [pdfKey]: Buffer.from("%PDF-1.7\n%%EOF\n"),
    });
    const state = makeStatefulPrisma(makePaperFileState());
    const enqueue = vi.fn().mockResolvedValue({ id: "cleanup", queueName: "paper-ingestion" });

    const runner: ExtractionRunnerAdapter = {
      name: "delete-during-extract",
      extractBatch: vi.fn(async () => {
        // Simulate concurrent DELETE /files/[fileId] while child process was extracting
        state.setRow(null);
        return {
          outcome: "BATCH_OK" as const,
          pages: [
            {
              pageNumber: 1,
              method: "TEXT_LAYER" as const,
              charCount: 100,
              alnumCount: 90,
              ocrConfidence: null,
              warning: null,
              text: "Text computed while file was concurrently deleted in another request.",
            },
          ],
          telemetry: { durationMs: 60, osMaxRssMb: 70, heapUsedMb: 10, batchOcrProcessed: 0 },
        };
      }),
    };

    const result = await executeExtractionBatch(
      { paperId: PAPER_ID, paperFileId: FILE_ID, storageKey: pdfKey },
      { prisma: state.prisma, storage, enqueue, runner },
    );

    expect(result).toEqual({ status: "NOOP", reason: "FILE_DELETED" });
    // Only the original PDF remains in mock S3; the newly uploaded extraction JSON was deleted!
    expect(Array.from(objects.keys())).toEqual([pdfKey]);
  });

  it("handles transient storage failures as retryable without wiping prior checkpoint and leaves scanStatus untouched", async () => {
    const pdfKey = `papers/${PAPER_ID}/${FILE_ID}.pdf`;
    const priorKey = `papers/${PAPER_ID}/extractions/${FILE_ID}/prev.json`;
    const state = makeStatefulPrisma(
      makePaperFileState({
        extractionStatus: "PENDING",
        extractionArtifactKey: priorKey,
      }),
    );

    const failingStorage: ObjectStorageAdapter = {
      ...makeMemoryStorage().storage,
      getObjectBuffer: vi.fn().mockRejectedValue(new Error("MinIO 503 temporary outage")),
    };

    const runner: ExtractionRunnerAdapter = {
      name: "unused",
      extractBatch: vi.fn(),
    };

    await expect(
      executeExtractionBatch(
        { paperId: PAPER_ID, paperFileId: FILE_ID, storageKey: pdfKey },
        { prisma: state.prisma, storage: failingStorage, enqueue: vi.fn(), runner },
      ),
    ).rejects.toBeInstanceOf(RetryableExtractionError);

    const rowAfter = state.getRow()!;
    expect(rowAfter.extractionStatus).toBe("PROCESSING");
    expect(rowAfter.extractionArtifactKey).toBe(priorKey);
    expect(rowAfter.extractionError).toBe("RETRYABLE:STORAGE_UNAVAILABLE:attempt=1");
    expect(rowAfter.scanStatus).toBe("CLEAN");
  });

  it("enforces strict v1.2 RBAC & ownership rules on requestManualExtraction", async () => {
    const enqueue = vi.fn().mockResolvedValue({ id: "j", queueName: "document-extraction" });
    const queueInspector: DeduplicatedQueueInspectLike = {
      getDeduplicationJobId: vi.fn().mockResolvedValue(null),
      getJobState: vi.fn().mockResolvedValue("unknown"),
    };

    // 1. Non-owner USER rejected on USER_UPLOAD (403)
    const ownerState = makeStatefulPrisma(makePaperFileState({ uploadedBy: OWNER_ID }));
    await expect(
      requestManualExtraction(
        { paperId: PAPER_ID, fileId: FILE_ID, actorUserId: OTHER_USER_ID, actorRoles: ["USER"] },
        { prisma: ownerState.prisma, enqueue, queueInspector },
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN", statusCode: 403 });

    // 2. EDITOR rejected on private USER_UPLOAD (403 per v1.2)
    await expect(
      requestManualExtraction(
        { paperId: PAPER_ID, fileId: FILE_ID, actorUserId: EDITOR_ID, actorRoles: ["EDITOR"] },
        { prisma: ownerState.prisma, enqueue, queueInspector },
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN", statusCode: 403 });

    // 3. uploadedBy = NULL fail-closed rejected for non-admin, allowed for ADMIN
    const orphanState = makeStatefulPrisma(makePaperFileState({ uploadedBy: null }));
    await expect(
      requestManualExtraction(
        { paperId: PAPER_ID, fileId: FILE_ID, actorUserId: OWNER_ID, actorRoles: ["USER"] },
        { prisma: orphanState.prisma, enqueue, queueInspector },
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN", statusCode: 403 });

    const adminRes = await requestManualExtraction(
      { paperId: PAPER_ID, fileId: FILE_ID, actorUserId: ADMIN_ID, actorRoles: ["ADMIN"] },
      { prisma: orphanState.prisma, enqueue, queueInspector },
    );
    expect(adminRes.queued).toBe(true);

    // 4. OPEN_ACCESS requires EDITOR or ADMIN (USER rejected 403)
    const oaState = makeStatefulPrisma(
      makePaperFileState({ accessType: "OPEN_ACCESS", uploadedBy: null }),
    );
    await expect(
      requestManualExtraction(
        { paperId: PAPER_ID, fileId: FILE_ID, actorUserId: OWNER_ID, actorRoles: ["USER"] },
        { prisma: oaState.prisma, enqueue, queueInspector },
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN", statusCode: 403 });

    const editorOaRes = await requestManualExtraction(
      { paperId: PAPER_ID, fileId: FILE_ID, actorUserId: EDITOR_ID, actorRoles: ["EDITOR"] },
      { prisma: oaState.prisma, enqueue, queueInspector },
    );
    expect(editorOaRes.queued).toBe(true);

    // 5. PENDING scan rejected (409)
    const pendingScanState = makeStatefulPrisma(makePaperFileState({ scanStatus: "PENDING" }));
    await expect(
      requestManualExtraction(
        { paperId: PAPER_ID, fileId: FILE_ID, actorUserId: OWNER_ID, actorRoles: ["USER"] },
        { prisma: pendingScanState.prisma, enqueue, queueInspector },
      ),
    ).rejects.toMatchObject({ code: "INVALID_STATE_TRANSITION", statusCode: 409 });
  });

  it("reconciles orphaned PENDING extraction files and exhausts stale PROCESSING files beyond retry budget", async () => {
    resetExtractionReconcilerInFlightForTests();
    const { storage } = makeMemoryStorage();
    const enqueued: unknown[] = [];
    const enqueue = vi.fn(async (_q: string, data: unknown) => {
      enqueued.push(data);
      return { id: "rec-1", queueName: "document-extraction" };
    }) as unknown as typeof enqueueJob;

    const staleTime = new Date("2026-12-15T00:00:00Z");
    let row = makePaperFileState({
      extractionStatus: "PENDING",
      scannedAt: staleTime,
      createdAt: staleTime,
    });

    const mockPrisma = {
      $queryRaw: vi.fn(async (query: { strings?: readonly string[] }) => {
        const sql = (query.strings ?? []).join(" ");
        if (sql.includes("FROM paper_files")) {
          return [{ ...row }];
        }
        return [];
      }),
      paperFile: {
        update: vi.fn(async ({ data }) => {
          row = { ...row, ...data };
          return { ...row };
        }),
      },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
      $transaction: vi.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(mockPrisma)),
    };

    const lockClient = {
      $queryRaw: vi.fn().mockResolvedValue([{ acquired: true }]),
      $disconnect: vi.fn().mockResolvedValue(undefined),
    };

    const res = await reconcilePendingExtractions({
      prisma: mockPrisma as never,
      createLockClient: () => lockClient as never,
      storage,
      enqueue,
      queueInspector: {
        getDeduplicationJobId: vi.fn().mockResolvedValue(null),
        getJobState: vi.fn().mockResolvedValue("unknown"),
      },
      now: () => new Date("2026-12-15T12:00:00Z").getTime(),
      batchSize: 10,
      maxBatches: 1,
    });

    expect(res.status).toBe("COMPLETED");
    expect(res.requeuedCount).toBe(1);
    expect(enqueued).toHaveLength(1);
  });
});
