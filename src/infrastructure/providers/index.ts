import { CrossrefProvider } from "./crossref/crossref.adapter";
import { E2eMockOpenAlexAdapter } from "./e2e-mock.provider";
import type { ProviderHttpClientDeps } from "./http-client";
import { OpenAlexProvider } from "./openalex/openalex.adapter";
import type {
  CrossrefProviderConfig,
  OpenAlexProviderConfig,
  UnpaywallProviderConfig,
} from "./provider.config";
import type { ResearchProviderAdapter } from "./provider.interface";
import { UnpaywallProvider } from "./unpaywall/unpaywall.adapter";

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
  DEFAULT_CROSSREF_BASE_URL,
  DEFAULT_OPENALEX_BASE_URL,
  DEFAULT_PROVIDER_BASE_BACKOFF_MS,
  DEFAULT_PROVIDER_MAX_BACKOFF_MS,
  DEFAULT_PROVIDER_MAX_RETRIES,
  DEFAULT_PROVIDER_MAX_RETRY_AFTER_MS,
  DEFAULT_PROVIDER_TIMEOUT_MS,
  DEFAULT_UNPAYWALL_BASE_URL,
  DEFAULT_USER_AGENT,
  resolveCrossrefConfig,
  resolveOpenAlexConfig,
  resolveUnpaywallConfig,
  type CrossrefProviderConfig,
  type OpenAlexProviderConfig,
  type UnpaywallProviderConfig,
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
export {
  CrossrefProvider,
  mapCrossrefWorkToNormalizedPaper,
} from "./crossref";
export {
  UnpaywallProvider,
  mapUnpaywallWorkToNormalizedPaper,
} from "./unpaywall";
export { E2eMockOpenAlexAdapter } from "./e2e-mock.provider";

export function createOpenAlexProvider(
  configOverrides?: Partial<OpenAlexProviderConfig>,
  httpDeps?: ProviderHttpClientDeps,
): OpenAlexProvider {
  return new OpenAlexProvider(configOverrides, httpDeps);
}

export function createCrossrefProvider(
  configOverrides?: Partial<CrossrefProviderConfig>,
  httpDeps?: ProviderHttpClientDeps,
): CrossrefProvider {
  return new CrossrefProvider(configOverrides, httpDeps);
}

export function createUnpaywallProvider(
  configOverrides?: Partial<UnpaywallProviderConfig>,
  httpDeps?: ProviderHttpClientDeps,
): UnpaywallProvider {
  return new UnpaywallProvider(configOverrides, httpDeps);
}

/**
 * Returns the primary discovery provider adapter (`OpenAlex`) for Phase 2.1+.
 */
export function getPrimaryResearchProvider(
  configOverrides?: Partial<OpenAlexProviderConfig>,
  httpDeps?: ProviderHttpClientDeps,
): ResearchProviderAdapter {
  if (
    !configOverrides &&
    !httpDeps &&
    typeof process !== "undefined" &&
    process.env.KNOWVIA_E2E_MOCK_PROVIDERS === "1"
  ) {
    return new E2eMockOpenAlexAdapter();
  }
  return createOpenAlexProvider(configOverrides, httpDeps);
}
