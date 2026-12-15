import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { PrismaClient } from "@prisma/client";
import { Queue, Worker } from "bullmq";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { normalizeLocalDatabaseUrl } from "@/infrastructure/database/prisma";
import {
  getBullMqConnectionOptions,
  QUEUE_NAMES,
} from "@/infrastructure/queue/queues";
import {
  buildPaperFileStorageKey,
  S3StorageAdapter,
} from "@/infrastructure/storage/s3-storage.adapter";
import {
  createDocumentExtractionHandler,
  handleTerminalExtractionFailure,
} from "@/jobs/handlers/document-extraction.handler";
import { createPaperIngestionHandler } from "@/jobs/handlers/paper-ingestion.handler";
import { hashPassword } from "@/lib/auth/password";
import {
  finalizeExhaustedExtractionBatch,
  readPaperFileExtractionArtifact,
  requestManualExtraction,
} from "@/lib/research/extraction/paper-extraction.service";
import { computeSha256Hex } from "@/lib/research/files/pdf-ingress-validator";
import {
  deletePaperFile,
  listPaperFilesForViewer,
  uploadUserPdfForPaper,
} from "@/lib/research/files/paper-file.service";

function loadLocalEnv(): void {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!process.env.DATABASE_URL && fs.existsSync(envPath)) {
    process.loadEnvFile(envPath);
  }
}

loadLocalEnv();

const RUN_ID = randomUUID().replace(/-/g, "").slice(0, 8);

function makeScannedPagePng(title: string, lines: string[]): Buffer {
  const canvas = createCanvas(1240, 1754);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, 1240, 1754);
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

function makeCompactOcrPng(text: string): Buffer {
  const canvas = createCanvas(460, 110);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, 460, 110);
  ctx.fillStyle = "#111111";
  ctx.font = "bold 26px sans-serif";
  ctx.fillText(text, 24, 65);
  return canvas.toBuffer("image/png");
}

async function makeDigitalPdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc
    .addPage([595, 842])
    .drawText(
      "Knowvia Integration Digital PDF Page 1: Penelitian ilmiah berbasis bukti.",
      { x: 50, y: 760, size: 12, font },
    );
  doc
    .addPage([595, 842])
    .drawText(
      "Knowvia Integration Digital PDF Page 2: Traceable methodology and statistics.",
      { x: 50, y: 760, size: 12, font },
    );
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

async function makeScannedBilingualPdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const img1 = await doc.embedPng(
    makeScannedPagePng("LAPORAN PENELITIAN TERBUKA", [
      "Literasi ilmiah membantu masyarakat menelusuri bukti nyata.",
      "Analisis statistik dan metodologi menjaga keakuratan kesimpulan.",
    ]),
  );
  doc.addPage([595, 842]).drawImage(img1, { x: 0, y: 0, width: 595, height: 842 });

  const img2 = await doc.embedPng(
    makeScannedPagePng("EVIDENCE DISCOVERY STUDY", [
      "Traceable citations link academic claims directly to source pages.",
      "Reproducible workflows preserve scientific knowledge provenance.",
    ]),
  );
  doc.addPage([595, 842]).drawImage(img2, { x: 0, y: 0, width: 595, height: 842 });
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

async function makeMixedPdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc
    .addPage([595, 842])
    .drawText(
      "Mixed PDF Page 1 Digital: Ringkasan eksekutif penelitian kuantitatif.",
      { x: 50, y: 760, size: 12, font },
    );
  const img2 = await doc.embedPng(
    makeScannedPagePng("MIXED SCANNED APPENDIX", [
      "Lampiran dua hanya berupa gambar pindaian berbahasa Indonesia.",
      "Optical character recognition preserves page two provenance.",
    ]),
  );
  doc.addPage([595, 842]).drawImage(img2, { x: 0, y: 0, width: 595, height: 842 });
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

async function make62PageScannedPdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const imgBuf = makeCompactOcrPng("Batch OCR Page Test Knowvia");
  const embedded = await doc.embedPng(imgBuf);
  for (let i = 0; i < 62; i += 1) {
    doc.addPage([460, 110]).drawImage(embedded, { x: 0, y: 0, width: 460, height: 110 });
  }
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

async function waitForFileExtraction(
  prisma: PrismaClient,
  fileId: string,
  targetStatuses: string[],
  timeoutMs = 90_000,
) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const row = await prisma.paperFile.findUnique({ where: { id: fileId } });
    if (row && targetStatuses.includes(row.extractionStatus)) {
      return row;
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  const latest = await prisma.paperFile.findUnique({ where: { id: fileId } });
  throw new Error(
    `Timed out waiting for PaperFile ${fileId} extraction status (${targetStatuses.join("/")}); latest=${latest?.extractionStatus} scan=${latest?.scanStatus} err=${latest?.extractionError}`,
  );
}

describe("Phase 2.4B Full-Text Extraction & OCR Live PostgreSQL/Redis/MinIO Integration", () => {
  let prisma: PrismaClient;
  const storage = new S3StorageAdapter();
  const createdPaperIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdStorageKeys: string[] = [];

  beforeAll(async () => {
    prisma = new PrismaClient({
      datasourceUrl: normalizeLocalDatabaseUrl(process.env.DATABASE_URL!),
    });
    await prisma.$connect();
  });

  afterAll(async () => {
    for (const key of createdStorageKeys) {
      await storage.deleteObject({ bucket: "uploads", storageKey: key }).catch(() => undefined);
    }
    if (createdPaperIds.length > 0) {
      const files = await prisma.paperFile.findMany({
        where: { paperId: { in: createdPaperIds } },
        select: { storageKey: true, extractionArtifactKey: true },
      });
      for (const f of files) {
        await storage.deleteObject({ bucket: "uploads", storageKey: f.storageKey }).catch(() => undefined);
        if (f.extractionArtifactKey) {
          await storage
            .deleteObject({ bucket: "uploads", storageKey: f.extractionArtifactKey })
            .catch(() => undefined);
        }
      }
      await prisma.paperFile.deleteMany({ where: { paperId: { in: createdPaperIds } } });
      await prisma.paper.deleteMany({ where: { id: { in: createdPaperIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.auditLog.deleteMany({ where: { actorUserId: { in: createdUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await prisma.$disconnect();
  });

  it("extracts Digital, Bilingual Scanned OCR, and Mixed PDFs automatically after CLEAN scan and cleans up artifacts on delete", async () => {
    const connection = getBullMqConnectionOptions();
    const userRole = await prisma.role.findUniqueOrThrow({ where: { name: "USER" } });
    const owner = await prisma.user.create({
      data: {
        email: `p24b-owner-${RUN_ID}@example.test`,
        name: "Phase 2.4B Integration User",
        passwordHash: await hashPassword("Passw0rd!Test24B"),
        userRoles: { create: [{ roleId: userRole.id }] },
      },
    });
    createdUserIds.push(owner.id);

    const paper = await prisma.paper.create({
      data: {
        title: `Phase 2.4B Extraction Live Test ${RUN_ID}`,
        publicationYear: 2026,
      },
    });
    createdPaperIds.push(paper.id);

    const ingestionWorker = new Worker(
      QUEUE_NAMES.PAPER_INGESTION,
      createPaperIngestionHandler({ prisma, storage }),
      { connection, concurrency: 2 },
    );
    const extractionWorker = new Worker(
      QUEUE_NAMES.DOCUMENT_EXTRACTION,
      createDocumentExtractionHandler({ prisma, storage }),
      { connection, concurrency: 2 },
    );

    try {
      // 1. Digital PDF
      const digitalUpload = await uploadUserPdfForPaper(
        {
          paperId: paper.id,
          userId: owner.id,
          rightsAttested: true,
          buffer: await makeDigitalPdf(),
          originalFilename: "digital.pdf",
        },
        { prisma, storage },
      );
      createdStorageKeys.push(
        buildPaperFileStorageKey(paper.id, digitalUpload.file.id),
      );

      const digitalDone = await waitForFileExtraction(
        prisma,
        digitalUpload.file.id,
        ["COMPLETED", "PARTIAL", "FAILED"],
      );
      expect(digitalDone.scanStatus).toBe("CLEAN");
      expect(digitalDone.extractionStatus).toBe("COMPLETED");
      expect(digitalDone.extractionMethod).toBe("TEXT_LAYER");
      const digitalArtifact = await readPaperFileExtractionArtifact(
        {
          paperId: paper.id,
          fileId: digitalUpload.file.id,
          viewerUserId: owner.id,
          viewerRoles: ["USER"],
        },
        { prisma, storage },
      );
      expect(digitalArtifact.document.pages).toHaveLength(2);
      expect(digitalArtifact.document.pages[0]?.text).toContain("Penelitian ilmiah");
      expect(digitalArtifact.document.pages[1]?.pageNumber).toBe(2);

      // 2. Bilingual Scanned PDF (ID + EN offline OCR)
      const scannedUpload = await uploadUserPdfForPaper(
        {
          paperId: paper.id,
          userId: owner.id,
          rightsAttested: true,
          buffer: await makeScannedBilingualPdf(),
          originalFilename: "scanned-id-en.pdf",
        },
        { prisma, storage },
      );
      createdStorageKeys.push(
        buildPaperFileStorageKey(paper.id, scannedUpload.file.id),
      );

      const scannedDone = await waitForFileExtraction(
        prisma,
        scannedUpload.file.id,
        ["COMPLETED", "PARTIAL", "FAILED"],
      );
      expect(scannedDone.scanStatus).toBe("CLEAN");
      expect(scannedDone.extractionStatus).toBe("COMPLETED");
      expect(scannedDone.extractionMethod).toBe("OCR");

      const scannedArtifact = await readPaperFileExtractionArtifact(
        {
          paperId: paper.id,
          fileId: scannedUpload.file.id,
          viewerUserId: owner.id,
          viewerRoles: ["USER"],
        },
        { prisma, storage },
      );
      expect(scannedArtifact.document.pages[0]?.method).toBe("OCR");
      expect(scannedArtifact.document.pages[0]?.text.toLowerCase()).toMatch(/literasi|masyarakat|penelitian/);
      expect(scannedArtifact.document.pages[1]?.method).toBe("OCR");
      expect(scannedArtifact.document.pages[1]?.text.toLowerCase()).toMatch(/citations|reproducible|provenance/);

      // 3. Mixed PDF
      const mixedUpload = await uploadUserPdfForPaper(
        {
          paperId: paper.id,
          userId: owner.id,
          rightsAttested: true,
          buffer: await makeMixedPdf(),
          originalFilename: "mixed.pdf",
        },
        { prisma, storage },
      );
      createdStorageKeys.push(
        buildPaperFileStorageKey(paper.id, mixedUpload.file.id),
      );

      const mixedDone = await waitForFileExtraction(
        prisma,
        mixedUpload.file.id,
        ["COMPLETED", "PARTIAL", "FAILED"],
      );
      expect(mixedDone.extractionStatus).toBe("COMPLETED");
      expect(mixedDone.extractionMethod).toBe("HYBRID");

      // Verify public DTO exposes safe summary & hides internal S3 keys
      const viewerList = await listPaperFilesForViewer(
        { paperId: paper.id, viewerUserId: owner.id },
        { prisma },
      );
      const mixedDto = viewerList.files.find((f) => f.id === mixedUpload.file.id);
      expect(mixedDto?.extractionStatus).toBe("COMPLETED");
      expect(mixedDto?.extractionMethod).toBe("HYBRID");
      expect(mixedDto?.extractionSummary?.pageCount).toBe(2);
      expect("extractionArtifactKey" in (mixedDto as unknown as Record<string, unknown>)).toBe(false);

      // Verify deletePaperFile cleans up BOTH PDF and extractionArtifactKey from real MinIO
      const artifactKeyToVerifyGone = mixedDone.extractionArtifactKey!;
      expect(await storage.objectExists({ bucket: "uploads", storageKey: artifactKeyToVerifyGone })).toBe(true);
      await deletePaperFile(
        {
          paperId: paper.id,
          fileId: mixedUpload.file.id,
          actorUserId: owner.id,
          actorRoles: ["USER"],
        },
        { prisma, storage },
      );
      expect(await storage.objectExists({ bucket: "uploads", storageKey: artifactKeyToVerifyGone })).toBe(false);
    } finally {
      await extractionWorker.close();
      await ingestionWorker.close();
    }
  }, 120_000);

  it("processes >60 OCR pages (62 pages) automatically across two BullMQ continuation batches", async () => {
    const connection = getBullMqConnectionOptions();
    const userRole = await prisma.role.findUniqueOrThrow({ where: { name: "USER" } });
    const owner = await prisma.user.create({
      data: {
        email: `p24b-62p-${RUN_ID}@example.test`,
        name: "Batch 62 User",
        passwordHash: await hashPassword("Passw0rd!Test62"),
        userRoles: { create: [{ roleId: userRole.id }] },
      },
    });
    createdUserIds.push(owner.id);

    const paper = await prisma.paper.create({
      data: {
        title: `Phase 2.4B 62-Page Batch Continuation ${RUN_ID}`,
        publicationYear: 2026,
      },
    });
    createdPaperIds.push(paper.id);

    const pdf62 = await make62PageScannedPdf();
    const ingestionWorker = new Worker(
      QUEUE_NAMES.PAPER_INGESTION,
      createPaperIngestionHandler({ prisma, storage }),
      { connection, concurrency: 1 },
    );
    const extractionWorker = new Worker(
      QUEUE_NAMES.DOCUMENT_EXTRACTION,
      createDocumentExtractionHandler({ prisma, storage }),
      { connection, concurrency: 1 },
    );

    try {
      const uploaded = await uploadUserPdfForPaper(
        {
          paperId: paper.id,
          userId: owner.id,
          rightsAttested: true,
          buffer: pdf62,
          originalFilename: "62-pages-ocr.pdf",
        },
        { prisma, storage },
      );
      createdStorageKeys.push(
        buildPaperFileStorageKey(paper.id, uploaded.file.id),
      );

      const completed = await waitForFileExtraction(
        prisma,
        uploaded.file.id,
        ["COMPLETED", "PARTIAL", "FAILED"],
        150_000,
      );
      expect(completed.scanStatus).toBe("CLEAN");
      expect(completed.extractionStatus).toBe("COMPLETED");
      expect(completed.extractionMethod).toBe("OCR");

      const { document } = await readPaperFileExtractionArtifact(
        {
          paperId: paper.id,
          fileId: uploaded.file.id,
          viewerUserId: owner.id,
          viewerRoles: ["USER"],
        },
        { prisma, storage },
      );
      expect(document.pageCount).toBe(62);
      expect(document.batchCountCompleted).toBe(2);
      expect(document.pendingOcrPageCount).toBe(0);
      expect(document.failedPageCount).toBe(0);
      expect(document.pages[0]?.pageNumber).toBe(1);
      expect(document.pages[61]?.pageNumber).toBe(62);
      expect(document.pages[61]?.method).toBe("OCR");
      expect(document.pages[61]?.text).toMatch(/Knowvia|OCR|Batch/i);
    } finally {
      await extractionWorker.close();
      await ingestionWorker.close();
    }
  }, 180_000);

  it("finalizes exhausted BullMQ batch retries in PostgreSQL+MinIO and recovers via FAILED_ONLY manual retry", async () => {
    const connection = getBullMqConnectionOptions();
    const userRole = await prisma.role.findUniqueOrThrow({ where: { name: "USER" } });
    const owner = await prisma.user.create({
      data: {
        email: `p24b-exhaust-${RUN_ID}@example.test`,
        name: "Exhaust Retry User",
        passwordHash: await hashPassword("Passw0rd!Exhaust"),
        userRoles: { create: [{ roleId: userRole.id }] },
      },
    });
    createdUserIds.push(owner.id);

    const paper = await prisma.paper.create({
      data: {
        title: `Phase 2.4B Exhaust & FAILED_ONLY Test ${RUN_ID}`,
        publicationYear: 2026,
      },
    });
    createdPaperIds.push(paper.id);

    const mixedPdf = await makeMixedPdf();
    const fileId = randomUUID();
    const storageKey = buildPaperFileStorageKey(paper.id, fileId);
    createdStorageKeys.push(storageKey);

    await storage.uploadObject({
      bucket: "uploads",
      storageKey,
      body: mixedPdf,
      contentType: "application/pdf",
    });

    await prisma.paperFile.create({
      data: {
        id: fileId,
        paperId: paper.id,
        storageKey,
        originalFilename: "exhaust-mixed.pdf",
        mimeType: "application/pdf",
        fileSize: mixedPdf.length,
        checksumSha256: computeSha256Hex(mixedPdf),
        accessType: "USER_UPLOAD",
        scanStatus: "CLEAN",
        scannedAt: new Date(),
        uploadedBy: owner.id,
      },
    });

    const queue = new Queue(QUEUE_NAMES.DOCUMENT_EXTRACTION, { connection });
    const crashingRunner = {
      name: "crashing-batch-2-runner",
      extractBatch: async ({ checkpointDocument }: { checkpointDocument?: unknown }) => {
        if (!checkpointDocument) {
          // Batch 1 succeeds for page 1, leaves page 2 PENDING_OCR
          return {
            outcome: "BATCH_OK" as const,
            pages: [
              {
                pageNumber: 1,
                method: "TEXT_LAYER" as const,
                charCount: 80,
                alnumCount: 70,
                ocrConfidence: null,
                warning: null,
                text: "Mixed PDF Page 1 Digital: Ringkasan eksekutif penelitian kuantitatif.",
              },
              {
                pageNumber: 2,
                method: "PENDING_OCR" as const,
                charCount: 0,
                alnumCount: 0,
                ocrConfidence: null,
                warning: null,
                text: "",
              },
            ],
            telemetry: { durationMs: 50, osMaxRssMb: 70, heapUsedMb: 10, batchOcrProcessed: 0 },
          };
        }
        return {
          outcome: "RETRYABLE_FAILURE" as const,
          reasonCode: "EXTRACTION_CRASHED" as const,
        };
      },
    };

    const failWorker = new Worker(
      QUEUE_NAMES.DOCUMENT_EXTRACTION,
      createDocumentExtractionHandler({ prisma, storage, runner: crashingRunner }),
      { connection, concurrency: 1 },
    );
    failWorker.on("failed", (job, err) => {
      void handleTerminalExtractionFailure(job, err, { prisma, storage });
    });

    try {
      await queue.add(
        "EXTRACT_PAPER_FILE",
        { kind: "EXTRACT_PAPER_FILE", paperId: paper.id, paperFileId: fileId, storageKey },
        { attempts: 2, backoff: { type: "fixed", delay: 50 }, removeOnFail: { count: 20 } },
      );

      const partialRow = await waitForFileExtraction(prisma, fileId, ["PARTIAL", "FAILED"], 30_000);
      expect(partialRow.extractionStatus).toBe("PARTIAL");
      expect(partialRow.scanStatus).toBe("CLEAN");
      expect(partialRow.extractionError).toMatch(/^MANUAL_REQUIRED:BATCH_RETRY_EXHAUSTED/);

      const partialArtifact = await readPaperFileExtractionArtifact(
        { paperId: paper.id, fileId, viewerUserId: owner.id, viewerRoles: ["USER"] },
        { prisma, storage },
      );
      expect(partialArtifact.document.pendingOcrPageCount).toBe(0);
      expect(partialArtifact.document.failedPageCount).toBe(1);
      expect(partialArtifact.document.pages[0]?.method).toBe("TEXT_LAYER");
      expect(partialArtifact.document.pages[1]?.method).toBe("FAILED");
      expect(partialArtifact.document.pages[1]?.warning).toBe("BATCH_RETRY_EXHAUSTED");

      // Idempotent duplicate exhaustion call on PARTIAL row does nothing
      const dupExhaust = await finalizeExhaustedExtractionBatch(
        { paperId: paper.id, paperFileId: fileId, attemptsMade: 2 },
        { prisma, storage },
      );
      expect(dupExhaust).toEqual({ status: "NOOP", reason: "ALREADY_PARTIAL" });
    } finally {
      await failWorker.close();
    }

    // Now start healthy worker and trigger FAILED_ONLY manual retry
    const healthyWorker = new Worker(
      QUEUE_NAMES.DOCUMENT_EXTRACTION,
      createDocumentExtractionHandler({ prisma, storage }),
      { connection, concurrency: 1 },
    );

    try {
      const retryRes = await requestManualExtraction(
        {
          paperId: paper.id,
          fileId,
          actorUserId: owner.id,
          actorRoles: ["USER"],
          retryMode: "FAILED_ONLY",
        },
        { prisma },
      );
      expect(retryRes.queued).toBe(true);
      expect(retryRes.retryMode).toBe("FAILED_ONLY");

      const completedRow = await waitForFileExtraction(prisma, fileId, ["COMPLETED", "FAILED"], 60_000);
      expect(completedRow.extractionStatus).toBe("COMPLETED");
      expect(completedRow.extractionMethod).toBe("HYBRID");
      expect(completedRow.scanStatus).toBe("CLEAN");

      const finalDoc = await readPaperFileExtractionArtifact(
        { paperId: paper.id, fileId, viewerUserId: owner.id, viewerRoles: ["USER"] },
        { prisma, storage },
      );
      expect(finalDoc.document.pages[0]?.method).toBe("TEXT_LAYER");
      expect(finalDoc.document.pages[1]?.method).toBe("OCR");
      expect(finalDoc.document.pendingOcrPageCount).toBe(0);
      expect(finalDoc.document.failedPageCount).toBe(0);
    } finally {
      await healthyWorker.close();
      await queue.close();
    }
  }, 120_000);
});
