import { Prisma } from "@prisma/client";
import { getPrismaClient, type PrismaQueryClient } from "@/infrastructure/database/prisma";
import {
  storageAdapter,
  validateStorageKey,
} from "@/infrastructure/storage/s3-storage.adapter";
import type { ObjectStorageAdapter } from "@/infrastructure/storage/storage.interface";
import { normalizeMediaStorageKey } from "@/lib/deep-dive/public-read.service";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger";

export const MAX_PUBLIC_MEDIA_BYTES = 10 * 1024 * 1024; // 10 MiB
export const PUBLIC_MEDIA_READ_TIMEOUT_MS = 5_000; // 5 seconds
export const PUBLIC_MEDIA_CACHE_CONTROL =
  "public, max-age=60, s-maxage=300, stale-while-revalidate=60";

export type AllowedPublicMediaMimeType =
  | "image/jpeg"
  | "image/png"
  | "image/webp";

export interface PublicMediaAuthDb {
  $queryRaw<T = unknown>(query: TemplateStringsArray | Prisma.Sql, ...values: unknown[]): Promise<T>;
}

export interface ServePublicMediaDeps {
  db?: PublicMediaAuthDb;
  storage?: Pick<ObjectStorageAdapter, "getObjectBuffer">;
  mediaBucketName?: string;
}

export interface AuthorizedPublicMediaResult {
  buffer: Buffer;
  contentType: AllowedPublicMediaMimeType;
  byteLength: number;
  normalizedKey: string;
}

function resolveAllowedExtensionMime(
  normalizedKey: string,
): AllowedPublicMediaMimeType {
  const lower = normalizedKey.toLowerCase();
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) {
    return "image/jpeg";
  }
  if (lower.endsWith(".png")) {
    return "image/png";
  }
  if (lower.endsWith(".webp")) {
    return "image/webp";
  }

  throw new AppError(
    "UNSUPPORTED_MEDIA_TYPE",
    "Only JPEG, PNG, and WebP public media assets are supported.",
    { statusCode: 415 },
  );
}

/**
 * Verifies exact leading binary signature (magic bytes) matching the claimed raster MIME.
 */
export function detectVerifiedRasterMime(
  buffer: Uint8Array,
): AllowedPublicMediaMimeType | null {
  if (buffer.byteLength >= 3) {
    // JPEG: FF D8 FF
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
      return "image/jpeg";
    }
  }

  if (buffer.byteLength >= 8) {
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    ) {
      return "image/png";
    }
  }

  if (buffer.byteLength >= 12) {
    // WebP: RIFF....WEBP
    if (
      buffer[0] === 0x52 &&
      buffer[1] === 0x49 &&
      buffer[2] === 0x46 &&
      buffer[3] === 0x46 &&
      buffer[8] === 0x57 &&
      buffer[9] === 0x45 &&
      buffer[10] === 0x42 &&
      buffer[11] === 0x50
    ) {
      return "image/webp";
    }
  }

  return null;
}

export function normalizeAndValidateMediaRequestSegments(
  rawSegments: readonly string[],
  mediaBucketName: string = process.env.S3_BUCKET_MEDIA?.trim() || "knowvia-media",
): {
  bareKey: string;
  prefixedKey: string;
  expectedMime: AllowedPublicMediaMimeType;
} {
  if (!rawSegments || rawSegments.length === 0) {
    throw new AppError("VALIDATION_ERROR", "Media key is required.", {
      statusCode: 400,
    });
  }

  const decodedSegments: string[] = [];
  for (const seg of rawSegments) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(seg);
    } catch {
      throw new AppError("VALIDATION_ERROR", "Malformed media key encoding.", {
        statusCode: 400,
      });
    }
    if (decoded.length === 0 || decoded === "." || decoded === "..") {
      throw new AppError("VALIDATION_ERROR", "Invalid media path segment.", {
        statusCode: 400,
      });
    }
    decodedSegments.push(decoded);
  }

  const joined = decodedSegments.join("/");
  validateStorageKey(joined);
  const bareKey = normalizeMediaStorageKey(joined, mediaBucketName);
  const expectedMime = resolveAllowedExtensionMime(bareKey);

  return {
    bareKey,
    prefixedKey: `${mediaBucketName}/${bareKey}`,
    expectedMime,
  };
}

/**
 * Queries PostgreSQL to verify whether a `knowvia-media` key is referenced by at
 * least one `PUBLISHED` Deep Dive (`cover_image` or section JSONB `image` blocks).
 * Fails closed (`503 SERVICE_UNAVAILABLE`) on any database error.
 */
export async function isPublicMediaKeyAuthorized(
  bareKey: string,
  prefixedKey: string,
  db?: PublicMediaAuthDb,
): Promise<boolean> {
  const client = (db ?? getPrismaClient()) as PrismaQueryClient;

  try {
    const rows = await client.$queryRaw<Array<{ is_authorized: boolean }>>(
      Prisma.sql`
        SELECT EXISTS (
          SELECT 1
          FROM deep_dives dd
          WHERE dd.status = 'PUBLISHED'
            AND (
              dd.cover_image = ${bareKey}
              OR dd.cover_image = ${prefixedKey}
              OR EXISTS (
                SELECT 1
                FROM deep_dive_translations ddt
                JOIN deep_dive_sections dds ON dds.translation_id = ddt.id
                WHERE ddt.deep_dive_id = dd.id
                  AND (
                    jsonb_path_exists(
                      dds.simple_content,
                      '$.blocks[*] ? (@.type == "image" && (@.data.storageKey == $k1 || @.data.storageKey == $k2))',
                      jsonb_build_object('k1', ${bareKey}::text, 'k2', ${prefixedKey}::text)
                    )
                    OR jsonb_path_exists(
                      dds.detailed_content,
                      '$.blocks[*] ? (@.type == "image" && (@.data.storageKey == $k1 || @.data.storageKey == $k2))',
                      jsonb_build_object('k1', ${bareKey}::text, 'k2', ${prefixedKey}::text)
                    )
                    OR jsonb_path_exists(
                      dds.academic_content,
                      '$.blocks[*] ? (@.type == "image" && (@.data.storageKey == $k1 || @.data.storageKey == $k2))',
                      jsonb_build_object('k1', ${bareKey}::text, 'k2', ${prefixedKey}::text)
                    )
                  )
              )
            )
        ) AS is_authorized
      `,
    );

    return Boolean(rows[0]?.is_authorized);
  } catch (error) {
    logger.error(
      {
        event: "media.auth_db_check_failed",
        storageKey: bareKey,
        errorName: error instanceof Error ? error.name : "UnknownError",
      },
      "Public media authorization check failed; failing closed",
    );
    throw new AppError(
      "SERVICE_UNAVAILABLE",
      "Unable to verify public media authorization at this time.",
      { statusCode: 503, cause: error },
    );
  }
}

/**
 * Authorizes, fetches, size-bounds, and magic-byte validates a public media asset
 * exclusively from the `media` bucket (`knowvia-media`), never accessing `uploads`.
 */
export async function loadAuthorizedPublicMedia(
  rawSegments: readonly string[],
  deps: ServePublicMediaDeps = {},
): Promise<AuthorizedPublicMediaResult> {
  const mediaBucketName =
    deps.mediaBucketName ??
    (process.env.S3_BUCKET_MEDIA?.trim() || "knowvia-media");

  const { bareKey, prefixedKey, expectedMime } =
    normalizeAndValidateMediaRequestSegments(rawSegments, mediaBucketName);

  const authorized = await isPublicMediaKeyAuthorized(
    bareKey,
    prefixedKey,
    deps.db,
  );
  if (!authorized) {
    throw new AppError("NOT_FOUND", "Media asset was not found.", {
      statusCode: 404,
    });
  }

  const storage = deps.storage ?? storageAdapter;
  const buffer = await storage.getObjectBuffer({
    bucket: "media",
    storageKey: bareKey,
    maxBytes: MAX_PUBLIC_MEDIA_BYTES,
    timeoutMs: PUBLIC_MEDIA_READ_TIMEOUT_MS,
  });

  if (buffer.byteLength > MAX_PUBLIC_MEDIA_BYTES) {
    throw new AppError(
      "PAYLOAD_TOO_LARGE",
      "Public media object exceeds maximum allowed size.",
      { statusCode: 413 },
    );
  }

  const detectedMime = detectVerifiedRasterMime(buffer);
  if (!detectedMime || detectedMime !== expectedMime) {
    throw new AppError(
      "UNSUPPORTED_MEDIA_TYPE",
      "Stored media object failed image signature validation.",
      { statusCode: 415 },
    );
  }

  return {
    buffer,
    contentType: detectedMime,
    byteLength: buffer.byteLength,
    normalizedKey: bareKey,
  };
}
