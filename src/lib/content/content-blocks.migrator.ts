import {
  ContentDocumentV1Schema,
  type ContentDocumentV1,
} from "./content-blocks.schema";

export type ContentDocumentMigrationErrorCode =
  | "MALFORMED_DOCUMENT"
  | "UNSUPPORTED_VERSION"
  | "INVALID_DOCUMENT";

export class ContentDocumentMigrationError extends Error {
  readonly code: ContentDocumentMigrationErrorCode;

  constructor(code: ContentDocumentMigrationErrorCode, message: string) {
    super(message);
    this.name = "ContentDocumentMigrationError";
    this.code = code;
  }
}

/**
 * Validates and migrates an unknown JSONB payload into a normalized ContentDocumentV1.
 * Explicitly rejects unsupported versions and malformed documents without
 * silently discarding invalid blocks.
 */
export function migrateContentDocument(input: unknown): ContentDocumentV1 {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    throw new ContentDocumentMigrationError(
      "MALFORMED_DOCUMENT",
      "ContentDocument must be a non-null JSON object.",
    );
  }

  const candidate = input as Record<string, unknown>;
  const version = candidate.version;

  if (typeof version !== "number" || !Number.isInteger(version)) {
    throw new ContentDocumentMigrationError(
      "MALFORMED_DOCUMENT",
      "ContentDocument must specify an integer 'version' field.",
    );
  }

  if (version !== 1) {
    throw new ContentDocumentMigrationError(
      "UNSUPPORTED_VERSION",
      `Unsupported ContentDocument version '${version}'. Only version 1 is supported.`,
    );
  }

  const parsed = ContentDocumentV1Schema.safeParse(candidate);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`)
      .join("; ");
    throw new ContentDocumentMigrationError(
      "INVALID_DOCUMENT",
      `Invalid ContentDocument v1: ${details}`,
    );
  }

  return parsed.data;
}
