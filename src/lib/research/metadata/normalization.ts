import {
  isValidOrcidChecksum,
  normalizeAuthorName,
  normalizeDoi,
  normalizeOrcid,
  sanitizeHttpUrl,
  stripUnsafeHtmlAndNormalizeText,
} from "@/infrastructure/providers/doi";
import {
  NormalizedPaperMetadataSchema,
  type FieldProvenanceEntry,
  type NormalizedAuthor,
  type NormalizedPaperMetadata,
} from "@/infrastructure/providers/provider.types";

export {
  isValidOrcidChecksum,
  normalizeAuthorName,
  normalizeDoi,
  normalizeOrcid,
  sanitizeHttpUrl,
  stripUnsafeHtmlAndNormalizeText,
};

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const YEAR_MONTH_REGEX = /^(\d{4})-\d{2}$/;
const YEAR_ONLY_REGEX = /^(\d{4})$/;
const MIN_YEAR = 1000;
const MAX_YEAR = 2100;

export interface NormalizedPublicationDateInfo {
  publicationDate: string | null;
  publicationYear: number | null;
}

/**
 * Produces a lowercase, diacritic-free, punctuation-neutral title string
 * for deterministic comparison and conservative bibliographic matching.
 */
export function normalizeTitleForComparison(raw: string): string {
  const cleaned = stripUnsafeHtmlAndNormalizeText(raw) ?? "";
  if (cleaned.length === 0) {
    return "";
  }

  return cleaned
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const TRACKING_QUERY_PARAMS = new Set([
  "fbclid",
  "gclid",
  "mc_cid",
  "mc_eid",
  "ref",
]);

/**
 * Normalizes an external HTTP/HTTPS URL into a canonical comparison key
 * by normalizing scheme/host case, removing default ports and tracking params,
 * dropping fragments, and removing redundant trailing slashes.
 */
export function normalizeUrlForComparison(raw: unknown): string | null {
  const sanitized = sanitizeHttpUrl(raw);
  if (!sanitized) {
    return null;
  }

  const parsed = new URL(sanitized);
  parsed.hash = "";

  if (
    (parsed.protocol === "http:" && parsed.port === "80") ||
    (parsed.protocol === "https:" && parsed.port === "443")
  ) {
    parsed.port = "";
  }

  const keysToDelete: string[] = [];
  parsed.searchParams.forEach((_value, key) => {
    const lower = key.toLowerCase();
    if (lower.startsWith("utm_") || TRACKING_QUERY_PARAMS.has(lower)) {
      keysToDelete.push(key);
    }
  });
  for (const key of keysToDelete) {
    parsed.searchParams.delete(key);
  }
  parsed.searchParams.sort();

  if (parsed.pathname.length > 1) {
    parsed.pathname = parsed.pathname.replace(/\/+$/g, "") || "/";
  }

  return parsed.toString();
}

function parseValidYear(raw: unknown): number | null {
  if (typeof raw === "number") {
    return Number.isInteger(raw) && raw >= MIN_YEAR && raw <= MAX_YEAR
      ? raw
      : null;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!/^\d{4}$/.test(trimmed)) {
      return null;
    }
    const num = Number.parseInt(trimmed, 10);
    return num >= MIN_YEAR && num <= MAX_YEAR ? num : null;
  }
  return null;
}

function parseValidIsoDate(raw: unknown): string | null {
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
  if (parsed.toISOString().slice(0, 10) !== trimmed) {
    return null;
  }
  const year = Number.parseInt(trimmed.slice(0, 4), 10);
  return year >= MIN_YEAR && year <= MAX_YEAR ? trimmed : null;
}

/**
 * Normalizes `publicationDate` (`YYYY-MM-DD`) and `publicationYear` (`1000..2100`),
 * preserving unknown as `null` while deriving missing `publicationYear` from a valid ISO date.
 */
export function normalizePublicationDateInfo(input: {
  publicationDate?: unknown;
  publicationYear?: unknown;
}): NormalizedPublicationDateInfo {
  const isoDate = parseValidIsoDate(input.publicationDate);
  let year = parseValidYear(input.publicationYear);

  if (year === null && isoDate) {
    year = Number.parseInt(isoDate.slice(0, 4), 10);
  }

  if (year === null && typeof input.publicationDate === "string") {
    const trimmed = input.publicationDate.trim();
    const ymMatch = YEAR_MONTH_REGEX.exec(trimmed);
    const yOnlyMatch = YEAR_ONLY_REGEX.exec(trimmed);
    const candidateYear = ymMatch?.[1] ?? yOnlyMatch?.[1];
    if (candidateYear) {
      year = parseValidYear(candidateYear);
    }
  }

  return {
    publicationDate: isoDate,
    publicationYear: year,
  };
}

function normalizeTextCap(raw: unknown, maxLength: number): string | null {
  const cleaned = stripUnsafeHtmlAndNormalizeText(raw);
  if (!cleaned) {
    return null;
  }
  return cleaned.length > maxLength
    ? cleaned.slice(0, maxLength).trimEnd()
    : cleaned;
}

/**
 * Normalizes pagination ranges (`firstPage`, `lastPage`, or `pageRange`) into
 * canonical hyphenated strings (for example `10-25`) capped at 64 characters.
 */
export function normalizePageRange(input: {
  firstPage?: unknown;
  lastPage?: unknown;
  pageRange?: unknown;
}): string | null {
  const first = normalizeTextCap(input.firstPage, 30);
  const last = normalizeTextCap(input.lastPage, 30);

  if (first || last) {
    const combined =
      first && last ? (first === last ? first : `${first}-${last}`) : (first ?? last);
    return combined ? combined.slice(0, 64) : null;
  }

  const raw = normalizeTextCap(input.pageRange, 64);
  if (!raw) {
    return null;
  }

  const normalized = raw
    .replace(/[–—−]/g, "-")
    .replace(/\s*-\s*/g, "-")
    .trim();

  return normalized.length > 0 ? normalized.slice(0, 64) : null;
}

/**
 * Normalizes and conservatively deduplicates author entries while preserving 1-based ordering.
 */
export function normalizeCanonicalAuthors(
  rawAuthors: ReadonlyArray<NormalizedAuthor>,
): NormalizedAuthor[] {
  const deduped: NormalizedAuthor[] = [];
  const seenKeys = new Map<string, number>();

  for (const entry of rawAuthors) {
    const cleanedName = normalizeTextCap(entry.name, 255);
    if (!cleanedName) {
      continue;
    }

    const normalizedName = normalizeAuthorName(cleanedName);
    if (normalizedName.length === 0) {
      continue;
    }

    const canonicalOrcid = normalizeOrcid(entry.orcid);
    const externalId = normalizeTextCap(entry.externalId, 255);

    const affiliations: string[] = [];
    const seenAffiliations = new Set<string>();
    for (const aff of entry.affiliations) {
      const cleanAff = normalizeTextCap(aff, 255);
      if (cleanAff && !seenAffiliations.has(cleanAff)) {
        seenAffiliations.add(cleanAff);
        affiliations.push(cleanAff);
      }
    }

    const dedupeKey = canonicalOrcid
      ? `orcid:${canonicalOrcid}`
      : externalId
        ? `ext:${externalId}`
        : `name:${normalizedName}`;

    const existingIdx = seenKeys.get(dedupeKey);
    if (existingIdx !== undefined) {
      const existing = deduped[existingIdx];
      if (existing) {
        for (const aff of affiliations) {
          if (!existing.affiliations.includes(aff)) {
            existing.affiliations.push(aff);
          }
        }
        if (existing.isCorresponding === null && entry.isCorresponding !== null) {
          existing.isCorresponding = entry.isCorresponding;
        }
        if (!existing.orcid && canonicalOrcid) {
          existing.orcid = canonicalOrcid;
        }
        if (!existing.externalId && externalId) {
          existing.externalId = externalId;
        }
      }
      continue;
    }

    seenKeys.set(dedupeKey, deduped.length);
    deduped.push({
      name: cleanedName,
      normalizedName,
      authorOrder: deduped.length + 1,
      isCorresponding:
        typeof entry.isCorresponding === "boolean"
          ? entry.isCorresponding
          : null,
      orcid: canonicalOrcid,
      externalId,
      affiliations,
    });
  }

  return deduped;
}

function collectCanonicalFieldsProvided(
  record: Omit<NormalizedPaperMetadata, "provenance">,
): string[] {
  const fields = ["externalId", "title"];
  if (record.doi) fields.push("doi");
  if (record.subtitle) fields.push("subtitle");
  if (record.abstract) fields.push("abstract");
  if (record.publicationYear !== null) fields.push("publicationYear");
  if (record.publicationDate) fields.push("publicationDate");
  if (record.publisher) fields.push("publisher");
  if (record.journalName) fields.push("journalName");
  if (record.volume) fields.push("volume");
  if (record.issue) fields.push("issue");
  if (record.pageRange) fields.push("pageRange");
  if (record.paperType) fields.push("paperType");
  if (record.language) fields.push("language");
  if (record.authors.length > 0) fields.push("authors");
  if (record.citationCount !== null) fields.push("citationCount");
  if (
    record.openAccess.isOpenAccess !== null ||
    record.openAccess.status !== null ||
    record.openAccess.oaUrl !== null ||
    record.openAccess.license !== null
  ) {
    fields.push("openAccess");
  }
  if (record.openAccess.status !== null) fields.push("oaStatus");
  if (record.openAccess.oaUrl !== null) fields.push("oaUrl");
  if (record.openAccess.license !== null) fields.push("license");
  if (record.landingPageUrl) fields.push("landingPageUrl");
  if (record.pdfUrl) fields.push("pdfUrl");
  if (record.sourceUrl) fields.push("sourceUrl");
  return fields;
}

/**
 * Re-normalizes any provider `NormalizedPaperMetadata` payload through Knowvia's
 * canonical field sanitizers, date/year synchronization, author deduplication, and
 * field provenance attribution while preserving `null` (unknown) vs `0` / `false`.
 */
export function normalizeCanonicalPaper(
  input: NormalizedPaperMetadata,
): NormalizedPaperMetadata {
  const cleanTitle =
    stripUnsafeHtmlAndNormalizeText(input.title) ?? input.title.trim();
  const cleanSubtitle = normalizeTextCap(input.subtitle, 500);
  const cleanAbstract = stripUnsafeHtmlAndNormalizeText(input.abstract);
  const yearWasInitiallyMissing =
    input.publicationYear === null || input.publicationYear === undefined;
  const dateInfo = normalizePublicationDateInfo({
    publicationDate: input.publicationDate,
    publicationYear: input.publicationYear,
  });
  const yearWasDerived =
    yearWasInitiallyMissing && dateInfo.publicationYear !== null;

  const doi = normalizeDoi(input.doi);
  const publisher = normalizeTextCap(input.publisher, 255);
  const journalName = normalizeTextCap(input.journalName, 255);
  const volume = normalizeTextCap(input.volume, 64);
  const issue = normalizeTextCap(input.issue, 64);
  const pageRange = normalizePageRange({ pageRange: input.pageRange });
  const paperType = normalizeTextCap(input.paperType, 100);
  const rawLang = normalizeTextCap(input.language, 16);
  const language = rawLang ? rawLang.toLowerCase() : null;
  const authors = normalizeCanonicalAuthors(input.authors);

  const citationCount =
    typeof input.citationCount === "number" &&
    Number.isInteger(input.citationCount) &&
    input.citationCount >= 0
      ? input.citationCount
      : null;

  const openAccess = {
    isOpenAccess:
      typeof input.openAccess.isOpenAccess === "boolean"
        ? input.openAccess.isOpenAccess
        : null,
    status: input.openAccess.status ?? null,
    oaUrl: sanitizeHttpUrl(input.openAccess.oaUrl),
    license: normalizeTextCap(input.openAccess.license, 120),
  };

  const landingPageUrl = sanitizeHttpUrl(input.landingPageUrl);
  const pdfUrl = sanitizeHttpUrl(input.pdfUrl);
  const sourceUrl = sanitizeHttpUrl(input.sourceUrl);

  const baseRecord: Omit<NormalizedPaperMetadata, "provenance"> = {
    provider: input.provider,
    externalId: input.externalId.trim(),
    doi,
    title: cleanTitle,
    subtitle: cleanSubtitle,
    abstract: cleanAbstract,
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
    openAccess,
    landingPageUrl,
    pdfUrl,
    sourceUrl,
  };

  const fieldsProvided = collectCanonicalFieldsProvided(baseRecord);
  const provSourceUrl = sanitizeHttpUrl(input.provenance.sourceUrl) ?? sourceUrl;
  const fieldAttribution: Record<string, FieldProvenanceEntry> = {};

  const localNormalizedMethodByField: Record<string, string | undefined> = {
    doi: doi && input.doi && doi !== input.doi ? "canonical_doi" : undefined,
    title:
      input.title && cleanTitle !== input.title.trim()
        ? "canonical_text_sanitize"
        : undefined,
    abstract:
      input.abstract && cleanAbstract && cleanAbstract !== input.abstract.trim()
        ? "canonical_text_sanitize"
        : undefined,
    pageRange:
      input.pageRange && pageRange && pageRange !== input.pageRange.trim()
        ? "canonical_page_range"
        : undefined,
    language:
      input.language && language && language !== input.language.trim()
        ? "lowercase_iso_language"
        : undefined,
  };

  for (const field of fieldsProvided) {
    if (field === "publicationYear" && yearWasDerived) {
      fieldAttribution[field] = {
        provider: input.provider,
        origin: "DERIVED",
        retrievedAt: input.provenance.retrievedAt,
        externalId: input.externalId.trim(),
        sourceUrl: provSourceUrl,
        normalizationMethod: "derived_from_publication_date",
      };
      continue;
    }

    const existingAttr = input.provenance.fieldAttribution?.[field];
    const localMethod = localNormalizedMethodByField[field];
    if (existingAttr) {
      fieldAttribution[field] = localMethod
        ? {
            ...existingAttr,
            origin: "NORMALIZED",
            normalizationMethod: localMethod,
          }
        : existingAttr;
      continue;
    }

    fieldAttribution[field] = {
      provider: input.provider,
      origin: localMethod ? "NORMALIZED" : "PROVIDER",
      retrievedAt: input.provenance.retrievedAt,
      externalId: input.externalId.trim(),
      sourceUrl: provSourceUrl,
      ...(localMethod ? { normalizationMethod: localMethod } : {}),
    };
  }

  return NormalizedPaperMetadataSchema.parse({
    ...baseRecord,
    provenance: {
      provider: input.provider,
      retrievedAt: input.provenance.retrievedAt,
      externalId: input.externalId.trim(),
      sourceUrl: provSourceUrl,
      ...(input.provenance.providerUpdatedAt !== undefined
        ? { providerUpdatedAt: input.provenance.providerUpdatedAt }
        : {}),
      ...(input.provenance.providerVersion !== undefined
        ? { providerVersion: input.provenance.providerVersion }
        : {}),
      fieldsProvided,
      fieldAttribution,
    },
  });
}
