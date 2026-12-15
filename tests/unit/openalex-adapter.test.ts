import { describe, expect, it, vi } from "vitest";
import {
  OpenAlexProvider,
  ResearchProviderError,
  mapOpenAlexWorkToNormalizedPaper,
  normalizeOpenAlexWorkId,
  reconstructOpenAlexAbstract,
} from "@/infrastructure/providers";

function createSilentLogger() {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
}

function buildSampleOpenAlexWork(overrides: Record<string, unknown> = {}) {
  return {
    id: "https://openalex.org/W2741809807",
    ids: {
      openalex: "https://openalex.org/W2741809807",
      doi: "https://doi.org/10.1038/S41586-021-03819-2",
    },
    doi: "https://doi.org/10.1038/S41586-021-03819-2",
    title: "Retrieval Practice in STEM Education",
    display_name: "Retrieval Practice in STEM Education",
    abstract_inverted_index: {
      Spaced: [0],
      retrieval: [1],
      improves: [2],
      "retention.": [3],
    },
    publication_year: 2025,
    publication_date: "2025-05-14",
    type: "article",
    language: "EN",
    cited_by_count: 128,
    open_access: {
      is_oa: true,
      oa_status: "gold",
      oa_url: "https://journal.example.org/open.pdf",
    },
    primary_location: {
      is_oa: true,
      landing_page_url: "https://journal.example.org/articles/1",
      pdf_url: "https://journal.example.org/open.pdf",
      license: "cc-by",
      source: {
        id: "https://openalex.org/S123",
        display_name: "Journal of Applied Learning",
        host_organization_name: "Academic Press",
        type: "journal",
      },
    },
    best_oa_location: {
      is_oa: true,
      landing_page_url: "https://journal.example.org/articles/1",
      pdf_url: "https://journal.example.org/open.pdf",
      license: "cc-by",
    },
    authorships: [
      {
        author_position: "first",
        is_corresponding: true,
        raw_author_name: "Dian Puspita Sari",
        author: {
          id: "https://openalex.org/A5001",
          display_name: "Dian Puspita Sari",
          orcid: "https://orcid.org/0000-0002-1694-233x",
        },
        institutions: [{ id: "I1", display_name: "Universitas Indonesia" }],
        raw_affiliation_strings: ["Universitas Indonesia"],
      },
      {
        author_position: "last",
        is_corresponding: false,
        raw_author_name: "Thomas H. Miller",
        author: {
          id: "https://openalex.org/A5002",
          display_name: "Thomas H. Miller",
          orcid: null,
        },
        institutions: [{ id: "I2", display_name: "University of Leeds" }],
        raw_affiliation_strings: ["Department of Education, University of Leeds"],
      },
    ],
    ...overrides,
  };
}

describe("Phase 2.1: OpenAlex Adapter & Mapper", () => {
  it("executes searchPapers with bounded params, filters, sort, mailto, and maps normalized results", async () => {
    const requestedUrls: string[] = [];
    const fetchFn = vi.fn(async (input: string | URL) => {
      requestedUrls.push(String(input));
      return new Response(
        JSON.stringify({
          meta: { count: 25, page: 2, per_page: 10 },
          results: [buildSampleOpenAlexWork()],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const adapter = new OpenAlexProvider(
      { mailto: "dev@knowvia.local" },
      { fetchFn, logger: createSilentLogger() },
    );

    const result = await adapter.searchPapers({
      query: "spaced retrieval",
      page: 2,
      perPage: 10,
      sort: "cited_by_count",
      filters: {
        publicationYearFrom: 2020,
        publicationYearTo: 2025,
        openAccessOnly: true,
        language: "en",
      },
    });

    expect(requestedUrls).toHaveLength(1);
    const parsedUrl = new URL(requestedUrls[0]!);
    expect(parsedUrl.origin).toBe("https://api.openalex.org");
    expect(parsedUrl.pathname).toBe("/works");
    expect(parsedUrl.searchParams.get("search")).toBe("spaced retrieval");
    expect(parsedUrl.searchParams.get("page")).toBe("2");
    expect(parsedUrl.searchParams.get("per-page")).toBe("10");
    expect(parsedUrl.searchParams.get("sort")).toBe("cited_by_count:desc");
    expect(parsedUrl.searchParams.get("filter")).toBe(
      "publication_year:2020-2025,is_oa:true,language:en",
    );
    expect(parsedUrl.searchParams.get("mailto")).toBe("dev@knowvia.local");

    expect(result.provider).toBe("OPENALEX");
    expect(result.pagination).toEqual({
      page: 2,
      perPage: 10,
      totalCount: 25,
      hasNextPage: true,
    });
    expect(result.items).toHaveLength(1);

    const item = result.items[0]!;
    expect(item.externalId).toBe("W2741809807");
    expect(item.doi).toBe("10.1038/s41586-021-03819-2");
    expect(item.abstract).toBe("Spaced retrieval improves retention.");
    expect(item.journalName).toBe("Journal of Applied Learning");
    expect(item.publisher).toBe("Academic Press");
    expect(item.citationCount).toBe(128);
    expect(item.language).toBe("en");
    expect(item.authors).toEqual([
      {
        name: "Dian Puspita Sari",
        normalizedName: "dian puspita sari",
        authorOrder: 1,
        isCorresponding: true,
        orcid: "0000-0002-1694-233X",
        externalId: "A5001",
        affiliations: ["Universitas Indonesia"],
      },
      {
        name: "Thomas H. Miller",
        normalizedName: "thomas h. miller",
        authorOrder: 2,
        isCorresponding: false,
        orcid: null,
        externalId: "A5002",
        affiliations: [
          "University of Leeds",
          "Department of Education, University of Leeds",
        ],
      },
    ]);
    expect(item.openAccess).toEqual({
      isOpenAccess: true,
      status: "gold",
      oaUrl: "https://journal.example.org/open.pdf",
      license: "cc-by",
    });
    expect(item.provenance.sourceUrl).toBe("https://openalex.org/W2741809807");
    expect(item.provenance.fieldsProvided).toContain("abstract");
  });

  it("fetches single work by canonical ID or OpenAlex URL and returns null on HTTP 404", async () => {
    const requestedUrls: string[] = [];
    const fetchFn = vi
      .fn()
      .mockImplementationOnce(async (input: string | URL) => {
        requestedUrls.push(String(input));
        return new Response(JSON.stringify(buildSampleOpenAlexWork()), {
          status: 200,
        });
      })
      .mockImplementationOnce(async (input: string | URL) => {
        requestedUrls.push(String(input));
        return new Response("Not Found", { status: 404 });
      });

    const adapter = new OpenAlexProvider(
      {},
      { fetchFn, logger: createSilentLogger() },
    );

    const paper = await adapter.fetchPaperByExternalId(
      "https://openalex.org/W2741809807",
    );
    expect(paper?.externalId).toBe("W2741809807");
    expect(new URL(requestedUrls[0]!).pathname).toBe("/works/W2741809807");

    const missing = await adapter.fetchPaperByExternalId("w99999999");
    expect(missing).toBeNull();
    expect(new URL(requestedUrls[1]!).pathname).toBe("/works/W99999999");
  });

  it("preserves unavailable fields as null without inventing citations or licenses", () => {
    const mapped = mapOpenAlexWorkToNormalizedPaper(
      buildSampleOpenAlexWork({
        doi: null,
        ids: { openalex: "https://openalex.org/W100" },
        id: "https://openalex.org/W100",
        abstract_inverted_index: null,
        publication_date: "not-a-date",
        cited_by_count: null,
        open_access: { is_oa: null, oa_status: null, oa_url: null },
        primary_location: null,
        best_oa_location: null,
        authorships: [],
      }),
    );

    expect(mapped.doi).toBeNull();
    expect(mapped.abstract).toBeNull();
    expect(mapped.publicationDate).toBeNull();
    expect(mapped.citationCount).toBeNull();
    expect(mapped.publisher).toBeNull();
    expect(mapped.journalName).toBeNull();
    expect(mapped.landingPageUrl).toBeNull();
    expect(mapped.openAccess).toEqual({
      isOpenAccess: null,
      status: null,
      oaUrl: null,
      license: null,
    });
    expect(mapped.authors).toEqual([]);
  });

  it("handles malformed OpenAlex work and search responses safely", async () => {
    expect(() =>
      mapOpenAlexWorkToNormalizedPaper({ id: "https://openalex.org/W1", title: "" }),
    ).toThrowError(ResearchProviderError);

    expect(reconstructOpenAlexAbstract(null)).toBeNull();
    expect(reconstructOpenAlexAbstract({ bad: [-1, 999999] })).toBeNull();

    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ meta: { count: 1 } }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            meta: { count: 2, page: 1, per_page: 10 },
            results: [
              { id: "bad-id", title: "Invalid item" },
              buildSampleOpenAlexWork({ id: "https://openalex.org/W2" }),
            ],
          }),
          { status: 200 },
        ),
      );

    const adapter = new OpenAlexProvider(
      {},
      { fetchFn, logger: createSilentLogger() },
    );

    await expect(adapter.searchPapers({ query: "test" })).rejects.toMatchObject({
      category: "INVALID_RESPONSE",
    });

    const partialValid = await adapter.searchPapers({ query: "test" });
    expect(partialValid.items).toHaveLength(1);
    expect(partialValid.items[0]?.externalId).toBe("W2");
  });

  it("rejects invalid search bounds and path traversal / arbitrary URL external IDs before HTTP", async () => {
    const fetchFn = vi.fn();
    const adapter = new OpenAlexProvider(
      {},
      { fetchFn, logger: createSilentLogger() },
    );

    expect(normalizeOpenAlexWorkId("../etc/passwd")).toBeNull();
    expect(normalizeOpenAlexWorkId("https://evil.example/W123")).toBeNull();
    expect(normalizeOpenAlexWorkId("https://openalex.org/W123?admin=true")).toBeNull();

    await expect(
      adapter.fetchPaperByExternalId("https://evil.example/W123"),
    ).rejects.toMatchObject({
      category: "INVALID_INPUT",
      retryable: false,
    });

    await expect(
      adapter.searchPapers({ query: "a".repeat(301) }),
    ).rejects.toMatchObject({
      category: "INVALID_INPUT",
    });

    await expect(
      adapter.searchPapers({ query: "learning", perPage: 999 }),
    ).rejects.toMatchObject({
      category: "INVALID_INPUT",
    });

    expect(fetchFn).not.toHaveBeenCalled();
  });
});
