import type { ProviderHttpClientDeps } from "./http-client";
import { OpenAlexProvider } from "./openalex/openalex.adapter";
import type { OpenAlexProviderConfig } from "./provider.config";
import type { ResearchProviderAdapter } from "./provider.interface";

export {
  isValidOrcidChecksum,
  normalizeAuthorName,
  normalizeDoi,
  normalizeOrcid,
  sanitizeHttpUrl,
  stripUnsafeHtmlAndNormalizeText,
} from "./doi";
export {
  ProviderHttpClient,
  parseRetryAfterMs,
  type FetchLike,
  type ProviderHttpClientDeps,
  type ProviderHttpRequest,
  type SleepLike,
} from "./http-client";
export {
  DEFAULT_OPENALEX_BASE_URL,
  DEFAULT_PROVIDER_BASE_BACKOFF_MS,
  DEFAULT_PROVIDER_MAX_BACKOFF_MS,
  DEFAULT_PROVIDER_MAX_RETRIES,
  DEFAULT_PROVIDER_MAX_RETRY_AFTER_MS,
  DEFAULT_PROVIDER_TIMEOUT_MS,
  DEFAULT_USER_AGENT,
  resolveOpenAlexConfig,
  type OpenAlexProviderConfig,
} from "./provider.config";
export {
  ResearchProviderError,
  isolateProviderCall,
  isResearchProviderError,
  type ProviderCallResult,
  type ProviderErrorCategory,
  type ResearchProviderErrorOptions,
} from "./provider.errors";
export type { ResearchProviderAdapter } from "./provider.interface";
export {
  EXTERNAL_PAPER_PROVIDERS,
  ExternalPaperProviderSchema,
  FieldProvenanceEntrySchema,
  MetadataValueOriginSchema,
  NormalizedAuthorSchema,
  NormalizedOpenAccessSchema,
  NormalizedPaperMetadataSchema,
  OpenAccessStatusSchema,
  PaperMetadataProvenanceSchema,
  ProviderExternalIdSchema,
  ProviderPaginationSchema,
  ProviderSearchFiltersSchema,
  ProviderSearchInputSchema,
  ProviderSearchResultSchema,
  ProviderSearchSortSchema,
  SafeHttpUrlSchema,
  type ExternalPaperProvider,
  type FieldProvenanceEntry,
  type MetadataValueOrigin,
  type NormalizedAuthor,
  type NormalizedOpenAccess,
  type NormalizedPaperMetadata,
  type OpenAccessStatus,
  type PaperMetadataProvenance,
  type ParsedProviderSearchInput,
  type ProviderPagination,
  type ProviderRequestOptions,
  type ProviderSearchFilters,
  type ProviderSearchInput,
  type ProviderSearchResult,
  type ProviderSearchSort,
  type ResearchProviderRole,
} from "./provider.types";
export {
  OpenAlexProvider,
  mapOpenAlexSearchResponse,
  mapOpenAlexWorkToNormalizedPaper,
  normalizeOpenAlexAuthorId,
  normalizeOpenAlexWorkId,
  reconstructOpenAlexAbstract,
} from "./openalex";

export function createOpenAlexProvider(
  configOverrides?: Partial<OpenAlexProviderConfig>,
  httpDeps?: ProviderHttpClientDeps,
): OpenAlexProvider {
  return new OpenAlexProvider(configOverrides, httpDeps);
}

/**
 * Returns the primary discovery provider adapter (`OpenAlex`) for Phase 2.1+.
 */
export function getPrimaryResearchProvider(
  configOverrides?: Partial<OpenAlexProviderConfig>,
  httpDeps?: ProviderHttpClientDeps,
): ResearchProviderAdapter {
  return createOpenAlexProvider(configOverrides, httpDeps);
}
