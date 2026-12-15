import type {
  ContentDocumentV1,
  SectionContentLike,
} from "./content-blocks.schema";

export const READING_WPM = 200;

export interface CalculateReadingTimeOptions {
  readonly locale?: "id" | "en";
  readonly wordsPerMinute?: number;
}

function stripInlineMarkdownAndUrls(text: string): string {
  return text
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[`*_~>#]/g, " ")
    .trim();
}

function isDocumentLike(value: unknown): value is ContentDocumentV1 {
  return (
    value !== null &&
    typeof value === "object" &&
    "blocks" in value &&
    Array.isArray((value as { blocks: unknown }).blocks)
  );
}

/**
 * Extracts only human-readable text from a ContentDocumentV1, excluding raw JSON keys,
 * block IDs, UUIDs, LaTeX math syntax, and dividers.
 */
export function extractReadableTextFromDocument(
  document: ContentDocumentV1,
): string {
  const segments: string[] = [];

  for (const block of document.blocks) {
    switch (block.type) {
      case "heading":
      case "paragraph":
        segments.push(stripInlineMarkdownAndUrls(block.data.text));
        break;
      case "image":
        segments.push(block.data.alt);
        break;
      case "image_caption":
        segments.push(block.data.text);
        if (block.data.credit) {
          segments.push(block.data.credit);
        }
        break;
      case "table":
        if (block.data.caption) {
          segments.push(block.data.caption);
        }
        segments.push(block.data.headers.join(" "));
        for (const row of block.data.rows) {
          segments.push(row.join(" "));
        }
        break;
      case "chart":
        segments.push(block.data.title);
        if (block.data.sourceNote) {
          segments.push(block.data.sourceNote);
        }
        break;
      case "blockquote":
        segments.push(stripInlineMarkdownAndUrls(block.data.text));
        if (block.data.attribution) {
          segments.push(block.data.attribution);
        }
        break;
      case "citation":
        if (block.data.label) {
          segments.push(block.data.label);
        }
        if (block.data.quote) {
          segments.push(block.data.quote);
        }
        break;
      case "callout":
        if (block.data.title) {
          segments.push(block.data.title);
        }
        segments.push(stripInlineMarkdownAndUrls(block.data.text));
        break;
      case "list":
        for (const item of block.data.items) {
          segments.push(stripInlineMarkdownAndUrls(item));
        }
        break;
      case "math":
      case "divider":
        // Raw LaTeX commands and visual dividers are excluded from prose word count.
        break;
    }
  }

  return segments.join(" ").trim();
}

export function countReadableWords(text: string): number {
  const cleaned = text.trim();
  if (cleaned.length === 0) {
    return 0;
  }
  return cleaned
    .split(/\s+/)
    .filter((token) => /[a-zA-Z0-9\u00C0-\u024F]/.test(token)).length;
}

/**
 * Calculates estimated reading time in minutes (minimum 1 minute, 200 WPM baseline)
 * using readable content from `detailedContent` when passed Deep Dive sections, or
 * directly from a ContentDocumentV1 / array of ContentDocumentV1.
 */
export function calculateReadingTimeMinutes(
  input:
    | ContentDocumentV1
    | readonly ContentDocumentV1[]
    | readonly SectionContentLike[],
  options: CalculateReadingTimeOptions = {},
): number {
  const wpm =
    options.wordsPerMinute && options.wordsPerMinute > 0
      ? options.wordsPerMinute
      : READING_WPM;

  const docs: ContentDocumentV1[] = [];
  if (!Array.isArray(input)) {
    if (isDocumentLike(input)) {
      docs.push(input);
    }
  } else {
    for (const item of input) {
      if (isDocumentLike(item)) {
        docs.push(item);
      } else if (item !== null && typeof item === "object") {
        const section = item as SectionContentLike;
        // Blueprint v1.1.2 Section 7.8: readingTime per translation is computed from detailedContent.
        if (isDocumentLike(section.detailedContent)) {
          docs.push(section.detailedContent);
        }
      }
    }
  }

  let totalWords = 0;
  for (const doc of docs) {
    totalWords += countReadableWords(extractReadableTextFromDocument(doc));
  }

  return Math.max(1, Math.ceil(totalWords / wpm));
}
