import type { NextRequest } from "next/server";
import {
  checkRedisHealth,
  sanitizeRedisErrorMessage,
} from "@/infrastructure/cache/redis";
import { checkPrismaHealth } from "@/infrastructure/database/prisma";
import { apiSuccess } from "@/lib/api/response";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger";

export type ServiceHealthState = "ok" | "error";

export interface SystemHealthStatus {
  db: ServiceHealthState;
  redis: ServiceHealthState;
}

export interface HealthCheckDeps {
  checkDb?: () => Promise<boolean>;
  checkRedis?: () => Promise<boolean>;
}

/**
 * Performs read-only connectivity checks against PostgreSQL (`SELECT 1`)
 * and Redis (`PING`) without mutating any data.
 */
export async function checkSystemHealth(
  deps: HealthCheckDeps = {},
): Promise<SystemHealthStatus> {
  const checkDb = deps.checkDb ?? (() => checkPrismaHealth());
  const checkRedis = deps.checkRedis ?? (() => checkRedisHealth());

  const [dbResult, redisResult] = await Promise.allSettled([
    checkDb(),
    checkRedis(),
  ]);

  const dbOk = dbResult.status === "fulfilled" && dbResult.value === true;
  const redisOk =
    redisResult.status === "fulfilled" && redisResult.value === true;

  if (!dbOk) {
    logger.error(
      {
        service: "postgres",
        reason:
          dbResult.status === "rejected"
            ? sanitizeRedisErrorMessage(dbResult.reason)
            : "Health probe returned false",
      },
      "Health check failed for PostgreSQL",
    );
  }

  if (!redisOk) {
    logger.error(
      {
        service: "redis",
        reason:
          redisResult.status === "rejected"
            ? sanitizeRedisErrorMessage(redisResult.reason)
            : "Health probe returned false",
      },
      "Health check failed for Redis",
    );
  }

  return {
    db: dbOk ? "ok" : "error",
    redis: redisOk ? "ok" : "error",
  };
}

export async function handleHealthRequest(
  _req: NextRequest,
  ctx: { requestId: string },
  deps?: HealthCheckDeps,
) {
  const status = await checkSystemHealth(deps);

  if (status.db !== "ok" || status.redis !== "ok") {
    throw new AppError(
      "SERVICE_UNAVAILABLE",
      "One or more core services are unavailable.",
      {
        statusCode: 503,
        details: [status],
      },
    );
  }

  return apiSuccess(status, { requestId: ctx.requestId });
}
