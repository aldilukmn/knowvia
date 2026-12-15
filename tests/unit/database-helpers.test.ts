import { afterEach, describe, expect, it, vi } from "vitest";
import { resetServerEnvCacheForTests } from "@/config/env";
import { isPaperReferencedInDeepDives } from "@/infrastructure/database/citation-integrity";
import {
  lockDeepDive,
  lockDeepDiveTranslation,
  lockPapersInOrder,
} from "@/infrastructure/database/locking";
import {
  PGVECTOR_EMBEDDING_DIM,
  PrismaPgVectorRepository,
  validateEmbeddingVector,
} from "@/infrastructure/database/pgvector.repository";
import {
  getPrismaClient,
  normalizeLocalDatabaseUrl,
  resetPrismaClientForTests,
  setPrismaClientForTests,
  type PrismaClient,
  type PrismaTransactionClient,
} from "@/infrastructure/database/prisma";
import {
  upsertBookmark,
  upsertReadingHistory,
} from "@/infrastructure/database/workspace-upsert";
import { AppError } from "@/lib/errors/app-error";

const UUID_1 = "11111111-1111-4111-8111-111111111111";
const UUID_2 = "22222222-2222-4222-8222-222222222222";
const UUID_3 = "33333333-3333-4333-8333-333333333333";

function getSqlText(query: unknown): string {
  if (
    typeof query === "object" &&
    query !== null &&
    "strings" in query &&
    Array.isArray((query as { strings: unknown }).strings)
  ) {
    return (query as { strings: readonly string[] }).strings.join(" ? ");
  }
  return String(query);
}

function getSqlValues(query: unknown): unknown[] {
  if (
    typeof query === "object" &&
    query !== null &&
    "values" in query &&
    Array.isArray((query as { values: unknown }).values)
  ) {
    return (query as { values: unknown[] }).values;
  }
  return [];
}

describe("Database Foundation Helpers (Phase 1.5)", () => {
  afterEach(() => {
    resetPrismaClientForTests();
    resetServerEnvCacheForTests();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("caches PrismaClient singleton in development without recreating instances", () => {
    const fakeClient = { $disconnect: vi.fn() } as unknown as PrismaClient;
    setPrismaClientForTests(fakeClient);

    vi.stubGlobal("window", undefined);
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv(
      "DATABASE_URL",
      "postgresql://knowvia:knowvia_dev_password@localhost:5432/knowvia?schema=public",
    );
    vi.stubEnv("POSTGRES_PASSWORD", "knowvia_dev_password");
    vi.stubEnv("REDIS_URL", "redis://localhost:6379");
    vi.stubEnv("S3_ENDPOINT", "http://localhost:9000");
    vi.stubEnv("S3_ACCESS_KEY_ID", "knowvia_minio_dev");
    vi.stubEnv("S3_SECRET_ACCESS_KEY", "knowvia_minio_dev_secret");
    vi.stubEnv(
      "AUTH_SECRET",
      "knowvia-local-dev-auth-secret-change-in-production-32ch",
    );

    const first = getPrismaClient();
    const second = getPrismaClient();
    expect(first).toBe(fakeClient);
    expect(second).toBe(first);
  });

  it("caches PrismaClient singleton in production and rewrites localhost to 127.0.0.1 on win32", async () => {
    vi.stubGlobal("window", undefined);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv(
      "DATABASE_URL",
      "postgresql://knowvia:knowvia_dev_password@localhost:5432/knowvia?schema=public",
    );
    vi.stubEnv("POSTGRES_PASSWORD", "knowvia_dev_password");
    vi.stubEnv("REDIS_URL", "redis://localhost:6379");
    vi.stubEnv("S3_ENDPOINT", "http://localhost:9000");
    vi.stubEnv("S3_ACCESS_KEY_ID", "knowvia_minio_dev");
    vi.stubEnv("S3_SECRET_ACCESS_KEY", "knowvia_minio_dev_secret");
    vi.stubEnv(
      "AUTH_SECRET",
      "knowvia-local-dev-auth-secret-change-in-production-32ch",
    );

    const first = getPrismaClient();
    const second = getPrismaClient();
    expect(second).toBe(first);
    await first.$disconnect();

    expect(
      normalizeLocalDatabaseUrl(
        "postgresql://knowvia:pass@localhost:5432/knowvia?schema=public",
        "win32",
      ),
    ).toBe("postgresql://knowvia:pass@127.0.0.1:5432/knowvia?schema=public");

    expect(
      normalizeLocalDatabaseUrl(
        "postgresql://knowvia:pass@localhost:5432/knowvia?schema=public",
        "linux",
      ),
    ).toBe("postgresql://knowvia:pass@localhost:5432/knowvia?schema=public");

    expect(
      normalizeLocalDatabaseUrl(
        "postgresql://knowvia:pass@db.internal:5432/knowvia?schema=public",
        "win32",
      ),
    ).toBe("postgresql://knowvia:pass@db.internal:5432/knowvia?schema=public");
  });

  it("validates 1536-dim embeddings and runs parameterized pgvector upsert/search", async () => {
    expect(() => validateEmbeddingVector([])).toThrow(AppError);
    expect(() => validateEmbeddingVector([0.1, 0.2])).toThrow(/1536/);

    const badNan = new Array<number>(PGVECTOR_EMBEDDING_DIM).fill(0.01);
    badNan[10] = Number.NaN;
    expect(() => validateEmbeddingVector(badNan)).toThrow(/non-finite/);

    const validEmbedding = new Array<number>(PGVECTOR_EMBEDDING_DIM).fill(0.02);
    const executeRaw = vi.fn().mockResolvedValue(1);
    const queryRaw = vi.fn().mockResolvedValue([
      {
        id: UUID_1,
        paperId: UUID_2,
        paperFileId: UUID_3,
        section: "FINDINGS",
        content: "Sample chunk",
        pageNumber: 4,
        chunkIndex: 0,
        embeddingModel: "mock-research-v1",
        similarity: 0.91,
      },
    ]);

    const tx = {
      $executeRaw: executeRaw,
      $queryRaw: queryRaw,
    } as unknown as PrismaTransactionClient;

    const repo = new PrismaPgVectorRepository();
    const updated = await repo.upsertChunkEmbedding(
      {
        chunkId: UUID_1,
        embedding: validEmbedding,
        embeddingModel: "mock-research-v1",
      },
      tx,
    );
    expect(updated).toBe(true);
    expect(getSqlText(executeRaw.mock.calls[0]?.[0])).toContain(
      "UPDATE paper_chunks",
    );

    const matches = await repo.searchSimilarChunks(
      { queryEmbedding: validEmbedding, paperId: UUID_2, limit: 5 },
      tx,
    );
    expect(matches).toHaveLength(1);
    const searchQuery = queryRaw.mock.calls[0]?.[0];
    expect(getSqlText(searchQuery)).toContain("ORDER BY embedding <=>");
    expect(getSqlText(searchQuery)).toContain("AND paper_id =");
    expect(getSqlValues(searchQuery)).toContain(UUID_2);
    expect(getSqlValues(searchQuery)).toContain(5);

    await expect(
      repo.searchSimilarChunks({ queryEmbedding: validEmbedding, limit: 500 }, tx),
    ).rejects.toThrow(/limit/);
  });

  it("locks unique paper UUIDs in ascending order and reports missing rows cleanly", async () => {
    const queryRaw = vi.fn().mockResolvedValue([{ id: UUID_1 }, { id: UUID_2 }]);
    const tx = { $queryRaw: queryRaw } as unknown as PrismaTransactionClient;

    // Empty input does not hit DB
    const emptyResult = await lockPapersInOrder(tx, []);
    expect(emptyResult).toEqual({
      requestedIds: [],
      lockedIds: [],
      missingIds: [],
      allLocked: true,
    });
    expect(queryRaw).not.toHaveBeenCalled();

    // Unsorted + duplicate IDs are deduplicated and sorted ascending before FOR UPDATE
    const result = await lockPapersInOrder(tx, [
      UUID_3,
      UUID_1,
      UUID_2,
      UUID_1,
    ]);
    expect(result.requestedIds).toEqual([UUID_1, UUID_2, UUID_3]);
    expect(result.lockedIds).toEqual([UUID_1, UUID_2]);
    expect(result.missingIds).toEqual([UUID_3]);
    expect(result.allLocked).toBe(false);

    const sqlCall = queryRaw.mock.calls[0]?.[0];
    expect(getSqlText(sqlCall)).toContain("ORDER BY id ASC");
    expect(getSqlText(sqlCall)).toContain("FOR UPDATE");
    expect(getSqlValues(sqlCall)[0]).toEqual([UUID_1, UUID_2, UUID_3]);

    // Level 2 & Level 3 locks
    queryRaw.mockResolvedValueOnce([
      { id: UUID_2, paperId: UUID_1, sourceAnalysisRunId: null },
    ]);
    const ddLock = await lockDeepDive(tx, UUID_2);
    expect(ddLock?.id).toBe(UUID_2);

    queryRaw.mockResolvedValueOnce([{ id: UUID_3, updatedAt: new Date() }]);
    const trLock = await lockDeepDiveTranslation(tx, UUID_2, "id");
    expect(trLock?.id).toBe(UUID_3);
  });

  it("checks exact JSONB citation references across all three depth columns", async () => {
    const queryRaw = vi
      .fn()
      .mockResolvedValueOnce([{ is_referenced: true }])
      .mockResolvedValueOnce([{ is_referenced: false }]);
    const tx = { $queryRaw: queryRaw } as unknown as PrismaTransactionClient;

    expect(await isPaperReferencedInDeepDives(UUID_1, tx)).toBe(true);
    expect(await isPaperReferencedInDeepDives(UUID_2, tx)).toBe(false);

    const sqlText = getSqlText(queryRaw.mock.calls[0]?.[0]);
    expect(sqlText).toContain("jsonb_path_exists");
    expect(sqlText).toContain("simple_content");
    expect(sqlText).toContain("detailed_content");
    expect(sqlText).toContain("academic_content");
    expect(sqlText).not.toContain("LIKE");

    await expect(
      isPaperReferencedInDeepDives("invalid-uuid", tx),
    ).rejects.toThrow(AppError);
  });

  it("enforces XOR target rules and uses partial-index ON CONFLICT for reading_history and bookmarks", async () => {
    const now = new Date("2026-12-14T10:00:00.000Z");
    const queryRaw = vi
      .fn()
      .mockResolvedValue([{ id: UUID_3, last_read_at: now }]);
    const executeRaw = vi.fn().mockResolvedValueOnce(1).mockResolvedValueOnce(0);
    const tx = {
      $queryRaw: queryRaw,
      $executeRaw: executeRaw,
    } as unknown as PrismaTransactionClient;

    // Invalid XOR cases
    await expect(
      upsertReadingHistory(
        { userId: UUID_1, paperId: UUID_2, deepDiveId: UUID_3 },
        tx,
      ),
    ).rejects.toThrow(/Exactly one/);

    await expect(upsertBookmark({ userId: UUID_1 }, tx)).rejects.toThrow(
      /Exactly one/,
    );

    const hist = await upsertReadingHistory(
      { userId: UUID_1, paperId: UUID_2, lastReadAt: now },
      tx,
    );
    expect(hist.id).toBe(UUID_3);
    expect(hist.lastReadAt).toEqual(now);
    const histSql = getSqlText(queryRaw.mock.calls[0]?.[0]);
    expect(histSql).toContain(
      "ON CONFLICT (user_id, paper_id) WHERE paper_id IS NOT NULL",
    );
    expect(histSql).toContain("DO UPDATE SET last_read_at = EXCLUDED.last_read_at");

    const firstBookmark = await upsertBookmark(
      { userId: UUID_1, deepDiveId: UUID_3 },
      tx,
    );
    const duplicateBookmark = await upsertBookmark(
      { userId: UUID_1, deepDiveId: UUID_3 },
      tx,
    );
    expect(firstBookmark).toEqual({ inserted: true });
    expect(duplicateBookmark).toEqual({ inserted: false });
    const bmSql = getSqlText(executeRaw.mock.calls[0]?.[0]);
    expect(bmSql).toContain(
      "ON CONFLICT (user_id, deep_dive_id) WHERE deep_dive_id IS NOT NULL",
    );
    expect(bmSql).toContain("DO NOTHING");
  });
});
