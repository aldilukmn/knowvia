import type { NextRequest } from "next/server";
import { rateLimiter } from "@/infrastructure/cache/rate-limiter";
import { AppError } from "@/lib/errors/app-error";

export function resolveRequestClientIp(req: NextRequest): string {
  const forwardedFor = req.headers.get("x-forwarded-for");
  if (forwardedFor) {
    const firstIp = forwardedFor.split(",")[0]?.trim();
    if (firstIp) {
      return firstIp;
    }
  }

  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) {
    return realIp;
  }

  return "unknown";
}

/**
 * Enforces public endpoint rate limiting in `failMode: "open"` so search and
 * reading routes stay resilient if Redis temporarily degrades.
 */
export async function enforcePublicReadRateLimit(
  req: NextRequest,
  scope: string,
  limitPerMinute: number = 60,
): Promise<void> {
  const clientIp = resolveRequestClientIp(req);
  const result = await rateLimiter.consume({
    key: `${scope}:${clientIp}`,
    limit: limitPerMinute,
    windowMs: 60_000,
    failMode: "open",
  });

  if (!result.allowed) {
    throw new AppError(
      "RATE_LIMITED",
      "Too many requests. Please try again shortly.",
      {
        statusCode: 429,
        details: [
          {
            retryAfterSeconds: result.retryAfterSeconds,
            limit: result.limit,
          },
        ],
      },
    );
  }
}

/**
 * Enforces fail-closed rate limiting for authenticated mutation endpoints
 * (combining per-user and per-IP key scoping so Redis unavailability fails closed with 503).
 */
export async function enforceAuthenticatedMutationRateLimit(
  req: NextRequest,
  userId: string,
  scope: string,
  limit: number,
  windowMs: number = 3_600_000,
): Promise<void> {
  const clientIp = resolveRequestClientIp(req);
  const result = await rateLimiter.consume({
    key: `${scope}:user:${userId}:ip:${clientIp}`,
    limit,
    windowMs,
    failMode: "closed",
  });

  if (!result.allowed) {
    if (result.degraded) {
      throw new AppError(
        "SERVICE_UNAVAILABLE",
        "Request cannot be processed while rate limiting is recovering.",
        { statusCode: 503 },
      );
    }

    throw new AppError(
      "RATE_LIMITED",
      "Too many requests. Please try again later.",
      {
        statusCode: 429,
        details: [
          {
            retryAfterSeconds: result.retryAfterSeconds,
            limit: result.limit,
          },
        ],
      },
    );
  }
}

/**
 * Enforces fail-closed IP-scoped rate limiting for public POST mutation endpoints
 * (such as explicit external paper ingestion), rejecting with 503 if Redis degrades.
 */
export async function enforcePublicMutationRateLimit(
  req: NextRequest,
  scope: string,
  limit: number = 20,
  windowMs: number = 3_600_000,
): Promise<void> {
  const clientIp = resolveRequestClientIp(req);
  const result = await rateLimiter.consume({
    key: `${scope}:ip:${clientIp}`,
    limit,
    windowMs,
    failMode: "closed",
  });

  if (!result.allowed) {
    if (result.degraded) {
      throw new AppError(
        "SERVICE_UNAVAILABLE",
        "Request cannot be processed while rate limiting is recovering.",
        { statusCode: 503 },
      );
    }

    throw new AppError(
      "RATE_LIMITED",
      "Too many requests. Please try again later.",
      {
        statusCode: 429,
        details: [
          {
            retryAfterSeconds: result.retryAfterSeconds,
            limit: result.limit,
          },
        ],
      },
    );
  }
}

/**
 * Enforces `failMode: "open"` per-user+IP rate limiting for non-blocking
 * reading history tracking so Redis degradation never breaks reading UX.
 */
export async function enforceReadingHistoryRateLimit(
  req: NextRequest,
  userId: string,
  limitPerMinute: number = 120,
): Promise<void> {
  const clientIp = resolveRequestClientIp(req);
  const result = await rateLimiter.consume({
    key: `workspace:reading-history:user:${userId}:ip:${clientIp}`,
    limit: limitPerMinute,
    windowMs: 60_000,
    failMode: "open",
  });

  if (!result.allowed) {
    throw new AppError(
      "RATE_LIMITED",
      "Too many requests. Please try again shortly.",
      {
        statusCode: 429,
        details: [
          {
            retryAfterSeconds: result.retryAfterSeconds,
            limit: result.limit,
          },
        ],
      },
    );
  }
}
