import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  attachProviderExternalId,
  persistNormalizedPaper,
  type PaperIdentityDb,
  type PaperIdentityTx,
  type StoredPaperAuthorRow,
  type StoredPaperExternalIdRow,
  type StoredPaperRecord,
} from "@/infrastructure/database/paper-identity.repository";
import type { NormalizedPaperMetadata } from "@/infrastructure/providers";
import { AppError } from "@/lib/errors/app-error";

interface AuthorEntity {
  id: string;
  name: string;
  normalizedName: string;
  orcid: string | null;
  affiliation: string | null;
}

interface PaperRowEntity {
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
}

class InMemoryPaperDatabase {
  papers = new Map<string, PaperRowEntity>();
  externalIds = new Map<string, StoredPaperExternalIdRow>();
  authors = new Map<string, AuthorEntity>();
  paperAuthors: Array<{
    paperId: string;
    authorId: string;
    authorOrder: number;
    isCorresponding: boolean;
  }> = [];
  lockedPaperIds: string[] = [];

  private hydratePaper(id: string): StoredPaperRecord | null {
    const paper = this.papers.get(id);
    if (!paper) {
      return null;
    }

    const externalIds = Array.from(this.externalIds.values()).filter(
      (ext) => ext.paperId === id,
    );

    const paperAuthors: StoredPaperAuthorRow[] = this.paperAuthors
      .filter((pa) => pa.paperId === id)
      .sort((a, b) => a.authorOrder - b.authorOrder)
      .map((pa) => {
        const author = this.authors.get(pa.authorId)!;
        return {
          ...pa,
          author,
        };
      });

    return {
      ...(paper as StoredPaperRecord),
      externalIds,
      paperAuthors,
    };
  }

  private snapshot() {
    return {
      papers: new Map(
        Array.from(this.papers.entries()).map(([k, v]) => [k, { ...v }]),
      ),
      externalIds: new Map(
        Array.from(this.externalIds.entries()).map(([k, v]) => [k, { ...v }]),
      ),
      authors: new Map(
        Array.from(this.authors.entries()).map(([k, v]) => [k, { ...v }]),
      ),
      paperAuthors: this.paperAuthors.map((pa) => ({ ...pa })),
    };
  }

  private restore(snap: ReturnType<InMemoryPaperDatabase["snapshot"]>) {
    this.papers = snap.papers;
    this.externalIds = snap.externalIds;
    this.authors = snap.authors;
    this.paperAuthors = snap.paperAuthors;
  }

  createDbClient(options?: {
    injectCreateUniqueConflictOnce?: () => void;
    injectAuthorFailOnce?: boolean;
  }): PaperIdentityDb {
    let createConflictPending = Boolean(options?.injectCreateUniqueConflictOnce);
    let authorFailFired = false;

    const txClient: PaperIdentityTx = {
      paper: {
        findUnique: async ({ where }) => {
          if (where.id) {
            return this.hydratePaper(where.id);
          }
          if (where.doi) {
            const match = Array.from(this.papers.values()).find(
              (p) => p.doi === where.doi,
            );
            return match ? this.hydratePaper(match.id) : null;
          }
          return null;
        },
        findMany: async ({ where, take }) => {
          const year = where.publicationYear as number | undefined;
          const matches = Array.from(this.papers.values())
            .filter((p) => {
              if (year !== undefined && p.publicationYear !== year) {
                return false;
              }
              return true;
            })
            .slice(0, take)
            .map((p) => this.hydratePaper(p.id)!)
            .filter(Boolean);
          return matches;
        },
        create: async ({ data }) => {
          if (createConflictPending) {
            createConflictPending = false;
            const err = Object.assign(new Error("Unique constraint failed"), {
              code: "P2002",
            });
            throw err;
          }

          if (data.doi) {
            const dup = Array.from(this.papers.values()).find(
              (p) => p.doi === data.doi,
            );
            if (dup) {
              throw Object.assign(new Error("Unique constraint on doi"), {
                code: "P2002",
              });
            }
          }

          const id = data.id ?? randomUUID();
          this.papers.set(id, {
            id,
            doi: data.doi ?? null,
            title: data.title,
            abstract: data.abstract ?? null,
            publicationYear: data.publicationYear ?? null,
            publicationDate:
              data.publicationDate instanceof Date
                ? data.publicationDate
                : null,
            publisher: data.publisher ?? null,
            journalName: data.journalName ?? null,
            paperType: data.paperType ?? null,
            language: data.language ?? null,
            citationCount:
              data.citationCount === undefined ? null : data.citationCount,
            openAccess: data.openAccess === undefined ? null : data.openAccess,
            landingPageUrl: data.landingPageUrl ?? null,
            metadataProvenance: data.metadataProvenance ?? null,
            isCurated: Boolean(data.isCurated),
          });
          return { id };
        },
        update: async ({ where, data }) => {
          const existing = this.papers.get(where.id);
          if (!existing) {
            throw new Error(`Paper ${where.id} not found`);
          }
          const updated: PaperRowEntity = { ...existing };
          for (const [key, value] of Object.entries(data)) {
            if (value !== undefined) {
              (updated as unknown as Record<string, unknown>)[key] = value;
            }
          }
          this.papers.set(where.id, updated);
          return { id: where.id };
        },
      },
      paperExternalId: {
        findUnique: async ({ where, include }) => {
          const key = `${where.provider_externalId.provider}:${where.provider_externalId.externalId}`;
          const row = this.externalIds.get(key);
          if (!row) {
            return null;
          }
          if (include?.paper) {
            const paper = this.hydratePaper(row.paperId);
            return paper ? { ...row, paper } : row;
          }
          return row;
        },
        upsert: async ({ where, update, create }) => {
          const key = `${where.provider_externalId.provider}:${where.provider_externalId.externalId}`;
          const existing = this.externalIds.get(key);
          if (existing) {
            const nextRow: StoredPaperExternalIdRow = {
              ...existing,
              sourceUrl:
                update.sourceUrl !== undefined
                  ? update.sourceUrl
                  : existing.sourceUrl,
              lastSyncedAt: update.lastSyncedAt ?? existing.lastSyncedAt,
            };
            this.externalIds.set(key, nextRow);
            return nextRow;
          }

          const newRow: StoredPaperExternalIdRow = {
            id: randomUUID(),
            paperId: create.paperId,
            provider: create.provider,
            externalId: create.externalId,
            sourceUrl: create.sourceUrl ?? null,
            lastSyncedAt: create.lastSyncedAt ?? new Date(),
          };
          this.externalIds.set(key, newRow);
          return newRow;
        },
      },
      author: {
        findUnique: async ({ where }) => {
          return (
            Array.from(this.authors.values()).find(
              (a) => a.orcid === where.orcid,
            ) ?? null
          );
        },
        findFirst: async ({ where }) => {
          return (
            Array.from(this.authors.values()).find(
              (a) => a.normalizedName === where.normalizedName,
            ) ?? null
          );
        },
        create: async ({ data }) => {
          if (options?.injectAuthorFailOnce && !authorFailFired) {
            authorFailFired = true;
            throw new Error("Simulated mid-transaction failure");
          }
          const entity: AuthorEntity = {
            id: randomUUID(),
            name: data.name,
            normalizedName: data.normalizedName,
            orcid: data.orcid ?? null,
            affiliation: data.affiliation ?? null,
          };
          this.authors.set(entity.id, entity);
          return entity;
        },
        update: async ({ where, data }) => {
          const existing = this.authors.get(where.id);
          if (!existing) {
            throw new Error("Author not found");
          }
          this.authors.set(where.id, {
            ...existing,
            orcid: data.orcid !== undefined ? data.orcid : existing.orcid,
            affiliation:
              data.affiliation !== undefined
                ? data.affiliation
                : existing.affiliation,
          });
          return { id: where.id };
        },
      },
      paperAuthor: {
        upsert: async ({ where, update, create }) => {
          const existingIdx = this.paperAuthors.findIndex(
            (pa) =>
              pa.paperId === where.paperId_authorId.paperId &&
              pa.authorId === where.paperId_authorId.authorId,
          );
          if (existingIdx >= 0) {
            this.paperAuthors[existingIdx] = {
              paperId: where.paperId_authorId.paperId,
              authorId: where.paperId_authorId.authorId,
              authorOrder: update.authorOrder,
              isCorresponding: update.isCorresponding,
            };
          } else {
            this.paperAuthors.push({
              paperId: create.paperId,
              authorId: create.authorId,
              authorOrder: create.authorOrder,
              isCorresponding: create.isCorresponding,
            });
          }
        },
        deleteMany: async ({ where }) => {
          const before = this.paperAuthors.length;
          this.paperAuthors = this.paperAuthors.filter((pa) => {
            if (pa.paperId !== where.paperId) {
              return true;
            }
            if (where.authorId?.notIn) {
              return where.authorId.notIn.includes(pa.authorId);
            }
            return false;
          });
          return { count: before - this.paperAuthors.length };
        },
      },
      $queryRaw: (async () => []) as PaperIdentityTx["$queryRaw"],
    };

    return {
      ...txClient,
      $transaction: async <T>(fn: (tx: PaperIdentityTx) => Promise<T>) => {
        const snap = this.snapshot();
        try {
          return await fn(txClient);
        } catch (err) {
          this.restore(snap);
          if (
            options?.injectCreateUniqueConflictOnce &&
            typeof err === "object" &&
            err !== null &&
            "code" in err &&
            (err as { code?: unknown }).code === "P2002"
          ) {
            options.injectCreateUniqueConflictOnce();
          }
          throw err;
        }
      },
    };
  }

  lockPapers = async (_tx: PaperIdentityTx, paperIds: readonly string[]) => {
    this.lockedPaperIds.push(...paperIds);
    return {
      requestedIds: [...paperIds],
      lockedIds: paperIds.filter((id) => this.papers.has(id)),
      missingIds: paperIds.filter((id) => !this.papers.has(id)),
      allLocked: paperIds.every((id) => this.papers.has(id)),
    };
  };
}

function makeNormalizedPaper(
  overrides: Partial<NormalizedPaperMetadata> = {},
): NormalizedPaperMetadata {
  return {
    provider: "OPENALEX",
    externalId: "W1000",
    doi: "10.1038/s41586-021-03819-2",
    title: "Nullable Metadata Persistence in Knowvia",
    subtitle: null,
    abstract: "Empirical paper abstract.",
    publicationYear: 2025,
    publicationDate: "2025-04-01",
    publisher: "Nature Portfolio",
    journalName: "Nature Methods",
    volume: null,
    issue: null,
    pageRange: null,
    paperType: "article",
    language: "en",
    authors: [
      {
        name: "Dian Puspita Sari",
        normalizedName: "dian puspita sari",
        authorOrder: 1,
        isCorresponding: true,
        orcid: "0000-0002-1825-0097",
        externalId: "A100",
        affiliations: ["Universitas Indonesia"],
      },
    ],
    citationCount: null,
    openAccess: {
      isOpenAccess: null,
      status: null,
      oaUrl: null,
      license: null,
    },
    landingPageUrl: "https://example.org/paper",
    pdfUrl: null,
    sourceUrl: "https://openalex.org/W1000",
    provenance: {
      provider: "OPENALEX",
      retrievedAt: "2026-12-15T10:00:00.000Z",
      externalId: "W1000",
      sourceUrl: "https://openalex.org/W1000",
      fieldsProvided: ["externalId", "title", "doi"],
    },
    ...overrides,
  };
}

describe("Phase 2.2: Paper Identity Repository Persistence & Transactions", () => {
  it("persists unknown (null) and factual (0 / false) metadata without default collapse", async () => {
    const store = new InMemoryPaperDatabase();
    const db = store.createDbClient();

    const unknownPaper = await persistNormalizedPaper(
      makeNormalizedPaper({
        externalId: "W-NULL",
        doi: "10.1000/null-values",
        citationCount: null,
        openAccess: { isOpenAccess: null, status: null, oaUrl: null, license: null },
      }),
      { db, lockPapers: store.lockPapers },
    );

    expect(unknownPaper.action).toBe("CREATED");
    const rowNull = store.papers.get(unknownPaper.paperId!)!;
    expect(rowNull.citationCount).toBeNull();
    expect(rowNull.openAccess).toBeNull();
    expect(rowNull.metadataProvenance).toMatchObject({ version: 1 });

    const zeroFalsePaper = await persistNormalizedPaper(
      makeNormalizedPaper({
        externalId: "W-ZERO-FALSE",
        doi: "10.1000/zero-false",
        title: "Closed-Access Zero-Citation Empirical Paper",
        citationCount: 0,
        openAccess: {
          isOpenAccess: false,
          status: "closed",
          oaUrl: null,
          license: null,
        },
      }),
      { db, lockPapers: store.lockPapers },
    );

    expect(zeroFalsePaper.action).toBe("CREATED");
    const rowZeroFalse = store.papers.get(zeroFalsePaper.paperId!)!;
    expect(rowZeroFalse.citationCount).toBe(0);
    expect(rowZeroFalse.openAccess).toBe(false);
  });

  it("matches by DOI, locks paper in order, merges across providers, and attaches second external ID idempotently", async () => {
    const store = new InMemoryPaperDatabase();
    const db = store.createDbClient();

    const first = await persistNormalizedPaper(
      makeNormalizedPaper({
        provider: "OPENALEX",
        externalId: "W1000",
        doi: "10.1038/s41586-021-03819-2",
        publisher: "Old Org",
        citationCount: null,
        openAccess: { isOpenAccess: null, status: null, oaUrl: null, license: null },
      }),
      { db, lockPapers: store.lockPapers },
    );

    const merged = await persistNormalizedPaper(
      makeNormalizedPaper({
        provider: "CROSSREF",
        externalId: "10.1038/s41586-021-03819-2",
        doi: "https://doi.org/10.1038/S41586-021-03819-2",
        publisher: "Nature Portfolio",
        citationCount: 0,
        openAccess: { isOpenAccess: true, status: "gold", oaUrl: null, license: null },
        provenance: {
          provider: "CROSSREF",
          retrievedAt: "2026-12-15T11:00:00.000Z",
          externalId: "10.1038/s41586-021-03819-2",
          sourceUrl: "https://api.crossref.org/works/10.1038/s41586-021-03819-2",
          fieldsProvided: ["externalId", "title", "publisher"],
        },
      }),
      { db, lockPapers: store.lockPapers },
    );

    expect(merged.action).toBe("MERGED");
    expect(merged.paperId).toBe(first.paperId);
    expect(merged.attachedExternalId).toBe(true);
    expect(store.lockedPaperIds).toContain(first.paperId);
    expect(store.papers.size).toBe(1);
    expect(store.externalIds.size).toBe(2);

    const row = store.papers.get(first.paperId!)!;
    expect(row.publisher).toBe("Nature Portfolio");
    expect(row.citationCount).toBe(0);
    expect(row.openAccess).toBe(true);

    // Repeating exact same Crossref payload produces zero writes (UNCHANGED)
    const replay = await persistNormalizedPaper(
      makeNormalizedPaper({
        provider: "CROSSREF",
        externalId: "10.1038/s41586-021-03819-2",
        doi: "10.1038/s41586-021-03819-2",
        publisher: "Nature Portfolio",
        citationCount: 0,
        openAccess: { isOpenAccess: true, status: "gold", oaUrl: null, license: null },
        provenance: {
          provider: "CROSSREF",
          retrievedAt: "2026-12-15T11:00:00.000Z",
          externalId: "10.1038/s41586-021-03819-2",
          sourceUrl: "https://api.crossref.org/works/10.1038/s41586-021-03819-2",
          fieldsProvided: ["externalId", "title", "publisher"],
        },
      }),
      { db, lockPapers: store.lockPapers },
    );
    expect(replay.action).toBe("UNCHANGED");
    expect(replay.attachedExternalId).toBe(false);
  });

  it("protects curated records (isCurated === true) while attaching safe external IDs and recording curated conflicts", async () => {
    const store = new InMemoryPaperDatabase();
    const curatedId = "50000000-0000-4000-8000-000000000001";
    store.papers.set(curatedId, {
      id: curatedId,
      doi: "10.5555/curated.001",
      title: "Curated Editorial Title",
      abstract: "Curated editorial abstract.",
      publicationYear: 2025,
      publicationDate: new Date("2025-05-01T00:00:00.000Z"),
      publisher: "Editorial Press",
      journalName: "Editorial Journal",
      paperType: "article",
      language: "id",
      citationCount: 42,
      openAccess: true,
      landingPageUrl: "https://knowvia.id/curated",
      metadataProvenance: null,
      isCurated: true,
    });

    const db = store.createDbClient();
    const res = await persistNormalizedPaper(
      makeNormalizedPaper({
        provider: "OPENALEX",
        externalId: "W-CURATED",
        doi: "10.5555/curated.001",
        title: "External Overwrite Attempt",
        abstract: "External abstract overwrite.",
        citationCount: 99,
      }),
      { db, lockPapers: store.lockPapers },
    );

    expect(res.action).toBe("MERGED");
    expect(res.attachedExternalId).toBe(true);
    const row = store.papers.get(curatedId)!;
    expect(row.title).toBe("Curated Editorial Title");
    expect(row.abstract).toBe("Curated editorial abstract.");
    expect(row.citationCount).toBe(42);
    expect(row.metadataProvenance).toMatchObject({
      version: 1,
      conflicts: expect.arrayContaining([
        expect.objectContaining({
          field: "title",
          resolution: "PROTECTED_CURATED",
        }),
      ]),
    });
  });

  it("returns AMBIGUOUS with zero writes and prevents duplicate author relationships", async () => {
    const store = new InMemoryPaperDatabase();
    const pId = "50000000-0000-4000-8000-000000000002";
    store.papers.set(pId, {
      id: pId,
      doi: null,
      title: "Shared Ambiguous Title",
      abstract: null,
      publicationYear: 2025,
      publicationDate: null,
      publisher: null,
      journalName: null,
      paperType: null,
      language: null,
      citationCount: null,
      openAccess: null,
      landingPageUrl: null,
      metadataProvenance: null,
      isCurated: false,
    });

    const db = store.createDbClient();
    const ambiguous = await persistNormalizedPaper(
      makeNormalizedPaper({
        provider: "CROSSREF",
        externalId: "CR-AMBIGUOUS",
        doi: null,
        title: "Shared Ambiguous Title",
        publicationYear: null,
      }),
      { db, lockPapers: store.lockPapers },
    );

    expect(ambiguous.action).toBe("AMBIGUOUS");
    expect(ambiguous.paperId).toBeNull();
    expect(store.papers.size).toBe(1);
    expect(store.externalIds.size).toBe(0);

    // Author deduplication across shared author names / ORCID preserves 1 PaperAuthor per author
    const createdWithDupAuthors = await persistNormalizedPaper(
      makeNormalizedPaper({
        provider: "OPENALEX",
        externalId: "W-AUTHORS",
        doi: "10.1000/unique-authors",
        authors: [
          {
            name: "Dian Puspita Sari",
            normalizedName: "dian puspita sari",
            authorOrder: 1,
            isCorresponding: true,
            orcid: "0000-0002-1825-0097",
            externalId: null,
            affiliations: ["UI"],
          },
          {
            name: "Dian Puspita Sari",
            normalizedName: "dian puspita sari",
            authorOrder: 2,
            isCorresponding: false,
            orcid: "0000-0002-1825-0097",
            externalId: null,
            affiliations: ["UI"],
          },
          {
            name: "Thomas H. Miller",
            normalizedName: "thomas h. miller",
            authorOrder: 3,
            isCorresponding: false,
            orcid: null,
            externalId: null,
            affiliations: ["Leeds"],
          },
        ],
      }),
      { db, lockPapers: store.lockPapers },
    );

    expect(createdWithDupAuthors.action).toBe("CREATED");
    const linkedAuthors = store.paperAuthors.filter(
      (pa) => pa.paperId === createdWithDupAuthors.paperId,
    );
    expect(linkedAuthors.map((pa) => pa.authorOrder)).toEqual([1, 2]);
  });

  it("recovers safely from concurrent P2002 unique constraint races and rolls back mid-transaction errors", async () => {
    const store = new InMemoryPaperDatabase();
    let winnerId = "";

    const dbWithRace = store.createDbClient({
      injectCreateUniqueConflictOnce: () => {
        // Simulate another concurrent worker committing the same DOI paper first
        winnerId = "50000000-0000-4000-8000-000000000099";
        store.papers.set(winnerId, {
          id: winnerId,
          doi: "10.1038/race-winner",
          title: "Concurrent Winning Record",
          abstract: null,
          publicationYear: 2025,
          publicationDate: null,
          publisher: null,
          journalName: null,
          paperType: null,
          language: null,
          citationCount: null,
          openAccess: null,
          landingPageUrl: null,
          metadataProvenance: null,
          isCurated: false,
        });
      },
    });

    const raceResult = await persistNormalizedPaper(
      makeNormalizedPaper({
        provider: "OPENALEX",
        externalId: "W-RACE",
        doi: "10.1038/race-winner",
        abstract: "Filled by losing worker retry.",
        citationCount: 7,
      }),
      { db: dbWithRace, lockPapers: store.lockPapers },
    );

    expect(raceResult.action).toBe("MERGED");
    expect(raceResult.paperId).toBe(winnerId);
    expect(store.papers.get(winnerId)?.abstract).toBe(
      "Filled by losing worker retry.",
    );
    expect(store.papers.get(winnerId)?.citationCount).toBe(7);

    // Mid-transaction failure rolls back Paper and PaperExternalId cleanly
    const dbWithRollback = store.createDbClient({ injectAuthorFailOnce: true });
    await expect(
      persistNormalizedPaper(
        makeNormalizedPaper({
          provider: "OPENALEX",
          externalId: "W-ROLLBACK",
          doi: "10.1000/rollback-test",
          title: "Mid-Transaction Rollback Isolation Paper",
          authors: [
            {
              name: "Failing Transaction Author",
              normalizedName: "failing transaction author",
              authorOrder: 1,
              isCorresponding: false,
              orcid: null,
              externalId: null,
              affiliations: ["Test Lab"],
            },
          ],
        }),
        { db: dbWithRollback, lockPapers: store.lockPapers },
      ),
    ).rejects.toThrow("Simulated mid-transaction failure");

    const rolledBackPaper = Array.from(store.papers.values()).find(
      (p) => p.doi === "10.1000/rollback-test",
    );
    expect(rolledBackPaper).toBeUndefined();
    expect(store.externalIds.has("OPENALEX:W-ROLLBACK")).toBe(false);

    // Cross-paper external ID ownership collision raises AppError CONFLICT
    const pOther = "50000000-0000-4000-8000-000000000101";
    store.papers.set(pOther, {
      id: pOther,
      doi: "10.1000/paper-other",
      title: "Other Paper",
      abstract: null,
      publicationYear: 2025,
      publicationDate: null,
      publisher: null,
      journalName: null,
      paperType: null,
      language: null,
      citationCount: null,
      openAccess: null,
      landingPageUrl: null,
      metadataProvenance: null,
      isCurated: false,
    });
    store.externalIds.set("OPENALEX:W-SHARED-EXT", {
      id: randomUUID(),
      paperId: pOther,
      provider: "OPENALEX",
      externalId: "W-SHARED-EXT",
      sourceUrl: null,
      lastSyncedAt: new Date(),
    });

    await expect(
      persistNormalizedPaper(
        makeNormalizedPaper({
          provider: "OPENALEX",
          externalId: "W-SHARED-EXT",
          doi: "10.1000/different-doi",
        }),
        { db: store.createDbClient(), lockPapers: store.lockPapers },
      ),
    ).resolves.toMatchObject({
      action: "AMBIGUOUS",
      resolution: {
        status: "AMBIGUOUS",
        reason: "CONFLICTING_DOI",
      },
    });

    const conflictDb = store.createDbClient();
    await expect(
      attachProviderExternalId(conflictDb, {
        paperId: "50000000-0000-4000-8000-000000000202",
        provider: "OPENALEX",
        externalId: "W-SHARED-EXT",
        sourceUrl: null,
      }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(AppError).toBeDefined();
  });
});
