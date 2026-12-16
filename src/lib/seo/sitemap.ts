import { getPrismaClient } from "@/infrastructure/database/prisma";
import type { PublicLocale } from "@/lib/deep-dive/types";
import {
  evaluatePaperIndexability,
  evaluateTopicIndexability,
  resolvePaperCanonicalLocale,
  type IndexabilityDecision,
} from "./indexability";
import { resolveAbsoluteAppUrl, resolveDeterministicXDefault } from "./metadata";

export const SITEMAP_PAGE_SIZE = 5_000;
const PAPER_BATCH_SIZE = 2_000;

export interface SitemapAlternateLink {
  hreflang: string;
  href: string;
}

export interface SitemapUrlEntry {
  loc: string;
  lastmod?: string;
  alternates?: SitemapAlternateLink[];
}

export interface SitemapTopicRow {
  id: string;
  slug: string;
  nameId: string;
  nameEn: string;
  descriptionId: string | null;
  descriptionEn: string | null;
  createdAt: Date;
  paperTopics: Array<{
    paper: {
      id: string;
      title: string;
      abstract: string | null;
      doi: string | null;
      landingPageUrl: string | null;
      publicationYear: number | null;
      journalName: string | null;
      publisher: string | null;
      isCurated: boolean;
      _count: {
        paperAuthors: number;
      };
      deepDives: Array<{
        id: string;
        translations: Array<{
          language: PublicLocale;
        }>;
      }>;
    };
  }>;
}

export interface SitemapDeepDiveRow {
  id: string;
  slug: string;
  defaultLanguage: PublicLocale;
  publishedAt: Date | null;
  updatedAt: Date;
  createdAt: Date;
  translations: Array<{
    language: PublicLocale;
    updatedAt: Date;
  }>;
}

export interface SitemapPaperRow {
  id: string;
  title: string;
  abstract: string | null;
  doi: string | null;
  landingPageUrl: string | null;
  publicationYear: number | null;
  journalName: string | null;
  publisher: string | null;
  isCurated: boolean;
  language: string | null;
  createdAt: Date;
  updatedAt: Date;
  _count: {
    paperAuthors: number;
  };
  deepDives: Array<{
    id: string;
  }>;
}

export interface SitemapPrismaLike {
  topic: {
    findMany(args: unknown): Promise<SitemapTopicRow[]>;
  };
  deepDive: {
    findMany(args: unknown): Promise<SitemapDeepDiveRow[]>;
  };
  paper: {
    findMany(args: unknown): Promise<SitemapPaperRow[]>;
  };
}

export interface TopicEligibilitySummary {
  eligibilityByLocale: Record<PublicLocale, IndexabilityDecision>;
  publishedDeepDiveCountByLocale: Record<PublicLocale, number>;
  eligiblePaperCount: number;
}

/**
 * Shared authoritative Topic eligibility evaluation used identically by both
 * `/[locale]/topics/[slug]` page metadata and `sitemap.ts`.
 */
export function computeTopicEligibilitySummary(
  topic: Pick<
    SitemapTopicRow,
    "nameId" | "nameEn" | "descriptionId" | "descriptionEn" | "paperTopics"
  >,
): TopicEligibilitySummary {
  const seenDeepDiveIdsByLocale: Record<PublicLocale, Set<string>> = {
    id: new Set<string>(),
    en: new Set<string>(),
  };
  let eligiblePaperCount = 0;

  for (const pt of topic.paperTopics) {
    const p = pt.paper;
    for (const dd of p.deepDives) {
      for (const tr of dd.translations) {
        if (tr.language === "id" || tr.language === "en") {
          seenDeepDiveIdsByLocale[tr.language].add(dd.id);
        }
      }
    }

    const paperDecision = evaluatePaperIndexability({
      title: p.title,
      abstract: p.abstract,
      doi: p.doi,
      landingPageUrl: p.landingPageUrl,
      publicationYear: p.publicationYear,
      journalName: p.journalName,
      publisher: p.publisher,
      isCurated: p.isCurated,
      authorCount: p._count.paperAuthors,
      publishedDeepDiveCount: p.deepDives.length,
    });
    if (paperDecision.indexable) {
      eligiblePaperCount += 1;
    }
  }

  const publishedDeepDiveCountByLocale: Record<PublicLocale, number> = {
    id: seenDeepDiveIdsByLocale.id.size,
    en: seenDeepDiveIdsByLocale.en.size,
  };

  return {
    eligibilityByLocale: {
      id: evaluateTopicIndexability({
        locale: "id",
        name: topic.nameId,
        description: topic.descriptionId,
        publishedDeepDiveCount: publishedDeepDiveCountByLocale.id,
        eligiblePaperCount,
      }),
      en: evaluateTopicIndexability({
        locale: "en",
        name: topic.nameEn,
        description: topic.descriptionEn,
        publishedDeepDiveCount: publishedDeepDiveCountByLocale.en,
        eligiblePaperCount,
      }),
    },
    publishedDeepDiveCountByLocale,
    eligiblePaperCount,
  };
}

function buildStaticSitemapEntries(): SitemapUrlEntry[] {
  const bilingualPaths = [
    { id: "/id", en: "/en", defaultLanguage: "id" as const },
    { id: "/id/deep-dive", en: "/en/deep-dive", defaultLanguage: "id" as const },
    { id: "/id/papers", en: "/en/papers", defaultLanguage: "id" as const },
  ];

  const entries: SitemapUrlEntry[] = [];
  for (const routePair of bilingualPaths) {
    const idUrl = resolveAbsoluteAppUrl(routePair.id);
    const enUrl = resolveAbsoluteAppUrl(routePair.en);
    const xDefaultPath = resolveDeterministicXDefault({
      defaultLanguage: routePair.defaultLanguage,
      availableByLocale: { id: idUrl, en: enUrl },
    });
    const alternates: SitemapAlternateLink[] = [
      { hreflang: "id", href: idUrl },
      { hreflang: "en", href: enUrl },
      ...(xDefaultPath ? [{ hreflang: "x-default", href: xDefaultPath }] : []),
    ];

    entries.push({ loc: idUrl, alternates });
    entries.push({ loc: enUrl, alternates });
  }

  return entries;
}

export async function collectAllSitemapEntries(options?: {
  db?: SitemapPrismaLike;
  cutoffDate?: Date;
  paperBatchSize?: number;
}): Promise<SitemapUrlEntry[]> {
  const db =
    options?.db ?? (getPrismaClient() as unknown as SitemapPrismaLike);
  const cutoffDate = options?.cutoffDate ?? new Date();
  const batchSize = Math.max(1, options?.paperBatchSize ?? PAPER_BATCH_SIZE);

  const [topics, deepDives] = await Promise.all([
    db.topic.findMany({
      where: { createdAt: { lte: cutoffDate } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        slug: true,
        nameId: true,
        nameEn: true,
        descriptionId: true,
        descriptionEn: true,
        createdAt: true,
        paperTopics: {
          select: {
            paper: {
              select: {
                id: true,
                title: true,
                abstract: true,
                doi: true,
                landingPageUrl: true,
                publicationYear: true,
                journalName: true,
                publisher: true,
                isCurated: true,
                _count: { select: { paperAuthors: true } },
                deepDives: {
                  where: { status: "PUBLISHED" },
                  select: {
                    id: true,
                    translations: {
                      select: { language: true },
                    },
                  },
                },
              },
            },
          },
        },
      },
    }),
    db.deepDive.findMany({
      where: {
        status: "PUBLISHED",
        createdAt: { lte: cutoffDate },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        slug: true,
        defaultLanguage: true,
        publishedAt: true,
        updatedAt: true,
        createdAt: true,
        translations: {
          orderBy: { language: "asc" },
          select: {
            language: true,
            updatedAt: true,
          },
        },
      },
    }),
  ]);

  const entries: SitemapUrlEntry[] = [...buildStaticSitemapEntries()];
  const seenLocs = new Set<string>(entries.map((entry) => entry.loc));

  const pushUnique = (entry: SitemapUrlEntry) => {
    if (!seenLocs.has(entry.loc)) {
      seenLocs.add(entry.loc);
      entries.push(entry);
    }
  };

  // Topics (shared evaluateTopicIndexability per locale)
  for (const topic of topics) {
    const summary = computeTopicEligibilitySummary(topic);
    const availableByLocale: Partial<Record<PublicLocale, string>> = {};
    if (summary.eligibilityByLocale.id.indexable) {
      availableByLocale.id = resolveAbsoluteAppUrl(`/id/topics/${topic.slug}`);
    }
    if (summary.eligibilityByLocale.en.indexable) {
      availableByLocale.en = resolveAbsoluteAppUrl(`/en/topics/${topic.slug}`);
    }
    const xDefault = resolveDeterministicXDefault({
      defaultLanguage: "id",
      availableByLocale,
    });
    const alternates: SitemapAlternateLink[] = [];
    if (availableByLocale.id) {
      alternates.push({ hreflang: "id", href: availableByLocale.id });
    }
    if (availableByLocale.en) {
      alternates.push({ hreflang: "en", href: availableByLocale.en });
    }
    if (xDefault) {
      alternates.push({ hreflang: "x-default", href: xDefault });
    }

    if (availableByLocale.id) {
      pushUnique({
        loc: availableByLocale.id,
        lastmod: topic.createdAt.toISOString(),
        alternates,
      });
    }
    if (availableByLocale.en) {
      pushUnique({
        loc: availableByLocale.en,
        lastmod: topic.createdAt.toISOString(),
        alternates,
      });
    }
  }

  // Published Deep Dives (existing translations only + deterministic x-default)
  for (const dd of deepDives) {
    const availableByLocale: Partial<Record<PublicLocale, string>> = {};
    const translationLastmod: Partial<Record<PublicLocale, Date>> = {};
    for (const tr of dd.translations) {
      if (tr.language === "id" || tr.language === "en") {
        availableByLocale[tr.language] = resolveAbsoluteAppUrl(
          `/${tr.language}/deep-dive/${dd.slug}`,
        );
        translationLastmod[tr.language] = tr.updatedAt;
      }
    }

    const xDefault = resolveDeterministicXDefault({
      defaultLanguage: dd.defaultLanguage,
      availableByLocale,
    });
    const alternates: SitemapAlternateLink[] = [];
    if (availableByLocale.id) {
      alternates.push({ hreflang: "id", href: availableByLocale.id });
    }
    if (availableByLocale.en) {
      alternates.push({ hreflang: "en", href: availableByLocale.en });
    }
    if (xDefault) {
      alternates.push({ hreflang: "x-default", href: xDefault });
    }

    const orderedLocales: PublicLocale[] = ["id", "en"];
    for (const locCode of orderedLocales) {
      const loc = availableByLocale[locCode];
      if (!loc) {
        continue;
      }
      const lastmodDate =
        translationLastmod[locCode] ?? dd.publishedAt ?? dd.updatedAt;
      pushUnique({
        loc,
        lastmod: lastmodDate.toISOString(),
        alternates,
      });
    }
  }

  // Keyset-paginated sweep across all Paper records with createdAt <= cutoffDate
  let cursorId: string | undefined = undefined;
  for (;;) {
    const batch = await db.paper.findMany({
      where: {
        createdAt: { lte: cutoffDate },
        OR: [
          { isCurated: true },
          { deepDives: { some: { status: "PUBLISHED" } } },
          { abstract: { not: null } },
        ],
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: batchSize,
      ...(cursorId ? { skip: 1, cursor: { id: cursorId } } : {}),
      select: {
        id: true,
        title: true,
        abstract: true,
        doi: true,
        landingPageUrl: true,
        publicationYear: true,
        journalName: true,
        publisher: true,
        isCurated: true,
        language: true,
        createdAt: true,
        updatedAt: true,
        _count: { select: { paperAuthors: true } },
        deepDives: {
          where: { status: "PUBLISHED" },
          select: { id: true },
        },
      },
    });

    if (batch.length === 0) {
      break;
    }

    for (const paper of batch) {
      const decision = evaluatePaperIndexability({
        title: paper.title,
        abstract: paper.abstract,
        doi: paper.doi,
        landingPageUrl: paper.landingPageUrl,
        publicationYear: paper.publicationYear,
        journalName: paper.journalName,
        publisher: paper.publisher,
        isCurated: paper.isCurated,
        authorCount: paper._count.paperAuthors,
        publishedDeepDiveCount: paper.deepDives.length,
      });

      if (!decision.indexable) {
        continue;
      }

      // Single canonical presentation locale per Refinement E; no hreflang claimed
      const canonicalLocale = resolvePaperCanonicalLocale(paper.language);
      pushUnique({
        loc: resolveAbsoluteAppUrl(`/${canonicalLocale}/papers/${paper.id}`),
        lastmod: paper.updatedAt.toISOString(),
      });
    }

    if (batch.length < batchSize) {
      break;
    }
    cursorId = batch[batch.length - 1]?.id;
    if (!cursorId) {
      break;
    }
  }

  return entries;
}

export function partitionSitemapEntries(
  entries: readonly SitemapUrlEntry[],
  pageSize: number = SITEMAP_PAGE_SIZE,
): SitemapUrlEntry[][] {
  const safePageSize = Math.min(50_000, Math.max(1, pageSize));
  if (entries.length === 0) {
    return [[]];
  }

  const partitions: SitemapUrlEntry[][] = [];
  for (let i = 0; i < entries.length; i += safePageSize) {
    partitions.push(entries.slice(i, i + safePageSize));
  }
  return partitions;
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function buildSitemapIndexXml(input: {
  partitionCount: number;
  cutoffIso: string;
}): string {
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ];

  const encodedCutoff = encodeURIComponent(input.cutoffIso);
  for (let idx = 0; idx < input.partitionCount; idx += 1) {
    const loc = resolveAbsoluteAppUrl(`/sitemaps/${idx}.xml?cutoff=${encodedCutoff}`);
    lines.push("  <sitemap>");
    lines.push(`    <loc>${escapeXml(loc)}</loc>`);
    lines.push(`    <lastmod>${escapeXml(input.cutoffIso)}</lastmod>`);
    lines.push("  </sitemap>");
  }

  lines.push("</sitemapindex>");
  return lines.join("\n");
}

export function buildSitemapUrlSetXml(
  entries: readonly SitemapUrlEntry[],
): string {
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
  ];

  for (const entry of entries) {
    lines.push("  <url>");
    lines.push(`    <loc>${escapeXml(entry.loc)}</loc>`);
    if (entry.lastmod) {
      lines.push(`    <lastmod>${escapeXml(entry.lastmod)}</lastmod>`);
    }
    if (entry.alternates) {
      for (const alt of entry.alternates) {
        lines.push(
          `    <xhtml:link rel="alternate" hreflang="${escapeXml(alt.hreflang)}" href="${escapeXml(alt.href)}" />`,
        );
      }
    }
    lines.push("  </url>");
  }

  lines.push("</urlset>");
  return lines.join("\n");
}
