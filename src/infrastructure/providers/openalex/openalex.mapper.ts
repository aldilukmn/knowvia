import { logger } from "@/lib/logger";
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
  ProviderSearchResultSchema,
  type FieldProvenanceEntry,
  type NormalizedAuthor,
  type NormalizedOpenAccess,
  type NormalizedPaperMetadata,
  type OpenAccessStatus,
  type ProviderSearchResult,
} from "../provider.types";
import type { OpenAlexAuthorship, OpenAlexWork } from "./openalex.types";

const OPENALEX_WORK_ID_REGEX = /^W\d+$/i;
const OPENALEX_AUTHOR_ID_REGEX = /^A\d+$/i;
const OPENALEX_HOSTS = new Set([
  "openalex.org",
  "www.openalex.org",
  "api.openalex.org",
]);
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const MAX_ABSTRACT_POSITION = 50_000;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function trimToMaxOrNull(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }
  return trimmed.length > maxLength ? trimmed.slice(0, maxLength).trimEnd() : trimmed;
}

function isValidIsoDate(raw: unknown): string | null {
  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  if (!ISO_DATE_REGEX.test(trimmed)) {
    return null;
  }
  const parsed = new Date(`${trimmed}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toISOString().slice(0, 10) === trimmed ? trimmed : null;
}

/**
 * Validates and normalizes an OpenAlex Work ID (`W123456` or `https://openalex.org/W123456`).
 * Rejects path traversal, arbitrary external domains, query parameters, and fragments.
 */
export function normalizeOpenAlexWorkId(raw: unknown): string | null {
  if (typeof raw !== "string") {
    return null;
  }

  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.includes("..")) {
    return null;
  }

  if (OPENALEX_WORK_ID_REGEX.test(trimmed)) {
    return trimmed.toUpperCase();
  }

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (
        !OPENALEX_HOSTS.has(parsed.hostname.toLowerCase()) ||
        parsed.search.length > 0 ||
        parsed.hash.length > 0
      ) {
        return null;
      }
      const match = /^\/(?:works\/)?(W\d+)$/i.exec(parsed.pathname);
      return match?.[1] ? match[1].toUpperCase() : null;
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * Extracts canonical OpenAlex author ID (`A123456`) when available.
 */
export function normalizeOpenAlexAuthorId(raw: unknown): string | null {
  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  if (OPENALEX_AUTHOR_ID_REGEX.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (!OPENALEX_HOSTS.has(parsed.hostname.toLowerCase())) {
        return null;
      }
      const match = /^\/(?:authors\/)?(A\d+)$/i.exec(parsed.pathname);
      return match?.[1] ? match[1].toUpperCase() : null;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Reconstructs plain-text abstract from OpenAlex `abstract_inverted_index`.
 * Ignores out-of-range positions and returns `null` when unavailable.
 */
export function reconstructOpenAlexAbstract(
  invertedIndex: unknown,
): string | null {
  if (!isPlainObject(invertedIndex)) {
    return null;
  }

  const positionedWords: Array<{ position: number; word: string }> = [];

  for (const [word, positions] of Object.entries(invertedIndex)) {
    const cleanWord = word.trim();
    if (cleanWord.length === 0 || !Array.isArray(positions)) {
      continue;
    }

    for (const pos of positions) {
      if (
        typeof pos === "number" &&
        Number.isInteger(pos) &&
        pos >= 0 &&
        pos <= MAX_ABSTRACT_POSITION
      ) {
        positionedWords.push({ position: pos, word: cleanWord });
      }
    }
  }

  if (positionedWords.length === 0) {
    return null;
  }

  positionedWords.sort((a, b) => a.position - b.position);
  const joined = positionedWords.map((entry) => entry.word).join(" ");
  return stripUnsafeHtmlAndNormalizeText(joined);
}

function mapOpenAlexAuthors(authorshipsRaw: unknown): NormalizedAuthor[] {
  if (!Array.isArray(authorshipsRaw)) {
    return [];
  }

  const mapped: NormalizedAuthor[] = [];
  let order = 1;

  for (const item of authorshipsRaw) {
    if (!isPlainObject(item)) {
      continue;
    }
    const authorship = item as OpenAlexAuthorship;
    const rawName =
      trimToMaxOrNull(authorship.author?.display_name, 255) ??
      trimToMaxOrNull(authorship.raw_author_name, 255);

    if (!rawName) {
      continue;
    }

    const normalizedName = normalizeAuthorName(rawName);
    if (normalizedName.length === 0) {
      continue;
    }

    const affiliationSet = new Set<string>();
    if (Array.isArray(authorship.institutions)) {
      for (const inst of authorship.institutions) {
        if (isPlainObject(inst)) {
          const name = trimToMaxOrNull(inst.display_name, 255);
          if (name) {
            affiliationSet.add(name);
          }
        }
      }
    }
    if (Array.isArray(authorship.raw_affiliation_strings)) {
      for (const aff of authorship.raw_affiliation_strings) {
        const clean = trimToMaxOrNull(aff, 255);
        if (clean) {
          affiliationSet.add(clean);
        }
      }
    }

    mapped.push({
      name: rawName,
      normalizedName,
      authorOrder: order++,
      isCorresponding:
        typeof authorship.is_corresponding === "boolean"
          ? authorship.is_corresponding
          : null,
      orcid: normalizeOrcid(authorship.author?.orcid),
      externalId: normalizeOpenAlexAuthorId(authorship.author?.id),
      affiliations: Array.from(affiliationSet),
    });
  }

  return mapped;
}

function mapOpenAlexOpenAccess(work: OpenAlexWork): NormalizedOpenAccess {
  const isOpenAccess =
    typeof work.open_access?.is_oa === "boolean"
      ? work.open_access.is_oa
      : typeof work.best_oa_location?.is_oa === "boolean"
        ? work.best_oa_location.is_oa
        : null;

  let status: OpenAccessStatus | null = null;
  if (typeof work.open_access?.oa_status === "string") {
    const parsedStatus = OpenAccessStatusSchema.safeParse(
      work.open_access.oa_status.trim().toLowerCase(),
    );
    if (parsedStatus.success) {
      status = parsedStatus.data;
    }
  }

  const oaUrl =
    sanitizeHttpUrl(work.open_access?.oa_url) ??
    sanitizeHttpUrl(work.best_oa_location?.pdf_url) ??
    sanitizeHttpUrl(work.best_oa_location?.landing_page_url);

  // Never infer or invent licenses when OpenAlex omits explicit license metadata.
  const license =
    trimToMaxOrNull(work.best_oa_location?.license, 120) ??
    trimToMaxOrNull(work.primary_location?.license, 120);

  return {
    isOpenAccess,
    status,
    oaUrl,
    license,
  };
}

function buildOpenAlexPageRange(
  firstPageRaw: unknown,
  lastPageRaw: unknown,
): string | null {
  const firstPage = trimToMaxOrNull(firstPageRaw, 30);
  const lastPage = trimToMaxOrNull(lastPageRaw, 30);
  if (!firstPage && !lastPage) {
    return null;
  }
  if (firstPage && lastPage) {
    return firstPage === lastPage ? firstPage : `${firstPage}-${lastPage}`;
  }
  return firstPage ?? lastPage;
}

function normalizeProviderUpdatedAt(raw: unknown): string | null {
  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const isoCandidate = ISO_DATE_REGEX.test(trimmed)
    ? `${trimmed}T00:00:00.000Z`
    : trimmed;
  const parsed = new Date(isoCandidate);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function collectFieldsProvided(meta: {
  doi: string | null;
  subtitle: string | null;
  abstract: string | null;
  publicationYear: number | null;
  publicationDate: string | null;
  publisher: string | null;
  journalName: string | null;
  volume: string | null;
  issue: string | null;
  pageRange: string | null;
  paperType: string | null;
  language: string | null;
  authors: NormalizedAuthor[];
  citationCount: number | null;
  openAccess: NormalizedOpenAccess;
  landingPageUrl: string | null;
  pdfUrl: string | null;
}): string[] {
  const fields = ["externalId", "title"];
  if (meta.doi) fields.push("doi");
  if (meta.subtitle) fields.push("subtitle");
  if (meta.abstract) fields.push("abstract");
  if (meta.publicationYear !== null) fields.push("publicationYear");
  if (meta.publicationDate) fields.push("publicationDate");
  if (meta.publisher) fields.push("publisher");
  if (meta.journalName) fields.push("journalName");
  if (meta.volume) fields.push("volume");
  if (meta.issue) fields.push("issue");
  if (meta.pageRange) fields.push("pageRange");
  if (meta.paperType) fields.push("paperType");
  if (meta.language) fields.push("language");
  if (meta.authors.length > 0) fields.push("authors");
  if (meta.citationCount !== null) fields.push("citationCount");
  if (
    meta.openAccess.isOpenAccess !== null ||
    meta.openAccess.status !== null ||
    meta.openAccess.oaUrl !== null ||
    meta.openAccess.license !== null
  ) {
    fields.push("openAccess");
  }
  if (meta.landingPageUrl) fields.push("landingPageUrl");
  if (meta.pdfUrl) fields.push("pdfUrl");
  return fields;
}

function buildOpenAlexFieldAttribution(
  fieldsProvided: string[],
  retrievedAt: string,
  externalId: string,
  sourceUrl: string | null,
): Record<string, FieldProvenanceEntry> {
  const attribution: Record<string, FieldProvenanceEntry> = {};
  for (const field of fieldsProvided) {
    attribution[field] = {
      provider: "OPENALEX",
      origin: "PROVIDER",
      retrievedAt,
      externalId,
      sourceUrl,
    };
  }
  return attribution;
}

/**
 * Maps a single raw OpenAlex work object into Knowvia's normalized paper metadata contract.
 */
export function mapOpenAlexWorkToNormalizedPaper(
  rawWork: unknown,
  retrievedAt: string = new Date().toISOString(),
): NormalizedPaperMetadata {
  if (!isPlainObject(rawWork)) {
    throw new ResearchProviderError({
      provider: "OPENALEX",
      operation: "mapWork",
      category: "INVALID_RESPONSE",
      message: "OpenAlex work payload is not an object.",
    });
  }

  const work = rawWork as OpenAlexWork;
  const externalId = normalizeOpenAlexWorkId(work.id ?? work.ids?.openalex);
  if (!externalId) {
    throw new ResearchProviderError({
      provider: "OPENALEX",
      operation: "mapWork",
      category: "INVALID_RESPONSE",
      message: "OpenAlex work is missing a valid Work ID.",
    });
  }

  const title =
    stripUnsafeHtmlAndNormalizeText(work.title) ??
    stripUnsafeHtmlAndNormalizeText(work.display_name);

  if (!title) {
    throw new ResearchProviderError({
      provider: "OPENALEX",
      operation: "mapWork",
      category: "INVALID_RESPONSE",
      message: `OpenAlex work '${externalId}' is missing a title.`,
    });
  }

  const doi = normalizeDoi(work.doi ?? work.ids?.doi);
  const subtitle = null;
  const abstract = reconstructOpenAlexAbstract(work.abstract_inverted_index);

  const publicationYear =
    typeof work.publication_year === "number" &&
    Number.isInteger(work.publication_year) &&
    work.publication_year >= 1000 &&
    work.publication_year <= 2100
      ? work.publication_year
      : null;

  const publicationDate = isValidIsoDate(work.publication_date);
  const primarySource = isPlainObject(work.primary_location?.source)
    ? work.primary_location.source
    : null;
  const journalName = trimToMaxOrNull(primarySource?.display_name, 255);
  const publisher = trimToMaxOrNull(primarySource?.host_organization_name, 255);
  const volume = trimToMaxOrNull(work.biblio?.volume, 64);
  const issue = trimToMaxOrNull(work.biblio?.issue, 64);
  const pageRange = buildOpenAlexPageRange(
    work.biblio?.first_page,
    work.biblio?.last_page,
  );
  const paperType = trimToMaxOrNull(work.type, 100);
  const rawLang = trimToMaxOrNull(work.language, 16);
  const language = rawLang ? rawLang.toLowerCase() : null;

  const authors = mapOpenAlexAuthors(work.authorships);
  const citationCount =
    typeof work.cited_by_count === "number" &&
    Number.isInteger(work.cited_by_count) &&
    work.cited_by_count >= 0
      ? work.cited_by_count
      : null;

  const openAccess = mapOpenAlexOpenAccess(work);
  const landingPageUrl =
    sanitizeHttpUrl(work.primary_location?.landing_page_url) ??
    sanitizeHttpUrl(work.best_oa_location?.landing_page_url);
  const pdfUrl =
    sanitizeHttpUrl(work.best_oa_location?.pdf_url) ??
    sanitizeHttpUrl(work.primary_location?.pdf_url);

  const sourceUrl =
    sanitizeHttpUrl(work.id) ?? `https://openalex.org/${externalId}`;
  const providerUpdatedAt = normalizeProviderUpdatedAt(work.updated_date);

  const fieldsProvided = collectFieldsProvided({
    doi,
    subtitle,
    abstract,
    publicationYear,
    publicationDate,
    publisher,
    journalName,
    volume,
    issue,
    pageRange,
    paperType,
    language,
    authors,
    citationCount,
    openAccess,
    landingPageUrl,
    pdfUrl,
  });
  const fieldAttribution = buildOpenAlexFieldAttribution(
    fieldsProvided,
    retrievedAt,
    externalId,
    sourceUrl,
  );

  const normalized = NormalizedPaperMetadataSchema.safeParse({
    provider: "OPENALEX",
    externalId,
    doi,
    title,
    subtitle,
    abstract,
    publicationYear,
    publicationDate,
    publisher,
    journalName,
    volume,
    issue,
    pageRange,
    paperType,
    language,
    authors,
    citationCount,
    openAccess,
    landingPageUrl,
    pdfUrl,
    sourceUrl,
    provenance: {
      provider: "OPENALEX",
      retrievedAt,
      externalId,
      sourceUrl,
      providerUpdatedAt,
      fieldsProvided,
      fieldAttribution,
    },
  });

  if (!normalized.success) {
    throw new ResearchProviderError({
      provider: "OPENALEX",
      operation: "mapWork",
      category: "INVALID_RESPONSE",
      message: "Normalized OpenAlex work failed schema validation.",
      cause: normalized.error,
    });
  }

  return normalized.data;
}

/**
 * Maps an OpenAlex `/works` search response into a normalized paginated `ProviderSearchResult`.
 */
export function mapOpenAlexSearchResponse(
  rawResponse: unknown,
  query: string,
  page: number,
  perPage: number,
  retrievedAt: string = new Date().toISOString(),
): ProviderSearchResult {
  if (!isPlainObject(rawResponse) || !Array.isArray(rawResponse.results)) {
    throw new ResearchProviderError({
      provider: "OPENALEX",
      operation: "searchPapers",
      category: "INVALID_RESPONSE",
      message: "OpenAlex search response is missing a 'results' array.",
    });
  }

  const items: NormalizedPaperMetadata[] = [];

  rawResponse.results.forEach((entry, index) => {
    try {
      items.push(mapOpenAlexWorkToNormalizedPaper(entry, retrievedAt));
    } catch (error) {
      logger.warn(
        {
          event: "provider.openalex.malformed_search_item",
          provider: "OPENALEX",
          index,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
        "Skipped malformed OpenAlex work record during search mapping",
      );
    }
  });

  const meta = isPlainObject(rawResponse.meta) ? rawResponse.meta : null;
  const totalCount =
    meta &&
    typeof meta.count === "number" &&
    Number.isInteger(meta.count) &&
    meta.count >= 0
      ? meta.count
      : null;

  const hasNextPage =
    totalCount !== null
      ? page * perPage < totalCount
      : rawResponse.results.length >= perPage;

  return ProviderSearchResultSchema.parse({
    provider: "OPENALEX",
    query,
    items,
    pagination: {
      page,
      perPage,
      totalCount,
      hasNextPage,
    },
    retrievedAt,
  });
}
