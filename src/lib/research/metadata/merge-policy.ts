import type {
  ExternalPaperProvider,
  NormalizedAuthor,
  NormalizedOpenAccess,
  NormalizedPaperMetadata,
  OpenAccessStatus,
} from "@/infrastructure/providers/provider.types";
import { normalizeCanonicalPaper } from "./normalization";
import {
  boundConflicts,
  buildCuratedFieldAttribution,
  buildFieldAttribution,
  deduplicateSourceRecords,
  isHigherPriorityProvider,
  mergeFieldAttribution,
  sanitizeConflictPreviewValue,
  toProviderSourceRecord,
  type FieldAttributionMap,
  type MetadataConflict,
  type ProviderSourceRecord,
  type TrackablePaperField,
} from "./provenance";

export const CURATED_PROTECTED_FIELDS: ReadonlyArray<TrackablePaperField> = [
  "title",
  "subtitle",
  "abstract",
  "doi",
  "publicationYear",
  "publicationDate",
  "publisher",
  "journalName",
  "volume",
  "issue",
  "pageRange",
  "paperType",
  "language",
  "authors",
  "citationCount",
  "openAccess",
  "oaStatus",
  "oaUrl",
  "license",
  "landingPageUrl",
  "pdfUrl",
  "sourceUrl",
];

export const PROVIDER_PRIORITY_BY_FIELD: Record<
  TrackablePaperField,
  ReadonlyArray<ExternalPaperProvider>
> = {
  doi: ["CROSSREF", "OPENALEX", "SEMANTIC_SCHOLAR", "PUBMED", "UNPAYWALL"],
  title: ["CROSSREF", "OPENALEX", "PUBMED", "SEMANTIC_SCHOLAR", "UNPAYWALL"],
  subtitle: ["CROSSREF", "OPENALEX", "SEMANTIC_SCHOLAR", "PUBMED", "UNPAYWALL"],
  abstract: ["OPENALEX", "PUBMED", "SEMANTIC_SCHOLAR", "CROSSREF", "UNPAYWALL"],
  publicationYear: [
    "CROSSREF",
    "OPENALEX",
    "PUBMED",
    "SEMANTIC_SCHOLAR",
    "UNPAYWALL",
  ],
  publicationDate: [
    "CROSSREF",
    "PUBMED",
    "OPENALEX",
    "SEMANTIC_SCHOLAR",
    "UNPAYWALL",
  ],
  publisher: [
    "CROSSREF",
    "OPENALEX",
    "PUBMED",
    "SEMANTIC_SCHOLAR",
    "UNPAYWALL",
  ],
  journalName: [
    "CROSSREF",
    "PUBMED",
    "OPENALEX",
    "SEMANTIC_SCHOLAR",
    "UNPAYWALL",
  ],
  volume: ["CROSSREF", "OPENALEX", "PUBMED", "SEMANTIC_SCHOLAR", "UNPAYWALL"],
  issue: ["CROSSREF", "OPENALEX", "PUBMED", "SEMANTIC_SCHOLAR", "UNPAYWALL"],
  pageRange: ["CROSSREF", "OPENALEX", "PUBMED", "SEMANTIC_SCHOLAR", "UNPAYWALL"],
  paperType: [
    "CROSSREF",
    "OPENALEX",
    "PUBMED",
    "SEMANTIC_SCHOLAR",
    "UNPAYWALL",
  ],
  language: ["OPENALEX", "CROSSREF", "PUBMED", "SEMANTIC_SCHOLAR", "UNPAYWALL"],
  authors: ["CROSSREF", "OPENALEX", "PUBMED", "SEMANTIC_SCHOLAR", "UNPAYWALL"],
  citationCount: [
    "OPENALEX",
    "SEMANTIC_SCHOLAR",
    "CROSSREF",
    "PUBMED",
    "UNPAYWALL",
  ],
  openAccess: [
    "UNPAYWALL",
    "OPENALEX",
    "PUBMED",
    "CROSSREF",
    "SEMANTIC_SCHOLAR",
  ],
  oaStatus: ["UNPAYWALL", "OPENALEX", "PUBMED", "CROSSREF", "SEMANTIC_SCHOLAR"],
  oaUrl: ["UNPAYWALL", "OPENALEX", "PUBMED", "CROSSREF", "SEMANTIC_SCHOLAR"],
  license: ["UNPAYWALL", "CROSSREF", "OPENALEX", "PUBMED", "SEMANTIC_SCHOLAR"],
  landingPageUrl: [
    "CROSSREF",
    "OPENALEX",
    "PUBMED",
    "SEMANTIC_SCHOLAR",
    "UNPAYWALL",
  ],
  pdfUrl: ["UNPAYWALL", "OPENALEX", "PUBMED", "SEMANTIC_SCHOLAR", "CROSSREF"],
  sourceUrl: [
    "OPENALEX",
    "CROSSREF",
    "PUBMED",
    "SEMANTIC_SCHOLAR",
    "UNPAYWALL",
  ],
};

export interface CanonicalPaperFields {
  doi: string | null;
  title: string;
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
  sourceUrl: string | null;
}

export interface CanonicalPaperState extends CanonicalPaperFields {
  id?: string;
  isCurated: boolean;
  fieldAttribution: FieldAttributionMap;
  sourceRecords: ProviderSourceRecord[];
  conflicts: MetadataConflict[];
}

export interface PaperMergeResult {
  paper: CanonicalPaperState;
  changed: boolean;
  updatedFields: TrackablePaperField[];
  skippedProtectedFields: TrackablePaperField[];
  conflictsRecorded: MetadataConflict[];
  addedSourceRecords: ProviderSourceRecord[];
}

function areAuthorsEquivalent(
  existing: ReadonlyArray<NormalizedAuthor>,
  incoming: ReadonlyArray<NormalizedAuthor>,
): boolean {
  if (existing.length !== incoming.length) {
    return false;
  }

  for (let i = 0; i < existing.length; i += 1) {
    const a = existing[i];
    const b = incoming[i];
    if (!a || !b) {
      return false;
    }
    if (
      a.normalizedName !== b.normalizedName ||
      a.authorOrder !== b.authorOrder ||
      a.orcid !== b.orcid ||
      a.externalId !== b.externalId ||
      a.isCorresponding !== b.isCorresponding ||
      a.affiliations.length !== b.affiliations.length ||
      a.affiliations.some((aff, idx) => aff !== b.affiliations[idx])
    ) {
      return false;
    }
  }

  return true;
}

function hasSameAuthorIdentityOrder(
  existing: ReadonlyArray<NormalizedAuthor>,
  incoming: ReadonlyArray<NormalizedAuthor>,
): boolean {
  if (existing.length !== incoming.length) {
    return false;
  }
  return existing.every((author, idx) => {
    const inc = incoming[idx];
    return Boolean(inc && author.normalizedName === inc.normalizedName);
  });
}

function enrichAuthorsWithoutOverwriting(
  existing: ReadonlyArray<NormalizedAuthor>,
  incoming: ReadonlyArray<NormalizedAuthor>,
): { merged: NormalizedAuthor[]; changed: boolean } {
  if (!hasSameAuthorIdentityOrder(existing, incoming)) {
    return {
      merged: existing.map((a) => ({ ...a, affiliations: [...a.affiliations] })),
      changed: false,
    };
  }

  let changed = false;
  const merged = existing.map((author, idx) => {
    const inc = incoming[idx]!;
    const mergedAffiliations = [...author.affiliations];
    for (const aff of inc.affiliations) {
      if (!mergedAffiliations.includes(aff)) {
        mergedAffiliations.push(aff);
        changed = true;
      }
    }

    const nextOrcid = author.orcid ?? inc.orcid;
    const nextExternalId = author.externalId ?? inc.externalId;
    const nextCorresponding = author.isCorresponding ?? inc.isCorresponding;

    if (
      nextOrcid !== author.orcid ||
      nextExternalId !== author.externalId ||
      nextCorresponding !== author.isCorresponding
    ) {
      changed = true;
    }

    return {
      ...author,
      orcid: nextOrcid,
      externalId: nextExternalId,
      isCorresponding: nextCorresponding,
      affiliations: mergedAffiliations,
    };
  });

  return { merged, changed };
}

function isTimestampNewer(incomingIso: string, existingIso?: string): boolean {
  if (!existingIso) {
    return true;
  }
  const incomingTime = Date.parse(incomingIso);
  const existingTime = Date.parse(existingIso);
  if (Number.isNaN(incomingTime) || Number.isNaN(existingTime)) {
    return false;
  }
  return incomingTime > existingTime;
}

function hasDuplicateConflict(
  existingConflicts: ReadonlyArray<MetadataConflict>,
  candidate: MetadataConflict,
): boolean {
  return existingConflicts.some(
    (item) =>
      item.field === candidate.field &&
      item.existingProvider === candidate.existingProvider &&
      item.incomingProvider === candidate.incomingProvider &&
      item.resolution === candidate.resolution &&
      JSON.stringify(item.existingValue) === JSON.stringify(candidate.existingValue) &&
      JSON.stringify(item.incomingValue) === JSON.stringify(candidate.incomingValue),
  );
}

/**
 * Builds an initial `CanonicalPaperState` from a normalized provider record.
 */
export function createCanonicalPaperState(
  rawIncoming: NormalizedPaperMetadata,
): CanonicalPaperState {
  const normalized = normalizeCanonicalPaper(rawIncoming);
  return {
    isCurated: false,
    doi: normalized.doi,
    title: normalized.title,
    subtitle: normalized.subtitle,
    abstract: normalized.abstract,
    publicationYear: normalized.publicationYear,
    publicationDate: normalized.publicationDate,
    publisher: normalized.publisher,
    journalName: normalized.journalName,
    volume: normalized.volume,
    issue: normalized.issue,
    pageRange: normalized.pageRange,
    paperType: normalized.paperType,
    language: normalized.language,
    authors: normalized.authors.map((a) => ({
      ...a,
      affiliations: [...a.affiliations],
    })),
    citationCount: normalized.citationCount,
    openAccess: { ...normalized.openAccess },
    landingPageUrl: normalized.landingPageUrl,
    pdfUrl: normalized.pdfUrl,
    sourceUrl: normalized.sourceUrl,
    fieldAttribution: buildFieldAttribution(normalized),
    sourceRecords: [toProviderSourceRecord(normalized)],
    conflicts: [],
  };
}

interface ScalarDecision<T> {
  nextValue: T;
  updated: boolean;
  protectedSkipped: boolean;
  conflict: MetadataConflict | null;
}

function decideScalarMerge<T>(params: {
  field: TrackablePaperField;
  existingValue: T | null;
  incomingValue: T | null;
  isCurated: boolean;
  existingAttribution: FieldAttributionMap;
  incomingProvider: ExternalPaperProvider;
  incomingRetrievedAt: string;
}): ScalarDecision<T | null> {
  const {
    field,
    existingValue,
    incomingValue,
    isCurated,
    existingAttribution,
    incomingProvider,
    incomingRetrievedAt,
  } = params;

  // Unknown incoming metadata never overwrites existing values.
  if (incomingValue === null || incomingValue === undefined) {
    return {
      nextValue: existingValue,
      updated: false,
      protectedSkipped: false,
      conflict: null,
    };
  }

  // Exact match -> idempotent no-op. Note: 0 === 0 and false === false!
  if (existingValue === incomingValue) {
    return {
      nextValue: existingValue,
      updated: false,
      protectedSkipped: false,
      conflict: null,
    };
  }

  // Protected curated paper: never overwrite or auto-fill curated fields.
  if (isCurated) {
    return {
      nextValue: existingValue,
      updated: false,
      protectedSkipped: true,
      conflict: {
        field,
        existingProvider: existingAttribution[field]?.provider ?? null,
        incomingProvider,
        existingValue: sanitizeConflictPreviewValue(existingValue),
        incomingValue: sanitizeConflictPreviewValue(incomingValue),
        resolution: "PROTECTED_CURATED",
        recordedAt: incomingRetrievedAt,
      },
    };
  }

  // Non-curated blank fill: ONLY when existingValue is strictly null/undefined (not 0 or false).
  if (existingValue === null || existingValue === undefined) {
    return {
      nextValue: incomingValue,
      updated: true,
      protectedSkipped: false,
      conflict: null,
    };
  }

  const existingAttr = existingAttribution[field];
  const existingProvider = existingAttr?.provider ?? null;

  // Same provider refresh: honor only newer timestamp (prevents stale replay overwrite).
  if (existingProvider === incomingProvider) {
    if (isTimestampNewer(incomingRetrievedAt, existingAttr?.retrievedAt)) {
      return {
        nextValue: incomingValue,
        updated: true,
        protectedSkipped: false,
        conflict: {
          field,
          existingProvider,
          incomingProvider,
          existingValue: sanitizeConflictPreviewValue(existingValue),
          incomingValue: sanitizeConflictPreviewValue(incomingValue),
          resolution: "UPDATED_FROM_NEWER",
          recordedAt: incomingRetrievedAt,
        },
      };
    }

    return {
      nextValue: existingValue,
      updated: false,
      protectedSkipped: false,
      conflict: null,
    };
  }

  // Different providers with differing non-null values -> apply field priority table.
  const priorityOrder = PROVIDER_PRIORITY_BY_FIELD[field];
  if (isHigherPriorityProvider(incomingProvider, existingProvider, priorityOrder)) {
    return {
      nextValue: incomingValue,
      updated: true,
      protectedSkipped: false,
      conflict: {
        field,
        existingProvider,
        incomingProvider,
        existingValue: sanitizeConflictPreviewValue(existingValue),
        incomingValue: sanitizeConflictPreviewValue(incomingValue),
        resolution: "UPDATED_FROM_HIGHER_PRIORITY",
        recordedAt: incomingRetrievedAt,
      },
    };
  }

  return {
    nextValue: existingValue,
    updated: false,
    protectedSkipped: false,
    conflict: {
      field,
      existingProvider,
      incomingProvider,
      existingValue: sanitizeConflictPreviewValue(existingValue),
      incomingValue: sanitizeConflictPreviewValue(incomingValue),
      resolution: "KEPT_EXISTING",
      recordedAt: incomingRetrievedAt,
    },
  };
}

/**
 * Merges incoming normalized metadata into an existing `CanonicalPaperState`
 * deterministically and idempotently:
 * - Preserves `null` (unknown) vs `0` vs `false`
 * - Protects all curated fields when `existing.isCurated === true`
 * - Applies per-field provider priority & timestamp freshness
 * - Retains source records and non-destructive conflict entries
 */
export function mergeCanonicalPaperMetadata(
  existing: CanonicalPaperState,
  rawIncoming: NormalizedPaperMetadata,
): PaperMergeResult {
  const incoming = normalizeCanonicalPaper(rawIncoming);
  const incomingAttribution = buildFieldAttribution(incoming);

  // Ensure curated baseline fields carry attribution if caller initialized a curated record without map entries
  const baselineAttribution: FieldAttributionMap =
    existing.isCurated && Object.keys(existing.fieldAttribution).length === 0
      ? buildCuratedFieldAttribution(
          CURATED_PROTECTED_FIELDS,
          incoming.provenance.retrievedAt,
        )
      : existing.fieldAttribution;

  const updatedFields: TrackablePaperField[] = [];
  const skippedProtectedFields: TrackablePaperField[] = [];
  const newConflicts: MetadataConflict[] = [];

  const applyScalar = <T>(
    field: TrackablePaperField,
    existingValue: T | null,
    incomingValue: T | null,
  ): T | null => {
    const decision = decideScalarMerge({
      field,
      existingValue,
      incomingValue,
      isCurated: existing.isCurated,
      existingAttribution: baselineAttribution,
      incomingProvider: incoming.provider,
      incomingRetrievedAt: incoming.provenance.retrievedAt,
    });
    if (decision.updated) {
      updatedFields.push(field);
    }
    if (decision.protectedSkipped) {
      skippedProtectedFields.push(field);
    }
    if (decision.conflict && !hasDuplicateConflict(existing.conflicts, decision.conflict)) {
      newConflicts.push(decision.conflict);
    }
    return decision.nextValue;
  };

  const nextTitle =
    applyScalar("title", existing.title, incoming.title) ?? existing.title;
  const nextSubtitle = applyScalar("subtitle", existing.subtitle, incoming.subtitle);
  const nextAbstract = applyScalar("abstract", existing.abstract, incoming.abstract);
  const nextDoi = applyScalar("doi", existing.doi, incoming.doi);
  const nextPublicationYear = applyScalar(
    "publicationYear",
    existing.publicationYear,
    incoming.publicationYear,
  );
  const nextPublicationDate = applyScalar(
    "publicationDate",
    existing.publicationDate,
    incoming.publicationDate,
  );
  const nextPublisher = applyScalar("publisher", existing.publisher, incoming.publisher);
  const nextJournalName = applyScalar(
    "journalName",
    existing.journalName,
    incoming.journalName,
  );
  const nextVolume = applyScalar("volume", existing.volume, incoming.volume);
  const nextIssue = applyScalar("issue", existing.issue, incoming.issue);
  const nextPageRange = applyScalar("pageRange", existing.pageRange, incoming.pageRange);
  const nextPaperType = applyScalar("paperType", existing.paperType, incoming.paperType);
  const nextLanguage = applyScalar("language", existing.language, incoming.language);
  const nextCitationCount = applyScalar(
    "citationCount",
    existing.citationCount,
    incoming.citationCount,
  );

  const nextIsOpenAccess = applyScalar(
    "openAccess",
    existing.openAccess.isOpenAccess,
    incoming.openAccess.isOpenAccess,
  );
  const nextOaStatus = applyScalar<OpenAccessStatus>(
    "oaStatus",
    existing.openAccess.status,
    incoming.openAccess.status,
  );
  const nextOaUrl = applyScalar(
    "oaUrl",
    existing.openAccess.oaUrl,
    incoming.openAccess.oaUrl,
  );
  const nextLicense = applyScalar(
    "license",
    existing.openAccess.license,
    incoming.openAccess.license,
  );

  const nextLandingPageUrl = applyScalar(
    "landingPageUrl",
    existing.landingPageUrl,
    incoming.landingPageUrl,
  );
  const nextPdfUrl = applyScalar("pdfUrl", existing.pdfUrl, incoming.pdfUrl);
  const nextSourceUrl = applyScalar("sourceUrl", existing.sourceUrl, incoming.sourceUrl);

  // Merge authors conservatively
  let nextAuthors = existing.authors.map((a) => ({
    ...a,
    affiliations: [...a.affiliations],
  }));

  if (incoming.authors.length > 0 && !areAuthorsEquivalent(existing.authors, incoming.authors)) {
    if (existing.isCurated) {
      skippedProtectedFields.push("authors");
      const conflict: MetadataConflict = {
        field: "authors",
        existingProvider: baselineAttribution.authors?.provider ?? null,
        incomingProvider: incoming.provider,
        existingValue: sanitizeConflictPreviewValue(existing.authors),
        incomingValue: sanitizeConflictPreviewValue(incoming.authors),
        resolution: "PROTECTED_CURATED",
        recordedAt: incoming.provenance.retrievedAt,
      };
      if (!hasDuplicateConflict(existing.conflicts, conflict)) {
        newConflicts.push(conflict);
      }
    } else if (existing.authors.length === 0) {
      nextAuthors = incoming.authors.map((a) => ({
        ...a,
        affiliations: [...a.affiliations],
      }));
      updatedFields.push("authors");
    } else {
      const existingAuthorAttr = baselineAttribution.authors;
      const existingProvider = existingAuthorAttr?.provider ?? null;

      if (hasSameAuthorIdentityOrder(existing.authors, incoming.authors)) {
        const enriched = enrichAuthorsWithoutOverwriting(
          existing.authors,
          incoming.authors,
        );
        if (enriched.changed) {
          nextAuthors = enriched.merged;
          updatedFields.push("authors");
        }
      } else if (
        existingProvider === incoming.provider &&
        isTimestampNewer(
          incoming.provenance.retrievedAt,
          existingAuthorAttr?.retrievedAt,
        )
      ) {
        nextAuthors = incoming.authors.map((a) => ({
          ...a,
          affiliations: [...a.affiliations],
        }));
        updatedFields.push("authors");
        const conflict: MetadataConflict = {
          field: "authors",
          existingProvider,
          incomingProvider: incoming.provider,
          existingValue: sanitizeConflictPreviewValue(existing.authors),
          incomingValue: sanitizeConflictPreviewValue(incoming.authors),
          resolution: "UPDATED_FROM_NEWER",
          recordedAt: incoming.provenance.retrievedAt,
        };
        if (!hasDuplicateConflict(existing.conflicts, conflict)) {
          newConflicts.push(conflict);
        }
      } else if (
        isHigherPriorityProvider(
          incoming.provider,
          existingProvider,
          PROVIDER_PRIORITY_BY_FIELD.authors,
        )
      ) {
        nextAuthors = incoming.authors.map((a) => ({
          ...a,
          affiliations: [...a.affiliations],
        }));
        updatedFields.push("authors");
        const conflict: MetadataConflict = {
          field: "authors",
          existingProvider,
          incomingProvider: incoming.provider,
          existingValue: sanitizeConflictPreviewValue(existing.authors),
          incomingValue: sanitizeConflictPreviewValue(incoming.authors),
          resolution: "UPDATED_FROM_HIGHER_PRIORITY",
          recordedAt: incoming.provenance.retrievedAt,
        };
        if (!hasDuplicateConflict(existing.conflicts, conflict)) {
          newConflicts.push(conflict);
        }
      } else {
        const conflict: MetadataConflict = {
          field: "authors",
          existingProvider,
          incomingProvider: incoming.provider,
          existingValue: sanitizeConflictPreviewValue(existing.authors),
          incomingValue: sanitizeConflictPreviewValue(incoming.authors),
          resolution: "KEPT_EXISTING",
          recordedAt: incoming.provenance.retrievedAt,
        };
        if (!hasDuplicateConflict(existing.conflicts, conflict)) {
          newConflicts.push(conflict);
        }
      }
    }
  }

  const incomingSource = toProviderSourceRecord(incoming);
  const existedBefore = existing.sourceRecords.some(
    (rec) =>
      rec.provider === incomingSource.provider &&
      rec.externalId === incomingSource.externalId,
  );
  const nextSourceRecords = deduplicateSourceRecords([
    ...existing.sourceRecords,
    incomingSource,
  ]);
  const addedSourceRecords = existedBefore ? [] : [incomingSource];

  const nextFieldAttribution = mergeFieldAttribution(
    baselineAttribution,
    incomingAttribution,
    updatedFields,
  );

  const sourceRecordsChanged =
    nextSourceRecords.length !== existing.sourceRecords.length ||
    JSON.stringify(nextSourceRecords) !== JSON.stringify(existing.sourceRecords);

  const changed =
    updatedFields.length > 0 ||
    newConflicts.length > 0 ||
    sourceRecordsChanged;

  return {
    paper: {
      ...(existing.id !== undefined ? { id: existing.id } : {}),
      isCurated: existing.isCurated,
      doi: nextDoi,
      title: nextTitle,
      subtitle: nextSubtitle,
      abstract: nextAbstract,
      publicationYear: nextPublicationYear,
      publicationDate: nextPublicationDate,
      publisher: nextPublisher,
      journalName: nextJournalName,
      volume: nextVolume,
      issue: nextIssue,
      pageRange: nextPageRange,
      paperType: nextPaperType,
      language: nextLanguage,
      authors: nextAuthors,
      citationCount: nextCitationCount,
      openAccess: {
        isOpenAccess: nextIsOpenAccess,
        status: nextOaStatus,
        oaUrl: nextOaUrl,
        license: nextLicense,
      },
      landingPageUrl: nextLandingPageUrl,
      pdfUrl: nextPdfUrl,
      sourceUrl: nextSourceUrl,
      fieldAttribution: nextFieldAttribution,
      sourceRecords: nextSourceRecords,
      conflicts: boundConflicts([...existing.conflicts, ...newConflicts]),
    },
    changed,
    updatedFields,
    skippedProtectedFields,
    conflictsRecorded: newConflicts,
    addedSourceRecords,
  };
}
