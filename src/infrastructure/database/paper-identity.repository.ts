import { Prisma, type PaperProvider } from "@prisma/client";
import type {
  ExternalPaperProvider,
  NormalizedAuthor,
  NormalizedPaperMetadata,
} from "@/infrastructure/providers/provider.types";
import { AppError } from "@/lib/errors/app-error";
import {
  createCanonicalPaperState,
  mergeCanonicalPaperMetadata,
  normalizeCanonicalPaper,
  normalizeDoi,
  normalizeOrcid,
  normalizeTitleForComparison,
  safeParsePaperProvenance,
  serializePaperProvenance,
  resolvePaperIdentity,
  type CanonicalPaperState,
  type PaperIdentityCandidate,
  type PaperIdentityResolution,
  type PaperMergeResult,
  type ProviderSourceRecord,
  type TrackablePaperField,
} from "@/lib/research/metadata";
import { lockPapersInOrder, type LockPapersResult } from "./locking";
import {
  getPrismaClient,
  type PrismaTransactionClient,
} from "./prisma";

export interface StoredPaperAuthorRow {
  paperId: string;
  authorId: string;
  authorOrder: number;
  isCorresponding: boolean;
  author: {
    id: string;
    name: string;
    normalizedName: string;
    orcid: string | null;
    affiliation: string | null;
  };
}

export interface StoredPaperExternalIdRow {
  id: string;
  paperId: string;
  provider: PaperProvider;
  externalId: string;
  sourceUrl: string | null;
  lastSyncedAt: Date;
}

export interface StoredPaperRecord {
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
  metadataProvenance: Prisma.JsonValue | null;
  isCurated: boolean;
  externalIds: StoredPaperExternalIdRow[];
  paperAuthors: StoredPaperAuthorRow[];
}

export interface PaperIdentityTx {
  paper: {
    findUnique(args: {
      where: { id?: string; doi?: string };
      include: {
        externalIds: true;
        paperAuthors: {
          orderBy: { authorOrder: "asc" };
          include: { author: true };
        };
      };
    }): Promise<StoredPaperRecord | null>;
    findMany(args: {
      where: Record<string, unknown>;
      take: number;
      include: {
        externalIds: true;
        paperAuthors: {
          orderBy: { authorOrder: "asc" };
          include: { author: true };
        };
      };
    }): Promise<StoredPaperRecord[]>;
    create(args: {
      data: Prisma.PaperUncheckedCreateInput;
    }): Promise<{ id: string }>;
    update(args: {
      where: { id: string };
      data: Prisma.PaperUncheckedUpdateInput;
    }): Promise<{ id: string }>;
  };
  paperExternalId: {
    findUnique(args: {
      where: {
        provider_externalId: {
          provider: PaperProvider;
          externalId: string;
        };
      };
      include?: {
        paper?: {
          include: {
            externalIds: true;
            paperAuthors: {
              orderBy: { authorOrder: "asc" };
              include: { author: true };
            };
          };
        };
      };
    }): Promise<
      | (StoredPaperExternalIdRow & {
          paper?: StoredPaperRecord;
        })
      | null
    >;
    create?(args: {
      data: {
        paperId: string;
        provider: PaperProvider;
        externalId: string;
        sourceUrl?: string | null;
        lastSyncedAt?: Date;
      };
    }): Promise<StoredPaperExternalIdRow>;
    upsert(args: {
      where: {
        provider_externalId: {
          provider: PaperProvider;
          externalId: string;
        };
      };
      update: {
        sourceUrl?: string | null;
        lastSyncedAt?: Date;
      };
      create: {
        paperId: string;
        provider: PaperProvider;
        externalId: string;
        sourceUrl?: string | null;
        lastSyncedAt?: Date;
      };
    }): Promise<StoredPaperExternalIdRow>;
  };
  author: {
    findUnique(args: {
      where: { orcid: string };
    }): Promise<{
      id: string;
      name: string;
      normalizedName: string;
      orcid: string | null;
      affiliation: string | null;
    } | null>;
    findFirst(args: {
      where: { normalizedName: string };
      orderBy?: { id: "asc" };
    }): Promise<{
      id: string;
      name: string;
      normalizedName: string;
      orcid: string | null;
      affiliation: string | null;
    } | null>;
    create(args: {
      data: {
        name: string;
        normalizedName: string;
        orcid?: string | null;
        affiliation?: string | null;
      };
    }): Promise<{
      id: string;
      name: string;
      normalizedName: string;
      orcid: string | null;
      affiliation: string | null;
    }>;
    update(args: {
      where: { id: string };
      data: {
        orcid?: string | null;
        affiliation?: string | null;
      };
    }): Promise<{ id: string }>;
  };
  paperAuthor: {
    create?(args: {
      data: {
        paperId: string;
        provider: PaperProvider;
        externalId: string;
        sourceUrl?: string | null;
        lastSyncedAt?: Date;
      };
    }): Promise<StoredPaperExternalIdRow>;
    upsert(args: {
      where: {
        paperId_authorId: {
          paperId: string;
          authorId: string;
        };
      };
      update: {
        authorOrder: number;
        isCorresponding: boolean;
      };
      create: {
        paperId: string;
        authorId: string;
        authorOrder: number;
        isCorresponding: boolean;
      };
    }): Promise<unknown>;
    deleteMany(args: {
      where: {
        paperId: string;
        authorId?: { notIn: string[] };
      };
    }): Promise<{ count: number }>;
  };
  $queryRaw: PrismaTransactionClient["$queryRaw"];
}

export interface PaperIdentityDb extends PaperIdentityTx {
  $transaction<T>(fn: (tx: PaperIdentityTx) => Promise<T>): Promise<T>;
}

export interface PaperIdentityRepositoryDeps {
  db?: PaperIdentityDb;
  lockPapers?: (
    tx: PaperIdentityTx,
    paperIds: readonly string[],
  ) => Promise<LockPapersResult>;
  maxConflictRetries?: number;
}

export type PersistNormalizedPaperAction =
  | "CREATED"
  | "MERGED"
  | "UNCHANGED"
  | "AMBIGUOUS";

export interface PersistNormalizedPaperResult {
  action: PersistNormalizedPaperAction;
  paperId: string | null;
  resolution: PaperIdentityResolution;
  mergeResult?: PaperMergeResult;
  attachedExternalId: boolean;
}

const PAPER_INCLUDE = {
  externalIds: true,
  paperAuthors: {
    orderBy: { authorOrder: "asc" as const },
    include: { author: true },
  },
} as const;

const PERSISTED_PAPER_SCALAR_FIELDS = new Set<TrackablePaperField>([
  "doi",
  "title",
  "abstract",
  "publicationYear",
  "publicationDate",
  "publisher",
  "journalName",
  "paperType",
  "language",
  "citationCount",
  "openAccess",
  "landingPageUrl",
]);

function isExternalPaperProvider(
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

function isPrismaUniqueConstraintError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return error.code === "P2002";
  }
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}

function dateToIsoDateString(value: Date | null): string | null {
  if (!value) {
    return null;
  }
  return value.toISOString().slice(0, 10);
}

function isoDateStringToDate(value: string | null): Date | null {
  if (!value) {
    return null;
  }
  return new Date(`${value}T00:00:00.000Z`);
}

function toIdentityCandidate(
  record: StoredPaperRecord,
): PaperIdentityCandidate {
  const externalIds = record.externalIds
    .filter((entry) => isExternalPaperProvider(entry.provider))
    .map((entry) => ({
      provider: entry.provider as ExternalPaperProvider,
      externalId: entry.externalId,
    }));

  const authors = record.paperAuthors
    .slice()
    .sort((a, b) => a.authorOrder - b.authorOrder)
    .map((pa) => ({
      name: pa.author.name,
      normalizedName: pa.author.normalizedName,
      orcid: pa.author.orcid,
    }));

  return {
    id: record.id,
    doi: record.doi,
    title: record.title,
    publicationYear: record.publicationYear,
    isCurated: record.isCurated,
    authors,
    externalIds,
  };
}

function toCanonicalPaperState(record: StoredPaperRecord): CanonicalPaperState {
  const parsedProvenance = safeParsePaperProvenance(record.metadataProvenance);
  const authors: NormalizedAuthor[] = record.paperAuthors
    .slice()
    .sort((a, b) => a.authorOrder - b.authorOrder)
    .map((pa, index) => ({
      name: pa.author.name,
      normalizedName: pa.author.normalizedName,
      authorOrder: index + 1,
      isCorresponding: pa.isCorresponding,
      orcid: pa.author.orcid,
      externalId: null,
      affiliations: pa.author.affiliation ? [pa.author.affiliation] : [],
    }));

  const sourceRecords: ProviderSourceRecord[] = record.externalIds
    .filter((ext) => isExternalPaperProvider(ext.provider))
    .map((ext) => ({
      provider: ext.provider as ExternalPaperProvider,
      externalId: ext.externalId,
      sourceUrl: ext.sourceUrl,
      retrievedAt: ext.lastSyncedAt.toISOString(),
    }));

  const firstSourceUrl =
    sourceRecords.find((item) => item.sourceUrl !== null)?.sourceUrl ?? null;

  return {
    id: record.id,
    isCurated: record.isCurated,
    doi: record.doi,
    title: record.title,
    subtitle: null,
    abstract: record.abstract,
    publicationYear: record.publicationYear,
    publicationDate: dateToIsoDateString(record.publicationDate),
    publisher: record.publisher,
    journalName: record.journalName,
    volume: null,
    issue: null,
    pageRange: null,
    paperType: record.paperType,
    language: record.language,
    authors,
    citationCount: record.citationCount,
    openAccess: {
      isOpenAccess: record.openAccess,
      status: null,
      oaUrl: null,
      license: null,
    },
    landingPageUrl: record.landingPageUrl,
    pdfUrl: null,
    sourceUrl: firstSourceUrl,
    fieldAttribution: parsedProvenance?.fieldAttribution ?? {},
    sourceRecords,
    conflicts: parsedProvenance?.conflicts ?? [],
  };
}

function hasPersistableAuthorDiff(
  existing: StoredPaperAuthorRow[],
  incoming: NormalizedAuthor[],
): boolean {
  const sortedExisting = existing
    .slice()
    .sort((a, b) => a.authorOrder - b.authorOrder);
  if (sortedExisting.length !== incoming.length) {
    return true;
  }

  for (let i = 0; i < sortedExisting.length; i += 1) {
    const dbRow = sortedExisting[i];
    const nextRow = incoming[i];
    if (!dbRow || !nextRow) {
      return true;
    }
    const nextPrimaryAff = nextRow.affiliations[0] ?? null;
    if (
      dbRow.author.normalizedName !== nextRow.normalizedName ||
      dbRow.authorOrder !== nextRow.authorOrder ||
      dbRow.isCorresponding !== Boolean(nextRow.isCorresponding) ||
      dbRow.author.orcid !== nextRow.orcid ||
      (dbRow.author.affiliation === null && nextPrimaryAff !== null)
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Looks up a stored `Paper` record by normalized canonical DOI.
 */
export async function findPaperByCanonicalDoi(
  db: PaperIdentityTx,
  rawDoi: string | null,
): Promise<StoredPaperRecord | null> {
  const canonicalDoi = normalizeDoi(rawDoi);
  if (!canonicalDoi) {
    return null;
  }

  return db.paper.findUnique({
    where: { doi: canonicalDoi },
    include: PAPER_INCLUDE,
  });
}

/**
 * Looks up a stored `Paper` record via its exact `(provider, externalId)` link.
 */
export async function findPaperByProviderExternalId(
  db: PaperIdentityTx,
  provider: ExternalPaperProvider,
  externalId: string,
): Promise<StoredPaperRecord | null> {
  const link = await db.paperExternalId.findUnique({
    where: {
      provider_externalId: {
        provider,
        externalId: externalId.trim(),
      },
    },
    include: {
      paper: {
        include: PAPER_INCLUDE,
      },
    },
  });

  return link?.paper ?? null;
}

/**
 * Queries bounded candidate records for conservative bibliographic matching
 * by publication year and/or normalized title fragments.
 */
export async function findBibliographicCandidates(
  db: PaperIdentityTx,
  incoming: NormalizedPaperMetadata,
): Promise<StoredPaperRecord[]> {
  const normalizedTitle = normalizeTitleForComparison(incoming.title);
  if (normalizedTitle.length === 0) {
    return [];
  }

  const titleTokens = normalizedTitle
    .split(" ")
    .map((token) => token.trim())
    .filter((token) => token.length >= 4);
  const searchToken = titleTokens[0] ?? incoming.title.trim().slice(0, 64);

  const whereClause: Record<string, unknown> =
    incoming.publicationYear !== null
      ? {
          publicationYear: incoming.publicationYear,
          title: { contains: searchToken, mode: "insensitive" },
        }
      : {
          title: { equals: incoming.title.trim(), mode: "insensitive" },
        };

  return db.paper.findMany({
    where: whereClause,
    take: 25,
    include: PAPER_INCLUDE,
  });
}

/**
 * Attaches or updates a `PaperExternalId` row for `(provider, externalId)`.
 * Refuses to reassign an external ID already owned by a different paper.
 */
export async function attachProviderExternalId(
  tx: PaperIdentityTx,
  input: {
    paperId: string;
    provider: ExternalPaperProvider;
    externalId: string;
    sourceUrl: string | null;
    syncedAt?: Date;
  },
): Promise<{ attached: boolean }> {
  const externalId = input.externalId.trim();
  const syncedAt = input.syncedAt ?? new Date();

  const existing = await tx.paperExternalId.findUnique({
    where: {
      provider_externalId: {
        provider: input.provider,
        externalId,
      },
    },
  });

  if (existing && existing.paperId !== input.paperId) {
    throw new AppError(
      "CONFLICT",
      `External ID (${input.provider}, ${externalId}) is already linked to another paper.`,
    );
  }

  if (!existing && tx.paperExternalId.create) {
    await tx.paperExternalId.create({
      data: {
        paperId: input.paperId,
        provider: input.provider,
        externalId,
        sourceUrl: input.sourceUrl,
        lastSyncedAt: syncedAt,
      },
    });
    return { attached: true };
  }

  await tx.paperExternalId.upsert({
    where: {
      provider_externalId: {
        provider: input.provider,
        externalId,
      },
    },
    update: {
      sourceUrl: input.sourceUrl ?? existing?.sourceUrl ?? null,
      lastSyncedAt: syncedAt,
    },
    create: {
      paperId: input.paperId,
      provider: input.provider,
      externalId,
      sourceUrl: input.sourceUrl,
      lastSyncedAt: syncedAt,
    },
  });

  return { attached: !existing };
}

/**
 * Resolves and links deduplicated `Author` + `PaperAuthor` records within an active transaction,
 * preserving sequential 1-based `authorOrder` and avoiding duplicate author relationships.
 */
export async function syncPaperAuthors(
  tx: PaperIdentityTx,
  paperId: string,
  authors: ReadonlyArray<NormalizedAuthor>,
  options: { replaceExisting?: boolean } = {},
): Promise<void> {
  const linkedAuthorIds: string[] = [];
  const seenAuthorIds = new Set<string>();

  for (const author of authors) {
    const canonicalOrcid = normalizeOrcid(author.orcid);
    const primaryAffiliation = author.affiliations[0] ?? null;

    let resolvedAuthor = canonicalOrcid
      ? await tx.author.findUnique({ where: { orcid: canonicalOrcid } })
      : null;

    if (!resolvedAuthor) {
      resolvedAuthor = await tx.author.findFirst({
        where: { normalizedName: author.normalizedName },
        orderBy: { id: "asc" },
      });
    }

    if (!resolvedAuthor) {
      resolvedAuthor = await tx.author.create({
        data: {
          name: author.name,
          normalizedName: author.normalizedName,
          orcid: canonicalOrcid,
          affiliation: primaryAffiliation,
        },
      });
    } else if (
      (canonicalOrcid && !resolvedAuthor.orcid) ||
      (primaryAffiliation && !resolvedAuthor.affiliation)
    ) {
      await tx.author.update({
        where: { id: resolvedAuthor.id },
        data: {
          ...(canonicalOrcid && !resolvedAuthor.orcid
            ? { orcid: canonicalOrcid }
            : {}),
          ...(primaryAffiliation && !resolvedAuthor.affiliation
            ? { affiliation: primaryAffiliation }
            : {}),
        },
      });
    }

    if (seenAuthorIds.has(resolvedAuthor.id)) {
      continue;
    }

    seenAuthorIds.add(resolvedAuthor.id);
    linkedAuthorIds.push(resolvedAuthor.id);

    await tx.paperAuthor.upsert({
      where: {
        paperId_authorId: {
          paperId,
          authorId: resolvedAuthor.id,
        },
      },
      update: {
        authorOrder: linkedAuthorIds.length,
        isCorresponding: Boolean(author.isCorresponding),
      },
      create: {
        paperId,
        authorId: resolvedAuthor.id,
        authorOrder: linkedAuthorIds.length,
        isCorresponding: Boolean(author.isCorresponding),
      },
    });
  }

  if (options.replaceExisting) {
    await tx.paperAuthor.deleteMany({
      where: {
        paperId,
        ...(linkedAuthorIds.length > 0
          ? { authorId: { notIn: linkedAuthorIds } }
          : {}),
      },
    });
  }
}

function defaultLockPapers(
  tx: PaperIdentityTx,
  paperIds: readonly string[],
): Promise<LockPapersResult> {
  return lockPapersInOrder(tx as unknown as PrismaTransactionClient, paperIds);
}

function resolveDbClient(deps?: PaperIdentityRepositoryDeps): PaperIdentityDb {
  if (deps?.db) {
    return deps.db;
  }
  return getPrismaClient() as unknown as PaperIdentityDb;
}

async function runPersistTransaction(
  tx: PaperIdentityTx,
  incoming: NormalizedPaperMetadata,
  lockPapers: (
    tx: PaperIdentityTx,
    paperIds: readonly string[],
  ) => Promise<LockPapersResult>,
): Promise<PersistNormalizedPaperResult> {
  const candidatesById = new Map<string, StoredPaperRecord>();

  const doiMatch = await findPaperByCanonicalDoi(tx, incoming.doi);
  if (doiMatch) {
    candidatesById.set(doiMatch.id, doiMatch);
  }

  const extMatch = await findPaperByProviderExternalId(
    tx,
    incoming.provider,
    incoming.externalId,
  );
  if (extMatch) {
    candidatesById.set(extMatch.id, extMatch);
  }

  const bibCandidates = await findBibliographicCandidates(tx, incoming);
  for (const candidate of bibCandidates) {
    if (!candidatesById.has(candidate.id)) {
      candidatesById.set(candidate.id, candidate);
    }
  }

  const identityCandidates = Array.from(candidatesById.values()).map(
    toIdentityCandidate,
  );
  const resolution = resolvePaperIdentity(incoming, identityCandidates);

  if (resolution.status === "AMBIGUOUS") {
    return {
      action: "AMBIGUOUS",
      paperId: null,
      resolution,
      attachedExternalId: false,
    };
  }

  if (resolution.status === "MATCHED") {
    const lockResult = await lockPapers(tx, [resolution.matchedPaperId]);
    if (!lockResult.allLocked) {
      throw new AppError(
        "CONFLICT",
        `Target paper '${resolution.matchedPaperId}' is no longer available for metadata merge.`,
      );
    }

    const lockedRecord = await tx.paper.findUnique({
      where: { id: resolution.matchedPaperId },
      include: PAPER_INCLUDE,
    });
    if (!lockedRecord) {
      throw new AppError(
        "NOT_FOUND",
        `Paper '${resolution.matchedPaperId}' could not be reloaded after locking.`,
      );
    }

    const existingState = toCanonicalPaperState(lockedRecord);
    const mergeResult = mergeCanonicalPaperMetadata(existingState, incoming);

    const extAttachment = await attachProviderExternalId(tx, {
      paperId: lockedRecord.id,
      provider: incoming.provider,
      externalId: incoming.externalId,
      sourceUrl: incoming.provenance.sourceUrl ?? incoming.sourceUrl,
      syncedAt: new Date(incoming.provenance.retrievedAt),
    });

    const provenanceSnapshot = serializePaperProvenance({
      fieldAttribution: mergeResult.paper.fieldAttribution,
      conflicts: mergeResult.paper.conflicts,
    });
    const serializedProvenanceJson =
      provenanceSnapshot as unknown as Prisma.InputJsonValue;

    const existingProvJson = safeParsePaperProvenance(
      lockedRecord.metadataProvenance,
    );
    const provenanceChanged =
      JSON.stringify(existingProvJson) !== JSON.stringify(provenanceSnapshot);

    if (lockedRecord.isCurated) {
      // Strictly never overwrite editorial fields, authors, or topics when isCurated === true.
      if (mergeResult.conflictsRecorded.length > 0 && provenanceChanged) {
        await tx.paper.update({
          where: { id: lockedRecord.id },
          data: {
            metadataProvenance: serializedProvenanceJson,
          },
        });
      }

      return {
        action:
          extAttachment.attached || mergeResult.conflictsRecorded.length > 0
            ? "MERGED"
            : "UNCHANGED",
        paperId: lockedRecord.id,
        resolution,
        mergeResult,
        attachedExternalId: extAttachment.attached,
      };
    }

    const scalarColumnChanged = mergeResult.updatedFields.some((field) =>
      PERSISTED_PAPER_SCALAR_FIELDS.has(field),
    );
    const authorsNeedSync =
      mergeResult.updatedFields.includes("authors") &&
      hasPersistableAuthorDiff(
        lockedRecord.paperAuthors,
        mergeResult.paper.authors,
      );

    if (scalarColumnChanged || provenanceChanged) {
      await tx.paper.update({
        where: { id: lockedRecord.id },
        data: {
          doi: mergeResult.paper.doi,
          title: mergeResult.paper.title,
          abstract: mergeResult.paper.abstract,
          publicationYear: mergeResult.paper.publicationYear,
          publicationDate: isoDateStringToDate(
            mergeResult.paper.publicationDate,
          ),
          publisher: mergeResult.paper.publisher,
          journalName: mergeResult.paper.journalName,
          paperType: mergeResult.paper.paperType,
          language: mergeResult.paper.language,
          citationCount: mergeResult.paper.citationCount,
          openAccess: mergeResult.paper.openAccess.isOpenAccess,
          landingPageUrl: mergeResult.paper.landingPageUrl,
          metadataProvenance: serializedProvenanceJson,
        },
      });
    }

    if (authorsNeedSync) {
      const hasAuthorReplacementConflict = mergeResult.conflictsRecorded.some(
        (conflict) =>
          conflict.field === "authors" &&
          (conflict.resolution === "UPDATED_FROM_HIGHER_PRIORITY" ||
            conflict.resolution === "UPDATED_FROM_NEWER"),
      );
      await syncPaperAuthors(tx, lockedRecord.id, mergeResult.paper.authors, {
        replaceExisting: hasAuthorReplacementConflict,
      });
    }

    const dbChanged =
      scalarColumnChanged ||
      authorsNeedSync ||
      extAttachment.attached ||
      provenanceChanged;

    return {
      action: dbChanged ? "MERGED" : "UNCHANGED",
      paperId: lockedRecord.id,
      resolution,
      mergeResult,
      attachedExternalId: extAttachment.attached,
    };
  }

  // Status === "NEW": create Paper + PaperExternalId + Authors inside the same transaction.
  const initialState = createCanonicalPaperState(incoming);
  const initialProvenance = serializePaperProvenance({
    fieldAttribution: initialState.fieldAttribution,
    conflicts: initialState.conflicts,
  });

  const created = await tx.paper.create({
    data: {
      doi: initialState.doi,
      title: initialState.title,
      abstract: initialState.abstract,
      publicationYear: initialState.publicationYear,
      publicationDate: isoDateStringToDate(initialState.publicationDate),
      publisher: initialState.publisher,
      journalName: initialState.journalName,
      paperType: initialState.paperType,
      language: initialState.language,
      citationCount: initialState.citationCount,
      openAccess: initialState.openAccess.isOpenAccess,
      landingPageUrl: initialState.landingPageUrl,
      metadataProvenance: initialProvenance as unknown as Prisma.InputJsonValue,
      isCurated: false,
    },
  });

  await attachProviderExternalId(tx, {
    paperId: created.id,
    provider: incoming.provider,
    externalId: incoming.externalId,
    sourceUrl: incoming.provenance.sourceUrl ?? incoming.sourceUrl,
    syncedAt: new Date(incoming.provenance.retrievedAt),
  });

  if (initialState.authors.length > 0) {
    await syncPaperAuthors(tx, created.id, initialState.authors);
  }

  return {
    action: "CREATED",
    paperId: created.id,
    resolution,
    attachedExternalId: true,
  };
}

/**
 * Resolves, deduplicates, merges, and persists a single normalized paper payload
 * inside an atomic Prisma transaction with bounded P2002 race-condition recovery.
 */
export async function persistNormalizedPaper(
  rawIncoming: NormalizedPaperMetadata,
  deps?: PaperIdentityRepositoryDeps,
): Promise<PersistNormalizedPaperResult> {
  const incoming = normalizeCanonicalPaper(rawIncoming);
  const db = resolveDbClient(deps);
  const lockPapers = deps?.lockPapers ?? defaultLockPapers;
  const maxConflictRetries = deps?.maxConflictRetries ?? 1;

  for (let attempt = 0; attempt <= maxConflictRetries; attempt += 1) {
    try {
      return await db.$transaction((tx) =>
        runPersistTransaction(tx, incoming, lockPapers),
      );
    } catch (error) {
      if (isPrismaUniqueConstraintError(error) && attempt < maxConflictRetries) {
        continue;
      }
      if (isPrismaUniqueConstraintError(error)) {
        throw new AppError(
          "CONFLICT",
          "Concurrent paper persistence conflicted on a unique constraint.",
          { cause: error },
        );
      }
      throw error;
    }
  }

  throw new AppError(
    "CONFLICT",
    "Paper persistence exhausted unique constraint conflict retries.",
  );
}
