import { describe, expect, it } from "vitest";
import type { NormalizedPaperMetadata } from "@/infrastructure/providers";
import { AppError } from "@/lib/errors/app-error";
import {
  MAX_PROVENANCE_CONFLICTS,
  MAX_PROVENANCE_JSON_BYTES,
  PROVENANCE_SCHEMA_VERSION,
  PaperProvenanceSnapshotSchema,
  createCanonicalPaperState,
  deduplicateSourceRecords,
  mergeCanonicalPaperMetadata,
  normalizeCanonicalPaper,
  parsePaperProvenance,
  serializePaperProvenance,
} from "@/lib/research/metadata";

function makeProviderPaper(
  overrides: Partial<NormalizedPaperMetadata> = {},
): NormalizedPaperMetadata {
  return {
    provider: "OPENALEX",
    externalId: "W100",
    doi: "10.1038/s41586-021-03819-2",
    title: "Baseline Study Title",
    subtitle: null,
    abstract: "Baseline abstract from OpenAlex.",
    publicationYear: 2025,
    publicationDate: "2025-01-15",
    publisher: "OpenAlex Host Org",
    journalName: "Journal Alpha",
    volume: "5",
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
        orcid: null,
        externalId: "A100",
        affiliations: ["Universitas Indonesia"],
      },
    ],
    citationCount: 10,
    openAccess: {
      isOpenAccess: true,
      status: "bronze",
      oaUrl: null,
      license: null,
    },
    landingPageUrl: "https://openalex.org/W100",
    pdfUrl: null,
    sourceUrl: "https://openalex.org/W100",
    provenance: {
      provider: "OPENALEX",
      retrievedAt: "2026-12-15T10:00:00.000Z",
      externalId: "W100",
      sourceUrl: "https://openalex.org/W100",
      fieldsProvided: ["externalId", "title", "doi"],
    },
    ...overrides,
  };
}

describe("Phase 2.2: Provenance, Curated Protection & Deduplication Merge Policy", () => {
  it("preserves factual zero citations and closed openAccess (false) instead of treating them as blank", () => {
    const existing = createCanonicalPaperState(
      makeProviderPaper({
        provider: "CROSSREF",
        externalId: "CR-100",
        citationCount: 0,
        openAccess: {
          isOpenAccess: false,
          status: "closed",
          oaUrl: null,
          license: null,
        },
        provenance: {
          provider: "CROSSREF",
          retrievedAt: "2026-12-15T09:00:00.000Z",
          externalId: "CR-100",
          sourceUrl: "https://doi.org/10.1038/s41586-021-03819-2",
          fieldsProvided: ["externalId", "title", "citationCount", "openAccess"],
        },
      }),
    );

    // Incoming unknown (null) values MUST NOT clobber factual 0 or false
    const withUnknown = mergeCanonicalPaperMetadata(
      existing,
      makeProviderPaper({
        provider: "SEMANTIC_SCHOLAR",
        externalId: "S2-100",
        citationCount: null,
        openAccess: {
          isOpenAccess: null,
          status: null,
          oaUrl: null,
          license: null,
        },
        provenance: {
          provider: "SEMANTIC_SCHOLAR",
          retrievedAt: "2026-12-15T11:00:00.000Z",
          externalId: "S2-100",
          sourceUrl: "https://api.semanticscholar.org/CorpusID:100",
          fieldsProvided: ["externalId", "title"],
        },
      }),
    );

    expect(withUnknown.paper.citationCount).toBe(0);
    expect(withUnknown.paper.openAccess.isOpenAccess).toBe(false);
    expect(withUnknown.paper.openAccess.status).toBe("closed");

    // Lower-priority provider for openAccess (SEMANTIC_SCHOLAR vs CROSSREF) also must not overwrite factual false
    const lowerPriorityClosedTest = mergeCanonicalPaperMetadata(
      existing,
      makeProviderPaper({
        provider: "SEMANTIC_SCHOLAR",
        externalId: "S2-100",
        openAccess: {
          isOpenAccess: true,
          status: "green",
          oaUrl: null,
          license: null,
        },
        provenance: {
          provider: "SEMANTIC_SCHOLAR",
          retrievedAt: "2026-12-15T12:00:00.000Z",
          externalId: "S2-100",
          sourceUrl: "https://api.semanticscholar.org/CorpusID:100",
          fieldsProvided: ["externalId", "title", "openAccess"],
        },
      }),
    );

    expect(lowerPriorityClosedTest.paper.openAccess.isOpenAccess).toBe(false);
    expect(lowerPriorityClosedTest.conflictsRecorded).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          field: "openAccess",
          existingValue: false,
          incomingValue: true,
          resolution: "KEPT_EXISTING",
        }),
      ]),
    );
  });

  it("fills null unknown fields cleanly while protecting curated papers completely", () => {
    const initialWithBlanks = createCanonicalPaperState(
      makeProviderPaper({
        provider: "OPENALEX",
        externalId: "W100",
        issue: null,
        pageRange: null,
        pdfUrl: null,
        citationCount: null,
      }),
    );

    // Non-curated record accepts fill-blanks + author ORCID enrichment + higher-priority Unpaywall OA
    const enriched = mergeCanonicalPaperMetadata(
      initialWithBlanks,
      makeProviderPaper({
        provider: "UNPAYWALL",
        externalId: "10.1038/s41586-021-03819-2",
        issue: "2",
        pageRange: "10-25",
        pdfUrl: "https://repo.example.org/fulltext.pdf",
        citationCount: 42,
        authors: [
          {
            name: "Dian Puspita Sari",
            normalizedName: "dian puspita sari",
            authorOrder: 1,
            isCorresponding: true,
            orcid: "0000-0002-1825-0097",
            externalId: null,
            affiliations: ["Universitas Indonesia", "Research Center"],
          },
        ],
        openAccess: {
          isOpenAccess: true,
          status: "gold",
          oaUrl: "https://repo.example.org/fulltext.pdf",
          license: "cc-by-4.0",
        },
        provenance: {
          provider: "UNPAYWALL",
          retrievedAt: "2026-12-15T12:00:00.000Z",
          externalId: "10.1038/s41586-021-03819-2",
          sourceUrl: "https://api.unpaywall.org/v2/10.1038/s41586-021-03819-2",
          fieldsProvided: ["externalId", "title", "openAccess"],
        },
      }),
    );

    expect(enriched.paper.issue).toBe("2");
    expect(enriched.paper.pageRange).toBe("10-25");
    expect(enriched.paper.citationCount).toBe(42);
    expect(enriched.paper.pdfUrl).toBe("https://repo.example.org/fulltext.pdf");
    expect(enriched.paper.openAccess.status).toBe("gold");
    expect(enriched.paper.openAccess.license).toBe("cc-by-4.0");
    expect(enriched.paper.authors[0]?.orcid).toBe("0000-0002-1825-0097");
    expect(enriched.paper.fieldAttribution.oaStatus?.provider).toBe("UNPAYWALL");
    expect(enriched.paper.fieldAttribution.abstract?.provider).toBe("OPENALEX");

    // Curated record MUST NOT be overwritten or auto-filled even by Crossref/Unpaywall
    const curatedExisting = {
      ...createCanonicalPaperState(
        makeProviderPaper({
          title: "Curated Editorial Title",
          subtitle: null,
          abstract: "Curated editorial abstract.",
        }),
      ),
      isCurated: true,
    };

    const afterCuratedSync = mergeCanonicalPaperMetadata(
      curatedExisting,
      makeProviderPaper({
        provider: "CROSSREF",
        externalId: "CR-100",
        title: "Provider External Title",
        subtitle: "Provider Subtitle",
        abstract: "Provider overwritten abstract.",
        citationCount: 99,
        provenance: {
          provider: "CROSSREF",
          retrievedAt: "2026-12-15T13:00:00.000Z",
          externalId: "CR-100",
          sourceUrl: "https://api.crossref.org/works/10.1038/s41586-021-03819-2",
          fieldsProvided: ["externalId", "title"],
        },
      }),
    );

    expect(afterCuratedSync.paper.title).toBe("Curated Editorial Title");
    expect(afterCuratedSync.paper.subtitle).toBeNull();
    expect(afterCuratedSync.paper.abstract).toBe("Curated editorial abstract.");
    expect(afterCuratedSync.updatedFields).toEqual([]);
    expect(afterCuratedSync.skippedProtectedFields).toContain("title");
    expect(afterCuratedSync.skippedProtectedFields).toContain("subtitle");
    expect(afterCuratedSync.conflictsRecorded).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          field: "title",
          resolution: "PROTECTED_CURATED",
        }),
      ]),
    );
    expect(afterCuratedSync.addedSourceRecords).toHaveLength(1);
  });

  it("applies provider priority rules, same-provider timestamp freshness, and remains idempotent", () => {
    const existingOpenAlex = createCanonicalPaperState(
      makeProviderPaper({
        provider: "OPENALEX",
        externalId: "W100",
        publisher: "Old Host Org",
        journalName: "Abbrev J.",
        abstract: "Rich OpenAlex abstract.",
        citationCount: 50,
      }),
    );

    // Crossref wins on publisher/journalName, loses to OpenAlex on abstract/citationCount
    const mergedCrossref = mergeCanonicalPaperMetadata(
      existingOpenAlex,
      makeProviderPaper({
        provider: "CROSSREF",
        externalId: "10.1038/s41586-021-03819-2",
        publisher: "Nature Portfolio",
        journalName: "Nature Human Behaviour",
        abstract: "Short Crossref JATS abstract.",
        citationCount: 31,
        provenance: {
          provider: "CROSSREF",
          retrievedAt: "2026-12-15T11:00:00.000Z",
          externalId: "10.1038/s41586-021-03819-2",
          sourceUrl: "https://api.crossref.org/works/10.1038/s41586-021-03819-2",
          fieldsProvided: ["externalId", "title", "publisher", "journalName"],
        },
      }),
    );

    expect(mergedCrossref.paper.publisher).toBe("Nature Portfolio");
    expect(mergedCrossref.paper.journalName).toBe("Nature Human Behaviour");
    expect(mergedCrossref.paper.abstract).toBe("Rich OpenAlex abstract.");
    expect(mergedCrossref.paper.citationCount).toBe(50);

    // Same-provider stale replay does not revert newer citationCount
    const newerOpenAlex = mergeCanonicalPaperMetadata(
      mergedCrossref.paper,
      makeProviderPaper({
        provider: "OPENALEX",
        externalId: "W100",
        citationCount: 75,
        provenance: {
          provider: "OPENALEX",
          retrievedAt: "2026-12-15T14:00:00.000Z",
          externalId: "W100",
          sourceUrl: "https://openalex.org/W100",
          fieldsProvided: ["externalId", "title", "citationCount"],
        },
      }),
    );
    expect(newerOpenAlex.paper.citationCount).toBe(75);

    const staleReplay = mergeCanonicalPaperMetadata(
      newerOpenAlex.paper,
      makeProviderPaper({
        provider: "OPENALEX",
        externalId: "W100",
        citationCount: 12,
        provenance: {
          provider: "OPENALEX",
          retrievedAt: "2026-12-15T09:00:00.000Z",
          externalId: "W100",
          sourceUrl: "https://openalex.org/W100",
          fieldsProvided: ["externalId", "title", "citationCount"],
        },
      }),
    );
    expect(staleReplay.paper.citationCount).toBe(75);
    expect(staleReplay.updatedFields).toEqual([]);

    // Re-running exact same Crossref payload produces zero changes (idempotent)
    const idempotentRepeat = mergeCanonicalPaperMetadata(
      mergedCrossref.paper,
      makeProviderPaper({
        provider: "CROSSREF",
        externalId: "10.1038/s41586-021-03819-2",
        publisher: "Nature Portfolio",
        journalName: "Nature Human Behaviour",
        abstract: "Short Crossref JATS abstract.",
        citationCount: 31,
        provenance: {
          provider: "CROSSREF",
          retrievedAt: "2026-12-15T11:00:00.000Z",
          externalId: "10.1038/s41586-021-03819-2",
          sourceUrl: "https://api.crossref.org/works/10.1038/s41586-021-03819-2",
          fieldsProvided: ["externalId", "title", "publisher", "journalName"],
        },
      }),
    );
    expect(idempotentRepeat.changed).toBe(false);
    expect(idempotentRepeat.updatedFields).toEqual([]);
    expect(idempotentRepeat.conflictsRecorded).toEqual([]);
    expect(idempotentRepeat.addedSourceRecords).toEqual([]);
  });

  it("deduplicates source records deterministically by (provider, externalId)", () => {
    const deduped = deduplicateSourceRecords([
      {
        provider: "OPENALEX",
        externalId: "W100",
        sourceUrl: null,
        retrievedAt: "2026-12-15T08:00:00.000Z",
      },
      {
        provider: "OPENALEX",
        externalId: "W100",
        sourceUrl: "https://openalex.org/W100",
        retrievedAt: "2026-12-15T10:00:00.000Z",
      },
      {
        provider: "CROSSREF",
        externalId: "10.1038/abc",
        sourceUrl: "https://api.crossref.org/works/10.1038/abc",
        retrievedAt: "2026-12-15T09:00:00.000Z",
      },
    ]);

    expect(deduped).toEqual([
      {
        provider: "CROSSREF",
        externalId: "10.1038/abc",
        sourceUrl: "https://api.crossref.org/works/10.1038/abc",
        retrievedAt: "2026-12-15T09:00:00.000Z",
      },
      {
        provider: "OPENALEX",
        externalId: "W100",
        sourceUrl: "https://openalex.org/W100",
        retrievedAt: "2026-12-15T10:00:00.000Z",
      },
    ]);
  });

  it("handles full Section 8 citationCount & openAccess unknown/zero/false matrix without truthiness collapse", () => {
    const baseUnknown = createCanonicalPaperState(
      makeProviderPaper({
        citationCount: null,
        openAccess: { isOpenAccess: null, status: null, oaUrl: null, license: null },
      }),
    );

    // 1. citationCount: null + null = null
    const cNullNull = mergeCanonicalPaperMetadata(
      baseUnknown,
      makeProviderPaper({
        provider: "CROSSREF",
        externalId: "CR-1",
        citationCount: null,
        openAccess: { isOpenAccess: null, status: null, oaUrl: null, license: null },
      }),
    );
    expect(cNullNull.paper.citationCount).toBeNull();
    expect(cNullNull.paper.openAccess.isOpenAccess).toBeNull();

    // 2. citationCount: null + 0 = 0, and openAccess: null + false = false
    const cNullZeroFalse = mergeCanonicalPaperMetadata(
      baseUnknown,
      makeProviderPaper({
        provider: "OPENALEX",
        externalId: "W100",
        citationCount: 0,
        openAccess: { isOpenAccess: false, status: "closed", oaUrl: null, license: null },
      }),
    );
    expect(cNullZeroFalse.paper.citationCount).toBe(0);
    expect(cNullZeroFalse.paper.openAccess.isOpenAccess).toBe(false);

    // 3. openAccess: null + true = true
    const oaNullTrue = mergeCanonicalPaperMetadata(
      baseUnknown,
      makeProviderPaper({
        provider: "UNPAYWALL",
        externalId: "10.1038/s41586-021-03819-2",
        openAccess: {
          isOpenAccess: true,
          status: "gold",
          oaUrl: "https://example.org/oa.pdf",
          license: "cc-by",
        },
      }),
    );
    expect(oaNullTrue.paper.openAccess.isOpenAccess).toBe(true);

    // 4. zero + positive from higher/newer OpenAlex -> updated cleanly while openAccess: null keeps false
    const cZeroToPositive = mergeCanonicalPaperMetadata(
      cNullZeroFalse.paper,
      makeProviderPaper({
        provider: "OPENALEX",
        externalId: "W100",
        citationCount: 14,
        openAccess: { isOpenAccess: null, status: null, oaUrl: null, license: null },
        provenance: {
          provider: "OPENALEX",
          retrievedAt: "2026-12-15T12:00:00.000Z",
          externalId: "W100",
          sourceUrl: "https://openalex.org/W100",
          fieldsProvided: ["externalId", "title", "citationCount"],
        },
      }),
    );
    expect(cZeroToPositive.paper.citationCount).toBe(14);
    expect(cZeroToPositive.paper.openAccess.isOpenAccess).toBe(false);

    // 5. positive + null -> preserves 14; openAccess false + null -> preserves false; openAccess true + null -> preserves true
    const cPosNull = mergeCanonicalPaperMetadata(
      cZeroToPositive.paper,
      makeProviderPaper({
        provider: "PUBMED",
        externalId: "PM-1",
        citationCount: null,
        openAccess: { isOpenAccess: null, status: null, oaUrl: null, license: null },
      }),
    );
    expect(cPosNull.paper.citationCount).toBe(14);
    expect(cPosNull.paper.openAccess.isOpenAccess).toBe(false);

    const oaTrueNull = mergeCanonicalPaperMetadata(
      oaNullTrue.paper,
      makeProviderPaper({
        provider: "PUBMED",
        externalId: "PM-2",
        openAccess: { isOpenAccess: null, status: null, oaUrl: null, license: null },
      }),
    );
    expect(oaTrueNull.paper.openAccess.isOpenAccess).toBe(true);

    // 6. conflicting OA false (OpenAlex) vs true (higher-priority Unpaywall) -> follows Unpaywall with conflict log
    const oaConflict = mergeCanonicalPaperMetadata(
      cNullZeroFalse.paper,
      makeProviderPaper({
        provider: "UNPAYWALL",
        externalId: "10.1038/s41586-021-03819-2",
        openAccess: {
          isOpenAccess: true,
          status: "green",
          oaUrl: "https://repo.example.org/oa.pdf",
          license: "cc-by",
        },
        provenance: {
          provider: "UNPAYWALL",
          retrievedAt: "2026-12-15T13:00:00.000Z",
          externalId: "10.1038/s41586-021-03819-2",
          sourceUrl: "https://api.unpaywall.org/v2/10.1038/s41586-021-03819-2",
          fieldsProvided: ["externalId", "title", "openAccess"],
        },
      }),
    );
    expect(oaConflict.paper.openAccess.isOpenAccess).toBe(true);
    expect(oaConflict.conflictsRecorded).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          field: "openAccess",
          existingProvider: "OPENALEX",
          incomingProvider: "UNPAYWALL",
          existingValue: false,
          incomingValue: true,
          resolution: "UPDATED_FROM_HIGHER_PRIORITY",
        }),
      ]),
    );
  });

  it("validates versioned bounded provenance, rejects credentials/raw blobs, and attributes derived years honestly", () => {
    const normalized = normalizeCanonicalPaper(
      makeProviderPaper({
        publicationYear: null,
        publicationDate: "2024-06-15",
        provenance: {
          provider: "OPENALEX",
          retrievedAt: "2026-12-15T10:00:00.000Z",
          externalId: "W100",
          sourceUrl: "https://openalex.org/W100",
          fieldsProvided: ["externalId", "title"],
        },
      }),
    );

    expect(normalized.publicationYear).toBe(2024);
    expect(normalized.provenance.fieldAttribution?.publicationYear?.origin).toBe(
      "DERIVED",
    );

    const compactConflicts = Array.from({ length: 65 }, (_, idx) => ({
      field: "title" as const,
      existingProvider: "OPENALEX" as const,
      incomingProvider: "SEMANTIC_SCHOLAR" as const,
      existingValue: `A${idx}`,
      incomingValue: `B${idx}`,
      resolution: "KEPT_EXISTING" as const,
      recordedAt: "2026-12-15T10:00:00.000Z",
    }));

    const serialized = serializePaperProvenance({
      fieldAttribution: normalized.provenance.fieldAttribution as Record<
        never,
        never
      >,
      conflicts: compactConflicts,
    });
    expect(serialized.version).toBe(PROVENANCE_SCHEMA_VERSION);
    expect(serialized.conflicts).toHaveLength(MAX_PROVENANCE_CONFLICTS);
    expect(parsePaperProvenance(serialized)).toEqual(serialized);

    const heavyConflicts = Array.from({ length: 50 }, (_, idx) => ({
      field: "abstract" as const,
      existingProvider: "OPENALEX" as const,
      incomingProvider: "CROSSREF" as const,
      existingValue: `Existing-${idx}-` + "x".repeat(220),
      incomingValue: `Incoming-${idx}-` + "y".repeat(220),
      resolution: "KEPT_EXISTING" as const,
      recordedAt: "2026-12-15T10:00:00.000Z",
    }));

    const serializedHeavy = serializePaperProvenance({
      fieldAttribution: normalized.provenance.fieldAttribution as Record<
        never,
        never
      >,
      conflicts: heavyConflicts,
    });
    expect(
      Buffer.byteLength(JSON.stringify(serializedHeavy), "utf8"),
    ).toBeLessThanOrEqual(MAX_PROVENANCE_JSON_BYTES);
    expect(serializedHeavy.conflicts.length).toBeLessThan(50);

    expect(
      PaperProvenanceSnapshotSchema.safeParse({
        version: 1,
        fieldAttribution: {
          title: {
            provider: "UNKNOWN_PROVIDER",
            origin: "PROVIDER",
            retrievedAt: "bad-ts",
            sourceUrl: "https://user:secret@api.example.com/work",
          },
        },
        conflicts: [],
      }).success,
    ).toBe(false);

    expect(
      PaperProvenanceSnapshotSchema.safeParse({
        version: 1,
        fieldAttribution: {},
        conflicts: [],
        rawApiResponse: { leaked: true },
      }).success,
    ).toBe(false);

    expect(() => parsePaperProvenance({ version: 2 })).toThrowError(AppError);
  });
});
