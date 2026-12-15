import type Redis from "ioredis";
import { logger } from "@/lib/logger";
import { getRedisClient, sanitizeRedisErrorMessage } from "./redis";

export type RateLimitFailMode = "closed" | "open";

export interface RateLimitConfig {
  key: string;
  limit: number;
  windowMs: number;
  keyPrefix?: string;
  failMode?: RateLimitFailMode;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: Date;
  retryAfterSeconds: number;
  degraded: boolean;
}

export interface RateLimiter {
  consume(config: RateLimitConfig): Promise<RateLimitResult>;
}

/**
 * Atomic fixed-window counter Lua script:
 * Increments the key and guarantees a millisecond TTL (`PEXPIRE`) on creation
 * or recovery if a previous crash left the key without an expiration.
 */
const RATE_LIMIT_LUA = `
local current = redis.call("INCR", KEYS[1])
if current == 1 then
  redis.call("PEXPIRE", KEYS[1], ARGV[1])
end
local ttl = redis.call("PTTL", KEYS[1])
if ttl < 0 then
  redis.call("PEXPIRE", KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return { current, ttl }
`;

export type RateLimitRedisClient = Pick<Redis, "eval">;

export class RedisRateLimiter implements RateLimiter {
  private readonly getClient: () => RateLimitRedisClient;

  constructor(clientProvider: () => RateLimitRedisClient = getRedisClient) {
    this.getClient = clientProvider;
  }

  async consume(config: RateLimitConfig): Promise<RateLimitResult> {
    if (!Number.isInteger(config.limit) || config.limit < 1) {
      throw new Error("Rate limit 'limit' must be a positive integer.");
    }
    if (!Number.isInteger(config.windowMs) || config.windowMs < 1000) {
      throw new Error("Rate limit 'windowMs' must be at least 1000 ms.");
    }

    const prefix = config.keyPrefix ?? "knowvia:ratelimit";
    const redisKey = `${prefix}:${config.key}`;
    const failMode: RateLimitFailMode = config.failMode ?? "closed";

    try {
      const client = this.getClient();
      const raw = (await client.eval(
        RATE_LIMIT_LUA,
        1,
        redisKey,
        String(config.windowMs),
      )) as [number | string, number | string];

      const current = Number(raw[0]);
      const ttlMs = Math.max(0, Number(raw[1]) || config.windowMs);
      const allowed = current <= config.limit;
      const remaining = Math.max(0, config.limit - current);
      const resetAt = new Date(Date.now() + ttlMs);
      const retryAfterSeconds = allowed ? 0 : Math.max(1, Math.ceil(ttlMs / 1000));

      return {
        allowed,
        limit: config.limit,
        remaining,
        resetAt,
        retryAfterSeconds,
        degraded: false,
      };
    } catch (error) {
      logger.error(
        {
          keyPrefix: prefix,
          failMode,
          error: sanitizeRedisErrorMessage(error),
        },
        "Redis rate limiter failure",
      );

      const resetAt = new Date(Date.now() + config.windowMs);
      const allowOnFailure = failMode === "open";

      return {
        allowed: allowOnFailure,
        limit: config.limit,
        remaining: allowOnFailure ? config.limit : 0,
        resetAt,
        retryAfterSeconds: allowOnFailure
          ? 0
          : Math.max(1, Math.ceil(config.windowMs / 1000)),
        degraded: true,
      };
    }
  }
}

export const rateLimiter = new RedisRateLimiter();
