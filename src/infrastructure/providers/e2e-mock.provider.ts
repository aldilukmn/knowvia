import { ResearchProviderError } from "./provider.errors";
import type { ResearchProviderAdapter } from "./provider.interface";
import {
  NormalizedPaperMetadataSchema,
  ProviderSearchInputSchema,
  ProviderSearchResultSchema,
  type NormalizedPaperMetadata,
  type ProviderSearchInput,
  type ProviderSearchResult,
} from "./provider.types";

const MOCK_RETRIEVED_AT = "2026-12-15T12:00:00.000Z";

function buildMockCatalog(): NormalizedPaperMetadata[] {
  const baseRecords: Array<Record<string, unknown>> = [
    {
      // Matches seed paper 1 by canonical DOI (tests cross-source deduplication -> IN_LIBRARY once)
      provider: "OPENALEX",
      externalId: "W990000001",
      doi: "10.5555/knowvia.sample.2026.001",
      title: "Spaced Retrieval Practice & Conceptual Transfer in STEM Courses",
      abstract:
        "Twelve-week randomized trial comparing spaced retrieval quizzes against re-reading in university STEM cohorts.",
      publicationYear: 2025,
      publicationDate: "2025-05-14",
      publisher: "Academic Science Press",
      journalName: "Journal of STEM Education Research",
      paperType: "article",
      language: "en",
      authors: [
        {
          name: "Dian Puspita Sari",
          normalizedName: "dian puspita sari",
          authorOrder: 1,
          isCorresponding: true,
          orcid: "0000-0002-1825-0097",
          externalId: "A9001",
          affiliations: ["Universitas Indonesia"],
        },
      ],
      citationCount: 48,
      openAccess: {
        isOpenAccess: true,
        status: "gold",
        oaUrl: "https://example.org/retrieval-open.pdf",
        license: "cc-by",
      },
      landingPageUrl: "https://example.org/papers/retrieval-2025",
      sourceUrl: "https://openalex.org/W990000001",
      provenance: {
        provider: "OPENALEX",
        retrievedAt: MOCK_RETRIEVED_AT,
        externalId: "W990000001",
        sourceUrl: "https://openalex.org/W990000001",
        fieldsProvided: ["externalId", "title", "doi"],
      },
    },
    {
      // Primary new external paper for E2E detail-triggered ingestion (citationCount: 0, openAccess: null)
      provider: "OPENALEX",
      externalId: "W990001001",
      doi: "10.9999/knowvia-e2e-external-001",
      title: "Adaptive Retrieval Intervals in Cognitive STEM Curricula",
      abstract:
        "External longitudinal evaluation measuring retention gains across adaptive spaced-retrieval schedules.",
      publicationYear: 2026,
      publicationDate: "2026-03-10",
      publisher: "Open Science Press",
      journalName: "Cognitive STEM Review",
      paperType: "article",
      language: "en",
      authors: [
        {
          name: "Nadia Putri Pratama",
          normalizedName: "nadia putri pratama",
          authorOrder: 1,
          isCorresponding: true,
          orcid: "0000-0002-1694-233X",
          externalId: "A9101",
          affiliations: ["Institut Teknologi Bandung"],
        },
      ],
      citationCount: 0,
      openAccess: {
        isOpenAccess: null,
        status: null,
        oaUrl: null,
        license: null,
      },
      landingPageUrl: "https://example.org/papers/e2e-external-001",
      sourceUrl: "https://openalex.org/W990001001",
      provenance: {
        provider: "OPENALEX",
        retrievedAt: MOCK_RETRIEVED_AT,
        externalId: "W990001001",
        sourceUrl: "https://openalex.org/W990001001",
        fieldsProvided: ["externalId", "title", "doi", "citationCount"],
      },
    },
    {
      // Simulated failing external record for recoverable ingestion error testing
      provider: "OPENALEX",
      externalId: "W990009999",
      doi: null,
      title: "Recoverable Ingestion Failure Sample on Retrieval Systems",
      abstract:
        "Fixture work whose upstream detail lookup simulates a transient provider outage.",
      publicationYear: 2024,
      publicationDate: "2024-09-01",
      publisher: "Resilience Press",
      journalName: "Systems Reliability Journal",
      paperType: "article",
      language: "en",
      authors: [
        {
          name: "Rafi Hidayat",
          normalizedName: "rafi hidayat",
          authorOrder: 1,
          isCorresponding: false,
          orcid: null,
          externalId: null,
          affiliations: ["Universitas Gadjah Mada"],
        },
      ],
      citationCount: null,
      openAccess: {
        isOpenAccess: false,
        status: "closed",
        oaUrl: null,
        license: null,
      },
      landingPageUrl: null,
      sourceUrl: "https://openalex.org/W990009999",
      provenance: {
        provider: "OPENALEX",
        retrievedAt: MOCK_RETRIEVED_AT,
        externalId: "W990009999",
        sourceUrl: "https://openalex.org/W990009999",
        fieldsProvided: ["externalId", "title"],
      },
    },
  ];

  // Additional deterministic paginated works for E2E sort, year filter, OA filter, and pagination checks
  const extraTopics = [
    { year: 2026, oa: true, cites: 92, label: "Metacognitive Scaffolding in Retrieval Learning" },
    { year: 2025, oa: true, cites: 64, label: "Formative Quizzing and Retrieval Transfer" },
    { year: 2024, oa: false, cites: 31, label: "Interleaved Problem Solving and Retrieval Gains" },
    { year: 2024, oa: true, cites: 22, label: "Worked Examples vs Retrieval Practice Loops" },
    { year: 2023, oa: true, cites: 120, label: "Longitudinal Memory Retrieval in Physics" },
    { year: 2023, oa: false, cites: 14, label: "Peer Instruction and Delayed Retrieval" },
    { year: 2026, oa: true, cites: 18, label: "Dual-Coding Aids for Scientific Retrieval" },
    { year: 2025, oa: false, cites: 5, label: "Classroom Feedback Delays in Retrieval" },
    { year: 2024, oa: true, cites: 41, label: "Concept Mapping Prior to Retrieval Testing" },
    { year: 2022, oa: true, cites: 83, label: "Spaced Practice Meta-Analysis Across Labs" },
    { year: 2026, oa: true, cites: 27, label: "Bilingual STEM Retrieval Fluency Study" },
    { year: 2023, oa: false, cites: 9, label: "Short-Answer vs Multiple-Choice Retrieval" },
  ];

  extraTopics.forEach((entry, idx) => {
    const extId = `W9900010${String(idx + 2).padStart(2, "0")}`;
    baseRecords.push({
      provider: "OPENALEX",
      externalId: extId,
      doi: `10.9999/knowvia-e2e-extra-${idx + 2}`,
      title: entry.label,
      abstract: `Deterministic mock abstract for ${entry.label}.`,
      publicationYear: entry.year,
      publicationDate: `${entry.year}-04-15`,
      publisher: "Knowvia Mock Academic Press",
      journalName: "Journal of Learning Evidence",
      paperType: "article",
      language: "en",
      authors: [
        {
          name: `Researcher ${idx + 2}`,
          normalizedName: `researcher ${idx + 2}`,
          authorOrder: 1,
          isCorresponding: true,
          orcid: null,
          externalId: null,
          affiliations: ["Knowvia Mock Lab"],
        },
      ],
      citationCount: entry.cites,
      openAccess: {
        isOpenAccess: entry.oa,
        status: entry.oa ? "gold" : "closed",
        oaUrl: entry.oa ? `https://example.org/${extId}.pdf` : null,
        license: entry.oa ? "cc-by" : null,
      },
      landingPageUrl: `https://example.org/${extId}`,
      sourceUrl: `https://openalex.org/${extId}`,
      provenance: {
        provider: "OPENALEX",
        retrievedAt: MOCK_RETRIEVED_AT,
        externalId: extId,
        sourceUrl: `https://openalex.org/${extId}`,
        fieldsProvided: ["externalId", "title", "doi", "citationCount", "openAccess"],
      },
    });
  });

  return baseRecords.map((item) => NormalizedPaperMetadataSchema.parse(item));
}

/**
 * Deterministic in-process OpenAlex mock adapter strictly for isolated E2E verification
 * when `KNOWVIA_E2E_MOCK_PROVIDERS=1` is explicitly enabled.
 */
export class E2eMockOpenAlexAdapter implements ResearchProviderAdapter {
  readonly provider = "OPENALEX" as const;
  readonly role = "PRIMARY_DISCOVERY" as const;
  readonly displayName = "OpenAlex";
  private readonly catalog: NormalizedPaperMetadata[];

  constructor() {
    this.catalog = buildMockCatalog();
  }

  async searchPapers(input: ProviderSearchInput): Promise<ProviderSearchResult> {
    const parsed = ProviderSearchInputSchema.parse(input);
    const needle = parsed.query.toLowerCase();

    const filtered = this.catalog.filter((item) => {
      const haystack = [
        item.title,
        item.abstract ?? "",
        item.doi ?? "",
        item.journalName ?? "",
      ]
        .join(" ")
        .toLowerCase();

      if (!haystack.includes(needle)) {
        return false;
      }

      if (
        parsed.filters?.publicationYearFrom !== undefined &&
        (item.publicationYear === null ||
          item.publicationYear < parsed.filters.publicationYearFrom)
      ) {
        return false;
      }
      if (
        parsed.filters?.publicationYearTo !== undefined &&
        (item.publicationYear === null ||
          item.publicationYear > parsed.filters.publicationYearTo)
      ) {
        return false;
      }
      if (
        parsed.filters?.openAccessOnly === true &&
        item.openAccess.isOpenAccess !== true
      ) {
        return false;
      }
      return true;
    });

    const sorted = [...filtered];
    if (parsed.sort === "cited_by_count") {
      sorted.sort((a, b) => (b.citationCount ?? -1) - (a.citationCount ?? -1));
    } else if (parsed.sort === "publication_date") {
      sorted.sort(
        (a, b) => (b.publicationYear ?? 0) - (a.publicationYear ?? 0),
      );
    }

    const start = (parsed.page - 1) * parsed.perPage;
    const paged = sorted.slice(start, start + parsed.perPage);

    return ProviderSearchResultSchema.parse({
      provider: "OPENALEX",
      query: parsed.query,
      items: paged,
      pagination: {
        page: parsed.page,
        perPage: parsed.perPage,
        totalCount: sorted.length,
        hasNextPage: start + paged.length < sorted.length,
      },
      retrievedAt: MOCK_RETRIEVED_AT,
    });
  }

  async fetchPaperByExternalId(
    externalId: string,
  ): Promise<NormalizedPaperMetadata | null> {
    const cleanId = externalId.trim().toUpperCase();
    if (cleanId === "W990009999") {
      throw new ResearchProviderError({
        provider: "OPENALEX",
        operation: "fetchPaperByExternalId",
        category: "UPSTREAM_ERROR",
        message: "Simulated upstream provider outage for recoverable error verification.",
        statusCode: 503,
        retryable: true,
      });
    }

    return (
      this.catalog.find((item) => item.externalId.toUpperCase() === cleanId) ??
      null
    );
  }
}
