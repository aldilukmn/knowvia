import {
  ProviderHttpClient,
  type ProviderHttpClientDeps,
} from "../http-client";
import {
  resolveOpenAlexConfig,
  type OpenAlexProviderConfig,
} from "../provider.config";
import {
  ResearchProviderError,
  isResearchProviderError,
} from "../provider.errors";
import type { ResearchProviderAdapter } from "../provider.interface";
import {
  ProviderExternalIdSchema,
  ProviderSearchInputSchema,
  type NormalizedPaperMetadata,
  type ParsedProviderSearchInput,
  type ProviderRequestOptions,
  type ProviderSearchInput,
  type ProviderSearchResult,
} from "../provider.types";
import {
  mapOpenAlexSearchResponse,
  mapOpenAlexWorkToNormalizedPaper,
  normalizeOpenAlexWorkId,
} from "./openalex.mapper";

const OPENALEX_WORKS_SELECT = [
  "id",
  "ids",
  "doi",
  "title",
  "display_name",
  "abstract_inverted_index",
  "publication_year",
  "publication_date",
  "updated_date",
  "type",
  "language",
  "cited_by_count",
  "biblio",
  "open_access",
  "primary_location",
  "best_oa_location",
  "authorships",
].join(",");

function buildOpenAlexFilterParam(
  filters: ParsedProviderSearchInput["filters"],
): string | undefined {
  if (!filters) {
    return undefined;
  }

  const clauses: string[] = [];

  if (
    filters.publicationYearFrom !== undefined &&
    filters.publicationYearTo !== undefined
  ) {
    clauses.push(
      `publication_year:${filters.publicationYearFrom}-${filters.publicationYearTo}`,
    );
  } else if (filters.publicationYearFrom !== undefined) {
    clauses.push(`from_publication_date:${filters.publicationYearFrom}-01-01`);
  } else if (filters.publicationYearTo !== undefined) {
    clauses.push(`to_publication_date:${filters.publicationYearTo}-12-31`);
  }

  if (filters.openAccessOnly === true) {
    clauses.push("is_oa:true");
  }

  if (filters.language) {
    clauses.push(`language:${filters.language.toLowerCase()}`);
  }

  return clauses.length > 0 ? clauses.join(",") : undefined;
}

function resolveOpenAlexSortParam(
  sort: ParsedProviderSearchInput["sort"],
): string | undefined {
  switch (sort) {
    case "cited_by_count":
      return "cited_by_count:desc";
    case "publication_date":
      return "publication_date:desc";
    case "relevance":
      return undefined;
  }
}

/**
 * Primary discovery adapter backed by the OpenAlex Works REST API.
 */
export class OpenAlexProvider implements ResearchProviderAdapter {
  readonly provider = "OPENALEX" as const;
  readonly role = "PRIMARY_DISCOVERY" as const;
  readonly displayName = "OpenAlex";

  private readonly config: OpenAlexProviderConfig;
  private readonly httpClient: ProviderHttpClient;

  constructor(
    configOverrides: Partial<OpenAlexProviderConfig> = {},
    httpDeps?: ProviderHttpClientDeps,
    httpClient?: ProviderHttpClient,
  ) {
    this.config = resolveOpenAlexConfig(configOverrides);
    this.httpClient = httpClient ?? new ProviderHttpClient(httpDeps);
  }

  async searchPapers(
    input: ProviderSearchInput,
    options: ProviderRequestOptions = {},
  ): Promise<ProviderSearchResult> {
    const parsedInput = ProviderSearchInputSchema.safeParse(input);
    if (!parsedInput.success) {
      throw new ResearchProviderError({
        provider: this.provider,
        operation: "searchPapers",
        category: "INVALID_INPUT",
        message: "Invalid OpenAlex search parameters.",
        retryable: false,
        cause: parsedInput.error,
      });
    }

    const { query, page, perPage, sort, filters } = parsedInput.data;
    const url = new URL(`${this.config.baseUrl}/works`);
    url.searchParams.set("search", query);
    url.searchParams.set("page", String(page));
    url.searchParams.set("per-page", String(perPage));
    url.searchParams.set("select", OPENALEX_WORKS_SELECT);

    const filterClause = buildOpenAlexFilterParam(filters);
    if (filterClause) {
      url.searchParams.set("filter", filterClause);
    }

    const sortClause = resolveOpenAlexSortParam(sort);
    if (sortClause) {
      url.searchParams.set("sort", sortClause);
    }

    if (this.config.mailto) {
      url.searchParams.set("mailto", this.config.mailto);
    }

    const payload = await this.httpClient.getJson({
      provider: this.provider,
      operation: "searchPapers",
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

    return mapOpenAlexSearchResponse(payload, query, page, perPage);
  }

  async fetchPaperByExternalId(
    externalId: string,
    options: ProviderRequestOptions = {},
  ): Promise<NormalizedPaperMetadata | null> {
    const parsedId = ProviderExternalIdSchema.safeParse(externalId);
    const canonicalId = parsedId.success
      ? normalizeOpenAlexWorkId(parsedId.data)
      : null;

    if (!canonicalId) {
      throw new ResearchProviderError({
        provider: this.provider,
        operation: "fetchPaperByExternalId",
        category: "INVALID_INPUT",
        message: "Invalid OpenAlex work identifier.",
        retryable: false,
      });
    }

    const url = new URL(`${this.config.baseUrl}/works/${canonicalId}`);
    url.searchParams.set("select", OPENALEX_WORKS_SELECT);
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

      return mapOpenAlexWorkToNormalizedPaper(payload);
    } catch (error) {
      if (isResearchProviderError(error) && error.category === "NOT_FOUND") {
        return null;
      }
      throw error;
    }
  }
}
