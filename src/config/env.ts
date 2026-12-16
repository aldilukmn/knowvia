import { z } from "zod";

type RawEnv = Record<string, string | undefined>;

const emptyToUndefined = (value: unknown): unknown => {
  if (typeof value === "string" && value.trim() === "") {
    return undefined;
  }
  return value;
};

const optionalNonEmptyString = z.preprocess(
  emptyToUndefined,
  z.string().trim().min(1).optional(),
);

const optionalEmail = z.preprocess(
  emptyToUndefined,
  z.string().trim().email("Must be a valid email address").optional(),
);

const booleanStringSchema = z.preprocess((value) => {
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true" || normalized === "1") {
      return true;
    }
    if (normalized === "false" || normalized === "0") {
      return false;
    }
  }
  return value;
}, z.boolean({ message: "Must be a boolean ('true' or 'false')" }));

const portSchema = z.coerce
  .number()
  .int("Port must be an integer")
  .min(1, "Port must be between 1 and 65535")
  .max(65535, "Port must be between 1 and 65535");

function urlWithProtocols(protocols: readonly string[], label: string) {
  return z
    .string()
    .trim()
    .url(`${label} must be a valid URL`)
    .refine((rawUrl) => {
      try {
        const parsed = new URL(rawUrl);
        return protocols.includes(parsed.protocol);
      } catch {
        return false;
      }
    }, `${label} must use protocol: ${protocols.join(" or ")}`);
}

/**
 * Client-safe environment schema (`NEXT_PUBLIC_*` only).
 * Safe to evaluate in both browser and server contexts.
 */
export const clientEnvSchema = z.object({
  NEXT_PUBLIC_APP_URL: urlWithProtocols(
    ["http:", "https:"],
    "NEXT_PUBLIC_APP_URL",
  ).default("http://localhost:3000"),
});

/**
 * Server-only environment schema for Knowvia backend, infrastructure, auth, and AI config.
 * Never import or evaluate `getServerEnv()` inside client components.
 */
export const serverEnvSchema = clientEnvSchema
  .extend({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    DEFAULT_LOCALE: z.enum(["id", "en"]).default("id"),
    LOG_LEVEL: z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
      .default("debug"),

    // PostgreSQL + pgvector
    POSTGRES_DB: z.string().trim().min(1).default("knowvia"),
    POSTGRES_USER: z.string().trim().min(1).default("knowvia"),
    POSTGRES_PASSWORD: z
      .string()
      .min(1, "POSTGRES_PASSWORD is required"),
    POSTGRES_PORT: portSchema.default(5432),
    DATABASE_URL: urlWithProtocols(
      ["postgresql:", "postgres:"],
      "DATABASE_URL",
    ),

    // Redis
    REDIS_PORT: portSchema.default(6379),
    REDIS_URL: urlWithProtocols(["redis:", "rediss:"], "REDIS_URL"),

    // MinIO / S3
    MINIO_API_PORT: portSchema.default(9000),
    MINIO_CONSOLE_PORT: portSchema.default(9001),
    S3_ENDPOINT: urlWithProtocols(["http:", "https:"], "S3_ENDPOINT"),
    S3_REGION: z.string().trim().min(1).default("us-east-1"),
    S3_ACCESS_KEY_ID: z
      .string()
      .trim()
      .min(3, "S3_ACCESS_KEY_ID must be at least 3 characters"),
    S3_SECRET_ACCESS_KEY: z
      .string()
      .min(8, "S3_SECRET_ACCESS_KEY must be at least 8 characters"),
    S3_BUCKET_UPLOADS: z
      .string()
      .trim()
      .min(3, "S3_BUCKET_UPLOADS must be at least 3 characters")
      .default("knowvia-uploads"),
    S3_BUCKET_MEDIA: z
      .string()
      .trim()
      .min(3, "S3_BUCKET_MEDIA must be at least 3 characters")
      .default("knowvia-media"),
    S3_FORCE_PATH_STYLE: booleanStringSchema.default(true),

    // Auth.js v5
    AUTH_SECRET: z
      .string()
      .min(32, "AUTH_SECRET must be at least 32 characters"),
    AUTH_URL: urlWithProtocols(["http:", "https:"], "AUTH_URL").default(
      "http://localhost:3000",
    ),
    AUTH_GOOGLE_ID: optionalNonEmptyString,
    AUTH_GOOGLE_SECRET: optionalNonEmptyString,
    GOOGLE_CLIENT_ID: optionalNonEmptyString,
    GOOGLE_CLIENT_SECRET: optionalNonEmptyString,

    // AI Engine
    AI_PROVIDER: z
      .enum(["mock", "openai", "anthropic", "gemini"])
      .default("mock"),
    AI_MODEL_DEFAULT: z.string().trim().min(1).default("mock-research-v1"),
    AI_EMBEDDING_DIM: z.coerce
      .number()
      .int("AI_EMBEDDING_DIM must be an integer")
      .refine(
        (dim) => dim === 1536,
        "AI_EMBEDDING_DIM must be 1536 for MVP pgvector(1536) compatibility",
      )
      .default(1536),
    AI_PROMPT_VERSION: z.string().trim().min(1).default("v1.0.0"),

    // Research Providers
    OPENALEX_MAILTO: optionalEmail,
    CROSSREF_MAILTO: optionalEmail,
    UNPAYWALL_EMAIL: optionalEmail,
    SEMANTIC_SCHOLAR_API_KEY: optionalNonEmptyString,
    PUBMED_API_KEY: optionalNonEmptyString,

    // SEO Verification
    GOOGLE_SITE_VERIFICATION: optionalNonEmptyString,
  })
  .refine(
    (env) => env.S3_BUCKET_UPLOADS !== env.S3_BUCKET_MEDIA,
    {
      message:
        "S3_BUCKET_UPLOADS and S3_BUCKET_MEDIA must be separate buckets to protect private uploads",
      path: ["S3_BUCKET_MEDIA"],
    },
  )
  .refine(
    (env) =>
      Boolean(env.AUTH_GOOGLE_ID) === Boolean(env.AUTH_GOOGLE_SECRET),
    {
      message:
        "AUTH_GOOGLE_ID and AUTH_GOOGLE_SECRET must either both be set or both be omitted",
      path: ["AUTH_GOOGLE_SECRET"],
    },
  )
  .refine(
    (env) =>
      Boolean(env.GOOGLE_CLIENT_ID) === Boolean(env.GOOGLE_CLIENT_SECRET),
    {
      message:
        "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must either both be set or both be omitted",
      path: ["GOOGLE_CLIENT_SECRET"],
    },
  );

export type ClientEnv = z.infer<typeof clientEnvSchema>;
export type ServerEnv = z.infer<typeof serverEnvSchema>;

function formatZodIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const key = issue.path.length > 0 ? issue.path.join(".") : "env";
      return `- ${key}: ${issue.message}`;
    })
    .join("\n");
}

/**
 * Validates and returns public client environment variables (`NEXT_PUBLIC_*`).
 */
export function parseClientEnv(raw: RawEnv): ClientEnv {
  const result = clientEnvSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(
      `Invalid Knowvia client environment configuration:\n${formatZodIssues(result.error)}`,
    );
  }
  return result.data;
}

/**
 * Validates and returns server environment variables without exposing secret values in error messages.
 */
export function parseServerEnv(raw: RawEnv): ServerEnv {
  const result = serverEnvSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(
      `Invalid Knowvia server environment configuration:\n${formatZodIssues(result.error)}`,
    );
  }
  return result.data;
}

/**
 * Reads only explicitly referenced `NEXT_PUBLIC_*` variables for safe use in browser/client code.
 */
export function getClientEnv(): ClientEnv {
  return parseClientEnv({
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
  });
}

let cachedServerEnv: ServerEnv | null = null;

/**
 * Lazily validates and caches server-only environment configuration.
 * Throws immediately if invoked in a browser bundle (`typeof window !== "undefined"`).
 */
export function getServerEnv(): ServerEnv {
  if (typeof window !== "undefined") {
    throw new Error(
      "Security violation: getServerEnv() must never be called in client-side browser code.",
    );
  }
  if (!cachedServerEnv) {
    cachedServerEnv = parseServerEnv(process.env);
  }
  return cachedServerEnv;
}

export function resetServerEnvCacheForTests(): void {
  cachedServerEnv = null;
}
