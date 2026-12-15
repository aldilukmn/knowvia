import { describe, expect, it, vi } from "vitest";
import {
  RedisRateLimiter,
  type RateLimitRedisClient,
} from "@/infrastructure/cache/rate-limiter";
import {
  parseRedisConnectionOptions,
  sanitizeRedisErrorMessage,
} from "@/infrastructure/cache/redis";

describe("Redis Client & Rate Limiter (Phase 1.5)", () => {
  it("parses REDIS_URL safely and strips credentials from error messages", () => {
    const parsed = parseRedisConnectionOptions(
      "rediss://default:super-secret@redis.knowvia.internal:6380/2",
      { maxRetriesPerRequest: null },
    );

    expect(parsed).toEqual({
      host: "redis.knowvia.internal",
      port: 6380,
      username: "default",
      password: "super-secret",
      db: 2,
      tls: {},
      maxRetriesPerRequest: null,
    });

    expect(() => parseRedisConnectionOptions("http://localhost:6379")).toThrow(
      /redis:\/\//,
    );

    const sanitized = sanitizeRedisErrorMessage(
      new Error("ECONNREFUSED redis://user:topsecret@127.0.0.1:6379"),
    );
    expect(sanitized).not.toContain("topsecret");
    expect(sanitized).toContain("redis://[REDACTED]");
  });

  it("enforces atomic rate limit window and reports remaining / resetAt accurately", async () => {
    const evalMock = vi
      .fn()
      .mockResolvedValueOnce([1, 60000])
      .mockResolvedValueOnce([3, 45000])
      .mockResolvedValueOnce([4, 42000]);

    const limiter = new RedisRateLimiter(
      () => ({ eval: evalMock }) as unknown as RateLimitRedisClient,
    );

    const r1 = await limiter.consume({
      key: "ip:127.0.0.1",
      limit: 3,
      windowMs: 60000,
    });
    expect(r1.allowed).toBe(true);
    expect(r1.remaining).toBe(2);
    expect(r1.retryAfterSeconds).toBe(0);
    expect(r1.degraded).toBe(false);
    expect(r1.resetAt).toBeInstanceOf(Date);

    const r2 = await limiter.consume({
      key: "ip:127.0.0.1",
      limit: 3,
      windowMs: 60000,
    });
    expect(r2.allowed).toBe(true);
    expect(r2.remaining).toBe(0);

    const r3 = await limiter.consume({
      key: "ip:127.0.0.1",
      limit: 3,
      windowMs: 60000,
    });
    expect(r3.allowed).toBe(false);
    expect(r3.remaining).toBe(0);
    expect(r3.retryAfterSeconds).toBe(42);
  });

  it("applies explicit fail-closed and fail-open strategies when Redis fails", async () => {
    const failingLimiter = new RedisRateLimiter(
      () =>
        ({
          eval: vi
            .fn()
            .mockRejectedValue(
              new Error("connect ECONNREFUSED redis://:pw@localhost:6379"),
            ),
        }) as unknown as RateLimitRedisClient,
    );

    const closed = await failingLimiter.consume({
      key: "auth:login",
      limit: 10,
      windowMs: 60000,
      failMode: "closed",
    });
    expect(closed.allowed).toBe(false);
    expect(closed.degraded).toBe(true);
    expect(closed.remaining).toBe(0);
    expect(closed.retryAfterSeconds).toBe(60);

    const opened = await failingLimiter.consume({
      key: "public:browse",
      limit: 60,
      windowMs: 60000,
      failMode: "open",
    });
    expect(opened.allowed).toBe(true);
    expect(opened.degraded).toBe(true);
    expect(opened.remaining).toBe(60);
    expect(opened.retryAfterSeconds).toBe(0);
  });
});
