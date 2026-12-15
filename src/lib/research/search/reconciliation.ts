import type { NormalizedPaperMetadata } from "@/infrastructure/providers/provider.types";
import {
  resolvePaperIdentity,
  type PaperIdentityCandidate,
} from "@/lib/research/metadata";
import {
  toIdentityCandidateFromInternalRow,
  type InternalSearchPaperRow,
} from "./internal-search.repository";
import type {
  ParsedUnifiedPaperSearchQuery,
  UnifiedSearchResultItem,
} from "./search.types";

function mapInternalRowToUnifiedItem(
  row: InternalSearchPaperRow,
): UnifiedSearchResultItem {
  const preferredExt = row.externalIds[0];
  return {
    resultKey: `paper:${row.id}`,
    sourceStatus: "IN_LIBRARY",
    identityStatus: "CANONICAL",
    paperId: row.id,
    externalRef: preferredExt
      ? {
          provider: preferredExt.provider as NonNullable<
            UnifiedSearchResultItem["externalRef"]
          >["provider"],
          externalId: preferredExt.externalId,
        }
      : null,
    title: row.title,
    abstract: row.abstract,
    doi: row.doi,
    publicationYear: row.publicationYear,
    publicationDate: row.publicationDate
      ? row.publicationDate.toISOString().slice(0, 10)
      : null,
    publisher: row.publisher,
    journalName: row.journalName,
    paperType: row.paperType,
    language: row.language,
    authors: row.paperAuthors
      .slice()
      .sort((a, b) => a.authorOrder - b.authorOrder)
      .map((pa) => ({
        name: pa.author.name,
        orcid: pa.author.orcid,
      })),
    citationCount: row.citationCount,
    openAccess: row.openAccess,
    isCurated: row.isCurated,
    landingPageUrl: row.landingPageUrl,
    sourceUrl: preferredExt?.sourceUrl ?? row.landingPageUrl,
    provider: preferredExt
      ? (preferredExt.provider as UnifiedSearchResultItem["provider"])
      : null,
    retrievedAt: null,
    deepDiveSlug: row.deepDives[0]?.slug ?? null,
  };
}

function mapExternalPaperToUnifiedItem(
  item: NormalizedPaperMetadata,
  identityStatus: "EXTERNAL_NEW" | "AMBIGUOUS_CANDIDATE",
): UnifiedSearchResultItem {
  return {
    resultKey: `ext:${item.provider}:${item.externalId}`,
    sourceStatus: "EXTERNAL",
    identityStatus,
    paperId: null,
    externalRef: {
      provider: item.provider,
      externalId: item.externalId,
    },
    title: item.title,
    abstract: item.abstract,
    doi: item.doi,
    publicationYear: item.publicationYear,
    publicationDate: item.publicationDate,
    publisher: item.publisher,
    journalName: item.journalName,
    paperType: item.paperType,
    language: item.language,
    authors: item.authors.map((author) => ({
      name: author.name,
      orcid: author.orcid,
    })),
    citationCount: item.citationCount,
    openAccess: item.openAccess.isOpenAccess,
    isCurated: false,
    landingPageUrl: item.landingPageUrl,
    sourceUrl: item.sourceUrl ?? item.provenance.sourceUrl,
    provider: item.provider,
    retrievedAt: item.provenance.retrievedAt,
    deepDiveSlug: null,
  };
}

function compareUnifiedItemsBySort(
  a: UnifiedSearchResultItem,
  b: UnifiedSearchResultItem,
  sort: ParsedUnifiedPaperSearchQuery["sort"],
): number {
  if (sort === "cited_by_count") {
    const countA = a.citationCount ?? -1;
    const countB = b.citationCount ?? -1;
    if (countB !== countA) {
      return countB - countA;
    }
    const yearDiff = (b.publicationYear ?? -1) - (a.publicationYear ?? -1);
    if (yearDiff !== 0) {
      return yearDiff;
    }
    return a.resultKey.localeCompare(b.resultKey);
  }

  if (sort === "publication_date") {
    const yearA = a.publicationYear ?? -1;
    const yearB = b.publicationYear ?? -1;
    if (yearB !== yearA) {
      return yearB - yearA;
    }
    const dateA = a.publicationDate ?? "";
    const dateB = b.publicationDate ?? "";
    if (dateB !== dateA) {
      return dateB.localeCompare(dateA);
    }
    return a.resultKey.localeCompare(b.resultKey);
  }

  // Truthful segmented relevance: canonical internal items retain priority order,
  // followed by external provider order without inventing comparable cross-source scores.
  if (a.sourceStatus !== b.sourceStatus) {
    return a.sourceStatus === "IN_LIBRARY" ? -1 : 1;
  }
  return 0;
}

export interface ReconcileSearchResultsInput {
  internalItems: ReadonlyArray<InternalSearchPaperRow>;
  externalItems: ReadonlyArray<NormalizedPaperMetadata>;
  reconciliationCandidates?: ReadonlyArray<InternalSearchPaperRow>;
  sort: ParsedUnifiedPaperSearchQuery["sort"];
}

export interface ReconcileSearchResultsOutput {
  items: UnifiedSearchResultItem[];
  deduplicatedCount: number;
}

/**
 * Reconciles internal PostgreSQL papers with external discovery results using Phase 2.2's
 * deterministic `resolvePaperIdentity()`, guaranteeing each canonical paper appears at most
 * once as `IN_LIBRARY` while preserving ambiguous matches safely without auto-merging.
 */
export function reconcileUnifiedSearchResults(
  input: ReconcileSearchResultsInput,
): ReconcileSearchResultsOutput {
  const rowById = new Map<string, InternalSearchPaperRow>();
  for (const row of input.internalItems) {
    rowById.set(row.id, row);
  }
  for (const row of input.reconciliationCandidates ?? []) {
    if (!rowById.has(row.id)) {
      rowById.set(row.id, row);
    }
  }

  const candidatePool: PaperIdentityCandidate[] = Array.from(
    rowById.values(),
  ).map(toIdentityCandidateFromInternalRow);

  const unifiedMap = new Map<string, UnifiedSearchResultItem>();
  const includedPaperIds = new Set<string>();

  for (const row of input.internalItems) {
    includedPaperIds.add(row.id);
    unifiedMap.set(`paper:${row.id}`, mapInternalRowToUnifiedItem(row));
  }

  let deduplicatedCount = 0;

  for (const extItem of input.externalItems) {
    const resolution = resolvePaperIdentity(extItem, candidatePool);

    if (resolution.status === "MATCHED") {
      deduplicatedCount += 1;
      if (!includedPaperIds.has(resolution.matchedPaperId)) {
        const canonicalRow = rowById.get(resolution.matchedPaperId);
        if (canonicalRow) {
          includedPaperIds.add(canonicalRow.id);
          unifiedMap.set(
            `paper:${canonicalRow.id}`,
            mapInternalRowToUnifiedItem(canonicalRow),
          );
        }
      }
      continue;
    }

    const extKey = `ext:${extItem.provider}:${extItem.externalId}`;
    if (!unifiedMap.has(extKey)) {
      unifiedMap.set(
        extKey,
        mapExternalPaperToUnifiedItem(
          extItem,
          resolution.status === "AMBIGUOUS"
            ? "AMBIGUOUS_CANDIDATE"
            : "EXTERNAL_NEW",
        ),
      );
    }
  }

  const combined = Array.from(unifiedMap.values());
  if (input.sort !== "relevance") {
    combined.sort((a, b) => compareUnifiedItemsBySort(a, b, input.sort));
  } else {
    combined.sort((a, b) => compareUnifiedItemsBySort(a, b, "relevance"));
  }

  return {
    items: combined,
    deduplicatedCount,
  };
}
