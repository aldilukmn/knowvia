import {
  Prisma,
  type CollectionVisibility,
  type FileAccessType,
  type FileExtractionStatus,
  type FileScanStatus,
  type PrismaClient,
} from "@prisma/client";
import { getPrismaClient } from "@/infrastructure/database/prisma";
import {
  upsertBookmark,
  upsertReadingHistory,
} from "@/infrastructure/database/workspace-upsert";
import { AppError } from "@/lib/errors/app-error";
import {
  MAX_USER_UPLOAD_FILES,
  MAX_USER_UPLOAD_TOTAL_BYTES,
} from "@/lib/research/files/file-limits";
import { getActiveUserQuotaUsage } from "@/lib/research/files/paper-file.repository";
import type {
  WorkspaceBookmarkItemDto,
  WorkspaceCollectionDetailDto,
  WorkspaceCollectionItemDto,
  WorkspaceCollectionSummaryDto,
  WorkspaceDeepDiveCardSummary,
  WorkspaceNoteDto,
  WorkspacePaperCardSummary,
  WorkspaceReadingHistoryItemDto,
  WorkspaceSummaryDto,
  WorkspaceTargetStateDto,
  WorkspaceTargetType,
  WorkspaceUploadedFilesResponseDto,
} from "./workspace.types";

const PAPER_CARD_SELECT = {
  id: true,
  title: true,
  doi: true,
  publicationYear: true,
  journalName: true,
  openAccess: true,
  paperAuthors: {
    orderBy: { authorOrder: "asc" as const },
    take: 5,
    select: {
      author: {
        select: { name: true },
      },
    },
  },
} satisfies Prisma.PaperSelect;

const DEEP_DIVE_CARD_SELECT = {
  id: true,
  slug: true,
  status: true,
  defaultLanguage: true,
  paperId: true,
  translations: {
    select: {
      language: true,
      title: true,
    },
  },
} satisfies Prisma.DeepDiveSelect;

type SelectedPaperRow = Prisma.PaperGetPayload<{ select: typeof PAPER_CARD_SELECT }>;
type SelectedDeepDiveRow = Prisma.DeepDiveGetPayload<{
  select: typeof DEEP_DIVE_CARD_SELECT;
}>;

function mapPaperCard(row: SelectedPaperRow): WorkspacePaperCardSummary {
  return {
    id: row.id,
    title: row.title,
    doi: row.doi,
    publicationYear: row.publicationYear,
    journalName: row.journalName,
    openAccess: row.openAccess,
    authors: row.paperAuthors.map((pa) => pa.author.name),
  };
}

function mapDeepDiveCard(row: SelectedDeepDiveRow): WorkspaceDeepDiveCardSummary {
  const titlesByLocale: Partial<Record<"id" | "en", string>> = {};
  for (const tr of row.translations) {
    if (tr.language === "id" || tr.language === "en") {
      titlesByLocale[tr.language] = tr.title;
    }
  }
  return {
    id: row.id,
    slug: row.slug,
    defaultLanguage: row.defaultLanguage,
    titlesByLocale,
    paperId: row.paperId,
  };
}

function pickDeepDiveTitle(dd: SelectedDeepDiveRow | null): string | null {
  if (!dd) {
    return null;
  }
  const preferred = dd.translations.find((t) => t.language === dd.defaultLanguage);
  return preferred?.title ?? dd.translations[0]?.title ?? dd.slug;
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}

export class WorkspaceRepository {
  constructor(private readonly prisma: PrismaClient = getPrismaClient()) {}

  async verifyTargetExists(input: {
    paperId?: string;
    deepDiveId?: string;
  }): Promise<WorkspaceTargetType> {
    if (input.paperId) {
      const paper = await this.prisma.paper.findUnique({
        where: { id: input.paperId },
        select: { id: true },
      });
      if (!paper) {
        throw new AppError("NOT_FOUND", "Target paper was not found.", {
          statusCode: 404,
        });
      }
      return "PAPER";
    }

    if (input.deepDiveId) {
      const deepDive = await this.prisma.deepDive.findFirst({
        where: {
          id: input.deepDiveId,
          status: "PUBLISHED",
        },
        select: { id: true },
      });
      if (!deepDive) {
        throw new AppError("NOT_FOUND", "Target Deep Dive was not found.", {
          statusCode: 404,
        });
      }
      return "DEEP_DIVE";
    }

    throw new AppError("VALIDATION_ERROR", "Target identifier is required.", {
      statusCode: 400,
    });
  }

  async addBookmark(input: {
    userId: string;
    paperId?: string;
    deepDiveId?: string;
  }): Promise<{ inserted: boolean; bookmark: WorkspaceBookmarkItemDto }> {
    const result = await upsertBookmark(
      {
        userId: input.userId,
        paperId: input.paperId,
        deepDiveId: input.deepDiveId,
      },
      this.prisma,
    );

    const row = await this.prisma.bookmark.findFirst({
      where: input.paperId
        ? { userId: input.userId, paperId: input.paperId }
        : { userId: input.userId, deepDiveId: input.deepDiveId },
      include: {
        paper: { select: PAPER_CARD_SELECT },
        deepDive: { select: DEEP_DIVE_CARD_SELECT },
      },
    });

    if (!row) {
      throw new AppError("INTERNAL_ERROR", "Failed to load saved bookmark.", {
        statusCode: 500,
      });
    }

    return {
      inserted: result.inserted,
      bookmark: this.mapBookmarkRow(row),
    };
  }

  private mapBookmarkRow(row: {
    id: string;
    paperId: string | null;
    deepDiveId: string | null;
    createdAt: Date;
    paper: SelectedPaperRow | null;
    deepDive: SelectedDeepDiveRow | null;
  }): WorkspaceBookmarkItemDto {
    const targetType: WorkspaceTargetType = row.paperId ? "PAPER" : "DEEP_DIVE";
    return {
      id: row.id,
      targetType,
      paperId: row.paperId,
      deepDiveId: row.deepDiveId,
      createdAt: row.createdAt.toISOString(),
      paper: row.paper ? mapPaperCard(row.paper) : null,
      deepDive:
        row.deepDive && row.deepDive.status === "PUBLISHED"
          ? mapDeepDiveCard(row.deepDive)
          : null,
    };
  }

  async listBookmarks(input: {
    userId: string;
    type: "ALL" | "PAPER" | "DEEP_DIVE";
    page: number;
    perPage: number;
  }): Promise<{
    items: WorkspaceBookmarkItemDto[];
    pagination: {
      page: number;
      perPage: number;
      totalCount: number;
      hasNextPage: boolean;
    };
  }> {
    const where: Prisma.BookmarkWhereInput = {
      userId: input.userId,
      ...(input.type === "PAPER"
        ? { paperId: { not: null } }
        : input.type === "DEEP_DIVE"
          ? { deepDive: { is: { status: "PUBLISHED" } } }
          : {
              OR: [
                { paperId: { not: null } },
                { deepDive: { is: { status: "PUBLISHED" } } },
              ],
            }),
    };

    const skip = (input.page - 1) * input.perPage;
    const [totalCount, rows] = await Promise.all([
      this.prisma.bookmark.count({ where }),
      this.prisma.bookmark.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip,
        take: input.perPage,
        include: {
          paper: { select: PAPER_CARD_SELECT },
          deepDive: { select: DEEP_DIVE_CARD_SELECT },
        },
      }),
    ]);

    return {
      items: rows.map((row) => this.mapBookmarkRow(row)),
      pagination: {
        page: input.page,
        perPage: input.perPage,
        totalCount,
        hasNextPage: skip + rows.length < totalCount,
      },
    };
  }

  async deleteBookmarkById(userId: string, bookmarkId: string): Promise<boolean> {
    const res = await this.prisma.bookmark.deleteMany({
      where: { id: bookmarkId, userId },
    });
    return res.count > 0;
  }

  async deleteBookmarkByTarget(input: {
    userId: string;
    paperId?: string;
    deepDiveId?: string;
  }): Promise<boolean> {
    const res = await this.prisma.bookmark.deleteMany({
      where: {
        userId: input.userId,
        ...(input.paperId
          ? { paperId: input.paperId }
          : { deepDiveId: input.deepDiveId }),
      },
    });
    return res.count > 0;
  }

  async listCollections(input: {
    userId: string;
    page: number;
    perPage: number;
  }): Promise<{
    items: WorkspaceCollectionSummaryDto[];
    pagination: {
      page: number;
      perPage: number;
      totalCount: number;
      hasNextPage: boolean;
    };
  }> {
    const where: Prisma.CollectionWhereInput = {
      userId: input.userId,
      visibility: "PRIVATE",
    };
    const skip = (input.page - 1) * input.perPage;
    const [totalCount, rows] = await Promise.all([
      this.prisma.collection.count({ where }),
      this.prisma.collection.findMany({
        where,
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        skip,
        take: input.perPage,
        include: {
          _count: { select: { items: true } },
        },
      }),
    ]);

    return {
      items: rows.map((row) => ({
        id: row.id,
        name: row.name,
        description: row.description,
        visibility: row.visibility,
        itemCount: row._count.items,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      })),
      pagination: {
        page: input.page,
        perPage: input.perPage,
        totalCount,
        hasNextPage: skip + rows.length < totalCount,
      },
    };
  }

  async createPrivateCollection(input: {
    userId: string;
    name: string;
    description: string | null;
  }): Promise<WorkspaceCollectionSummaryDto> {
    const visibility: CollectionVisibility = "PRIVATE";
    const row = await this.prisma.collection.create({
      data: {
        userId: input.userId,
        name: input.name,
        description: input.description,
        visibility,
      },
      include: {
        _count: { select: { items: true } },
      },
    });

    return {
      id: row.id,
      name: row.name,
      description: row.description,
      visibility: row.visibility,
      itemCount: row._count.items,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async getOwnedCollectionDetail(input: {
    userId: string;
    collectionId: string;
    page: number;
    perPage: number;
  }): Promise<WorkspaceCollectionDetailDto | null> {
    const collection = await this.prisma.collection.findFirst({
      where: {
        id: input.collectionId,
        userId: input.userId,
      },
      include: {
        _count: { select: { items: true } },
      },
    });
    if (!collection) {
      return null;
    }

    const skip = (input.page - 1) * input.perPage;
    const itemRows = await this.prisma.collectionItem.findMany({
      where: { collectionId: collection.id },
      orderBy: [{ addedAt: "desc" }, { id: "desc" }],
      skip,
      take: input.perPage,
      include: {
        paper: { select: PAPER_CARD_SELECT },
      },
    });

    const totalCount = collection._count.items;
    const items: WorkspaceCollectionItemDto[] = itemRows.map((item) => ({
      id: item.id,
      paperId: item.paperId,
      addedAt: item.addedAt.toISOString(),
      paper: mapPaperCard(item.paper),
    }));

    return {
      collection: {
        id: collection.id,
        name: collection.name,
        description: collection.description,
        visibility: collection.visibility,
        itemCount: totalCount,
        createdAt: collection.createdAt.toISOString(),
        updatedAt: collection.updatedAt.toISOString(),
      },
      items,
      pagination: {
        page: input.page,
        perPage: input.perPage,
        totalCount,
        hasNextPage: skip + itemRows.length < totalCount,
      },
    };
  }

  async updateOwnedCollection(input: {
    userId: string;
    collectionId: string;
    name?: string;
    description?: string | null;
  }): Promise<WorkspaceCollectionSummaryDto | null> {
    const existing = await this.prisma.collection.findFirst({
      where: { id: input.collectionId, userId: input.userId },
      select: { id: true },
    });
    if (!existing) {
      return null;
    }

    const updated = await this.prisma.collection.update({
      where: { id: existing.id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined
          ? { description: input.description }
          : {}),
      },
      include: {
        _count: { select: { items: true } },
      },
    });

    return {
      id: updated.id,
      name: updated.name,
      description: updated.description,
      visibility: updated.visibility,
      itemCount: updated._count.items,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  async deleteOwnedCollection(
    userId: string,
    collectionId: string,
  ): Promise<boolean> {
    const res = await this.prisma.collection.deleteMany({
      where: { id: collectionId, userId },
    });
    return res.count > 0;
  }

  async addPaperToOwnedCollection(input: {
    userId: string;
    collectionId: string;
    paperId: string;
  }): Promise<{ created: boolean; item: WorkspaceCollectionItemDto } | null> {
    const collection = await this.prisma.collection.findFirst({
      where: { id: input.collectionId, userId: input.userId },
      select: { id: true },
    });
    if (!collection) {
      return null;
    }

    const existing = await this.prisma.collectionItem.findUnique({
      where: {
        collectionId_paperId: {
          collectionId: collection.id,
          paperId: input.paperId,
        },
      },
      include: {
        paper: { select: PAPER_CARD_SELECT },
      },
    });
    if (existing) {
      return {
        created: false,
        item: {
          id: existing.id,
          paperId: existing.paperId,
          addedAt: existing.addedAt.toISOString(),
          paper: mapPaperCard(existing.paper),
        },
      };
    }

    try {
      const [createdItem] = await this.prisma.$transaction([
        this.prisma.collectionItem.create({
          data: {
            collectionId: collection.id,
            paperId: input.paperId,
          },
          include: {
            paper: { select: PAPER_CARD_SELECT },
          },
        }),
        this.prisma.collection.update({
          where: { id: collection.id },
          data: { updatedAt: new Date() },
        }),
      ]);

      return {
        created: true,
        item: {
          id: createdItem.id,
          paperId: createdItem.paperId,
          addedAt: createdItem.addedAt.toISOString(),
          paper: mapPaperCard(createdItem.paper),
        },
      };
    } catch (error) {
      if (isUniqueViolation(error)) {
        const concurrent = await this.prisma.collectionItem.findUnique({
          where: {
            collectionId_paperId: {
              collectionId: collection.id,
              paperId: input.paperId,
            },
          },
          include: {
            paper: { select: PAPER_CARD_SELECT },
          },
        });
        if (concurrent) {
          return {
            created: false,
            item: {
              id: concurrent.id,
              paperId: concurrent.paperId,
              addedAt: concurrent.addedAt.toISOString(),
              paper: mapPaperCard(concurrent.paper),
            },
          };
        }
      }
      throw error;
    }
  }

  async removePaperFromOwnedCollection(input: {
    userId: string;
    collectionId: string;
    paperId: string;
  }): Promise<"NOT_FOUND_COLLECTION" | "NOT_FOUND_ITEM" | "REMOVED"> {
    const collection = await this.prisma.collection.findFirst({
      where: { id: input.collectionId, userId: input.userId },
      select: { id: true },
    });
    if (!collection) {
      return "NOT_FOUND_COLLECTION";
    }

    const res = await this.prisma.collectionItem.deleteMany({
      where: {
        collectionId: collection.id,
        paperId: input.paperId,
      },
    });
    if (res.count === 0) {
      return "NOT_FOUND_ITEM";
    }

    await this.prisma.collection
      .update({
        where: { id: collection.id },
        data: { updatedAt: new Date() },
      })
      .catch(() => undefined);

    return "REMOVED";
  }

  private mapNoteRow(row: {
    id: string;
    paperId: string | null;
    deepDiveId: string | null;
    content: string;
    createdAt: Date;
    updatedAt: Date;
    paper: { title: string } | null;
    deepDive: SelectedDeepDiveRow | null;
  }): WorkspaceNoteDto {
    const targetType: WorkspaceTargetType = row.paperId ? "PAPER" : "DEEP_DIVE";
    return {
      id: row.id,
      targetType,
      paperId: row.paperId,
      deepDiveId: row.deepDiveId,
      content: row.content,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      targetTitle: row.paper
        ? row.paper.title
        : pickDeepDiveTitle(row.deepDive),
      deepDiveSlug:
        row.deepDive && row.deepDive.status === "PUBLISHED"
          ? row.deepDive.slug
          : null,
    };
  }

  async listNotes(input: {
    userId: string;
    paperId?: string;
    deepDiveId?: string;
    q?: string;
    page: number;
    perPage: number;
  }): Promise<{
    items: WorkspaceNoteDto[];
    pagination: {
      page: number;
      perPage: number;
      totalCount: number;
      hasNextPage: boolean;
    };
  }> {
    const where: Prisma.NoteWhereInput = {
      userId: input.userId,
      ...(input.paperId ? { paperId: input.paperId } : {}),
      ...(input.deepDiveId ? { deepDiveId: input.deepDiveId } : {}),
      ...(input.q && input.q.length > 0
        ? {
            content: {
              contains: input.q,
              mode: "insensitive",
            },
          }
        : {}),
    };

    const skip = (input.page - 1) * input.perPage;
    const [totalCount, rows] = await Promise.all([
      this.prisma.note.count({ where }),
      this.prisma.note.findMany({
        where,
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        skip,
        take: input.perPage,
        include: {
          paper: { select: { title: true } },
          deepDive: { select: DEEP_DIVE_CARD_SELECT },
        },
      }),
    ]);

    return {
      items: rows.map((row) => this.mapNoteRow(row)),
      pagination: {
        page: input.page,
        perPage: input.perPage,
        totalCount,
        hasNextPage: skip + rows.length < totalCount,
      },
    };
  }

  async createNote(input: {
    userId: string;
    paperId?: string;
    deepDiveId?: string;
    content: string;
  }): Promise<WorkspaceNoteDto> {
    const row = await this.prisma.note.create({
      data: {
        userId: input.userId,
        paperId: input.paperId ?? null,
        deepDiveId: input.deepDiveId ?? null,
        content: input.content,
      },
      include: {
        paper: { select: { title: true } },
        deepDive: { select: DEEP_DIVE_CARD_SELECT },
      },
    });
    return this.mapNoteRow(row);
  }

  async updateOwnedNoteWithConcurrency(input: {
    userId: string;
    noteId: string;
    content: string;
    expectedUpdatedAt: Date;
  }): Promise<
    | { status: "NOT_FOUND" }
    | { status: "CONFLICT"; currentUpdatedAt: Date }
    | { status: "UPDATED"; note: WorkspaceNoteDto }
  > {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.note.findFirst({
        where: { id: input.noteId, userId: input.userId },
        select: { id: true, updatedAt: true },
      });
      if (!existing) {
        return { status: "NOT_FOUND" };
      }

      const nextUpdatedAt = new Date();
      const updated = await tx.note.updateMany({
        where: {
          id: input.noteId,
          userId: input.userId,
          updatedAt: input.expectedUpdatedAt,
        },
        data: {
          content: input.content,
          updatedAt: nextUpdatedAt,
        },
      });

      if (updated.count === 0) {
        const latest = await tx.note.findFirst({
          where: { id: input.noteId, userId: input.userId },
          select: { updatedAt: true },
        });
        return {
          status: "CONFLICT",
          currentUpdatedAt: latest?.updatedAt ?? existing.updatedAt,
        };
      }

      const fresh = await tx.note.findUnique({
        where: { id: input.noteId },
        include: {
          paper: { select: { title: true } },
          deepDive: { select: DEEP_DIVE_CARD_SELECT },
        },
      });
      if (!fresh) {
        return { status: "NOT_FOUND" };
      }

      return {
        status: "UPDATED",
        note: this.mapNoteRow(fresh),
      };
    });
  }

  async deleteOwnedNote(userId: string, noteId: string): Promise<boolean> {
    const res = await this.prisma.note.deleteMany({
      where: { id: noteId, userId },
    });
    return res.count > 0;
  }

  async recordReadingHistory(input: {
    userId: string;
    paperId?: string;
    deepDiveId?: string;
  }): Promise<{ id: string; lastReadAt: string }> {
    const res = await upsertReadingHistory(
      {
        userId: input.userId,
        paperId: input.paperId,
        deepDiveId: input.deepDiveId,
      },
      this.prisma,
    );
    return {
      id: res.id,
      lastReadAt: res.lastReadAt.toISOString(),
    };
  }

  private mapHistoryRow(row: {
    id: string;
    paperId: string | null;
    deepDiveId: string | null;
    lastReadAt: Date;
    paper: SelectedPaperRow | null;
    deepDive: SelectedDeepDiveRow | null;
  }): WorkspaceReadingHistoryItemDto {
    const targetType: WorkspaceTargetType = row.paperId ? "PAPER" : "DEEP_DIVE";
    return {
      id: row.id,
      targetType,
      paperId: row.paperId,
      deepDiveId: row.deepDiveId,
      lastReadAt: row.lastReadAt.toISOString(),
      paper: row.paper ? mapPaperCard(row.paper) : null,
      deepDive:
        row.deepDive && row.deepDive.status === "PUBLISHED"
          ? mapDeepDiveCard(row.deepDive)
          : null,
    };
  }

  async listReadingHistory(input: {
    userId: string;
    type: "ALL" | "PAPER" | "DEEP_DIVE";
    page: number;
    perPage: number;
  }): Promise<{
    items: WorkspaceReadingHistoryItemDto[];
    pagination: {
      page: number;
      perPage: number;
      totalCount: number;
      hasNextPage: boolean;
    };
  }> {
    const where: Prisma.ReadingHistoryWhereInput = {
      userId: input.userId,
      ...(input.type === "PAPER"
        ? { paperId: { not: null } }
        : input.type === "DEEP_DIVE"
          ? { deepDive: { is: { status: "PUBLISHED" } } }
          : {
              OR: [
                { paperId: { not: null } },
                { deepDive: { is: { status: "PUBLISHED" } } },
              ],
            }),
    };

    const skip = (input.page - 1) * input.perPage;
    const [totalCount, rows] = await Promise.all([
      this.prisma.readingHistory.count({ where }),
      this.prisma.readingHistory.findMany({
        where,
        orderBy: [{ lastReadAt: "desc" }, { id: "desc" }],
        skip,
        take: input.perPage,
        include: {
          paper: { select: PAPER_CARD_SELECT },
          deepDive: { select: DEEP_DIVE_CARD_SELECT },
        },
      }),
    ]);

    return {
      items: rows.map((row) => this.mapHistoryRow(row)),
      pagination: {
        page: input.page,
        perPage: input.perPage,
        totalCount,
        hasNextPage: skip + rows.length < totalCount,
      },
    };
  }

  async deleteReadingHistoryItem(
    userId: string,
    historyId: string,
  ): Promise<boolean> {
    const res = await this.prisma.readingHistory.deleteMany({
      where: { id: historyId, userId },
    });
    return res.count > 0;
  }

  async clearAllReadingHistory(userId: string): Promise<number> {
    const res = await this.prisma.readingHistory.deleteMany({
      where: { userId },
    });
    return res.count;
  }

  async listUserUploadedFiles(input: {
    userId: string;
    page: number;
    perPage: number;
  }): Promise<WorkspaceUploadedFilesResponseDto> {
    const where: Prisma.PaperFileWhereInput = {
      uploadedBy: input.userId,
      accessType: "USER_UPLOAD" satisfies FileAccessType,
      scanStatus: {
        in: ["PENDING", "CLEAN"] satisfies FileScanStatus[],
      },
    };

    const skip = (input.page - 1) * input.perPage;

    const [totalCount, rows, quotaUsage] = await Promise.all([
      this.prisma.paperFile.count({ where }),
      this.prisma.paperFile.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip,
        take: input.perPage,
        select: {
          id: true,
          paperId: true,
          originalFilename: true,
          mimeType: true,
          fileSize: true,
          accessType: true,
          scanStatus: true,
          extractionStatus: true,
          createdAt: true,
          paper: {
            select: {
              id: true,
              title: true,
              doi: true,
              publicationYear: true,
            },
          },
        },
      }),
      this.prisma.$transaction((tx) =>
        getActiveUserQuotaUsage(tx, input.userId),
      ),
    ]);

    return {
      items: rows.map((row) => ({
        id: row.id,
        paperId: row.paperId,
        originalFilename: row.originalFilename,
        mimeType: row.mimeType,
        fileSize: row.fileSize,
        accessType: row.accessType,
        scanStatus: row.scanStatus,
        extractionStatus: row.extractionStatus as FileExtractionStatus,
        ready: row.scanStatus === "CLEAN",
        createdAt: row.createdAt.toISOString(),
        paper: {
          id: row.paper.id,
          title: row.paper.title,
          doi: row.paper.doi,
          publicationYear: row.paper.publicationYear,
        },
      })),
      pagination: {
        page: input.page,
        perPage: input.perPage,
        totalCount,
        hasNextPage: skip + rows.length < totalCount,
      },
      quota: {
        fileCount: quotaUsage.fileCount,
        maxFiles: MAX_USER_UPLOAD_FILES,
        totalBytes: quotaUsage.totalBytes,
        maxBytes: MAX_USER_UPLOAD_TOTAL_BYTES,
      },
    };
  }

  async getTargetState(input: {
    userId: string;
    paperId?: string;
    deepDiveId?: string;
  }): Promise<WorkspaceTargetStateDto> {
    if (input.paperId) {
      const [bookmark, memberships, notesCount] = await Promise.all([
        this.prisma.bookmark.findFirst({
          where: { userId: input.userId, paperId: input.paperId },
          select: { id: true },
        }),
        this.prisma.collectionItem.findMany({
          where: {
            paperId: input.paperId,
            collection: {
              userId: input.userId,
              visibility: "PRIVATE",
            },
          },
          select: { collectionId: true },
        }),
        this.prisma.note.count({
          where: { userId: input.userId, paperId: input.paperId },
        }),
      ]);

      return {
        targetType: "PAPER",
        targetId: input.paperId,
        bookmarked: Boolean(bookmark),
        bookmarkId: bookmark?.id ?? null,
        collectionIds: memberships.map((m) => m.collectionId),
        notesCount,
      };
    }

    const deepDiveId = input.deepDiveId!;
    const [bookmark, notesCount] = await Promise.all([
      this.prisma.bookmark.findFirst({
        where: { userId: input.userId, deepDiveId },
        select: { id: true },
      }),
      this.prisma.note.count({
        where: { userId: input.userId, deepDiveId },
      }),
    ]);

    return {
      targetType: "DEEP_DIVE",
      targetId: deepDiveId,
      bookmarked: Boolean(bookmark),
      bookmarkId: bookmark?.id ?? null,
      collectionIds: [],
      notesCount,
    };
  }

  async getWorkspaceSummary(userId: string): Promise<WorkspaceSummaryDto> {
    const activeFilesWhere: Prisma.PaperFileWhereInput = {
      uploadedBy: userId,
      accessType: "USER_UPLOAD",
      scanStatus: { in: ["PENDING", "CLEAN"] },
    };

    const [
      collectionsCount,
      bookmarksCount,
      notesCount,
      historyCount,
      uploadedFilesCount,
      recentCollections,
      recentBookmarks,
      recentNotes,
      recentHistory,
      quotaUsage,
    ] = await Promise.all([
      this.prisma.collection.count({
        where: { userId, visibility: "PRIVATE" },
      }),
      this.prisma.bookmark.count({
        where: {
          userId,
          OR: [
            { paperId: { not: null } },
            { deepDive: { is: { status: "PUBLISHED" } } },
          ],
        },
      }),
      this.prisma.note.count({ where: { userId } }),
      this.prisma.readingHistory.count({
        where: {
          userId,
          OR: [
            { paperId: { not: null } },
            { deepDive: { is: { status: "PUBLISHED" } } },
          ],
        },
      }),
      this.prisma.paperFile.count({ where: activeFilesWhere }),
      this.listCollections({ userId, page: 1, perPage: 5 }),
      this.listBookmarks({ userId, type: "ALL", page: 1, perPage: 5 }),
      this.listNotes({ userId, page: 1, perPage: 5 }),
      this.listReadingHistory({ userId, type: "ALL", page: 1, perPage: 5 }),
      this.prisma.$transaction((tx) => getActiveUserQuotaUsage(tx, userId)),
    ]);

    return {
      counts: {
        collections: collectionsCount,
        bookmarks: bookmarksCount,
        notes: notesCount,
        readingHistory: historyCount,
        uploadedFiles: uploadedFilesCount,
      },
      recentCollections: recentCollections.items,
      recentBookmarks: recentBookmarks.items,
      recentNotes: recentNotes.items,
      recentHistory: recentHistory.items,
      quota: {
        fileCount: quotaUsage.fileCount,
        maxFiles: MAX_USER_UPLOAD_FILES,
        totalBytes: quotaUsage.totalBytes,
        maxBytes: MAX_USER_UPLOAD_TOTAL_BYTES,
      },
    };
  }
}
