import { describe, expect, it, vi } from "vitest";
import {
  NormalizedPaperMetadataSchema,
  OpenAlexProvider,
  ResearchProviderError,
  getPrimaryResearchProvider,
  isolateProviderCall,
  normalizeAuthorName,
  normalizeDoi,
  normalizeOrcid,
  resolveOpenAlexConfig,
  sanitizeHttpUrl,
} from "@/infrastructure/providers";

describe("Phase 2.1: Research Provider Contract, Normalization & Failure Isolation", () => {
  it("exposes stable provider identity via adapter and factory", () => {
    const provider = getPrimaryResearchProvider({ mailto: "qa@knowvia.local" });
    expect(provider).toBeInstanceOf(OpenAlexProvider);
    expect(provider.provider).toBe("OPENALEX");
    expect(provider.role).toBe("PRIMARY_DISCOVERY");
    expect(provider.displayName).toBe("OpenAlex");
  });

  it("validates complete normalized metadata and rejects invalid required fields", () => {
    const valid = NormalizedPaperMetadataSchema.safeParse({
      provider: "OPENALEX",
      externalId: "W2741809807",
      doi: "10.1038/s41586-021-03819-2",
      title: "Spaced retrieval practice improves STEM retention",
      abstract: "Randomized classroom trial across 12 weeks.",
      publicationYear: 2025,
      publicationDate: "2025-05-14",
      publisher: "Nature Portfolio",
      journalName: "Nature Human Behaviour",
      paperType: "article",
      language: "en",
      authors: [
        {
          name: "Dian Puspita Sari",
          normalizedName: "dian puspita sari",
          authorOrder: 1,
          isCorresponding: true,
          orcid: "0000-0002-1825-0097",
          externalId: "A12345",
          affiliations: ["Universitas Indonesia"],
        },
      ],
      citationCount: 42,
      openAccess: {
        isOpenAccess: true,
        status: "gold",
        oaUrl: "https://example.org/paper.pdf",
        license: "cc-by",
      },
      landingPageUrl: "https://example.org/paper",
      sourceUrl: "https://openalex.org/W2741809807",
      provenance: {
        provider: "OPENALEX",
        retrievedAt: "2026-12-15T09:00:00.000Z",
        externalId: "W2741809807",
        sourceUrl: "https://openalex.org/W2741809807",
        fieldsProvided: ["externalId", "title", "doi"],
      },
    });
    expect(valid.success).toBe(true);

    // Missing optional fields stay null cleanly without synthetic defaults
    const minimal = NormalizedPaperMetadataSchema.safeParse({
      provider: "OPENALEX",
      externalId: "W111",
      doi: null,
      title: "Minimal Record",
      abstract: null,
      publicationYear: null,
      publicationDate: null,
      publisher: null,
      journalName: null,
      paperType: null,
      language: null,
      authors: [],
      citationCount: null,
      openAccess: {
        isOpenAccess: null,
        status: null,
        oaUrl: null,
        license: null,
      },
      landingPageUrl: null,
      sourceUrl: null,
      provenance: {
        provider: "OPENALEX",
        retrievedAt: "2026-12-15T09:00:00.000Z",
        externalId: "W111",
        sourceUrl: null,
        fieldsProvided: ["externalId", "title"],
      },
    });
    expect(minimal.success).toBe(true);

    // Invalid required fields fail Zod validation
    const invalidMissingTitle = NormalizedPaperMetadataSchema.safeParse({
      provider: "OPENALEX",
      externalId: "W111",
      doi: null,
      title: "   ",
      abstract: null,
      publicationYear: null,
      publicationDate: null,
      publisher: null,
      journalName: null,
      paperType: null,
      language: null,
      authors: [],
      citationCount: null,
      openAccess: {
        isOpenAccess: null,
        status: null,
        oaUrl: null,
        license: null,
      },
      landingPageUrl: null,
      sourceUrl: null,
      provenance: {
        provider: "OPENALEX",
        retrievedAt: "2026-12-15T09:00:00.000Z",
        externalId: "W111",
        sourceUrl: null,
        fieldsProvided: ["externalId"],
      },
    });
    expect(invalidMissingTitle.success).toBe(false);
  });

  it("normalizes DOIs, ORCIDs, author names, and external URLs safely", () => {
    expect(normalizeDoi("https://doi.org/10.1038/NATURE12373")).toBe(
      "10.1038/nature12373",
    );
    expect(normalizeDoi("http://dx.doi.org/10.5555/ABC.2026")).toBe(
      "10.5555/abc.2026",
    );
    expect(normalizeDoi("DOI: 10.1145/1234567.1234568")).toBe(
      "10.1145/1234567.1234568",
    );
    expect(normalizeDoi("not-a-doi")).toBeNull();
    expect(normalizeDoi(`10.5555/${"a".repeat(260)}`)).toBeNull();

    expect(normalizeOrcid("https://orcid.org/0000-0002-1694-233x")).toBe(
      "0000-0002-1694-233X",
    );
    expect(normalizeOrcid("orcid: 0000-0001-2345-6789")).toBe(
      "0000-0001-2345-6789",
    );
    expect(normalizeOrcid("0000-0002-1825-009X")).toBeNull();
    expect(normalizeOrcid("invalid-orcid")).toBeNull();

    expect(normalizeAuthorName("  José   María  López  ")).toBe(
      "jose maria lopez",
    );

    expect(sanitizeHttpUrl("https://openalex.org/W123")).toBe(
      "https://openalex.org/W123",
    );
    expect(sanitizeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeHttpUrl("//evil.example/payload")).toBeNull();
  });

  it("supports optional OPENALEX_MAILTO config without requiring an API key", () => {
    const prevMailto = process.env.OPENALEX_MAILTO;
    try {
      delete process.env.OPENALEX_MAILTO;
      const withoutMailto = resolveOpenAlexConfig();
      expect(withoutMailto.mailto).toBeUndefined();
      expect(withoutMailto.baseUrl).toBe("https://api.openalex.org");
      expect(withoutMailto.allowedHosts).toEqual(["api.openalex.org"]);

      process.env.OPENALEX_MAILTO = "research@knowvia.local";
      const withMailto = resolveOpenAlexConfig();
      expect(withMailto.mailto).toBe("research@knowvia.local");

      process.env.OPENALEX_MAILTO = "";
      expect(resolveOpenAlexConfig().mailto).toBeUndefined();
    } finally {
      if (prevMailto === undefined) {
        delete process.env.OPENALEX_MAILTO;
      } else {
        process.env.OPENALEX_MAILTO = prevMailto;
      }
    }
  });

  it("isolates enrichment provider failures and sanitizes AppError details", async () => {
    const providerErr = new ResearchProviderError({
      provider: "CROSSREF",
      operation: "fetchByDoi",
      category: "UPSTREAM_ERROR",
      statusCode: 502,
      message:
        "Upstream body leaked https://internal-secret?token=xyz payload details",
      attempts: 3,
    });

    const appErr = providerErr.toAppError();
    expect(appErr.code).toBe("SERVICE_UNAVAILABLE");
    expect(appErr.statusCode).toBe(503);
    expect(appErr.message).not.toContain("token=xyz");
    expect(appErr.message).not.toContain("internal-secret");

    const degraded = await isolateProviderCall("CROSSREF", "enrichDoi", async () => {
      throw providerErr;
    });
    expect(degraded.ok).toBe(false);
    if (!degraded.ok) {
      expect(degraded.error).toBe(providerErr);
    }

    const unexpected = await isolateProviderCall(
      "UNPAYWALL",
      "enrichOa",
      async () => {
        throw new Error("Raw socket hangup");
      },
    );
    expect(unexpected.ok).toBe(false);
    if (!unexpected.ok) {
      expect(unexpected.error.provider).toBe("UNPAYWALL");
      expect(unexpected.error.category).toBe("UPSTREAM_ERROR");
      expect(unexpected.error.toAppError().statusCode).toBe(503);
    }

    const okResult = await isolateProviderCall("OPENALEX", "search", vi.fn().mockResolvedValue("ok"));
    expect(okResult).toEqual({ ok: true, data: "ok" });
  });
});
