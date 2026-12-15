import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  getClientEnv,
  getServerEnv,
  parseClientEnv,
  parseServerEnv,
  resetServerEnvCacheForTests,
} from "@/config/env";

function readEnvExample(): Record<string, string> {
  const envPath = path.resolve(process.cwd(), ".env.example");
  const content = fs.readFileSync(envPath, "utf8");
  const record: Record<string, string> = {};

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }
    const eqIndex = line.indexOf("=");
    if (eqIndex === -1) {
      continue;
    }
    const key = line.slice(0, eqIndex).trim();
    const value = line.slice(eqIndex + 1).trim();
    record[key] = value;
  }

  return record;
}

describe("Knowvia Environment Validation (src/config/env.ts)", () => {
  afterEach(() => {
    resetServerEnvCacheForTests();
  });

  it("validates .env.example completely with expected MVP defaults", () => {
    const raw = readEnvExample();
    const client = parseClientEnv(raw);
    const server = parseServerEnv(raw);

    expect(client.NEXT_PUBLIC_APP_URL).toBe("http://localhost:3000");
    expect(server.DEFAULT_LOCALE).toBe("id");
    expect(server.POSTGRES_DB).toBe("knowvia");
    expect(server.POSTGRES_PORT).toBe(5432);
    expect(server.REDIS_PORT).toBe(6379);
    expect(server.S3_BUCKET_UPLOADS).toBe("knowvia-uploads");
    expect(server.S3_BUCKET_MEDIA).toBe("knowvia-media");
    expect(server.S3_FORCE_PATH_STYLE).toBe(true);
    expect(server.AI_PROVIDER).toBe("mock");
    expect(server.AI_EMBEDDING_DIM).toBe(1536);
    expect(server.GOOGLE_CLIENT_ID).toBeUndefined();
    expect(server.SEMANTIC_SCHOLAR_API_KEY).toBeUndefined();
  });

  it("parses boolean string 'false' accurately without JS truthiness coercion bug", () => {
    const raw = { ...readEnvExample(), S3_FORCE_PATH_STYLE: "false" };
    const parsed = parseServerEnv(raw);
    expect(parsed.S3_FORCE_PATH_STYLE).toBe(false);
  });

  it("rejects invalid URLs, wrong embedding dim, short secrets, and duplicate S3 buckets", () => {
    const base = readEnvExample();

    expect(() =>
      parseServerEnv({ ...base, DATABASE_URL: "http://localhost:5432/knowvia" }),
    ).toThrow(/DATABASE_URL/);

    expect(() =>
      parseServerEnv({ ...base, REDIS_URL: "http://localhost:6379" }),
    ).toThrow(/REDIS_URL/);

    expect(() =>
      parseServerEnv({ ...base, AI_EMBEDDING_DIM: "768" }),
    ).toThrow(/AI_EMBEDDING_DIM/);

    expect(() =>
      parseServerEnv({ ...base, S3_BUCKET_MEDIA: "knowvia-uploads" }),
    ).toThrow(/S3_BUCKET_MEDIA/);

    expect(() =>
      parseServerEnv({ ...base, POSTGRES_PORT: "70000" }),
    ).toThrow(/POSTGRES_PORT/);

    expect(() =>
      parseServerEnv({ ...base, GOOGLE_CLIENT_ID: "only-id-set" }),
    ).toThrow(/GOOGLE_CLIENT_SECRET/);
  });

  it("does not echo secret values when validation fails on secret length", () => {
    const base = readEnvExample();
    const leakedCandidate = "short-secret-value";

    let caughtMessage = "";
    try {
      parseServerEnv({ ...base, AUTH_SECRET: leakedCandidate });
    } catch (error) {
      caughtMessage = error instanceof Error ? error.message : String(error);
    }

    expect(caughtMessage).toContain("AUTH_SECRET");
    expect(caughtMessage).not.toContain(leakedCandidate);
  });

  it("isolates server secrets from browser bundles via runtime guard", () => {
    // Vitest runs with jsdom where `window` is defined, simulating client bundle evaluation.
    expect(typeof window).toBe("object");
    expect(() => getServerEnv()).toThrow(/Security violation/i);

    const client = getClientEnv();
    expect(client.NEXT_PUBLIC_APP_URL).toBe("http://localhost:3000");
  });
});
