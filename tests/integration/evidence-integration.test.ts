import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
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
  buildPaperExtractionArtifactKey,
} from "@/lib/research/extraction/extraction-limits";
import { parseExtractionMetadata } from "@/lib/research/extraction/extraction-limits";
import { executePaperChunkingJob } from "@/lib/research/chunking/paper-chunking.service";
import { createChunkEvidenceCitation } from "@/lib/research/evidence/evidence-citation.service";
import { deletePaperFile, uploadUserPdfForPaper } from "@/lib/research/files/paper-file.service";
import { S3StorageAdapter } from "@/infrastructure/storage/s3-storage.adapter";
import { createDocumentExtractionHandler } from "@/jobs/handlers/document-extraction.handler";
import { createPaperIngestionHandler } from "@/jobs/handlers/paper-ingestion.handler";
import { hashPassword } from "@/lib/auth/password";

function loadLocalEnv(): void {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!process.env.DATABASE_URL && fs.existsSync(envPath)) {
    process.loadEnvFile(envPath);
  }
}

loadLocalEnv();

const RUN_ID = randomUUID().replace(/-/g, "").slice(0, 8);

async function makeDigitalEvidencePdf(lines: string[]): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  let y = 760;
  for (const line of lines) {
    page.drawText(line, { x: 50, y, size: 12, font });
    y -= 24;
  }
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

async function waitForFileChunked(
  prisma: PrismaClient,
  fileId: string,
  timeoutMs = 60_000,
) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const row = await prisma.paperFile.findUnique({ where: { id: fileId } });
    const meta = row ? parseExtractionMetadata(row.extractionMetadata) : null;
    if (meta?.chunking?.status === "COMPLETED") {
      return row!;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for initial chunking of ${fileId}`);
}

describe("Phase 2.4C Evidence Lifecycle & PostgreSQL Trigger Integrity Integration", () => {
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
    "verifies EvidenceCitation grounding, trigger cross-paper block, identical re-anchor, extraction-change PENDING downgrade, REJECTED preservation, and deletePaperFile downgrade",
    async () => {
      const ownerId = randomUUID();
      createdUserIds.push(ownerId);
      await prisma.user.create({
        data: {
          id: ownerId,
          name: "Evidence Tester",
          email: `ev-tester-${RUN_ID}@example.com`,
          passwordHash: await hashPassword("KnowviaEvidence!2026"),
        },
      });

      const paper = await prisma.paper.create({
        data: { title: `Phase 2.4C Evidence Paper ${RUN_ID}` },
      });
      const otherPaper = await prisma.paper.create({
        data: { title: `Phase 2.4C Foreign Paper ${RUN_ID}` },
      });
      createdPaperIds.push(paper.id, otherPaper.id);

      const analysisRun = await prisma.analysisRun.create({
        data: {
          paperId: paper.id,
          userId: ownerId,
          analysisType: "PAPER_ANALYSIS",
          status: "COMPLETED",
          modelProvider: "mock",
          modelName: "mock-v1",
          promptVersion: "v1.0.0",
          language: "id",
        },
      });

      const analysisSection = await prisma.analysisSection.create({
        data: {
          analysisRunId: analysisRun.id,
          sectionType: "FINDINGS",
          simpleContent: "Ringkasan",
          detailedContent: "Detail",
          academicContent: "Akademis",
        },
      });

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
        const pdfBytes = await makeDigitalEvidencePdf([
          "1. Findings",
          "Exact reproducible quote one shows a 24% gain.",
          "Secondary finding quote two diverges upon revision.",
          "Rejected misleading sentence.",
        ]);

        const upload = await uploadUserPdfForPaper(
          {
            paperId: paper.id,
            userId: ownerId,
            rightsAttested: true,
            buffer: pdfBytes,
            originalFilename: `evidence-${RUN_ID}.pdf`,
            declaredMimeType: "application/pdf",
          },
          { prisma, storage },
        );

        const fileId = upload.file.id;
        await waitForFileChunked(prisma, fileId, 60_000);

        const initialChunks = await prisma.paperChunk.findMany({
          where: { paperFileId: fileId },
          orderBy: { chunkIndex: "asc" },
        });
        expect(initialChunks.length).toBeGreaterThan(0);
        const chunk0 = initialChunks[0]!;

        // 1. Create citations grounded in real PaperChunk (always PENDING initially)
        const citStable = await createChunkEvidenceCitation(
          {
            analysisSectionId: analysisSection.id,
            paperId: paper.id,
            paperChunkId: chunk0.id,
            claim: "Intervensi menaikkan performa 24%.",
            quote: "Exact reproducible quote one shows a 24% gain.",
            actorUserId: ownerId,
          },
          { prisma },
        );
        expect(citStable.verificationStatus).toBe("PENDING");

        const citDiverging = await createChunkEvidenceCitation(
          {
            analysisSectionId: analysisSection.id,
            paperId: paper.id,
            paperChunkId: chunk0.id,
            claim: "Temuan kedua akan berubah.",
            quote: "Secondary finding quote two diverges upon revision.",
            actorUserId: ownerId,
          },
          { prisma },
        );

        const citRejected = await createChunkEvidenceCitation(
          {
            analysisSectionId: analysisSection.id,
            paperId: paper.id,
            paperChunkId: chunk0.id,
            claim: "Klaim ditolak.",
            quote: "Rejected misleading sentence.",
            actorUserId: ownerId,
          },
          { prisma },
        );

        // SQL trigger rejects cross-paper chunk linkage directly
        await expect(
          prisma.evidenceCitation.create({
            data: {
              analysisSectionId: analysisSection.id,
              paperId: otherPaper.id,
              paperChunkId: chunk0.id,
              quote: "Cross-paper attack",
              claim: "Invalid",
            },
          }),
        ).rejects.toThrow(/EVIDENCE_CHUNK_PAPER_MISMATCH|EVIDENCE_RUN_PAPER_MISMATCH/);

        // Simulate editorial verification to VERIFIED on citStable and citDiverging, and REJECTED on citRejected
        await prisma.evidenceCitation.update({
          where: { id: citStable.id },
          data: { verificationStatus: "VERIFIED" },
        });
        await prisma.evidenceCitation.update({
          where: { id: citDiverging.id },
          data: { verificationStatus: "VERIFIED" },
        });
        await prisma.evidenceCitation.update({
          where: { id: citRejected.id },
          data: { verificationStatus: "REJECTED" },
        });

        // 2. Re-chunk with SAME extraction artifact -> re-anchors identically & preserves VERIFIED
        const rechunkSame = await executePaperChunkingJob(
          {
            paperId: paper.id,
            paperFileId: fileId,
            forceRechunk: true,
            requestedByUserId: ownerId,
          },
          { prisma, storage },
        );
        expect(rechunkSame.status).toBe("COMPLETED");

        const citStableAfterSame = await prisma.evidenceCitation.findUniqueOrThrow({
          where: { id: citStable.id },
        });
        expect(citStableAfterSame.verificationStatus).toBe("VERIFIED");
        expect(citStableAfterSame.paperChunkId).toBeTruthy();
        expect(citStableAfterSame.paperChunkId).not.toBe(chunk0.id);

        // 3. Simulate replacement ExtractionDocumentV1 where quote 1 stays identical but quote 2 & 3 disappeared
        const fileBeforeReplace = await prisma.paperFile.findUniqueOrThrow({
          where: { id: fileId },
        });
        const oldMeta = parseExtractionMetadata(fileBeforeReplace.extractionMetadata)!;
        const newGenId = randomUUID();
        const newRunToken = randomUUID();
        const newArtifactKey = buildPaperExtractionArtifactKey(
          paper.id,
          fileId,
          newRunToken,
        );
        const revisedPageText =
          "1. Findings\nExact reproducible quote one shows a 24% gain.\nRevised text removed earlier secondary phrasing.";
        const revisedArtifactDoc = {
          schemaVersion: 1,
          paperId: paper.id,
          paperFileId: fileId,
          checksumSha256: fileBeforeReplace.checksumSha256,
          generationId: newGenId,
          overallMethod: "TEXT_LAYER",
          pageCount: 1,
          batchCountCompleted: 1,
          usablePageCount: 1,
          emptyPageCount: 0,
          failedPageCount: 0,
          pendingOcrPageCount: 0,
          lowConfidencePageCount: 0,
          avgOcrConfidence: null,
          usableCharsTotal: revisedPageText.length,
          extractedAt: new Date().toISOString(),
          pages: [
            {
              pageNumber: 1,
              method: "TEXT_LAYER",
              charCount: revisedPageText.length,
              alnumCount: 70,
              ocrConfidence: null,
              warning: null,
              text: revisedPageText,
            },
          ],
        };

        await storage.uploadObject({
          bucket: "uploads",
          storageKey: newArtifactKey,
          body: Buffer.from(JSON.stringify(revisedArtifactDoc), "utf8"),
          contentType: "application/json",
        });

        await prisma.paperFile.update({
          where: { id: fileId },
          data: {
            extractionArtifactKey: newArtifactKey,
            extractionMetadata: {
              ...oldMeta,
              generationId: newGenId,
            },
          },
        });

        const rechunkRevised = await executePaperChunkingJob(
          {
            paperId: paper.id,
            paperFileId: fileId,
            extractionGenerationId: newGenId,
            forceRechunk: true,
            requestedByUserId: ownerId,
          },
          { prisma, storage },
        );
        expect(rechunkRevised.status).toBe("COMPLETED");
        if (rechunkRevised.status === "COMPLETED") {
          expect(rechunkRevised.reanchoredCount).toBe(1);
          expect(rechunkRevised.detachedCount).toBe(2);
        }

        const stableAfterRev = await prisma.evidenceCitation.findUniqueOrThrow({
          where: { id: citStable.id },
        });
        const divAfterRev = await prisma.evidenceCitation.findUniqueOrThrow({
          where: { id: citDiverging.id },
        });
        const rejAfterRev = await prisma.evidenceCitation.findUniqueOrThrow({
          where: { id: citRejected.id },
        });

        expect(stableAfterRev.verificationStatus).toBe("VERIFIED");
        expect(stableAfterRev.paperChunkId).toBeTruthy();

        expect(divAfterRev.paperChunkId).toBeNull();
        expect(divAfterRev.verificationStatus).toBe("PENDING");
        expect(divAfterRev.quote).toBe(
          "Secondary finding quote two diverges upon revision.",
        );

        expect(rejAfterRev.paperChunkId).toBeNull();
        expect(rejAfterRev.verificationStatus).toBe("REJECTED");

        // 4. Delete PaperFile -> remaining anchored VERIFIED citStable must downgrade to PENDING + editorialReviewRequired audit
        await deletePaperFile(
          { paperId: paper.id, fileId, actorUserId: ownerId, actorRoles: ["USER"] },
          { prisma, storage },
        );

        const stableAfterDelete = await prisma.evidenceCitation.findUniqueOrThrow({
          where: { id: citStable.id },
        });
        expect(stableAfterDelete.paperChunkId).toBeNull();
        expect(stableAfterDelete.verificationStatus).toBe("PENDING");

        const delAudit = await prisma.auditLog.findFirst({
          where: {
            entityType: "EvidenceCitation",
            entityId: citStable.id,
            action: "EVIDENCE_CITATION_REVERIFICATION_REQUIRED",
          },
          orderBy: { createdAt: "desc" },
        });
        expect(delAudit).not.toBeNull();
        expect(delAudit!.beforeState).toMatchObject({
          verificationStatus: "VERIFIED",
        });
        expect(delAudit!.afterState).toMatchObject({
          verificationStatus: "PENDING",
          paperChunkId: null,
          editorialReviewRequired: true,
          reason: "SOURCE_FILE_DELETED",
        });

        // Cleanup replacement artifact created during step 3
        await storage
          .deleteObject({ bucket: "uploads", storageKey: newArtifactKey })
          .catch(() => undefined);
      } finally {
        await ingestWorker.close();
        await extractWorker.close();
        const q = new Queue(QUEUE_NAMES.DOCUMENT_EXTRACTION, { connection });
        await q.obliterate({ force: true }).catch(() => undefined);
        await q.close();
      }
    },
    120_000,
  );
});
