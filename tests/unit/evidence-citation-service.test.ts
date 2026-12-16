// @vitest-environment node
import { randomUUID } from "node:crypto";
import type { VerificationStatus } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import {
  createChunkEvidenceCitation,
  detachCitationsBeforePaperFileDeletion,
  reconcileCitationsOnChunkSwap,
} from "@/lib/research/evidence/evidence-citation.service";
import type { StoredPaperChunkRow } from "@/lib/research/chunking/paper-chunk.repository";
import { CHUNKER_VERSION } from "@/lib/research/chunking/chunking-limits";

const PAPER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_PAPER_ID = "99999999-9999-4999-8999-999999999999";
const FILE_ID = "22222222-2222-4222-8222-222222222222";
const CHUNK_ID_1 = "33333333-3333-4333-8333-333333333333";
const CHUNK_ID_NEW = "44444444-4444-4444-8444-444444444444";
const SECTION_ID = "55555555-5555-4555-8555-555555555555";
const ACTOR_ID = "66666666-6666-4666-8666-666666666666";

function makeChunkMeta(startPage: number, endPage: number, bodyCharStart = 0) {
  return {
    schemaVersion: 1,
    chunkerVersion: CHUNKER_VERSION,
    chunkGenerationId: randomUUID(),
    extractionGenerationId: randomUUID(),
    extractionArtifactKey: `papers/${PAPER_ID}/extractions/${FILE_ID}/run.json`,
    fileChecksumSha256: "a".repeat(64),
    extractionStatusAtChunking: "COMPLETED",
    startPage,
    endPage,
    sourcePages: [
      {
        pageNumber: startPage,
        method: "TEXT_LAYER",
        ocrConfidence: null,
        chunkCharStart: 0,
        chunkCharEnd: 100,
        sourceCharStart: 0,
        sourceCharEnd: 100,
        precision: "EXACT",
        includesOverlap: bodyCharStart > 0,
      },
    ],
    sourceSegments: [
      {
        chunkCharStart: 0,
        chunkCharEnd: 100,
        pageNumber: startPage,
        sourceCharStart: 0,
        sourceCharEnd: 100,
        precision: "EXACT",
        origin: "VERBATIM",
        isOverlap: false,
      },
    ],
    overlap: {
      hasOverlapPrefix: bodyCharStart > 0,
      overlapCharCount: bodyCharStart,
      bodyCharStart,
      sourceChunkIndex: bodyCharStart > 0 ? 0 : null,
    },
    headingFull: "1. Pendahuluan",
    blockType: "PROSE",
    charCount: 100,
    tokenEstimate: 25,
    contentSha256: "b".repeat(64),
    partialExtractionCoverage: false,
    createdAt: "2026-12-16T00:00:00.000Z",
  };
}

describe("EvidenceCitationService (Phase 2.4C Milestone 2)", () => {
  it("creates EvidenceCitation with PENDING status when quote matches NFC-normalized chunk content, and rejects ungrounded/cross-paper claims", async () => {
    const auditLogs: Array<Record<string, unknown>> = [];
    let chunkRecord: Record<string, unknown> | null = {
      id: CHUNK_ID_1,
      paperId: PAPER_ID,
      paperFileId: FILE_ID,
      content: "Efektivitas intervensi mencapai 84% pada kelompok perlakuan (n = 120, p < 0.01).",
      pageNumber: 3,
      metadata: makeChunkMeta(3, 3),
      paperFile: {
        id: FILE_ID,
        accessType: "OPEN_ACCESS",
        scanStatus: "CLEAN",
      },
    };
    let sectionRecord: Record<string, unknown> | null = {
      id: SECTION_ID,
      analysisRun: {
        id: randomUUID(),
        paperId: PAPER_ID,
        analysisType: "PAPER_ANALYSIS",
        comparisonItems: [],
      },
    };

    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: PAPER_ID }]),
      paperChunk: { findUnique: vi.fn(async () => chunkRecord) },
      analysisSection: { findUnique: vi.fn(async () => sectionRecord) },
      evidenceCitation: {
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
          id: randomUUID(),
          ...data,
          createdAt: new Date("2026-12-16T00:00:00.000Z"),
        })),
      },
      auditLog: {
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          auditLogs.push(data);
          return data;
        }),
      },
    };

    const prisma = {
      $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    } as never;

    const created = await createChunkEvidenceCitation(
      {
        analysisSectionId: SECTION_ID,
        paperId: PAPER_ID,
        paperChunkId: CHUNK_ID_1,
        claim: "Intervensi meningkatkan efektivitas secara signifikan.",
        quote: "Efektivitas   intervensi mencapai 84% pada kelompok perlakuan",
        pageNumber: 3,
        actorUserId: ACTOR_ID,
      },
      { prisma },
    );

    expect(created.verificationStatus).toBe("PENDING");
    expect(created.paperChunkId).toBe(CHUNK_ID_1);
    expect(created.pageNumber).toBe(3);
    expect(auditLogs[0]?.action).toBe("EVIDENCE_CITATION_CREATED_FROM_CHUNK");

    // Ungrounded quote rejected 422
    await expect(
      createChunkEvidenceCitation(
        {
          analysisSectionId: SECTION_ID,
          paperId: PAPER_ID,
          paperChunkId: CHUNK_ID_1,
          claim: "Klaim palsu",
          quote: "Kutipan ini sama sekali tidak ada di chunk",
          actorUserId: ACTOR_ID,
        },
        { prisma },
      ),
    ).rejects.toMatchObject({ statusCode: 422 });

    // Out-of-range page rejected 422
    await expect(
      createChunkEvidenceCitation(
        {
          analysisSectionId: SECTION_ID,
          paperId: PAPER_ID,
          paperChunkId: CHUNK_ID_1,
          claim: "Halaman di luar chunk",
          quote: "Efektivitas intervensi mencapai 84%",
          pageNumber: 9,
          actorUserId: ACTOR_ID,
        },
        { prisma },
      ),
    ).rejects.toMatchObject({ statusCode: 422 });

    // Cross-paper chunk rejected 422
    chunkRecord = { ...chunkRecord, paperId: OTHER_PAPER_ID };
    await expect(
      createChunkEvidenceCitation(
        {
          analysisSectionId: SECTION_ID,
          paperId: PAPER_ID,
          paperChunkId: CHUNK_ID_1,
          claim: "Cross paper",
          quote: "Efektivitas intervensi mencapai 84%",
          actorUserId: ACTOR_ID,
        },
        { prisma },
      ),
    ).rejects.toMatchObject({ statusCode: 422 });

    // Wrong AnalysisRun paper rejected 422
    chunkRecord = { ...chunkRecord, paperId: PAPER_ID };
    sectionRecord = {
      id: SECTION_ID,
      analysisRun: {
        id: randomUUID(),
        paperId: OTHER_PAPER_ID,
        analysisType: "PAPER_ANALYSIS",
        comparisonItems: [],
      },
    };
    await expect(
      createChunkEvidenceCitation(
        {
          analysisSectionId: SECTION_ID,
          paperId: PAPER_ID,
          paperChunkId: CHUNK_ID_1,
          claim: "Run mismatch",
          quote: "Efektivitas intervensi mencapai 84%",
          actorUserId: ACTOR_ID,
        },
        { prisma },
      ),
    ).rejects.toMatchObject({ statusCode: 422 });
  });

  it("re-anchors matching quotes keeping VERIFIED, downgrades non-matching VERIFIED/UNVERIFIED to PENDING, keeps REJECTED, and handles file deletion", async () => {
    const citMatchedId = randomUUID();
    const citUnmatchedVerifiedId = randomUUID();
    const citUnmatchedRejectedId = randomUUID();

    const storedCitations = new Map<
      string,
      {
        id: string;
        paperId: string;
        paperChunkId: string | null;
        pageNumber: number | null;
        quote: string;
        verificationStatus: VerificationStatus;
      }
    >([
      [
        citMatchedId,
        {
          id: citMatchedId,
          paperId: PAPER_ID,
          paperChunkId: CHUNK_ID_1,
          pageNumber: 2,
          quote: "Exact reproducible experimental result on page two.",
          verificationStatus: "VERIFIED",
        },
      ],
      [
        citUnmatchedVerifiedId,
        {
          id: citUnmatchedVerifiedId,
          paperId: PAPER_ID,
          paperChunkId: CHUNK_ID_1,
          pageNumber: 2,
          quote: "Previous OCR reading that changed completely after re-extraction.",
          verificationStatus: "VERIFIED",
        },
      ],
      [
        citUnmatchedRejectedId,
        {
          id: citUnmatchedRejectedId,
          paperId: PAPER_ID,
          paperChunkId: CHUNK_ID_1,
          pageNumber: 2,
          quote: "Rejected misleading phrase.",
          verificationStatus: "REJECTED",
        },
      ],
    ]);

    const auditLogs: Array<Record<string, unknown>> = [];

    const tx = {
      evidenceCitation: {
        findMany: vi.fn(async () => Array.from(storedCitations.values())),
        update: vi.fn(
          async ({
            where,
            data,
          }: {
            where: { id: string };
            data: { paperChunkId?: string | null; verificationStatus?: VerificationStatus };
          }) => {
            const cur = storedCitations.get(where.id)!;
            const next = { ...cur, ...data };
            storedCitations.set(where.id, next);
            return next;
          },
        ),
      },
      auditLog: {
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          auditLogs.push(data);
          return data;
        }),
      },
    };

    const oldChunks: StoredPaperChunkRow[] = [
      {
        id: CHUNK_ID_1,
        paperId: PAPER_ID,
        paperFileId: FILE_ID,
        section: "Results",
        content: "old",
        pageNumber: 2,
        chunkIndex: 0,
        metadata: null,
      },
    ];

    // Note: quote of citUnmatchedVerifiedId only shares a partial word ("Previous OCR") -> must NOT count as match!
    const newChunks: StoredPaperChunkRow[] = [
      {
        id: CHUNK_ID_NEW,
        paperId: PAPER_ID,
        paperFileId: FILE_ID,
        section: "Results",
        content:
          "Overlap prefix. Exact reproducible experimental result on page two. Updated OCR text is different now.",
        pageNumber: 2,
        chunkIndex: 0,
        metadata: makeChunkMeta(2, 2, 16) as unknown as StoredPaperChunkRow["metadata"],
      },
    ];

    const swapRes = await reconcileCitationsOnChunkSwap({
      tx: tx as never,
      paperId: PAPER_ID,
      paperFileId: FILE_ID,
      oldChunks,
      newChunks,
      actorUserId: ACTOR_ID,
    });

    expect(swapRes).toEqual({ reanchoredCount: 1, detachedCount: 2 });

    // Identical quote re-anchored and stayed VERIFIED
    expect(storedCitations.get(citMatchedId)).toMatchObject({
      paperChunkId: CHUNK_ID_NEW,
      verificationStatus: "VERIFIED",
    });
    // Unmatched VERIFIED downgraded to PENDING & detached
    expect(storedCitations.get(citUnmatchedVerifiedId)).toMatchObject({
      paperChunkId: null,
      verificationStatus: "PENDING",
    });
    // REJECTED remained REJECTED & detached
    expect(storedCitations.get(citUnmatchedRejectedId)).toMatchObject({
      paperChunkId: null,
      verificationStatus: "REJECTED",
    });

    const downgradeAudit = auditLogs.find(
      (a) =>
        a.entityId === citUnmatchedVerifiedId &&
        a.action === "EVIDENCE_CITATION_REVERIFICATION_REQUIRED",
    );
    expect(downgradeAudit?.beforeState).toMatchObject({
      verificationStatus: "VERIFIED",
      paperChunkId: CHUNK_ID_1,
    });
    expect(downgradeAudit?.afterState).toMatchObject({
      verificationStatus: "PENDING",
      paperChunkId: null,
      reason: "RECHUNK_UNMATCHED_OR_EXTRACTION_CHANGED",
    });

    // Now test file deletion hook on the remaining anchored VERIFIED citation
    storedCitations.set(citMatchedId, {
      ...storedCitations.get(citMatchedId)!,
      paperChunkId: CHUNK_ID_NEW,
      verificationStatus: "VERIFIED",
    });
    tx.evidenceCitation.findMany = vi.fn(async () => [
      storedCitations.get(citMatchedId)!,
    ]);

    const detachedOnDelete = await detachCitationsBeforePaperFileDeletion(
      tx as never,
      { paperFileId: FILE_ID, actorUserId: ACTOR_ID },
    );
    expect(detachedOnDelete).toBe(1);
    expect(storedCitations.get(citMatchedId)).toMatchObject({
      paperChunkId: null,
      verificationStatus: "PENDING",
    });

    const deleteAudit = auditLogs[auditLogs.length - 1]!;
    expect(deleteAudit.action).toBe("EVIDENCE_CITATION_REVERIFICATION_REQUIRED");
    expect(deleteAudit.beforeState).toMatchObject({
      verificationStatus: "VERIFIED",
      paperChunkId: CHUNK_ID_NEW,
    });
    expect(deleteAudit.afterState).toMatchObject({
      verificationStatus: "PENDING",
      paperChunkId: null,
      editorialReviewRequired: true,
      reason: "SOURCE_FILE_DELETED",
    });
  });
});
