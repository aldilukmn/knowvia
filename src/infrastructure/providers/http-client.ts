import type { Logger } from "pino";
import { logger as defaultLogger } from "@/lib/logger";
import {
  ResearchProviderError,
  isResearchProviderError,
  type ProviderErrorCategory,
} from "./provider.errors";
import type { ExternalPaperProvider } from "./provider.types";

export type FetchLike = (
  input: string | URL,
  init?: RequestInit,
) => Promise<Response>;

export type SleepLike = (ms: number, signal?: AbortSignal) => Promise<void>;

export interface ProviderHttpClientDeps {
  fetchFn?: FetchLike;
  sleepFn?: SleepLike;
  randomFn?: () => number;
  nowFn?: () => number;
  logger?: Pick<Logger, "info" | "warn" | "error">;
}

export interface ProviderHttpRequest {
  provider: ExternalPaperProvider;
  operation: string;
  url: string;
  allowedHosts: readonly string[];
  headers?: Record<string, string>;
  timeoutMs: number;
  maxRetries: number;
  baseBackoffMs: number;
  maxBackoffMs: number;
  maxRetryAfterMs: number;
  signal?: AbortSignal;
  requestId?: string;
}

/**
 * Parses an HTTP `Retry-After` header (integer seconds or HTTP-date) into milliseconds.
 */
export function parseRetryAfterMs(
  headerValue: string | null,
  nowMs: number = Date.now(),
): number | null {
  if (!headerValue) {
    return null;
  }

  const trimmed = headerValue.trim();
  if (trimmed.length === 0) {
    return null;
  }

  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isFinite(seconds) ? Math.max(0, seconds * 1000) : null;
  }

  const parsedDate = Date.parse(trimmed);
  if (Number.isNaN(parsedDate)) {
    return null;
  }

  return Math.max(0, parsedDate - nowMs);
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  if (signal?.aborted) {
    return Promise.reject(new DOMException("Aborted", "AbortError"));
  }

  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };

    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);

    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function computeJitteredBackoffMs(
  attemptIndex: number,
  baseBackoffMs: number,
  maxBackoffMs: number,
  randomFn: () => number,
): number {
  const exponential = Math.min(baseBackoffMs * 2 ** attemptIndex, maxBackoffMs);
  const clampedRandom = Math.min(1, Math.max(0, randomFn()));
  return Math.round(exponential * (0.5 + 0.5 * clampedRandom));
}

function classifyHttpStatus(status: number): {
  category: ProviderErrorCategory;
  retryable: boolean;
} {
  if (status === 404) {
    return { category: "NOT_FOUND", retryable: false };
  }
  if (status === 401 || status === 403) {
    return { category: "UNAUTHORIZED", retryable: false };
  }
  if (status === 408) {
    return { category: "TIMEOUT", retryable: true };
  }
  if (status === 429) {
    return { category: "RATE_LIMITED", retryable: true };
  }
  if (status >= 500 && status <= 599) {
    return { category: "UPSTREAM_ERROR", retryable: true };
  }
  return { category: "BAD_REQUEST", retryable: false };
}

function assertAllowedTargetUrl(
  rawUrl: string,
  provider: ExternalPaperProvider,
  operation: string,
  allowedHosts: readonly string[],
): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch (error) {
    throw new ResearchProviderError({
      provider,
      operation,
      category: "INVALID_INPUT",
      message: "Invalid provider target URL.",
      retryable: false,
      cause: error,
    });
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new ResearchProviderError({
      provider,
      operation,
      category: "INVALID_INPUT",
      message: `Disallowed URL protocol '${parsed.protocol}' for provider request.`,
      retryable: false,
    });
  }

  const normalizedAllowed = new Set(
    allowedHosts.map((host) => host.toLowerCase()),
  );
  if (!normalizedAllowed.has(parsed.hostname.toLowerCase())) {
    throw new ResearchProviderError({
      provider,
      operation,
      category: "INVALID_INPUT",
      message: `Target host '${parsed.hostname}' is outside provider allowlist.`,
      retryable: false,
    });
  }

  return parsed;
}

/**
 * Shared resilient HTTP JSON client for external research providers.
 * Provides host allowlisting, explicit timeout, AbortSignal propagation,
 * bounded retry with jitter / Retry-After, and sanitized structured logging.
 */
export class ProviderHttpClient {
  private readonly fetchFn: FetchLike;
  private readonly sleepFn: SleepLike;
  private readonly randomFn: () => number;
  private readonly nowFn: () => number;
  private readonly log: Pick<Logger, "info" | "warn" | "error">;

  constructor(deps: ProviderHttpClientDeps = {}) {
    this.fetchFn = deps.fetchFn ?? ((input, init) => fetch(input, init));
    this.sleepFn = deps.sleepFn ?? defaultSleep;
    this.randomFn = deps.randomFn ?? Math.random;
    this.nowFn = deps.nowFn ?? Date.now;
    this.log = deps.logger ?? defaultLogger;
  }

  async getJson<T = Record<string, unknown>>(
    request: ProviderHttpRequest,
  ): Promise<T> {
    const targetUrl = assertAllowedTargetUrl(
      request.url,
      request.provider,
      request.operation,
      request.allowedHosts,
    );

    const maxRetries = Math.min(Math.max(0, Math.trunc(request.maxRetries)), 5);
    const totalAttempts = 1 + maxRetries;
    const startedAt = this.nowFn();

    if (request.signal?.aborted) {
      throw new ResearchProviderError({
        provider: request.provider,
        operation: request.operation,
        category: "ABORTED",
        message: "Provider request aborted before execution.",
        retryable: false,
        attempts: 0,
      });
    }

    let lastError: ResearchProviderError | null = null;

    for (let attemptIndex = 0; attemptIndex < totalAttempts; attemptIndex++) {
      const attempt = attemptIndex + 1;
      const attemptStartedAt = this.nowFn();

      try {
        const response = await this.executeSingleAttempt(
          targetUrl.toString(),
          request,
          attempt,
        );

        if (response.ok) {
          const parsed = await this.parseJsonObject<T>(
            response,
            request.provider,
            request.operation,
            attempt,
          );
          this.log.info(
            {
              event: "provider.http_success",
              provider: request.provider,
              operation: request.operation,
              requestId: request.requestId,
              attempt,
              statusCode: response.status,
              durationMs: Math.max(0, this.nowFn() - startedAt),
            },
            "Research provider HTTP request succeeded",
          );
          return parsed;
        }

        const classified = classifyHttpStatus(response.status);
        const headerRetryAfter = parseRetryAfterMs(
          response.headers.get("retry-after"),
          this.nowFn(),
        );

        const exceedsRetryAfterCap =
          headerRetryAfter !== null && headerRetryAfter > request.maxRetryAfterMs;

        const retryable = classified.retryable && !exceedsRetryAfterCap;

        lastError = new ResearchProviderError({
          provider: request.provider,
          operation: request.operation,
          category: classified.category,
          statusCode: response.status,
          retryable,
          ...(headerRetryAfter !== null ? { retryAfterMs: headerRetryAfter } : {}),
          attempts: attempt,
          message: `Provider ${request.provider} responded with HTTP ${response.status} during ${request.operation}.`,
        });

        this.logFailure(
          request,
          lastError,
          attempt,
          this.nowFn() - attemptStartedAt,
        );

        if (!retryable || attempt >= totalAttempts) {
          throw lastError;
        }

        const delayMs =
          headerRetryAfter !== null
            ? Math.min(headerRetryAfter, request.maxRetryAfterMs)
            : computeJitteredBackoffMs(
                attemptIndex,
                request.baseBackoffMs,
                request.maxBackoffMs,
                this.randomFn,
              );

        await this.sleepWithAbort(delayMs, request, attempt);
      } catch (error) {
        if (isResearchProviderError(error)) {
          if (!error.retryable || attempt >= totalAttempts) {
            throw error;
          }
          lastError = error;

          const delayMs =
            error.retryAfterMs !== undefined
              ? Math.min(error.retryAfterMs, request.maxRetryAfterMs)
              : computeJitteredBackoffMs(
                  attemptIndex,
                  request.baseBackoffMs,
                  request.maxBackoffMs,
                  this.randomFn,
                );

          await this.sleepWithAbort(delayMs, request, attempt);
          continue;
        }

        throw error;
      }
    }

    throw (
      lastError ??
      new ResearchProviderError({
        provider: request.provider,
        operation: request.operation,
        category: "UPSTREAM_ERROR",
        message: "Provider request failed after exhausting retries.",
        attempts: totalAttempts,
      })
    );
  }

  private async executeSingleAttempt(
    url: string,
    request: ProviderHttpRequest,
    attempt: number,
  ): Promise<Response> {
    const attemptController = new AbortController();
    let timedOut = false;

    const onExternalAbort = () => {
      attemptController.abort();
    };

    if (request.signal) {
      if (request.signal.aborted) {
        throw new ResearchProviderError({
          provider: request.provider,
          operation: request.operation,
          category: "ABORTED",
          message: "Provider request aborted by caller.",
          retryable: false,
          attempts: attempt,
        });
      }
      request.signal.addEventListener("abort", onExternalAbort, { once: true });
    }

    const timeoutTimer = setTimeout(() => {
      timedOut = true;
      attemptController.abort();
    }, request.timeoutMs);

    const startedAt = this.nowFn();

    try {
      return await this.fetchFn(url, {
        method: "GET",
        headers: {
          Accept: "application/json",
          ...request.headers,
        },
        signal: attemptController.signal,
      });
    } catch (error) {
      const durationMs = Math.max(0, this.nowFn() - startedAt);
      if (request.signal?.aborted) {
        const abortErr = new ResearchProviderError({
          provider: request.provider,
          operation: request.operation,
          category: "ABORTED",
          message: `Provider ${request.provider} ${request.operation} aborted by caller.`,
          retryable: false,
          attempts: attempt,
          cause: error,
        });
        this.logFailure(request, abortErr, attempt, durationMs);
        throw abortErr;
      }

      if (timedOut) {
        const timeoutErr = new ResearchProviderError({
          provider: request.provider,
          operation: request.operation,
          category: "TIMEOUT",
          message: `Provider ${request.provider} ${request.operation} timed out after ${request.timeoutMs}ms.`,
          retryable: true,
          attempts: attempt,
          cause: error,
        });
        this.logFailure(request, timeoutErr, attempt, durationMs);
        throw timeoutErr;
      }

      const netErr = new ResearchProviderError({
        provider: request.provider,
        operation: request.operation,
        category: "NETWORK_ERROR",
        message: `Network error calling provider ${request.provider} during ${request.operation}.`,
        retryable: true,
        attempts: attempt,
        cause: error,
      });
      this.logFailure(request, netErr, attempt, durationMs);
      throw netErr;
    } finally {
      clearTimeout(timeoutTimer);
      request.signal?.removeEventListener("abort", onExternalAbort);
    }
  }

  private async parseJsonObject<T>(
    response: Response,
    provider: ExternalPaperProvider,
    operation: string,
    attempt: number,
  ): Promise<T> {
    let rawText: string;
    try {
      rawText = await response.text();
    } catch (error) {
      throw new ResearchProviderError({
        provider,
        operation,
        category: "INVALID_RESPONSE",
        statusCode: response.status,
        retryable: false,
        attempts: attempt,
        message: `Failed reading response body from provider ${provider}.`,
        cause: error,
      });
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch (error) {
      throw new ResearchProviderError({
        provider,
        operation,
        category: "INVALID_RESPONSE",
        statusCode: response.status,
        retryable: false,
        attempts: attempt,
        message: `Provider ${provider} returned malformed JSON.`,
        cause: error,
      });
    }

    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new ResearchProviderError({
        provider,
        operation,
        category: "INVALID_RESPONSE",
        statusCode: response.status,
        retryable: false,
        attempts: attempt,
        message: `Provider ${provider} returned an unexpected non-object JSON payload.`,
      });
    }

    return parsed as T;
  }

  private async sleepWithAbort(
    delayMs: number,
    request: ProviderHttpRequest,
    attempt: number,
  ): Promise<void> {
    try {
      await this.sleepFn(delayMs, request.signal);
    } catch (error) {
      throw new ResearchProviderError({
        provider: request.provider,
        operation: request.operation,
        category: "ABORTED",
        message: `Provider ${request.provider} retry backoff aborted by caller.`,
        retryable: false,
        attempts: attempt,
        cause: error,
      });
    }

    if (request.signal?.aborted) {
      throw new ResearchProviderError({
        provider: request.provider,
        operation: request.operation,
        category: "ABORTED",
        message: `Provider ${request.provider} retry aborted by caller.`,
        retryable: false,
        attempts: attempt,
      });
    }
  }

  private logFailure(
    request: ProviderHttpRequest,
    error: ResearchProviderError,
    attempt: number,
    durationMs: number,
  ): void {
    this.log.warn(
      {
        event: "provider.http_failure",
        provider: request.provider,
        operation: request.operation,
        requestId: request.requestId,
        attempt,
        statusCode: error.statusCode,
        category: error.category,
        retryable: error.retryable,
        durationMs: Math.max(0, durationMs),
      },
      "Research provider HTTP attempt failed",
    );
  }
}
