import { describe, expect, it } from "vitest";
import type { NormalizedPaperMetadata } from "@/infrastructure/providers";
import {
  resolvePaperIdentity,
  type PaperIdentityCandidate,
} from "@/lib/research/metadata";

function makeIncoming(
  overrides: Partial<NormalizedPaperMetadata> = {},
): NormalizedPaperMetadata {
  return {
    provider: "OPENALEX",
    externalId: "W20001",
    doi: "10.1038/s41586-021-03819-2",
    title: "Spaced Retrieval Practice Improves STEM Retention",
    subtitle: null,
    abstract: "Abstract text.",
    publicationYear: 2025,
    publicationDate: "2025-05-14",
    publisher: "Nature Portfolio",
    journalName: "Nature Human Behaviour",
    volume: null,
    issue: null,
    pageRange: null,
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
    citationCount: 20,
    openAccess: {
      isOpenAccess: true,
      status: "gold",
      oaUrl: "https://example.org/oa.pdf",
      license: "cc-by",
    },
    landingPageUrl: "https://example.org/paper",
    pdfUrl: "https://example.org/oa.pdf",
    sourceUrl: "https://openalex.org/W20001",
    provenance: {
      provider: "OPENALEX",
      retrievedAt: "2026-12-15T10:00:00.000Z",
      externalId: "W20001",
      sourceUrl: "https://openalex.org/W20001",
      fieldsProvided: ["externalId", "title", "doi"],
    },
    ...overrides,
  };
}

function makeCandidate(
  overrides: Partial<PaperIdentityCandidate> = {},
): PaperIdentityCandidate {
  return {
    id: "paper-1",
    doi: "10.1038/s41586-021-03819-2",
    title: "Spaced Retrieval Practice Improves STEM Retention",
    publicationYear: 2025,
    isCurated: false,
    authors: [
      {
        name: "Dian Puspita Sari",
        normalizedName: "dian puspita sari",
        orcid: "0000-0002-1825-0097",
      },
    ],
    externalIds: [{ provider: "OPENALEX", externalId: "W20001" }],
    ...overrides,
  };
}

describe("Phase 2.2: Deterministic Paper Identity Resolution", () => {
  it("Priority 1: matches via canonical DOI across providers even with slight title punctuation differences", () => {
    const incoming = makeIncoming({
      provider: "CROSSREF",
      externalId: "10.1038/s41586-021-03819-2",
      title: "Spaced retrieval practice improves STEM retention!",
    });
    const candidate = makeCandidate({
      id: "paper-doi-1",
      externalIds: [{ provider: "OPENALEX", externalId: "W20001" }],
    });

    expect(resolvePaperIdentity(incoming, [candidate])).toEqual({
      status: "MATCHED",
      matchedPaperId: "paper-doi-1",
      strategy: "DOI",
      confidence: "HIGH",
    });
  });

  it("Priority 2: matches via exact (provider, externalId) when DOI is absent", () => {
    const incoming = makeIncoming({
      provider: "OPENALEX",
      externalId: "W20001",
      doi: null,
    });
    const candidate = makeCandidate({
      id: "paper-ext-1",
      doi: null,
      externalIds: [{ provider: "OPENALEX", externalId: "W20001" }],
    });

    expect(resolvePaperIdentity(incoming, [candidate])).toEqual({
      status: "MATCHED",
      matchedPaperId: "paper-ext-1",
      strategy: "PROVIDER_EXTERNAL_ID",
      confidence: "HIGH",
    });
  });

  it("marks conflicting DOI on an external ID match as AMBIGUOUS instead of merging", () => {
    const incoming = makeIncoming({
      provider: "OPENALEX",
      externalId: "W20001",
      doi: "10.1000/new-doi",
    });
    const candidate = makeCandidate({
      id: "paper-conflict-1",
      doi: "10.1000/different-doi",
      externalIds: [{ provider: "OPENALEX", externalId: "W20001" }],
    });

    expect(resolvePaperIdentity(incoming, [candidate])).toEqual({
      status: "AMBIGUOUS",
      candidatePaperIds: ["paper-conflict-1"],
      reason: "CONFLICTING_DOI",
    });
  });

  it("marks cross-candidate conflict when DOI matches one paper and externalId belongs to another", () => {
    const incoming = makeIncoming({
      provider: "OPENALEX",
      externalId: "W999",
      doi: "10.1000/shared",
    });
    const doiOwner = makeCandidate({
      id: "paper-a",
      doi: "10.1000/shared",
      externalIds: [],
    });
    const extOwner = makeCandidate({
      id: "paper-b",
      doi: null,
      externalIds: [{ provider: "OPENALEX", externalId: "W999" }],
    });

    expect(resolvePaperIdentity(incoming, [doiOwner, extOwner])).toEqual({
      status: "AMBIGUOUS",
      candidatePaperIds: ["paper-a", "paper-b"],
      reason: "CROSS_CANDIDATE_ID_CONFLICT",
    });
  });

  it("Priority 3: matches via conservative bibliographic identity (exact normalized title + year + author/ORCID)", () => {
    const incoming = makeIncoming({
      provider: "SEMANTIC_SCHOLAR",
      externalId: "S2-888",
      doi: null,
      title: "Spaced Retrieval Practice Improves STEM Retention:",
      publicationYear: 2025,
    });
    const candidate = makeCandidate({
      id: "paper-bib-1",
      doi: null,
      title: "Spaced retrieval practice improves STEM retention",
      publicationYear: 2025,
      externalIds: [{ provider: "OPENALEX", externalId: "W20001" }],
    });

    expect(resolvePaperIdentity(incoming, [candidate])).toEqual({
      status: "MATCHED",
      matchedPaperId: "paper-bib-1",
      strategy: "CONSERVATIVE_BIBLIOGRAPHIC",
      confidence: "HIGH",
    });
  });

  it("never auto-merges when publicationYear is missing (returns AMBIGUOUS instead)", () => {
    const incoming = makeIncoming({
      provider: "PUBMED",
      externalId: "PMID-123",
      doi: null,
      publicationYear: null,
    });
    const candidate = makeCandidate({
      id: "paper-noyear-1",
      doi: null,
      externalIds: [],
    });

    expect(resolvePaperIdentity(incoming, [candidate])).toEqual({
      status: "AMBIGUOUS",
      candidatePaperIds: ["paper-noyear-1"],
      reason: "TITLE_ONLY_WITHOUT_YEAR",
    });
  });

  it("never merges same title from different publication years and flags missing author corroboration", () => {
    const differentYearIncoming = makeIncoming({
      provider: "CROSSREF",
      externalId: "CR-1",
      doi: null,
      publicationYear: 2024,
    });
    const candidate2025 = makeCandidate({
      id: "paper-2025",
      doi: null,
      publicationYear: 2025,
      externalIds: [],
    });

    expect(
      resolvePaperIdentity(differentYearIncoming, [candidate2025]),
    ).toEqual({
      status: "NEW",
      reason: "NO_MATCHING_PAPER",
    });

    const sameYearDisjointAuthors = makeIncoming({
      provider: "CROSSREF",
      externalId: "CR-2",
      doi: null,
      publicationYear: 2025,
      authors: [
        {
          name: "Completely Different Researcher",
          normalizedName: "completely different researcher",
          authorOrder: 1,
          isCorresponding: null,
          orcid: null,
          externalId: null,
          affiliations: [],
        },
      ],
    });

    expect(
      resolvePaperIdentity(sameYearDisjointAuthors, [candidate2025]),
    ).toEqual({
      status: "AMBIGUOUS",
      candidatePaperIds: ["paper-2025"],
      reason: "SIMILAR_TITLE_INSUFFICIENT_CORROBORATION",
    });
  });

  it("returns AMBIGUOUS when multiple candidates share the same DOI or externalId", () => {
    const incoming = makeIncoming({ doi: "10.1000/dup" });
    const a = makeCandidate({ id: "p-a", doi: "10.1000/dup" });
    const b = makeCandidate({ id: "p-b", doi: "10.1000/dup", externalIds: [] });

    expect(resolvePaperIdentity(incoming, [a, b])).toEqual({
      status: "AMBIGUOUS",
      candidatePaperIds: ["p-a", "p-b"],
      reason: "MULTIPLE_DOI_CANDIDATES",
    });
  });

  it("returns NEW when no DOI, externalId, or bibliographic match exists", () => {
    const incoming = makeIncoming({
      provider: "OPENALEX",
      externalId: "W-NEW",
      doi: "10.1000/unique-new",
      title: "Completely Novel Empirical Investigation",
    });
    const existing = makeCandidate({
      id: "paper-old",
      doi: "10.1000/existing",
      externalIds: [{ provider: "OPENALEX", externalId: "W-OLD" }],
    });

    expect(resolvePaperIdentity(incoming, [existing])).toEqual({
      status: "NEW",
      reason: "NO_MATCHING_PAPER",
    });
  });

  it("handles case-normalized DOI, rejects cross-provider externalId collision, and ignores invalid DOI", () => {
    const caseDoiIncoming = makeIncoming({
      provider: "CROSSREF",
      externalId: "cr-upper",
      doi: "https://DOI.ORG/10.1038/S41586-021-03819-2",
    });
    const lowercaseCandidate = makeCandidate({
      id: "paper-lower-doi",
      doi: "10.1038/s41586-021-03819-2",
      externalIds: [],
    });
    expect(resolvePaperIdentity(caseDoiIncoming, [lowercaseCandidate])).toEqual({
      status: "MATCHED",
      matchedPaperId: "paper-lower-doi",
      strategy: "DOI",
      confidence: "HIGH",
    });

    // Same externalId from different provider must NOT match under PROVIDER_EXTERNAL_ID
    const sameNumericIdDifferentProvider = makeIncoming({
      provider: "SEMANTIC_SCHOLAR",
      externalId: "12345",
      doi: null,
      title: "Distinct Semantic Scholar Article",
      publicationYear: 2026,
    });
    const pubmedCandidate = makeCandidate({
      id: "paper-pubmed-12345",
      doi: null,
      title: "Distinct PubMed Article",
      publicationYear: 2021,
      externalIds: [{ provider: "PUBMED", externalId: "12345" }],
    });
    expect(
      resolvePaperIdentity(sameNumericIdDifferentProvider, [pubmedCandidate]),
    ).toEqual({
      status: "NEW",
      reason: "NO_MATCHING_PAPER",
    });

    // Invalid DOI string is treated as null and falls back cleanly without false matching
    const invalidDoiIncoming = makeIncoming({
      provider: "OPENALEX",
      externalId: "W-INVALID-DOI",
      doi: "not-a-doi" as unknown as string,
      title: "Unique Unmatched Paper",
    });
    expect(resolvePaperIdentity(invalidDoiIncoming, [lowercaseCandidate])).toEqual({
      status: "NEW",
      reason: "NO_MATCHING_PAPER",
    });
  });
});
