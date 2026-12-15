import { Prisma, PrismaClient } from "@prisma/client";
import { getServerEnv } from "@/config/env";
import { logger } from "@/lib/logger";

export type PrismaTransactionClient = Omit<
  PrismaClient,
  "$connect" | "$disconnect" | "$on" | "$transaction" | "$use" | "$extends"
>;

export type PrismaQueryClient = PrismaClient | PrismaTransactionClient;

const globalForPrisma = globalThis as unknown as {
  __knowviaPrisma?: PrismaClient;
};

/**
 * On Windows, `localhost` resolves IPv6 `::1` before IPv4 `127.0.0.1`, causing a ~2s
 * loopback connect delay when Docker/PostgreSQL binds strictly on `127.0.0.1` —
 * exceeding Prisma's 2000ms default interactive transaction `maxWait`.
 */
export function normalizeLocalDatabaseUrl(
  rawUrl: string,
  platform: NodeJS.Platform = process.platform,
): string {
  if (platform !== "win32") {
    return rawUrl;
  }

  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname.toLowerCase() === "localhost") {
      parsed.hostname = "127.0.0.1";
      return parsed.toString();
    }
  } catch {
    return rawUrl;
  }

  return rawUrl;
}

/**
 * Lazily creates and caches the server-only PrismaClient instance.
 * Uses `getServerEnv()` so `DATABASE_URL` validation is centralized and
 * blocked from accidental evaluation in browser bundles.
 */
export function getPrismaClient(): PrismaClient {
  const env = getServerEnv();

  if (globalForPrisma.__knowviaPrisma) {
    return globalForPrisma.__knowviaPrisma;
  }

  const client = new PrismaClient({
    datasourceUrl: normalizeLocalDatabaseUrl(env.DATABASE_URL),
    log:
      env.NODE_ENV === "development"
        ? [{ emit: "event", level: "warn" }, { emit: "event", level: "error" }]
        : [{ emit: "event", level: "error" }],
  });

  client.$on("warn", (event) => {
    logger.warn({ target: event.target }, event.message);
  });

  client.$on("error", (event) => {
    logger.error({ target: event.target }, event.message);
  });

  globalForPrisma.__knowviaPrisma = client;

  return client;
}

export function buildSingleConnectionDatabaseUrl(
  rawUrl: string,
  platform: NodeJS.Platform = process.platform,
): string {
  const normalized = normalizeLocalDatabaseUrl(rawUrl, platform);
  try {
    const parsed = new URL(normalized);
    parsed.searchParams.set("connection_limit", "1");
    if (!parsed.searchParams.has("pool_timeout")) {
      parsed.searchParams.set("pool_timeout", "5");
    }
    return parsed.toString();
  } catch {
    return normalized;
  }
}

/**
 * Creates an unpooled single-connection PrismaClient (`connection_limit=1`)
 * exclusively for holding and releasing PostgreSQL session advisory locks
 * across an entire reconciler sweep on the exact same backend connection.
 */
export function createReconcilerLockClient(): PrismaClient {
  const env = getServerEnv();
  return new PrismaClient({
    datasourceUrl: buildSingleConnectionDatabaseUrl(env.DATABASE_URL),
    log: [{ emit: "event", level: "error" }],
  });
}

export async function checkPrismaHealth(
  client: Pick<PrismaClient, "$queryRaw"> = getPrismaClient(),
): Promise<boolean> {
  await client.$queryRaw(Prisma.sql`SELECT 1 AS ok`);
  return true;
}

export async function disconnectPrisma(): Promise<void> {
  if (globalForPrisma.__knowviaPrisma) {
    await globalForPrisma.__knowviaPrisma.$disconnect();
    globalForPrisma.__knowviaPrisma = undefined;
  }
}

export function setPrismaClientForTests(client: PrismaClient): void {
  globalForPrisma.__knowviaPrisma = client;
}

export function resetPrismaClientForTests(): void {
  globalForPrisma.__knowviaPrisma = undefined;
}

export { Prisma, PrismaClient };
