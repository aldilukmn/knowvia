import type { NextRequest } from "next/server";
import { getServerEnv } from "@/config/env";
import { AppError } from "@/lib/errors/app-error";

export interface SameOriginValidationResult {
  expectedOrigin: string;
  validatedBy: "origin" | "referer";
}

function parseStrictOrigin(rawHeaderValue: string): string | null {
  const trimmed = rawHeaderValue.trim();
  if (!trimmed || trimmed.toLowerCase() === "null") {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
      parsed.origin === "null"
    ) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Resolves the authoritative expected application origin strictly from
 * configured `NEXT_PUBLIC_APP_URL`, never trusting `Host` or `X-Forwarded-Host`.
 */
export function resolveConfiguredAppOrigin(overrideAppUrl?: string): string {
  const rawUrl = overrideAppUrl ?? getServerEnv().NEXT_PUBLIC_APP_URL;
  const origin = parseStrictOrigin(rawUrl);
  if (!origin) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Configured application origin is invalid.",
      { statusCode: 500 },
    );
  }
  return origin;
}

/**
 * Fail-closed same-origin verification for browser-triggered POST actions.
 * - Rejects `Origin: null`, cross-origin `Origin`, malformed `Origin`/`Referer`,
 *   and requests missing BOTH `Origin` and `Referer` with HTTP 403.
 */
export function assertSameOriginPostRequest(
  req: NextRequest,
  options?: { expectedAppUrl?: string },
): SameOriginValidationResult {
  const expectedOrigin = resolveConfiguredAppOrigin(options?.expectedAppUrl);
  const originHeader = req.headers.get("origin");

  if (originHeader !== null) {
    const parsedOrigin = parseStrictOrigin(originHeader);
    if (!parsedOrigin || parsedOrigin !== expectedOrigin) {
      throw new AppError(
        "FORBIDDEN",
        "Cross-origin or invalid Origin is not permitted for this request.",
        {
          statusCode: 403,
          details: [{ reason: "ORIGIN_MISMATCH" }],
        },
      );
    }
    return {
      expectedOrigin,
      validatedBy: "origin",
    };
  }

  const refererHeader = req.headers.get("referer");
  if (refererHeader !== null) {
    const parsedRefererOrigin = parseStrictOrigin(refererHeader);
    if (!parsedRefererOrigin || parsedRefererOrigin !== expectedOrigin) {
      throw new AppError(
        "FORBIDDEN",
        "Cross-origin or invalid Referer is not permitted for this request.",
        {
          statusCode: 403,
          details: [{ reason: "REFERER_MISMATCH" }],
        },
      );
    }
    return {
      expectedOrigin,
      validatedBy: "referer",
    };
  }

  throw new AppError(
    "FORBIDDEN",
    "Browser Origin or Referer verification failed: missing origin headers.",
    {
      statusCode: 403,
      details: [{ reason: "MISSING_ORIGIN_EVIDENCE" }],
    },
  );
}
