import type { PaperProvider, Prisma } from "@prisma/client";
import type {
  ExternalPaperProvider,
  NormalizedPaperMetadata,
} from "@/infrastructure/providers/provider.types";
import { getPrismaClient } from "@/infrastructure/database/prisma";
import {
  normalizeAuthorName,
  normalizeDoi,
  type PaperIdentityCandidate,
} from "@/lib/research/metadata";
import type { ParsedUnifiedPaperSearchQuery } from "./search.types";

export interface InternalSearchPaperRow {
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
    author: {
      name: string;
      normalizedName: string;
      orcid: string | null;
    };
  }>;
  deepDives: Array<{
    slug: string;
  }>;
}

export interface InternalPaperSearchDb {
  paper: {
    findMany(args: {
      where: Prisma.PaperWhereInput;
      orderBy?: Prisma.PaperOrderByWithRelationInput[];
      skip?: number;
      take: number;
      include: {
        externalIds: {
          select: {
            provider: true;
            externalId: true;
            sourceUrl: true;
          };
        };
        paperAuthors: {
          orderBy: { authorOrder: "asc" };
          select: {
            authorOrder: true;
            author: {
              select: {
                name: true;
                normalizedName: true;
                orcid: true;
              };
            };
          };
        };
        deepDives: {
          where: { status: "PUBLISHED" };
          take: 1;
          select: { slug: true };
        };
      };
    }): Promise<InternalSearchPaperRow[]>;
    count(args: { where: Prisma.PaperWhereInput }): Promise<number>;
  };
}

export interface InternalPaperSearchResult {
  items: InternalSearchPaperRow[];
  totalCount: number;
  hasNextPage: boolean;
}

const INTERNAL_PAPER_INCLUDE = {
  externalIds: {
    select: {
      provider: true,
      externalId: true,
      sourceUrl: true,
    },
  },
  paperAuthors: {
    orderBy: { authorOrder: "asc" as const },
    select: {
      authorOrder: true,
      author: {
        select: {
          name: true,
          normalizedName: true,
          orcid: true,
        },
      },
    },
  },
  deepDives: {
    where: { status: "PUBLISHED" as const },
    take: 1,
    select: { slug: true },
  },
} as const;

function isExternalProvider(
  provider: PaperProvider,
): provider is ExternalPaperProvider {
  return (
    provider === "OPENALEX" ||
    provider === "CROSSREF" ||
    provider === "SEMANTIC_SCHOLAR" ||
    provider === "PUBMED" ||
    provider === "UNPAYWALL"
  );
}

/**
 * Converts a stored internal database paper row into a Phase 2.2 `PaperIdentityCandidate`
 * so search reconciliation reuses `resolvePaperIdentity()` without duplicating identity logic.
 */
export function toIdentityCandidateFromInternalRow(
  row: InternalSearchPaperRow,
): PaperIdentityCandidate {
  return {
    id: row.id,
    doi: row.doi,
    title: row.title,
    publicationYear: row.publicationYear,
    isCurated: row.isCurated,
    authors: row.paperAuthors
      .slice()
      .sort((a, b) => a.authorOrder - b.authorOrder)
      .map((pa) => ({
        name: pa.author.name,
        normalizedName: pa.author.normalizedName,
        orcid: pa.author.orcid,
      })),
    externalIds: row.externalIds
      .filter((ext) => isExternalProvider(ext.provider))
      .map((ext) => ({
        provider: ext.provider as ExternalPaperProvider,
        externalId: ext.externalId,
      })),
  };
}

function buildInternalWhereClause(
  query: ParsedUnifiedPaperSearchQuery,
): Prisma.PaperWhereInput {
  const andClauses: Prisma.PaperWhereInput[] = [];

  if (query.yearFrom !== undefined && query.yearTo !== undefined) {
    andClauses.push({
      publicationYear: {
        gte: query.yearFrom,
        lte: query.yearTo,
      },
    });
  } else if (query.yearFrom !== undefined) {
    andClauses.push({
      publicationYear: { gte: query.yearFrom },
    });
  } else if (query.yearTo !== undefined) {
    andClauses.push({
      publicationYear: { lte: query.yearTo },
    });
  }

  if (query.openAccess === "true") {
    andClauses.push({
      openAccess: true,
    });
  }

  const trimmedQuery = query.q.trim();
  if (trimmedQuery.length > 0) {
    const canonicalDoi = normalizeDoi(trimmedQuery);
    const normalizedAuthor = normalizeAuthorName(trimmedQuery);

    const textOrClauses: Prisma.PaperWhereInput[] = [
      { title: { contains: trimmedQuery, mode: "insensitive" } },
      { abstract: { contains: trimmedQuery, mode: "insensitive" } },
      { journalName: { contains: trimmedQuery, mode: "insensitive" } },
      { publisher: { contains: trimmedQuery, mode: "insensitive" } },
      { doi: { contains: trimmedQuery, mode: "insensitive" } },
      {
        paperAuthors: {
          some: {
            author: {
              OR: [
                { name: { contains: trimmedQuery, mode: "insensitive" } },
                ...(normalizedAuthor.length > 0
                  ? [{ normalizedName: { contains: normalizedAuthor } }]
                  : []),
              ],
            },
          },
        },
      },
    ];

    if (canonicalDoi) {
      textOrClauses.unshift({ doi: canonicalDoi });
    }

    andClauses.push({ OR: textOrClauses });
  }

  return andClauses.length > 0 ? { AND: andClauses } : {};
}

function buildInternalOrderBy(
  sort: ParsedUnifiedPaperSearchQuery["sort"],
): Prisma.PaperOrderByWithRelationInput[] {
  if (sort === "cited_by_count") {
    return [
      { citationCount: { sort: "desc", nulls: "last" } },
      { publicationYear: { sort: "desc", nulls: "last" } },
      { id: "asc" },
    ];
  }

  if (sort === "publication_date") {
    return [
      { publicationYear: { sort: "desc", nulls: "last" } },
      { publicationDate: { sort: "desc", nulls: "last" } },
      { id: "asc" },
    ];
  }

  return [
    { isCurated: "desc" },
    { citationCount: { sort: "desc", nulls: "last" } },
    { publicationYear: { sort: "desc", nulls: "last" } },
    { id: "asc" },
  ];
}

/**
 * Executes a strictly read-only paginated search against Knowvia's internal PostgreSQL `papers` table.
 */
export async function searchInternalPapers(
  query: ParsedUnifiedPaperSearchQuery,
  dbOverride?: InternalPaperSearchDb,
): Promise<InternalPaperSearchResult> {
  const db =
    dbOverride ?? (getPrismaClient() as unknown as InternalPaperSearchDb);

  const where = buildInternalWhereClause(query);
  const orderBy = buildInternalOrderBy(query.sort);
  const skip = (query.page - 1) * query.perPage;

  const [items, totalCount] = await Promise.all([
    db.paper.findMany({
      where,
      orderBy,
      skip,
      take: query.perPage,
      include: INTERNAL_PAPER_INCLUDE,
    }),
    db.paper.count({ where }),
  ]);

  return {
    items,
    totalCount,
    hasNextPage: skip + items.length < totalCount,
  };
}

/**
 * Read-only batch lookup of canonical internal papers matching external search results.
 *
 * Splits exact identifier matching (canonical DOI and `(provider, externalId)`) from
 * heuristic title/publicationYear matching into separate queries so broad year-based
 * rows under `take: 50` can never crowd out exact canonical matches on larger catalogs.
 */
export async function findReconciliationCandidatesForExternalItems(
  externalItems: ReadonlyArray<NormalizedPaperMetadata>,
  dbOverride?: InternalPaperSearchDb,
): Promise<InternalSearchPaperRow[]> {
  if (externalItems.length === 0) {
    return [];
  }

  const db =
    dbOverride ?? (getPrismaClient() as unknown as InternalPaperSearchDb);

  const dois = Array.from(
    new Set(
      externalItems
        .map((item) => normalizeDoi(item.doi))
        .filter((doi): doi is string => doi !== null),
    ),
  );

  const externalPairs = externalItems.map((item) => ({
    provider: item.provider as PaperProvider,
    externalId: item.externalId,
  }));

  const exactOrClauses: Prisma.PaperWhereInput[] = [];
  if (dois.length > 0) {
    exactOrClauses.push({ doi: { in: dois } });
  }
  if (externalPairs.length > 0) {
    exactOrClauses.push({
      externalIds: {
        some: {
          OR: externalPairs.map((pair) => ({
            provider: pair.provider,
            externalId: pair.externalId,
          })),
        },
      },
    });
  }

  const exactRows =
    exactOrClauses.length > 0
      ? await db.paper.findMany({
          where: { OR: exactOrClauses },
          take: Math.max(50, externalItems.length * 4),
          include: INTERNAL_PAPER_INCLUDE,
        })
      : [];

  const exactIds = Array.from(new Set(exactRows.map((row) => row.id)));

  const distinctTitles = Array.from(
    new Set(
      externalItems
        .map((item) => item.title.trim())
        .filter((title) => title.length > 0),
    ),
  ).slice(0, 25);

  const years = Array.from(
    new Set(
      externalItems
        .map((item) => item.publicationYear)
        .filter((year): year is number => year !== null),
    ),
  );

  const heuristicOrClauses: Prisma.PaperWhereInput[] = [];
  for (const title of distinctTitles) {
    heuristicOrClauses.push({
      title: { equals: title, mode: "insensitive" },
    });
  }
  if (years.length > 0) {
    heuristicOrClauses.push({ publicationYear: { in: years } });
  }

  let heuristicRows: InternalSearchPaperRow[] = [];
  if (heuristicOrClauses.length > 0) {
    const heuristicWhere: Prisma.PaperWhereInput =
      exactIds.length > 0
        ? {
            AND: [
              { OR: heuristicOrClauses },
              { id: { notIn: exactIds } },
            ],
          }
        : { OR: heuristicOrClauses };

    heuristicRows = await db.paper.findMany({
      where: heuristicWhere,
      orderBy: [{ isCurated: "desc" }, { id: "asc" }],
      take: 50,
      include: INTERNAL_PAPER_INCLUDE,
    });
  }

  const deduped = new Map<string, InternalSearchPaperRow>();
  for (const row of exactRows) {
    deduped.set(row.id, row);
  }
  for (const row of heuristicRows) {
    if (!deduped.has(row.id)) {
      deduped.set(row.id, row);
    }
  }

  return Array.from(deduped.values());
}
