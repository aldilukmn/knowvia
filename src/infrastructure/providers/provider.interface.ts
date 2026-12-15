import type {
  ExternalPaperProvider,
  NormalizedPaperMetadata,
  ProviderRequestOptions,
  ProviderSearchInput,
  ProviderSearchResult,
  ResearchProviderRole,
} from "./provider.types";

/**
 * Provider-neutral adapter contract for external scientific discovery and metadata providers.
 * All external implementations must normalize responses and isolate provider-specific formats.
 */
export interface ResearchProviderAdapter {
  readonly provider: ExternalPaperProvider;
  readonly role: ResearchProviderRole;
  readonly displayName: string;

  /**
   * Executes a bounded, paginated scholarly search query against the external provider.
   */
  searchPapers(
    input: ProviderSearchInput,
    options?: ProviderRequestOptions,
  ): Promise<ProviderSearchResult>;

  /**
   * Fetches a single work by its provider-native external identifier, or returns `null` if missing.
   */
  fetchPaperByExternalId(
    externalId: string,
    options?: ProviderRequestOptions,
  ): Promise<NormalizedPaperMetadata | null>;
}
