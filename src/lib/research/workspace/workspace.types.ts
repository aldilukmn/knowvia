import type {
  CollectionVisibility,
  FileAccessType,
  FileExtractionStatus,
  FileScanStatus,
} from "@prisma/client";
import { z } from "zod";
import {
  MAX_USER_UPLOAD_FILES,
  MAX_USER_UPLOAD_TOTAL_BYTES,
} from "@/lib/research/files/file-limits";

export const WORKSPACE_DEFAULT_PER_PAGE = 20;
export const WORKSPACE_MAX_PER_PAGE = 50;
export const COLLECTION_NAME_MAX_LENGTH = 150;
export const COLLECTION_DESCRIPTION_MAX_LENGTH = 2_000;
export const NOTE_CONTENT_MAX_LENGTH = 20_000;

export type WorkspaceTargetType = "PAPER" | "DEEP_DIVE";

export const UuidSchema = z.string().uuid("Must be a valid UUID.");

export const WorkspaceTargetInputSchema = z
  .object({
    paperId: z.string().uuid("paperId must be a valid UUID.").optional(),
    deepDiveId: z.string().uuid("deepDiveId must be a valid UUID.").optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    const hasPaper = typeof val.paperId === "string";
    const hasDeepDive = typeof val.deepDiveId === "string";
    if (hasPaper === hasDeepDive) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Exactly one of paperId or deepDiveId must be provided.",
      });
    }
  });

export const WorkspacePaginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce
    .number()
    .int()
    .min(1)
    .max(WORKSPACE_MAX_PER_PAGE)
    .default(WORKSPACE_DEFAULT_PER_PAGE),
});

export const WorkspaceTargetFilterSchema = WorkspacePaginationSchema.extend({
  type: z.enum(["ALL", "PAPER", "DEEP_DIVE"]).default("ALL"),
});

export const CreateCollectionInputSchema = z
  .object({
    name: z
      .string()
      .transform((s) => s.normalize("NFC").trim())
      .refine((s) => s.length >= 1, "Collection name is required.")
      .refine(
        (s) => s.length <= COLLECTION_NAME_MAX_LENGTH,
        `Collection name must not exceed ${COLLECTION_NAME_MAX_LENGTH} characters.`,
      ),
    description: z
      .string()
      .transform((s) => s.normalize("NFC").trim())
      .refine(
        (s) => s.length <= COLLECTION_DESCRIPTION_MAX_LENGTH,
        `Collection description must not exceed ${COLLECTION_DESCRIPTION_MAX_LENGTH} characters.`,
      )
      .nullable()
      .optional(),
    visibility: z.enum(["PRIVATE", "PUBLIC"]).optional(),
  })
  .strict();

export const UpdateCollectionInputSchema = z
  .object({
    name: z
      .string()
      .transform((s) => s.normalize("NFC").trim())
      .refine((s) => s.length >= 1, "Collection name must not be empty.")
      .refine(
        (s) => s.length <= COLLECTION_NAME_MAX_LENGTH,
        `Collection name must not exceed ${COLLECTION_NAME_MAX_LENGTH} characters.`,
      )
      .optional(),
    description: z
      .string()
      .transform((s) => s.normalize("NFC").trim())
      .refine(
        (s) => s.length <= COLLECTION_DESCRIPTION_MAX_LENGTH,
        `Collection description must not exceed ${COLLECTION_DESCRIPTION_MAX_LENGTH} characters.`,
      )
      .nullable()
      .optional(),
    visibility: z.enum(["PRIVATE", "PUBLIC"]).optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (
      val.name === undefined &&
      val.description === undefined &&
      val.visibility === undefined
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "At least one field must be provided for collection update.",
      });
    }
  });

export const AddCollectionItemInputSchema = z
  .object({
    paperId: z.string().uuid("paperId must be a valid UUID."),
  })
  .strict();

export const NoteListQuerySchema = WorkspacePaginationSchema.extend({
  paperId: z.string().uuid("paperId must be a valid UUID.").optional(),
  deepDiveId: z.string().uuid("deepDiveId must be a valid UUID.").optional(),
  q: z
    .string()
    .transform((s) => s.normalize("NFC").trim())
    .refine((s) => s.length <= 200, "Search query is too long.")
    .optional(),
}).superRefine((val, ctx) => {
  if (val.paperId && val.deepDiveId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Cannot filter simultaneously by both paperId and deepDiveId.",
    });
  }
});

export const CreateNoteInputSchema = z
  .object({
    paperId: z.string().uuid("paperId must be a valid UUID.").optional(),
    deepDiveId: z.string().uuid("deepDiveId must be a valid UUID.").optional(),
    content: z
      .string()
      .transform((s) => s.normalize("NFC").trim())
      .refine((s) => s.length >= 1, "Note content is required.")
      .refine(
        (s) => s.length <= NOTE_CONTENT_MAX_LENGTH,
        `Note content must not exceed ${NOTE_CONTENT_MAX_LENGTH} characters.`,
      ),
  })
  .strict()
  .superRefine((val, ctx) => {
    const hasPaper = typeof val.paperId === "string";
    const hasDeepDive = typeof val.deepDiveId === "string";
    if (hasPaper === hasDeepDive) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Exactly one of paperId or deepDiveId must be provided.",
      });
    }
  });

export const UpdateNoteInputSchema = z
  .object({
    content: z
      .string()
      .transform((s) => s.normalize("NFC").trim())
      .refine((s) => s.length >= 1, "Note content is required.")
      .refine(
        (s) => s.length <= NOTE_CONTENT_MAX_LENGTH,
        `Note content must not exceed ${NOTE_CONTENT_MAX_LENGTH} characters.`,
      ),
    expectedUpdatedAt: z
      .string()
      .datetime("expectedUpdatedAt must be an ISO-8601 timestamp."),
  })
  .strict();

export interface WorkspacePaperCardSummary {
  id: string;
  title: string;
  doi: string | null;
  publicationYear: number | null;
  journalName: string | null;
  openAccess: boolean | null;
  authors: string[];
}

export interface WorkspaceDeepDiveCardSummary {
  id: string;
  slug: string;
  defaultLanguage: "id" | "en";
  titlesByLocale: Partial<Record<"id" | "en", string>>;
  paperId: string;
}

export interface WorkspaceBookmarkItemDto {
  id: string;
  targetType: WorkspaceTargetType;
  paperId: string | null;
  deepDiveId: string | null;
  createdAt: string;
  paper: WorkspacePaperCardSummary | null;
  deepDive: WorkspaceDeepDiveCardSummary | null;
}

export interface WorkspaceCollectionSummaryDto {
  id: string;
  name: string;
  description: string | null;
  visibility: CollectionVisibility;
  itemCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceCollectionItemDto {
  id: string;
  paperId: string;
  addedAt: string;
  paper: WorkspacePaperCardSummary;
}

export interface WorkspaceCollectionDetailDto {
  collection: WorkspaceCollectionSummaryDto;
  items: WorkspaceCollectionItemDto[];
  pagination: {
    page: number;
    perPage: number;
    totalCount: number;
    hasNextPage: boolean;
  };
}

export interface WorkspaceNoteDto {
  id: string;
  targetType: WorkspaceTargetType;
  paperId: string | null;
  deepDiveId: string | null;
  content: string;
  createdAt: string;
  updatedAt: string;
  targetTitle: string | null;
  deepDiveSlug: string | null;
}

export interface WorkspaceReadingHistoryItemDto {
  id: string;
  targetType: WorkspaceTargetType;
  paperId: string | null;
  deepDiveId: string | null;
  lastReadAt: string;
  paper: WorkspacePaperCardSummary | null;
  deepDive: WorkspaceDeepDiveCardSummary | null;
}

export interface WorkspaceUploadedFileItemDto {
  id: string;
  paperId: string;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  accessType: FileAccessType;
  scanStatus: FileScanStatus;
  extractionStatus: FileExtractionStatus;
  ready: boolean;
  createdAt: string;
  paper: {
    id: string;
    title: string;
    doi: string | null;
    publicationYear: number | null;
  };
}

export interface WorkspaceUploadedFilesResponseDto {
  items: WorkspaceUploadedFileItemDto[];
  pagination: {
    page: number;
    perPage: number;
    totalCount: number;
    hasNextPage: boolean;
  };
  quota: {
    fileCount: number;
    maxFiles: number;
    totalBytes: number;
    maxBytes: number;
  };
}

export interface WorkspaceTargetStateDto {
  targetType: WorkspaceTargetType;
  targetId: string;
  bookmarked: boolean;
  bookmarkId: string | null;
  collectionIds: string[];
  notesCount: number;
}

export interface WorkspaceSummaryDto {
  counts: {
    collections: number;
    bookmarks: number;
    notes: number;
    readingHistory: number;
    uploadedFiles: number;
  };
  recentCollections: WorkspaceCollectionSummaryDto[];
  recentBookmarks: WorkspaceBookmarkItemDto[];
  recentNotes: WorkspaceNoteDto[];
  recentHistory: WorkspaceReadingHistoryItemDto[];
  quota: {
    fileCount: number;
    maxFiles: typeof MAX_USER_UPLOAD_FILES;
    totalBytes: number;
    maxBytes: typeof MAX_USER_UPLOAD_TOTAL_BYTES;
  };
}
