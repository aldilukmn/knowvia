import { AppError, type AppErrorCode } from "@/lib/errors/app-error";
import type { ExternalPaperProvider } from "./provider.types";

export type ProviderErrorCategory =
  | "INVALID_INPUT"
  | "NOT_FOUND"
  | "UNAUTHORIZED"
  | "BAD_REQUEST"
  | "RATE_LIMITED"
  | "UPSTREAM_ERROR"
  | "TIMEOUT"
  | "ABORTED"
  | "NETWORK_ERROR"
  | "INVALID_RESPONSE";

export interface ResearchProviderErrorOptions {
  provider: ExternalPaperProvider;
  operation: string;
  category: ProviderErrorCategory;
  message: string;
  publicMessage?: string;
  statusCode?: number;
  retryable?: boolean;
  retryAfterMs?: number;
  attempts?: number;
  cause?: unknown;
}

const CATEGORY_TO_APP_ERROR: Record<
  ProviderErrorCategory,
  { code: AppErrorCode; statusCode: number; publicMessage: string }
> = {
  INVALID_INPUT: {
    code: "VALIDATION_ERROR",
    statusCode: 400,
    publicMessage: "Invalid research provider request parameter.",
  },
  NOT_FOUND: {
    code: "NOT_FOUND",
    statusCode: 404,
    publicMessage: "Requested research record was not found.",
  },
  UNAUTHORIZED: {
    code: "SERVICE_UNAVAILABLE",
    statusCode: 503,
    publicMessage: "External research provider is temporarily unavailable.",
  },
  BAD_REQUEST: {
    code: "SERVICE_UNAVAILABLE",
    statusCode: 503,
    publicMessage: "External research provider rejected the query.",
  },
  RATE_LIMITED: {
    code: "RATE_LIMITED",
    statusCode: 429,
    publicMessage: "External research provider rate limit reached. Please try again shortly.",
  },
  UPSTREAM_ERROR: {
    code: "SERVICE_UNAVAILABLE",
    statusCode: 503,
    publicMessage: "External research provider is temporarily unavailable.",
  },
  TIMEOUT: {
    code: "SERVICE_UNAVAILABLE",
    statusCode: 503,
    publicMessage: "External research provider timed out. Please try again.",
  },
  ABORTED: {
    code: "SERVICE_UNAVAILABLE",
    statusCode: 503,
    publicMessage: "Research provider request was cancelled.",
  },
  NETWORK_ERROR: {
    code: "SERVICE_UNAVAILABLE",
    statusCode: 503,
    publicMessage: "Unable to reach external research provider.",
  },
  INVALID_RESPONSE: {
    code: "SERVICE_UNAVAILABLE",
    statusCode: 503,
    publicMessage: "External research provider returned an unexpected response.",
  },
};

/**
 * Normalized operational error thrown by external research provider adapters and HTTP clients.
 * Separates safe public error messages from internal diagnostic context.
 */
export class ResearchProviderError extends Error {
  readonly provider: ExternalPaperProvider;
  readonly operation: string;
  readonly category: ProviderErrorCategory;
  readonly statusCode?: number;
  readonly retryable: boolean;
  readonly retryAfterMs?: number;
  readonly attempts: number;
  readonly publicMessage: string;
  readonly isOperational = true;

  constructor(options: ResearchProviderErrorOptions) {
    super(
      options.message,
      options.cause !== undefined ? { cause: options.cause } : undefined,
    );
    this.name = "ResearchProviderError";
    this.provider = options.provider;
    this.operation = options.operation;
    this.category = options.category;
    this.statusCode = options.statusCode;
    this.retryable = options.retryable ?? false;
    this.retryAfterMs = options.retryAfterMs;
    this.attempts = options.attempts ?? 1;
    this.publicMessage =
      options.publicMessage ?? CATEGORY_TO_APP_ERROR[options.category].publicMessage;
  }

  /**
   * Converts this provider error into a client-safe `AppError` without leaking upstream payloads or URLs.
   */
  toAppError(): AppError {
    const mapped = CATEGORY_TO_APP_ERROR[this.category];
    return new AppError(mapped.code, this.publicMessage, {
      statusCode: mapped.statusCode,
      cause: this,
    });
  }
}

export function isResearchProviderError(
  error: unknown,
): error is ResearchProviderError {
  return error instanceof ResearchProviderError;
}

export type ProviderCallResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: ResearchProviderError };

/**
 * Executes an optional/enrichment provider operation in isolation so transient
 * or permanent provider failures degrade safely without aborting primary workflows.
 */
export async function isolateProviderCall<T>(
  provider: ExternalPaperProvider,
  operation: string,
  fn: () => Promise<T>,
): Promise<ProviderCallResult<T>> {
  try {
    const data = await fn();
    return { ok: true, data };
  } catch (error) {
    if (isResearchProviderError(error)) {
      return { ok: false, error };
    }

    return {
      ok: false,
      error: new ResearchProviderError({
        provider,
        operation,
        category: "UPSTREAM_ERROR",
        message: error instanceof Error ? error.message : "Unexpected provider error",
        retryable: false,
        cause: error,
      }),
    };
  }
}
