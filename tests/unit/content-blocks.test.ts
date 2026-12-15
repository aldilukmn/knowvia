import { describe, expect, it } from "vitest";
import {
  ContentDocumentMigrationError,
  ContentDocumentV1Schema,
  calculateReadingTimeMinutes,
  extractCitationRefs,
  extractReadableTextFromDocument,
  generateStableBlockId,
  mapAnalysisSectionToEditorialContent,
  mapMarkdownTextToContentDocument,
  migrateContentDocument,
  type ContentDocumentV1,
} from "@/lib/content";

const PAPER_ID_A = "50000000-0000-4000-8000-000000000001";
const PAPER_ID_B = "50000000-0000-4000-8000-000000000002";
const EVIDENCE_ID_1 = "62000000-0000-4000-8000-000000000001";
const EVIDENCE_ID_2 = "62000000-0000-4000-8000-000000000002";

function makeAllTwelveBlocksDoc(): ContentDocumentV1 {
  return {
    version: 1,
    blocks: [
      { id: "blk-01", type: "heading", data: { level: 2, text: "Findings Overview" } },
      { id: "blk-02", type: "paragraph", data: { text: "Sample **empirical** paragraph." } },
      {
        id: "blk-03",
        type: "image",
        data: {
          storageKey: "knowvia-media/sample.png",
          alt: "Retention curve chart",
          width: 1200,
          height: 675,
        },
      },
      {
        id: "blk-04",
        type: "image_caption",
        data: {
          text: "Week-12 retention summary",
          credit: "Knowvia Editorial",
          targetBlockId: "blk-03",
        },
      },
      {
        id: "blk-05",
        type: "table",
        data: {
          caption: "Summary metrics",
          headers: ["Group", "Mean"],
          rows: [
            ["Intervention", "79.4"],
            ["Control", "66.8"],
          ],
        },
      },
      {
        id: "blk-06",
        type: "chart",
        data: {
          chartType: "bar",
          title: "Score Comparison",
          xKey: "group",
          yKeys: ["mean"],
          data: [
            { group: "A", mean: 79.4 },
            { group: "B", mean: 66.8 },
          ],
          sourceNote: "Table 2",
        },
      },
      {
        id: "blk-07",
        type: "blockquote",
        data: {
          text: "Retrieval practice outperformed re-reading.",
          attribution: "Sari & Miller, 2025",
        },
      },
      {
        id: "blk-08",
        type: "citation",
        data: {
          kind: "reference",
          paperId: PAPER_ID_B,
          pageNumber: 3,
          label: "Background context",
        },
      },
      {
        id: "blk-09",
        type: "citation",
        data: {
          kind: "evidence",
          paperId: PAPER_ID_A,
          evidenceCitationId: EVIDENCE_ID_1,
          pageNumber: 6,
          quote: "Cohort scored 79.4%.",
          label: "Verified primary result",
        },
      },
      {
        id: "blk-10",
        type: "callout",
        data: {
          variant: "limitation",
          title: "Scope limitation",
          text: "Single university cohort.",
        },
      },
      {
        id: "blk-11",
        type: "math",
        data: { latex: "d = 0.62", displayMode: true },
      },
      {
        id: "blk-12",
        type: "list",
        data: { style: "unordered", items: ["First point", "Second point"] },
      },
      { id: "blk-13", type: "divider", data: {} },
    ],
  };
}

describe("ContentDocumentV1 Schema (content-blocks.schema.ts)", () => {
  it("validates a full ContentDocument v1 containing all 12 official block types", () => {
    const doc = makeAllTwelveBlocksDoc();
    const parsed = ContentDocumentV1Schema.safeParse(doc);
    expect(parsed.success).toBe(true);
    const blockTypes = new Set(doc.blocks.map((b) => b.type));
    expect(blockTypes.size).toBe(12);
  });

  it("rejects invalid root version, invalid block type, missing fields, and unknown fields", () => {
    expect(
      ContentDocumentV1Schema.safeParse({ version: 2, blocks: [] }).success,
    ).toBe(false);

    expect(
      ContentDocumentV1Schema.safeParse({
        version: 1,
        blocks: [{ id: "blk-01", type: "video", data: {} }],
      }).success,
    ).toBe(false);

    expect(
      ContentDocumentV1Schema.safeParse({
        version: 1,
        blocks: [{ id: "blk-01", type: "paragraph", data: {} }],
      }).success,
    ).toBe(false);

    expect(
      ContentDocumentV1Schema.safeParse({
        version: 1,
        extraProp: true,
        blocks: [],
      }).success,
    ).toBe(false);

    expect(
      ContentDocumentV1Schema.safeParse({
        version: 1,
        blocks: [
          {
            id: "blk-01",
            type: "image",
            data: { storageKey: "data:image/png;base64,AAAA", alt: "Inline" },
          },
        ],
      }).success,
    ).toBe(false);
  });

  it("enforces block ID format and uniqueness within one document", () => {
    expect(
      ContentDocumentV1Schema.safeParse({
        version: 1,
        blocks: [{ id: "ab", type: "divider", data: {} }],
      }).success,
    ).toBe(false);

    expect(
      ContentDocumentV1Schema.safeParse({
        version: 1,
        blocks: [{ id: "bad id!", type: "divider", data: {} }],
      }).success,
    ).toBe(false);

    const dupResult = ContentDocumentV1Schema.safeParse({
      version: 1,
      blocks: [
        { id: "same-id", type: "divider", data: {} },
        { id: "same-id", type: "paragraph", data: { text: "Duplicate ID" } },
      ],
    });
    expect(dupResult.success).toBe(false);
  });

  it("enforces table cell dimensions and chart point/yKey limits", () => {
    expect(
      ContentDocumentV1Schema.safeParse({
        version: 1,
        blocks: [
          {
            id: "tbl-01",
            type: "table",
            data: {
              headers: ["Col A", "Col B"],
              rows: [["Only one cell"]],
            },
          },
        ],
      }).success,
    ).toBe(false);

    const tooManyPoints = Array.from({ length: 201 }, (_, idx) => ({
      x: idx,
      y: idx * 2,
    }));
    expect(
      ContentDocumentV1Schema.safeParse({
        version: 1,
        blocks: [
          {
            id: "cht-01",
            type: "chart",
            data: {
              chartType: "line",
              title: "Too many points",
              xKey: "x",
              yKeys: ["y"],
              data: tooManyPoints,
            },
          },
        ],
      }).success,
    ).toBe(false);

    expect(
      ContentDocumentV1Schema.safeParse({
        version: 1,
        blocks: [
          {
            id: "cht-02",
            type: "chart",
            data: {
              chartType: "bar",
              title: "Too many yKeys",
              xKey: "x",
              yKeys: ["a", "b", "c", "d", "e", "f"],
              data: [{ x: "1", a: 1 }],
            },
          },
        ],
      }).success,
    ).toBe(false);
  });

  it("enforces strict CitationBlockSchema discriminated union (reference vs evidence)", () => {
    // evidence without evidenceCitationId -> rejected
    expect(
      ContentDocumentV1Schema.safeParse({
        version: 1,
        blocks: [
          {
            id: "cit-01",
            type: "citation",
            data: { kind: "evidence", paperId: PAPER_ID_A, quote: "Manual quote" },
          },
        ],
      }).success,
    ).toBe(false);

    // evidence with non-UUID evidenceCitationId -> rejected
    expect(
      ContentDocumentV1Schema.safeParse({
        version: 1,
        blocks: [
          {
            id: "cit-02",
            type: "citation",
            data: {
              kind: "evidence",
              paperId: PAPER_ID_A,
              evidenceCitationId: "not-a-uuid",
            },
          },
        ],
      }).success,
    ).toBe(false);

    // reference with forbidden evidenceCitationId -> rejected
    expect(
      ContentDocumentV1Schema.safeParse({
        version: 1,
        blocks: [
          {
            id: "cit-03",
            type: "citation",
            data: {
              kind: "reference",
              paperId: PAPER_ID_A,
              evidenceCitationId: EVIDENCE_ID_1,
            },
          },
        ],
      }).success,
    ).toBe(false);

    // citation containing prohibited journal metadata -> rejected (.strict())
    expect(
      ContentDocumentV1Schema.safeParse({
        version: 1,
        blocks: [
          {
            id: "cit-04",
            type: "citation",
            data: {
              kind: "reference",
              paperId: PAPER_ID_A,
              doi: "10.5555/forbidden",
            },
          },
        ],
      }).success,
    ).toBe(false);

    // invalid paperId UUID -> rejected
    expect(
      ContentDocumentV1Schema.safeParse({
        version: 1,
        blocks: [
          {
            id: "cit-05",
            type: "citation",
            data: { kind: "reference", paperId: "bad-uuid" },
          },
        ],
      }).success,
    ).toBe(false);
  });

  it("extracts deduplicated citation references across all depths and handles empty docs", () => {
    expect(extractCitationRefs({ version: 1, blocks: [] })).toEqual({
      paperIds: [],
      evidenceCitationIds: [],
      evidenceLinks: [],
    });

    const refs = extractCitationRefs([
      {
        simpleContent: {
          version: 1,
          blocks: [
            { id: "s-01", type: "paragraph", data: { text: "Simple" } },
            {
              id: "s-02",
              type: "citation",
              data: { kind: "reference", paperId: PAPER_ID_B },
            },
          ],
        },
        detailedContent: makeAllTwelveBlocksDoc(),
        academicContent: {
          version: 1,
          blocks: [
            {
              id: "a-01",
              type: "citation",
              data: {
                kind: "evidence",
                paperId: PAPER_ID_A,
                evidenceCitationId: EVIDENCE_ID_2,
              },
            },
          ],
        },
      },
    ]);

    expect(refs.paperIds).toEqual([PAPER_ID_B, PAPER_ID_A]);
    expect(refs.evidenceCitationIds).toEqual([EVIDENCE_ID_1, EVIDENCE_ID_2]);
    expect(refs.evidenceLinks).toEqual([
      { paperId: PAPER_ID_A, evidenceCitationId: EVIDENCE_ID_1 },
      { paperId: PAPER_ID_A, evidenceCitationId: EVIDENCE_ID_2 },
    ]);
  });
});

describe("Content Mapper (content-blocks.mapper.ts)", () => {
  it("maps Markdown headings, lists, blockquotes, paragraphs, and valid citations cleanly", () => {
    const markdown = [
      "## Summary Heading",
      "",
      "First factual paragraph.",
      "",
      "> Quoted finding from authors",
      "",
      "- Point one",
      "- Point two",
    ].join("\n");

    const mapped = mapMarkdownTextToContentDocument(markdown, {
      seedKey: "run-1:findings",
      evidenceCitations: [
        {
          id: EVIDENCE_ID_1,
          paperId: PAPER_ID_A,
          pageNumber: 4,
          quote: "Exact evidence quote",
          claim: "Verified claim",
        },
        {
          // Missing evidence record ID -> must NOT become kind: "evidence"
          id: null,
          paperId: PAPER_ID_B,
          pageNumber: 7,
          claim: "Reference only",
        },
        {
          // Invalid paperId -> must be skipped, never fabricated
          id: EVIDENCE_ID_2,
          paperId: "invalid-paper-id",
        },
      ],
    });

    expect(ContentDocumentV1Schema.safeParse(mapped).success).toBe(true);
    expect(mapped.blocks.map((b) => b.type)).toEqual([
      "heading",
      "paragraph",
      "blockquote",
      "list",
      "citation",
      "citation",
    ]);

    const evidenceBlock = mapped.blocks[4];
    const refBlock = mapped.blocks[5];
    expect(evidenceBlock?.type).toBe("citation");
    if (evidenceBlock?.type === "citation") {
      expect(evidenceBlock.data.kind).toBe("evidence");
    }
    if (refBlock?.type === "citation") {
      expect(refBlock.data.kind).toBe("reference");
    }

    // Stable deterministic IDs
    expect(generateStableBlockId("par", "seed", 0)).toBe(
      generateStableBlockId("par", "seed", 0),
    );
  });

  it("preserves source analysis section immutably and handles empty text", () => {
    const source = {
      id: "section-123",
      sectionType: "FINDINGS",
      simpleContent: "",
      detailedContent: "## Detailed\n\nObserved effect size 0.62.",
      academicContent: "1. First\n2. Second",
    };
    const snapshot = JSON.stringify(source);

    const result = mapAnalysisSectionToEditorialContent(source);

    expect(JSON.stringify(source)).toBe(snapshot);
    expect(result.simpleContent.blocks).toEqual([]);
    expect(result.detailedContent.blocks[0]?.type).toBe("heading");
    expect(result.academicContent.blocks[0]?.type).toBe("list");
  });
});

describe("Content Migrator (content-blocks.migrator.ts)", () => {
  it("validates version 1 and rejects malformed or unsupported versions", () => {
    const valid = makeAllTwelveBlocksDoc();
    expect(migrateContentDocument(valid)).toEqual(valid);

    expect(() => migrateContentDocument(null)).toThrowError(
      ContentDocumentMigrationError,
    );
    expect(() => migrateContentDocument([])).toThrow(/MALFORMED|object/i);

    let futureCode = "";
    try {
      migrateContentDocument({ version: 2, blocks: [] });
    } catch (error) {
      if (error instanceof ContentDocumentMigrationError) {
        futureCode = error.code;
      }
    }
    expect(futureCode).toBe("UNSUPPORTED_VERSION");

    let invalidCode = "";
    try {
      migrateContentDocument({
        version: 1,
        blocks: [{ id: "bad", type: "paragraph", data: { text: "" } }],
      });
    } catch (error) {
      if (error instanceof ContentDocumentMigrationError) {
        invalidCode = error.code;
      }
    }
    expect(invalidCode).toBe("INVALID_DOCUMENT");
  });
});

describe("Reading Time Calculator (reading-time.ts)", () => {
  it("enforces minimum 1 minute on empty content and computes ID vs EN independently", () => {
    expect(calculateReadingTimeMinutes({ version: 1, blocks: [] })).toBe(1);

    const shortIdDoc: ContentDocumentV1 = {
      version: 1,
      blocks: [
        {
          id: "id-01",
          type: "paragraph",
          data: { text: Array.from({ length: 210 }, () => "kata").join(" ") },
        },
        {
          id: "id-02",
          type: "math",
          // Raw LaTeX must be excluded from prose word count
          data: {
            latex: Array.from({ length: 400 }, () => "\\alpha_i").join(" "),
            displayMode: true,
          },
        },
        { id: "id-03", type: "divider", data: {} },
      ],
    };

    const longEnDoc: ContentDocumentV1 = {
      version: 1,
      blocks: [
        {
          id: "en-01",
          type: "paragraph",
          data: { text: Array.from({ length: 450 }, () => "word").join(" ") },
        },
      ],
    };

    const idMinutes = calculateReadingTimeMinutes(
      [{ simpleContent: longEnDoc, detailedContent: shortIdDoc }],
      { locale: "id" },
    );
    const enMinutes = calculateReadingTimeMinutes(
      [{ simpleContent: shortIdDoc, detailedContent: longEnDoc }],
      { locale: "en" },
    );

    expect(idMinutes).toBe(2); // 210 words -> ceil(210/200) = 2 (ignores 400 math tokens)
    expect(enMinutes).toBe(3); // 450 words -> ceil(450/200) = 3
    expect(idMinutes).not.toBe(enMinutes);

    const extracted = extractReadableTextFromDocument(makeAllTwelveBlocksDoc());
    expect(extracted).toContain("Findings Overview");
    expect(extracted).toContain("Cohort scored 79.4%.");
    expect(extracted).not.toContain(PAPER_ID_A);
    expect(extracted).not.toContain(EVIDENCE_ID_1);
  });
});
