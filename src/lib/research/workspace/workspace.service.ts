import type { PrismaClient } from "@prisma/client";
import type { ZodError } from "zod";
import { getPrismaClient } from "@/infrastructure/database/prisma";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger";
import { recordPaperAuditLogSafe } from "@/lib/research/files/audit-log.service";
import { WorkspaceRepository } from "./workspace.repository";
import {
  AddCollectionItemInputSchema,
  CreateCollectionInputSchema,
  CreateNoteInputSchema,
  NoteListQuerySchema,
  UpdateCollectionInputSchema,
  UpdateNoteInputSchema,
  UuidSchema,
  WorkspacePaginationSchema,
  WorkspaceTargetFilterSchema,
  WorkspaceTargetInputSchema,
  type WorkspaceBookmarkItemDto,
  type WorkspaceCollectionDetailDto,
  type WorkspaceCollectionItemDto,
  type WorkspaceCollectionSummaryDto,
  type WorkspaceNoteDto,
  type WorkspaceReadingHistoryItemDto,
  type WorkspaceSummaryDto,
  type WorkspaceTargetStateDto,
  type WorkspaceUploadedFilesResponseDto,
} from "./workspace.types";

function parseOrThrowValidation<T>(
  schema: { safeParse: (input: unknown) => { success: true; data: T } | { success: false; error: ZodError } },
  input: unknown,
): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    throw new AppError(
      "VALIDATION_ERROR",
      firstIssue?.message ?? "Invalid workspace request payload.",
      {
        statusCode: 400,
        details: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
    );
  }
  return parsed.data;
}

function parseUuidOrThrow(value: unknown, fieldName: string): string {
  const parsed = UuidSchema.safeParse(value);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      `${fieldName} must be a valid UUID.`,
      {
        statusCode: 400,
        details: [{ field: fieldName }],
      },
    );
  }
  return parsed.data;
}

export interface WorkspaceServiceContext {
  requestId?: string;
}

/**
 * Coordinates owner-scoped personal research workspace operations while
 * enforcing Phase 2.5 privacy, PRIVATE-only collections, optimistic locking
 * on Notes, target validation, and minimal-metadata auditing.
 */
export class WorkspaceService {
  private readonly repository: WorkspaceRepository;
  private readonly prisma: PrismaClient;

  constructor(
    repository?: WorkspaceRepository,
    prismaClient?: PrismaClient,
  ) {
    this.prisma = prismaClient ?? getPrismaClient();
    this.repository = repository ?? new WorkspaceRepository(this.prisma);
  }

  async getWorkspaceSummary(userId: string): Promise<WorkspaceSummaryDto> {
    return this.repository.getWorkspaceSummary(userId);
  }

  async getTargetState(
    userId: string,
    rawInput: unknown,
  ): Promise<WorkspaceTargetStateDto> {
    const target = parseOrThrowValidation(WorkspaceTargetInputSchema, rawInput);
    await this.repository.verifyTargetExists(target);
    return this.repository.getTargetState({
      userId,
      paperId: target.paperId,
      deepDiveId: target.deepDiveId,
    });
  }

  async listBookmarks(
    userId: string,
    rawQuery: unknown,
  ): Promise<{
    items: WorkspaceBookmarkItemDto[];
    pagination: {
      page: number;
      perPage: number;
      totalCount: number;
      hasNextPage: boolean;
    };
  }> {
    const query = parseOrThrowValidation(WorkspaceTargetFilterSchema, rawQuery);
    return this.repository.listBookmarks({
      userId,
      type: query.type,
      page: query.page,
      perPage: query.perPage,
    });
  }

  async addBookmark(
    userId: string,
    rawInput: unknown,
    context: WorkspaceServiceContext = {},
  ): Promise<{ inserted: boolean; bookmark: WorkspaceBookmarkItemDto }> {
    const target = parseOrThrowValidation(WorkspaceTargetInputSchema, rawInput);
    const targetType = await this.repository.verifyTargetExists(target);
    const result = await this.repository.addBookmark({
      userId,
      paperId: target.paperId,
      deepDiveId: target.deepDiveId,
    });

    logger.info({
      event: "workspace.bookmark.saved",
      userId,
      bookmarkId: result.bookmark.id,
      targetType,
      inserted: result.inserted,
      requestId: context.requestId,
    });

    return result;
  }

  async removeBookmarkById(
    userId: string,
    rawBookmarkId: unknown,
    context: WorkspaceServiceContext = {},
  ): Promise<void> {
    const bookmarkId = parseUuidOrThrow(rawBookmarkId, "bookmarkId");
    const removed = await this.repository.deleteBookmarkById(userId, bookmarkId);
    if (!removed) {
      throw new AppError("NOT_FOUND", "Bookmark not found.", {
        statusCode: 404,
      });
    }

    logger.info({
      event: "workspace.bookmark.deleted",
      userId,
      bookmarkId,
      requestId: context.requestId,
    });
  }

  async removeBookmarkByTarget(
    userId: string,
    rawInput: unknown,
    context: WorkspaceServiceContext = {},
  ): Promise<void> {
    const target = parseOrThrowValidation(WorkspaceTargetInputSchema, rawInput);
    const removed = await this.repository.deleteBookmarkByTarget({
      userId,
      paperId: target.paperId,
      deepDiveId: target.deepDiveId,
    });
    if (!removed) {
      throw new AppError("NOT_FOUND", "Bookmark not found.", {
        statusCode: 404,
      });
    }

    logger.info({
      event: "workspace.bookmark.deleted_by_target",
      userId,
      targetType: target.paperId ? "PAPER" : "DEEP_DIVE",
      requestId: context.requestId,
    });
  }

  async listCollections(
    userId: string,
    rawQuery: unknown,
  ): Promise<{
    items: WorkspaceCollectionSummaryDto[];
    pagination: {
      page: number;
      perPage: number;
      totalCount: number;
      hasNextPage: boolean;
    };
  }> {
    const query = parseOrThrowValidation(WorkspacePaginationSchema, rawQuery);
    return this.repository.listCollections({
      userId,
      page: query.page,
      perPage: query.perPage,
    });
  }

  async createCollection(
    userId: string,
    rawInput: unknown,
    context: WorkspaceServiceContext = {},
  ): Promise<WorkspaceCollectionSummaryDto> {
    const input = parseOrThrowValidation(CreateCollectionInputSchema, rawInput);

    if (input.visibility === "PUBLIC") {
      await this.rejectPublicCollectionVisibility(userId, null, context);
    }

    const created = await this.repository.createPrivateCollection({
      userId,
      name: input.name,
      description: input.description ?? null,
    });

    await recordPaperAuditLogSafe(this.prisma, {
      actorUserId: userId,
      action: "WORKSPACE_COLLECTION_CREATED",
      entityType: "Collection",
      entityId: created.id,
      afterState: {
        visibility: created.visibility,
      },
      requestId: context.requestId,
    });

    logger.info({
      event: "workspace.collection.created",
      userId,
      collectionId: created.id,
      visibility: created.visibility,
      requestId: context.requestId,
    });

    return created;
  }

  async getCollectionDetail(
    userId: string,
    rawCollectionId: unknown,
    rawQuery: unknown,
  ): Promise<WorkspaceCollectionDetailDto> {
    const collectionId = parseUuidOrThrow(rawCollectionId, "collectionId");
    const query = parseOrThrowValidation(WorkspacePaginationSchema, rawQuery);

    const detail = await this.repository.getOwnedCollectionDetail({
      userId,
      collectionId,
      page: query.page,
      perPage: query.perPage,
    });
    if (!detail) {
      throw new AppError("NOT_FOUND", "Collection not found.", {
        statusCode: 404,
      });
    }
    return detail;
  }

  async updateCollection(
    userId: string,
    rawCollectionId: unknown,
    rawInput: unknown,
    context: WorkspaceServiceContext = {},
  ): Promise<WorkspaceCollectionSummaryDto> {
    const collectionId = parseUuidOrThrow(rawCollectionId, "collectionId");
    const input = parseOrThrowValidation(UpdateCollectionInputSchema, rawInput);

    if (input.visibility === "PUBLIC") {
      await this.rejectPublicCollectionVisibility(
        userId,
        collectionId,
        context,
      );
    }

    const updated = await this.repository.updateOwnedCollection({
      userId,
      collectionId,
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined
        ? { description: input.description }
        : {}),
    });

    if (!updated) {
      throw new AppError("NOT_FOUND", "Collection not found.", {
        statusCode: 404,
      });
    }

    logger.info({
      event: "workspace.collection.updated",
      userId,
      collectionId: updated.id,
      visibility: updated.visibility,
      requestId: context.requestId,
    });

    return updated;
  }

  async deleteCollection(
    userId: string,
    rawCollectionId: unknown,
    context: WorkspaceServiceContext = {},
  ): Promise<void> {
    const collectionId = parseUuidOrThrow(rawCollectionId, "collectionId");
    const deleted = await this.repository.deleteOwnedCollection(
      userId,
      collectionId,
    );
    if (!deleted) {
      throw new AppError("NOT_FOUND", "Collection not found.", {
        statusCode: 404,
      });
    }

    await recordPaperAuditLogSafe(this.prisma, {
      actorUserId: userId,
      action: "WORKSPACE_COLLECTION_DELETED",
      entityType: "Collection",
      entityId: collectionId,
      afterState: {
        deleted: true,
      },
      requestId: context.requestId,
    });

    logger.info({
      event: "workspace.collection.deleted",
      userId,
      collectionId,
      requestId: context.requestId,
    });
  }

  async addPaperToCollection(
    userId: string,
    rawCollectionId: unknown,
    rawInput: unknown,
    context: WorkspaceServiceContext = {},
  ): Promise<{ created: boolean; item: WorkspaceCollectionItemDto }> {
    const collectionId = parseUuidOrThrow(rawCollectionId, "collectionId");
    const input = parseOrThrowValidation(AddCollectionItemInputSchema, rawInput);

    await this.repository.verifyTargetExists({ paperId: input.paperId });
    const result = await this.repository.addPaperToOwnedCollection({
      userId,
      collectionId,
      paperId: input.paperId,
    });
    if (!result) {
      throw new AppError("NOT_FOUND", "Collection not found.", {
        statusCode: 404,
      });
    }

    logger.info({
      event: "workspace.collection_item.added",
      userId,
      collectionId,
      paperId: input.paperId,
      created: result.created,
      requestId: context.requestId,
    });

    return result;
  }

  async removePaperFromCollection(
    userId: string,
    rawCollectionId: unknown,
    rawPaperId: unknown,
    context: WorkspaceServiceContext = {},
  ): Promise<void> {
    const collectionId = parseUuidOrThrow(rawCollectionId, "collectionId");
    const paperId = parseUuidOrThrow(rawPaperId, "paperId");

    const outcome = await this.repository.removePaperFromOwnedCollection({
      userId,
      collectionId,
      paperId,
    });
    if (outcome === "NOT_FOUND_COLLECTION") {
      throw new AppError("NOT_FOUND", "Collection not found.", {
        statusCode: 404,
      });
    }
    if (outcome === "NOT_FOUND_ITEM") {
      throw new AppError("NOT_FOUND", "Paper is not in this collection.", {
        statusCode: 404,
      });
    }

    logger.info({
      event: "workspace.collection_item.removed",
      userId,
      collectionId,
      paperId,
      requestId: context.requestId,
    });
  }

  async listNotes(
    userId: string,
    rawQuery: unknown,
  ): Promise<{
    items: WorkspaceNoteDto[];
    pagination: {
      page: number;
      perPage: number;
      totalCount: number;
      hasNextPage: boolean;
    };
  }> {
    const query = parseOrThrowValidation(NoteListQuerySchema, rawQuery);
    return this.repository.listNotes({
      userId,
      paperId: query.paperId,
      deepDiveId: query.deepDiveId,
      q: query.q,
      page: query.page,
      perPage: query.perPage,
    });
  }

  async createNote(
    userId: string,
    rawInput: unknown,
    context: WorkspaceServiceContext = {},
  ): Promise<WorkspaceNoteDto> {
    const input = parseOrThrowValidation(CreateNoteInputSchema, rawInput);
    const targetType = await this.repository.verifyTargetExists({
      paperId: input.paperId,
      deepDiveId: input.deepDiveId,
    });

    const created = await this.repository.createNote({
      userId,
      paperId: input.paperId,
      deepDiveId: input.deepDiveId,
      content: input.content,
    });

    logger.info({
      event: "workspace.note.created",
      userId,
      noteId: created.id,
      targetType,
      requestId: context.requestId,
    });

    return created;
  }

  async updateNote(
    userId: string,
    rawNoteId: unknown,
    rawInput: unknown,
    context: WorkspaceServiceContext = {},
  ): Promise<WorkspaceNoteDto> {
    const noteId = parseUuidOrThrow(rawNoteId, "noteId");
    const input = parseOrThrowValidation(UpdateNoteInputSchema, rawInput);
    const expectedUpdatedAt = new Date(input.expectedUpdatedAt);

    const outcome = await this.repository.updateOwnedNoteWithConcurrency({
      userId,
      noteId,
      content: input.content,
      expectedUpdatedAt,
    });

    if (outcome.status === "NOT_FOUND") {
      throw new AppError("NOT_FOUND", "Note not found.", { statusCode: 404 });
    }

    if (outcome.status === "CONFLICT") {
      logger.warn({
        event: "workspace.note.conflict",
        userId,
        noteId,
        requestId: context.requestId,
      });
      throw new AppError(
        "CONFLICT",
        "This note was updated elsewhere. Reload the latest version before saving.",
        {
          statusCode: 409,
          details: [
            {
              currentUpdatedAt: outcome.currentUpdatedAt.toISOString(),
            },
          ],
        },
      );
    }

    logger.info({
      event: "workspace.note.updated",
      userId,
      noteId,
      requestId: context.requestId,
    });

    return outcome.note;
  }

  async deleteNote(
    userId: string,
    rawNoteId: unknown,
    context: WorkspaceServiceContext = {},
  ): Promise<void> {
    const noteId = parseUuidOrThrow(rawNoteId, "noteId");
    const deleted = await this.repository.deleteOwnedNote(userId, noteId);
    if (!deleted) {
      throw new AppError("NOT_FOUND", "Note not found.", { statusCode: 404 });
    }

    logger.info({
      event: "workspace.note.deleted",
      userId,
      noteId,
      requestId: context.requestId,
    });
  }

  async listReadingHistory(
    userId: string,
    rawQuery: unknown,
  ): Promise<{
    items: WorkspaceReadingHistoryItemDto[];
    pagination: {
      page: number;
      perPage: number;
      totalCount: number;
      hasNextPage: boolean;
    };
  }> {
    const query = parseOrThrowValidation(WorkspaceTargetFilterSchema, rawQuery);
    return this.repository.listReadingHistory({
      userId,
      type: query.type,
      page: query.page,
      perPage: query.perPage,
    });
  }

  async recordReadingHistory(
    userId: string,
    rawInput: unknown,
    context: WorkspaceServiceContext = {},
  ): Promise<{ id: string; lastReadAt: string }> {
    const target = parseOrThrowValidation(WorkspaceTargetInputSchema, rawInput);
    const targetType = await this.repository.verifyTargetExists(target);
    const result = await this.repository.recordReadingHistory({
      userId,
      paperId: target.paperId,
      deepDiveId: target.deepDiveId,
    });

    logger.info({
      event: "workspace.reading_history.recorded",
      userId,
      historyId: result.id,
      targetType,
      requestId: context.requestId,
    });

    return result;
  }

  async deleteReadingHistoryItem(
    userId: string,
    rawHistoryId: unknown,
    context: WorkspaceServiceContext = {},
  ): Promise<void> {
    const historyId = parseUuidOrThrow(rawHistoryId, "historyId");
    const deleted = await this.repository.deleteReadingHistoryItem(
      userId,
      historyId,
    );
    if (!deleted) {
      throw new AppError("NOT_FOUND", "Reading history entry not found.", {
        statusCode: 404,
      });
    }

    logger.info({
      event: "workspace.reading_history.deleted",
      userId,
      historyId,
      requestId: context.requestId,
    });
  }

  async clearAllReadingHistory(
    userId: string,
    context: WorkspaceServiceContext = {},
  ): Promise<{ clearedCount: number }> {
    const clearedCount = await this.repository.clearAllReadingHistory(userId);

    await recordPaperAuditLogSafe(this.prisma, {
      actorUserId: userId,
      action: "WORKSPACE_READING_HISTORY_CLEARED",
      entityType: "ReadingHistory",
      entityId: userId,
      afterState: {
        clearedCount,
      },
      requestId: context.requestId,
    });

    logger.info({
      event: "workspace.reading_history.cleared",
      userId,
      clearedCount,
      requestId: context.requestId,
    });

    return { clearedCount };
  }

  async listUserUploadedFiles(
    userId: string,
    rawQuery: unknown,
  ): Promise<WorkspaceUploadedFilesResponseDto> {
    const query = parseOrThrowValidation(WorkspacePaginationSchema, rawQuery);
    return this.repository.listUserUploadedFiles({
      userId,
      page: query.page,
      perPage: query.perPage,
    });
  }

  private async rejectPublicCollectionVisibility(
    userId: string,
    collectionId: string | null,
    context: WorkspaceServiceContext,
  ): Promise<never> {
    await recordPaperAuditLogSafe(this.prisma, {
      actorUserId: userId,
      action: "WORKSPACE_COLLECTION_VISIBILITY_REJECTED",
      entityType: "Collection",
      entityId: collectionId ?? userId,
      afterState: {
        requestedVisibility: "PUBLIC",
        rejected: true,
      },
      requestId: context.requestId,
    });

    logger.warn({
      event: "workspace.collection.visibility_rejected",
      userId,
      collectionId,
      requestedVisibility: "PUBLIC",
      requestId: context.requestId,
    });

    throw new AppError(
      "VALIDATION_ERROR",
      "Public collections are disabled in Phase 2.5. Only PRIVATE collections are allowed.",
      {
        statusCode: 400,
        details: [{ field: "visibility", allowed: ["PRIVATE"] }],
      },
    );
  }
}
