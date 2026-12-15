import { z } from "zod";
import { sanitizeHttpUrl } from "@/infrastructure/providers/doi";
import {
  ExternalPaperProviderSchema,
  FieldProvenanceEntrySchema,
  SafeHttpUrlSchema,
  type ExternalPaperProvider,
  type FieldProvenanceEntry,
  type NormalizedPaperMetadata,
} from "@/infrastructure/providers/provider.types";
import { AppError } from "@/lib/errors/app-error";

export const PROVENANCE_SCHEMA_VERSION = 1 as const;
export const MAX_PROVENANCE_CONFLICTS = 50;
export const MAX_PROVENANCE_JSON_BYTES = 16_384;
export const MAX_CONFLICT_VALUE_LENGTH = 240;

export const TRACKABLE_PAPER_FIELDS = [
  "title",
  "subtitle",
  "abstract",
  "doi",
  "publicationYear",
  "publicationDate",
  "publisher",
  "journalName",
  "volume",
  "issue",
  "pageRange",
  "paperType",
  "language",
  "authors",
  "citationCount",
  "openAccess",
  "oaStatus",
  "oaUrl",
  "license",
  "landingPageUrl",
  "pdfUrl",
  "sourceUrl",
] as const;

export type TrackablePaperField = (typeof TRACKABLE_PAPER_FIELDS)[number];

export type FieldAttributionMap = Partial<
  Record<TrackablePaperField, FieldProvenanceEntry>
>;

export const ProviderSourceRecordSchema = z
  .object({
    provider: ExternalPaperProviderSchema,
    externalId: z.string().trim().min(1).max(255),
    sourceUrl: SafeHttpUrlSchema.nullable(),
    retrievedAt: z.string().datetime(),
    providerUpdatedAt: z.string().datetime().nullable().optional(),
  })
  .strict();

export type ProviderSourceRecord = z.infer<typeof ProviderSourceRecordSchema>;

export const ConflictResolutionOutcomeSchema = z.enum([
  "KEPT_EXISTING",
  "UPDATED_FROM_HIGHER_PRIORITY",
  "UPDATED_FROM_NEWER",
  "PROTECTED_CURATED",
]);

export type ConflictResolutionOutcome = z.infer<
  typeof ConflictResolutionOutcomeSchema
>;

export const ConflictPreviewValueSchema = z.union([
  z.null(),
  z.boolean(),
  z.number().finite(),
  z.string().max(MAX_CONFLICT_VALUE_LENGTH),
]);

export type ConflictPreviewValue = z.infer<typeof ConflictPreviewValueSchema>;

export const MetadataConflictSchema = z
  .object({
    field: z.enum(TRACKABLE_PAPER_FIELDS),
    existingProvider: ExternalPaperProviderSchema.nullable(),
    incomingProvider: ExternalPaperProviderSchema,
    existingValue: ConflictPreviewValueSchema,
    incomingValue: ConflictPreviewValueSchema,
    resolution: ConflictResolutionOutcomeSchema,
    recordedAt: z.string().datetime(),
  })
  .strict();

export type MetadataConflict = z.infer<typeof MetadataConflictSchema>;

export const PaperProvenanceSnapshotSchema = z
  .object({
    version: z.literal(PROVENANCE_SCHEMA_VERSION),
    fieldAttribution: z.record(
      z.enum(TRACKABLE_PAPER_FIELDS),
      FieldProvenanceEntrySchema,
    ),
    conflicts: z.array(MetadataConflictSchema).max(MAX_PROVENANCE_CONFLICTS),
  })
  .strict();

export type PaperProvenanceSnapshot = z.infer<
  typeof PaperProvenanceSnapshotSchema
>;

/**
 * Summarizes an arbitrary metadata value into a compact, bounded, credential-free
 * conflict preview primitive (`null | boolean | number | string <= 240 chars`).
 */
export function sanitizeConflictPreviewValue(
  value: unknown,
): ConflictPreviewValue {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (/^https?:\/\//i.test(trimmed)) {
      const safeUrl = sanitizeHttpUrl(trimmed);
      if (!safeUrl) {
        return "[redacted-url]";
      }
      return safeUrl.length > MAX_CONFLICT_VALUE_LENGTH
        ? `${safeUrl.slice(0, MAX_CONFLICT_VALUE_LENGTH - 3)}...`
        : safeUrl;
    }
    return trimmed.length > MAX_CONFLICT_VALUE_LENGTH
      ? `${trimmed.slice(0, MAX_CONFLICT_VALUE_LENGTH - 3)}...`
      : trimmed;
  }
  if (Array.isArray(value)) {
    const names = value
      .map((item) => {
        if (typeof item === "string") {
          return item.trim();
        }
        if (
          item !== null &&
          typeof item === "object" &&
          "name" in item &&
          typeof (item as { name?: unknown }).name === "string"
        ) {
          return (item as { name: string }).name.trim();
        }
        return null;
      })
      .filter((entry): entry is string => Boolean(entry));

    const summary =
      names.length > 0
        ? `${value.length} items: ${names.slice(0, 3).join(", ")}`
        : `${value.length} items`;
    return summary.length > MAX_CONFLICT_VALUE_LENGTH
      ? `${summary.slice(0, MAX_CONFLICT_VALUE_LENGTH - 3)}...`
      : summary;
  }
  return "[object]";
}

/**
 * Caps conflict history at `MAX_PROVENANCE_CONFLICTS` keeping the most recent entries.
 */
export function boundConflicts(
  conflicts: ReadonlyArray<MetadataConflict>,
  maxCount: number = MAX_PROVENANCE_CONFLICTS,
): MetadataConflict[] {
  const normalized = conflicts.map((entry) => ({
    ...entry,
    existingValue: sanitizeConflictPreviewValue(entry.existingValue),
    incomingValue: sanitizeConflictPreviewValue(entry.incomingValue),
  }));
  if (normalized.length <= maxCount) {
    return normalized;
  }
  return normalized.slice(normalized.length - maxCount);
}

/**
 * Validates and serializes provenance into a versioned, bounded `PaperProvenanceSnapshot`
 * ready for persistence in `Paper.metadataProvenance`.
 */
export function serializePaperProvenance(snapshot: {
  fieldAttribution: FieldAttributionMap;
  conflicts: ReadonlyArray<MetadataConflict>;
}): PaperProvenanceSnapshot {
  const cleanAttribution: FieldAttributionMap = {};
  for (const field of TRACKABLE_PAPER_FIELDS) {
    const entry = snapshot.fieldAttribution[field];
    if (entry) {
      cleanAttribution[field] = entry;
    }
  }

  let boundedConflicts = boundConflicts(snapshot.conflicts);
  let candidate = PaperProvenanceSnapshotSchema.parse({
    version: PROVENANCE_SCHEMA_VERSION,
    fieldAttribution: cleanAttribution,
    conflicts: boundedConflicts,
  });

  while (
    Buffer.byteLength(JSON.stringify(candidate), "utf8") >
      MAX_PROVENANCE_JSON_BYTES &&
    boundedConflicts.length > 0
  ) {
    boundedConflicts = boundedConflicts.slice(1);
    candidate = PaperProvenanceSnapshotSchema.parse({
      version: PROVENANCE_SCHEMA_VERSION,
      fieldAttribution: cleanAttribution,
      conflicts: boundedConflicts,
    });
  }

  if (
    Buffer.byteLength(JSON.stringify(candidate), "utf8") >
    MAX_PROVENANCE_JSON_BYTES
  ) {
    throw new AppError(
      "PROVENANCE_INTEGRITY_ERROR",
      "Serialized Paper provenance exceeds maximum permitted JSON size.",
    );
  }

  return candidate;
}

/**
 * Safely parses `Paper.metadataProvenance` JSONB values. Returns `null` when
 * null/undefined or malformed.
 */
export function safeParsePaperProvenance(
  raw: unknown,
): PaperProvenanceSnapshot | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  const parsed = PaperProvenanceSnapshotSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/**
 * Strictly validates `Paper.metadataProvenance` JSONB values, throwing `AppError`
 * if a non-null payload fails schema verification.
 */
export function parsePaperProvenance(
  raw: unknown,
): PaperProvenanceSnapshot | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  const parsed = PaperProvenanceSnapshotSchema.safeParse(raw);
  if (!parsed.success) {
    throw new AppError(
      "PROVENANCE_INTEGRITY_ERROR",
      "Stored Paper metadataProvenance failed schema validation.",
      { details: parsed.error.issues },
    );
  }
  return parsed.data;
}

function hasPresentFieldValue(
  meta: NormalizedPaperMetadata,
  field: TrackablePaperField,
): boolean {
  switch (field) {
    case "title":
      return meta.title.trim().length > 0;
    case "subtitle":
      return meta.subtitle !== null;
    case "abstract":
      return meta.abstract !== null;
    case "doi":
      return meta.doi !== null;
    case "publicationYear":
      return meta.publicationYear !== null;
    case "publicationDate":
      return meta.publicationDate !== null;
    case "publisher":
      return meta.publisher !== null;
    case "journalName":
      return meta.journalName !== null;
    case "volume":
      return meta.volume !== null;
    case "issue":
      return meta.issue !== null;
    case "pageRange":
      return meta.pageRange !== null;
    case "paperType":
      return meta.paperType !== null;
    case "language":
      return meta.language !== null;
    case "authors":
      return meta.authors.length > 0;
    case "citationCount":
      return meta.citationCount !== null;
    case "openAccess":
      return meta.openAccess.isOpenAccess !== null;
    case "oaStatus":
      return meta.openAccess.status !== null;
    case "oaUrl":
      return meta.openAccess.oaUrl !== null;
    case "license":
      return meta.openAccess.license !== null;
    case "landingPageUrl":
      return meta.landingPageUrl !== null;
    case "pdfUrl":
      return meta.pdfUrl !== null;
    case "sourceUrl":
      return meta.sourceUrl !== null;
  }
}

/**
 * Extracts a field-level provenance map from a normalized provider payload.
 * Never attributes `null`/absent fields to the provider.
 */
export function buildFieldAttribution(
  meta: NormalizedPaperMetadata,
): FieldAttributionMap {
  const result: FieldAttributionMap = {};
  for (const field of TRACKABLE_PAPER_FIELDS) {
    if (!hasPresentFieldValue(meta, field)) {
      continue;
    }
    const existing = meta.provenance.fieldAttribution?.[field];
    result[field] = existing ?? {
      provider: meta.provider,
      origin: "PROVIDER",
      retrievedAt: meta.provenance.retrievedAt,
      externalId: meta.externalId,
      sourceUrl: meta.provenance.sourceUrl,
    };
  }
  return result;
}

/**
 * Updates per-field provenance strictly for fields that were actually populated or updated.
 */
export function mergeFieldAttribution(
  existing: FieldAttributionMap,
  incoming: FieldAttributionMap,
  updatedFields: ReadonlyArray<TrackablePaperField>,
): FieldAttributionMap {
  const merged: FieldAttributionMap = { ...existing };
  for (const field of updatedFields) {
    const incomingEntry = incoming[field];
    if (incomingEntry) {
      merged[field] = incomingEntry;
    }
  }
  return merged;
}

/**
 * Builds a `ProviderSourceRecord` from a normalized provider payload.
 */
export function toProviderSourceRecord(
  meta: NormalizedPaperMetadata,
): ProviderSourceRecord {
  return {
    provider: meta.provider,
    externalId: meta.externalId,
    sourceUrl: meta.provenance.sourceUrl ?? meta.sourceUrl,
    retrievedAt: meta.provenance.retrievedAt,
    ...(meta.provenance.providerUpdatedAt !== undefined
      ? { providerUpdatedAt: meta.provenance.providerUpdatedAt }
      : {}),
  };
}

function compareIsoTimestampsDesc(a: string, b: string): number {
  const timeA = Date.parse(a);
  const timeB = Date.parse(b);
  if (Number.isNaN(timeA) || Number.isNaN(timeB)) {
    return b.localeCompare(a);
  }
  return timeB - timeA;
}

/**
 * Deduplicates provider external-ID source records by `(provider, externalId)`,
 * retaining the newest timestamp and any available `sourceUrl` / `providerUpdatedAt`.
 */
export function deduplicateSourceRecords(
  records: ReadonlyArray<ProviderSourceRecord>,
): ProviderSourceRecord[] {
  const byKey = new Map<string, ProviderSourceRecord>();

  for (const record of records) {
    const key = `${record.provider}:${record.externalId}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, { ...record });
      continue;
    }

    const incomingIsNewer =
      compareIsoTimestampsDesc(record.retrievedAt, existing.retrievedAt) < 0;
    const primary = incomingIsNewer ? record : existing;
    const secondary = incomingIsNewer ? existing : record;

    byKey.set(key, {
      provider: primary.provider,
      externalId: primary.externalId,
      sourceUrl: primary.sourceUrl ?? secondary.sourceUrl,
      retrievedAt: primary.retrievedAt,
      ...(primary.providerUpdatedAt !== undefined ||
      secondary.providerUpdatedAt !== undefined
        ? {
            providerUpdatedAt:
              primary.providerUpdatedAt ?? secondary.providerUpdatedAt ?? null,
          }
        : {}),
    });
  }

  return Array.from(byKey.values()).sort((a, b) => {
    const providerCmp = a.provider.localeCompare(b.provider);
    if (providerCmp !== 0) {
      return providerCmp;
    }
    return a.externalId.localeCompare(b.externalId);
  });
}

export function buildCuratedFieldAttribution(
  fields: ReadonlyArray<TrackablePaperField>,
  retrievedAt: string,
): FieldAttributionMap {
  const map: FieldAttributionMap = {};
  for (const field of fields) {
    map[field] = {
      provider: null,
      origin: "CURATED",
      retrievedAt,
      externalId: null,
      sourceUrl: null,
    };
  }
  return map;
}

export function isHigherPriorityProvider(
  incoming: ExternalPaperProvider,
  existing: ExternalPaperProvider | null,
  priorityOrder: ReadonlyArray<ExternalPaperProvider>,
): boolean {
  if (existing === null) {
    return true;
  }
  const incomingIdx = priorityOrder.indexOf(incoming);
  const existingIdx = priorityOrder.indexOf(existing);
  const effectiveIncoming = incomingIdx === -1 ? Number.MAX_SAFE_INTEGER : incomingIdx;
  const effectiveExisting = existingIdx === -1 ? Number.MAX_SAFE_INTEGER : existingIdx;
  return effectiveIncoming < effectiveExisting;
}
