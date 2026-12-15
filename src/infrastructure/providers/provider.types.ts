import { z } from "zod";

export const EXTERNAL_PAPER_PROVIDERS = [
  "OPENALEX",
  "CROSSREF",
  "SEMANTIC_SCHOLAR",
  "PUBMED",
  "UNPAYWALL",
] as const;

export type ExternalPaperProvider = (typeof EXTERNAL_PAPER_PROVIDERS)[number];

export type ResearchProviderRole =
  | "PRIMARY_DISCOVERY"
  | "DOI_ENRICHMENT"
  | "CITATION_ENRICHMENT"
  | "BIOMEDICAL_SPECIALIST"
  | "OPEN_ACCESS_ENRICHMENT";

export const ExternalPaperProviderSchema = z.enum(EXTERNAL_PAPER_PROVIDERS);

export const ProviderSearchSortSchema = z.enum([
  "relevance",
  "cited_by_count",
  "publication_date",
]);

export type ProviderSearchSort = z.infer<typeof ProviderSearchSortSchema>;

export const ProviderSearchFiltersSchema = z
  .object({
    publicationYearFrom: z.number().int().min(1800).max(2100).optional(),
    publicationYearTo: z.number().int().min(1800).max(2100).optional(),
    openAccessOnly: z.boolean().optional(),
    language: z
      .string()
      .trim()
      .regex(/^[a-zA-Z]{2,8}$/, "Language filter must be a 2-8 letter code")
      .optional(),
  })
  .strict()
  .refine(
    (filters) =>
      filters.publicationYearFrom === undefined ||
      filters.publicationYearTo === undefined ||
      filters.publicationYearFrom <= filters.publicationYearTo,
    {
      message: "publicationYearFrom must be less than or equal to publicationYearTo",
      path: ["publicationYearTo"],
    },
  );

export type ProviderSearchFilters = z.infer<typeof ProviderSearchFiltersSchema>;

export const ProviderSearchInputSchema = z
  .object({
    query: z.string().trim().min(1).max(300),
    page: z.number().int().min(1).max(100).default(1),
    perPage: z.number().int().min(1).max(50).default(10),
    sort: ProviderSearchSortSchema.default("relevance"),
    filters: ProviderSearchFiltersSchema.optional(),
  })
  .strict();

export type ProviderSearchInput = z.input<typeof ProviderSearchInputSchema>;
export type ParsedProviderSearchInput = z.infer<typeof ProviderSearchInputSchema>;

export const ProviderExternalIdSchema = z.string().trim().min(1).max(255);

export interface ProviderRequestOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  requestId?: string;
}

export const NormalizedAuthorSchema = z
  .object({
    name: z.string().trim().min(1).max(255),
    normalizedName: z.string().trim().min(1).max(255),
    authorOrder: z.number().int().min(1),
    isCorresponding: z.boolean().nullable(),
    orcid: z.string().trim().max(64).nullable(),
    externalId: z.string().trim().max(255).nullable(),
    affiliations: z.array(z.string().trim().min(1).max(255)),
  })
  .strict();

export type NormalizedAuthor = z.infer<typeof NormalizedAuthorSchema>;

export const OpenAccessStatusSchema = z.enum([
  "gold",
  "green",
  "hybrid",
  "bronze",
  "diamond",
  "closed",
  "unknown",
]);

export type OpenAccessStatus = z.infer<typeof OpenAccessStatusSchema>;

export const NormalizedOpenAccessSchema = z
  .object({
    isOpenAccess: z.boolean().nullable(),
    status: OpenAccessStatusSchema.nullable(),
    oaUrl: z.string().url().nullable(),
    license: z.string().trim().min(1).max(120).nullable(),
  })
  .strict();

export type NormalizedOpenAccess = z.infer<typeof NormalizedOpenAccessSchema>;

export const MetadataValueOriginSchema = z.enum([
  "PROVIDER",
  "NORMALIZED",
  "DERIVED",
  "CURATED",
]);

export type MetadataValueOrigin = z.infer<typeof MetadataValueOriginSchema>;

export const SafeHttpUrlSchema = z
  .string()
  .url()
  .refine(
    (value) => {
      try {
        const parsed = new URL(value);
        return (
          (parsed.protocol === "http:" || parsed.protocol === "https:") &&
          !parsed.username &&
          !parsed.password
        );
      } catch {
        return false;
      }
    },
    { message: "URL must use http/https without embedded credentials." },
  );

export const FieldProvenanceEntrySchema = z
  .object({
    provider: ExternalPaperProviderSchema.nullable(),
    origin: MetadataValueOriginSchema,
    retrievedAt: z.string().datetime(),
    externalId: z.string().trim().min(1).max(255).nullable().optional(),
    sourceUrl: SafeHttpUrlSchema.nullable().optional(),
    normalizationMethod: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .nullable()
      .optional(),
  })
  .strict();

export type FieldProvenanceEntry = z.infer<typeof FieldProvenanceEntrySchema>;

export const PaperMetadataProvenanceSchema = z
  .object({
    provider: ExternalPaperProviderSchema,
    retrievedAt: z.string().datetime(),
    externalId: z.string().trim().min(1).max(255),
    sourceUrl: z.string().url().nullable(),
    providerUpdatedAt: z.string().datetime().nullable().optional(),
    providerVersion: z.string().trim().min(1).max(64).nullable().optional(),
    fieldsProvided: z.array(z.string().trim().min(1)).min(1),
    fieldAttribution: z
      .record(z.string().trim().min(1), FieldProvenanceEntrySchema)
      .optional(),
  })
  .strict();

export type PaperMetadataProvenance = z.infer<typeof PaperMetadataProvenanceSchema>;

export const NormalizedPaperMetadataSchema = z
  .object({
    provider: ExternalPaperProviderSchema,
    externalId: z.string().trim().min(1).max(255),
    doi: z
      .string()
      .trim()
      .regex(/^10\.\d{4,9}\/\S+$/)
      .max(255)
      .nullable(),
    title: z.string().trim().min(1),
    subtitle: z.string().trim().min(1).max(500).nullable().default(null),
    abstract: z.string().trim().min(1).nullable(),
    publicationYear: z.number().int().min(1000).max(2100).nullable(),
    publicationDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable(),
    publisher: z.string().trim().min(1).max(255).nullable(),
    journalName: z.string().trim().min(1).max(255).nullable(),
    volume: z.string().trim().min(1).max(64).nullable().default(null),
    issue: z.string().trim().min(1).max(64).nullable().default(null),
    pageRange: z.string().trim().min(1).max(64).nullable().default(null),
    paperType: z.string().trim().min(1).max(100).nullable(),
    language: z.string().trim().min(1).max(16).nullable(),
    authors: z.array(NormalizedAuthorSchema),
    citationCount: z.number().int().min(0).nullable(),
    openAccess: NormalizedOpenAccessSchema,
    landingPageUrl: z.string().url().nullable(),
    pdfUrl: z.string().url().nullable().default(null),
    sourceUrl: z.string().url().nullable(),
    provenance: PaperMetadataProvenanceSchema,
  })
  .strict();

export type NormalizedPaperMetadata = z.infer<typeof NormalizedPaperMetadataSchema>;

export const ProviderPaginationSchema = z
  .object({
    page: z.number().int().min(1),
    perPage: z.number().int().min(1),
    totalCount: z.number().int().min(0).nullable(),
    hasNextPage: z.boolean(),
  })
  .strict();

export type ProviderPagination = z.infer<typeof ProviderPaginationSchema>;

export const ProviderSearchResultSchema = z
  .object({
    provider: ExternalPaperProviderSchema,
    query: z.string(),
    items: z.array(NormalizedPaperMetadataSchema),
    pagination: ProviderPaginationSchema,
    retrievedAt: z.string().datetime(),
  })
  .strict();

export type ProviderSearchResult = z.infer<typeof ProviderSearchResultSchema>;
