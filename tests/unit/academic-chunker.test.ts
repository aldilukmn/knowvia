// @vitest-environment node
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  CHUNK_HARD_MAX_CHARS,
  CHUNK_OVERLAP_CHARS,
  CHUNKER_VERSION,
  PaperChunkMetadataV1Schema,
} from "@/lib/research/chunking/chunking-limits";
import { chunkExtractionDocument } from "@/lib/research/chunking/academic-chunker";
import type { ExtractionDocumentV1 } from "@/lib/research/extraction/extraction-limits";

const PAPER_ID = "11111111-1111-4111-8111-111111111111";
const FILE_ID = "22222222-2222-4222-8222-222222222222";
const EXTRACT_GEN_ID = "33333333-3333-4333-8333-333333333333";
const CHECKSUM = "a".repeat(64);

function makeDoc(
  pages: ExtractionDocumentV1["pages"],
  overrides: Partial<ExtractionDocumentV1> = {},
): ExtractionDocumentV1 {
  const usablePages = pages.filter(
    (p) => (p.method === "TEXT_LAYER" || p.method === "OCR") && p.alnumCount > 0,
  );
  return {
    schemaVersion: 1,
    paperId: PAPER_ID,
    paperFileId: FILE_ID,
    checksumSha256: CHECKSUM,
    generationId: EXTRACT_GEN_ID,
    overallMethod: "TEXT_LAYER",
    pageCount: pages.length,
    batchCountCompleted: 1,
    usablePageCount: usablePages.length,
    emptyPageCount: pages.filter((p) => p.method === "EMPTY").length,
    failedPageCount: pages.filter((p) => p.method === "FAILED").length,
    pendingOcrPageCount: 0,
    lowConfidencePageCount: 0,
    avgOcrConfidence: null,
    usableCharsTotal: usablePages.reduce((acc, p) => acc + p.alnumCount, 0),
    extractedAt: "2026-12-16T00:00:00.000Z",
    pages,
    ...overrides,
  };
}

function assertAllChunkInvariants(
  doc: ExtractionDocumentV1,
  result: ReturnType<typeof chunkExtractionDocument>,
): void {
  const pageByNumber = new Map(doc.pages.map((p) => [p.pageNumber, p]));

  for (let idx = 0; idx < result.chunks.length; idx += 1) {
    const chunk = result.chunks[idx]!;
    expect(chunk.chunkIndex).toBe(idx);
    expect(chunk.content.length).toBeGreaterThan(0);
    expect(chunk.content.length).toBeLessThanOrEqual(CHUNK_HARD_MAX_CHARS);
    expect(chunk.section.length).toBeLessThanOrEqual(120);

    const parsedMeta = PaperChunkMetadataV1Schema.parse(chunk.metadata);
    expect(parsedMeta.chunkerVersion).toBe(CHUNKER_VERSION);
    expect(parsedMeta.charCount).toBe(chunk.content.length);

    for (const seg of parsedMeta.sourceSegments) {
      const chunkSlice = chunk.content.slice(
        seg.chunkCharStart,
        seg.chunkCharEnd,
      );
      expect(seg.chunkCharEnd).toBeGreaterThan(seg.chunkCharStart);

      if (seg.origin === "DEHYPHENATED") {
        expect(seg.precision).toBe("APPROXIMATE");
      }

      if (seg.origin === "SYNTHETIC_SEPARATOR") {
        expect(seg.precision).toBe("UNAVAILABLE");
        expect(seg.sourceCharStart).toBeNull();
        expect(seg.sourceCharEnd).toBeNull();
      }

      if (seg.precision === "EXACT") {
        expect(seg.pageNumber).not.toBeNull();
        expect(seg.sourceCharStart).not.toBeNull();
        expect(seg.sourceCharEnd).not.toBeNull();
        const page = pageByNumber.get(seg.pageNumber!);
        expect(page).toBeDefined();
        const sourceSlice = page!.text.slice(
          seg.sourceCharStart!,
          seg.sourceCharEnd!,
        );
        expect(chunkSlice).toBe(sourceSlice);
      } else if (seg.precision === "UNAVAILABLE") {
        expect(seg.precision).not.toBe("EXACT");
      }
    }
  }
}

describe("academic-chunker (Phase 2.4C)", () => {
  it("strips repeating headers/footers and page numbers while keeping exact UTF-16 source offsets", () => {
    const page1 =
      "Knowvia Journal Vol. 1\n1. Introduction\nLiterasi ilmiah membantu pembaca mengevaluasi bukti riset secara kritis.\nPage 1";
    const page2 =
      "Knowvia Journal Vol. 2\nMetodologi penelitian mencakup observasi pada 120 partisipan (p < 0.05).\nPage 2";
    const page3 =
      "Knowvia Journal Vol. 3\nHasil penelitian menunjukkan peningkatan akurasi sebesar 24%.\nPage 3";

    const doc = makeDoc([
      {
        pageNumber: 1,
        method: "TEXT_LAYER",
        charCount: page1.length,
        alnumCount: 90,
        ocrConfidence: null,
        warning: null,
        text: page1,
      },
      {
        pageNumber: 2,
        method: "TEXT_LAYER",
        charCount: page2.length,
        alnumCount: 80,
        ocrConfidence: null,
        warning: null,
        text: page2,
      },
      {
        pageNumber: 3,
        method: "TEXT_LAYER",
        charCount: page3.length,
        alnumCount: 70,
        ocrConfidence: null,
        warning: null,
        text: page3,
      },
    ]);

    const res = chunkExtractionDocument(doc, {
      chunkGenerationId: randomUUID(),
      extractionArtifactKey: "papers/p/extractions/f/run.json",
      extractionStatusAtChunking: "COMPLETED",
    });

    expect(res.strippedHeaderFooterCount).toBeGreaterThanOrEqual(6);
    const joined = res.chunks.map((c) => c.content).join("\n");
    expect(joined).not.toContain("Knowvia Journal");
    expect(joined).not.toContain("Page 1");
    assertAllChunkInvariants(doc, res);
  });

  it("handles cross-page paragraphs, preserves separate sourcePages spans, and isolates EMPTY/FAILED gaps", () => {
    const p1 =
      "BAB I: PENDAHULUAN\n\nPenelitian longitudinal oleh Dr. Budi dan A. Rahman (2025) mengevaluasi dampak kurikulum literasi pada";
    const p2 =
      "kemampuan analisis bukti mahasiswa semester awal (Fig. 2, p < 0.05). Hasil awal konsisten di tiga universitas.";
    const p4 =
      "Temuan tambahan pada kelompok kontrol muncul setelah jeda halaman kosong.";

    const doc = makeDoc(
      [
        {
          pageNumber: 1,
          method: "TEXT_LAYER",
          charCount: p1.length,
          alnumCount: 100,
          ocrConfidence: null,
          warning: null,
          text: p1,
        },
        {
          pageNumber: 2,
          method: "OCR",
          charCount: p2.length,
          alnumCount: 95,
          ocrConfidence: 87.5,
          warning: null,
          text: p2,
        },
        {
          pageNumber: 3,
          method: "FAILED",
          charCount: 0,
          alnumCount: 0,
          ocrConfidence: null,
          warning: "OCR_TIMEOUT",
          text: "",
        },
        {
          pageNumber: 4,
          method: "EMPTY",
          charCount: 0,
          alnumCount: 0,
          ocrConfidence: null,
          warning: null,
          text: "",
        },
        {
          pageNumber: 5,
          method: "OCR",
          charCount: p4.length,
          alnumCount: 60,
          ocrConfidence: 41.2,
          warning: "LOW_CONFIDENCE",
          text: p4,
        },
      ],
      { overallMethod: "HYBRID" },
    );

    const res = chunkExtractionDocument(doc, {
      chunkGenerationId: randomUUID(),
      extractionArtifactKey: "papers/p/extractions/f/run.json",
      extractionStatusAtChunking: "PARTIAL",
    });

    expect(res.missingPages).toEqual([3, 4]);
    const crossChunk = res.chunks.find(
      (c) =>
        c.content.includes("pada kemampuan") &&
        c.content.includes("tiga universitas"),
    );
    expect(crossChunk).toBeDefined();
    expect(crossChunk!.metadata.startPage).toBe(1);
    expect(crossChunk!.metadata.endPage).toBe(2);
    expect(crossChunk!.metadata.sourcePages.map((sp) => sp.pageNumber)).toEqual([
      1, 2,
    ]);
    expect(crossChunk!.metadata.partialExtractionCoverage).toBe(true);

    // Ensure abbreviation guard did not break on "Dr.", "A.", "Fig."
    expect(res.chunks.some((c) => c.content.endsWith("Dr."))).toBe(false);
    expect(res.chunks.some((c) => c.content.endsWith("Fig."))).toBe(false);
    assertAllChunkInvariants(doc, res);
  });

  it("classifies REFERENCES and APPENDIX separately and prevents overlap across section boundaries", () => {
    const longBodySentence =
      "Studi eksperimental (Smith et al., 2024; Ahmad dkk., 2023) mengamati respons peserta secara terukur. ";
    const p1 = `1. Methodology\n\n${longBodySentence.repeat(16)}\n\nReferences\n\n1. Smith, J. (2024). Evidence discovery. DOI: 10.1000/test1.\n\n2. Ahmad, R. (2023). Literasi sains Indonesia. DOI: 10.1000/test2.\n\nAppendix A: Questionnaires\n\nLampiran kuesioner lengkap berisi dua belas indikator evaluasi.`;

    const doc = makeDoc([
      {
        pageNumber: 1,
        method: "TEXT_LAYER",
        charCount: p1.length,
        alnumCount: 1500,
        ocrConfidence: null,
        warning: null,
        text: p1,
      },
    ]);

    const res = chunkExtractionDocument(doc, {
      chunkGenerationId: randomUUID(),
      extractionArtifactKey: "papers/p/extractions/f/run.json",
      extractionStatusAtChunking: "COMPLETED",
    });

    const methodChunks = res.chunks.filter(
      (c) => c.blockType === "PROSE" && c.section.includes("Methodology"),
    );
    const refChunks = res.chunks.filter((c) => c.blockType === "REFERENCES");
    const appChunks = res.chunks.filter((c) => c.blockType === "APPENDIX");

    expect(methodChunks.length).toBeGreaterThanOrEqual(2);
    expect(methodChunks[1]!.metadata.overlap.hasOverlapPrefix).toBe(true);
    expect(methodChunks[1]!.metadata.overlap.overlapCharCount).toBeLessThanOrEqual(
      CHUNK_OVERLAP_CHARS,
    );
    expect(
      methodChunks[1]!.metadata.sourceSegments.some((s) => s.isOverlap),
    ).toBe(true);

    expect(refChunks.length).toBeGreaterThanOrEqual(1);
    expect(refChunks[0]!.metadata.overlap.hasOverlapPrefix).toBe(false);
    expect(appChunks.length).toBeGreaterThanOrEqual(1);
    assertAllChunkInvariants(doc, res);
  });

  it("classifies TABLE_LIKE, EQUATION_HEAVY, FOOTNOTE_LIKE, and returns empty chunks for EMPTY docs", () => {
    const p1 =
      "Table Summary\nColA | ColB | Mean\nRow1 | 12 | 0.45\n\nα + β = ∑x_i ± σ ≥ 0.05 (n = 30)\n\n[1] Lihat lampiran metode untuk rincian kalibrasi.";
    const doc = makeDoc([
      {
        pageNumber: 1,
        method: "TEXT_LAYER",
        charCount: p1.length,
        alnumCount: 80,
        ocrConfidence: null,
        warning: null,
        text: p1,
      },
    ]);

    const res = chunkExtractionDocument(doc, {
      chunkGenerationId: randomUUID(),
      extractionArtifactKey: "papers/p/extractions/f/run.json",
      extractionStatusAtChunking: "COMPLETED",
    });

    const types = new Set(res.chunks.map((c) => c.blockType));
    expect(types.has("TABLE_LIKE")).toBe(true);
    expect(types.has("EQUATION_HEAVY")).toBe(true);
    expect(types.has("FOOTNOTE_LIKE")).toBe(true);
    assertAllChunkInvariants(doc, res);

    const emptyDoc = makeDoc([
      {
        pageNumber: 1,
        method: "EMPTY",
        charCount: 0,
        alnumCount: 0,
        ocrConfidence: null,
        warning: null,
        text: "",
      },
    ]);
    const emptyRes = chunkExtractionDocument(emptyDoc, {
      chunkGenerationId: randomUUID(),
      extractionArtifactKey: "papers/p/extractions/f/run.json",
      extractionStatusAtChunking: "COMPLETED",
    });
    expect(emptyRes.chunks).toEqual([]);
  });

  it("satisfies UTF-16 EXACT/APPROXIMATE/UNAVAILABLE property invariants across Unicode, repeated whitespace, de-hyphenation, long prose, and surrogate pairs", () => {
    const cases: string[][] = [
      // 1. De-hyphenation + repeated spaces + Indonesian diacritics & punctuation
      [
        "Penelitian inter-\nnasional oleh tim Indonesia menunjukkan   korelasi positif (r = 0,78; hlm. 14). Peng-\nukuran diulang dua kali.",
      ],
      // 2. Surrogate-pair math symbols + Unicode Latin + oversized monolithic paragraph > 1800 chars
      [
        "Analisis vektor 𝐀·𝐁 ≥ 0 dengan kata kunci \"efektivitas pembelajaran\" (Müller & Sari, 2025). " +
          "Data observasi kelas kontrol dan eksperimen mencakup variabel berulang; ".repeat(
            32,
          ),
      ],
      // 3. Multi-page wrapping + de-hyphenation + overlap
      [
        "1. Hasil Penelitian\n\nPengaruh intervensi berbasis bukti diamati pada\nkelompok perlakuan secara kon-\nsisten. " +
          "Temuan ini selaras dengan studi terdahulu. ".repeat(28),
        "Kelanjutan analisis pada subkelompok usia lanjut   menunjukkan variasi bermakna (Tab. 3). " +
          "Validasi silang memperkuat kesimpulan utama.",
      ],
    ];

    for (const pageTexts of cases) {
      const doc = makeDoc(
        pageTexts.map((txt, idx) => ({
          pageNumber: idx + 1,
          method: idx % 2 === 0 ? "TEXT_LAYER" : "OCR",
          charCount: txt.length,
          alnumCount: txt.replace(/[^a-zA-Z0-9]/g, "").length,
          ocrConfidence: idx % 2 === 0 ? null : 91.5,
          warning: null,
          text: txt,
        })),
      );

      const res = chunkExtractionDocument(doc, {
        chunkGenerationId: randomUUID(),
        extractionArtifactKey: "papers/p/extractions/f/run.json",
        extractionStatusAtChunking: "COMPLETED",
      });

      expect(res.chunks.length).toBeGreaterThan(0);
      assertAllChunkInvariants(doc, res);

      // Verify de-hyphenation joined cleanly as APPROXIMATE and never EXACT
      const allSegs = res.chunks.flatMap((c) => c.metadata.sourceSegments);
      for (const seg of allSegs.filter((s) => s.origin === "DEHYPHENATED")) {
        expect(seg.precision).toBe("APPROXIMATE");
      }
      for (const seg of allSegs.filter((s) => s.origin === "NORMALIZED")) {
        expect(seg.precision).toBe("APPROXIMATE");
      }
    }
  });
});
