import { Prisma } from "@prisma/client";
import { z } from "zod";
import { AppError } from "@/lib/errors/app-error";
import { getPrismaClient, type PrismaQueryClient } from "./prisma";

const UuidSchema = z.string().uuid();

/**
 * Checks whether a `paperId` is currently referenced by any `citation` block across
 * `simple_content`, `detailed_content`, or `academic_content` JSONB columns in
 * `deep_dive_sections` using exact PostgreSQL `jsonb_path_exists()` matching.
 */
export async function isPaperReferencedInDeepDives(
  paperId: string,
  tx?: PrismaQueryClient,
): Promise<boolean> {
  if (!UuidSchema.safeParse(paperId).success) {
    throw new AppError("VALIDATION_ERROR", "paperId must be a valid UUID.");
  }

  const db = tx ?? getPrismaClient();

  const rows = await db.$queryRaw<Array<{ is_referenced: boolean }>>(
    Prisma.sql`
      SELECT EXISTS (
        SELECT 1
        FROM deep_dive_sections
        WHERE jsonb_path_exists(
          simple_content,
          '$.blocks[*] ? (@.type == "citation" && @.data.paperId == $pid)',
          jsonb_build_object('pid', ${paperId}::text)
        )
        OR jsonb_path_exists(
          detailed_content,
          '$.blocks[*] ? (@.type == "citation" && @.data.paperId == $pid)',
          jsonb_build_object('pid', ${paperId}::text)
        )
        OR jsonb_path_exists(
          academic_content,
          '$.blocks[*] ? (@.type == "citation" && @.data.paperId == $pid)',
          jsonb_build_object('pid', ${paperId}::text)
        )
      ) AS is_referenced
    `,
  );

  return Boolean(rows[0]?.is_referenced);
}
