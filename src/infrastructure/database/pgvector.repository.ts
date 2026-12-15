import { Prisma } from "@prisma/client";
import { z } from "zod";
import { AppError } from "@/lib/errors/app-error";
import { getPrismaClient, type PrismaQueryClient } from "./prisma";

export const PGVECTOR_EMBEDDING_DIM = 1536;
export const DEFAULT_VECTOR_SEARCH_LIMIT = 10;
export const MAX_VECTOR_SEARCH_LIMIT = 100;

const UuidSchema = z.string().uuid();

export interface UpsertChunkEmbeddingInput {
  chunkId: string;
  embedding: readonly number[];
  embeddingModel: string;
}

export interface SearchSimilarChunksInput {
  queryEmbedding: readonly number[];
  limit?: number;
  paperId?: string;
}

export interface SimilarChunkMatch {
  id: string;
  paperId: string;
  paperFileId: string;
  section: string | null;
  content: string;
  pageNumber: number | null;
  chunkIndex: number;
  embeddingModel: string | null;
  similarity: number;
}

export interface PgVectorRepository {
  upsertChunkEmbedding(
    input: UpsertChunkEmbeddingInput,
    tx?: PrismaQueryClient,
  ): Promise<boolean>;
  searchSimilarChunks(
    input: SearchSimilarChunksInput,
    tx?: PrismaQueryClient,
  ): Promise<SimilarChunkMatch[]>;
}

/**
 * Validates that an embedding vector is non-empty, contains exactly 1536 finite
 * numeric dimensions, and rejects malformed values before serialization.
 */
export function validateEmbeddingVector(embedding: readonly number[]): void {
  if (!Array.isArray(embedding) || embedding.length === 0) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Embedding vector must not be empty.",
    );
  }

  if (embedding.length !== PGVECTOR_EMBEDDING_DIM) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Embedding dimension mismatch: expected ${PGVECTOR_EMBEDDING_DIM}, received ${embedding.length}.`,
    );
  }

  for (let i = 0; i < embedding.length; i++) {
    if (!Number.isFinite(embedding[i])) {
      throw new AppError(
        "VALIDATION_ERROR",
        `Embedding vector contains non-finite value at index ${i}.`,
      );
    }
  }
}

export function formatPgVectorLiteral(embedding: readonly number[]): string {
  validateEmbeddingVector(embedding);
  return `[${embedding.join(",")}]`;
}

export class PrismaPgVectorRepository implements PgVectorRepository {
  async upsertChunkEmbedding(
    input: UpsertChunkEmbeddingInput,
    tx?: PrismaQueryClient,
  ): Promise<boolean> {
    if (!UuidSchema.safeParse(input.chunkId).success) {
      throw new AppError("VALIDATION_ERROR", "Invalid chunkId UUID.");
    }
    const modelName = input.embeddingModel.trim();
    if (modelName.length === 0 || modelName.length > 128) {
      throw new AppError(
        "VALIDATION_ERROR",
        "embeddingModel must be between 1 and 128 characters.",
      );
    }

    const vectorLiteral = formatPgVectorLiteral(input.embedding);
    const db = tx ?? getPrismaClient();

    const affected = await db.$executeRaw(
      Prisma.sql`
        UPDATE paper_chunks
        SET embedding = ${vectorLiteral}::vector(1536),
            embedding_model = ${modelName}
        WHERE id = ${input.chunkId}::uuid
      `,
    );

    return affected > 0;
  }

  async searchSimilarChunks(
    input: SearchSimilarChunksInput,
    tx?: PrismaQueryClient,
  ): Promise<SimilarChunkMatch[]> {
    const vectorLiteral = formatPgVectorLiteral(input.queryEmbedding);

    if (input.paperId !== undefined && !UuidSchema.safeParse(input.paperId).success) {
      throw new AppError("VALIDATION_ERROR", "Invalid paperId filter UUID.");
    }

    const rawLimit = input.limit ?? DEFAULT_VECTOR_SEARCH_LIMIT;
    if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > MAX_VECTOR_SEARCH_LIMIT) {
      throw new AppError(
        "VALIDATION_ERROR",
        `limit must be an integer between 1 and ${MAX_VECTOR_SEARCH_LIMIT}.`,
      );
    }

    const db = tx ?? getPrismaClient();
    const paperFilter = input.paperId
      ? Prisma.sql`AND paper_id = ${input.paperId}::uuid`
      : Prisma.empty;

    return db.$queryRaw<SimilarChunkMatch[]>(
      Prisma.sql`
        SELECT
          id,
          paper_id AS "paperId",
          paper_file_id AS "paperFileId",
          section,
          content,
          page_number AS "pageNumber",
          chunk_index AS "chunkIndex",
          embedding_model AS "embeddingModel",
          1 - (embedding <=> ${vectorLiteral}::vector(1536)) AS similarity
        FROM paper_chunks
        WHERE embedding IS NOT NULL
        ${paperFilter}
        ORDER BY embedding <=> ${vectorLiteral}::vector(1536) ASC
        LIMIT ${rawLimit}
      `,
    );
  }
}

export const pgVectorRepository = new PrismaPgVectorRepository();
