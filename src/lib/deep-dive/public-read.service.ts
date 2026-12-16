import { getPrismaClient } from "@/infrastructure/database/prisma";
import { validateStorageKey } from "@/infrastructure/storage/s3-storage.adapter";
import type { ObjectStorageAdapter } from "@/infrastructure/storage/storage.interface";
import {
  calculateReadingTimeMinutes,
  extractCitationRefs,
  migrateContentDocument,
  type ContentDocumentV1,
} from "@/lib/content";
import { logger } from "@/lib/logger";
import {
  getFixtureDeepDiveBySlug,
  getFixtureExploreData,
} from "./seed-fixture";
import type {
  PublicDeepDiveDetail,
  PublicDeepDiveSection,
  PublicExploreData,
  PublicExploreDeepDiveCard,
  PublicLocale,
  PublicReferencedEvidence,
  PublicReferencedPaper,
  PublicTopicSummary,
  ReadingDepth,
} from "./types";

const MAX_EXPLORE_LIMIT = 24;
const DEFAULT_EXPLORE_LIMIT = 12;

export interface ExplorePrismaLike {
  topic: {
    findMany(args: unknown): Promise<
      Array<{
        id: string;
        slug: string;
        nameId: string;
        nameEn: string;
        descriptionId: string | null;
        descriptionEn: string | null;
      }>
    >;
  };
  deepDive: {
    findMany(args: unknown): Promise<
      Array<{
        id: string;
        slug: string;
        isFeatured: boolean;
        publishedAt: Date | null;
        coverImage: string | null;
        translations: Array<{
          title: string;
          subtitle: string | null;
          summary: string | null;
          readingTime: number | null;
        }>;
        paper: {
          id: string;
          title: string;
          doi: string | null;
          publicationYear: number | null;
          journalName: string | null;
          openAccess: boolean | null;
          paperAuthors: Array<{ author: { name: string } }>;
          paperTopics: Array<{
            topic: {
              id: string;
              slug: string;
              nameId: string;
              nameEn: string;
            };
          }>;
        };
      }>
    >;
  };
}

export interface DeepDiveReadPrismaLike {
  deepDive: {
    findFirst(args: unknown): Promise<{
      id: string;
      slug: string;
      defaultLanguage: PublicLocale;
      status: "PUBLISHED" | "DRAFT" | "PROCESSING" | "REVIEW" | "REVISION" | "APPROVED" | "ARCHIVED";
      coverImage: string | null;
      isFeatured: boolean;
      publishedAt: Date | null;
      paperId: string;
      translations: Array<{
        id: string;
        language: PublicLocale;
        title: string;
        subtitle: string | null;
        summary: string | null;
        readingTime: number | null;
        seoTitle: string | null;
        seoDescription: string | null;
        sections: Array<{
          id: string;
          sectionType: string;
          orderIndex: number;
          title: string | null;
          simpleContent: unknown;
          detailedContent: unknown;
          academicContent: unknown;
        }>;
      }>;
    } | null>;
  };
  paper: {
    findMany(args: unknown): Promise<
      Array<{
        id: string;
        title: string;
        doi: string | null;
        publicationYear: number | null;
        publisher: string | null;
        journalName: string | null;
        openAccess: boolean | null;
        landingPageUrl: string | null;
        paperAuthors: Array<{ author: { name: string } }>;
      }>
    >;
  };
  evidenceCitation: {
    findMany(args: unknown): Promise<
      Array<{
        id: string;
        paperId: string;
        pageNumber: number | null;
        quote: string;
        claim: string;
        verificationStatus: "VERIFIED" | "PENDING" | "UNVERIFIED" | "REJECTED";
      }>
    >;
  };
  deepDiveTranslation?: {
    findMany(args: {
      where: { deepDiveId: string };
      select: { language: true };
    }): Promise<Array<{ language: PublicLocale }>>;
  };
}

export function normalizeMediaStorageKey(
  rawKey: string,
  mediaBucketName = process.env.S3_BUCKET_MEDIA?.trim() || "knowvia-media",
): string {
  const validated = validateStorageKey(rawKey);
  const bucketPrefix = `${mediaBucketName}/`;
  if (validated.startsWith(bucketPrefix) && validated.length > bucketPrefix.length) {
    return validated.slice(bucketPrefix.length);
  }
  return validated;
}

/**
 * Resolves public non-expiring `/media/<normalizedKey>` paths for Deep Dive
 * section image blocks and optional cover images served via `/media/[...key]`.
 * Never resolves private `uploads` keys or short-lived presigned S3 URLs.
 */
export async function resolveMediaImageUrls(
  sections: readonly PublicDeepDiveSection[],
  coverImage: string | null,
  deps?: {
    storage?: Pick<ObjectStorageAdapter, "getSignedDownloadUrl">;
    mediaBucketName?: string;
  },
): Promise<Record<string, string | null>> {
  const rawKeys = new Set<string>();

  if (coverImage && coverImage.trim().length > 0) {
    rawKeys.add(coverImage.trim());
  }

  const depths: ReadingDepth[] = ["simple", "detailed", "academic"];
  for (const section of sections) {
    const docs: Record<ReadingDepth, ContentDocumentV1 | null> = {
      simple: section.simpleContent,
      detailed: section.detailedContent,
      academic: section.academicContent,
    };

    for (const depth of depths) {
      const doc = docs[depth];
      if (!doc) {
        continue;
      }
      for (const block of doc.blocks) {
        if (block.type === "image") {
          rawKeys.add(block.data.storageKey);
        }
      }
    }
  }

  if (rawKeys.size === 0) {
    return {};
  }

  const resolved: Record<string, string | null> = {};
  const mediaBucketName =
    deps?.mediaBucketName ??
    (process.env.S3_BUCKET_MEDIA?.trim() || "knowvia-media");

  for (const rawKey of rawKeys) {
    try {
      const normalizedKey = normalizeMediaStorageKey(rawKey, mediaBucketName);
      resolved[rawKey] = `/media/${normalizedKey
        .split("/")
        .map((segment) => encodeURIComponent(segment))
        .join("/")}`;
    } catch {
      resolved[rawKey] = null;
    }
  }

  return resolved;
}

function parseDepthDocument(
  raw: unknown,
  sectionId: string,
  depth: ReadingDepth,
): { doc: ContentDocumentV1 | null; error?: string } {
  try {
    return { doc: migrateContentDocument(raw) };
  } catch (error) {
    logger.warn(
      {
        event: "deep_dive.invalid_depth_document",
        sectionId,
        depth,
        errorMessage: error instanceof Error ? error.message : "Invalid content",
      },
      "Deep Dive section depth document failed ContentDocumentV1 validation",
    );
    return {
      doc: null,
      error: error instanceof Error ? error.message : "Invalid ContentDocument",
    };
  }
}

export async function getPublicExploreData(
  options: {
    locale: PublicLocale;
    topicSlug?: string | null;
    query?: string;
    limit?: number;
  },
  deps?: {
    prisma?: ExplorePrismaLike;
    storage?: Pick<ObjectStorageAdapter, "getSignedDownloadUrl">;
  },
): Promise<PublicExploreData> {
  const limit = Math.min(
    MAX_EXPLORE_LIMIT,
    Math.max(1, options.limit ?? DEFAULT_EXPLORE_LIMIT),
  );
  const query = options.query?.trim() ?? "";
  const topicSlug = options.topicSlug?.trim() || null;

  if (!deps?.prisma && process.env.KNOWVIA_E2E_SEED_FIXTURE === "1") {
    return getFixtureExploreData({
      locale: options.locale,
      topicSlug,
      query,
      limit,
    });
  }

  const db = deps?.prisma ?? (getPrismaClient() as unknown as ExplorePrismaLike);

  const [topics, publishedRecords] = await Promise.all([
    db.topic.findMany({
      orderBy: options.locale === "id" ? { nameId: "asc" } : { nameEn: "asc" },
      select: {
        id: true,
        slug: true,
        nameId: true,
        nameEn: true,
        descriptionId: true,
        descriptionEn: true,
      },
    }),
    db.deepDive.findMany({
      where: {
        status: "PUBLISHED",
        translations: {
          some: {
            language: options.locale,
          },
        },
        ...(topicSlug
          ? {
              paper: {
                paperTopics: {
                  some: {
                    topic: {
                      slug: topicSlug,
                    },
                  },
                },
              },
            }
          : {}),
        ...(query.length > 0
          ? {
              OR: [
                {
                  translations: {
                    some: {
                      language: options.locale,
                      OR: [
                        { title: { contains: query, mode: "insensitive" } },
                        { subtitle: { contains: query, mode: "insensitive" } },
                        { summary: { contains: query, mode: "insensitive" } },
                      ],
                    },
                  },
                },
                {
                  paper: {
                    title: { contains: query, mode: "insensitive" },
                  },
                },
                {
                  paper: {
                    doi: { equals: query, mode: "insensitive" },
                  },
                },
              ],
            }
          : {}),
      },
      orderBy: [{ isFeatured: "desc" }, { publishedAt: "desc" }],
      take: limit,
      select: {
        id: true,
        slug: true,
        isFeatured: true,
        publishedAt: true,
        coverImage: true,
        translations: {
          where: { language: options.locale },
          take: 1,
          select: {
            title: true,
            subtitle: true,
            summary: true,
            readingTime: true,
          },
        },
        paper: {
          select: {
            id: true,
            title: true,
            doi: true,
            publicationYear: true,
            journalName: true,
            openAccess: true,
            paperAuthors: {
              orderBy: { authorOrder: "asc" },
              select: {
                author: {
                  select: { name: true },
                },
              },
            },
            paperTopics: {
              select: {
                topic: {
                  select: {
                    id: true,
                    slug: true,
                    nameId: true,
                    nameEn: true,
                  },
                },
              },
            },
          },
        },
      },
    }),
  ]);

  const topicCountMap = new Map<string, number>();
  const deepDives: PublicExploreDeepDiveCard[] = [];

  for (const record of publishedRecords) {
    const tr = record.translations[0];
    if (!tr) {
      continue;
    }

    const recordTopics = record.paper.paperTopics.map((pt) => {
      topicCountMap.set(pt.topic.id, (topicCountMap.get(pt.topic.id) ?? 0) + 1);
      return pt.topic;
    });

    deepDives.push({
      id: record.id,
      slug: record.slug,
      title: tr.title,
      subtitle: tr.subtitle,
      summary: tr.summary,
      readingTime:
        typeof tr.readingTime === "number" && tr.readingTime > 0
          ? tr.readingTime
          : 1,
      isFeatured: record.isFeatured,
      publishedAt: record.publishedAt ? record.publishedAt.toISOString() : null,
      coverImageUrl: record.coverImage
        ? (() => {
            try {
              const normalized = normalizeMediaStorageKey(record.coverImage);
              return `/media/${normalized
                .split("/")
                .map((segment) => encodeURIComponent(segment))
                .join("/")}`;
            } catch {
              return null;
            }
          })()
        : null,
      paper: {
        id: record.paper.id,
        title: record.paper.title,
        doi: record.paper.doi,
        publicationYear: record.paper.publicationYear,
        journalName: record.paper.journalName,
        openAccess: record.paper.openAccess,
        authors: record.paper.paperAuthors.map((pa) => pa.author.name),
      },
      topics: recordTopics,
    });
  }

  const topicSummaries: PublicTopicSummary[] = topics.map((topic) => ({
    ...topic,
    publishedDeepDiveCount: topicCountMap.get(topic.id) ?? 0,
  }));

  return {
    locale: options.locale,
    topics: topicSummaries,
    deepDives,
    activeTopicSlug: topicSlug,
    query,
  };
}

/**
 * Fetches a single PUBLISHED Deep Dive for the requested locale with strict
 * section ordering (`orderIndex ASC`) and two-query batch hydration for
 * `referencedPapers` and `referencedEvidence`.
 */
export async function getPublicDeepDiveBySlug(
  slug: string,
  locale: PublicLocale,
  deps?: {
    prisma?: DeepDiveReadPrismaLike;
    storage?: Pick<ObjectStorageAdapter, "getSignedDownloadUrl">;
  },
): Promise<PublicDeepDiveDetail | null> {
  const trimmedSlug = slug.trim();
  if (trimmedSlug.length === 0 || trimmedSlug.length > 200) {
    return null;
  }

  if (!deps?.prisma && process.env.KNOWVIA_E2E_SEED_FIXTURE === "1") {
    return getFixtureDeepDiveBySlug(trimmedSlug, locale);
  }

  const db = deps?.prisma ?? (getPrismaClient() as unknown as DeepDiveReadPrismaLike);

  // Query 1: Published DeepDive + exact locale translation + ordered sections
  const record = await db.deepDive.findFirst({
    where: {
      slug: trimmedSlug,
      status: "PUBLISHED",
    },
    select: {
      id: true,
      slug: true,
      defaultLanguage: true,
      status: true,
      coverImage: true,
      isFeatured: true,
      publishedAt: true,
      paperId: true,
      translations: {
        where: { language: locale },
        take: 1,
        select: {
          id: true,
          language: true,
          title: true,
          subtitle: true,
          summary: true,
          readingTime: true,
          seoTitle: true,
          seoDescription: true,
          sections: {
            orderBy: { orderIndex: "asc" },
            select: {
              id: true,
              sectionType: true,
              orderIndex: true,
              title: true,
              simpleContent: true,
              detailedContent: true,
              academicContent: true,
            },
          },
        },
      },
    },
  });

  if (!record || record.status !== "PUBLISHED") {
    return null;
  }

  const translation = record.translations[0];
  if (!translation) {
    return null;
  }

  const sections: PublicDeepDiveSection[] = [...translation.sections]
    .sort((a, b) => a.orderIndex - b.orderIndex)
    .map((sec) => {
      const simpleRes = parseDepthDocument(sec.simpleContent, sec.id, "simple");
      const detailedRes = parseDepthDocument(
        sec.detailedContent,
        sec.id,
        "detailed",
      );
      const academicRes = parseDepthDocument(
        sec.academicContent,
        sec.id,
        "academic",
      );

      const contentErrors: Partial<Record<ReadingDepth, string>> = {};
      if (simpleRes.error) contentErrors.simple = simpleRes.error;
      if (detailedRes.error) contentErrors.detailed = detailedRes.error;
      if (academicRes.error) contentErrors.academic = academicRes.error;

      return {
        id: sec.id,
        sectionType: sec.sectionType,
        orderIndex: sec.orderIndex,
        title: sec.title,
        simpleContent: simpleRes.doc,
        detailedContent: detailedRes.doc,
        academicContent: academicRes.doc,
        ...(Object.keys(contentErrors).length > 0 ? { contentErrors } : {}),
      };
    });

  // Extract deduplicated paperIds and evidenceCitationIds across all 3 depths
  const citationRefs = extractCitationRefs(sections);
  const uniquePaperIds = Array.from(
    new Set([record.paperId, ...citationRefs.paperIds]),
  );
  const uniqueEvidenceIds = citationRefs.evidenceCitationIds;

  // Query 2 & 3: Batch hydration without N+1 queries
  const [paperRows, evidenceRows, resolvedImages, translationLangRows] = await Promise.all([
    uniquePaperIds.length > 0
      ? db.paper.findMany({
          where: { id: { in: uniquePaperIds } },
          select: {
            id: true,
            title: true,
            doi: true,
            publicationYear: true,
            publisher: true,
            journalName: true,
            openAccess: true,
            landingPageUrl: true,
            paperAuthors: {
              orderBy: { authorOrder: "asc" },
              select: {
                author: {
                  select: { name: true },
                },
              },
            },
          },
        })
      : Promise.resolve([]),
    uniqueEvidenceIds.length > 0
      ? db.evidenceCitation.findMany({
          where: { id: { in: uniqueEvidenceIds } },
          select: {
            id: true,
            paperId: true,
            pageNumber: true,
            quote: true,
            claim: true,
            verificationStatus: true,
          },
        })
      : Promise.resolve([]),
    resolveMediaImageUrls(sections, record.coverImage, {
      storage: deps?.storage,
    }),
    db.deepDiveTranslation
      ? db.deepDiveTranslation.findMany({
          where: { deepDiveId: record.id },
          select: { language: true },
        })
      : Promise.resolve([{ language: translation.language }]),
  ]);

  const availableLanguages = Array.from(
    new Set<PublicLocale>([
      translation.language,
      ...translationLangRows.map((row) => row.language),
    ]),
  );

  const referencedPapers: Record<string, PublicReferencedPaper> = {};
  for (const paper of paperRows) {
    referencedPapers[paper.id] = {
      id: paper.id,
      title: paper.title,
      doi: paper.doi,
      publicationYear: paper.publicationYear,
      publisher: paper.publisher,
      journalName: paper.journalName,
      openAccess: paper.openAccess,
      landingPageUrl: paper.landingPageUrl,
      authors: paper.paperAuthors.map((pa) => pa.author.name),
    };
  }

  const referencedEvidence: Record<string, PublicReferencedEvidence> = {};
  for (const evidence of evidenceRows) {
    referencedEvidence[evidence.id] = {
      id: evidence.id,
      paperId: evidence.paperId,
      pageNumber: evidence.pageNumber,
      quote: evidence.quote,
      claim: evidence.claim,
      verificationStatus: evidence.verificationStatus,
    };
  }

  const readingTime =
    typeof translation.readingTime === "number" && translation.readingTime > 0
      ? translation.readingTime
      : calculateReadingTimeMinutes(sections, { locale });

  return {
    deepDive: {
      id: record.id,
      slug: record.slug,
      defaultLanguage: record.defaultLanguage,
      availableLanguages,
      status: "PUBLISHED",
      isFeatured: record.isFeatured,
      publishedAt: record.publishedAt ? record.publishedAt.toISOString() : null,
      coverImage: record.coverImage,
      coverImageUrl: record.coverImage
        ? (resolvedImages[record.coverImage] ?? null)
        : null,
      paperId: record.paperId,
    },
    translation: {
      id: translation.id,
      language: translation.language,
      title: translation.title,
      subtitle: translation.subtitle,
      summary: translation.summary,
      readingTime,
      seoTitle: translation.seoTitle,
      seoDescription: translation.seoDescription,
    },
    sections,
    referencedPapers,
    referencedEvidence,
    resolvedImages,
  };
}
