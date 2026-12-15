import { normalizeDoi } from "../doi";
import { ProviderHttpClient, type ProviderHttpClientDeps } from "../http-client";
import {
  resolveCrossrefConfig,
  type CrossrefProviderConfig,
} from "../provider.config";
import {
  ResearchProviderError,
  isResearchProviderError,
} from "../provider.errors";
import type { ResearchProviderAdapter } from "../provider.interface";
import type {
  NormalizedPaperMetadata,
  ProviderRequestOptions,
  ProviderSearchInput,
  ProviderSearchResult,
} from "../provider.types";
import { mapCrossrefWorkToNormalizedPaper } from "./crossref.mapper";

/**
 * Selective DOI resolution & formal bibliographic enrichment adapter for Crossref.
 */
export class CrossrefProvider implements ResearchProviderAdapter {
  readonly provider = "CROSSREF" as const;
  readonly role = "DOI_ENRICHMENT" as const;
  readonly displayName = "Crossref";

  private readonly config: CrossrefProviderConfig;
  private readonly httpClient: ProviderHttpClient;

  constructor(
    configOverrides?: Partial<CrossrefProviderConfig>,
    httpDeps?: ProviderHttpClientDeps,
  ) {
    this.config = resolveCrossrefConfig(configOverrides);
    this.httpClient = new ProviderHttpClient(httpDeps);
  }

  async searchPapers(
    _input: ProviderSearchInput,
    _options?: ProviderRequestOptions,
  ): Promise<ProviderSearchResult> {
    void _input;
    void _options;
    throw new ResearchProviderError({
      provider: this.provider,
      operation: "searchPapers",
      category: "INVALID_INPUT",
      message: "Crossref is reserved for selective DOI enrichment; use OpenAlex for discovery search.",
      retryable: false,
    });
  }

  async fetchPaperByExternalId(
    externalId: string,
    options: ProviderRequestOptions = {},
  ): Promise<NormalizedPaperMetadata | null> {
    const canonicalDoi = normalizeDoi(externalId);
    if (!canonicalDoi) {
      throw new ResearchProviderError({
        provider: this.provider,
        operation: "fetchPaperByExternalId",
        category: "INVALID_INPUT",
        message: "Crossref lookup requires a valid canonical DOI.",
        retryable: false,
      });
    }

    const url = new URL(
      `${this.config.baseUrl}/works/${encodeURIComponent(canonicalDoi)}`,
    );
    if (this.config.mailto) {
      url.searchParams.set("mailto", this.config.mailto);
    }

    try {
      const payload = await this.httpClient.getJson({
        provider: this.provider,
        operation: "fetchPaperByExternalId",
        url: url.toString(),
        allowedHosts: this.config.allowedHosts,
        headers: {
          "User-Agent": this.config.userAgent,
        },
        timeoutMs: options.timeoutMs ?? this.config.timeoutMs,
        maxRetries: this.config.maxRetries,
        baseBackoffMs: this.config.baseBackoffMs,
        maxBackoffMs: this.config.maxBackoffMs,
        maxRetryAfterMs: this.config.maxRetryAfterMs,
        signal: options.signal,
        requestId: options.requestId,
      });

      return mapCrossrefWorkToNormalizedPaper(payload);
    } catch (error) {
      if (isResearchProviderError(error) && error.category === "NOT_FOUND") {
        return null;
      }
      throw error;
    }
  }
}
