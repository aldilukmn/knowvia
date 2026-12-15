import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { AppError } from "@/lib/errors/app-error";
import { getPrismaClient, type PrismaQueryClient } from "./prisma";

const UuidSchema = z.string().uuid();

export interface WorkspaceTargetInput {
  userId: string;
  paperId?: string | null;
  deepDiveId?: string | null;
}

export interface UpsertReadingHistoryInput extends WorkspaceTargetInput {
  lastReadAt?: Date;
}

export interface UpsertReadingHistoryResult {
  id: string;
  lastReadAt: Date;
}

export interface UpsertBookmarkResult {
  inserted: boolean;
}

type ResolvedWorkspaceTarget =
  | { kind: "paper"; userId: string; targetId: string }
  | { kind: "deepDive"; userId: string; targetId: string };

function resolveWorkspaceTarget(
  input: WorkspaceTargetInput,
): ResolvedWorkspaceTarget {
  if (!UuidSchema.safeParse(input.userId).success) {
    throw new AppError("VALIDATION_ERROR", "userId must be a valid UUID.");
  }

  const hasPaper =
    typeof input.paperId === "string" && input.paperId.trim().length > 0;
  const hasDeepDive =
    typeof input.deepDiveId === "string" && input.deepDiveId.trim().length > 0;

  if (hasPaper === hasDeepDive) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Exactly one of paperId or deepDiveId must be provided.",
    );
  }

  if (hasPaper && input.paperId) {
    if (!UuidSchema.safeParse(input.paperId).success) {
      throw new AppError("VALIDATION_ERROR", "paperId must be a valid UUID.");
    }
    return { kind: "paper", userId: input.userId, targetId: input.paperId };
  }

  if (!input.deepDiveId || !UuidSchema.safeParse(input.deepDiveId).success) {
    throw new AppError("VALIDATION_ERROR", "deepDiveId must be a valid UUID.");
  }
  return { kind: "deepDive", userId: input.userId, targetId: input.deepDiveId };
}

/**
 * Concurrency-safe upsert for `reading_history` targeting the partial unique
 * indexes (`reading_history_user_paper_uidx` or `reading_history_user_deep_dive_uidx`).
 */
export async function upsertReadingHistory(
  input: UpsertReadingHistoryInput,
  tx?: PrismaQueryClient,
): Promise<UpsertReadingHistoryResult> {
  const target = resolveWorkspaceTarget(input);
  const db = tx ?? getPrismaClient();
  const id = randomUUID();
  const readAt = input.lastReadAt ?? new Date();

  const rows =
    target.kind === "paper"
      ? await db.$queryRaw<Array<{ id: string; last_read_at: Date }>>(
          Prisma.sql`
            INSERT INTO reading_history (id, user_id, paper_id, deep_dive_id, last_read_at)
            VALUES (${id}::uuid, ${target.userId}::uuid, ${target.targetId}::uuid, NULL, ${readAt})
            ON CONFLICT (user_id, paper_id) WHERE paper_id IS NOT NULL
            DO UPDATE SET last_read_at = EXCLUDED.last_read_at
            RETURNING id, last_read_at
          `,
        )
      : await db.$queryRaw<Array<{ id: string; last_read_at: Date }>>(
          Prisma.sql`
            INSERT INTO reading_history (id, user_id, paper_id, deep_dive_id, last_read_at)
            VALUES (${id}::uuid, ${target.userId}::uuid, NULL, ${target.targetId}::uuid, ${readAt})
            ON CONFLICT (user_id, deep_dive_id) WHERE deep_dive_id IS NOT NULL
            DO UPDATE SET last_read_at = EXCLUDED.last_read_at
            RETURNING id, last_read_at
          `,
        );

  const row = rows[0];
  return {
    id: row?.id ?? id,
    lastReadAt: row?.last_read_at ?? readAt,
  };
}

/**
 * Concurrency-safe idempotent insert for `bookmarks` targeting the partial unique
 * indexes (`bookmarks_user_paper_uidx` or `bookmarks_user_deep_dive_uidx`).
 */
export async function upsertBookmark(
  input: WorkspaceTargetInput,
  tx?: PrismaQueryClient,
): Promise<UpsertBookmarkResult> {
  const target = resolveWorkspaceTarget(input);
  const db = tx ?? getPrismaClient();
  const id = randomUUID();

  const affected =
    target.kind === "paper"
      ? await db.$executeRaw(
          Prisma.sql`
            INSERT INTO bookmarks (id, user_id, paper_id, deep_dive_id)
            VALUES (${id}::uuid, ${target.userId}::uuid, ${target.targetId}::uuid, NULL)
            ON CONFLICT (user_id, paper_id) WHERE paper_id IS NOT NULL
            DO NOTHING
          `,
        )
      : await db.$executeRaw(
          Prisma.sql`
            INSERT INTO bookmarks (id, user_id, paper_id, deep_dive_id)
            VALUES (${id}::uuid, ${target.userId}::uuid, NULL, ${target.targetId}::uuid)
            ON CONFLICT (user_id, deep_dive_id) WHERE deep_dive_id IS NOT NULL
            DO NOTHING
          `,
        );

  return { inserted: affected > 0 };
}
