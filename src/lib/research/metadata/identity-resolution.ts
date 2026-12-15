import type {
  ExternalPaperProvider,
  NormalizedPaperMetadata,
} from "@/infrastructure/providers/provider.types";
import {
  normalizeAuthorName,
  normalizeDoi,
  normalizeOrcid,
  normalizeTitleForComparison,
} from "./normalization";

export interface PaperIdentityAuthorCandidate {
  name: string;
  normalizedName?: string | null;
  orcid?: string | null;
}

export interface PaperIdentityExternalIdCandidate {
  provider: ExternalPaperProvider;
  externalId: string;
}

export interface PaperIdentityCandidate {
  id: string;
  doi: string | null;
  title: string;
  publicationYear: number | null;
  isCurated: boolean;
  authors: ReadonlyArray<PaperIdentityAuthorCandidate>;
  externalIds: ReadonlyArray<PaperIdentityExternalIdCandidate>;
}

export type PaperMatchStrategy =
  | "DOI"
  | "PROVIDER_EXTERNAL_ID"
  | "CONSERVATIVE_BIBLIOGRAPHIC";

export type AmbiguousIdentityReason =
  | "MULTIPLE_DOI_CANDIDATES"
  | "MULTIPLE_EXTERNAL_ID_CANDIDATES"
  | "CONFLICTING_DOI"
  | "CROSS_CANDIDATE_ID_CONFLICT"
  | "TITLE_ONLY_WITHOUT_YEAR"
  | "MULTIPLE_BIBLIOGRAPHIC_CANDIDATES"
  | "SIMILAR_TITLE_INSUFFICIENT_CORROBORATION";

export type PaperIdentityResolution =
  | {
      status: "MATCHED";
      matchedPaperId: string;
      strategy: PaperMatchStrategy;
      confidence: "HIGH";
    }
  | {
      status: "AMBIGUOUS";
      candidatePaperIds: string[];
      reason: AmbiguousIdentityReason;
    }
  | {
      status: "NEW";
      reason: "NO_MATCHING_PAPER";
    };

function uniqueIds(candidates: ReadonlyArray<{ id: string }>): string[] {
  return Array.from(new Set(candidates.map((c) => c.id)));
}

function getTitleTokenSet(normalizedTitle: string): Set<string> {
  return new Set(
    normalizedTitle
      .split(" ")
      .map((token) => token.trim())
      .filter((token) => token.length >= 3),
  );
}

function computeTitleTokenJaccard(a: string, b: string): number {
  const setA = getTitleTokenSet(a);
  const setB = getTitleTokenSet(b);
  if (setA.size === 0 || setB.size === 0) {
    return 0;
  }

  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) {
      intersection += 1;
    }
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function extractSurnameToken(normalizedName: string): string | null {
  const parts = normalizedName
    .split(" ")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  if (parts.length === 0) {
    return null;
  }
  return parts[parts.length - 1] ?? null;
}

function hasAuthorCorroboration(
  incomingAuthors: NormalizedPaperMetadata["authors"],
  candidateAuthors: ReadonlyArray<PaperIdentityAuthorCandidate>,
): boolean {
  if (incomingAuthors.length === 0 || candidateAuthors.length === 0) {
    return false;
  }

  const incomingOrcids = new Set(
    incomingAuthors
      .map((a) => normalizeOrcid(a.orcid))
      .filter((o): o is string => o !== null),
  );
  for (const candAuthor of candidateAuthors) {
    const candOrcid = normalizeOrcid(candAuthor.orcid);
    if (candOrcid && incomingOrcids.has(candOrcid)) {
      return true;
    }
  }

  const incomingNormalizedNames = new Set(
    incomingAuthors
      .map((a) => a.normalizedName || normalizeAuthorName(a.name))
      .filter((name) => name.length > 0),
  );
  for (const candAuthor of candidateAuthors) {
    const candNorm =
      candAuthor.normalizedName && candAuthor.normalizedName.trim().length > 0
        ? normalizeAuthorName(candAuthor.normalizedName)
        : normalizeAuthorName(candAuthor.name);
    if (candNorm && incomingNormalizedNames.has(candNorm)) {
      return true;
    }
  }

  // Fallback: check matching first-author normalized surname when both lists have at least 1 author.
  const firstIncoming = incomingAuthors[0];
  const firstCandidate = candidateAuthors[0];
  if (firstIncoming && firstCandidate) {
    const incomingSurname = extractSurnameToken(
      firstIncoming.normalizedName || normalizeAuthorName(firstIncoming.name),
    );
    const candidateSurname = extractSurnameToken(
      normalizeAuthorName(firstCandidate.normalizedName ?? firstCandidate.name),
    );
    if (
      incomingSurname &&
      candidateSurname &&
      incomingSurname.length >= 3 &&
      incomingSurname === candidateSurname
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Resolves whether an incoming normalized paper matches an existing paper,
 * introduces a genuine new paper, or requires conservative manual disambiguation (`AMBIGUOUS`).
 *
 * Priority hierarchy:
 * 1. Exact canonical DOI match.
 * 2. Exact `(provider, externalId)` match (guarded against conflicting DOIs).
 * 3. Conservative bibliographic match (exact normalized title + exact year + author/ORCID corroboration).
 *
 * Never auto-merges on title similarity alone or when publication year is missing.
 */
export function resolvePaperIdentity(
  incoming: NormalizedPaperMetadata,
  candidates: ReadonlyArray<PaperIdentityCandidate>,
): PaperIdentityResolution {
  const incomingDoi = normalizeDoi(incoming.doi);
  const incomingExtMatches = candidates.filter((candidate) =>
    candidate.externalIds.some(
      (ext) =>
        ext.provider === incoming.provider &&
        ext.externalId === incoming.externalId,
    ),
  );

  // Priority 1: Exact canonical DOI match
  if (incomingDoi) {
    const doiMatches = candidates.filter(
      (candidate) => normalizeDoi(candidate.doi) === incomingDoi,
    );

    if (doiMatches.length > 1) {
      return {
        status: "AMBIGUOUS",
        candidatePaperIds: uniqueIds(doiMatches),
        reason: "MULTIPLE_DOI_CANDIDATES",
      };
    }

    if (doiMatches.length === 1) {
      const matched = doiMatches[0]!;
      const conflictingExtOwner = incomingExtMatches.find(
        (candidate) => candidate.id !== matched.id,
      );
      if (conflictingExtOwner) {
        return {
          status: "AMBIGUOUS",
          candidatePaperIds: uniqueIds([matched, conflictingExtOwner]),
          reason: "CROSS_CANDIDATE_ID_CONFLICT",
        };
      }

      return {
        status: "MATCHED",
        matchedPaperId: matched.id,
        strategy: "DOI",
        confidence: "HIGH",
      };
    }
  }

  // Priority 2: Exact (provider, externalId) match
  if (incomingExtMatches.length > 1) {
    return {
      status: "AMBIGUOUS",
      candidatePaperIds: uniqueIds(incomingExtMatches),
      reason: "MULTIPLE_EXTERNAL_ID_CANDIDATES",
    };
  }

  if (incomingExtMatches.length === 1) {
    const matched = incomingExtMatches[0]!;
    const matchedDoi = normalizeDoi(matched.doi);
    if (incomingDoi && matchedDoi && incomingDoi !== matchedDoi) {
      return {
        status: "AMBIGUOUS",
        candidatePaperIds: [matched.id],
        reason: "CONFLICTING_DOI",
      };
    }

    return {
      status: "MATCHED",
      matchedPaperId: matched.id,
      strategy: "PROVIDER_EXTERNAL_ID",
      confidence: "HIGH",
    };
  }

  // Priority 3: Conservative bibliographic matching
  const incomingTitle = normalizeTitleForComparison(incoming.title);
  if (incomingTitle.length === 0) {
    return { status: "NEW", reason: "NO_MATCHING_PAPER" };
  }

  // Never auto-merge if publicationYear is missing.
  if (incoming.publicationYear === null) {
    const titleMatchesWithoutYear = candidates.filter(
      (candidate) => normalizeTitleForComparison(candidate.title) === incomingTitle,
    );
    if (titleMatchesWithoutYear.length > 0) {
      return {
        status: "AMBIGUOUS",
        candidatePaperIds: uniqueIds(titleMatchesWithoutYear),
        reason: "TITLE_ONLY_WITHOUT_YEAR",
      };
    }
    return { status: "NEW", reason: "NO_MATCHING_PAPER" };
  }

  const sameYearExactTitle = candidates.filter(
    (candidate) =>
      candidate.publicationYear === incoming.publicationYear &&
      normalizeTitleForComparison(candidate.title) === incomingTitle,
  );

  if (sameYearExactTitle.length > 0) {
    const conflictingDoiCandidates = sameYearExactTitle.filter((candidate) => {
      const candDoi = normalizeDoi(candidate.doi);
      return Boolean(incomingDoi && candDoi && incomingDoi !== candDoi);
    });
    if (conflictingDoiCandidates.length > 0) {
      return {
        status: "AMBIGUOUS",
        candidatePaperIds: uniqueIds(conflictingDoiCandidates),
        reason: "CONFLICTING_DOI",
      };
    }

    const corroborated = sameYearExactTitle.filter((candidate) =>
      hasAuthorCorroboration(incoming.authors, candidate.authors),
    );

    if (corroborated.length > 1) {
      return {
        status: "AMBIGUOUS",
        candidatePaperIds: uniqueIds(corroborated),
        reason: "MULTIPLE_BIBLIOGRAPHIC_CANDIDATES",
      };
    }

    if (corroborated.length === 1) {
      return {
        status: "MATCHED",
        matchedPaperId: corroborated[0]!.id,
        strategy: "CONSERVATIVE_BIBLIOGRAPHIC",
        confidence: "HIGH",
      };
    }

    return {
      status: "AMBIGUOUS",
      candidatePaperIds: uniqueIds(sameYearExactTitle),
      reason: "SIMILAR_TITLE_INSUFFICIENT_CORROBORATION",
    };
  }

  // Detect high title token similarity in the same year -> flag as AMBIGUOUS rather than auto-merge
  const nearTitleSameYear = candidates.filter((candidate) => {
    if (candidate.publicationYear !== incoming.publicationYear) {
      return false;
    }
    const candTitle = normalizeTitleForComparison(candidate.title);
    if (candTitle.length === 0) {
      return false;
    }
    const jaccard = computeTitleTokenJaccard(incomingTitle, candTitle);
    return (
      jaccard >= 0.85 && hasAuthorCorroboration(incoming.authors, candidate.authors)
    );
  });

  if (nearTitleSameYear.length > 0) {
    return {
      status: "AMBIGUOUS",
      candidatePaperIds: uniqueIds(nearTitleSameYear),
      reason: "SIMILAR_TITLE_INSUFFICIENT_CORROBORATION",
    };
  }

  return {
    status: "NEW",
    reason: "NO_MATCHING_PAPER",
  };
}
