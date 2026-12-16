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
import { S3StorageAdapter } from "@/infrastructure/storage/s3-storage.adapter";
import { createDocumentExtractionHandler } from "@/jobs/handlers/document-extraction.handler";
import { createPaperIngestionHandler } from "@/jobs/handlers/paper-ingestion.handler";
import {
  reconcilePendingChunks,
  resetChunkReconcilerInFlightForTests,
} from "@/jobs/handlers/reconcile-pending-chunks";
import { hashPassword } from "@/lib/auth/password";
import {
  CHUNKER_VERSION,
  PaperChunkMetadataV1Schema,
} from "@/lib/research/chunking/chunking-limits";
import {
  executePaperChunkingJob,
  listPaperChunksForViewer,
} from "@/lib/research/chunking/paper-chunking.service";
import { parseExtractionMetadata } from "@/lib/research/extraction/extraction-limits";
import {
  deletePaperSafely,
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

async function makeMixedDigitalAndScannedPdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc
    .addPage([595, 842])
    .drawText(
      "1. Pendahuluan\n\nPenelitian kuantitatif Knowvia mengevaluasi literasi ilmiah pada",
      { x: 50, y: 760, size: 12, font },
    );
  const img2 = await doc.embedPng(
    makeScannedPagePng("HASIL DAN PEMBAHASAN", [
      "peserta didik tingkat sarjana di Indonesia.",
      "Traceable citations connect scientific findings directly to chunk provenance.",
    ]),
  );
  doc
    .addPage([595, 842])
    .drawImage(img2, { x: 0, y: 0, width: 595, height: 842 });
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

async function waitForFileChunked(
  prisma: PrismaClient,
  fileId: string,
  timeoutMs = 90_000,
) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const row = await prisma.paperFile.findUnique({ where: { id: fileId } });
    if (row) {
      const meta = parseExtractionMetadata(row.extractionMetadata);
      if (meta?.chunking?.status === "COMPLETED") {
        return row;
      }
      if (meta?.chunking?.status === "FAILED") {
        throw new Error(`Chunking failed unexpectedly: ${meta.chunking.lastError}`);
      }
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  const latest = await prisma.paperFile.findUnique({ where: { id: fileId } });
  throw new Error(
    `Timed out waiting for chunking COMPLETED on ${fileId}; latestMeta=${JSON.stringify(latest?.extractionMetadata)}`,
  );
}

describe("Phase 2.4C Core Chunking Live PostgreSQL/Redis/MinIO Integration", () => {
  let prisma: PrismaClient;
  const storage = new S3StorageAdapter();
  const createdPaperIds: string[] = [];
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    prisma = new PrismaClient({
      datasources: {
        db: { url: normalizeLocalDatabaseUrl(process.env.DATABASE_URL!) },
      },
    });
    await prisma.$connect();
  });

  afterAll(async () => {
    for (const paperId of createdPaperIds) {
      await prisma.paper.deleteMany({ where: { id: paperId } }).catch(() => undefined);
    }
    for (const userId of createdUserIds) {
      await prisma.user.deleteMany({ where: { id: userId } }).catch(() => undefined);
    }
    await prisma.$disconnect();
  });

  it(
    "runs end-to-end scan -> extract -> chunk -> swap -> concurrent guard -> reconciler -> Paper deletion cleanup",
    async () => {
      const ownerId = randomUUID();
      const otherUserId = randomUUID();
      const adminId = randomUUID();
      createdUserIds.push(ownerId, otherUserId, adminId);

      const passHash = await hashPassword("KnowviaTestPass!2026");
      await prisma.user.createMany({
        data: [
          { id: ownerId, name: "Chunk Owner", email: `chunk-owner-${RUN_ID}@example.com`, passwordHash: passHash },
          { id: otherUserId, name: "Chunk Other", email: `chunk-other-${RUN_ID}@example.com`, passwordHash: passHash },
          { id: adminId, name: "Chunk Admin", email: `chunk-admin-${RUN_ID}@example.com`, passwordHash: passHash },
        ],
      });

      const paper = await prisma.paper.create({
        data: {
          title: `Phase 2.4C Live Chunking Paper ${RUN_ID}`,
          openAccess: false,
        },
      });
      createdPaperIds.push(paper.id);

      const connection = getBullMqConnectionOptions();
      const ingestWorker = new Worker(
        QUEUE_NAMES.PAPER_INGESTION,
        createPaperIngestionHandler({ prisma, storage }),
        { connection, concurrency: 2 },
      );
      const extractWorker = new Worker(
        QUEUE_NAMES.DOCUMENT_EXTRACTION,
        createDocumentExtractionHandler({ prisma, storage }),
        { connection, concurrency: 2 },
      );

      try {
        const pdfBytes = await makeMixedDigitalAndScannedPdf();
        const uploaded = await uploadUserPdfForPaper(
          {
            paperId: paper.id,
            userId: ownerId,
            rightsAttested: true,
            buffer: pdfBytes,
            originalFilename: `mixed-${RUN_ID}.pdf`,
            declaredMimeType: "application/pdf",
          },
          { prisma, storage },
        );

        const fileId = uploaded.file.id;
        await waitForFileChunked(prisma, fileId, 90_000);

        const dbChunks = await prisma.paperChunk.findMany({
          where: { paperFileId: fileId },
          orderBy: { chunkIndex: "asc" },
        });
        expect(dbChunks.length).toBeGreaterThan(0);
        for (let i = 0; i < dbChunks.length; i += 1) {
          const ch = dbChunks[i]!;
          expect(ch.chunkIndex).toBe(i);
          expect(ch.paperId).toBe(paper.id);
          expect(ch.embeddingModel).toBeNull();
          const meta = PaperChunkMetadataV1Schema.parse(ch.metadata);
          expect(meta.chunkerVersion).toBe(CHUNKER_VERSION);
        }

        // Embedding must strictly remain NULL in PostgreSQL during Phase 2.4C
        const nullCheck = await prisma.$queryRaw<Array<{ non_null_embeddings: bigint }>>`
          SELECT COUNT(*)::bigint AS non_null_embeddings
          FROM paper_chunks
          WHERE paper_file_id = ${fileId}::uuid
            AND embedding IS NOT NULL
        `;
        expect(Number(nullCheck[0]?.non_null_embeddings ?? 0)).toBe(0);

        // Composite FK rejects cross-paper chunk insert at PostgreSQL level
        const foreignPaper = await prisma.paper.create({
          data: { title: `Foreign Paper ${RUN_ID}` },
        });
        createdPaperIds.push(foreignPaper.id);
        await expect(
          prisma.paperChunk.create({
            data: {
              paperId: foreignPaper.id,
              paperFileId: fileId,
              content: "Cross paper injection",
              chunkIndex: 99,
            },
          }),
        ).rejects.toThrow();

        // Public DTO includes chunkSummary and excludes storage keys
        const viewerFiles = await listPaperFilesForViewer(
          { paperId: paper.id, viewerUserId: ownerId },
          { prisma },
        );
        const dto = viewerFiles.files.find((f) => f.id === fileId);
        expect(dto?.chunkSummary?.status).toBe("COMPLETED");
        expect(dto?.chunkSummary?.chunkCount).toBe(dbChunks.length);
        expect(JSON.stringify(dto)).not.toContain("extractions/");

        // Privacy checks on chunk viewer
        await expect(
          listPaperChunksForViewer(
            { paperId: paper.id, fileId, viewerUserId: otherUserId, viewerRoles: ["USER"] },
            { prisma },
          ),
        ).rejects.toMatchObject({ statusCode: 403 });

        const ownerChunks = await listPaperChunksForViewer(
          { paperId: paper.id, fileId, viewerUserId: ownerId, viewerRoles: ["USER"] },
          { prisma },
        );
        expect(ownerChunks.items).toHaveLength(dbChunks.length);

        // Concurrent forceRechunk serialization (no P2002 unique violations)
        const [concA, concB] = await Promise.all([
          executePaperChunkingJob(
            { paperId: paper.id, paperFileId: fileId, forceRechunk: true },
            { prisma, storage },
          ),
          executePaperChunkingJob(
            { paperId: paper.id, paperFileId: fileId, forceRechunk: true },
            { prisma, storage },
          ),
        ]);
        expect(["COMPLETED", "NOOP"]).toContain(concA.status);
        expect(["COMPLETED", "NOOP"]).toContain(concB.status);
        expect(concA.status === "COMPLETED" || concB.status === "COMPLETED").toBe(true);

        // Reconciler test: wipe chunking metadata & chunks temporarily and trigger reconciler
        const fileRow = await prisma.paperFile.findUniqueOrThrow({ where: { id: fileId } });
        const rawMeta = parseExtractionMetadata(fileRow.extractionMetadata)!;
        await prisma.paperChunk.deleteMany({ where: { paperFileId: fileId } });
        await prisma.paperFile.update({
          where: { id: fileId },
          data: {
            extractedAt: new Date(Date.now() - 300_000),
            extractionMetadata: {
              ...rawMeta,
              chunking: {
                status: "PENDING",
                chunkerVersion: CHUNKER_VERSION,
                chunkGenerationId: randomUUID(),
                extractionGenerationId: rawMeta.generationId,
                activeRunToken: randomUUID(),
                chunkCount: 0,
                totalChunkChars: 0,
                partialCoverage: false,
                startedAt: null,
                completedAt: null,
                lastError: null,
                reconcileAttempts: 0,
              },
            },
          },
        });

        resetChunkReconcilerInFlightForTests();
        const queue = new Queue(QUEUE_NAMES.DOCUMENT_EXTRACTION, { connection });
        try {
          const recRes = await reconcilePendingChunks({ prisma, queueInspector: queue });
          expect(recRes.status).toBe("COMPLETED");
          expect(recRes.requeuedCount).toBeGreaterThanOrEqual(1);
          await waitForFileChunked(prisma, fileId, 30_000);
        } finally {
          await queue.close();
        }

        // Safe paper deletion cleans DB chunks + PDF & extraction S3 objects
        const refreshed = await prisma.paperFile.findUniqueOrThrow({ where: { id: fileId } });
        const delRes = await deletePaperSafely(
          { paperId: paper.id, actorUserId: adminId },
          { prisma, storage },
        );
        expect(delRes.deleted).toBe(true);
        expect(await prisma.paperChunk.count({ where: { paperId: paper.id } })).toBe(0);
        expect(
          await storage.objectExists({ bucket: "uploads", storageKey: refreshed.storageKey }),
        ).toBe(false);
        expect(
          await storage.objectExists({
            bucket: "uploads",
            storageKey: refreshed.extractionArtifactKey!,
          }),
        ).toBe(false);
      } finally {
        await ingestWorker.close();
        await extractWorker.close();
      }
    },
    120_000,
  );
});
