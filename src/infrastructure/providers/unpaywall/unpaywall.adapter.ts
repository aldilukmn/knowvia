import { normalizeDoi } from "../doi";
import { ProviderHttpClient, type ProviderHttpClientDeps } from "../http-client";
import {
  resolveUnpaywallConfig,
  type UnpaywallProviderConfig,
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
import { mapUnpaywallWorkToNormalizedPaper } from "./unpaywall.mapper";

/**
 * Selective Open Access enrichment adapter for Unpaywall (`/v2/{doi}`).
 */
export class UnpaywallProvider implements ResearchProviderAdapter {
  readonly provider = "UNPAYWALL" as const;
  readonly role = "OPEN_ACCESS_ENRICHMENT" as const;
  readonly displayName = "Unpaywall";

  private readonly config: UnpaywallProviderConfig;
  private readonly httpClient: ProviderHttpClient;

  constructor(
    configOverrides?: Partial<UnpaywallProviderConfig>,
    httpDeps?: ProviderHttpClientDeps,
  ) {
    this.config = resolveUnpaywallConfig(configOverrides);
    this.httpClient = new ProviderHttpClient(httpDeps);
  }

  hasConfiguredEmail(): boolean {
    return Boolean(this.config.email);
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
      message: "Unpaywall is reserved for selective Open Access enrichment; use OpenAlex for discovery search.",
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
        message: "Unpaywall lookup requires a valid canonical DOI.",
        retryable: false,
      });
    }

    if (!this.config.email) {
      return null;
    }

    const url = new URL(
      `${this.config.baseUrl}/v2/${encodeURIComponent(canonicalDoi)}`,
    );
    url.searchParams.set("email", this.config.email);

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

      return mapUnpaywallWorkToNormalizedPaper(payload);
    } catch (error) {
      if (isResearchProviderError(error) && error.category === "NOT_FOUND") {
        return null;
      }
      throw error;
    }
  }
}
