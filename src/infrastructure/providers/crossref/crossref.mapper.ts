import {
  normalizeAuthorName,
  normalizeDoi,
  normalizeOrcid,
  sanitizeHttpUrl,
  stripUnsafeHtmlAndNormalizeText,
} from "../doi";
import { ResearchProviderError } from "../provider.errors";
import {
  NormalizedPaperMetadataSchema,
  type FieldProvenanceEntry,
  type NormalizedAuthor,
  type NormalizedPaperMetadata,
} from "../provider.types";
import type { CrossrefDateParts, CrossrefWork } from "./crossref.types";

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function trimToMaxOrNull(value: unknown, maxLength: number): string | null {
  const cleaned = stripUnsafeHtmlAndNormalizeText(value);
  if (!cleaned) {
    return null;
  }
  return cleaned.length > maxLength
    ? cleaned.slice(0, maxLength).trimEnd()
    : cleaned;
}

function extractCrossrefDate(work: CrossrefWork): {
  publicationYear: number | null;
  publicationDate: string | null;
} {
  const candidates: Array<CrossrefDateParts | null | undefined> = [
    work.issued,
    work["published-online"],
    work["published-print"],
  ];

  for (const candidate of candidates) {
    const firstParts = candidate?.["date-parts"]?.[0];
    if (!Array.isArray(firstParts) || firstParts.length === 0) {
      continue;
    }
    const year = firstParts[0];
    if (
      typeof year !== "number" ||
      !Number.isInteger(year) ||
      year < 1000 ||
      year > 2100
    ) {
      continue;
    }

    const month = firstParts[1];
    const day = firstParts[2];
    if (
      typeof month === "number" &&
      typeof day === "number" &&
      Number.isInteger(month) &&
      Number.isInteger(day) &&
      month >= 1 &&
      month <= 12 &&
      day >= 1 &&
      day <= 31
    ) {
      const iso = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const parsed = new Date(`${iso}T00:00:00.000Z`);
      if (!Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === iso) {
        return { publicationYear: year, publicationDate: iso };
      }
    }

    return { publicationYear: year, publicationDate: null };
  }

  return { publicationYear: null, publicationDate: null };
}

function mapCrossrefAuthors(rawAuthors: unknown): NormalizedAuthor[] {
  if (!Array.isArray(rawAuthors)) {
    return [];
  }

  const authors: NormalizedAuthor[] = [];
  let order = 1;

  for (const item of rawAuthors) {
    if (!isPlainObject(item)) {
      continue;
    }
    const given = stripUnsafeHtmlAndNormalizeText(item.given);
    const family = stripUnsafeHtmlAndNormalizeText(item.family);
    const combined =
      given && family
        ? `${given} ${family}`
        : trimToMaxOrNull(item.name, 255) ?? given ?? family;

    if (!combined) {
      continue;
    }

    const normalizedName = normalizeAuthorName(combined);
    if (normalizedName.length === 0) {
      continue;
    }

    const affiliations: string[] = [];
    if (Array.isArray(item.affiliation)) {
      for (const aff of item.affiliation) {
        if (isPlainObject(aff)) {
          const affName = trimToMaxOrNull(aff.name, 255);
          if (affName && !affiliations.includes(affName)) {
            affiliations.push(affName);
          }
        }
      }
    }

    authors.push({
      name: combined.slice(0, 255),
      normalizedName,
      authorOrder: order++,
      isCorresponding: null,
      orcid: normalizeOrcid(item.ORCID),
      externalId: null,
      affiliations,
    });
  }

  return authors;
}

/**
 * Maps a Crossref `/works/{doi}` response envelope or message into `NormalizedPaperMetadata`.
 */
export function mapCrossrefWorkToNormalizedPaper(
  rawEnvelopeOrWork: unknown,
  retrievedAt: string = new Date().toISOString(),
): NormalizedPaperMetadata {
  if (!isPlainObject(rawEnvelopeOrWork)) {
    throw new ResearchProviderError({
      provider: "CROSSREF",
      operation: "mapWork",
      category: "INVALID_RESPONSE",
      message: "Crossref payload is not an object.",
    });
  }

  const work = (
    isPlainObject(rawEnvelopeOrWork.message)
      ? rawEnvelopeOrWork.message
      : rawEnvelopeOrWork
  ) as CrossrefWork;

  const doi = normalizeDoi(work.DOI);
  if (!doi) {
    throw new ResearchProviderError({
      provider: "CROSSREF",
      operation: "mapWork",
      category: "INVALID_RESPONSE",
      message: "Crossref work is missing a valid DOI.",
    });
  }

  const title = stripUnsafeHtmlAndNormalizeText(work.title?.[0]);
  if (!title) {
    throw new ResearchProviderError({
      provider: "CROSSREF",
      operation: "mapWork",
      category: "INVALID_RESPONSE",
      message: `Crossref work '${doi}' is missing a title.`,
    });
  }

  const subtitle = trimToMaxOrNull(work.subtitle?.[0], 500);
  const abstract = stripUnsafeHtmlAndNormalizeText(work.abstract);
  const dateInfo = extractCrossrefDate(work);
  const publisher = trimToMaxOrNull(work.publisher, 255);
  const journalName = trimToMaxOrNull(work["container-title"]?.[0], 255);
  const volume = trimToMaxOrNull(work.volume, 64);
  const issue = trimToMaxOrNull(work.issue, 64);
  const pageRange = trimToMaxOrNull(work.page, 64);
  const paperType = trimToMaxOrNull(work.type, 100);
  const rawLang = trimToMaxOrNull(work.language, 16);
  const language = rawLang ? rawLang.toLowerCase() : null;
  const authors = mapCrossrefAuthors(work.author);

  const citationCount =
    typeof work["is-referenced-by-count"] === "number" &&
    Number.isInteger(work["is-referenced-by-count"]) &&
    work["is-referenced-by-count"] >= 0
      ? work["is-referenced-by-count"]
      : null;

  const license = trimToMaxOrNull(work.license?.[0]?.URL, 120);
  const landingPageUrl = sanitizeHttpUrl(work.URL);
  const sourceUrl = `https://api.crossref.org/works/${encodeURIComponent(doi)}`;

  const fieldsProvided = ["externalId", "title", "doi"];
  if (subtitle) fieldsProvided.push("subtitle");
  if (abstract) fieldsProvided.push("abstract");
  if (dateInfo.publicationYear !== null) fieldsProvided.push("publicationYear");
  if (dateInfo.publicationDate) fieldsProvided.push("publicationDate");
  if (publisher) fieldsProvided.push("publisher");
  if (journalName) fieldsProvided.push("journalName");
  if (volume) fieldsProvided.push("volume");
  if (issue) fieldsProvided.push("issue");
  if (pageRange) fieldsProvided.push("pageRange");
  if (paperType) fieldsProvided.push("paperType");
  if (language) fieldsProvided.push("language");
  if (authors.length > 0) fieldsProvided.push("authors");
  if (citationCount !== null) fieldsProvided.push("citationCount");
  if (license) fieldsProvided.push("license");
  if (landingPageUrl) fieldsProvided.push("landingPageUrl");

  const fieldAttribution: Record<string, FieldProvenanceEntry> = {};
  for (const field of fieldsProvided) {
    fieldAttribution[field] = {
      provider: "CROSSREF",
      origin: "PROVIDER",
      retrievedAt,
      externalId: doi,
      sourceUrl,
    };
  }

  return NormalizedPaperMetadataSchema.parse({
    provider: "CROSSREF",
    externalId: doi,
    doi,
    title,
    subtitle,
    abstract,
    publicationYear: dateInfo.publicationYear,
    publicationDate: dateInfo.publicationDate,
    publisher,
    journalName,
    volume,
    issue,
    pageRange,
    paperType,
    language,
    authors,
    citationCount,
    openAccess: {
      isOpenAccess: null,
      status: null,
      oaUrl: null,
      license,
    },
    landingPageUrl,
    pdfUrl: null,
    sourceUrl,
    provenance: {
      provider: "CROSSREF",
      retrievedAt,
      externalId: doi,
      sourceUrl,
      fieldsProvided,
      fieldAttribution,
    },
  });
}
