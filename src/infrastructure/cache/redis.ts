import Redis, { type RedisOptions } from "ioredis";
import { getServerEnv } from "@/config/env";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger";

export interface ParsedRedisOptions {
  host: string;
  port: number;
  username?: string;
  password?: string;
  db: number;
  tls?: Record<string, never>;
  maxRetriesPerRequest: number | null;
  lazyConnect?: boolean;
  enableReadyCheck?: boolean;
}

const globalForRedis = globalThis as unknown as {
  __knowviaRedis?: Redis;
};

/**
 * Sanitizes error messages so Redis URLs or embedded credentials are never written to logs.
 */
export function sanitizeRedisErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw.replace(/rediss?:\/\/[^\s]+/gi, "redis://[REDACTED]");
}

/**
 * Parses `REDIS_URL` into structured connection options usable by both `ioredis` and BullMQ.
 */
export function parseRedisConnectionOptions(
  redisUrl: string,
  overrides: {
    maxRetriesPerRequest?: number | null;
    lazyConnect?: boolean;
    enableReadyCheck?: boolean;
  } = {},
): ParsedRedisOptions {
  let parsed: URL;
  try {
    parsed = new URL(redisUrl);
  } catch {
    throw new AppError("VALIDATION_ERROR", "Invalid REDIS_URL format.");
  }

  if (parsed.protocol !== "redis:" && parsed.protocol !== "rediss:") {
    throw new AppError(
      "VALIDATION_ERROR",
      "REDIS_URL must use redis:// or rediss:// protocol.",
    );
  }

  const port = parsed.port ? Number(parsed.port) : 6379;
  const dbSegment = parsed.pathname.replace(/^\//, "");
  const db = dbSegment.length > 0 ? Number(dbSegment) : 0;

  if (!Number.isInteger(db) || db < 0) {
    throw new AppError("VALIDATION_ERROR", "Invalid Redis database index.");
  }

  return {
    host: parsed.hostname,
    port,
    ...(parsed.username ? { username: decodeURIComponent(parsed.username) } : {}),
    ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}),
    db,
    ...(parsed.protocol === "rediss:" ? { tls: {} } : {}),
    maxRetriesPerRequest:
      overrides.maxRetriesPerRequest !== undefined
        ? overrides.maxRetriesPerRequest
        : 3,
    ...(overrides.lazyConnect !== undefined
      ? { lazyConnect: overrides.lazyConnect }
      : {}),
    ...(overrides.enableReadyCheck !== undefined
      ? { enableReadyCheck: overrides.enableReadyCheck }
      : {}),
  };
}

/**
 * Returns the lazily initialized global Redis singleton without leaking credentials.
 */
export function getRedisClient(): Redis {
  if (globalForRedis.__knowviaRedis) {
    return globalForRedis.__knowviaRedis;
  }

  const env = getServerEnv();
  const options = parseRedisConnectionOptions(env.REDIS_URL, {
    lazyConnect: true,
    maxRetriesPerRequest: 3,
    enableReadyCheck: true,
  });

  const client = new Redis(options as RedisOptions);

  client.on("error", (err) => {
    logger.error(
      {
        host: options.host,
        port: options.port,
        error: sanitizeRedisErrorMessage(err),
      },
      "Redis client error",
    );
  });

  client.on("close", () => {
    logger.warn({ host: options.host, port: options.port }, "Redis connection closed");
  });

  if (env.NODE_ENV !== "production") {
    globalForRedis.__knowviaRedis = client;
  }

  return client;
}

export async function checkRedisHealth(
  client: Pick<Redis, "ping"> = getRedisClient(),
): Promise<boolean> {
  const response = await client.ping();
  return response === "PONG";
}

export async function disconnectRedis(): Promise<void> {
  const client = globalForRedis.__knowviaRedis;
  if (!client) {
    return;
  }
  globalForRedis.__knowviaRedis = undefined;
  try {
    await client.quit();
  } catch {
    client.disconnect();
  }
}

export function setRedisClientForTests(client: Redis): void {
  globalForRedis.__knowviaRedis = client;
}

export function resetRedisClientForTests(): void {
  globalForRedis.__knowviaRedis = undefined;
}
