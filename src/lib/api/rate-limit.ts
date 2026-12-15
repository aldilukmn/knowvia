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
