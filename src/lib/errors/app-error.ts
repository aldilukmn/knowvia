export type AppErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "PAYLOAD_TOO_LARGE"
  | "UNSUPPORTED_MEDIA_TYPE"
  | "INVALID_STATE_TRANSITION"
  | "QUOTA_EXCEEDED"
  | "LICENSE_NOT_PERMITTED"
  | "CITATION_INTEGRITY_ERROR"
  | "PROVENANCE_INTEGRITY_ERROR"
  | "UNVERIFIED_EVIDENCE_BLOCKED"
  | "REJECTED_EVIDENCE_BLOCKED"
  | "RATE_LIMITED"
  | "INTERNAL_ERROR"
  | "SERVICE_UNAVAILABLE";

const ERROR_STATUS_MAP: Record<AppErrorCode, number> = {
  VALIDATION_ERROR: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  INVALID_STATE_TRANSITION: 422,
  QUOTA_EXCEEDED: 422,
  LICENSE_NOT_PERMITTED: 422,
  CITATION_INTEGRITY_ERROR: 422,
  PROVENANCE_INTEGRITY_ERROR: 422,
  UNVERIFIED_EVIDENCE_BLOCKED: 422,
  REJECTED_EVIDENCE_BLOCKED: 422,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
  SERVICE_UNAVAILABLE: 503,
};

export interface AppErrorOptions {
  statusCode?: number;
  details?: unknown[];
  cause?: unknown;
}

export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly statusCode: number;
  readonly details: unknown[];
  readonly isOperational = true;

  constructor(
    code: AppErrorCode,
    message: string,
    options: AppErrorOptions = {},
  ) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "AppError";
    this.code = code;
    this.statusCode = options.statusCode ?? ERROR_STATUS_MAP[code];
    this.details = options.details ?? [];
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}
