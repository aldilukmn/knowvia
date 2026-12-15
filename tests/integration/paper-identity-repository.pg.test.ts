import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  attachProviderExternalId,
  persistNormalizedPaper,
  type PaperIdentityDb,
  type PaperIdentityTx,
} from "@/infrastructure/database/paper-identity.repository";
import { normalizeLocalDatabaseUrl } from "@/infrastructure/database/prisma";
import type { NormalizedPaperMetadata } from "@/infrastructure/providers";
import { parsePaperProvenance } from "@/lib/research/metadata";

function loadLocalEnv(): void {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!process.env.DATABASE_URL && fs.existsSync(envPath)) {
    process.loadEnvFile(envPath);
  }
}

loadLocalEnv();

const RUN_ID = randomUUID().replace(/-/g, "").slice(0, 8);
const RUN_TAG = `pgtest_${RUN_ID}`;

function buildValidOrcid(seedNum: number): string {
  const suffix11 = String(seedNum).padStart(11, "0").slice(-11);
  const base15 = `0009${suffix11}`;
  let total = 0;
  for (let i = 0; i < 15; i += 1) {
    total = (total + Number.parseInt(base15[i]!, 10)) * 2;
  }
  const remainder = total % 11;
  const checkVal = (12 - remainder) % 11;
  const checkChar = checkVal === 10 ? "X" : String(checkVal);
  const full16 = `${base15}${checkChar}`;
  return `${full16.slice(0, 4)}-${full16.slice(4, 8)}-${full16.slice(8, 12)}-${full16.slice(12, 16)}`;
}

function makeTestPaper(
  overrides: Partial<NormalizedPaperMetadata> & { suffix: string },
): NormalizedPaperMetadata {
  const { suffix, ...rest } = overrides;
  return {
    provider: "OPENALEX",
    externalId: `W-${RUN_ID}-${suffix}`,
    doi: `10.9999/knowvia-${RUN_ID}-${suffix}`,
    title: `PostgreSQL Integration Study ${RUN_ID} ${suffix}`,
    subtitle: null,
    abstract: `Abstract for ${RUN_ID} ${suffix}`,
    publicationYear: 2025,
    publicationDate: "2025-06-15",
    publisher: "Knowvia Test Press",
    journalName: "Journal of Integration Verification",
    volume: null,
    issue: null,
    pageRange: null,
    paperType: "article",
    language: "en",
    authors: [],
    citationCount: null,
    openAccess: {
      isOpenAccess: null,
      status: null,
      oaUrl: null,
      license: null,
    },
    landingPageUrl: `https://example.org/${RUN_ID}/${suffix}`,
    pdfUrl: null,
    sourceUrl: `https://openalex.org/W-${RUN_ID}-${suffix}`,
    provenance: {
      provider: rest.provider ?? "OPENALEX",
      retrievedAt: "2026-12-15T12:00:00.000Z",
      externalId: rest.externalId ?? `W-${RUN_ID}-${suffix}`,
      sourceUrl:
        rest.sourceUrl ?? `https://openalex.org/W-${RUN_ID}-${suffix}`,
      fieldsProvided: ["externalId", "title"],
    },
    ...rest,
  };
}

const SEED_PAPER_IDS = [
  "50000000-0000-4000-8000-000000000001",
  "50000000-0000-4000-8000-000000000002",
  "50000000-0000-4000-8000-000000000003",
] as const;

describe("Phase 2.2: PostgreSQL 16 Repository Integration Verification", () => {
  let prisma: PrismaClient;
  let dbConnected = false;
  let repoDb: PaperIdentityDb;
  const createdPaperIds = new Set<string>();
  const createdAuthorIds = new Set<string>();

  async function assertSeedPapersIntact() {
    const seedRows = await prisma.paper.findMany({
      where: { id: { in: [...SEED_PAPER_IDS] } },
      orderBy: { id: "asc" },
      select: {
        id: true,
        citationCount: true,
        openAccess: true,
        isCurated: true,
        metadataProvenance: true,
      },
    });
    expect(seedRows).toEqual([
      {
        id: SEED_PAPER_IDS[0],
        citationCount: 42,
        openAccess: true,
        isCurated: true,
        metadataProvenance: null,
      },
      {
        id: SEED_PAPER_IDS[1],
        citationCount: 29,
        openAccess: true,
        isCurated: true,
        metadataProvenance: null,
      },
      {
        id: SEED_PAPER_IDS[2],
        citationCount: 7,
        openAccess: false,
        isCurated: true,
        metadataProvenance: null,
      },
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
    repoDb = prisma as unknown as PaperIdentityDb;
    await assertSeedPapersIntact();
  });

  afterAll(async () => {
    if (!prisma) {
      return;
    }

    if (!dbConnected) {
      await prisma.$disconnect();
      return;
    }

    const trackedPapers = Array.from(createdPaperIds);
    await prisma.paper.deleteMany({
      where: {
        OR: [
          ...(trackedPapers.length > 0 ? [{ id: { in: trackedPapers } }] : []),
          { doi: { startsWith: `10.9999/knowvia-${RUN_ID}` } },
          { title: { contains: RUN_ID } },
          {
            externalIds: {
              some: { externalId: { contains: RUN_ID } },
            },
          },
        ],
      },
    });

    const trackedAuthors = Array.from(createdAuthorIds);
    await prisma.author.deleteMany({
      where: {
        OR: [
          ...(trackedAuthors.length > 0
            ? [{ id: { in: trackedAuthors } }]
            : []),
          { normalizedName: { contains: RUN_TAG } },
        ],
      },
    });

    await assertSeedPapersIntact();
    await prisma.$disconnect();
  });

  it("persists and resolves papers across DOI, (provider, externalId), and conservative bibliographic match while blocking AMBIGUOUS writes", async () => {
    const sharedOrcid = buildValidOrcid(101);
    const created = await persistNormalizedPaper(
      makeTestPaper({
        suffix: "res-1",
        title: `Deterministic Identity Study ${RUN_ID}`,
        doi: `10.9999/knowvia-${RUN_ID}-res-1`,
        citationCount: null,
        openAccess: { isOpenAccess: null, status: null, oaUrl: null, license: null },
        authors: [
          {
            name: `Dr. Siti ${RUN_TAG} Rahma`,
            normalizedName: `dr. siti ${RUN_TAG} rahma`,
            authorOrder: 1,
            isCorresponding: true,
            orcid: sharedOrcid,
            externalId: null,
            affiliations: ["Universitas Indonesia"],
          },
        ],
      }),
      { db: repoDb },
    );

    expect(created.action).toBe("CREATED");
    expect(created.paperId).toBeTruthy();
    createdPaperIds.add(created.paperId!);

    // Priority 1: Case-normalized DOI match from Crossref attaches second externalId
    const byDoi = await persistNormalizedPaper(
      makeTestPaper({
        suffix: "res-1-cr",
        provider: "CROSSREF",
        externalId: `CR-${RUN_ID}-res-1`,
        doi: `https://DOI.ORG/10.9999/KNOWVIA-${RUN_ID.toUpperCase()}-RES-1`,
        title: `Deterministic Identity Study ${RUN_ID}`,
        publisher: "Crossref Authoritative Press",
        provenance: {
          provider: "CROSSREF",
          retrievedAt: "2026-12-15T12:10:00.000Z",
          externalId: `CR-${RUN_ID}-res-1`,
          sourceUrl: `https://api.crossref.org/works/10.9999/knowvia-${RUN_ID}-res-1`,
          fieldsProvided: ["externalId", "title", "doi", "publisher"],
        },
      }),
      { db: repoDb },
    );

    expect(byDoi.action).toBe("MERGED");
    expect(byDoi.paperId).toBe(created.paperId);
    expect(byDoi.resolution).toMatchObject({ status: "MATCHED", strategy: "DOI" });
    expect(byDoi.attachedExternalId).toBe(true);

    // Priority 2: (provider, externalId) match when DOI is omitted
    const byExtId = await persistNormalizedPaper(
      makeTestPaper({
        suffix: "res-1",
        provider: "OPENALEX",
        externalId: `W-${RUN_ID}-res-1`,
        doi: null,
        title: `Deterministic Identity Study ${RUN_ID}`,
        citationCount: 11,
        provenance: {
          provider: "OPENALEX",
          retrievedAt: "2026-12-15T12:20:00.000Z",
          externalId: `W-${RUN_ID}-res-1`,
          sourceUrl: `https://openalex.org/W-${RUN_ID}-res-1`,
          fieldsProvided: ["externalId", "title", "citationCount"],
        },
      }),
      { db: repoDb },
    );

    expect(byExtId.action).toBe("MERGED");
    expect(byExtId.paperId).toBe(created.paperId);
    expect(byExtId.resolution).toMatchObject({
      status: "MATCHED",
      strategy: "PROVIDER_EXTERNAL_ID",
    });

    // Priority 3: Conservative bibliographic match (exact normalized title + year + ORCID)
    const byBib = await persistNormalizedPaper(
      makeTestPaper({
        suffix: "res-1-s2",
        provider: "SEMANTIC_SCHOLAR",
        externalId: `S2-${RUN_ID}-res-1`,
        doi: null,
        title: `Deterministic Identity Study ${RUN_ID}!`,
        publicationYear: 2025,
        authors: [
          {
            name: `Siti ${RUN_TAG} Rahma`,
            normalizedName: `siti ${RUN_TAG} rahma`,
            authorOrder: 1,
            isCorresponding: false,
            orcid: sharedOrcid,
            externalId: null,
            affiliations: [],
          },
        ],
        provenance: {
          provider: "SEMANTIC_SCHOLAR",
          retrievedAt: "2026-12-15T12:30:00.000Z",
          externalId: `S2-${RUN_ID}-res-1`,
          sourceUrl: `https://api.semanticscholar.org/${RUN_ID}`,
          fieldsProvided: ["externalId", "title"],
        },
      }),
      { db: repoDb },
    );

    expect(byBib.action).toBe("MERGED");
    expect(byBib.paperId).toBe(created.paperId);
    expect(byBib.resolution).toMatchObject({
      status: "MATCHED",
      strategy: "CONSERVATIVE_BIBLIOGRAPHIC",
    });

    // AMBIGUOUS (title only without year) performs zero DB writes
    const countBefore = await prisma.paper.count({
      where: { title: { contains: RUN_ID } },
    });
    const extCountBefore = await prisma.paperExternalId.count({
      where: { paperId: created.paperId! },
    });

    const ambiguous = await persistNormalizedPaper(
      makeTestPaper({
        suffix: "res-ambig",
        provider: "PUBMED",
        externalId: `PM-${RUN_ID}-ambig`,
        doi: null,
        title: `Deterministic Identity Study ${RUN_ID}`,
        publicationYear: null,
        publicationDate: null,
        provenance: {
          provider: "PUBMED",
          retrievedAt: "2026-12-15T12:40:00.000Z",
          externalId: `PM-${RUN_ID}-ambig`,
          sourceUrl: null,
          fieldsProvided: ["externalId", "title"],
        },
      }),
      { db: repoDb },
    );

    expect(ambiguous.action).toBe("AMBIGUOUS");
    expect(ambiguous.paperId).toBeNull();
    expect(
      await prisma.paper.count({ where: { title: { contains: RUN_ID } } }),
    ).toBe(countBefore);
    expect(
      await prisma.paperExternalId.count({ where: { paperId: created.paperId! } }),
    ).toBe(extCountBefore);
  });

  it("enforces unique (provider, externalId) constraint and rejects cross-paper reassignment", async () => {
    const paperA = await persistNormalizedPaper(
      makeTestPaper({
        suffix: "uniq-a",
        title: `Unique Ext Check A ${RUN_ID}`,
      }),
      { db: repoDb },
    );
    const paperB = await persistNormalizedPaper(
      makeTestPaper({
        suffix: "uniq-b",
        title: `Unique Ext Check B ${RUN_ID}`,
      }),
      { db: repoDb },
    );

    createdPaperIds.add(paperA.paperId!);
    createdPaperIds.add(paperB.paperId!);

    // Repository guard throws AppError CONFLICT without moving ownership
    await expect(
      attachProviderExternalId(repoDb, {
        paperId: paperB.paperId!,
        provider: "OPENALEX",
        externalId: `W-${RUN_ID}-uniq-a`,
        sourceUrl: null,
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    // Raw PostgreSQL unique index enforces @@unique([provider, externalId]) -> P2002
    await expect(
      prisma.paperExternalId.create({
        data: {
          paperId: paperB.paperId!,
          provider: "OPENALEX",
          externalId: `W-${RUN_ID}-uniq-a`,
          sourceUrl: null,
        },
      }),
    ).rejects.toMatchObject({ code: "P2002" });

    const ownerLink = await prisma.paperExternalId.findUnique({
      where: {
        provider_externalId: {
          provider: "OPENALEX",
          externalId: `W-${RUN_ID}-uniq-a`,
        },
      },
    });
    expect(ownerLink?.paperId).toBe(paperA.paperId);
  });

  it("recovers safely under real PostgreSQL concurrent P2002 duplicate persistence (with and without DOI)", async () => {
    const sharedDoi = `10.9999/knowvia-${RUN_ID}-race-doi`;
    const doiTitle = `Concurrent DOI Race Study ${RUN_ID}`;

    const [doiResA, doiResB] = await Promise.all([
      persistNormalizedPaper(
        makeTestPaper({
          suffix: "race-doi-a",
          provider: "OPENALEX",
          externalId: `W-${RUN_ID}-race-doi`,
          doi: sharedDoi,
          title: doiTitle,
          abstract: `Concurrent DOI abstract ${RUN_ID}`,
          citationCount: null,
        }),
        { db: repoDb },
      ),
      persistNormalizedPaper(
        makeTestPaper({
          suffix: "race-doi-b",
          provider: "OPENALEX",
          externalId: `W-${RUN_ID}-race-doi`,
          doi: sharedDoi,
          title: doiTitle,
          abstract: null,
          citationCount: 19,
        }),
        { db: repoDb },
      ),
    ]);

    expect(doiResA.paperId).toBeTruthy();
    expect(doiResB.paperId).toBe(doiResA.paperId);
    createdPaperIds.add(doiResA.paperId!);

    const doiPapers = await prisma.paper.findMany({
      where: { doi: sharedDoi },
      include: { externalIds: true },
    });
    expect(doiPapers).toHaveLength(1);
    expect(doiPapers[0]?.citationCount).toBe(19);
    expect(doiPapers[0]?.abstract).toBe(`Concurrent DOI abstract ${RUN_ID}`);
    expect(doiPapers[0]?.externalIds).toHaveLength(1);

    // Concurrent race without DOI sharing (OPENALEX, externalId) -> second tx hits P2002 on PaperExternalId and recovers
    const sharedExtId = `W-${RUN_ID}-race-ext`;
    const extTitle = `Concurrent ExternalId Race Study ${RUN_ID}`;

    const [extResA, extResB] = await Promise.all([
      persistNormalizedPaper(
        makeTestPaper({
          suffix: "race-ext-a",
          provider: "OPENALEX",
          externalId: sharedExtId,
          doi: null,
          title: extTitle,
          abstract: `Concurrent Ext abstract ${RUN_ID}`,
          openAccess: { isOpenAccess: null, status: null, oaUrl: null, license: null },
        }),
        { db: repoDb },
      ),
      persistNormalizedPaper(
        makeTestPaper({
          suffix: "race-ext-b",
          provider: "OPENALEX",
          externalId: sharedExtId,
          doi: null,
          title: extTitle,
          abstract: null,
          openAccess: {
            isOpenAccess: false,
            status: "closed",
            oaUrl: null,
            license: null,
          },
        }),
        { db: repoDb },
      ),
    ]);

    expect(extResA.paperId).toBeTruthy();
    expect(extResB.paperId).toBe(extResA.paperId);
    createdPaperIds.add(extResA.paperId!);

    const extPapers = await prisma.paper.findMany({
      where: { title: extTitle },
      include: { externalIds: true },
    });
    expect(extPapers).toHaveLength(1);
    expect(extPapers[0]?.abstract).toBe(`Concurrent Ext abstract ${RUN_ID}`);
    expect(extPapers[0]?.openAccess).toBe(false);
    expect(extPapers[0]?.externalIds).toHaveLength(1);
  });

  it("rolls back real PostgreSQL writes atomically when a mid-transaction error occurs", async () => {
    const rollbackDoi = `10.9999/knowvia-${RUN_ID}-rollback`;
    const rollbackExt = `W-${RUN_ID}-rollback`;
    const failingAuthorName = `Rollback ${RUN_TAG} Author`;

    const failingTxDb: PaperIdentityDb = {
      ...(prisma as unknown as PaperIdentityTx),
      $transaction: async <T>(fn: (tx: PaperIdentityTx) => Promise<T>) => {
        return prisma.$transaction(async (realTx) => {
          const baseTx = realTx as unknown as PaperIdentityTx;
          const wrappedTx: PaperIdentityTx = {
            paper: baseTx.paper,
            paperExternalId: baseTx.paperExternalId,
            author: baseTx.author,
            paperAuthor: {
              upsert: async () => {
                throw new Error("Simulated PostgreSQL mid-transaction author failure");
              },
              deleteMany: baseTx.paperAuthor.deleteMany,
            },
            $queryRaw: realTx.$queryRaw.bind(realTx) as PaperIdentityTx["$queryRaw"],
          };
          return fn(wrappedTx);
        });
      },
    };

    await expect(
      persistNormalizedPaper(
        makeTestPaper({
          suffix: "rollback",
          externalId: rollbackExt,
          doi: rollbackDoi,
          title: `Rollback Atomicity Verification ${RUN_ID}`,
          authors: [
            {
              name: failingAuthorName,
              normalizedName: failingAuthorName.toLowerCase(),
              authorOrder: 1,
              isCorresponding: false,
              orcid: null,
              externalId: null,
              affiliations: [],
            },
          ],
        }),
        { db: failingTxDb },
      ),
    ).rejects.toThrow("Simulated PostgreSQL mid-transaction author failure");

    expect(
      await prisma.paper.findUnique({ where: { doi: rollbackDoi } }),
    ).toBeNull();
    expect(
      await prisma.paperExternalId.findUnique({
        where: {
          provider_externalId: {
            provider: "OPENALEX",
            externalId: rollbackExt,
          },
        },
      }),
    ).toBeNull();
    expect(
      await prisma.author.findFirst({
        where: { normalizedName: failingAuthorName.toLowerCase() },
      }),
    ).toBeNull();
  });

  it("synchronizes PaperAuthor relationships without duplicates and handles higher-priority replacement cleanly", async () => {
    const orcidOne = buildValidOrcid(201);
    const orcidTwo = buildValidOrcid(202);
    const orcidThree = buildValidOrcid(203);

    const created = await persistNormalizedPaper(
      makeTestPaper({
        suffix: "authors-sync",
        title: `Author Synchronization Study ${RUN_ID}`,
        authors: [
          {
            name: `Alpha ${RUN_TAG} Author`,
            normalizedName: `alpha ${RUN_TAG} author`,
            authorOrder: 1,
            isCorresponding: true,
            orcid: orcidOne,
            externalId: null,
            affiliations: ["UI"],
          },
          {
            name: `Alpha ${RUN_TAG} Author`,
            normalizedName: `alpha ${RUN_TAG} author`,
            authorOrder: 2,
            isCorresponding: false,
            orcid: orcidOne,
            externalId: null,
            affiliations: ["UI"],
          },
          {
            name: `Beta ${RUN_TAG} Author`,
            normalizedName: `beta ${RUN_TAG} author`,
            authorOrder: 3,
            isCorresponding: false,
            orcid: orcidTwo,
            externalId: null,
            affiliations: ["ITB"],
          },
        ],
      }),
      { db: repoDb },
    );

    createdPaperIds.add(created.paperId!);

    const initialLinks = await prisma.paperAuthor.findMany({
      where: { paperId: created.paperId! },
      orderBy: { authorOrder: "asc" },
      include: { author: true },
    });
    for (const row of initialLinks) {
      createdAuthorIds.add(row.authorId);
    }

    expect(initialLinks.map((row) => row.author.orcid)).toEqual([
      orcidOne,
      orcidTwo,
    ]);
    expect(initialLinks.map((row) => row.authorOrder)).toEqual([1, 2]);

    // Higher-priority Crossref replaces author list (reordering + replacing Beta with Gamma)
    const replaced = await persistNormalizedPaper(
      makeTestPaper({
        suffix: "authors-sync-cr",
        provider: "CROSSREF",
        externalId: `CR-${RUN_ID}-authors-sync`,
        doi: `10.9999/knowvia-${RUN_ID}-authors-sync`,
        title: `Author Synchronization Study ${RUN_ID}`,
        authors: [
          {
            name: `Gamma ${RUN_TAG} Author`,
            normalizedName: `gamma ${RUN_TAG} author`,
            authorOrder: 1,
            isCorresponding: true,
            orcid: orcidThree,
            externalId: null,
            affiliations: ["UGM"],
          },
          {
            name: `Alpha ${RUN_TAG} Author`,
            normalizedName: `alpha ${RUN_TAG} author`,
            authorOrder: 2,
            isCorresponding: false,
            orcid: orcidOne,
            externalId: null,
            affiliations: ["UI"],
          },
        ],
        provenance: {
          provider: "CROSSREF",
          retrievedAt: "2026-12-15T12:50:00.000Z",
          externalId: `CR-${RUN_ID}-authors-sync`,
          sourceUrl: `https://api.crossref.org/works/10.9999/knowvia-${RUN_ID}-authors-sync`,
          fieldsProvided: ["externalId", "title", "authors"],
        },
      }),
      { db: repoDb },
    );

    expect(replaced.action).toBe("MERGED");
    const updatedLinks = await prisma.paperAuthor.findMany({
      where: { paperId: created.paperId! },
      orderBy: { authorOrder: "asc" },
      include: { author: true },
    });
    for (const row of updatedLinks) {
      createdAuthorIds.add(row.authorId);
    }

    expect(updatedLinks.map((row) => row.author.orcid)).toEqual([
      orcidThree,
      orcidOne,
    ]);
    expect(updatedLinks.map((row) => row.authorOrder)).toEqual([1, 2]);
  });

  it("protects curated records (isCurated === true) in PostgreSQL while attaching externalIds and recording conflicts", async () => {
    const curatedAuthor = await prisma.author.create({
      data: {
        name: `Curated ${RUN_TAG} Author`,
        normalizedName: `curated ${RUN_TAG} author`,
        orcid: buildValidOrcid(301),
        affiliation: "Editorial Board",
      },
    });
    createdAuthorIds.add(curatedAuthor.id);

    const curatedPaper = await prisma.paper.create({
      data: {
        doi: `10.9999/knowvia-${RUN_ID}-curated`,
        title: `Curated Protected Title ${RUN_ID}`,
        abstract: `Curated editorial abstract ${RUN_ID}`,
        publicationYear: 2025,
        publisher: "Editorial Press",
        journalName: "Editorial Journal",
        citationCount: 42,
        openAccess: true,
        isCurated: true,
        metadataProvenance: Prisma.DbNull,
      },
    });
    createdPaperIds.add(curatedPaper.id);

    await prisma.paperAuthor.create({
      data: {
        paperId: curatedPaper.id,
        authorId: curatedAuthor.id,
        authorOrder: 1,
        isCorresponding: true,
      },
    });

    const syncRes = await persistNormalizedPaper(
      makeTestPaper({
        suffix: "curated-cr",
        provider: "CROSSREF",
        externalId: `CR-${RUN_ID}-curated`,
        doi: `10.9999/knowvia-${RUN_ID}-curated`,
        title: `Provider Overwrite Title ${RUN_ID}`,
        abstract: "Provider overwrite abstract",
        citationCount: 99,
        openAccess: {
          isOpenAccess: false,
          status: "closed",
          oaUrl: null,
          license: null,
        },
        authors: [
          {
            name: `Intruder ${RUN_TAG} Author`,
            normalizedName: `intruder ${RUN_TAG} author`,
            authorOrder: 1,
            isCorresponding: false,
            orcid: buildValidOrcid(302),
            externalId: null,
            affiliations: [],
          },
        ],
      }),
      { db: repoDb },
    );

    expect(syncRes.action).toBe("MERGED");
    expect(syncRes.attachedExternalId).toBe(true);

    const reloaded = await prisma.paper.findUnique({
      where: { id: curatedPaper.id },
      include: {
        externalIds: true,
        paperAuthors: { include: { author: true } },
      },
    });

    expect(reloaded?.title).toBe(`Curated Protected Title ${RUN_ID}`);
    expect(reloaded?.abstract).toBe(`Curated editorial abstract ${RUN_ID}`);
    expect(reloaded?.citationCount).toBe(42);
    expect(reloaded?.openAccess).toBe(true);
    expect(reloaded?.paperAuthors.map((pa) => pa.authorId)).toEqual([
      curatedAuthor.id,
    ]);
    expect(reloaded?.externalIds).toHaveLength(1);
    expect(reloaded?.externalIds[0]?.externalId).toBe(`CR-${RUN_ID}-curated`);

    const parsedProv = parsePaperProvenance(reloaded?.metadataProvenance);
    expect(parsedProv?.conflicts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          field: "title",
          resolution: "PROTECTED_CURATED",
        }),
        expect.objectContaining({
          field: "citationCount",
          resolution: "PROTECTED_CURATED",
        }),
        expect.objectContaining({
          field: "openAccess",
          resolution: "PROTECTED_CURATED",
        }),
      ]),
    );
  });

  it("preserves SQL NULL vs 0 vs false across persistence and updates, and retrieves validated version-1 JSONB provenance", async () => {
    const nullPaperRes = await persistNormalizedPaper(
      makeTestPaper({
        suffix: "nullable-a",
        title: `<i>HTML</i> Nullable Paper ${RUN_ID}`,
        doi: `HTTPS://DOI.ORG/10.9999/KNOWVIA-${RUN_ID.toUpperCase()}-NULLABLE-A`,
        publicationYear: null,
        publicationDate: "2024-06-15",
        citationCount: null,
        openAccess: { isOpenAccess: null, status: null, oaUrl: null, license: null },
      }),
      { db: repoDb },
    );
    const zeroFalseRes = await persistNormalizedPaper(
      makeTestPaper({
        suffix: "nullable-b",
        title: `Zero And Closed Paper ${RUN_ID}`,
        doi: `10.9999/knowvia-${RUN_ID}-nullable-b`,
        citationCount: 0,
        openAccess: {
          isOpenAccess: false,
          status: "closed",
          oaUrl: null,
          license: null,
        },
      }),
      { db: repoDb },
    );

    createdPaperIds.add(nullPaperRes.paperId!);
    createdPaperIds.add(zeroFalseRes.paperId!);

    const rawSqlRows = await prisma.$queryRaw<
      Array<{
        id: string;
        citation_count: number | null;
        open_access: boolean | null;
      }>
    >`SELECT id, citation_count, open_access FROM papers WHERE id IN (${nullPaperRes.paperId!}::uuid, ${zeroFalseRes.paperId!}::uuid)`;

    const rowNull = rawSqlRows.find((r) => r.id === nullPaperRes.paperId);
    const rowZeroFalse = rawSqlRows.find((r) => r.id === zeroFalseRes.paperId);
    expect(rowNull?.citation_count).toBeNull();
    expect(rowNull?.open_access).toBeNull();
    expect(rowZeroFalse?.citation_count).toBe(0);
    expect(rowZeroFalse?.open_access).toBe(false);

    // Incoming null/null MUST NOT erase factual 0 / false
    await persistNormalizedPaper(
      makeTestPaper({
        suffix: "nullable-b-cr",
        provider: "CROSSREF",
        externalId: `CR-${RUN_ID}-nullable-b`,
        doi: `10.9999/knowvia-${RUN_ID}-nullable-b`,
        title: `Zero And Closed Paper ${RUN_ID}`,
        citationCount: null,
        openAccess: { isOpenAccess: null, status: null, oaUrl: null, license: null },
      }),
      { db: repoDb },
    );

    const preservedRow = await prisma.paper.findUnique({
      where: { id: zeroFalseRes.paperId! },
    });
    expect(preservedRow?.citationCount).toBe(0);
    expect(preservedRow?.openAccess).toBe(false);

    // Incoming 0 / false fills unknown null/null cleanly while leaving derived 2024 year intact
    await persistNormalizedPaper(
      makeTestPaper({
        suffix: "nullable-a-cr",
        provider: "CROSSREF",
        externalId: `CR-${RUN_ID}-nullable-a`,
        doi: `10.9999/knowvia-${RUN_ID}-nullable-a`,
        title: `HTML Nullable Paper ${RUN_ID}`,
        publicationYear: null,
        publicationDate: null,
        citationCount: 0,
        openAccess: {
          isOpenAccess: false,
          status: "closed",
          oaUrl: null,
          license: null,
        },
      }),
      { db: repoDb },
    );

    const filledRow = await prisma.paper.findUnique({
      where: { id: nullPaperRes.paperId! },
    });
    expect(filledRow?.citationCount).toBe(0);
    expect(filledRow?.openAccess).toBe(false);
    expect(filledRow?.publicationYear).toBe(2024);

    const prov = parsePaperProvenance(filledRow?.metadataProvenance);
    expect(prov?.version).toBe(1);
    expect(prov?.fieldAttribution.publicationYear?.origin).toBe("DERIVED");
    expect(prov?.fieldAttribution.title?.origin).toBe("NORMALIZED");
    expect(prov?.fieldAttribution.doi?.origin).toBe("NORMALIZED");
    expect(prov?.fieldAttribution.citationCount?.provider).toBe("CROSSREF");
    expect(prov?.fieldAttribution.openAccess?.provider).toBe("CROSSREF");
  });
});
