export {
  BLOCK_ID_REGEX,
  BlockIdSchema,
  BlockquoteBlockSchema,
  CalloutBlockSchema,
  ChartBlockSchema,
  CitationBlockSchema,
  ContentBlockSchema,
  ContentDocumentV1Schema,
  DividerBlockSchema,
  EvidenceCitationDataSchema,
  HeadingBlockSchema,
  ImageBlockSchema,
  ImageCaptionBlockSchema,
  ListBlockSchema,
  MathBlockSchema,
  ParagraphBlockSchema,
  ReferenceCitationDataSchema,
  TableBlockSchema,
  extractCitationRefs,
  type CitationBlock,
  type CitationEvidenceLink,
  type ContentBlock,
  type ContentBlockType,
  type ContentDocumentV1,
  type ExtractedCitationRefs,
  type SectionContentLike,
} from "./content-blocks.schema";

export {
  generateStableBlockId,
  mapAnalysisSectionToEditorialContent,
  mapMarkdownTextToContentDocument,
  type AnalysisSectionSourceInput,
  type MapAnalysisContentOptions,
  type MappedEditorialSectionContent,
  type SourceEvidenceCitationInput,
  type SourcePaperReferenceInput,
} from "./content-blocks.mapper";

export {
  ContentDocumentMigrationError,
  migrateContentDocument,
  type ContentDocumentMigrationErrorCode,
} from "./content-blocks.migrator";

export {
  READING_WPM,
  calculateReadingTimeMinutes,
  countReadableWords,
  extractReadableTextFromDocument,
  type CalculateReadingTimeOptions,
} from "./reading-time";
