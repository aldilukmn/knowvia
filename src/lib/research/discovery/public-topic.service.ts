import { z } from "zod";
import { getPrismaClient } from "@/infrastructure/database/prisma";
import { getPublicExploreData } from "@/lib/deep-dive/public-read.service";
import type { PublicExploreDeepDiveCard, PublicLocale } from "@/lib/deep-dive/types";
import {
  getPapersByTopicSlug,
  type PublicTopicPapersResult,
} from "@/lib/research/papers";
import type { ParsedUnifiedPaperSearchQuery } from "@/lib/research/search/search.types";
import {
  computeTopicEligibilitySummary,
  type SitemapTopicRow,
  type TopicEligibilitySummary,
} from "@/lib/seo/sitemap";
import { SEED_PAPERS, SEED_TOPICS, buildSeedDeepDives } from "../../../../prisma/seed-data";

const TopicSlugSchema = z
  .string()
  .trim()
  .min(1)
  .max(150)
  .regex(/^[a-zA-Z0-9-]+$/);

export interface PublicTopicPageData {
  topic: PublicTopicPapersResult["topic"];
  eligibility: TopicEligibilitySummary;
  deepDives: PublicExploreDeepDiveCard[];
  papersResult: PublicTopicPapersResult;
}

function getFixtureTopicPageData(slug: string): PublicTopicPageData | null {
  const topic = SEED_TOPICS.find((item) => item.slug === slug);
  if (!topic) {
    return null;
  }

  const deepDives = buildSeedDeepDives();
  const matchingPapers = SEED_PAPERS.filter((paper) =>
    paper.topics.some((pt) => pt.topicId === topic.id),
  );

  const syntheticTopicRow: SitemapTopicRow = {
    id: topic.id,
    slug: topic.slug,
    nameId: topic.nameId,
    nameEn: topic.nameEn,
    descriptionId: topic.descriptionId,
    descriptionEn: topic.descriptionEn,
    createdAt: new Date("2026-12-01T00:00:00.000Z"),
    paperTopics: matchingPapers.map((p) => ({
      paper: {
        id: p.id,
        title: p.title,
        abstract: p.abstract,
        doi: p.doi,
        landingPageUrl: p.landingPageUrl,
        publicationYear: p.publicationYear,
        journalName: p.journalName,
        publisher: p.publisher,
        isCurated: p.isCurated,
        _count: { paperAuthors: p.authors.length },
        deepDives: deepDives
          .filter((dd) => dd.paperId === p.id)
          .map((dd) => ({
            id: dd.id,
            translations: dd.translations.map((tr) => ({
              language: tr.language,
            })),
          })),
      },
    })),
  };

  const eligibility = computeTopicEligibilitySummary(syntheticTopicRow);

  return {
    topic: {
      id: topic.id,
      slug: topic.slug,
      nameId: topic.nameId,
      nameEn: topic.nameEn,
      descriptionId: topic.descriptionId,
      descriptionEn: topic.descriptionEn,
    },
    eligibility,
    deepDives: [],
    papersResult: {
      topic: {
        id: topic.id,
        slug: topic.slug,
        nameId: topic.nameId,
        nameEn: topic.nameEn,
        descriptionId: topic.descriptionId,
        descriptionEn: topic.descriptionEn,
      },
      items: matchingPapers.map((p) => ({
        resultKey: `paper:${p.id}`,
        sourceStatus: "IN_LIBRARY" as const,
        identityStatus: "CANONICAL" as const,
        paperId: p.id,
        externalRef: null,
        title: p.title,
        abstract: p.abstract,
        doi: p.doi,
        publicationYear: p.publicationYear,
        publicationDate: p.publicationDate.toISOString().slice(0, 10),
        publisher: p.publisher,
        journalName: p.journalName,
        paperType: p.paperType,
        language: p.language,
        authors: [],
        citationCount: p.citationCount,
        openAccess: p.openAccess,
        isCurated: p.isCurated,
        landingPageUrl: p.landingPageUrl,
        sourceUrl: p.landingPageUrl,
        provider: null,
        retrievedAt: null,
        deepDiveSlug:
          deepDives.find((dd) => dd.paperId === p.id)?.slug ?? null,
      })),
      pagination: {
        page: 1,
        perPage: 10,
        totalCount: matchingPapers.length,
        hasNextPage: false,
      },
    },
  };
}

/**
 * Loads public Topic discovery data including shared indexability assessment,
 * locale-matched PUBLISHED Deep Dives, and paginated canonical papers.
 */
export async function getPublicTopicDiscoveryData(input: {
  slug: string;
  locale: PublicLocale;
  paperQuery?: Partial<ParsedUnifiedPaperSearchQuery>;
}): Promise<PublicTopicPageData | null> {
  const slugParsed = TopicSlugSchema.safeParse(input.slug);
  if (!slugParsed.success) {
    return null;
  }

  const slug = slugParsed.data;
  const exploreData = await getPublicExploreData({
    locale: input.locale,
    topicSlug: slug,
    limit: 12,
  });

  if (process.env.KNOWVIA_E2E_SEED_FIXTURE === "1") {
    const fixture = getFixtureTopicPageData(slug);
    if (!fixture) {
      return null;
    }
    return {
      ...fixture,
      deepDives: exploreData.deepDives,
    };
  }

  const prisma = getPrismaClient();
  const [topicRow, papersResult] = await Promise.all([
    prisma.topic.findUnique({
      where: { slug },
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
                    translations: { select: { language: true } },
                  },
                },
              },
            },
          },
        },
      },
    }),
    getPapersByTopicSlug(slug, input.paperQuery ?? {}),
  ]);

  if (!topicRow || !papersResult) {
    return null;
  }

  const eligibility = computeTopicEligibilitySummary(
    topicRow as SitemapTopicRow,
  );

  return {
    topic: papersResult.topic,
    eligibility,
    deepDives: exploreData.deepDives,
    papersResult,
  };
}
