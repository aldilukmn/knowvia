import { createHash } from "node:crypto";
import { z } from "zod";
import {
  ContentDocumentV1Schema,
  type ContentBlock,
  type ContentDocumentV1,
} from "./content-blocks.schema";

const UuidSchema = z.string().uuid();

export interface SourceEvidenceCitationInput {
  readonly id?: string | null;
  readonly paperId?: string | null;
  readonly pageNumber?: number | null;
  readonly quote?: string | null;
  readonly claim?: string | null;
}

export interface SourcePaperReferenceInput {
  readonly paperId?: string | null;
  readonly pageNumber?: number | null;
  readonly quote?: string | null;
  readonly label?: string | null;
}

export interface MapAnalysisContentOptions {
  readonly seedKey: string;
  readonly evidenceCitations?: readonly SourceEvidenceCitationInput[];
  readonly paperReferences?: readonly SourcePaperReferenceInput[];
}

export interface AnalysisSectionSourceInput {
  readonly id?: string;
  readonly sectionType?: string;
  readonly simpleContent: string;
  readonly detailedContent: string;
  readonly academicContent: string;
}

export interface MappedEditorialSectionContent {
  readonly simpleContent: ContentDocumentV1;
  readonly detailedContent: ContentDocumentV1;
  readonly academicContent: ContentDocumentV1;
}

/**
 * Generates a deterministic, valid ContentBlock ID (`^[a-zA-Z0-9_-]{4,64}$`).
 */
export function generateStableBlockId(
  prefix: string,
  seedKey: string,
  index: number,
): string {
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 12) || "blk";
  const digest = createHash("sha256")
    .update(`${seedKey}:${safePrefix}:${index}`)
    .digest("hex")
    .slice(0, 12);
  return `${safePrefix}-${digest}`;
}

function isValidUuid(value: unknown): value is string {
  return typeof value === "string" && UuidSchema.safeParse(value).success;
}

function clampString(value: string, maxLength: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= maxLength) {
    return trimmed;
  }
  return trimmed.slice(0, maxLength).trimEnd();
}

function parseMarkdownLinesToBlocks(
  markdownText: string,
  seedKey: string,
): ContentBlock[] {
  const lines = markdownText.split(/\r?\n/);
  const blocks: ContentBlock[] = [];
  let blockIndex = 0;

  let paragraphLines: string[] = [];
  let listItems: string[] = [];
  let listStyle: "ordered" | "unordered" | null = null;
  let quoteLines: string[] = [];

  const flushParagraph = () => {
    const joined = paragraphLines.join(" ").trim();
    paragraphLines = [];
    if (!joined) {
      return;
    }
    blocks.push({
      id: generateStableBlockId("par", seedKey, blockIndex++),
      type: "paragraph",
      data: {
        text: clampString(joined, 10000),
      },
    });
  };

  const flushList = () => {
    if (listItems.length === 0 || !listStyle) {
      listItems = [];
      listStyle = null;
      return;
    }
    const boundedItems = listItems
      .slice(0, 50)
      .map((item) => clampString(item, 2000))
      .filter((item) => item.length > 0);
    if (boundedItems.length > 0) {
      blocks.push({
        id: generateStableBlockId("lst", seedKey, blockIndex++),
        type: "list",
        data: {
          style: listStyle,
          items: boundedItems,
        },
      });
    }
    listItems = [];
    listStyle = null;
  };

  const flushQuote = () => {
    const joined = quoteLines.join(" ").trim();
    quoteLines = [];
    if (!joined) {
      return;
    }
    blocks.push({
      id: generateStableBlockId("qt", seedKey, blockIndex++),
      type: "blockquote",
      data: {
        text: clampString(joined, 2000),
      },
    });
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (line.length === 0) {
      flushParagraph();
      flushList();
      flushQuote();
      continue;
    }

    if (/^---+$/.test(line)) {
      flushParagraph();
      flushList();
      flushQuote();
      blocks.push({
        id: generateStableBlockId("div", seedKey, blockIndex++),
        type: "divider",
        data: {},
      });
      continue;
    }

    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(line);
    if (headingMatch) {
      flushParagraph();
      flushList();
      flushQuote();
      const rawLevel = headingMatch[1]?.length ?? 2;
      const level: 2 | 3 | 4 = rawLevel <= 2 ? 2 : rawLevel === 3 ? 3 : 4;
      const text = clampString(headingMatch[2] ?? "", 300);
      if (text.length > 0) {
        blocks.push({
          id: generateStableBlockId("hdg", seedKey, blockIndex++),
          type: "heading",
          data: { level, text },
        });
      }
      continue;
    }

    const quoteMatch = /^>\s?(.*)$/.exec(line);
    if (quoteMatch) {
      flushParagraph();
      flushList();
      const text = (quoteMatch[1] ?? "").trim();
      if (text.length > 0) {
        quoteLines.push(text);
      }
      continue;
    }

    const unorderedMatch = /^[-*]\s+(.+)$/.exec(line);
    if (unorderedMatch) {
      flushParagraph();
      flushQuote();
      if (listStyle && listStyle !== "unordered") {
        flushList();
      }
      listStyle = "unordered";
      const item = (unorderedMatch[1] ?? "").trim();
      if (item.length > 0) {
        listItems.push(item);
      }
      continue;
    }

    const orderedMatch = /^\d+\.\s+(.+)$/.exec(line);
    if (orderedMatch) {
      flushParagraph();
      flushQuote();
      if (listStyle && listStyle !== "ordered") {
        flushList();
      }
      listStyle = "ordered";
      const item = (orderedMatch[1] ?? "").trim();
      if (item.length > 0) {
        listItems.push(item);
      }
      continue;
    }

    flushList();
    flushQuote();
    paragraphLines.push(line);
  }

  flushParagraph();
  flushList();
  flushQuote();

  return blocks;
}

/**
 * One-way converter: converts AI-generated analysis Markdown text and optional
 * existing EvidenceCitation / Paper reference records into an editorial
 * ContentDocumentV1 without mutating input objects or fabricating evidence IDs.
 */
export function mapMarkdownTextToContentDocument(
  markdownText: string,
  options: MapAnalysisContentOptions,
): ContentDocumentV1 {
  const blocks = parseMarkdownLinesToBlocks(markdownText, options.seedKey);
  let citationIndex = blocks.length;

  for (const evidence of options.evidenceCitations ?? []) {
    if (!isValidUuid(evidence.paperId)) {
      // Never invent a paperId when missing or invalid.
      continue;
    }

    const pageNumber =
      typeof evidence.pageNumber === "number" &&
      Number.isInteger(evidence.pageNumber) &&
      evidence.pageNumber >= 1
        ? evidence.pageNumber
        : undefined;
    const quote =
      typeof evidence.quote === "string" && evidence.quote.trim().length > 0
        ? clampString(evidence.quote, 1500)
        : undefined;
    const label =
      typeof evidence.claim === "string" && evidence.claim.trim().length > 0
        ? clampString(evidence.claim, 200)
        : undefined;

    if (isValidUuid(evidence.id)) {
      blocks.push({
        id: generateStableBlockId("cit", options.seedKey, citationIndex++),
        type: "citation",
        data: {
          kind: "evidence",
          paperId: evidence.paperId,
          evidenceCitationId: evidence.id,
          ...(pageNumber !== undefined ? { pageNumber } : {}),
          ...(quote !== undefined ? { quote } : {}),
          ...(label !== undefined ? { label } : {}),
        },
      });
    } else {
      // Missing EvidenceCitation record: safely emit as non-evidence reference.
      blocks.push({
        id: generateStableBlockId("cit", options.seedKey, citationIndex++),
        type: "citation",
        data: {
          kind: "reference",
          paperId: evidence.paperId,
          ...(pageNumber !== undefined ? { pageNumber } : {}),
          ...(quote !== undefined ? { quote } : {}),
          ...(label !== undefined ? { label } : {}),
        },
      });
    }
  }

  for (const ref of options.paperReferences ?? []) {
    if (!isValidUuid(ref.paperId)) {
      continue;
    }
    const pageNumber =
      typeof ref.pageNumber === "number" &&
      Number.isInteger(ref.pageNumber) &&
      ref.pageNumber >= 1
        ? ref.pageNumber
        : undefined;
    const quote =
      typeof ref.quote === "string" && ref.quote.trim().length > 0
        ? clampString(ref.quote, 1500)
        : undefined;
    const label =
      typeof ref.label === "string" && ref.label.trim().length > 0
        ? clampString(ref.label, 200)
        : undefined;

    blocks.push({
      id: generateStableBlockId("ref", options.seedKey, citationIndex++),
      type: "citation",
      data: {
        kind: "reference",
        paperId: ref.paperId,
        ...(pageNumber !== undefined ? { pageNumber } : {}),
        ...(quote !== undefined ? { quote } : {}),
        ...(label !== undefined ? { label } : {}),
      },
    });
  }

  return ContentDocumentV1Schema.parse({
    version: 1,
    blocks,
  });
}

/**
 * Converts all three depths of an AI AnalysisSection into independent
 * editorial ContentDocumentV1 objects without mutating the source section.
 */
export function mapAnalysisSectionToEditorialContent(
  section: AnalysisSectionSourceInput,
  options: {
    readonly evidenceCitations?: readonly SourceEvidenceCitationInput[];
    readonly paperReferences?: readonly SourcePaperReferenceInput[];
  } = {},
): MappedEditorialSectionContent {
  const baseSeed = section.id ?? section.sectionType ?? "analysis-section";

  return {
    simpleContent: mapMarkdownTextToContentDocument(section.simpleContent, {
      seedKey: `${baseSeed}:simple`,
      paperReferences: options.paperReferences,
    }),
    detailedContent: mapMarkdownTextToContentDocument(section.detailedContent, {
      seedKey: `${baseSeed}:detailed`,
      evidenceCitations: options.evidenceCitations,
      paperReferences: options.paperReferences,
    }),
    academicContent: mapMarkdownTextToContentDocument(section.academicContent, {
      seedKey: `${baseSeed}:academic`,
      evidenceCitations: options.evidenceCitations,
      paperReferences: options.paperReferences,
    }),
  };
}
