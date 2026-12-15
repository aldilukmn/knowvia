import { z } from "zod";

export const BLOCK_ID_REGEX = /^[a-zA-Z0-9_-]{4,64}$/;

export const BlockIdSchema = z
  .string()
  .regex(
    BLOCK_ID_REGEX,
    "Block ID must be 4-64 characters matching ^[a-zA-Z0-9_-]{4,64}$",
  );

// 1. heading
export const HeadingBlockSchema = z
  .object({
    id: BlockIdSchema,
    type: z.literal("heading"),
    data: z
      .object({
        level: z.union([z.literal(2), z.literal(3), z.literal(4)]),
        text: z.string().trim().min(1).max(300),
      })
      .strict(),
  })
  .strict();

// 2. paragraph
export const ParagraphBlockSchema = z
  .object({
    id: BlockIdSchema,
    type: z.literal("paragraph"),
    data: z
      .object({
        text: z.string().trim().min(1).max(10000),
      })
      .strict(),
  })
  .strict();

// 3. image
export const ImageBlockSchema = z
  .object({
    id: BlockIdSchema,
    type: z.literal("image"),
    data: z
      .object({
        storageKey: z
          .string()
          .trim()
          .min(1)
          .max(512)
          .refine(
            (key) => !key.toLowerCase().startsWith("data:"),
            "Image storageKey must reference object storage, not inline base64 data URI",
          ),
        alt: z.string().trim().min(1).max(300),
        width: z.number().int().positive().max(10000).optional(),
        height: z.number().int().positive().max(10000).optional(),
      })
      .strict(),
  })
  .strict();

// 4. image_caption
export const ImageCaptionBlockSchema = z
  .object({
    id: BlockIdSchema,
    type: z.literal("image_caption"),
    data: z
      .object({
        text: z.string().trim().min(1).max(500),
        credit: z.string().trim().min(1).max(200).optional(),
        targetBlockId: BlockIdSchema.optional(),
      })
      .strict(),
  })
  .strict();

// 5. table
export const TableBlockSchema = z
  .object({
    id: BlockIdSchema,
    type: z.literal("table"),
    data: z
      .object({
        caption: z.string().trim().min(1).max(300).optional(),
        headers: z.array(z.string().trim().min(1).max(200)).min(1).max(12),
        rows: z.array(z.array(z.string().max(1000))).min(1).max(100),
      })
      .strict()
      .refine(
        (table) => table.rows.every((row) => row.length === table.headers.length),
        {
          message:
            "Every table row must contain the exact same number of cells as headers",
          path: ["rows"],
        },
      ),
  })
  .strict();

// 6. chart
export const ChartBlockSchema = z
  .object({
    id: BlockIdSchema,
    type: z.literal("chart"),
    data: z
      .object({
        chartType: z.enum(["bar", "line", "scatter", "pie"]),
        title: z.string().trim().min(1).max(300),
        xKey: z.string().trim().min(1).max(100),
        yKeys: z.array(z.string().trim().min(1).max(100)).min(1).max(5),
        data: z
          .array(z.record(z.string(), z.union([z.string(), z.number()])))
          .min(1)
          .max(200),
        sourceNote: z.string().trim().min(1).max(500).optional(),
      })
      .strict(),
  })
  .strict();

// 7. blockquote
export const BlockquoteBlockSchema = z
  .object({
    id: BlockIdSchema,
    type: z.literal("blockquote"),
    data: z
      .object({
        text: z.string().trim().min(1).max(2000),
        attribution: z.string().trim().min(1).max(300).optional(),
      })
      .strict(),
  })
  .strict();

// 8. citation (strict discriminated union separating reference vs verified evidence)
export const ReferenceCitationDataSchema = z
  .object({
    kind: z.literal("reference"),
    paperId: z.string().uuid(),
    pageNumber: z.number().int().min(1).optional(),
    quote: z.string().trim().min(1).max(1500).optional(),
    label: z.string().trim().min(1).max(200).optional(),
  })
  .strict();

export const EvidenceCitationDataSchema = z
  .object({
    kind: z.literal("evidence"),
    paperId: z.string().uuid(),
    evidenceCitationId: z.string().uuid(),
    pageNumber: z.number().int().min(1).optional(),
    quote: z.string().trim().min(1).max(1500).optional(),
    label: z.string().trim().min(1).max(200).optional(),
  })
  .strict();

export const CitationBlockSchema = z
  .object({
    id: BlockIdSchema,
    type: z.literal("citation"),
    data: z.discriminatedUnion("kind", [
      ReferenceCitationDataSchema,
      EvidenceCitationDataSchema,
    ]),
  })
  .strict();

// 9. callout
export const CalloutBlockSchema = z
  .object({
    id: BlockIdSchema,
    type: z.literal("callout"),
    data: z
      .object({
        variant: z.enum(["info", "warning", "limitation", "finding"]),
        title: z.string().trim().min(1).max(200).optional(),
        text: z.string().trim().min(1).max(3000),
      })
      .strict(),
  })
  .strict();

// 10. math
export const MathBlockSchema = z
  .object({
    id: BlockIdSchema,
    type: z.literal("math"),
    data: z
      .object({
        latex: z.string().trim().min(1).max(1000),
        displayMode: z.boolean(),
      })
      .strict(),
  })
  .strict();

// 11. list
export const ListBlockSchema = z
  .object({
    id: BlockIdSchema,
    type: z.literal("list"),
    data: z
      .object({
        style: z.enum(["unordered", "ordered"]),
        items: z.array(z.string().trim().min(1).max(2000)).min(1).max(50),
      })
      .strict(),
  })
  .strict();

// 12. divider
export const DividerBlockSchema = z
  .object({
    id: BlockIdSchema,
    type: z.literal("divider"),
    data: z.object({}).strict(),
  })
  .strict();

export const ContentBlockSchema = z.discriminatedUnion("type", [
  HeadingBlockSchema,
  ParagraphBlockSchema,
  ImageBlockSchema,
  ImageCaptionBlockSchema,
  TableBlockSchema,
  ChartBlockSchema,
  BlockquoteBlockSchema,
  CitationBlockSchema,
  CalloutBlockSchema,
  MathBlockSchema,
  ListBlockSchema,
  DividerBlockSchema,
]);

export const ContentDocumentV1Schema = z
  .object({
    version: z.literal(1),
    blocks: z.array(ContentBlockSchema),
  })
  .strict()
  .superRefine((doc, ctx) => {
    const seenIds = new Map<string, number>();
    doc.blocks.forEach((block, index) => {
      const existingIndex = seenIds.get(block.id);
      if (existingIndex !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate block id '${block.id}' (already used at index ${existingIndex})`,
          path: ["blocks", index, "id"],
        });
      } else {
        seenIds.set(block.id, index);
      }
    });
  });

export type ContentBlock = z.infer<typeof ContentBlockSchema>;
export type ContentBlockType = ContentBlock["type"];
export type CitationBlock = z.infer<typeof CitationBlockSchema>;
export type ContentDocumentV1 = z.infer<typeof ContentDocumentV1Schema>;

export interface SectionContentLike {
  simpleContent?: unknown;
  detailedContent?: unknown;
  academicContent?: unknown;
}

export interface CitationEvidenceLink {
  paperId: string;
  evidenceCitationId: string;
}

export interface ExtractedCitationRefs {
  paperIds: string[];
  evidenceCitationIds: string[];
  evidenceLinks: CitationEvidenceLink[];
}

function isContentDocumentLike(value: unknown): value is ContentDocumentV1 {
  return (
    value !== null &&
    typeof value === "object" &&
    "blocks" in value &&
    Array.isArray((value as { blocks: unknown }).blocks)
  );
}

function normalizeDocumentsInput(
  input:
    | ContentDocumentV1
    | readonly ContentDocumentV1[]
    | readonly SectionContentLike[],
): ContentDocumentV1[] {
  if (!Array.isArray(input)) {
    return isContentDocumentLike(input) ? [input] : [];
  }

  const docs: ContentDocumentV1[] = [];
  for (const item of input) {
    if (isContentDocumentLike(item)) {
      docs.push(item);
      continue;
    }
    if (item !== null && typeof item === "object") {
      const section = item as SectionContentLike;
      if (isContentDocumentLike(section.simpleContent)) {
        docs.push(section.simpleContent);
      }
      if (isContentDocumentLike(section.detailedContent)) {
        docs.push(section.detailedContent);
      }
      if (isContentDocumentLike(section.academicContent)) {
        docs.push(section.academicContent);
      }
    }
  }
  return docs;
}

/**
 * Extracts deduplicated `paperId` and `evidenceCitationId` values in stable
 * encounter order from a single ContentDocument, an array of documents, or an
 * array of Deep Dive sections across all three content depths.
 */
export function extractCitationRefs(
  input:
    | ContentDocumentV1
    | readonly ContentDocumentV1[]
    | readonly SectionContentLike[],
): ExtractedCitationRefs {
  const paperIdSet = new Set<string>();
  const evidenceIdSet = new Set<string>();
  const evidenceLinks: CitationEvidenceLink[] = [];
  const seenLinkKeys = new Set<string>();

  const docs = normalizeDocumentsInput(input);

  for (const doc of docs) {
    for (const block of doc.blocks) {
      if (!block || block.type !== "citation" || !block.data) {
        continue;
      }

      const data = block.data;
      if (typeof data.paperId === "string" && data.paperId.length > 0) {
        paperIdSet.add(data.paperId);
      }

      if (
        data.kind === "evidence" &&
        typeof data.evidenceCitationId === "string" &&
        data.evidenceCitationId.length > 0
      ) {
        evidenceIdSet.add(data.evidenceCitationId);
        const linkKey = `${data.paperId}:${data.evidenceCitationId}`;
        if (!seenLinkKeys.has(linkKey) && typeof data.paperId === "string") {
          seenLinkKeys.add(linkKey);
          evidenceLinks.push({
            paperId: data.paperId,
            evidenceCitationId: data.evidenceCitationId,
          });
        }
      }
    }
  }

  return {
    paperIds: Array.from(paperIdSet),
    evidenceCitationIds: Array.from(evidenceIdSet),
    evidenceLinks,
  };
}
