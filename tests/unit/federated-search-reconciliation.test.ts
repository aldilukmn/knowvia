import { describe, expect, it, vi } from "vitest";
import type { ResearchProviderAdapter } from "@/infrastructure/providers/provider.interface";
import { ResearchProviderError } from "@/infrastructure/providers/provider.errors";
import type { NormalizedPaperMetadata } from "@/infrastructure/providers/provider.types";
import {
  findReconciliationCandidatesForExternalItems,
  parseUnifiedSearchParams,
  reconcileUnifiedSearchResults,
  searchInternalPapers,
  searchUnifiedPapers,
  type InternalPaperSearchDb,
  type InternalSearchPaperRow,
} from "@/lib/research/search";

function makeInternalRow(
  overrides: Partial<InternalSearchPaperRow> & { id: string },
): InternalSearchPaperRow {
  return {
    doi: "10.5555/internal.001",
    title: "Spaced Retrieval Practice in STEM",
    abstract: "Internal abstract.",
    publicationYear: 2025,
    publicationDate: new Date("2025-05-14T00:00:00.000Z"),
    publisher: "Knowvia Press",
    journalName: "Journal of Learning",
    paperType: "article",
    language: "en",
    citationCount: 42,
    openAccess: true,
    landingPageUrl: "https://example.org/internal",
    isCurated: true,
    externalIds: [
      {
        provider: "OPENALEX",
        externalId: "W100",
        sourceUrl: "https://openalex.org/W100",
      },
    ],
    paperAuthors: [
      {
        authorOrder: 1,
        author: {
          name: "Dian Puspita Sari",
          normalizedName: "dian puspita sari",
          orcid: "0000-0002-1825-0097",
        },
      },
    ],
    deepDives: [{ slug: "spaced-retrieval-long-term-retention" }],
    ...overrides,
    id: overrides.id,
  };
}

function makeExternalPaper(
  overrides: Partial<NormalizedPaperMetadata> & { externalId: string },
): NormalizedPaperMetadata {
  return {
    provider: "OPENALEX",
    doi: "10.9999/external.new",
    title: "External Research Work",
    subtitle: null,
    abstract: "External abstract.",
    publicationYear: 2026,
    publicationDate: "2026-02-01",
    publisher: "Open Publisher",
    journalName: "External Journal",
    volume: null,
    issue: null,
    pageRange: null,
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
        affiliations: ["ITB"],
      },
    ],
    citationCount: 0,
    openAccess: {
      isOpenAccess: null,
      status: null,
      oaUrl: null,
      license: null,
    },
    landingPageUrl: "https://example.org/ext",
    pdfUrl: null,
    sourceUrl: `https://openalex.org/${overrides.externalId}`,
    provenance: {
      provider: "OPENALEX",
      retrievedAt: "2026-12-15T12:00:00.000Z",
      externalId: overrides.externalId,
      sourceUrl: `https://openalex.org/${overrides.externalId}`,
      fieldsProvided: ["externalId", "title"],
    },
    ...overrides,
    externalId: overrides.externalId,
  };
}

describe("Phase 2.3: Federated Search & Unified Reconciliation", () => {
  it("validates query parameters, ignores blank optional inputs, and rejects inverted year bounds", () => {
    const parsed = parseUnifiedSearchParams({
      q: "  retrieval practice ",
      page: "",
      yearFrom: "2022",
      yearTo: "",
      openAccess: "true",
      sort: "cited_by_count",
    });

    expect(parsed).toEqual({
      q: "retrieval practice",
      page: 1,
      perPage: 10,
      sort: "cited_by_count",
      yearFrom: 2022,
      yearTo: undefined,
      openAccess: "true",
    });

    expect(() =>
      parseUnifiedSearchParams({
        q: "test",
        yearFrom: "2026",
        yearTo: "2020",
      }),
    ).toThrow();

    expect(() =>
      parseUnifiedSearchParams({
        q: "test",
        perPage: "99",
      }),
    ).toThrow();
  });

  it("queries internal PostgreSQL papers read-only with filters, canonical DOI matching, and sort order", async () => {
    const findMany = vi.fn().mockResolvedValue([
      makeInternalRow({ id: "11111111-1111-4111-8111-111111111111" }),
    ]);
    const count = vi.fn().mockResolvedValue(3);
    const db: InternalPaperSearchDb = {
      paper: { findMany, count },
    };

    const query = parseUnifiedSearchParams({
      q: "https://doi.org/10.5555/KNOWVIA.SAMPLE.001",
      yearFrom: "2020",
      yearTo: "2026",
      openAccess: "true",
      sort: "cited_by_count",
      page: "1",
      perPage: "2",
    });

    const result = await searchInternalPapers(query, db);
    expect(result.totalCount).toBe(3);
    expect(result.hasNextPage).toBe(true);
    expect(findMany).toHaveBeenCalledTimes(1);

    const callArg = findMany.mock.calls[0]?.[0];
    expect(callArg?.orderBy).toEqual([
      { citationCount: { sort: "desc", nulls: "last" } },
      { publicationYear: { sort: "desc", nulls: "last" } },
      { id: "asc" },
    ]);
    expect(JSON.stringify(callArg?.where)).toContain("10.5555/knowvia.sample.001");
    expect(JSON.stringify(callArg?.where)).toContain('"openAccess":true');
  });

  it("reconciles DOI, externalId, and ambiguous candidates without duplicating canonical papers", () => {
    const internalOnPage = makeInternalRow({
      id: "11111111-1111-4111-8111-111111111111",
      doi: "10.5555/shared.doi",
      externalIds: [{ provider: "OPENALEX", externalId: "W111", sourceUrl: null }],
    });
    const internalOffPage = makeInternalRow({
      id: "22222222-2222-4222-8222-222222222222",
      doi: null,
      title: "Off-Page Canonical Paper",
      citationCount: 0,
      openAccess: false,
      externalIds: [{ provider: "OPENALEX", externalId: "W222", sourceUrl: null }],
    });

    const extDupByDoi = makeExternalPaper({
      externalId: "W999",
      doi: "10.5555/SHARED.DOI",
      title: "Duplicate Mirror By DOI",
    });
    const extDupByExtId = makeExternalPaper({
      externalId: "W222",
      doi: null,
      title: "Off-Page Canonical Paper",
    });
    const extAmbiguousMissingYear = makeExternalPaper({
      externalId: "W333",
      doi: null,
      title: "Off-Page Canonical Paper",
      publicationYear: null,
      publicationDate: null,
    });
    const extNew = makeExternalPaper({
      externalId: "W444",
      doi: "10.9999/truly-new",
      title: "Novel External Discovery",
      citationCount: null,
      openAccess: { isOpenAccess: null, status: null, oaUrl: null, license: null },
    });

    const reconciled = reconcileUnifiedSearchResults({
      internalItems: [internalOnPage],
      externalItems: [
        extDupByDoi,
        extDupByExtId,
        extAmbiguousMissingYear,
        extNew,
      ],
      reconciliationCandidates: [internalOffPage],
      sort: "relevance",
    });

    expect(reconciled.deduplicatedCount).toBe(2);
    expect(reconciled.items.map((item) => [item.sourceStatus, item.identityStatus, item.resultKey])).toEqual([
      ["IN_LIBRARY", "CANONICAL", "paper:11111111-1111-4111-8111-111111111111"],
      ["IN_LIBRARY", "CANONICAL", "paper:22222222-2222-4222-8222-222222222222"],
      ["EXTERNAL", "AMBIGUOUS_CANDIDATE", "ext:OPENALEX:W333"],
      ["EXTERNAL", "EXTERNAL_NEW", "ext:OPENALEX:W444"],
    ]);

    // Zero vs null citationCount preserved & sorted accurately (0 above null)
    const sortedByCites = reconcileUnifiedSearchResults({
      internalItems: [internalOffPage],
      externalItems: [extNew],
      sort: "cited_by_count",
    });
    expect(sortedByCites.items.map((i) => i.citationCount)).toEqual([0, null]);
  });

  it("orchestrates read-only unified search with zero persistence and isolates external provider failures", async () => {
    const internalRow = makeInternalRow({
      id: "33333333-3333-4333-8333-333333333333",
      doi: "10.5555/knowvia.sample.001",
    });

    // Notice InternalPaperSearchDb strictly exposes ONLY findMany + count (zero write capability)
    const db: InternalPaperSearchDb = {
      paper: {
        findMany: vi.fn().mockResolvedValue([internalRow]),
        count: vi.fn().mockResolvedValue(1),
      },
    };

    const mockOpenAlex: ResearchProviderAdapter = {
      provider: "OPENALEX",
      role: "PRIMARY_DISCOVERY",
      displayName: "OpenAlex",
      searchPapers: vi.fn().mockResolvedValue({
        provider: "OPENALEX",
        query: "retrieval",
        items: [
          makeExternalPaper({
            externalId: "W-MATCH",
            doi: "10.5555/knowvia.sample.001",
          }),
          makeExternalPaper({
            externalId: "W-NEW-1",
            doi: "10.9999/ext-only",
            citationCount: 0,
            openAccess: {
              isOpenAccess: false,
              status: "closed",
              oaUrl: null,
              license: null,
            },
          }),
        ],
        pagination: {
          page: 1,
          perPage: 10,
          totalCount: 25,
          hasNextPage: true,
        },
        retrievedAt: "2026-12-15T12:00:00.000Z",
      }),
      fetchPaperByExternalId: vi.fn(),
    };

    const okResponse = await searchUnifiedPapers(
      { q: "retrieval", page: 1, perPage: 10 },
      {
        db,
        primaryProvider: mockOpenAlex,
        findReconciliationCandidates: vi.fn().mockResolvedValue([internalRow]),
      },
    );

    expect(okResponse.deduplicatedCount).toBe(1);
    expect(okResponse.items).toHaveLength(2);
    expect(okResponse.items[0]?.sourceStatus).toBe("IN_LIBRARY");
    expect(okResponse.items[1]?.sourceStatus).toBe("EXTERNAL");
    expect(okResponse.items[1]?.citationCount).toBe(0);
    expect(okResponse.items[1]?.openAccess).toBe(false);
    expect(okResponse.pagination.hasNextPage).toBe(true);
    expect(okResponse.pagination.combinedTotalCount).toBeNull();
    expect(okResponse.sources.external.status).toBe("OK");

    // External provider outage degrades cleanly without leaking upstream secrets/URLs
    const failingOpenAlex: ResearchProviderAdapter = {
      provider: "OPENALEX",
      role: "PRIMARY_DISCOVERY",
      displayName: "OpenAlex",
      searchPapers: vi.fn().mockRejectedValue(
        new ResearchProviderError({
          provider: "OPENALEX",
          operation: "searchPapers",
          category: "TIMEOUT",
          message: "Timed out contacting https://api.openalex.org/works?api_key=SECRET",
          retryable: true,
        }),
      ),
      fetchPaperByExternalId: vi.fn(),
    };

    const degradedResponse = await searchUnifiedPapers(
      { q: "retrieval", page: 1, perPage: 10 },
      { db, primaryProvider: failingOpenAlex },
    );

    expect(degradedResponse.sources.external.status).toBe("DEGRADED");
    expect(degradedResponse.sources.external.errorCode).toBe("TIMEOUT");
    expect(degradedResponse.sources.external.errorMessage).not.toContain("SECRET");
    expect(degradedResponse.items).toHaveLength(1);
    expect(degradedResponse.items[0]?.sourceStatus).toBe("IN_LIBRARY");
  });

  it("splits exact identifier lookup from heuristic year/title lookup so crowded years never crowd out exact matches", async () => {
    const exactMatch = makeInternalRow({
      id: "44444444-4444-4444-8444-444444444444",
      doi: "10.5555/exact-target-2026",
      publicationYear: 2026,
      title: "Exact Canonical Target",
      externalIds: [
        { provider: "OPENALEX", externalId: "W-EXACT", sourceUrl: null },
      ],
    });
    const heuristicRows = Array.from({ length: 50 }, (_, idx) =>
      makeInternalRow({
        id: `45000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
        doi: `10.9999/crowded-${idx + 1}`,
        publicationYear: 2026,
        title: `Same Year Noise Paper ${idx + 1}`,
        externalIds: [],
      }),
    );

    const findMany = vi
      .fn()
      .mockResolvedValueOnce([exactMatch])
      .mockResolvedValueOnce(heuristicRows);
    const db: InternalPaperSearchDb = {
      paper: {
        findMany,
        count: vi.fn().mockResolvedValue(51),
      },
    };

    const candidates = await findReconciliationCandidatesForExternalItems(
      [
        makeExternalPaper({
          externalId: "W-EXACT",
          doi: "10.5555/EXACT-TARGET-2026",
          publicationYear: 2026,
          title: "Exact Canonical Target",
        }),
      ],
      db,
    );

    expect(findMany).toHaveBeenCalledTimes(2);
    const exactQueryWhere = JSON.stringify(findMany.mock.calls[0]?.[0]?.where);
    expect(exactQueryWhere).toContain("10.5555/exact-target-2026");
    expect(exactQueryWhere).not.toContain("publicationYear");

    const heuristicQueryWhere = JSON.stringify(findMany.mock.calls[1]?.[0]?.where);
    expect(heuristicQueryWhere).toContain("publicationYear");
    expect(heuristicQueryWhere).toContain(exactMatch.id);
    expect(candidates[0]?.id).toBe(exactMatch.id);
    expect(candidates).toHaveLength(51);
  });
});
