import type { FileAccessType } from "@prisma/client";

export type LicenseDecision =
  | {
      allowed: true;
      accessType: Extract<FileAccessType, "OPEN_ACCESS" | "PUBLIC_DOMAIN">;
      canonicalLicense: string;
    }
  | {
      allowed: false;
      reason: string;
      normalizedLicense: string | null;
    };

export interface LicenseEvaluationInput {
  license: string | null | undefined;
  oaStatus?: string | null | undefined;
  isOpenAccess?: boolean | null | undefined;
}

const SENSITIVE_QUERY_PARAM_EXACT = new Set([
  "token",
  "sig",
  "signature",
  "key",
  "apikey",
  "api_key",
  "auth",
  "session",
  "email",
  "mailto",
  "expires",
  "policy",
  "key-pair-id",
  "access_token",
  "refresh_token",
  "jwt",
]);

function normalizeLicenseString(raw: string | null | undefined): string | null {
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim().toLowerCase().replace(/\/+$/, "");
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Evaluates whether an external Open Access PDF may be downloaded and cached in
 * `knowvia-uploads` under the approved License Policy Option A allowlist:
 *   - Permitted: CC0, Public Domain, CC BY (explicitly excluding NC/ND/SA)
 *   - Link-out only: Bronze OA, Closed, unknown/missing, publisher-specific, CC BY-NC/ND/SA
 */
export function evaluateStorageLicensePolicy(
  input: LicenseEvaluationInput,
): LicenseDecision {
  const oaStatus = input.oaStatus?.trim().toLowerCase() ?? null;
  const normalized = normalizeLicenseString(input.license);

  if (oaStatus === "closed" || input.isOpenAccess === false) {
    return {
      allowed: false,
      reason: "CLOSED_ACCESS_LINK_OUT_ONLY",
      normalizedLicense: normalized,
    };
  }

  if (oaStatus === "bronze") {
    return {
      allowed: false,
      reason: "BRONZE_OA_LINK_OUT_ONLY",
      normalizedLicense: normalized,
    };
  }

  if (!normalized) {
    return {
      allowed: false,
      reason: "MISSING_OR_UNKNOWN_LICENSE",
      normalizedLicense: null,
    };
  }

  if (
    normalized === "cc0" ||
    normalized === "cc0-1.0" ||
    normalized === "cc0 1.0" ||
    normalized.startsWith("https://creativecommons.org/publicdomain/zero/") ||
    normalized.startsWith("http://creativecommons.org/publicdomain/zero/")
  ) {
    return {
      allowed: true,
      accessType: "PUBLIC_DOMAIN",
      canonicalLicense: "CC0-1.0",
    };
  }

  if (
    normalized === "pd" ||
    normalized === "public-domain" ||
    normalized === "publicdomain" ||
    normalized === "public domain" ||
    normalized.startsWith("https://creativecommons.org/publicdomain/mark/") ||
    normalized.startsWith("http://creativecommons.org/publicdomain/mark/")
  ) {
    return {
      allowed: true,
      accessType: "PUBLIC_DOMAIN",
      canonicalLicense: "Public-Domain",
    };
  }

  // Reject any derivative restriction (-nc, -nd, -sa) before matching CC BY.
  if (
    /(?:^|[-/\s])(nc|nd|sa)(?:$|[-/\s.\d])/i.test(normalized) ||
    normalized.includes("by-nc") ||
    normalized.includes("by-nd") ||
    normalized.includes("by-sa")
  ) {
    return {
      allowed: false,
      reason: "RESTRICTIVE_CC_LICENSE_LINK_OUT_ONLY",
      normalizedLicense: normalized,
    };
  }

  if (
    normalized === "cc-by" ||
    normalized === "cc by" ||
    /^cc-by-\d+(\.\d+)?$/.test(normalized) ||
    /^https?:\/\/creativecommons\.org\/licenses\/by\/[^/]+(?:\/[a-z]{2})?$/.test(
      normalized,
    ) ||
    normalized === "https://creativecommons.org/licenses/by"
  ) {
    const versionMatch = /(\d+\.\d+)/.exec(normalized);
    return {
      allowed: true,
      accessType: "OPEN_ACCESS",
      canonicalLicense: versionMatch ? `CC-BY-${versionMatch[1]}` : "CC-BY",
    };
  }

  return {
    allowed: false,
    reason: "UNVERIFIED_OR_DISALLOWED_LICENSE",
    normalizedLicense: normalized,
  };
}

/**
 * Produces a safe `sanitizedProvenanceUrl` suitable for `PaperFile.sourceUrl` and `AuditLog`.
 * - Never embeds credentials or fragments.
 * - Strips ephemeral/signed/token query parameters (`token`, `sig`, `x-amz-*`, `x-goog-*`, etc.).
 * - Falls back to `fallbackLandingUrl` if the raw download URL loses essential signed blob parameters.
 * IMPORTANT: Never reuse the returned sanitized URL as an HTTP download URL if stripping altered it.
 */
export function sanitizeProvenanceUrl(
  rawUrl: string | null | undefined,
  fallbackLandingUrl?: string | null | undefined,
): string | null {
  const cleanSingleUrl = (candidate: string): { url: string; stripped: boolean } | null => {
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        return null;
      }

      parsed.username = "";
      parsed.password = "";
      parsed.hash = "";

      let stripped = false;
      const keysToDelete: string[] = [];
      for (const [paramKey] of parsed.searchParams.entries()) {
        const lower = paramKey.toLowerCase();
        if (
          SENSITIVE_QUERY_PARAM_EXACT.has(lower) ||
          lower.startsWith("x-amz-") ||
          lower.startsWith("x-goog-")
        ) {
          keysToDelete.push(paramKey);
        }
      }

      for (const key of keysToDelete) {
        parsed.searchParams.delete(key);
        stripped = true;
      }

      const serialized = parsed.toString();
      if (serialized.length > 2048) {
        return null;
      }

      return { url: serialized, stripped };
    } catch {
      return null;
    }
  };

  if (rawUrl) {
    const cleaned = cleanSingleUrl(rawUrl);
    if (cleaned) {
      if (cleaned.stripped && fallbackLandingUrl) {
        const cleanedFallback = cleanSingleUrl(fallbackLandingUrl);
        if (cleanedFallback && !cleanedFallback.stripped) {
          return cleanedFallback.url;
        }
      }
      return cleaned.url;
    }
  }

  if (fallbackLandingUrl) {
    const cleanedFallback = cleanSingleUrl(fallbackLandingUrl);
    if (cleanedFallback) {
      return cleanedFallback.url;
    }
  }

  return null;
}
