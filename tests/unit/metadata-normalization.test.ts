import { describe, expect, it } from "vitest";
import {
  mapOpenAlexWorkToNormalizedPaper,
  type NormalizedPaperMetadata,
} from "@/infrastructure/providers";
import {
  isValidOrcidChecksum,
  normalizeAuthorName,
  normalizeCanonicalAuthors,
  normalizeCanonicalPaper,
  normalizeDoi,
  normalizeOrcid,
  normalizePageRange,
  normalizePublicationDateInfo,
  normalizeTitleForComparison,
  normalizeUrlForComparison,
  stripUnsafeHtmlAndNormalizeText,
} from "@/lib/research/metadata";

function makeBasePaper(
  overrides: Partial<NormalizedPaperMetadata> = {},
): NormalizedPaperMetadata {
  return {
    provider: "OPENALEX",
    externalId: "W2741809807",
    doi: "10.1038/s41586-021-03819-2",
    title: "Spaced Retrieval Practice in STEM Classrooms",
    subtitle: null,
    abstract: "Controlled trial across twelve cohorts.",
    publicationYear: 2025,
    publicationDate: "2025-05-14",
    publisher: "Nature Portfolio",
    journalName: "Nature Human Behaviour",
    volume: "9",
    issue: "3",
    pageRange: "101-118",
    paperType: "article",
    language: "en",
    authors: [
      {
        name: "Dian Puspita Sari",
        normalizedName: "dian puspita sari",
        authorOrder: 1,
        isCorresponding: true,
        orcid: "0000-0002-1825-0097",
        externalId: "A5001",
        affiliations: ["Universitas Indonesia"],
      },
    ],
    citationCount: 15,
    openAccess: {
      isOpenAccess: true,
      status: "gold",
      oaUrl: "https://example.org/open.pdf",
      license: "cc-by",
    },
    landingPageUrl: "https://example.org/paper",
    pdfUrl: "https://example.org/open.pdf",
    sourceUrl: "https://openalex.org/W2741809807",
    provenance: {
      provider: "OPENALEX",
      retrievedAt: "2026-12-15T10:00:00.000Z",
      externalId: "W2741809807",
      sourceUrl: "https://openalex.org/W2741809807",
      fieldsProvided: ["externalId", "title", "doi"],
    },
    ...overrides,
  };
}

describe("Phase 2.2: Metadata Normalization & Sanitization", () => {
  it("normalizes DOIs and rejects malformed or overflowing identifiers", () => {
    expect(normalizeDoi("https://doi.org/10.1038/NATURE12373.")).toBe(
      "10.1038/nature12373",
    );
    expect(normalizeDoi("http://dx.doi.org/10.5555/ABC.2026;")).toBe(
      "10.5555/abc.2026",
    );
    expect(normalizeDoi("DOI: 10.1145/1234567.1234568")).toBe(
      "10.1145/1234567.1234568",
    );
    expect(normalizeDoi("10.123/short-prefix")).toBeNull();
    expect(normalizeDoi(`10.5555/${"x".repeat(260)}`)).toBeNull();
    expect(normalizeDoi("10.5555/bad\u0007control")).toBeNull();
  });

  it("enforces ISO 7064 Mod 11-2 checksum on ORCID normalization", () => {
    expect(isValidOrcidChecksum("0000-0002-1825-0097")).toBe(true);
    expect(isValidOrcidChecksum("0000-0002-1694-233X")).toBe(true);
    expect(isValidOrcidChecksum("0000-0001-2345-6789")).toBe(true);
    expect(isValidOrcidChecksum("0000-0002-1825-009X")).toBe(false);

    expect(normalizeOrcid("https://www.orcid.org/0000-0002-1694-233x")).toBe(
      "0000-0002-1694-233X",
    );
    expect(normalizeOrcid("0000000218250097")).toBe("0000-0002-1825-0097");
    expect(normalizeOrcid("orcid: 0000-0001-2345-6789")).toBe(
      "0000-0001-2345-6789",
    );
    expect(normalizeOrcid("0000-0002-1825-009X")).toBeNull();
    expect(normalizeOrcid("1234-5678")).toBeNull();
  });

  it("strips unsafe HTML/script tags, decodes entities, and normalizes comparison titles", () => {
    expect(
      stripUnsafeHtmlAndNormalizeText(
        "<p><i>Homo sapiens</i> H<sub>2</sub>O &amp; p &lt; 0.05<script>alert(1)</script></p>",
      ),
    ).toBe("Homo sapiens H2O & p < 0.05");

    expect(stripUnsafeHtmlAndNormalizeText("   \n\t   ")).toBeNull();

    expect(
      normalizeTitleForComparison(
        "  <i>Naïve</i>   Bayesian — Approach: A Meta-Analysis! ",
      ),
    ).toBe("naive bayesian approach a meta analysis");

    expect(normalizeAuthorName("  Dr.   José  María   López ")).toBe(
      "dr. jose maria lopez",
    );
  });

  it("normalizes comparison URLs, publication dates, and page ranges safely", () => {
    expect(
      normalizeUrlForComparison(
        "HTTPS://Example.org:443/papers/123/?utm_source=oa&b=2&a=1#abstract",
      ),
    ).toBe("https://example.org/papers/123?a=1&b=2");
    expect(normalizeUrlForComparison("javascript:alert(1)")).toBeNull();

    expect(
      normalizePublicationDateInfo({
        publicationDate: "2024-02-29",
        publicationYear: null,
      }),
    ).toEqual({
      publicationDate: "2024-02-29",
      publicationYear: 2024,
    });

    // Rejects invalid calendar rollover dates while handling partial year strings
    expect(
      normalizePublicationDateInfo({
        publicationDate: "2025-02-30",
        publicationYear: 2025,
      }),
    ).toEqual({
      publicationDate: null,
      publicationYear: 2025,
    });
    expect(
      normalizePublicationDateInfo({
        publicationDate: "2023-09",
        publicationYear: null,
      }),
    ).toEqual({
      publicationDate: null,
      publicationYear: 2023,
    });

    expect(
      normalizePageRange({ firstPage: " 12 ", lastPage: "24" }),
    ).toBe("12-24");
    expect(normalizePageRange({ firstPage: "12", lastPage: "12" })).toBe("12");
    expect(normalizePageRange({ pageRange: " 101 – 118 " })).toBe("101-118");
  });

  it("conservatively deduplicates identical authors and re-indexes sequential order", () => {
    const authors = normalizeCanonicalAuthors([
      {
        name: "  Dian Puspita Sari  ",
        normalizedName: "dian puspita sari",
        authorOrder: 1,
        isCorresponding: true,
        orcid: "0000-0002-1825-0097",
        externalId: "A1",
        affiliations: ["Universitas Indonesia"],
      },
      {
        name: "Dian Puspita Sari",
        normalizedName: "dian puspita sari",
        authorOrder: 5,
        isCorresponding: null,
        orcid: "https://orcid.org/0000-0002-1825-0097",
        externalId: "A1",
        affiliations: ["Universitas Indonesia", "FMIPA UI"],
      },
      {
        name: "   ",
        normalizedName: "",
        authorOrder: 2,
        isCorresponding: null,
        orcid: null,
        externalId: null,
        affiliations: [],
      },
      {
        name: "Thomas H. Miller",
        normalizedName: "thomas h. miller",
        authorOrder: 9,
        isCorresponding: false,
        orcid: null,
        externalId: null,
        affiliations: ["University of Leeds"],
      },
    ]);

    expect(authors).toEqual([
      {
        name: "Dian Puspita Sari",
        normalizedName: "dian puspita sari",
        authorOrder: 1,
        isCorresponding: true,
        orcid: "0000-0002-1825-0097",
        externalId: "A1",
        affiliations: ["Universitas Indonesia", "FMIPA UI"],
      },
      {
        name: "Thomas H. Miller",
        normalizedName: "thomas h. miller",
        authorOrder: 2,
        isCorresponding: false,
        orcid: null,
        externalId: null,
        affiliations: ["University of Leeds"],
      },
    ]);
  });

  it("maps OpenAlex biblio, updated_date, pdfUrl, and preserves unknown (null) vs 0 vs false", () => {
    const openAlexZeroAndClosed = mapOpenAlexWorkToNormalizedPaper(
      {
        id: "https://openalex.org/W999111",
        title: "<b>Zero-Citation</b> Study of &amp; Methods",
        publication_year: 2026,
        updated_date: "2026-12-10",
        cited_by_count: 0,
        biblio: {
          volume: "12",
          issue: "4",
          first_page: "45",
          last_page: "59",
        },
        open_access: {
          is_oa: false,
          oa_status: "closed",
          oa_url: null,
        },
        best_oa_location: null,
        primary_location: {
          landing_page_url: "https://publisher.example/article",
          pdf_url: "https://publisher.example/article.pdf",
        },
      },
      "2026-12-15T08:00:00.000Z",
    );

    expect(openAlexZeroAndClosed.title).toBe("Zero-Citation Study of & Methods");
    expect(openAlexZeroAndClosed.volume).toBe("12");
    expect(openAlexZeroAndClosed.issue).toBe("4");
    expect(openAlexZeroAndClosed.pageRange).toBe("45-59");
    expect(openAlexZeroAndClosed.pdfUrl).toBe(
      "https://publisher.example/article.pdf",
    );
    expect(openAlexZeroAndClosed.citationCount).toBe(0);
    expect(openAlexZeroAndClosed.openAccess.isOpenAccess).toBe(false);
    expect(openAlexZeroAndClosed.provenance.providerUpdatedAt).toBe(
      "2026-12-10T00:00:00.000Z",
    );
    expect(openAlexZeroAndClosed.provenance.fieldAttribution?.citationCount).toEqual({
      provider: "OPENALEX",
      origin: "PROVIDER",
      retrievedAt: "2026-12-15T08:00:00.000Z",
      externalId: "W999111",
      sourceUrl: "https://openalex.org/W999111",
    });

    const canonicalUnknown = normalizeCanonicalPaper(
      makeBasePaper({
        citationCount: null,
        openAccess: {
          isOpenAccess: null,
          status: null,
          oaUrl: null,
          license: null,
        },
        abstract: null,
      }),
    );

    expect(canonicalUnknown.citationCount).toBeNull();
    expect(canonicalUnknown.openAccess.isOpenAccess).toBeNull();
    expect(canonicalUnknown.provenance.fieldsProvided).not.toContain("citationCount");
    expect(canonicalUnknown.provenance.fieldsProvided).not.toContain("openAccess");
    expect(canonicalUnknown.provenance.fieldAttribution?.citationCount).toBeUndefined();
  });
});
