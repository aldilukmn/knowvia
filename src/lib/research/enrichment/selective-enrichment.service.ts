import type { PaperProvider } from "@prisma/client";
import {
  persistNormalizedPaper,
  type PaperIdentityDb,
} from "@/infrastructure/database/paper-identity.repository";
import { getPrismaClient } from "@/infrastructure/database/prisma";
import {
  createCrossrefProvider,
  createUnpaywallProvider,
  type UnpaywallProvider,
} from "@/infrastructure/providers";
import { isolateProviderCall } from "@/infrastructure/providers/provider.errors";
import type { ResearchProviderAdapter } from "@/infrastructure/providers/provider.interface";
import type { ExternalPaperProvider } from "@/infrastructure/providers/provider.types";
import { logger } from "@/lib/logger";

export interface EnrichmentEligibilityRecord {
  id: string;
  doi: string | null;
  publisher: string | null;
  journalName: string | null;
  publicationDate: Date | null;
  openAccess: boolean | null;
  isCurated: boolean;
  externalIds: Array<{ provider: PaperProvider }>;
  paperAuthors: Array<{ authorId: string }>;
}

export interface EnrichmentReadDb {
  paper: {
    findUnique(args: {
      where: { id: string };
      select: {
        id: true;
        doi: true;
        publisher: true;
        journalName: true;
        publicationDate: true;
        openAccess: true;
        isCurated: true;
        externalIds: { select: { provider: true } };
        paperAuthors: { select: { authorId: true } };
      };
    }): Promise<EnrichmentEligibilityRecord | null>;
  };
}

export interface SelectiveEnrichmentDeps {
  readDb?: EnrichmentReadDb;
  repoDb?: PaperIdentityDb;
  crossrefProvider?: ResearchProviderAdapter;
  unpaywallProvider?: Pick<
    UnpaywallProvider,
    "provider" | "fetchPaperByExternalId" | "hasConfiguredEmail"
  >;
}

export interface SelectiveEnrichmentSummary {
  paperId: string;
  attempted: ExternalPaperProvider[];
  succeeded: ExternalPaperProvider[];
  failed: ExternalPaperProvider[];
  updated: boolean;
}

/**
 * Determines whether Crossref DOI/bibliographic enrichment should run for a stored paper.
 * Never triggers when DOI is missing, paper is curated, Crossref is already linked, or
 * core formal bibliographic fields are already complete.
 */
export function shouldEnrichWithCrossref(
  record: EnrichmentEligibilityRecord,
): boolean {
  if (!record.doi || record.isCurated) {
    return false;
  }
  if (record.externalIds.some((ext) => ext.provider === "CROSSREF")) {
    return false;
  }
  const missingBibliographicField =
    !record.publisher ||
    !record.journalName ||
    !record.publicationDate ||
    record.paperAuthors.length === 0;
  return missingBibliographicField;
}

/**
 * Determines whether Unpaywall Open Access enrichment should run for a stored paper.
 * Only executes when DOI exists, paper is not curated, Unpaywall email is configured,
 * Unpaywall is not yet linked, and `openAccess` is still unknown (`null`).
 */
export function shouldEnrichWithUnpaywall(
  record: EnrichmentEligibilityRecord,
  hasConfiguredEmail: boolean,
): boolean {
  if (!record.doi || record.isCurated || !hasConfiguredEmail) {
    return false;
  }
  if (record.externalIds.some((ext) => ext.provider === "UNPAYWALL")) {
    return false;
  }
  return record.openAccess === null;
}

/**
 * Selectively enriches a persisted canonical paper via Crossref and/or Unpaywall.
 * Secondary provider failures are strictly isolated so available detail pages remain accessible.
 */
export async function enrichPaperSelectively(
  paperId: string,
  deps?: SelectiveEnrichmentDeps,
): Promise<SelectiveEnrichmentSummary> {
  const attempted: ExternalPaperProvider[] = [];
  const succeeded: ExternalPaperProvider[] = [];
  const failed: ExternalPaperProvider[] = [];
  let updated = false;

  if (
    !deps?.crossrefProvider &&
    !deps?.unpaywallProvider &&
    typeof process !== "undefined" &&
    process.env.KNOWVIA_E2E_MOCK_PROVIDERS === "1"
  ) {
    return { paperId, attempted, succeeded, failed, updated };
  }

  const readDb =
    deps?.readDb ?? (getPrismaClient() as unknown as EnrichmentReadDb);
  const record = await readDb.paper.findUnique({
    where: { id: paperId },
    select: {
      id: true,
      doi: true,
      publisher: true,
      journalName: true,
      publicationDate: true,
      openAccess: true,
      isCurated: true,
      externalIds: { select: { provider: true } },
      paperAuthors: { select: { authorId: true } },
    },
  });

  if (!record || !record.doi || record.isCurated) {
    return { paperId, attempted, succeeded, failed, updated };
  }

  const crossref = deps?.crossrefProvider ?? createCrossrefProvider();
  const unpaywall = deps?.unpaywallProvider ?? createUnpaywallProvider();

  if (shouldEnrichWithCrossref(record)) {
    attempted.push("CROSSREF");
    const outcome = await isolateProviderCall(
      "CROSSREF",
      "fetchPaperByExternalId",
      () => crossref.fetchPaperByExternalId(record.doi!),
    );
    if (outcome.ok && outcome.data) {
      try {
        const res = await persistNormalizedPaper(outcome.data, {
          db: deps?.repoDb,
        });
        succeeded.push("CROSSREF");
        if (res.action === "MERGED") {
          updated = true;
        }
      } catch (error) {
        failed.push("CROSSREF");
        logger.warn(
          {
            event: "research.enrichment.crossref_persist_failed",
            paperId,
            errorName: error instanceof Error ? error.name : "UnknownError",
          },
          "Crossref enrichment persistence failed cleanly; continuing with available paper metadata",
        );
      }
    } else if (!outcome.ok) {
      failed.push("CROSSREF");
      logger.warn(
        {
          event: "research.enrichment.crossref_failed",
          paperId,
          category: outcome.error.category,
        },
        "Selective Crossref enrichment failed cleanly without blocking paper detail",
      );
    } else {
      succeeded.push("CROSSREF");
    }
  }

  if (shouldEnrichWithUnpaywall(record, unpaywall.hasConfiguredEmail())) {
    attempted.push("UNPAYWALL");
    const outcome = await isolateProviderCall(
      "UNPAYWALL",
      "fetchPaperByExternalId",
      () => unpaywall.fetchPaperByExternalId(record.doi!),
    );
    if (outcome.ok && outcome.data) {
      try {
        const res = await persistNormalizedPaper(outcome.data, {
          db: deps?.repoDb,
        });
        succeeded.push("UNPAYWALL");
        if (res.action === "MERGED") {
          updated = true;
        }
      } catch (error) {
        failed.push("UNPAYWALL");
        logger.warn(
          {
            event: "research.enrichment.unpaywall_persist_failed",
            paperId,
            errorName: error instanceof Error ? error.name : "UnknownError",
          },
          "Unpaywall enrichment persistence failed cleanly; continuing with available paper metadata",
        );
      }
    } else if (!outcome.ok) {
      failed.push("UNPAYWALL");
      logger.warn(
        {
          event: "research.enrichment.unpaywall_failed",
          paperId,
          category: outcome.error.category,
        },
        "Selective Unpaywall enrichment failed cleanly without blocking paper detail",
      );
    } else {
      succeeded.push("UNPAYWALL");
    }
  }

  return {
    paperId,
    attempted,
    succeeded,
    failed,
    updated,
  };
}
