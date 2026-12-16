// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import robots from "@/app/robots";
import {
  SITEMAP_PAGE_SIZE,
  buildSitemapIndexXml,
  buildSitemapUrlSetXml,
  collectAllSitemapEntries,
  partitionSitemapEntries,
  type SitemapPaperRow,
  type SitemapPrismaLike,
} from "@/lib/seo/sitemap";

const { getPrismaClientMock, publicReadLimitMock } = vi.hoisted(() => ({
  getPrismaClientMock: vi.fn(),
  publicReadLimitMock: vi.fn(),
}));

vi.mock("@/infrastructure/database/prisma", () => ({
  getPrismaClient: getPrismaClientMock,
}));

vi.mock("@/lib/api/rate-limit", () => ({
  enforcePublicReadRateLimit: publicReadLimitMock,
}));

import { GET as getSitemapIndexRoute } from "@/app/sitemap.xml/route";
import { GET as getSitemapPartitionRoute } from "@/app/sitemaps/[id]/route";

const SUBSTANTIVE_ABSTRACT =
  "Empirical longitudinal analysis of spaced retrieval intervals across undergraduate STEM coursework demonstrating reproducible long-term retention improvements compared against re-reading controls.";

function makeSyntheticPapers(
  count: number,
  options?: { baseTimeMs?: number },
): SitemapPaperRow[] {
  const baseMs = options?.baseTimeMs ?? Date.parse("2026-12-01T00:00:00.000Z");
  const rows: SitemapPaperRow[] = [];

  for (let i = 0; i < count; i += 1) {
    const idHex = i.toString(16).padStart(12, "0");
    rows.push({
      id: `50000000-0000-4000-8000-${idHex}`,
      title: `CRISPR-Cas9 Study #${i}`,
      abstract: SUBSTANTIVE_ABSTRACT,
      doi: `10.5555/paper.${i}`,
      landingPageUrl: null,
      publicationYear: 2025,
      journalName: "Knowvia Journal",
      publisher: "Knowvia Press",
      isCurated: i % 5 === 0,
      language: i % 2 === 0 ? "en" : "id",
      createdAt: new Date(baseMs + i * 1000),
      updatedAt: new Date(baseMs + i * 1000),
      _count: { paperAuthors: 1 },
      deepDives: [],
    });
  }
  return rows;
}

function buildMockSitemapDb(input: {
  papers: SitemapPaperRow[];
}): SitemapPrismaLike {
  const sortedPapers = [...input.papers].sort((a, b) => {
    const tDiff = a.createdAt.getTime() - b.createdAt.getTime();
    return tDiff !== 0 ? tDiff : a.id.localeCompare(b.id);
  });

  return {
    topic: {
      findMany: vi.fn().mockResolvedValue([
        // Eligible topic (published Deep Dive + paper)
        {
          id: "30000000-0000-4000-8000-000000000001",
          slug: "cognitive-learning",
          nameId: "Ilmu Kognitif",
          nameEn: "Cognitive Science",
          descriptionId:
            "Kajian empiris mengenai memori jangka panjang dan strategi pembelajaran ilmiah.",
          descriptionEn:
            "Empirical research investigating long-term memory and evidence-based learning.",
          createdAt: new Date("2026-12-01T00:00:00.000Z"),
          paperTopics: [
            {
              paper: {
                id: "50000000-0000-4000-8000-000000000000",
                title: "Eligible Paper",
                abstract: SUBSTANTIVE_ABSTRACT,
                doi: "10.5555/eligible",
                landingPageUrl: null,
                publicationYear: 2025,
                journalName: "Journal",
                publisher: "Press",
                isCurated: true,
                _count: { paperAuthors: 1 },
                deepDives: [
                  {
                    id: "dd-1",
                    translations: [{ language: "id" }, { language: "en" }],
                  },
                ],
              },
            },
          ],
        },
        // Empty topic -> must NEVER appear in sitemap
        {
          id: "30000000-0000-4000-8000-000000000099",
          slug: "empty-topic",
          nameId: "Topik Kosong",
          nameEn: "Empty Topic",
          descriptionId:
            "Deskripsi panjang tetapi belum memiliki paper atau Deep Dive sama sekali.",
          descriptionEn:
            "Long description for a topic that currently has zero linked papers.",
          createdAt: new Date("2026-12-02T00:00:00.000Z"),
          paperTopics: [],
        },
      ]),
    },
    deepDive: {
      findMany: vi.fn().mockResolvedValue([
        // Published Deep Dive with ID translation ONLY
        {
          id: "70000000-0000-4000-8000-000000000001",
          slug: "spaced-retrieval-id-only",
          defaultLanguage: "en",
          publishedAt: new Date("2026-12-05T00:00:00.000Z"),
          updatedAt: new Date("2026-12-05T00:00:00.000Z"),
          createdAt: new Date("2026-12-05T00:00:00.000Z"),
          translations: [
            {
              language: "id",
              updatedAt: new Date("2026-12-05T00:00:00.000Z"),
            },
          ],
        },
      ]),
    },
    paper: {
      findMany: vi.fn().mockImplementation(async (args: {
        where?: { createdAt?: { lte?: Date } };
        take?: number;
        skip?: number;
        cursor?: { id?: string };
      }) => {
        const cutoff = args.where?.createdAt?.lte;
        const filtered = cutoff
          ? sortedPapers.filter((p) => p.createdAt <= cutoff)
          : sortedPapers;

        let startIndex = 0;
        if (args.cursor?.id) {
          const idx = filtered.findIndex((p) => p.id === args.cursor?.id);
          startIndex = idx >= 0 ? idx + (args.skip ?? 0) : filtered.length;
        }
        return filtered.slice(startIndex, startIndex + (args.take ?? 2000));
      }),
    },
  };
}

describe("Phase 2.4D Gate 2D/2E/2F: Robots & Complete Partitioned Sitemap (> 5,000 Papers)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_APP_URL = "https://knowvia.app";
    publicReadLimitMock.mockResolvedValue(undefined);
  });

  it("emits non-contradictory robots.txt allowing media and crawlable noindex routes while protecting private/API areas", () => {
    const robotsConfig = robots();
    expect(robotsConfig.sitemap).toBe("https://knowvia.app/sitemap.xml");
    const rule = Array.isArray(robotsConfig.rules)
      ? robotsConfig.rules[0]
      : robotsConfig.rules;
    expect(rule?.allow).toContain("/media/");
    expect(rule?.disallow).toContain("/api/");
    expect(rule?.disallow).toContain("/id/admin/");
    // Crawlable noindex routes must NOT be blocked in robots.txt
    expect(rule?.disallow).not.toContain("/id/login");
    expect(rule?.disallow).not.toContain("/id/papers/external/");
  });

  it("collects and partitions 5,005 eligible papers + topics + deep dives with zero truncation, zero duplicates, and snapshot isolation", async () => {
    const eligiblePapers = makeSyntheticPapers(5005);
    const ineligibleStubs: SitemapPaperRow[] = [
      {
        id: "50000000-0000-4000-8000-999999999901",
        title: "Untitled",
        abstract: SUBSTANTIVE_ABSTRACT,
        doi: "10.5555/badtitle",
        landingPageUrl: null,
        publicationYear: 2025,
        journalName: "J",
        publisher: "P",
        isCurated: true,
        language: "en",
        createdAt: new Date("2026-12-01T00:00:00.000Z"),
        updatedAt: new Date("2026-12-01T00:00:00.000Z"),
        _count: { paperAuthors: 1 },
        deepDives: [],
      },
      {
        id: "50000000-0000-4000-8000-999999999902",
        title: "Thin Uncurated Paper Stub",
        abstract: null,
        doi: "10.5555/thin",
        landingPageUrl: null,
        publicationYear: 2024,
        journalName: null,
        publisher: null,
        isCurated: false,
        language: "en",
        createdAt: new Date("2026-12-01T00:00:00.000Z"),
        updatedAt: new Date("2026-12-01T00:00:00.000Z"),
        _count: { paperAuthors: 0 },
        deepDives: [],
      },
    ];

    const cutoffDate = new Date("2026-12-16T00:00:00.000Z");
    const futurePaper: SitemapPaperRow = {
      ...makeSyntheticPapers(1, {
        baseTimeMs: Date.parse("2026-12-17T00:00:00.000Z"),
      })[0]!,
      id: "50000000-0000-4000-8000-ffffffffffff",
    };

    const mockDb = buildMockSitemapDb({
      papers: [...eligiblePapers, ...ineligibleStubs, futurePaper],
    });

    const entries = await collectAllSitemapEntries({
      db: mockDb,
      cutoffDate,
    });
    const partitions = partitionSitemapEntries(entries, SITEMAP_PAGE_SIZE);

    // 6 static + 2 eligible topic URLs + 1 ID-only deep dive + 5005 papers = 5014 URLs => 2 partitions
    expect(entries.length).toBe(5014);
    expect(partitions.length).toBe(2);
    expect(partitions[0]?.length).toBe(5000);
    expect(partitions[1]?.length).toBe(14);

    // Every URL across all partitions is unique (zero cross-partition duplicates)
    const allLocs = partitions.flat().map((e) => e.loc);
    expect(new Set(allLocs).size).toBe(allLocs.length);

    // Canonical locales respected & stubs/empty topics/future papers excluded
    expect(allLocs).toContain(
      "https://knowvia.app/en/papers/50000000-0000-4000-8000-000000000000",
    );
    expect(allLocs).toContain(
      "https://knowvia.app/id/papers/50000000-0000-4000-8000-000000000001",
    );
    expect(allLocs).toContain(
      "https://knowvia.app/en/papers/50000000-0000-4000-8000-00000000138c",
    );
    expect(allLocs).not.toContain(
      "https://knowvia.app/en/papers/50000000-0000-4000-8000-999999999901",
    );
    expect(allLocs).not.toContain(
      "https://knowvia.app/en/papers/50000000-0000-4000-8000-999999999902",
    );
    expect(allLocs).not.toContain(
      "https://knowvia.app/en/papers/50000000-0000-4000-8000-ffffffffffff",
    );
    expect(allLocs).not.toContain("https://knowvia.app/id/topics/empty-topic");

    // Deep Dive ID-only translation omits EN hreflang and falls back x-default to ID
    const ddEntry = entries.find((e) =>
      e.loc.includes("/deep-dive/spaced-retrieval-id-only"),
    );
    expect(ddEntry?.alternates).toEqual([
      {
        hreflang: "id",
        href: "https://knowvia.app/id/deep-dive/spaced-retrieval-id-only",
      },
      {
        hreflang: "x-default",
        href: "https://knowvia.app/id/deep-dive/spaced-retrieval-id-only",
      },
    ]);

    // Route handler integration check with 5,005 papers
    getPrismaClientMock.mockReturnValue(mockDb);
    const indexRes = await getSitemapIndexRoute(
      new NextRequest("https://knowvia.app/sitemap.xml"),
    );
    expect(indexRes.status).toBe(200);
    const indexXml = await indexRes.text();
    expect(indexXml).toContain("<sitemapindex");
    expect(indexXml).toContain("/sitemaps/0.xml?cutoff=");
    expect(indexXml).toContain("/sitemaps/1.xml?cutoff=");

    const p1Res = await getSitemapPartitionRoute(
      new NextRequest(
        `https://knowvia.app/sitemaps/1.xml?cutoff=${encodeURIComponent(cutoffDate.toISOString())}`,
      ),
      { params: Promise.resolve({ id: "1.xml" }) },
    );
    expect(p1Res.status).toBe(200);
    const p1Xml = await p1Res.text();
    expect(p1Xml).toContain("<urlset");
    expect(p1Xml).toContain("50000000-0000-4000-8000-00000000138c");

    expect(buildSitemapIndexXml({ partitionCount: 2, cutoffIso: cutoffDate.toISOString() })).toContain("</sitemapindex>");
    expect(buildSitemapUrlSetXml(partitions[1]!)).toContain("</urlset>");
  });
});
