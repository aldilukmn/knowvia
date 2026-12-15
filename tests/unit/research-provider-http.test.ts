import { describe, expect, it, vi } from "vitest";
import {
  ProviderHttpClient,
  ResearchProviderError,
  parseRetryAfterMs,
} from "@/infrastructure/providers";

function createTestLogger() {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
}

function baseRequest(overrides: Partial<Parameters<ProviderHttpClient["getJson"]>[0]> = {}) {
  return {
    provider: "OPENALEX" as const,
    operation: "searchPapers",
    url: "https://api.openalex.org/works?search=retrieval",
    allowedHosts: ["api.openalex.org"],
    timeoutMs: 200,
    maxRetries: 2,
    baseBackoffMs: 100,
    maxBackoffMs: 1000,
    maxRetryAfterMs: 5000,
    ...overrides,
  };
}

describe("Phase 2.1: ProviderHttpClient Resilience & Security", () => {
  it("retries transient HTTP 5xx failures with jittered backoff and succeeds when upstream recovers", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(new Response("bad gateway", { status: 502 }))
      .mockResolvedValueOnce(new Response("service unavailable", { status: 503 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true, items: 2 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    const sleepCalls: number[] = [];
    const sleepFn = vi.fn(async (ms: number) => {
      sleepCalls.push(ms);
    });
    const logger = createTestLogger();

    const client = new ProviderHttpClient({
      fetchFn,
      sleepFn,
      randomFn: () => 1,
      nowFn: () => 1000,
      logger,
    });

    const data = await client.getJson<{ ok: boolean; items: number }>(
      baseRequest({ requestId: "req-5xx-recover" }),
    );

    expect(data).toEqual({ ok: true, items: 2 });
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(sleepCalls).toEqual([100, 200]);
    expect(logger.warn).toHaveBeenCalledTimes(2);
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "OPENALEX",
        operation: "searchPapers",
        requestId: "req-5xx-recover",
        statusCode: 200,
        attempt: 3,
      }),
      expect.any(String),
    );
  });

  it("respects Retry-After seconds and HTTP-date headers on HTTP 429 and fails fast if cap exceeded", async () => {
    // 1. Numeric Retry-After within cap
    const fetchRecover = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("rate limited", {
          status: 429,
          headers: { "Retry-After": "2" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true }), { status: 200 }),
      );
    const sleepRecover: number[] = [];
    const client = new ProviderHttpClient({
      fetchFn: fetchRecover,
      sleepFn: async (ms) => {
        sleepRecover.push(ms);
      },
      nowFn: () => 1_700_000_000_000,
      logger: createTestLogger(),
    });

    await expect(client.getJson(baseRequest())).resolves.toEqual({ ok: true });
    expect(sleepRecover).toEqual([2000]);

    // 2. HTTP-date parsing
    const nowMs = Date.UTC(2026, 11, 15, 10, 0, 0);
    expect(parseRetryAfterMs("Tue, 15 Dec 2026 10:00:04 GMT", nowMs)).toBe(4000);
    expect(parseRetryAfterMs("3", nowMs)).toBe(3000);
    expect(parseRetryAfterMs("invalid-date", nowMs)).toBeNull();

    // 3. Exceeds maxRetryAfterMs -> fails immediately without stalling retries
    const fetchLongCap = vi.fn().mockResolvedValue(
      new Response("too many requests", {
        status: 429,
        headers: { "Retry-After": "60" },
      }),
    );
    const sleepSpy = vi.fn();
    const cappedClient = new ProviderHttpClient({
      fetchFn: fetchLongCap,
      sleepFn: sleepSpy,
      logger: createTestLogger(),
    });

    await expect(
      cappedClient.getJson(baseRequest({ maxRetryAfterMs: 5000 })),
    ).rejects.toMatchObject({
      category: "RATE_LIMITED",
      statusCode: 429,
      retryAfterMs: 60000,
      attempts: 1,
    });
    expect(fetchLongCap).toHaveBeenCalledTimes(1);
    expect(sleepSpy).not.toHaveBeenCalled();
  });

  it("handles per-attempt request timeout and exhausts bounded retries", async () => {
    const fetchFn = vi.fn((_url: string | URL, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Timed out", "AbortError"));
        });
      });
    });

    const sleepFn = vi.fn(async () => {});
    const client = new ProviderHttpClient({
      fetchFn,
      sleepFn,
      logger: createTestLogger(),
    });

    let caught: unknown;
    try {
      await client.getJson(baseRequest({ timeoutMs: 15, maxRetries: 2 }));
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ResearchProviderError);
    expect(caught).toMatchObject({
      provider: "OPENALEX",
      category: "TIMEOUT",
      attempts: 3,
      retryable: true,
    });
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(sleepFn).toHaveBeenCalledTimes(2);
  });

  it("retries network failures cleanly and reports NETWORK_ERROR on exhaustion", async () => {
    const fetchFn = vi.fn().mockRejectedValue(new TypeError("fetch failed"));
    const sleepFn = vi.fn(async () => {});
    const client = new ProviderHttpClient({
      fetchFn,
      sleepFn,
      logger: createTestLogger(),
    });

    await expect(
      client.getJson(baseRequest({ maxRetries: 1 })),
    ).rejects.toMatchObject({
      category: "NETWORK_ERROR",
      attempts: 2,
      retryable: true,
    });
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(sleepFn).toHaveBeenCalledTimes(1);
  });

  it("does not retry permanent client errors (400, 401, 403, 404, 422) or malformed JSON", async () => {
    for (const [status, expectedCategory] of [
      [400, "BAD_REQUEST"],
      [401, "UNAUTHORIZED"],
      [403, "UNAUTHORIZED"],
      [404, "NOT_FOUND"],
      [422, "BAD_REQUEST"],
    ] as const) {
      const fetchFn = vi.fn().mockResolvedValue(
        new Response("sensitive upstream error payload", { status }),
      );
      const sleepFn = vi.fn();
      const client = new ProviderHttpClient({
        fetchFn,
        sleepFn,
        logger: createTestLogger(),
      });

      await expect(client.getJson(baseRequest())).rejects.toMatchObject({
        category: expectedCategory,
        statusCode: status,
        retryable: false,
        attempts: 1,
      });
      expect(fetchFn).toHaveBeenCalledTimes(1);
      expect(sleepFn).not.toHaveBeenCalled();
    }

    // Malformed JSON never retries and never leaks raw body text
    const badJsonFetch = vi
      .fn()
      .mockResolvedValue(new Response("{not-valid-json secret-leak", { status: 200 }));
    const sleepSpy = vi.fn();
    const jsonClient = new ProviderHttpClient({
      fetchFn: badJsonFetch,
      sleepFn: sleepSpy,
      logger: createTestLogger(),
    });

    let err: unknown;
    try {
      await jsonClient.getJson(baseRequest());
    } catch (caught) {
      err = caught;
    }
    expect(err).toMatchObject({
      category: "INVALID_RESPONSE",
      retryable: false,
      attempts: 1,
    });
    expect((err as ResearchProviderError).message).not.toContain("secret-leak");
    expect(badJsonFetch).toHaveBeenCalledTimes(1);
    expect(sleepSpy).not.toHaveBeenCalled();
  });

  it("propagates caller AbortSignal immediately without retrying", async () => {
    const controller = new AbortController();
    const fetchFn = vi.fn(
      (_url: string | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
    );

    const client = new ProviderHttpClient({
      fetchFn,
      logger: createTestLogger(),
    });

    const promise = client.getJson(
      baseRequest({ signal: controller.signal, timeoutMs: 5000, maxRetries: 2 }),
    );
    controller.abort();

    await expect(promise).rejects.toMatchObject({
      category: "ABORTED",
      retryable: false,
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("blocks disallowed target hosts and protocols before calling fetch", async () => {
    const fetchFn = vi.fn();
    const client = new ProviderHttpClient({
      fetchFn,
      logger: createTestLogger(),
    });

    await expect(
      client.getJson(
        baseRequest({
          url: "https://evil.attacker.local/steal",
          allowedHosts: ["api.openalex.org"],
        }),
      ),
    ).rejects.toMatchObject({
      category: "INVALID_INPUT",
      retryable: false,
    });

    await expect(
      client.getJson(
        baseRequest({
          url: "file:///etc/passwd",
          allowedHosts: ["api.openalex.org"],
        }),
      ),
    ).rejects.toMatchObject({
      category: "INVALID_INPUT",
      retryable: false,
    });

    expect(fetchFn).not.toHaveBeenCalled();
  });
});
