import { z } from "zod";
import {
  ExternalPaperProviderSchema,
  ProviderSearchSortSchema,
  type ExternalPaperProvider,
} from "@/infrastructure/providers/provider.types";

export const SEARCH_OPEN_ACCESS_FILTER = ["all", "true"] as const;
export type SearchOpenAccessFilter = (typeof SEARCH_OPEN_ACCESS_FILTER)[number];

export const UnifiedPaperSearchQuerySchema = z
  .object({
    q: z.string().trim().max(300).default(""),
    page: z.coerce.number().int().min(1).max(50).default(1),
    perPage: z.coerce.number().int().min(1).max(25).default(10),
    sort: ProviderSearchSortSchema.default("relevance"),
    yearFrom: z.coerce.number().int().min(1800).max(2100).optional(),
    yearTo: z.coerce.number().int().min(1800).max(2100).optional(),
    openAccess: z.enum(SEARCH_OPEN_ACCESS_FILTER).default("all"),
  })
  .strict()
  .refine(
    (value) =>
      value.yearFrom === undefined ||
      value.yearTo === undefined ||
      value.yearFrom <= value.yearTo,
    {
      message: "yearFrom must be less than or equal to yearTo",
      path: ["yearTo"],
    },
  );

export type UnifiedPaperSearchQueryInput = z.input<
  typeof UnifiedPaperSearchQuerySchema
>;
export type ParsedUnifiedPaperSearchQuery = z.infer<
  typeof UnifiedPaperSearchQuerySchema
>;

function normalizeParamValue(
  raw: string | string[] | undefined,
): string | undefined {
  const first = Array.isArray(raw) ? raw[0] : raw;
  if (typeof first !== "string") {
    return undefined;
  }
  const trimmed = first.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Parses URL search parameters into a validated `ParsedUnifiedPaperSearchQuery`.
 * Treats empty query parameter strings cleanly as omitted optional filters.
 */
export function parseUnifiedSearchParams(
  rawParams: Record<string, string | string[] | undefined>,
): ParsedUnifiedPaperSearchQuery {
  return UnifiedPaperSearchQuerySchema.parse({
    q: normalizeParamValue(rawParams.q) ?? "",
    page: normalizeParamValue(rawParams.page),
    perPage: normalizeParamValue(rawParams.perPage),
    sort: normalizeParamValue(rawParams.sort),
    yearFrom: normalizeParamValue(rawParams.yearFrom),
    yearTo: normalizeParamValue(rawParams.yearTo),
    openAccess: normalizeParamValue(rawParams.openAccess),
  });
}

export const SearchSourceStatusSchema = z.enum(["IN_LIBRARY", "EXTERNAL"]);
export type SearchSourceStatus = z.infer<typeof SearchSourceStatusSchema>;

export const SearchIdentityStatusSchema = z.enum([
  "CANONICAL",
  "EXTERNAL_NEW",
  "AMBIGUOUS_CANDIDATE",
]);
export type SearchIdentityStatus = z.infer<typeof SearchIdentityStatusSchema>;

export const UnifiedSearchAuthorSchema = z
  .object({
    name: z.string().trim().min(1),
    orcid: z.string().nullable(),
  })
  .strict();

export type UnifiedSearchAuthor = z.infer<typeof UnifiedSearchAuthorSchema>;

export const UnifiedSearchResultItemSchema = z
  .object({
    resultKey: z.string().min(1),
    sourceStatus: SearchSourceStatusSchema,
    identityStatus: SearchIdentityStatusSchema,
    paperId: z.string().uuid().nullable(),
    externalRef: z
      .object({
        provider: ExternalPaperProviderSchema,
        externalId: z.string().min(1),
      })
      .nullable(),
    title: z.string().min(1),
    abstract: z.string().nullable(),
    doi: z.string().nullable(),
    publicationYear: z.number().int().nullable(),
    publicationDate: z.string().nullable(),
    publisher: z.string().nullable(),
    journalName: z.string().nullable(),
    paperType: z.string().nullable(),
    language: z.string().nullable(),
    authors: z.array(UnifiedSearchAuthorSchema),
    citationCount: z.number().int().min(0).nullable(),
    openAccess: z.boolean().nullable(),
    isCurated: z.boolean(),
    landingPageUrl: z.string().nullable(),
    sourceUrl: z.string().nullable(),
    provider: ExternalPaperProviderSchema.nullable(),
    retrievedAt: z.string().nullable(),
    deepDiveSlug: z.string().nullable(),
  })
  .strict();

export type UnifiedSearchResultItem = z.infer<
  typeof UnifiedSearchResultItemSchema
>;

export interface UnifiedPaperSearchPagination {
  page: number;
  perPage: number;
  hasNextPage: boolean;
  internalTotalCount: number;
  externalTotalCount: number | null;
  combinedTotalCount: number | null;
}

export interface UnifiedSearchSourceDiagnostics {
  internal: {
    status: "OK";
    count: number;
  };
  external: {
    provider: ExternalPaperProvider;
    status: "OK" | "DEGRADED" | "SKIPPED";
    count: number;
    retrievedAt: string | null;
    errorCode?: string;
    errorMessage?: string;
  };
}

export interface UnifiedPaperSearchResponse {
  query: ParsedUnifiedPaperSearchQuery;
  items: UnifiedSearchResultItem[];
  pagination: UnifiedPaperSearchPagination;
  sources: UnifiedSearchSourceDiagnostics;
  deduplicatedCount: number;
}
