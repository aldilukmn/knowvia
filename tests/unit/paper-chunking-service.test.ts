// @vitest-environment node
import { randomUUID } from "node:crypto";
import type { FileAccessType, FileExtractionStatus, FileScanStatus, Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import type { ObjectStorageAdapter } from "@/infrastructure/storage/storage.interface";
import { CHUNKER_VERSION } from "@/lib/research/chunking/chunking-limits";
import {
  executePaperChunkingJob,
  finalizeExhaustedChunkingJob,
  listPaperChunksForViewer,
  requestManualChunking,
  RetryableChunkingError,
} from "@/lib/research/chunking/paper-chunking.service";
import type { ExtractionDocumentV1 } from "@/lib/research/extraction/extraction-limits";

const PAPER_ID = "11111111-1111-4111-8111-111111111111";
const FILE_ID = "22222222-2222-4222-8222-222222222222";
const OWNER_ID = "33333333-3333-4333-8333-333333333333";
const OTHER_USER_ID = "44444444-4444-4444-8444-444444444444";
const ADMIN_ID = "55555555-5555-4555-8555-555555555555";
const EXTRACT_GEN_ID = "66666666-6666-4666-8666-666666666666";
const CHECKSUM = "b".repeat(64);
const ARTIFACT_KEY = `papers/${PAPER_ID}/extractions/${FILE_ID}/run1.json`;

interface MemChunkRow {
  id: string;
  paperId: string;
  paperFileId: string;
  section: string | null;
  content: string;
  pageNumber: number | null;
  chunkIndex: number;
  embeddingModel: string | null;
  metadata: Prisma.JsonValue | null;
}

interface MemFileRow {
  id: string;
  paperId: string;
  storageKey: string;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  checksumSha256: string;
  accessType: FileAccessType;
  license: string | null;
  sourceProvider: null;
  sourceUrl: string | null;
  scanStatus: FileScanStatus;
  scannedAt: Date | null;
  scanError: string | null;
  extractionStatus: FileExtractionStatus;
  extractionMethod: string | null;
  extractionArtifactKey: string | null;
  extractionMetadata: Prisma.JsonValue | null;
  extractionError: string | null;
  extractionStartedAt: Date | null;
  extractedAt: Date | null;
  uploadedBy: string | null;
  createdAt: Date;
}

function makeArtifactDoc(overrides: Partial<ExtractionDocumentV1> = {}): ExtractionDocumentV1 {
  const page1 =
    "1. Pendahuluan\n\nPenelitian berbasis bukti di Knowvia memetakan temuan akademis secara akurat dan transparan.";
  return {
    schemaVersion: 1,
    paperId: PAPER_ID,
    paperFileId: FILE_ID,
    checksumSha256: CHECKSUM,
    generationId: EXTRACT_GEN_ID,
    overallMethod: "TEXT_LAYER",
    pageCount: 1,
    batchCountCompleted: 1,
    usablePageCount: 1,
    emptyPageCount: 0,
    failedPageCount: 0,
    pendingOcrPageCount: 0,
    lowConfidencePageCount: 0,
    avgOcrConfidence: null,
    usableCharsTotal: 80,
    extractedAt: "2026-12-16T00:00:00.000Z",
    pages: [
      {
        pageNumber: 1,
        method: "TEXT_LAYER",
        charCount: page1.length,
        alnumCount: 80,
        ocrConfidence: null,
        warning: null,
        text: page1,
      },
    ],
    ...overrides,
  };
}

function createMemoryChunkState(initialFile: Partial<MemFileRow> = {}) {
  let fileRow: MemFileRow | null = {
    id: FILE_ID,
    paperId: PAPER_ID,
    storageKey: `papers/${PAPER_ID}/orig.pdf`,
    originalFilename: "paper.pdf",
    mimeType: "application/pdf",
    fileSize: 2048,
    checksumSha256: CHECKSUM,
    accessType: "USER_UPLOAD",
    license: null,
    sourceProvider: null,
    sourceUrl: null,
    scanStatus: "CLEAN",
    scannedAt: new Date("2026-12-16T00:00:00.000Z"),
    scanError: null,
    extractionStatus: "COMPLETED",
    extractionMethod: "TEXT_LAYER",
    extractionArtifactKey: ARTIFACT_KEY,
    extractionMetadata: {
      schemaVersion: 1,
      generationId: EXTRACT_GEN_ID,
      activeRunToken: null,
      batchIndex: 1,
      pageCount: 1,
      textLayerPages: 1,
      ocrPages: 0,
      emptyPages: 0,
      failedPages: 0,
      pendingOcrPages: 0,
      lowConfidencePages: 0,
      avgOcrConfidence: null,
      usableCharsTotal: 80,
    },
    extractionError: null,
    extractionStartedAt: new Date("2026-12-16T00:00:00.000Z"),
    extractedAt: new Date("2026-12-16T00:00:05.000Z"),
    uploadedBy: OWNER_ID,
    createdAt: new Date("2026-12-16T00:00:00.000Z"),
    ...initialFile,
  };

  let chunks: MemChunkRow[] = [];
  const auditLogs: Array<Record<string, unknown>> = [];

  const txClient = {
    paper: {
      findUnique: async () => (fileRow ? { id: PAPER_ID } : null),
    },
    paperFile: {
      findFirst: async () => (fileRow ? { ...fileRow } : null),
      findMany: async () => (fileRow ? [{ ...fileRow }] : []),
      update: async ({ data }: { data: Record<string, unknown> }) => {
        if (!fileRow) throw new Error("NOT_FOUND");
        fileRow = { ...fileRow, ...(data as Partial<MemFileRow>) };
        return { ...fileRow };
      },
    },
    paperChunk: {
      findMany: async ({
        where,
      }: {
        where?: { paperFileId?: string | { in?: string[] }; pageNumber?: number; section?: { contains: string } };
      }) => {
        return chunks
          .filter((c) => {
            if (typeof where?.paperFileId === "string" && c.paperFileId !== where.paperFileId) {
              return false;
            }
            if (
              where?.paperFileId &&
              typeof where.paperFileId === "object" &&
              where.paperFileId.in &&
              !where.paperFileId.in.includes(c.paperFileId)
            ) {
              return false;
            }
            if (where?.pageNumber !== undefined && c.pageNumber !== where.pageNumber) {
              return false;
            }
            if (
              where?.section &&
              !(c.section ?? "")
                .toLowerCase()
                .includes(where.section.contains.toLowerCase())
            ) {
              return false;
            }
            return true;
          })
          .sort((a, b) => a.chunkIndex - b.chunkIndex);
      },
      findFirst: async () => chunks[0] ?? null,
      count: async () => chunks.length,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const created: MemChunkRow = {
          id: randomUUID(),
          paperId: String(data.paperId),
          paperFileId: String(data.paperFileId),
          section: (data.section as string | null) ?? null,
          content: String(data.content),
          pageNumber: (data.pageNumber as number | null) ?? null,
          chunkIndex: Number(data.chunkIndex),
          embeddingModel: null,
          metadata: (data.metadata as Prisma.JsonValue) ?? null,
        };
        chunks.push(created);
        return created;
      },
      deleteMany: async ({
        where,
      }: {
        where: { paperFileId: string; chunkIndex?: { gte: number } };
      }) => {
        const before = chunks.length;
        chunks = chunks.filter((c) => {
          if (c.paperFileId !== where.paperFileId) return true;
          if (where.chunkIndex && c.chunkIndex >= where.chunkIndex.gte) return false;
          return true;
        });
        return { count: before - chunks.length };
      },
    },
    auditLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        auditLogs.push(data);
        return data;
      },
    },
    $queryRaw: async (query: { strings: string[]; values: unknown[] }) => {
      const sql = query.strings.join(" ");
      if (sql.includes("FROM papers")) {
        return [{ id: PAPER_ID }];
      }
      if (sql.includes("FROM paper_files")) {
        return fileRow ? [{ ...fileRow }] : [];
      }
      return [];
    },
    $executeRaw: async (query: { strings: string[] }) => {
      const sql = query.strings.join(" ");
      if (sql.includes("chunk_index = (-chunk_index) - 1")) {
        let count = 0;
        chunks = chunks.map((c) => {
          if (c.chunkIndex < 0) {
            count += 1;
            return { ...c, chunkIndex: -c.chunkIndex - 1 };
          }
          return c;
        });
        return count;
      }
      return 0;
    },
  };

  const prisma = {
    ...txClient,
    $transaction: async <T>(fn: (tx: typeof txClient) => Promise<T>) => fn(txClient),
  } as unknown as Parameters<typeof executePaperChunkingJob>[1] extends infer D
    ? D extends { prisma?: infer P }
      ? NonNullable<P>
      : never
    : never;

  return {
    prisma,
    getFile: () => fileRow,
    getChunks: () => [...chunks],
    getAuditLogs: () => [...auditLogs],
  };
}

function makeMemoryStorage(
  objects: Map<string, Buffer>,
): ObjectStorageAdapter {
  return {
    uploadObject: async ({ bucket, storageKey }) => ({
      bucketName: bucket,
      storageKey,
    }),
    objectExists: async ({ storageKey }) => objects.has(storageKey),
    inspectObjectStatus: async ({ storageKey }) => ({
      status: objects.has(storageKey) ? "EXISTS" : "NOT_FOUND",
    }),
    getObjectBuffer: async ({ storageKey }) => {
      const hit = objects.get(storageKey);
      if (!hit) {
        throw new AppError("NOT_FOUND", "Missing", { statusCode: 404 });
      }
      return hit;
    },
    getSignedDownloadUrl: async () => "http://example.invalid",
    deleteObject: async ({ storageKey }) => {
      objects.delete(storageKey);
    },
  };
}

describe("paper-chunking.service (Phase 2.4C Milestone 1)", () => {
  it("executes chunking idempotently, ignores stale jobs, and swaps atomically on forceRechunk", async () => {
    const state = createMemoryChunkState();
    const objects = new Map<string, Buffer>([
      [ARTIFACT_KEY, Buffer.from(JSON.stringify(makeArtifactDoc()), "utf8")],
    ]);
    const storage = makeMemoryStorage(objects);

    const res1 = await executePaperChunkingJob(
      {
        paperId: PAPER_ID,
        paperFileId: FILE_ID,
        extractionGenerationId: EXTRACT_GEN_ID,
      },
      { prisma: state.prisma, storage },
    );
    expect(res1.status).toBe("COMPLETED");
    const firstChunks = state.getChunks();
    expect(firstChunks.length).toBeGreaterThan(0);
    expect(firstChunks[0]!.embeddingModel).toBeNull();

    // Duplicate automatic run -> NOOP with same UUIDs
    const dup = await executePaperChunkingJob(
      {
        paperId: PAPER_ID,
        paperFileId: FILE_ID,
        extractionGenerationId: EXTRACT_GEN_ID,
      },
      { prisma: state.prisma, storage },
    );
    expect(dup).toEqual({
      status: "NOOP",
      reason: "ALREADY_CHUNKED_CURRENT_VERSION",
    });
    expect(state.getChunks().map((c) => c.id)).toEqual(
      firstChunks.map((c) => c.id),
    );

    // Stale extractionGenerationId rejected
    const stale = await executePaperChunkingJob(
      {
        paperId: PAPER_ID,
        paperFileId: FILE_ID,
        extractionGenerationId: randomUUID(),
      },
      { prisma: state.prisma, storage },
    );
    expect(stale).toEqual({
      status: "NOOP",
      reason: "STALE_EXTRACTION_GENERATION",
    });

    // forceRechunk replaces atomically cleanly (zero negative indices remain)
    const reconcileSpy = vi.fn(async ({ oldChunks, newChunks }) => {
      expect(oldChunks.length).toBe(firstChunks.length);
      expect(newChunks.length).toBeGreaterThan(0);
      return { reanchoredCount: 1, detachedCount: 0 };
    });

    const forced = await executePaperChunkingJob(
      {
        paperId: PAPER_ID,
        paperFileId: FILE_ID,
        extractionGenerationId: EXTRACT_GEN_ID,
        forceRechunk: true,
      },
      {
        prisma: state.prisma,
        storage,
        reconcileCitations: reconcileSpy,
      },
    );
    expect(forced.status).toBe("COMPLETED");
    if (forced.status === "COMPLETED") {
      expect(forced.replacedCount).toBe(firstChunks.length);
      expect(forced.reanchoredCount).toBe(1);
    }
    expect(reconcileSpy).toHaveBeenCalledTimes(1);
    expect(state.getChunks().every((c) => c.chunkIndex >= 0)).toBe(true);
  });

  it("rejects mismatched checksum artifacts and preserves existing chunks during transient S3 outage & exhaustion", async () => {
    const state = createMemoryChunkState();
    const badArtifact = makeArtifactDoc({ checksumSha256: "f".repeat(64) });
    const badStorage = makeMemoryStorage(
      new Map([[ARTIFACT_KEY, Buffer.from(JSON.stringify(badArtifact), "utf8")]]),
    );

    const badRes = await executePaperChunkingJob(
      { paperId: PAPER_ID, paperFileId: FILE_ID },
      { prisma: state.prisma, storage: badStorage },
    );
    expect(badRes).toEqual({
      status: "NOOP",
      reason: "ARTIFACT_INTEGRITY_ERROR",
    });

    // Now test preserving valid chunks when S3 has transient failure during forceRechunk
    const goodStorage = makeMemoryStorage(
      new Map([
        [ARTIFACT_KEY, Buffer.from(JSON.stringify(makeArtifactDoc()), "utf8")],
      ]),
    );
    await executePaperChunkingJob(
      { paperId: PAPER_ID, paperFileId: FILE_ID, forceRechunk: true },
      { prisma: state.prisma, storage: goodStorage },
    );
    const savedBeforeOutage = state.getChunks();
    expect(savedBeforeOutage.length).toBeGreaterThan(0);

    const outageStorage: ObjectStorageAdapter = {
      ...goodStorage,
      getObjectBuffer: async () => {
        throw new Error("S3 temporary connection timeout");
      },
    };

    const runToken = randomUUID();
    await expect(
      executePaperChunkingJob(
        {
          paperId: PAPER_ID,
          paperFileId: FILE_ID,
          extractionGenerationId: EXTRACT_GEN_ID,
          runToken,
          forceRechunk: true,
        },
        { prisma: state.prisma, storage: outageStorage },
      ),
    ).rejects.toBeInstanceOf(RetryableChunkingError);

    // Existing valid chunks must remain intact!
    expect(state.getChunks().map((c) => c.id)).toEqual(
      savedBeforeOutage.map((c) => c.id),
    );

    const exhausted = await finalizeExhaustedChunkingJob(
      {
        paperId: PAPER_ID,
        paperFileId: FILE_ID,
        extractionGenerationId: EXTRACT_GEN_ID,
        runToken,
        attemptsMade: 3,
      },
      { prisma: state.prisma },
    );
    expect(exhausted).toEqual({ status: "FAILED" });
    expect(state.getChunks().map((c) => c.id)).toEqual(
      savedBeforeOutage.map((c) => c.id),
    );
  });

  it("enforces RBAC & privacy rules on requestManualChunking and listPaperChunksForViewer", async () => {
    const state = createMemoryChunkState({ accessType: "USER_UPLOAD", uploadedBy: OWNER_ID });
    const enqueue = vi.fn().mockResolvedValue({ id: "job-1", queueName: "document-extraction" });
    const queueInspector = {
      getDeduplicationJobId: vi.fn().mockResolvedValue(null),
      getJobState: vi.fn().mockResolvedValue("completed"),
    };

    // Non-owner and EDITOR rejected for USER_UPLOAD
    await expect(
      requestManualChunking(
        { paperId: PAPER_ID, fileId: FILE_ID, actorUserId: OTHER_USER_ID, actorRoles: ["USER"] },
        { prisma: state.prisma, enqueue, queueInspector },
      ),
    ).rejects.toMatchObject({ statusCode: 403 });

    await expect(
      requestManualChunking(
        { paperId: PAPER_ID, fileId: FILE_ID, actorUserId: OTHER_USER_ID, actorRoles: ["EDITOR"] },
        { prisma: state.prisma, enqueue, queueInspector },
      ),
    ).rejects.toMatchObject({ statusCode: 403 });

    // Owner allowed -> 202 queued
    const ownerRes = await requestManualChunking(
      { paperId: PAPER_ID, fileId: FILE_ID, actorUserId: OWNER_ID, actorRoles: ["USER"] },
      { prisma: state.prisma, enqueue, queueInspector },
    );
    expect(ownerRes.queued).toBe(true);
    expect(enqueue).toHaveBeenCalledTimes(1);

    // Execute chunking so chunks exist
    const storage = makeMemoryStorage(
      new Map([[ARTIFACT_KEY, Buffer.from(JSON.stringify(makeArtifactDoc()), "utf8")]]),
    );
    await executePaperChunkingJob(
      { paperId: PAPER_ID, paperFileId: FILE_ID, forceRechunk: true },
      { prisma: state.prisma, storage },
    );

    // Anonymous viewer cannot list chunks of specific USER_UPLOAD fileId -> 401
    await expect(
      listPaperChunksForViewer(
        { paperId: PAPER_ID, fileId: FILE_ID, viewerUserId: null },
        { prisma: state.prisma },
      ),
    ).rejects.toMatchObject({ statusCode: 401 });

    // Other user rejected -> 403
    await expect(
      listPaperChunksForViewer(
        { paperId: PAPER_ID, fileId: FILE_ID, viewerUserId: OTHER_USER_ID, viewerRoles: ["USER"] },
        { prisma: state.prisma },
      ),
    ).rejects.toMatchObject({ statusCode: 403 });

    // ADMIN can inspect cleanly without storageKey/extractionArtifactKey/embedding leaks
    const adminList = await listPaperChunksForViewer(
      { paperId: PAPER_ID, fileId: FILE_ID, viewerUserId: ADMIN_ID, viewerRoles: ["ADMIN"] },
      { prisma: state.prisma },
    );
    expect(adminList.items.length).toBeGreaterThan(0);
    const serialized = JSON.stringify(adminList);
    expect(serialized).not.toContain(ARTIFACT_KEY);
    expect(serialized).not.toContain("storageKey");
    expect(serialized).not.toContain("uploadedBy");
    expect(serialized).not.toContain("embedding");

    // Check CHUNKER_VERSION match
    expect(CHUNKER_VERSION).toBe("2.4c-v1");
  });
});
