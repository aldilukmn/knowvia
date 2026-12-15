import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { GET as getExternalPaperApi } from "@/app/api/v1/papers/external/[provider]/[...externalId]/route";
import { GET as getPaperByIdApi } from "@/app/api/v1/papers/[id]/route";
import { GET as getRelatedPapersApi } from "@/app/api/v1/papers/[id]/related/route";
import { GET as searchPapersApi } from "@/app/api/v1/papers/search/route";
import { GET as getTopicPapersApi } from "@/app/api/v1/topics/[slug]/papers/route";
import type { PaperIdentityDb } from "@/infrastructure/database/paper-identity.repository";
import {
  CrossrefProvider,
  UnpaywallProvider,
  mapCrossrefWorkToNormalizedPaper,
  mapUnpaywallWorkToNormalizedPaper,
} from "@/infrastructure/providers";
import { ResearchProviderError } from "@/infrastructure/providers/provider.errors";
import type { ResearchProviderAdapter } from "@/infrastructure/providers/provider.interface";
import {
  enrichPaperSelectively,
  shouldEnrichWithCrossref,
  shouldEnrichWithUnpaywall,
  type EnrichmentReadDb,
} from "@/lib/research/enrichment";
import { resolveAndIngestExternalPaper } from "@/lib/research/papers";

describe("Phase 2.3: Selective Enrichment, Detail-Triggered Ingestion & Paper APIs", () => {
  it("maps Crossref and Unpaywall payloads faithfully without fabricating OA or abstract claims", () => {
    const crossrefMapped = mapCrossrefWorkToNormalizedPaper(
      {
        status: "ok",
        message: {
          DOI: "https://doi.org/10.1038/S41586-021-03819-2",
          title: ["<b>Formal</b> Crossref Title"],
          subtitle: ["A Rigorous Subtitle"],
          abstract: "<jats:p>JATS structured abstract.</jats:p>",
          publisher: "Springer Nature",
          "container-title": ["Nature"],
          volume: "595",
          issue: "7867",
          page: "100-108",
          type: "journal-article",
          language: "EN",
          "is-referenced-by-count": 77,
          issued: { "date-parts": [[2025, 5, 14]] },
          author: [
            {
              given: "Dian Puspita",
              family: "Sari",
              ORCID: "https://orcid.org/0000-0002-1825-0097",
              affiliation: [{ name: "Universitas Indonesia" }],
            },
          ],
          URL: "https://www.nature.com/articles/s41586-021-03819-2",
        },
      },
      "2026-12-15T12:00:00.000Z",
    );

    expect(crossrefMapped.provider).toBe("CROSSREF");
    expect(crossrefMapped.doi).toBe("10.1038/s41586-021-03819-2");
    expect(crossrefMapped.title).toBe("Formal Crossref Title");
    expect(crossrefMapped.abstract).toBe("JATS structured abstract.");
    expect(crossrefMapped.publicationDate).toBe("2025-05-14");
    expect(crossrefMapped.citationCount).toBe(77);
    expect(crossrefMapped.openAccess.isOpenAccess).toBeNull();

    const unpaywallUnknown = mapUnpaywallWorkToNormalizedPaper(
      {
        doi: "10.1038/s41586-021-03819-2",
        title: "Sample Unpaywall Record",
        is_oa: null,
        oa_status: null,
        best_oa_location: null,
      },
      "2026-12-15T12:00:00.000Z",
    );
    expect(unpaywallUnknown.openAccess.isOpenAccess).toBeNull();

    const unpaywallClosed = mapUnpaywallWorkToNormalizedPaper(
      {
        doi: "10.1038/s41586-021-03819-2",
        title: "Closed Unpaywall Record",
        is_oa: false,
        oa_status: "closed",
        best_oa_location: null,
      },
      "2026-12-15T12:00:00.000Z",
    );
    expect(unpaywallClosed.openAccess.isOpenAccess).toBe(false);
    expect(unpaywallClosed.openAccess.status).toBe("closed");
  });

  it("evaluates Crossref/Unpaywall selective eligibility and isolates secondary provider failures", async () => {
    expect(
      shouldEnrichWithCrossref({
        id: "p1",
        doi: "10.1000/test",
        publisher: null,
        journalName: "J",
        publicationDate: new Date(),
        openAccess: null,
        isCurated: false,
        externalIds: [{ provider: "OPENALEX" }],
        paperAuthors: [{ authorId: "a1" }],
      }),
    ).toBe(true);

    // Curated papers or already-complete records never trigger Crossref
    expect(
      shouldEnrichWithCrossref({
        id: "p2",
        doi: "10.1000/test",
        publisher: null,
        journalName: null,
        publicationDate: null,
        openAccess: null,
        isCurated: true,
        externalIds: [],
        paperAuthors: [],
      }),
    ).toBe(false);

    expect(
      shouldEnrichWithUnpaywall(
        {
          id: "p1",
          doi: "10.1000/test",
          publisher: "P",
          journalName: "J",
          publicationDate: new Date(),
          openAccess: null,
          isCurated: false,
          externalIds: [{ provider: "OPENALEX" }],
          paperAuthors: [{ authorId: "a1" }],
        },
        true,
      ),
    ).toBe(true);

    // Known false or missing email skips Unpaywall
    expect(
      shouldEnrichWithUnpaywall(
        {
          id: "p3",
          doi: "10.1000/test",
          publisher: "P",
          journalName: "J",
          publicationDate: new Date(),
          openAccess: false,
          isCurated: false,
          externalIds: [],
          paperAuthors: [{ authorId: "a1" }],
        },
        true,
      ),
    ).toBe(false);

    const readDb: EnrichmentReadDb = {
      paper: {
        findUnique: vi.fn().mockResolvedValue({
          id: "44444444-4444-4444-8444-444444444444",
          doi: "10.1000/enrich",
          publisher: null,
          journalName: null,
          publicationDate: null,
          openAccess: null,
          isCurated: false,
          externalIds: [{ provider: "OPENALEX" }],
          paperAuthors: [{ authorId: "a1" }],
        }),
      },
    };

    const failingCrossref: ResearchProviderAdapter = {
      provider: "CROSSREF",
      role: "DOI_ENRICHMENT",
      displayName: "Crossref",
      searchPapers: vi.fn(),
      fetchPaperByExternalId: vi.fn().mockRejectedValue(
        new ResearchProviderError({
          provider: "CROSSREF",
          operation: "fetchPaperByExternalId",
          category: "UPSTREAM_ERROR",
          message: "Crossref 503",
          statusCode: 503,
        }),
      ),
    };

    const unpaywallEmpty = new UnpaywallProvider({ email: undefined });
    const summary = await enrichPaperSelectively(
      "44444444-4444-4444-8444-444444444444",
      {
        readDb,
        crossrefProvider: failingCrossref,
        unpaywallProvider: unpaywallEmpty,
      },
    );

    expect(summary.attempted).toEqual(["CROSSREF"]);
    expect(summary.failed).toEqual(["CROSSREF"]);
    expect(summary.updated).toBe(false);

    const crAdapter = new CrossrefProvider({ mailto: "qa@knowvia.local" });
    await expect(crAdapter.fetchPaperByExternalId("bad-doi")).rejects.toMatchObject({
      category: "INVALID_INPUT",
    });
  });

  it("reuses existing papers on fast-path without upstream fetch and rejects malformed ingestion requests cleanly", async () => {
    const existingPaperId = "50000000-0000-4000-8000-000000000001";
    const mockDb = {
      paperExternalId: {
        findUnique: vi.fn().mockResolvedValue({
          id: "ext-row-1",
          paperId: existingPaperId,
          provider: "OPENALEX",
          externalId: "W100",
          sourceUrl: "https://openalex.org/W100",
          lastSyncedAt: new Date(),
          paper: {
            id: existingPaperId,
            doi: "10.5555/knowvia.sample.001",
            title: "Existing Canonical Paper",
            abstract: null,
            publicationYear: 2025,
            publicationDate: null,
            publisher: null,
            journalName: null,
            paperType: null,
            language: null,
            citationCount: 42,
            openAccess: true,
            landingPageUrl: null,
            metadataProvenance: null,
            isCurated: true,
            externalIds: [],
            paperAuthors: [],
          },
        }),
      },
    } as unknown as PaperIdentityDb;

    const spyPrimary: ResearchProviderAdapter = {
      provider: "OPENALEX",
      role: "PRIMARY_DISCOVERY",
      displayName: "OpenAlex",
      searchPapers: vi.fn(),
      fetchPaperByExternalId: vi.fn(),
    };

    const reused = await resolveAndIngestExternalPaper("openalex", "W100", {
      db: mockDb,
      primaryProvider: spyPrimary,
    });

    expect(reused).toEqual({
      status: "READY",
      action: "REUSED",
      paperId: existingPaperId,
      provider: "OPENALEX",
      externalId: "W100",
    });
    expect(spyPrimary.fetchPaperByExternalId).not.toHaveBeenCalled();

    // Unsupported provider or invalid external lookup fails cleanly without raw leaks
    await expect(
      resolveAndIngestExternalPaper("UNKNOWN_PROVIDER", "W100", { db: mockDb }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR", statusCode: 400 });
  });

  it("enforces request validation across all 5 Phase 2.3 API routes", async () => {
    const invalidSearchRes = await searchPapersApi(
      new NextRequest("http://localhost:3000/api/v1/papers/search?yearFrom=2026&yearTo=2020"),
      { params: Promise.resolve({}) },
    );
    expect(invalidSearchRes.status).toBe(400);

    const invalidPaperIdRes = await getPaperByIdApi(
      new NextRequest("http://localhost:3000/api/v1/papers/not-a-uuid"),
      { params: Promise.resolve({ id: "not-a-uuid" }) },
    );
    expect(invalidPaperIdRes.status).toBe(400);

    const invalidRelatedRes = await getRelatedPapersApi(
      new NextRequest("http://localhost:3000/api/v1/papers/bad-id/related"),
      { params: Promise.resolve({ id: "bad-id" }) },
    );
    expect(invalidRelatedRes.status).toBe(400);

    const invalidTopicRes = await getTopicPapersApi(
      new NextRequest("http://localhost:3000/api/v1/topics/bad%20slug!/papers"),
      { params: Promise.resolve({ slug: "bad slug!" }) },
    );
    expect(invalidTopicRes.status).toBe(400);

    const invalidExtProviderRes = await getExternalPaperApi(
      new NextRequest("http://localhost:3000/api/v1/papers/external/BAD/W1"),
      { params: Promise.resolve({ provider: "BAD", externalId: ["W1"] }) },
    );
    expect(invalidExtProviderRes.status).toBe(400);
  });
});
