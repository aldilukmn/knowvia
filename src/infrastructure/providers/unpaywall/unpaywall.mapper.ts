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
  OpenAccessStatusSchema,
  type FieldProvenanceEntry,
  type NormalizedAuthor,
  type NormalizedPaperMetadata,
  type OpenAccessStatus,
} from "../provider.types";
import type { UnpaywallWork } from "./unpaywall.types";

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

function mapUnpaywallAuthors(rawAuthors: unknown): NormalizedAuthor[] {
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
    const name =
      given && family ? `${given} ${family}` : given ?? family;
    if (!name) {
      continue;
    }
    const normalizedName = normalizeAuthorName(name);
    if (!normalizedName) {
      continue;
    }
    authors.push({
      name: name.slice(0, 255),
      normalizedName,
      authorOrder: order++,
      isCorresponding:
        typeof item.is_corresponding === "boolean" ? item.is_corresponding : null,
      orcid: normalizeOrcid(item.ORCID),
      externalId: null,
      affiliations: [],
    });
  }
  return authors;
}

/**
 * Maps an Unpaywall `/v2/{doi}` response into Knowvia's canonical normalized contract,
 * strictly preserving `is_oa: boolean | null` without coercing unknown to `false`.
 */
export function mapUnpaywallWorkToNormalizedPaper(
  rawWork: unknown,
  retrievedAt: string = new Date().toISOString(),
): NormalizedPaperMetadata {
  if (!isPlainObject(rawWork)) {
    throw new ResearchProviderError({
      provider: "UNPAYWALL",
      operation: "mapWork",
      category: "INVALID_RESPONSE",
      message: "Unpaywall payload is not an object.",
    });
  }

  const work = rawWork as UnpaywallWork;
  const doi = normalizeDoi(work.doi);
  if (!doi) {
    throw new ResearchProviderError({
      provider: "UNPAYWALL",
      operation: "mapWork",
      category: "INVALID_RESPONSE",
      message: "Unpaywall work is missing a valid DOI.",
    });
  }

  const title = stripUnsafeHtmlAndNormalizeText(work.title) ?? doi;
  const publicationYear =
    typeof work.year === "number" &&
    Number.isInteger(work.year) &&
    work.year >= 1000 &&
    work.year <= 2100
      ? work.year
      : null;

  const publicationDate =
    typeof work.published_date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(work.published_date.trim())
      ? work.published_date.trim()
      : null;

  const isOpenAccess = typeof work.is_oa === "boolean" ? work.is_oa : null;
  let status: OpenAccessStatus | null = null;
  if (typeof work.oa_status === "string") {
    const parsedStatus = OpenAccessStatusSchema.safeParse(
      work.oa_status.trim().toLowerCase(),
    );
    if (parsedStatus.success) {
      status = parsedStatus.data;
    }
  }

  const pdfUrl = sanitizeHttpUrl(work.best_oa_location?.url_for_pdf);
  const oaUrl =
    pdfUrl ??
    sanitizeHttpUrl(work.best_oa_location?.url) ??
    sanitizeHttpUrl(work.best_oa_location?.url_for_landing_page);
  const landingPageUrl = sanitizeHttpUrl(
    work.best_oa_location?.url_for_landing_page,
  );
  const license = trimToMaxOrNull(work.best_oa_location?.license, 120);
  const sourceUrl = `https://api.unpaywall.org/v2/${encodeURIComponent(doi)}`;

  const publisher = trimToMaxOrNull(work.publisher, 255);
  const journalName = trimToMaxOrNull(work.journal_name, 255);
  const authors = mapUnpaywallAuthors(work.z_authors);

  const fieldsProvided = ["externalId", "title", "doi"];
  if (publicationYear !== null) fieldsProvided.push("publicationYear");
  if (publicationDate) fieldsProvided.push("publicationDate");
  if (publisher) fieldsProvided.push("publisher");
  if (journalName) fieldsProvided.push("journalName");
  if (authors.length > 0) fieldsProvided.push("authors");
  if (
    isOpenAccess !== null ||
    status !== null ||
    oaUrl !== null ||
    license !== null
  ) {
    fieldsProvided.push("openAccess");
  }
  if (status !== null) fieldsProvided.push("oaStatus");
  if (oaUrl !== null) fieldsProvided.push("oaUrl");
  if (license !== null) fieldsProvided.push("license");
  if (pdfUrl !== null) fieldsProvided.push("pdfUrl");
  if (landingPageUrl !== null) fieldsProvided.push("landingPageUrl");

  const fieldAttribution: Record<string, FieldProvenanceEntry> = {};
  for (const field of fieldsProvided) {
    fieldAttribution[field] = {
      provider: "UNPAYWALL",
      origin: "PROVIDER",
      retrievedAt,
      externalId: doi,
      sourceUrl,
    };
  }

  return NormalizedPaperMetadataSchema.parse({
    provider: "UNPAYWALL",
    externalId: doi,
    doi,
    title,
    subtitle: null,
    abstract: null,
    publicationYear,
    publicationDate,
    publisher,
    journalName,
    volume: null,
    issue: null,
    pageRange: null,
    paperType: null,
    language: null,
    authors,
    citationCount: null,
    openAccess: {
      isOpenAccess,
      status,
      oaUrl,
      license,
    },
    landingPageUrl,
    pdfUrl,
    sourceUrl,
    provenance: {
      provider: "UNPAYWALL",
      retrievedAt,
      externalId: doi,
      sourceUrl,
      fieldsProvided,
      fieldAttribution,
    },
  });
}
