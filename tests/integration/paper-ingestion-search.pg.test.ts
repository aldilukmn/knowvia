import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PaperIdentityDb } from "@/infrastructure/database/paper-identity.repository";
import { normalizeLocalDatabaseUrl } from "@/infrastructure/database/prisma";
import type { ResearchProviderAdapter } from "@/infrastructure/providers/provider.interface";
import type { NormalizedPaperMetadata } from "@/infrastructure/providers/provider.types";
import {
  findReconciliationCandidatesForExternalItems,
  getPapersByTopicSlug,
  getPublicPaperDetailById,
  getRelatedPapersByPaperId,
  parseUnifiedSearchParams,
  resolveAndIngestExternalPaper,
  searchUnifiedPapers,
  type InternalPaperSearchDb,
  type PaperReadDb,
} from "@/lib/research";

function loadLocalEnv(): void {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!process.env.DATABASE_URL && fs.existsSync(envPath)) {
    process.loadEnvFile(envPath);
  }
}

loadLocalEnv();

const RUN_ID = randomUUID().replace(/-/g, "").slice(0, 8);
const RUN_TAG = `p23_${RUN_ID}`;

const SEED_PAPER_IDS = [
  "50000000-0000-4000-8000-000000000001",
  "50000000-0000-4000-8000-000000000002",
  "50000000-0000-4000-8000-000000000003",
] as const;

function makeExternalMetadata(
  overrides: Partial<NormalizedPaperMetadata> & { externalId: string },
): NormalizedPaperMetadata {
  return {
    provider: "OPENALEX",
    doi: `10.9999/knowvia-p23-${RUN_ID}-${overrides.externalId.toLowerCase()}`,
    title: `Phase 2.3 Integration Paper ${RUN_ID} ${overrides.externalId}`,
    subtitle: null,
    abstract: `Integration abstract ${RUN_ID}`,
    publicationYear: 2026,
    publicationDate: "2026-03-01",
    publisher: null,
    journalName: null,
    volume: null,
    issue: null,
    pageRange: null,
    paperType: "article",
    language: "en",
    authors: [
      {
        name: `Author ${RUN_TAG}`,
        normalizedName: `author ${RUN_TAG}`,
        authorOrder: 1,
        isCorresponding: true,
        orcid: null,
        externalId: null,
        affiliations: ["Knowvia Lab"],
      },
    ],
    citationCount: 0,
    openAccess: {
      isOpenAccess: null,
      status: null,
      oaUrl: null,
      license: null,
    },
    landingPageUrl: `https://example.org/${RUN_ID}/${overrides.externalId}`,
    pdfUrl: null,
    sourceUrl: `https://openalex.org/${overrides.externalId}`,
    provenance: {
      provider: overrides.provider ?? "OPENALEX",
      retrievedAt: "2026-12-15T12:00:00.000Z",
      externalId: overrides.externalId,
      sourceUrl: `https://openalex.org/${overrides.externalId}`,
      fieldsProvided: ["externalId", "title"],
    },
    ...overrides,
    externalId: overrides.externalId,
  };
}

describe("Phase 2.3: Federated Search, Reconciliation & Detail-Triggered Ingestion (PostgreSQL 16)", () => {
  let prisma: PrismaClient;
  let dbConnected = false;
  const createdPaperIds = new Set<string>();
  const createdAuthorIds = new Set<string>();

  async function assertSeedIntact() {
    const seedRows = await prisma.paper.findMany({
      where: { id: { in: [...SEED_PAPER_IDS] } },
      orderBy: { id: "asc" },
      select: {
        id: true,
        citationCount: true,
        openAccess: true,
        isCurated: true,
      },
    });
    expect(seedRows).toEqual([
      { id: SEED_PAPER_IDS[0], citationCount: 42, openAccess: true, isCurated: true },
      { id: SEED_PAPER_IDS[1], citationCount: 29, openAccess: true, isCurated: true },
      { id: SEED_PAPER_IDS[2], citationCount: 7, openAccess: false, isCurated: true },
    ]);
  }

  beforeAll(async () => {
    const rawUrl = process.env.DATABASE_URL;
    if (!rawUrl) {
      throw new Error("DATABASE_URL is required for PostgreSQL integration tests.");
    }
    prisma = new PrismaClient({
      datasourceUrl: normalizeLocalDatabaseUrl(rawUrl),
    });
    await prisma.$connect();
    dbConnected = true;
    await assertSeedIntact();
  });

  afterAll(async () => {
    if (!prisma) return;
    if (!dbConnected) {
      await prisma.$disconnect();
      return;
    }

    await prisma.paper.deleteMany({
      where: {
        OR: [
          ...(createdPaperIds.size > 0 ? [{ id: { in: Array.from(createdPaperIds) } }] : []),
          { doi: { startsWith: `10.9999/knowvia-p23-${RUN_ID}` } },
          { title: { contains: RUN_ID } },
          { externalIds: { some: { externalId: { contains: RUN_ID } } } },
        ],
      },
    });

    await prisma.author.deleteMany({
      where: {
        OR: [
          ...(createdAuthorIds.size > 0 ? [{ id: { in: Array.from(createdAuthorIds) } }] : []),
          { normalizedName: { contains: RUN_TAG } },
        ],
      },
    });

    await assertSeedIntact();
    await prisma.$disconnect();
  });

  it("reconciles live PostgreSQL internal papers with mock OpenAlex results without persisting external hits", async () => {
    const extNew = makeExternalMetadata({
      externalId: `W-${RUN_ID}-SEARCH-ONLY`,
      doi: `10.9999/knowvia-p23-${RUN_ID}-search-only`,
      title: `Search Non-Persistence Paper ${RUN_ID}`,
    });
    const extDuplicateOfSeed = makeExternalMetadata({
      externalId: `W-${RUN_ID}-SEED-DUP`,
      doi: "10.5555/knowvia.sample.2026.001",
      title: "Duplicate Seed Mirror",
    });

    const mockProvider: ResearchProviderAdapter = {
      provider: "OPENALEX",
      role: "PRIMARY_DISCOVERY",
      displayName: "OpenAlex",
      searchPapers: async () => ({
        provider: "OPENALEX",
        query: "retrieval",
        items: [extDuplicateOfSeed, extNew],
        pagination: {
          page: 1,
          perPage: 10,
          totalCount: 2,
          hasNextPage: false,
        },
        retrievedAt: "2026-12-15T12:00:00.000Z",
      }),
      fetchPaperByExternalId: async () => null,
    };

    const totalPapersBefore = await prisma.paper.count();
    const res = await searchUnifiedPapers(
      parseUnifiedSearchParams({ q: "retrieval", page: "1", perPage: "10" }),
      {
        db: prisma as unknown as InternalPaperSearchDb,
        primaryProvider: mockProvider,
      },
    );
    const totalPapersAfter = await prisma.paper.count();

    expect(totalPapersAfter).toBe(totalPapersBefore);
    expect(res.deduplicatedCount).toBe(1);
    expect(
      res.items.filter((i) => i.paperId === SEED_PAPER_IDS[0]),
    ).toHaveLength(1);
    expect(
      res.items.some((i) => i.externalRef?.externalId === extNew.externalId && i.sourceStatus === "EXTERNAL"),
    ).toBe(true);
    expect(
      await prisma.paper.findUnique({
        where: { doi: `10.9999/knowvia-p23-${RUN_ID}-search-only` },
      }),
    ).toBeNull();
  });

  it("ingests external detail into PostgreSQL with selective enrichment, reuses on reopen, and stays concurrency-safe", async () => {
    const extId = `W-${RUN_ID}-INGEST-1`;
    const doi = `10.9999/knowvia-p23-${RUN_ID}-ingest-1`;

    const primaryMock: ResearchProviderAdapter = {
      provider: "OPENALEX",
      role: "PRIMARY_DISCOVERY",
      displayName: "OpenAlex",
      searchPapers: async () => {
        throw new Error("Unused");
      },
      fetchPaperByExternalId: async (id) =>
        id === extId
          ? makeExternalMetadata({
              externalId: extId,
              doi,
              title: `Ingested Detail Paper ${RUN_ID}`,
              citationCount: 0,
              openAccess: {
                isOpenAccess: null,
                status: null,
                oaUrl: null,
                license: null,
              },
            })
          : null,
    };

    const crossrefMock: ResearchProviderAdapter = {
      provider: "CROSSREF",
      role: "DOI_ENRICHMENT",
      displayName: "Crossref",
      searchPapers: async () => {
        throw new Error("Unused");
      },
      fetchPaperByExternalId: async () =>
        makeExternalMetadata({
          provider: "CROSSREF",
          externalId: doi,
          doi,
          title: `Ingested Detail Paper ${RUN_ID}`,
          publisher: "Crossref Enriched Press",
          journalName: "Crossref Enriched Journal",
          citationCount: null,
          openAccess: {
            isOpenAccess: null,
            status: null,
            oaUrl: null,
            license: null,
          },
          provenance: {
            provider: "CROSSREF",
            retrievedAt: "2026-12-15T12:05:00.000Z",
            externalId: doi,
            sourceUrl: `https://api.crossref.org/works/${doi}`,
            fieldsProvided: ["externalId", "title", "doi", "publisher", "journalName"],
          },
        }),
    };

    const unpaywallMock = {
      provider: "UNPAYWALL" as const,
      hasConfiguredEmail: () => true,
      fetchPaperByExternalId: async () =>
        makeExternalMetadata({
          provider: "UNPAYWALL",
          externalId: doi,
          doi,
          title: `Ingested Detail Paper ${RUN_ID}`,
          openAccess: {
            isOpenAccess: false,
            status: "closed",
            oaUrl: null,
            license: null,
          },
          provenance: {
            provider: "UNPAYWALL",
            retrievedAt: "2026-12-15T12:06:00.000Z",
            externalId: doi,
            sourceUrl: `https://api.unpaywall.org/v2/${doi}`,
            fieldsProvided: ["externalId", "title", "doi", "openAccess"],
          },
        }),
    };

    // Concurrent detail-triggered ingestion calls
    const [resA, resB] = await Promise.all([
      resolveAndIngestExternalPaper("OPENALEX", extId, {
        db: prisma as unknown as PaperIdentityDb,
        primaryProvider: primaryMock,
        crossrefProvider: crossrefMock,
        enrichmentDeps: {
          readDb: prisma as never,
          repoDb: prisma as unknown as PaperIdentityDb,
          crossrefProvider: crossrefMock,
          unpaywallProvider: unpaywallMock,
        },
      }),
      resolveAndIngestExternalPaper("OPENALEX", extId, {
        db: prisma as unknown as PaperIdentityDb,
        primaryProvider: primaryMock,
        crossrefProvider: crossrefMock,
        enrichmentDeps: {
          readDb: prisma as never,
          repoDb: prisma as unknown as PaperIdentityDb,
          crossrefProvider: crossrefMock,
          unpaywallProvider: unpaywallMock,
        },
      }),
    ]);

    expect(resA.status).toBe("READY");
    expect(resB.status).toBe("READY");
    expect(resB.paperId).toBe(resA.paperId);
    createdPaperIds.add(resA.paperId!);

    // Reopen reuses immediately without calling provider again
    let fetchedAgain = false;
    const reopen = await resolveAndIngestExternalPaper("OPENALEX", extId, {
      db: prisma as unknown as PaperIdentityDb,
      primaryProvider: {
        ...primaryMock,
        fetchPaperByExternalId: async () => {
          fetchedAgain = true;
          return null;
        },
      },
    });
    expect(reopen).toMatchObject({
      status: "READY",
      action: "REUSED",
      paperId: resA.paperId,
    });
    expect(fetchedAgain).toBe(false);

    // Public detail read reflects enriched publisher, journal, citationCount: 0, openAccess: false, and provenance
    const detail = await getPublicPaperDetailById(resA.paperId!, {
      db: prisma as unknown as PaperReadDb,
    });
    expect(detail?.publisher).toBe("Crossref Enriched Press");
    expect(detail?.journalName).toBe("Crossref Enriched Journal");
    expect(detail?.citationCount).toBe(0);
    expect(detail?.openAccess).toBe(false);
    expect(detail?.provenance?.version).toBe(1);
    expect(detail?.externalSources.length).toBeGreaterThanOrEqual(2);
  });

  it("refuses auto-creation on AMBIGUOUS external detail and respects curated protection", async () => {
    const curatedPaper = await prisma.paper.create({
      data: {
        doi: null,
        title: `Ambiguous Curated Anchor ${RUN_ID}`,
        abstract: `Curated anchor abstract ${RUN_ID}`,
        publicationYear: 2025,
        citationCount: 17,
        openAccess: true,
        isCurated: true,
        metadataProvenance: Prisma.DbNull,
      },
    });
    createdPaperIds.add(curatedPaper.id);

    const ambigExtId = `W-${RUN_ID}-AMBIG`;
    const ambigRes = await resolveAndIngestExternalPaper("OPENALEX", ambigExtId, {
      db: prisma as unknown as PaperIdentityDb,
      primaryProvider: {
        provider: "OPENALEX",
        role: "PRIMARY_DISCOVERY",
        displayName: "OpenAlex",
        searchPapers: async () => {
          throw new Error("Unused");
        },
        fetchPaperByExternalId: async () =>
          makeExternalMetadata({
            externalId: ambigExtId,
            doi: null,
            title: `Ambiguous Curated Anchor ${RUN_ID}`,
            publicationYear: null,
            publicationDate: null,
          }),
      },
      skipSelectiveEnrichment: true,
    });

    expect(ambigRes.status).toBe("AMBIGUOUS");
    expect(ambigRes.paperId).toBeNull();
    expect(
      await prisma.paperExternalId.findUnique({
        where: {
          provider_externalId: {
            provider: "OPENALEX",
            externalId: ambigExtId,
          },
        },
      }),
    ).toBeNull();

    // Public read & topic read sanity against real seed data
    const related = await getRelatedPapersByPaperId(SEED_PAPER_IDS[0], {
      db: prisma as unknown as PaperReadDb,
    });
    expect(Array.isArray(related)).toBe(true);

    const topicPapers = await getPapersByTopicSlug(
      "cognitive-science-learning",
      { page: 1, perPage: 10 },
      { db: prisma as unknown as PaperReadDb },
    );
    expect(topicPapers?.topic.slug).toBe("cognitive-science-learning");
    expect(topicPapers?.items.length).toBeGreaterThanOrEqual(1);
  });

  it("preserves exact DOI and externalId reconciliation matches in PostgreSQL 16 even when >50 other papers share the same publicationYear", async () => {
    const crowdedYear = 2024;
    const bulkRows = Array.from({ length: 55 }, (_, index) => ({
      doi: `10.9999/knowvia-p23-${RUN_ID}-crowd-${index + 1}`,
      title: `Crowded Year Synthetic Paper ${RUN_ID} #${index + 1}`,
      abstract: `Synthetic noise paper ${RUN_ID}`,
      publicationYear: crowdedYear,
      citationCount: index,
      openAccess: false,
      isCurated: false,
      metadataProvenance: Prisma.DbNull,
    }));

    await prisma.paper.createMany({ data: bulkRows });

    const exactDoiPaper = await prisma.paper.create({
      data: {
        doi: `10.9999/knowvia-p23-${RUN_ID}-exact-doi`,
        title: `Exact DOI Target ${RUN_ID}`,
        publicationYear: crowdedYear,
        citationCount: 1,
        openAccess: true,
        isCurated: false,
        metadataProvenance: Prisma.DbNull,
      },
    });
    createdPaperIds.add(exactDoiPaper.id);

    const exactExtIdPaper = await prisma.paper.create({
      data: {
        doi: null,
        title: `Exact ExternalId Target ${RUN_ID}`,
        publicationYear: crowdedYear,
        citationCount: 2,
        openAccess: null,
        isCurated: false,
        metadataProvenance: Prisma.DbNull,
        externalIds: {
          create: {
            provider: "OPENALEX",
            externalId: `W-${RUN_ID}-CROWD-EXACT-EXT`,
            sourceUrl: `https://openalex.org/W-${RUN_ID}-CROWD-EXACT-EXT`,
          },
        },
      },
    });
    createdPaperIds.add(exactExtIdPaper.id);

    const candidates = await findReconciliationCandidatesForExternalItems(
      [
        makeExternalMetadata({
          externalId: `W-${RUN_ID}-DIFFERENT-ID`,
          doi: `10.9999/knowvia-p23-${RUN_ID}-exact-doi`,
          title: "Completely Different Incoming Title",
          publicationYear: crowdedYear,
          publicationDate: "2024-06-01",
        }),
        makeExternalMetadata({
          externalId: `W-${RUN_ID}-CROWD-EXACT-EXT`,
          doi: null,
          title: "Another Incoming Variant Title",
          publicationYear: crowdedYear,
          publicationDate: "2024-06-02",
        }),
      ],
      prisma as unknown as InternalPaperSearchDb,
    );

    const candidateIds = new Set(candidates.map((row) => row.id));
    expect(candidateIds.has(exactDoiPaper.id)).toBe(true);
    expect(candidateIds.has(exactExtIdPaper.id)).toBe(true);
    expect(candidates.length).toBeLessThanOrEqual(52);
  });
});
