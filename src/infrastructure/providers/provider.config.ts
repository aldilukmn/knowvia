import { z } from "zod";

export const DEFAULT_OPENALEX_BASE_URL = "https://api.openalex.org";
export const DEFAULT_CROSSREF_BASE_URL = "https://api.crossref.org";
export const DEFAULT_UNPAYWALL_BASE_URL = "https://api.unpaywall.org";
export const DEFAULT_PROVIDER_TIMEOUT_MS = 8000;
export const DEFAULT_PROVIDER_MAX_RETRIES = 2;
export const DEFAULT_PROVIDER_BASE_BACKOFF_MS = 300;
export const DEFAULT_PROVIDER_MAX_BACKOFF_MS = 5000;
export const DEFAULT_PROVIDER_MAX_RETRY_AFTER_MS = 10000;
export const DEFAULT_USER_AGENT = "Knowvia/1.0 (+https://knowvia.app)";

export interface OpenAlexProviderConfig {
  baseUrl: string;
  mailto?: string;
  timeoutMs: number;
  maxRetries: number;
  baseBackoffMs: number;
  maxBackoffMs: number;
  maxRetryAfterMs: number;
  userAgent: string;
  allowedHosts: readonly string[];
}

const optionalMailtoSchema = z.preprocess((value) => {
  if (typeof value === "string" && value.trim() === "") {
    return undefined;
  }
  return value;
}, z.string().trim().email("OPENALEX_MAILTO must be a valid email address").optional());

function extractHostname(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`Provider baseUrl must use http: or https: protocol`);
  }
  return parsed.hostname.toLowerCase();
}

function readOptionalMailtoFromProcessEnv(): string | undefined {
  if (typeof process === "undefined" || !process.env) {
    return undefined;
  }
  const raw = process.env.OPENALEX_MAILTO;
  const parsed = optionalMailtoSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error("Invalid OPENALEX_MAILTO environment configuration");
  }
  return parsed.data;
}

/**
 * Resolves OpenAlex adapter configuration using safe defaults and optional `OPENALEX_MAILTO`.
 * Accepts explicit overrides so unit tests stay isolated from `process.env`.
 */
export function resolveOpenAlexConfig(
  overrides: Partial<OpenAlexProviderConfig> = {},
): OpenAlexProviderConfig {
  const baseUrl = (overrides.baseUrl ?? DEFAULT_OPENALEX_BASE_URL).replace(
    /\/+$/,
    "",
  );
  const hostFromBaseUrl = extractHostname(baseUrl);

  const mailto =
    overrides.mailto !== undefined
      ? optionalMailtoSchema.parse(overrides.mailto)
      : readOptionalMailtoFromProcessEnv();

  const allowedHosts =
    overrides.allowedHosts && overrides.allowedHosts.length > 0
      ? overrides.allowedHosts.map((host) => host.toLowerCase())
      : [hostFromBaseUrl];

  const maxRetries = Math.min(
    Math.max(0, Math.trunc(overrides.maxRetries ?? DEFAULT_PROVIDER_MAX_RETRIES)),
    5,
  );

  return {
    baseUrl,
    ...(mailto ? { mailto } : {}),
    timeoutMs: Math.max(
      1,
      Math.trunc(overrides.timeoutMs ?? DEFAULT_PROVIDER_TIMEOUT_MS),
    ),
    maxRetries,
    baseBackoffMs: Math.max(
      0,
      Math.trunc(overrides.baseBackoffMs ?? DEFAULT_PROVIDER_BASE_BACKOFF_MS),
    ),
    maxBackoffMs: Math.max(
      0,
      Math.trunc(overrides.maxBackoffMs ?? DEFAULT_PROVIDER_MAX_BACKOFF_MS),
    ),
    maxRetryAfterMs: Math.max(
      0,
      Math.trunc(
        overrides.maxRetryAfterMs ?? DEFAULT_PROVIDER_MAX_RETRY_AFTER_MS,
      ),
    ),
    userAgent: overrides.userAgent?.trim() || DEFAULT_USER_AGENT,
    allowedHosts,
  };
}

export interface CrossrefProviderConfig {
  baseUrl: string;
  mailto?: string;
  timeoutMs: number;
  maxRetries: number;
  baseBackoffMs: number;
  maxBackoffMs: number;
  maxRetryAfterMs: number;
  userAgent: string;
  allowedHosts: readonly string[];
}

export interface UnpaywallProviderConfig {
  baseUrl: string;
  email?: string;
  timeoutMs: number;
  maxRetries: number;
  baseBackoffMs: number;
  maxBackoffMs: number;
  maxRetryAfterMs: number;
  userAgent: string;
  allowedHosts: readonly string[];
}

function readOptionalEmailEnv(envKey: "OPENALEX_MAILTO" | "CROSSREF_MAILTO" | "UNPAYWALL_EMAIL"): string | undefined {
  if (typeof process === "undefined" || !process.env) {
    return undefined;
  }
  const raw = process.env[envKey];
  const parsed = optionalMailtoSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Invalid ${envKey} environment configuration`);
  }
  return parsed.data;
}

export function resolveCrossrefConfig(
  overrides: Partial<CrossrefProviderConfig> = {},
): CrossrefProviderConfig {
  const baseUrl = (overrides.baseUrl ?? DEFAULT_CROSSREF_BASE_URL).replace(
    /\/+$/,
    "",
  );
  const hostFromBaseUrl = extractHostname(baseUrl);
  const mailto = Object.prototype.hasOwnProperty.call(overrides, "mailto")
    ? optionalMailtoSchema.parse(overrides.mailto)
    : readOptionalEmailEnv("CROSSREF_MAILTO");

  const allowedHosts =
    overrides.allowedHosts && overrides.allowedHosts.length > 0
      ? overrides.allowedHosts.map((host) => host.toLowerCase())
      : [hostFromBaseUrl];

  return {
    baseUrl,
    ...(mailto ? { mailto } : {}),
    timeoutMs: Math.max(
      1,
      Math.trunc(overrides.timeoutMs ?? DEFAULT_PROVIDER_TIMEOUT_MS),
    ),
    maxRetries: Math.min(
      Math.max(0, Math.trunc(overrides.maxRetries ?? DEFAULT_PROVIDER_MAX_RETRIES)),
      5,
    ),
    baseBackoffMs: Math.max(
      0,
      Math.trunc(overrides.baseBackoffMs ?? DEFAULT_PROVIDER_BASE_BACKOFF_MS),
    ),
    maxBackoffMs: Math.max(
      0,
      Math.trunc(overrides.maxBackoffMs ?? DEFAULT_PROVIDER_MAX_BACKOFF_MS),
    ),
    maxRetryAfterMs: Math.max(
      0,
      Math.trunc(
        overrides.maxRetryAfterMs ?? DEFAULT_PROVIDER_MAX_RETRY_AFTER_MS,
      ),
    ),
    userAgent:
      overrides.userAgent?.trim() ||
      (mailto ? `Knowvia/1.0 (+https://knowvia.app; mailto:${mailto})` : DEFAULT_USER_AGENT),
    allowedHosts,
  };
}

export function resolveUnpaywallConfig(
  overrides: Partial<UnpaywallProviderConfig> = {},
): UnpaywallProviderConfig {
  const baseUrl = (overrides.baseUrl ?? DEFAULT_UNPAYWALL_BASE_URL).replace(
    /\/+$/,
    "",
  );
  const hostFromBaseUrl = extractHostname(baseUrl);
  const email = Object.prototype.hasOwnProperty.call(overrides, "email")
    ? optionalMailtoSchema.parse(overrides.email)
    : readOptionalEmailEnv("UNPAYWALL_EMAIL");

  const allowedHosts =
    overrides.allowedHosts && overrides.allowedHosts.length > 0
      ? overrides.allowedHosts.map((host) => host.toLowerCase())
      : [hostFromBaseUrl];

  return {
    baseUrl,
    ...(email ? { email } : {}),
    timeoutMs: Math.max(
      1,
      Math.trunc(overrides.timeoutMs ?? DEFAULT_PROVIDER_TIMEOUT_MS),
    ),
    maxRetries: Math.min(
      Math.max(0, Math.trunc(overrides.maxRetries ?? DEFAULT_PROVIDER_MAX_RETRIES)),
      5,
    ),
    baseBackoffMs: Math.max(
      0,
      Math.trunc(overrides.baseBackoffMs ?? DEFAULT_PROVIDER_BASE_BACKOFF_MS),
    ),
    maxBackoffMs: Math.max(
      0,
      Math.trunc(overrides.maxBackoffMs ?? DEFAULT_PROVIDER_MAX_BACKOFF_MS),
    ),
    maxRetryAfterMs: Math.max(
      0,
      Math.trunc(
        overrides.maxRetryAfterMs ?? DEFAULT_PROVIDER_MAX_RETRY_AFTER_MS,
      ),
    ),
    userAgent: overrides.userAgent?.trim() || DEFAULT_USER_AGENT,
    allowedHosts,
  };
}
