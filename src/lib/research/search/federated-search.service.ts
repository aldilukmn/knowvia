import { getPrimaryResearchProvider } from "@/infrastructure/providers";
import { isolateProviderCall } from "@/infrastructure/providers/provider.errors";
import type { ResearchProviderAdapter } from "@/infrastructure/providers/provider.interface";
import { logger } from "@/lib/logger";
import {
  findReconciliationCandidatesForExternalItems,
  searchInternalPapers,
  type InternalPaperSearchDb,
  type InternalSearchPaperRow,
} from "./internal-search.repository";
import { reconcileUnifiedSearchResults } from "./reconciliation";
import {
  UnifiedPaperSearchQuerySchema,
  type UnifiedPaperSearchQueryInput,
  type UnifiedPaperSearchResponse,
} from "./search.types";

export interface FederatedSearchDeps {
  db?: InternalPaperSearchDb;
  primaryProvider?: ResearchProviderAdapter;
  findReconciliationCandidates?: (
    externalItems: Parameters<typeof findReconciliationCandidatesForExternalItems>[0],
  ) => Promise<InternalSearchPaperRow[]>;
}

/**
 * Orchestrates read-only unified search across Knowvia's internal PostgreSQL library
 * and the external primary discovery provider (OpenAlex).
 *
 * CRITICAL: Never persists papers, external IDs, or authors during search.
 */
export async function searchUnifiedPapers(
  rawQuery: UnifiedPaperSearchQueryInput,
  deps?: FederatedSearchDeps,
): Promise<UnifiedPaperSearchResponse> {
  const query = UnifiedPaperSearchQuerySchema.parse(rawQuery);
  const provider = deps?.primaryProvider ?? getPrimaryResearchProvider();
  const shouldCallExternal = query.q.trim().length > 0;

  const internalPromise = searchInternalPapers(query, deps?.db);
  const externalPromise = shouldCallExternal
    ? isolateProviderCall(provider.provider, "searchPapers", () =>
        provider.searchPapers({
          query: query.q,
          page: query.page,
          perPage: query.perPage,
          sort: query.sort,
          filters: {
            ...(query.yearFrom !== undefined
              ? { publicationYearFrom: query.yearFrom }
              : {}),
            ...(query.yearTo !== undefined
              ? { publicationYearTo: query.yearTo }
              : {}),
            ...(query.openAccess === "true" ? { openAccessOnly: true } : {}),
          },
        }),
      )
    : Promise.resolve(null);

  const [internalResult, externalOutcome] = await Promise.all([
    internalPromise,
    externalPromise,
  ]);

  let externalItems: Awaited<
    ReturnType<ResearchProviderAdapter["searchPapers"]>
  >["items"] = [];
  let externalTotalCount: number | null = null;
  let externalHasNextPage = false;
  let externalRetrievedAt: string | null = null;
  let externalStatus: "OK" | "DEGRADED" | "SKIPPED" = "SKIPPED";
  let externalErrorCode: string | undefined;
  let externalErrorMessage: string | undefined;

  if (externalOutcome) {
    if (externalOutcome.ok) {
      externalStatus = "OK";
      externalItems = externalOutcome.data.items;
      externalTotalCount = externalOutcome.data.pagination.totalCount;
      externalHasNextPage = externalOutcome.data.pagination.hasNextPage;
      externalRetrievedAt = externalOutcome.data.retrievedAt;
    } else {
      externalStatus = "DEGRADED";
      externalErrorCode = externalOutcome.error.category;
      externalErrorMessage = "External research discovery is temporarily unavailable.";
      logger.warn(
        {
          event: "research.search.external_degraded",
          provider: provider.provider,
          category: externalOutcome.error.category,
          statusCode: externalOutcome.error.statusCode ?? null,
        },
        "External search degraded cleanly; serving internal Research Library results",
      );
    }
  }

  const reconciliationCandidates =
    externalItems.length > 0
      ? deps?.findReconciliationCandidates
        ? await deps.findReconciliationCandidates(externalItems)
        : await findReconciliationCandidatesForExternalItems(
            externalItems,
            deps?.db,
          )
      : [];

  const reconciled = reconcileUnifiedSearchResults({
    internalItems: internalResult.items,
    externalItems,
    reconciliationCandidates,
    sort: query.sort,
  });

  return {
    query,
    items: reconciled.items,
    pagination: {
      page: query.page,
      perPage: query.perPage,
      hasNextPage: internalResult.hasNextPage || externalHasNextPage,
      internalTotalCount: internalResult.totalCount,
      externalTotalCount,
      combinedTotalCount: shouldCallExternal
        ? null
        : internalResult.totalCount,
    },
    sources: {
      internal: {
        status: "OK",
        count: internalResult.items.length,
      },
      external: {
        provider: provider.provider,
        status: externalStatus,
        count: externalItems.length,
        retrievedAt: externalRetrievedAt,
        ...(externalErrorCode ? { errorCode: externalErrorCode } : {}),
        ...(externalErrorMessage ? { errorMessage: externalErrorMessage } : {}),
      },
    },
    deduplicatedCount: reconciled.deduplicatedCount,
  };
}
