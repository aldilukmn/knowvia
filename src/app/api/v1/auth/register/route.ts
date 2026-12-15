import type { NextRequest } from "next/server";
import { rateLimiter } from "@/infrastructure/cache/rate-limiter";
import { apiSuccess } from "@/lib/api/response";
import { withApiHandler } from "@/lib/api/with-api-handler";
import { registerUser } from "@/lib/auth/register";
import { AppError } from "@/lib/errors/app-error";

export const dynamic = "force-dynamic";

const REGISTER_LIMIT_PER_MINUTE = 10;
const REGISTER_WINDOW_MS = 60_000;

function resolveClientIp(req: NextRequest): string {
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

export const POST = withApiHandler(async (req, { requestId }) => {
  const clientIp = resolveClientIp(req);
  const rateLimit = await rateLimiter.consume({
    key: `auth:register:${clientIp}`,
    limit: REGISTER_LIMIT_PER_MINUTE,
    windowMs: REGISTER_WINDOW_MS,
    failMode: "closed",
  });

  if (!rateLimit.allowed) {
    if (rateLimit.degraded) {
      throw new AppError(
        "SERVICE_UNAVAILABLE",
        "Registration is temporarily unavailable while rate-limiting service recovers.",
        { statusCode: 503 },
      );
    }

    throw new AppError(
      "RATE_LIMITED",
      "Too many registration attempts. Please try again later.",
      {
        statusCode: 429,
        details: [
          {
            retryAfterSeconds: rateLimit.retryAfterSeconds,
            limit: rateLimit.limit,
          },
        ],
      },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new AppError("VALIDATION_ERROR", "Request body must be valid JSON.", {
      statusCode: 400,
    });
  }

  const user = await registerUser(body);

  return apiSuccess(
    {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        preferredLanguage: user.preferredLanguage,
        roles: user.roles,
        createdAt: user.createdAt.toISOString(),
      },
    },
    {
      requestId,
      status: 201,
    },
  );
});
