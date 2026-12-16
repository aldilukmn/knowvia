import type { PublicLocale } from "@/lib/deep-dive/types";

export interface IndexabilityDecision {
  indexable: boolean;
  robots: "index, follow" | "noindex, follow";
  reason: string;
}

export interface PaperIndexabilityInput {
  title: string;
  abstract: string | null;
  doi: string | null;
  landingPageUrl: string | null;
  publicationYear: number | null;
  journalName: string | null;
  publisher: string | null;
  isCurated: boolean;
  authorCount: number;
  publishedDeepDiveCount: number;
}

export interface TopicIndexabilityInput {
  locale: PublicLocale;
  name: string;
  description: string | null;
  publishedDeepDiveCount: number;
  eligiblePaperCount: number;
}

const PLACEHOLDER_TITLES = new Set([
  "untitled",
  "no title",
  "unknown",
  "unknown title",
  "n/a",
  "na",
  "none",
  "null",
  "test",
  "placeholder",
  "tbd",
  "draft",
]);

const PLACEHOLDER_ABSTRACT_PREFIXES = [
  "no abstract",
  "abstract not available",
  "abstract unavailable",
  "not provided",
  "none available",
  "n/a",
  "placeholder",
];

const PLACEHOLDER_TOPIC_TEXT = new Set([
  "coming soon",
  "tbd",
  "n/a",
  "na",
  "none",
  "null",
  "placeholder",
  "test",
  "draft",
]);

export function normalizeSeoText(raw: string | null | undefined): string {
  if (!raw) {
    return "";
  }
  return raw.normalize("NFC").replace(/\s+/g, " ").trim();
}

function hasAlphanumericContent(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text);
}

/**
 * Validates that a scholarly title is non-empty and non-placeholder without enforcing
 * a rigid character/word-count minimum that would drop legitimate short/acronym titles
 * (e.g., "CRISPR-Cas9", "AlphaFold 2", "MicroRNA-21").
 */
export function isValidScholarlyTitle(rawTitle: string): boolean {
  const normalized = normalizeSeoText(rawTitle);
  if (normalized.length < 3 || !hasAlphanumericContent(normalized)) {
    return false;
  }
  return !PLACEHOLDER_TITLES.has(normalized.toLowerCase());
}

function hasSubstantiveAbstract(rawAbstract: string | null): boolean {
  const normalized = normalizeSeoText(rawAbstract);
  if (normalized.length < 100) {
    return false;
  }
  const lower = normalized.toLowerCase();
  if (
    PLACEHOLDER_ABSTRACT_PREFIXES.some(
      (prefix) => lower === prefix || lower.startsWith(`${prefix}.`) || lower.startsWith(`${prefix}:`),
    )
  ) {
    return false;
  }
  const wordCount = normalized.split(/\s+/).filter(Boolean).length;
  return wordCount >= 18;
}

function countProvenanceSignals(input: PaperIndexabilityInput): number {
  let count = 0;
  if (input.authorCount >= 1) {
    count += 1;
  }
  if (
    normalizeSeoText(input.doi).length > 0 ||
    normalizeSeoText(input.landingPageUrl).length > 0
  ) {
    count += 1;
  }
  if (
    input.publicationYear !== null ||
    normalizeSeoText(input.journalName).length > 0 ||
    normalizeSeoText(input.publisher).length > 0
  ) {
    count += 1;
  }
  return count;
}

/**
 * Authoritative shared paper indexability gate used identically by both
 * `/[locale]/papers/[id]` page metadata and `src/app/sitemap.ts`.
 */
export function evaluatePaperIndexability(
  input: PaperIndexabilityInput,
): IndexabilityDecision {
  if (!isValidScholarlyTitle(input.title)) {
    return {
      indexable: false,
      robots: "noindex, follow",
      reason: "INVALID_OR_PLACEHOLDER_TITLE",
    };
  }

  if (input.isCurated) {
    return {
      indexable: true,
      robots: "index, follow",
      reason: "CURATED_PAPER",
    };
  }

  if (input.publishedDeepDiveCount >= 1) {
    return {
      indexable: true,
      robots: "index, follow",
      reason: "LINKED_PUBLISHED_DEEP_DIVE",
    };
  }

  if (!hasSubstantiveAbstract(input.abstract)) {
    return {
      indexable: false,
      robots: "noindex, follow",
      reason: "INSUFFICIENT_ABSTRACT",
    };
  }

  if (countProvenanceSignals(input) < 2) {
    return {
      indexable: false,
      robots: "noindex, follow",
      reason: "INSUFFICIENT_PROVENANCE_SIGNALS",
    };
  }

  return {
    indexable: true,
    robots: "index, follow",
    reason: "SUBSTANTIVE_METADATA_AND_PROVENANCE",
  };
}

/**
 * Resolves the single canonical UI presentation locale for a scholarly paper
 * whose title/abstract metadata is stored in one primary language.
 */
export function resolvePaperCanonicalLocale(
  language: string | null | undefined,
): PublicLocale {
  const normalized = language?.trim().toLowerCase() ?? "";
  if (
    normalized === "en" ||
    normalized.startsWith("en-") ||
    normalized.startsWith("en_")
  ) {
    return "en";
  }
  return "id";
}

function hasSubstantiveTopicDescription(rawDescription: string | null): boolean {
  const normalized = normalizeSeoText(rawDescription);
  if (normalized.length < 40 || !hasAlphanumericContent(normalized)) {
    return false;
  }
  const lower = normalized.toLowerCase();
  if (PLACEHOLDER_TOPIC_TEXT.has(lower)) {
    return false;
  }
  const wordCount = normalized.split(/\s+/).filter(Boolean).length;
  return wordCount >= 6;
}

/**
 * Authoritative shared Topic indexability gate used identically by both
 * `/[locale]/topics/[slug]` page metadata and `src/app/sitemap.ts`.
 */
export function evaluateTopicIndexability(
  input: TopicIndexabilityInput,
): IndexabilityDecision {
  const normalizedName = normalizeSeoText(input.name);
  if (
    normalizedName.length < 2 ||
    !hasAlphanumericContent(normalizedName) ||
    PLACEHOLDER_TITLES.has(normalizedName.toLowerCase()) ||
    PLACEHOLDER_TOPIC_TEXT.has(normalizedName.toLowerCase())
  ) {
    return {
      indexable: false,
      robots: "noindex, follow",
      reason: "INVALID_TOPIC_NAME",
    };
  }

  if (input.publishedDeepDiveCount >= 1) {
    return {
      indexable: true,
      robots: "index, follow",
      reason: "HAS_PUBLISHED_DEEP_DIVE",
    };
  }

  const substantiveDesc = hasSubstantiveTopicDescription(input.description);
  if (input.eligiblePaperCount >= 1 && substantiveDesc) {
    return {
      indexable: true,
      robots: "index, follow",
      reason: "HAS_DESCRIPTION_AND_ELIGIBLE_PAPER",
    };
  }

  if (input.eligiblePaperCount >= 3) {
    return {
      indexable: true,
      robots: "index, follow",
      reason: "HAS_MULTIPLE_ELIGIBLE_PAPERS",
    };
  }

  if (input.eligiblePaperCount === 0) {
    return {
      indexable: false,
      robots: "noindex, follow",
      reason: "EMPTY_TOPIC",
    };
  }

  return {
    indexable: false,
    robots: "noindex, follow",
    reason: "INSUFFICIENT_TOPIC_CONTENT",
  };
}
