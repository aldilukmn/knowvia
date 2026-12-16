import {
  findPaperByProviderExternalId,
  persistNormalizedPaper,
  type PaperIdentityDb,
  type PaperIdentityTx,
  type PersistNormalizedPaperAction,
} from "@/infrastructure/database/paper-identity.repository";
import { getPrismaClient } from "@/infrastructure/database/prisma";
import type { LockPapersResult } from "@/infrastructure/database/locking";
import {
  createCrossrefProvider,
  createUnpaywallProvider,
  getPrimaryResearchProvider,
} from "@/infrastructure/providers";
import { isolateProviderCall } from "@/infrastructure/providers/provider.errors";
import type { ResearchProviderAdapter } from "@/infrastructure/providers/provider.interface";
import {
  ExternalPaperProviderSchema,
  ProviderExternalIdSchema,
  type ExternalPaperProvider,
  type NormalizedPaperMetadata,
} from "@/infrastructure/providers/provider.types";
import { AppError } from "@/lib/errors/app-error";
import {
  enrichPaperSelectively,
  type SelectiveEnrichmentDeps,
  type SelectiveEnrichmentSummary,
} from "@/lib/research/enrichment";
import type { PaperIdentityResolution } from "@/lib/research/metadata";

export interface ResolveAndIngestDeps {
  db?: PaperIdentityDb;
  lockPapers?: (
    tx: PaperIdentityTx,
    paperIds: readonly string[],
  ) => Promise<LockPapersResult>;
  primaryProvider?: ResearchProviderAdapter;
  crossrefProvider?: ResearchProviderAdapter;
  unpaywallProvider?: ResearchProviderAdapter;
  enrichmentDeps?: SelectiveEnrichmentDeps;
  skipSelectiveEnrichment?: boolean;
}

export type ResolveAndIngestResult =
  | {
      status: "READY";
      action: "REUSED" | Exclude<PersistNormalizedPaperAction, "AMBIGUOUS">;
      paperId: string;
      provider: ExternalPaperProvider;
      externalId: string;
      enrichment?: SelectiveEnrichmentSummary;
    }
  | {
      status: "AMBIGUOUS";
      action: "AMBIGUOUS";
      paperId: null;
      provider: ExternalPaperProvider;
      externalId: string;
      resolution: Extract<PaperIdentityResolution, { status: "AMBIGUOUS" }>;
      preview: NormalizedPaperMetadata;
    };

export type ExternalPaperPreviewResult =
  | {
      status: "IN_LIBRARY";
      paperId: string;
      provider: ExternalPaperProvider;
      externalId: string;
    }
  | {
      status: "EXTERNAL_PREVIEW";
      paperId: null;
      provider: ExternalPaperProvider;
      externalId: string;
      preview: NormalizedPaperMetadata;
    };

function parseExternalLookupInput(
  rawProvider: string,
  rawExternalId: string,
): { provider: ExternalPaperProvider; externalId: string } {
  const providerParse = ExternalPaperProviderSchema.safeParse(
    rawProvider.trim().toUpperCase(),
  );
  if (!providerParse.success) {
    throw new AppError("VALIDATION_ERROR", "Unsupported research provider.", {
      statusCode: 400,
    });
  }

  const extIdParse = ProviderExternalIdSchema.safeParse(rawExternalId);
  if (!extIdParse.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Invalid external paper identifier.",
      { statusCode: 400 },
    );
  }

  return {
    provider: providerParse.data,
    externalId: extIdParse.data,
  };
}

function selectProviderAdapter(
  provider: ExternalPaperProvider,
  deps?: ResolveAndIngestDeps,
): ResearchProviderAdapter {
  switch (provider) {
    case "OPENALEX":
      return deps?.primaryProvider ?? getPrimaryResearchProvider();
    case "CROSSREF":
      return deps?.crossrefProvider ?? createCrossrefProvider();
    case "UNPAYWALL":
      return deps?.unpaywallProvider ?? createUnpaywallProvider();
    case "SEMANTIC_SCHOLAR":
    case "PUBMED":
      throw new AppError(
        "VALIDATION_ERROR",
        `Provider '${provider}' is not yet enabled for detail ingestion.`,
        { statusCode: 400 },
      );
  }
}

async function fetchExternalMetadataReadOnly(
  provider: ExternalPaperProvider,
  externalId: string,
  deps?: ResolveAndIngestDeps,
): Promise<NormalizedPaperMetadata> {
  const adapter = selectProviderAdapter(provider, deps);
  const fetchOutcome = await isolateProviderCall(
    provider,
    "fetchPaperByExternalId",
    () => adapter.fetchPaperByExternalId(externalId),
  );

  if (!fetchOutcome.ok) {
    if (fetchOutcome.error.category === "INVALID_INPUT") {
      throw new AppError(
        "VALIDATION_ERROR",
        "External paper identifier failed provider validation.",
        { statusCode: 400 },
      );
    }
    throw new AppError(
      "SERVICE_UNAVAILABLE",
      "Unable to retrieve paper metadata from the external research provider.",
      { statusCode: 503 },
    );
  }

  if (!fetchOutcome.data) {
    throw new AppError(
      "NOT_FOUND",
      "Requested external paper could not be found.",
      { statusCode: 404 },
    );
  }

  return fetchOutcome.data;
}

/**
 * Strictly read-only preview/lookup for HTTP GET routes and crawlers.
 * Performs ZERO PostgreSQL writes and ZERO Crossref/Unpaywall secondary enrichment.
 */
export async function previewExternalPaperReadOnly(
  rawProvider: string,
  rawExternalId: string,
  deps?: ResolveAndIngestDeps,
): Promise<ExternalPaperPreviewResult> {
  const { provider, externalId } = parseExternalLookupInput(
    rawProvider,
    rawExternalId,
  );
  const db = deps?.db ?? (getPrismaClient() as unknown as PaperIdentityDb);

  const existing = await findPaperByProviderExternalId(
    db,
    provider,
    externalId,
  );
  if (existing) {
    return {
      status: "IN_LIBRARY",
      paperId: existing.id,
      provider,
      externalId,
    };
  }

  const preview = await fetchExternalMetadataReadOnly(
    provider,
    externalId,
    deps,
  );

  return {
    status: "EXTERNAL_PREVIEW",
    paperId: null,
    provider,
    externalId,
    preview,
  };
}

/**
 * Resolves an external paper detail request and performs idempotent, concurrency-safe
 * ingestion through Phase 2.2's `persistNormalizedPaper()` pipeline:
 * 1. Fast-path reuse if `(provider, externalId)` already exists in PostgreSQL.
 * 2. Fetch & normalize external metadata via provider-neutral adapter.
 * 3. Resolve & persist atomically (without creating records on `AMBIGUOUS`).
 * 4. Run selective, failure-isolated secondary enrichment (Crossref / Unpaywall).
 * Must only be invoked from explicit POST mutations, never from GET handlers.
 */
export async function resolveAndIngestExternalPaper(
  rawProvider: string,
  rawExternalId: string,
  deps?: ResolveAndIngestDeps,
): Promise<ResolveAndIngestResult> {
  const { provider, externalId } = parseExternalLookupInput(
    rawProvider,
    rawExternalId,
  );
  const db = deps?.db ?? (getPrismaClient() as unknown as PaperIdentityDb);

  const existing = await findPaperByProviderExternalId(
    db,
    provider,
    externalId,
  );
  if (existing) {
    return {
      status: "READY",
      action: "REUSED",
      paperId: existing.id,
      provider,
      externalId,
    };
  }

  const metadata = await fetchExternalMetadataReadOnly(
    provider,
    externalId,
    deps,
  );

  const persisted = await persistNormalizedPaper(metadata, {
    db,
    lockPapers: deps?.lockPapers,
  });

  if (persisted.action === "AMBIGUOUS" || !persisted.paperId) {
    return {
      status: "AMBIGUOUS",
      action: "AMBIGUOUS",
      paperId: null,
      provider,
      externalId,
      resolution: persisted.resolution as Extract<
        PaperIdentityResolution,
        { status: "AMBIGUOUS" }
      >,
      preview: metadata,
    };
  }

  let enrichment: SelectiveEnrichmentSummary | undefined;
  if (!deps?.skipSelectiveEnrichment) {
    enrichment = await enrichPaperSelectively(
      persisted.paperId,
      deps?.enrichmentDeps,
    );
  }

  return {
    status: "READY",
    action: persisted.action,
    paperId: persisted.paperId,
    provider,
    externalId,
    ...(enrichment ? { enrichment } : {}),
  };
}
