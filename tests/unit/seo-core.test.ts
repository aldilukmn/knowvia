import { describe, expect, it } from "vitest";
import {
  buildDeepDiveDetailMetadata,
  buildHighwireCitationMeta,
  buildPaperDetailJsonLd,
  buildPaperDetailMetadata,
  buildTopicMetadata,
  evaluatePaperIndexability,
  evaluateTopicIndexability,
  isValidScholarlyTitle,
  resolveDeterministicXDefault,
  resolvePaperCanonicalLocale,
  resolvePublicMediaPath,
  serializeSafeJsonLd,
} from "@/lib/seo";
import type { PublicDeepDiveDetail } from "@/lib/deep-dive/types";
import type { PublicPaperDetail } from "@/lib/research/papers/paper-read.service";

const SUBSTANTIVE_ABSTRACT =
  "This longitudinal study investigates how spaced retrieval practice across biology and physics undergraduate courses increases long-term retention compared to repeated rereading strategies across diverse cohorts.";

function makePaperDetail(overrides: Partial<PublicPaperDetail> = {}): PublicPaperDetail {
  return {
    id: "50000000-0000-4000-8000-000000000001",
    doi: "10.1038/s41586-021-03819-2",
    title: "CRISPR-Cas9",
    abstract: SUBSTANTIVE_ABSTRACT,
    publicationYear: 2025,
    publicationDate: "2025-05-14",
    publisher: "Springer Nature",
    journalName: "Nature",
    paperType: "journal-article",
    language: "en",
    citationCount: 42,
    openAccess: true,
    landingPageUrl: "https://www.nature.com/articles/s41586-021-03819-2",
    isCurated: false,
    authors: [
      {
        id: "a1",
        name: "Dr. Nadia Pratama",
        orcid: "0000-0002-1825-0097",
        affiliation: "Universitas Indonesia",
        authorOrder: 1,
        isCorresponding: true,
      },
    ],
    topics: [],
    externalSources: [],
    deepDives: [],
    provenance: null,
    relatedPapers: [],
    ...overrides,
  };
}

function makeDeepDiveDetail(
  overrides: Partial<PublicDeepDiveDetail["deepDive"]> = {},
): PublicDeepDiveDetail {
  return {
    deepDive: {
      id: "70000000-0000-4000-8000-000000000001",
      slug: "spaced-retrieval",
      defaultLanguage: "id",
      availableLanguages: ["id", "en"],
      status: "PUBLISHED",
      isFeatured: true,
      publishedAt: "2026-12-10T00:00:00.000Z",
      coverImage: "knowvia-media/deep-dives/spaced-retrieval-cover.webp",
      coverImageUrl: null,
      paperId: "50000000-0000-4000-8000-000000000001",
      ...overrides,
    },
    translation: {
      id: "tr-1",
      language: "id",
      title: "Mengapa Kuis Terdistribusi Efektif",
      subtitle: "Ringkasan bukti kognitif",
      summary: "Penjelasan ringkas berbasis bukti ilmiah.",
      readingTime: 5,
      seoTitle: null,
      seoDescription: null,
    },
    sections: [],
    referencedPapers: {},
    referencedEvidence: {},
    resolvedImages: {},
  };
}

describe("Phase 2.4D Gate 1B: SEO Core Helpers, Indexability & Metadata", () => {
  it("validates scholarly titles without a rigid 3-word minimum while rejecting placeholders", () => {
    expect(isValidScholarlyTitle("CRISPR-Cas9")).toBe(true);
    expect(isValidScholarlyTitle("AlphaFold 2")).toBe(true);
    expect(isValidScholarlyTitle("DNA")).toBe(true);
    expect(isValidScholarlyTitle("")).toBe(false);
    expect(isValidScholarlyTitle("   ")).toBe(false);
    expect(isValidScholarlyTitle("Untitled")).toBe(false);
    expect(isValidScholarlyTitle("N/A")).toBe(false);
    expect(isValidScholarlyTitle("unknown title")).toBe(false);
  });

  it("enforces deterministic Paper indexability rules for curated, Deep Dive, and substantive non-curated papers", () => {
    // Acronym title + substantive abstract + >= 2 provenance signals -> eligible
    const shortTitlePaper = evaluatePaperIndexability({
      title: "CRISPR-Cas9",
      abstract: SUBSTANTIVE_ABSTRACT,
      doi: "10.1000/crispr",
      landingPageUrl: null,
      publicationYear: 2025,
      journalName: null,
      publisher: null,
      isCurated: false,
      authorCount: 1,
      publishedDeepDiveCount: 0,
    });
    expect(shortTitlePaper).toEqual({
      indexable: true,
      robots: "index, follow",
      reason: "SUBSTANTIVE_METADATA_AND_PROVENANCE",
    });

    // Curated short paper without abstract -> eligible
    expect(
      evaluatePaperIndexability({
        title: "AlphaFold 2",
        abstract: null,
        doi: null,
        landingPageUrl: null,
        publicationYear: null,
        journalName: null,
        publisher: null,
        isCurated: true,
        authorCount: 0,
        publishedDeepDiveCount: 0,
      }).indexable,
    ).toBe(true);

    // Thin stub with placeholder abstract or < 2 provenance signals -> noindex
    expect(
      evaluatePaperIndexability({
        title: "Valid Research Study Title",
        abstract: "Abstract not available. " + "x ".repeat(60),
        doi: "10.1000/stub",
        landingPageUrl: null,
        publicationYear: 2024,
        journalName: null,
        publisher: null,
        isCurated: false,
        authorCount: 1,
        publishedDeepDiveCount: 0,
      }).indexable,
    ).toBe(false);

    expect(
      evaluatePaperIndexability({
        title: "Valid Research Study Title",
        abstract: SUBSTANTIVE_ABSTRACT,
        doi: null,
        landingPageUrl: null,
        publicationYear: null,
        journalName: null,
        publisher: null,
        isCurated: false,
        authorCount: 1,
        publishedDeepDiveCount: 0,
      }).indexable,
    ).toBe(false);
  });

  it("enforces deterministic Topic indexability quality gate", () => {
    // Empty topic -> noindex
    expect(
      evaluateTopicIndexability({
        locale: "id",
        name: "Kesehatan Masyarakat",
        description:
          "Kajian epidemiologi terapan serta kebijakan pencegahan penyakit di tingkat populasi.",
        publishedDeepDiveCount: 0,
        eligiblePaperCount: 0,
      }).indexable,
    ).toBe(false);

    // Placeholder description with < 3 papers and 0 deep dives -> noindex
    expect(
      evaluateTopicIndexability({
        locale: "en",
        name: "Public Health",
        description: "Coming soon",
        publishedDeepDiveCount: 0,
        eligiblePaperCount: 2,
      }).indexable,
    ).toBe(false);

    // Substantive description + 1 eligible paper -> indexable
    expect(
      evaluateTopicIndexability({
        locale: "en",
        name: "Public Health",
        description:
          "Peer-reviewed epidemiological research examining population health interventions and outcomes.",
        publishedDeepDiveCount: 0,
        eligiblePaperCount: 1,
      }).indexable,
    ).toBe(true);

    // Linked published Deep Dive -> indexable
    expect(
      evaluateTopicIndexability({
        locale: "id",
        name: "Iklim",
        description: null,
        publishedDeepDiveCount: 1,
        eligiblePaperCount: 0,
      }).indexable,
    ).toBe(true);

    // Topic metadata omits hreflang for ineligible alternate locale
    const topicMeta = buildTopicMetadata({
      locale: "id",
      slug: "climate",
      name: "Iklim",
      description: "Deskripsi substansial mengenai penelitian adaptasi iklim.",
      eligibleLocales: { id: true, en: false },
      hasFilterOrPagination: false,
    });
    expect(topicMeta.alternates).toEqual({
      canonical: "/id/topics/climate",
      languages: {
        id: "/id/topics/climate",
        "x-default": "/id/topics/climate",
      },
    });
  });

  it("resolves x-default deterministically across Rules 1 -> 2 -> 3 -> 4", () => {
    expect(
      resolveDeterministicXDefault({
        defaultLanguage: "en",
        availableByLocale: { id: "/id/a", en: "/en/a" },
      }),
    ).toBe("/en/a");

    expect(
      resolveDeterministicXDefault({
        defaultLanguage: "en",
        availableByLocale: { id: "/id/a" },
      }),
    ).toBe("/id/a");

    expect(
      resolveDeterministicXDefault({
        defaultLanguage: "id",
        availableByLocale: { en: "/en/a" },
      }),
    ).toBe("/en/a");

    expect(
      resolveDeterministicXDefault({
        defaultLanguage: "id",
        availableByLocale: {},
      }),
    ).toBeNull();
  });

  it("omits unavailable Deep Dive translations from hreflang and applies ?depth= noindex cleanly", () => {
    const idOnlyDetail = makeDeepDiveDetail({
      defaultLanguage: "en",
      availableLanguages: ["id"],
    });
    const meta = buildDeepDiveDetailMetadata({
      locale: "id",
      detail: idOnlyDetail,
    });
    expect(meta.alternates).toEqual({
      canonical: "/id/deep-dive/spaced-retrieval",
      languages: {
        id: "/id/deep-dive/spaced-retrieval",
        "x-default": "/id/deep-dive/spaced-retrieval",
      },
    });
    expect(meta.openGraph?.images).toEqual([
      {
        url: "http://localhost:3000/media/deep-dives/spaced-retrieval-cover.webp",
        alt: "Mengapa Kuis Terdistribusi Efektif",
      },
    ]);

    const depthMeta = buildDeepDiveDetailMetadata({
      locale: "id",
      detail: idOnlyDetail,
      hasDepthQueryParam: true,
    });
    expect(depthMeta.robots).toEqual({ index: false, follow: true });
    expect(depthMeta.alternates).toBeUndefined();
  });

  it("handles Paper canonical locale, non-translated hreflang omission, Highwire metadata, and JSON-LD XSS escaping", () => {
    expect(resolvePaperCanonicalLocale("en")).toBe("en");
    expect(resolvePaperCanonicalLocale("en-US")).toBe("en");
    expect(resolvePaperCanonicalLocale("id")).toBe("id");
    expect(resolvePaperCanonicalLocale("fr")).toBe("id");
    expect(resolvePaperCanonicalLocale(null)).toBe("id");

    const enPaper = makePaperDetail({
      language: "en",
      title: "CRISPR-Cas9 </script><script>alert(1)</script>",
    });
    const indexability = evaluatePaperIndexability({
      title: enPaper.title,
      abstract: enPaper.abstract,
      doi: enPaper.doi,
      landingPageUrl: enPaper.landingPageUrl,
      publicationYear: enPaper.publicationYear,
      journalName: enPaper.journalName,
      publisher: enPaper.publisher,
      isCurated: enPaper.isCurated,
      authorCount: enPaper.authors.length,
      publishedDeepDiveCount: 0,
    });

    // Viewed under /id/ UI chrome -> canonical points to /en/papers/<id>, no hreflang, robots index (avoid noindex+foreign canonical)
    const idUiMeta = buildPaperDetailMetadata({
      locale: "id",
      paper: enPaper,
      fallbackTitle: "Paper",
      fallbackDescription: "Fallback",
      indexability,
      includeHighwire: true,
    });
    expect(idUiMeta.alternates).toEqual({
      canonical: `/en/papers/${enPaper.id}`,
    });
    expect(idUiMeta.alternates?.languages).toBeUndefined();
    expect(idUiMeta.robots).toEqual({ index: true, follow: true });

    const hw = buildHighwireCitationMeta({
      paper: enPaper,
      canonicalAbsoluteUrl: `https://knowvia.app/en/papers/${enPaper.id}`,
    });
    expect(hw.citation_doi).toBe(enPaper.doi);
    expect(hw.citation_author).toEqual(["Dr. Nadia Pratama"]);
    expect("citation_pdf_url" in hw).toBe(false);

    const jsonLdString = serializeSafeJsonLd(buildPaperDetailJsonLd(enPaper));
    expect(jsonLdString).not.toContain("</script>");
    expect(jsonLdString).toContain("\\u003c/script>");
    expect(jsonLdString).toContain('"inLanguage":"en"');

    // Public media path helper never produces presigned URLs or allows traversal
    expect(
      resolvePublicMediaPath("knowvia-media/deep-dives/cover.webp"),
    ).toBe("/media/deep-dives/cover.webp");
    expect(resolvePublicMediaPath("../uploads/secret.pdf")).toBeNull();
  });
});
