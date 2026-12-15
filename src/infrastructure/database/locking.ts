import { Prisma } from "@prisma/client";
import { z } from "zod";
import { AppError } from "@/lib/errors/app-error";
import type { PrismaTransactionClient } from "./prisma";

const UuidSchema = z.string().uuid();

export interface LockPapersResult {
  requestedIds: string[];
  lockedIds: string[];
  missingIds: string[];
  allLocked: boolean;
}

export interface LockedDeepDiveRow {
  id: string;
  paperId: string;
  sourceAnalysisRunId: string | null;
}

export interface LockedTranslationRow {
  id: string;
  updatedAt: Date;
}

/**
 * Global Lock Ordering Protocol — Level 0 (`users`).
 * Serializes concurrent USER_UPLOAD quota checks/mutations for the same user
 * across different target papers. Must always be acquired BEFORE Level 1 (`papers`).
 */
export async function lockUserForQuota(
  tx: PrismaTransactionClient,
  userId: string,
): Promise<boolean> {
  if (!UuidSchema.safeParse(userId).success) {
    throw new AppError("VALIDATION_ERROR", "userId must be a valid UUID.");
  }

  const rows = await tx.$queryRaw<Array<{ id: string }>>(
    Prisma.sql`
      SELECT id
      FROM users
      WHERE id = ${userId}::uuid
      FOR UPDATE
    `,
  );

  return rows.length > 0;
}

/**
 * Global Lock Ordering Protocol — Level 1 (`papers`).
 * Deduplicates and sorts paper UUIDs in ascending lexicographical order before
 * executing `SELECT id FROM papers WHERE id = ANY($1::uuid[]) ORDER BY id ASC FOR UPDATE`
 * within the caller's active Prisma transaction.
 */
export async function lockPapersInOrder(
  tx: PrismaTransactionClient,
  paperIds: readonly string[],
): Promise<LockPapersResult> {
  if (paperIds.length === 0) {
    return {
      requestedIds: [],
      lockedIds: [],
      missingIds: [],
      allLocked: true,
    };
  }

  for (const id of paperIds) {
    if (!UuidSchema.safeParse(id).success) {
      throw new AppError("VALIDATION_ERROR", "All paperIds must be valid UUIDs.");
    }
  }

  const sortedIds = Array.from(new Set(paperIds)).sort();

  const rows = await tx.$queryRaw<Array<{ id: string }>>(
    Prisma.sql`
      SELECT id
      FROM papers
      WHERE id = ANY(${sortedIds}::uuid[])
      ORDER BY id ASC
      FOR UPDATE
    `,
  );

  const lockedIds = rows.map((row) => row.id);
  const lockedSet = new Set(lockedIds);
  const missingIds = sortedIds.filter((id) => !lockedSet.has(id));

  return {
    requestedIds: sortedIds,
    lockedIds,
    missingIds,
    allLocked: missingIds.length === 0,
  };
}

/**
 * Global Lock Ordering Protocol — Level 2 (`deep_dives`).
 * Must only be invoked after any Level 1 `papers` locks in the same transaction.
 */
export async function lockDeepDive(
  tx: PrismaTransactionClient,
  deepDiveId: string,
): Promise<LockedDeepDiveRow | null> {
  if (!UuidSchema.safeParse(deepDiveId).success) {
    throw new AppError("VALIDATION_ERROR", "deepDiveId must be a valid UUID.");
  }

  const rows = await tx.$queryRaw<LockedDeepDiveRow[]>(
    Prisma.sql`
      SELECT
        id,
        paper_id AS "paperId",
        source_analysis_run_id AS "sourceAnalysisRunId"
      FROM deep_dives
      WHERE id = ${deepDiveId}::uuid
      FOR UPDATE
    `,
  );

  return rows[0] ?? null;
}

/**
 * Global Lock Ordering Protocol — Level 3 (`deep_dive_translations`).
 * Must only be invoked after Level 1 (`papers`) and Level 2 (`deep_dives`) locks.
 */
export async function lockDeepDiveTranslation(
  tx: PrismaTransactionClient,
  deepDiveId: string,
  language: "id" | "en",
): Promise<LockedTranslationRow | null> {
  if (!UuidSchema.safeParse(deepDiveId).success) {
    throw new AppError("VALIDATION_ERROR", "deepDiveId must be a valid UUID.");
  }

  const rows = await tx.$queryRaw<LockedTranslationRow[]>(
    Prisma.sql`
      SELECT
        id,
        updated_at AS "updatedAt"
      FROM deep_dive_translations
      WHERE deep_dive_id = ${deepDiveId}::uuid
        AND language = ${language}::"LanguageCode"
      FOR UPDATE
    `,
  );

  return rows[0] ?? null;
}
