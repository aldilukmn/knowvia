import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as getDeepDiveApi } from "@/app/api/v1/deep-dives/[slug]/route";
import { resetServerEnvCacheForTests } from "@/config/env";
import { setPrismaClientForTests, resetPrismaClientForTests } from "@/infrastructure/database/prisma";
import {
  getPublicDeepDiveBySlug,
  getPublicExploreData,
  type DeepDiveReadPrismaLike,
} from "@/lib/deep-dive/public-read.service";
import { ContentDocumentV1Schema } from "@/lib/content";

const PAPER_1 = "50000000-0000-4000-8000-000000000001";
const PAPER_2 = "50000000-0000-4000-8000-000000000002";
const EVID_1 = "62000000-0000-4000-8000-000000000001";
const EVID_MISSING = "62000000-0000-4000-8000-000000000999";

function buildPublishedRecord() {
  const simple = ContentDocumentV1Schema.parse({
    version: 1,
    blocks: [
      { id: "s1-p1", type: "paragraph", data: { text: "Simple text" } },
      {
        id: "s1-c1",
        type: "citation",
        data: { kind: "evidence", paperId: PAPER_1, evidenceCitationId: EVID_1 },
      },
    ],
  });
  const detailed = ContentDocumentV1Schema.parse({
    version: 1,
    blocks: [
      {
        id: "d1-c1",
        type: "citation",
        data: { kind: "evidence", paperId: PAPER_1, evidenceCitationId: EVID_1 },
      },
      {
        id: "d1-c2",
        type: "citation",
        data: { kind: "reference", paperId: PAPER_2 },
      },
    ],
  });
  const academic = ContentDocumentV1Schema.parse({
    version: 1,
    blocks: [
      {
        id: "a1-c1",
        type: "citation",
        data: { kind: "evidence", paperId: PAPER_1, evidenceCitationId: EVID_MISSING },
      },
    ],
  });

  return {
    id: "70000000-0000-4000-8000-000000000001",
    slug: "spaced-retrieval-long-term-retention",
    defaultLanguage: "id" as const,
    status: "PUBLISHED" as const,
    coverImage: null,
    isFeatured: true,
    publishedAt: new Date("2026-12-06T09:00:00.000Z"),
    paperId: PAPER_1,
    translations: [
      {
        id: "71000000-0000-4000-8000-000000000001",
        language: "id" as const,
        title: "Mengapa Kuis Terdistribusi Mengungguli Membaca Ulang",
        subtitle: "Bedah uji acak 12 minggu",
        summary: "Ringkasan hasil penelitian.",
        readingTime: 4,
        seoTitle: null,
        seoDescription: null,
        sections: [
          // Intentionally out-of-order array to verify orderIndex sorting
          {
            id: "sec-2",
            sectionType: "FINDINGS",
            orderIndex: 2,
            title: "Temuan Subgroup",
            simpleContent: simple,
            detailedContent: detailed,
            academicContent: academic,
          },
          {
            id: "sec-1",
            sectionType: "FINDINGS",
            orderIndex: 1,
            title: "Temuan Utama",
            simpleContent: simple,
            detailedContent: detailed,
            academicContent: academic,
          },
        ],
      },
    ],
  };
}

describe("Phase 1.7B Section 14B: Deep Dive Read API & Batch Citation Hydration", () => {
  afterEach(() => {
    resetPrismaClientForTests();
    resetServerEnvCacheForTests();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("returns published Deep Dive ordered by orderIndex ASC with single-batch deduplicated hydration", async () => {
    const deepDiveFindFirst = vi.fn().mockResolvedValue(buildPublishedRecord());
    const paperFindMany = vi.fn().mockResolvedValue([
      {
        id: PAPER_1,
        title: "Paper One",
        doi: "10.5555/one",
        publicationYear: 2025,
        publisher: "Press",
        journalName: "Journal",
        openAccess: true,
        landingPageUrl: null,
        paperAuthors: [{ author: { name: "Dian Sari" } }],
      },
      {
        id: PAPER_2,
        title: "Paper Two",
        doi: null,
        publicationYear: 2024,
        publisher: "Press",
        journalName: "Review",
        openAccess: false,
        landingPageUrl: null,
        paperAuthors: [],
      },
    ]);
    // EVID_1 belongs to PAPER_1, EVID_MISSING omitted to verify missing evidence tolerance
    const evidenceFindMany = vi.fn().mockResolvedValue([
      {
        id: EVID_1,
        paperId: PAPER_1,
        pageNumber: 6,
        quote: "Exact quote",
        claim: "Exact claim",
        verificationStatus: "VERIFIED",
      },
    ]);

    const fakePrisma: DeepDiveReadPrismaLike = {
      deepDive: { findFirst: deepDiveFindFirst },
      paper: { findMany: paperFindMany },
      evidenceCitation: { findMany: evidenceFindMany },
    };

    const result = await getPublicDeepDiveBySlug(
      "spaced-retrieval-long-term-retention",
      "id",
      { prisma: fakePrisma },
    );

    expect(result).not.toBeNull();
    expect(result?.sections.map((s) => s.id)).toEqual(["sec-1", "sec-2"]);
    expect(paperFindMany).toHaveBeenCalledTimes(1);
    expect(evidenceFindMany).toHaveBeenCalledTimes(1);

    // Deduplicated IDs passed into single batch queries
    const paperArgs = paperFindMany.mock.calls[0]?.[0] as {
      where: { id: { in: string[] } };
    };
    expect(paperArgs.where.id.in).toEqual([PAPER_1, PAPER_2]);

    const evidenceArgs = evidenceFindMany.mock.calls[0]?.[0] as {
      where: { id: { in: string[] } };
    };
    expect(evidenceArgs.where.id.in).toEqual([EVID_1, EVID_MISSING]);

    expect(result?.referencedPapers[PAPER_1]?.title).toBe("Paper One");
    expect(result?.referencedEvidence[EVID_1]?.verificationStatus).toBe("VERIFIED");
    expect(result?.referencedEvidence[EVID_MISSING]).toBeUndefined();
    expect(result?.deepDive).not.toHaveProperty("authorId");
    expect(result?.deepDive).not.toHaveProperty("sourceAnalysisRunId");
  });

  it("handles cross-paper evidence mismatch without falsely re-associating paperId", async () => {
    const fakePrisma: DeepDiveReadPrismaLike = {
      deepDive: { findFirst: vi.fn().mockResolvedValue(buildPublishedRecord()) },
      paper: { findMany: vi.fn().mockResolvedValue([]) },
      evidenceCitation: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: EVID_1,
            paperId: PAPER_2, // Mismatched against citation.paperId (PAPER_1)
            pageNumber: 6,
            quote: "Other paper quote",
            claim: "Other paper claim",
            verificationStatus: "VERIFIED",
          },
        ]),
      },
    };

    const result = await getPublicDeepDiveBySlug(
      "spaced-retrieval-long-term-retention",
      "id",
      { prisma: fakePrisma },
    );

    // Raw DB evidence retains its true paperId (PAPER_2) so renderer rejects match
    expect(result?.referencedEvidence[EVID_1]?.paperId).toBe(PAPER_2);
  });

  it("GET /api/v1/deep-dives/[slug] enforces standard API envelope, 404 for missing/unpublished/missing-lang, and 400 for invalid lang", async () => {
    vi.stubGlobal("window", undefined);
    vi.stubEnv("POSTGRES_PASSWORD", "knowvia_dev_password");
    vi.stubEnv("DATABASE_URL", "postgresql://knowvia:knowvia_dev_password@localhost:5432/knowvia?schema=public");
    vi.stubEnv("REDIS_URL", "redis://localhost:6379");
    vi.stubEnv("S3_ENDPOINT", "http://localhost:9000");
    vi.stubEnv("S3_ACCESS_KEY_ID", "knowvia_minio_dev");
    vi.stubEnv("S3_SECRET_ACCESS_KEY", "knowvia_minio_dev_secret");
    vi.stubEnv("AUTH_SECRET", "knowvia-local-dev-auth-secret-change-in-production-32ch");
    resetServerEnvCacheForTests();

    const fakeDb = {
      deepDive: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce(buildPublishedRecord())
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ ...buildPublishedRecord(), status: "DRAFT" })
          .mockResolvedValueOnce({ ...buildPublishedRecord(), translations: [] }),
      },
      paper: { findMany: vi.fn().mockResolvedValue([]) },
      evidenceCitation: { findMany: vi.fn().mockResolvedValue([]) },
    };
    setPrismaClientForTests(fakeDb as never);

    const okRes = await getDeepDiveApi(
      new NextRequest("http://localhost:3000/api/v1/deep-dives/spaced-retrieval-long-term-retention?lang=id"),
      { params: Promise.resolve({ slug: "spaced-retrieval-long-term-retention" }) },
    );
    expect(okRes.status).toBe(200);
    const okJson = (await okRes.json()) as {
      success: boolean;
      data: { deepDive: { slug: string } };
      meta: { requestId: string };
    };
    expect(okJson.success).toBe(true);
    expect(okJson.data.deepDive.slug).toBe("spaced-retrieval-long-term-retention");
    expect(typeof okJson.meta.requestId).toBe("string");

    // Non-existent -> 404
    const missingRes = await getDeepDiveApi(
      new NextRequest("http://localhost:3000/api/v1/deep-dives/non-existent?lang=id"),
      { params: Promise.resolve({ slug: "non-existent" }) },
    );
    expect(missingRes.status).toBe(404);
    const missingJson = (await missingRes.json()) as {
      success: boolean;
      error: { code: string };
    };
    expect(missingJson.success).toBe(false);
    expect(missingJson.error.code).toBe("NOT_FOUND");

    // Unpublished -> 404
    const draftRes = await getDeepDiveApi(
      new NextRequest("http://localhost:3000/api/v1/deep-dives/draft-slug?lang=id"),
      { params: Promise.resolve({ slug: "draft-slug" }) },
    );
    expect(draftRes.status).toBe(404);

    // Missing locale translation -> 404 (no silent fallback)
    const missingLangRes = await getDeepDiveApi(
      new NextRequest("http://localhost:3000/api/v1/deep-dives/spaced-retrieval-long-term-retention?lang=en"),
      { params: Promise.resolve({ slug: "spaced-retrieval-long-term-retention" }) },
    );
    expect(missingLangRes.status).toBe(404);

    // Invalid query param lang=fr -> 400 VALIDATION_ERROR
    const invalidLangRes = await getDeepDiveApi(
      new NextRequest("http://localhost:3000/api/v1/deep-dives/spaced-retrieval-long-term-retention?lang=fr"),
      { params: Promise.resolve({ slug: "spaced-retrieval-long-term-retention" }) },
    );
    expect(invalidLangRes.status).toBe(400);
  });

  it("getPublicExploreData queries only PUBLISHED records for the requested locale", async () => {
    const findManyDeepDives = vi.fn().mockResolvedValue([]);
    const findManyTopics = vi.fn().mockResolvedValue([]);

    await getPublicExploreData(
      { locale: "en", topicSlug: "cognitive-science-learning", query: "memory" },
      {
        prisma: {
          topic: { findMany: findManyTopics },
          deepDive: { findMany: findManyDeepDives },
        },
      },
    );

    const queryArg = findManyDeepDives.mock.calls[0]?.[0] as {
      where: { status: string; translations: { some: { language: string } } };
    };
    expect(queryArg.where.status).toBe("PUBLISHED");
    expect(queryArg.where.translations.some.language).toBe("en");
  });

  it("preserves nullable openAccess (null vs false) through public Explore and Deep Dive DTOs", async () => {
    const deepDiveFindFirst = vi.fn().mockResolvedValue(buildPublishedRecord());
    const paperFindMany = vi.fn().mockResolvedValue([
      {
        id: PAPER_1,
        title: "Paper With Unknown OA",
        doi: "10.5555/one",
        publicationYear: 2025,
        publisher: "Press",
        journalName: "Journal",
        openAccess: null,
        landingPageUrl: null,
        paperAuthors: [{ author: { name: "Dian Sari" } }],
      },
      {
        id: PAPER_2,
        title: "Paper Closed OA",
        doi: null,
        publicationYear: 2024,
        publisher: "Press",
        journalName: "Review",
        openAccess: false,
        landingPageUrl: null,
        paperAuthors: [],
      },
    ]);
    const evidenceFindMany = vi.fn().mockResolvedValue([]);

    const detail = await getPublicDeepDiveBySlug(
      "spaced-retrieval-long-term-retention",
      "id",
      {
        prisma: {
          deepDive: { findFirst: deepDiveFindFirst },
          paper: { findMany: paperFindMany },
          evidenceCitation: { findMany: evidenceFindMany },
        },
      },
    );

    expect(detail?.referencedPapers[PAPER_1]?.openAccess).toBeNull();
    expect(detail?.referencedPapers[PAPER_2]?.openAccess).toBe(false);

    const explore = await getPublicExploreData(
      { locale: "id" },
      {
        prisma: {
          topic: { findMany: vi.fn().mockResolvedValue([]) },
          deepDive: {
            findMany: vi.fn().mockResolvedValue([
              {
                id: "dd-unknown-oa",
                slug: "unknown-oa-slug",
                isFeatured: false,
                publishedAt: new Date("2026-12-15T00:00:00.000Z"),
                coverImage: null,
                translations: [
                  {
                    title: "Artikel OA Unknown",
                    subtitle: null,
                    summary: "Ringkasan",
                    readingTime: 4,
                  },
                ],
                paper: {
                  id: PAPER_1,
                  title: "Paper Unknown OA",
                  doi: null,
                  publicationYear: 2026,
                  journalName: null,
                  openAccess: null,
                  paperAuthors: [],
                  paperTopics: [],
                },
              },
            ]),
          },
        },
      },
    );

    expect(explore.deepDives[0]?.paper.openAccess).toBeNull();
  });
});
