import type { PaperProvider, PaperRelationType, Prisma } from "@prisma/client";
import { z } from "zod";
import { getPrismaClient } from "@/infrastructure/database/prisma";
import {
  safeParsePaperProvenance,
  type PaperProvenanceSnapshot,
} from "@/lib/research/metadata";
import {
  UnifiedPaperSearchQuerySchema,
  type ParsedUnifiedPaperSearchQuery,
  type UnifiedSearchResultItem,
} from "@/lib/research/search/search.types";

const UuidSchema = z.string().uuid();
const TopicSlugSchema = z
  .string()
  .trim()
  .min(1)
  .max(150)
  .regex(/^[a-zA-Z0-9-]+$/);

export interface PublicPaperAuthorDetail {
  id: string;
  name: string;
  orcid: string | null;
  affiliation: string | null;
  authorOrder: number;
  isCorresponding: boolean;
}

export interface PublicPaperTopicDetail {
  id: string;
  slug: string;
  nameId: string;
  nameEn: string;
}

export interface PublicPaperExternalSourceDetail {
  provider: PaperProvider;
  externalId: string;
  sourceUrl: string | null;
  lastSyncedAt: string;
}

export interface PublicPaperDeepDiveLink {
  id: string;
  slug: string;
  titlesByLocale: Partial<Record<"id" | "en", string>>;
}

export interface PublicRelatedPaperSummary {
  id: string;
  title: string;
  doi: string | null;
  publicationYear: number | null;
  journalName: string | null;
  citationCount: number | null;
  openAccess: boolean | null;
  authors: string[];
  relationType: PaperRelationType;
  direction: "OUTGOING" | "INCOMING";
  confidence: number;
  evidenceSource: string;
}

export interface PublicPaperDetail {
  id: string;
  doi: string | null;
  title: string;
  abstract: string | null;
  publicationYear: number | null;
  publicationDate: string | null;
  publisher: string | null;
  journalName: string | null;
  paperType: string | null;
  language: string | null;
  citationCount: number | null;
  openAccess: boolean | null;
  landingPageUrl: string | null;
  isCurated: boolean;
  authors: PublicPaperAuthorDetail[];
  topics: PublicPaperTopicDetail[];
  externalSources: PublicPaperExternalSourceDetail[];
  deepDives: PublicPaperDeepDiveLink[];
  provenance: PaperProvenanceSnapshot | null;
  relatedPapers: PublicRelatedPaperSummary[];
}

export interface PublicTopicPapersResult {
  topic: {
    id: string;
    slug: string;
    nameId: string;
    nameEn: string;
    descriptionId: string | null;
    descriptionEn: string | null;
  };
  items: UnifiedSearchResultItem[];
  pagination: {
    page: number;
    perPage: number;
    totalCount: number;
    hasNextPage: boolean;
  };
}

export interface PaperReadDb {
  paper: {
    findUnique(args: {
      where: { id: string };
      select?: Record<string, unknown>;
      include?: Record<string, unknown>;
    }): Promise<unknown>;
    findMany(args: {
      where: Prisma.PaperWhereInput;
      orderBy?: Prisma.PaperOrderByWithRelationInput[];
      skip?: number;
      take: number;
      include: Record<string, unknown>;
    }): Promise<unknown[]>;
    count(args: { where: Prisma.PaperWhereInput }): Promise<number>;
  };
  paperRelation: {
    findMany(args: Record<string, unknown>): Promise<unknown[]>;
  };
  topic: {
    findUnique(args: {
      where: { slug: string };
      select: {
        id: true;
        slug: true;
        nameId: true;
        nameEn: true;
        descriptionId: true;
        descriptionEn: true;
      };
    }): Promise<{
      id: string;
      slug: string;
      nameId: string;
      nameEn: string;
      descriptionId: string | null;
      descriptionEn: string | null;
    } | null>;
  };
}

interface RawPaperDetailRow {
  id: string;
  doi: string | null;
  title: string;
  abstract: string | null;
  publicationYear: number | null;
  publicationDate: Date | null;
  publisher: string | null;
  journalName: string | null;
  paperType: string | null;
  language: string | null;
  citationCount: number | null;
  openAccess: boolean | null;
  landingPageUrl: string | null;
  metadataProvenance: unknown;
  isCurated: boolean;
  paperAuthors: Array<{
    authorOrder: number;
    isCorresponding: boolean;
    author: {
      id: string;
      name: string;
      orcid: string | null;
      affiliation: string | null;
    };
  }>;
  paperTopics: Array<{
    topic: {
      id: string;
      slug: string;
      nameId: string;
      nameEn: string;
    };
  }>;
  externalIds: Array<{
    provider: PaperProvider;
    externalId: string;
    sourceUrl: string | null;
    lastSyncedAt: Date;
  }>;
  deepDives: Array<{
    id: string;
    slug: string;
    translations: Array<{
      language: "id" | "en";
      title: string;
    }>;
  }>;
}

interface RawRelationPaperSummary {
  id: string;
  title: string;
  doi: string | null;
  publicationYear: number | null;
  journalName: string | null;
  citationCount: number | null;
  openAccess: boolean | null;
  paperAuthors: Array<{
    authorOrder: number;
    author: { name: string };
  }>;
}

interface RawPaperRelationRow {
  sourcePaperId: string;
  targetPaperId: string;
  relationType: PaperRelationType;
  confidence: number;
  evidenceSource: string;
  sourcePaper: RawRelationPaperSummary;
  targetPaper: RawRelationPaperSummary;
}

function mapRelationRows(
  paperId: string,
  rows: RawPaperRelationRow[],
): PublicRelatedPaperSummary[] {
  const deduped = new Map<string, PublicRelatedPaperSummary>();

  for (const row of rows) {
    const isOutgoing = row.sourcePaperId === paperId;
    const other = isOutgoing ? row.targetPaper : row.sourcePaper;
    if (!other || other.id === paperId) {
      continue;
    }

    const existing = deduped.get(other.id);
    if (existing && existing.confidence >= row.confidence) {
      continue;
    }

    deduped.set(other.id, {
      id: other.id,
      title: other.title,
      doi: other.doi,
      publicationYear: other.publicationYear,
      journalName: other.journalName,
      citationCount: other.citationCount,
      openAccess: other.openAccess,
      authors: other.paperAuthors
        .slice()
        .sort((a, b) => a.authorOrder - b.authorOrder)
        .map((pa) => pa.author.name),
      relationType: row.relationType,
      direction: isOutgoing ? "OUTGOING" : "INCOMING",
      confidence: row.confidence,
      evidenceSource: row.evidenceSource,
    });
  }

  return Array.from(deduped.values());
}

/**
 * Fetches canonical related papers (`PaperRelation`) for a stored paper ID.
 * Returns `null` if `paperId` does not exist.
 */
export async function getRelatedPapersByPaperId(
  paperId: string,
  deps?: { db?: PaperReadDb },
): Promise<PublicRelatedPaperSummary[] | null> {
  if (!UuidSchema.safeParse(paperId).success) {
    return null;
  }

  const db = deps?.db ?? (getPrismaClient() as unknown as PaperReadDb);
  const exists = await db.paper.findUnique({
    where: { id: paperId },
    select: { id: true },
  });
  if (!exists) {
    return null;
  }

  const relatedRows = (await db.paperRelation.findMany({
    where: {
      OR: [{ sourcePaperId: paperId }, { targetPaperId: paperId }],
    },
    orderBy: [{ confidence: "desc" }, { createdAt: "desc" }],
    take: 20,
    include: {
      sourcePaper: {
        select: {
          id: true,
          title: true,
          doi: true,
          publicationYear: true,
          journalName: true,
          citationCount: true,
          openAccess: true,
          paperAuthors: {
            orderBy: { authorOrder: "asc" },
            select: {
              authorOrder: true,
              author: { select: { name: true } },
            },
          },
        },
      },
      targetPaper: {
        select: {
          id: true,
          title: true,
          doi: true,
          publicationYear: true,
          journalName: true,
          citationCount: true,
          openAccess: true,
          paperAuthors: {
            orderBy: { authorOrder: "asc" },
            select: {
              authorOrder: true,
              author: { select: { name: true } },
            },
          },
        },
      },
    },
  })) as RawPaperRelationRow[];

  return mapRelationRows(paperId, relatedRows);
}

/**
 * Loads full canonical paper metadata (preserving `null` vs `0` vs `false`)
 * for `/[locale]/papers/[id]` and `GET /api/v1/papers/:id`.
 */
export async function getPublicPaperDetailById(
  paperId: string,
  deps?: { db?: PaperReadDb },
): Promise<PublicPaperDetail | null> {
  if (!UuidSchema.safeParse(paperId).success) {
    return null;
  }

  const db = deps?.db ?? (getPrismaClient() as unknown as PaperReadDb);
  const record = (await db.paper.findUnique({
    where: { id: paperId },
    include: {
      paperAuthors: {
        orderBy: { authorOrder: "asc" },
        include: {
          author: {
            select: {
              id: true,
              name: true,
              orcid: true,
              affiliation: true,
            },
          },
        },
      },
      paperTopics: {
        include: {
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
      externalIds: {
        orderBy: { lastSyncedAt: "desc" },
        select: {
          provider: true,
          externalId: true,
          sourceUrl: true,
          lastSyncedAt: true,
        },
      },
      deepDives: {
        where: { status: "PUBLISHED" },
        orderBy: { publishedAt: "desc" },
        select: {
          id: true,
          slug: true,
          translations: {
            select: {
              language: true,
              title: true,
            },
          },
        },
      },
    },
  })) as RawPaperDetailRow | null;

  if (!record) {
    return null;
  }

  const relatedPapers = (await getRelatedPapersByPaperId(paperId, { db })) ?? [];

  return {
    id: record.id,
    doi: record.doi,
    title: record.title,
    abstract: record.abstract,
    publicationYear: record.publicationYear,
    publicationDate: record.publicationDate
      ? record.publicationDate.toISOString().slice(0, 10)
      : null,
    publisher: record.publisher,
    journalName: record.journalName,
    paperType: record.paperType,
    language: record.language,
    citationCount: record.citationCount,
    openAccess: record.openAccess,
    landingPageUrl: record.landingPageUrl,
    isCurated: record.isCurated,
    authors: record.paperAuthors
      .slice()
      .sort((a, b) => a.authorOrder - b.authorOrder)
      .map((pa) => ({
        id: pa.author.id,
        name: pa.author.name,
        orcid: pa.author.orcid,
        affiliation: pa.author.affiliation,
        authorOrder: pa.authorOrder,
        isCorresponding: pa.isCorresponding,
      })),
    topics: record.paperTopics.map((pt) => pt.topic),
    externalSources: record.externalIds.map((ext) => ({
      provider: ext.provider,
      externalId: ext.externalId,
      sourceUrl: ext.sourceUrl,
      lastSyncedAt: ext.lastSyncedAt.toISOString(),
    })),
    deepDives: record.deepDives.map((dd) => {
      const titlesByLocale: Partial<Record<"id" | "en", string>> = {};
      for (const tr of dd.translations) {
        titlesByLocale[tr.language] = tr.title;
      }
      return {
        id: dd.id,
        slug: dd.slug,
        titlesByLocale,
      };
    }),
    provenance: safeParsePaperProvenance(record.metadataProvenance),
    relatedPapers,
  };
}

/**
 * Fetches internal canonical papers associated with a `Topic` slug for `GET /api/v1/topics/:slug/papers`.
 */
export async function getPapersByTopicSlug(
  rawSlug: string,
  rawQuery: Partial<ParsedUnifiedPaperSearchQuery> = {},
  deps?: { db?: PaperReadDb },
): Promise<PublicTopicPapersResult | null> {
  const slugParsed = TopicSlugSchema.safeParse(rawSlug);
  if (!slugParsed.success) {
    return null;
  }

  const query = UnifiedPaperSearchQuerySchema.parse(rawQuery);
  const db = deps?.db ?? (getPrismaClient() as unknown as PaperReadDb);

  const topic = await db.topic.findUnique({
    where: { slug: slugParsed.data },
    select: {
      id: true,
      slug: true,
      nameId: true,
      nameEn: true,
      descriptionId: true,
      descriptionEn: true,
    },
  });

  if (!topic) {
    return null;
  }

  const where: Prisma.PaperWhereInput = {
    paperTopics: {
      some: { topicId: topic.id },
    },
    ...(query.openAccess === "true" ? { openAccess: true } : {}),
    ...(query.yearFrom !== undefined || query.yearTo !== undefined
      ? {
          publicationYear: {
            ...(query.yearFrom !== undefined ? { gte: query.yearFrom } : {}),
            ...(query.yearTo !== undefined ? { lte: query.yearTo } : {}),
          },
        }
      : {}),
  };

  const skip = (query.page - 1) * query.perPage;
  const orderBy: Prisma.PaperOrderByWithRelationInput[] =
    query.sort === "cited_by_count"
      ? [{ citationCount: { sort: "desc", nulls: "last" } }, { id: "asc" }]
      : query.sort === "publication_date"
        ? [{ publicationYear: { sort: "desc", nulls: "last" } }, { id: "asc" }]
        : [{ isCurated: "desc" }, { citationCount: { sort: "desc", nulls: "last" } }];

  const [rows, totalCount] = await Promise.all([
    db.paper.findMany({
      where,
      orderBy,
      skip,
      take: query.perPage,
      include: {
        externalIds: {
          select: {
            provider: true,
            externalId: true,
            sourceUrl: true,
          },
        },
        paperAuthors: {
          orderBy: { authorOrder: "asc" },
          select: {
            authorOrder: true,
            author: {
              select: {
                name: true,
                orcid: true,
              },
            },
          },
        },
        deepDives: {
          where: { status: "PUBLISHED" },
          take: 1,
          select: { slug: true },
        },
      },
    }) as Promise<
      Array<{
        id: string;
        doi: string | null;
        title: string;
        abstract: string | null;
        publicationYear: number | null;
        publicationDate: Date | null;
        publisher: string | null;
        journalName: string | null;
        paperType: string | null;
        language: string | null;
        citationCount: number | null;
        openAccess: boolean | null;
        landingPageUrl: string | null;
        isCurated: boolean;
        externalIds: Array<{
          provider: PaperProvider;
          externalId: string;
          sourceUrl: string | null;
        }>;
        paperAuthors: Array<{
          authorOrder: number;
          author: { name: string; orcid: string | null };
        }>;
        deepDives: Array<{ slug: string }>;
      }>
    >,
    db.paper.count({ where }),
  ]);

  const items: UnifiedSearchResultItem[] = rows.map((row) => {
    const ext = row.externalIds[0];
    return {
      resultKey: `paper:${row.id}`,
      sourceStatus: "IN_LIBRARY",
      identityStatus: "CANONICAL",
      paperId: row.id,
      externalRef: ext
        ? {
            provider: ext.provider as NonNullable<
              UnifiedSearchResultItem["externalRef"]
            >["provider"],
            externalId: ext.externalId,
          }
        : null,
      title: row.title,
      abstract: row.abstract,
      doi: row.doi,
      publicationYear: row.publicationYear,
      publicationDate: row.publicationDate
        ? row.publicationDate.toISOString().slice(0, 10)
        : null,
      publisher: row.publisher,
      journalName: row.journalName,
      paperType: row.paperType,
      language: row.language,
      authors: row.paperAuthors
        .slice()
        .sort((a, b) => a.authorOrder - b.authorOrder)
        .map((pa) => ({
          name: pa.author.name,
          orcid: pa.author.orcid,
        })),
      citationCount: row.citationCount,
      openAccess: row.openAccess,
      isCurated: row.isCurated,
      landingPageUrl: row.landingPageUrl,
      sourceUrl: ext?.sourceUrl ?? row.landingPageUrl,
      provider: ext ? (ext.provider as UnifiedSearchResultItem["provider"]) : null,
      retrievedAt: null,
      deepDiveSlug: row.deepDives[0]?.slug ?? null,
    };
  });

  return {
    topic,
    items,
    pagination: {
      page: query.page,
      perPage: query.perPage,
      totalCount,
      hasNextPage: skip + items.length < totalCount,
    },
  };
}
