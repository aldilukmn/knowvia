import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getServerEnv } from "@/config/env";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger";
import type {
  ObjectReferenceInput,
  ObjectStorageAdapter,
  SignedDownloadUrlInput,
  StorageBucketRole,
  UploadObjectInput,
  UploadObjectResult,
} from "./storage.interface";

const DEFAULT_SIGNED_URL_TTL_SECONDS = 300;
const MAX_SIGNED_URL_TTL_SECONDS = 3600;

export interface S3ClientLike {
  send(command: unknown): Promise<unknown>;
}

export type SignedUrlGenerator = (
  client: S3Client,
  command: GetObjectCommand,
  options: { expiresIn: number },
) => Promise<string>;

export interface S3StorageConfig {
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
  uploadsBucket: string;
  mediaBucket: string;
}

export function validateStorageKey(storageKey: string): string {
  const trimmed = storageKey.trim();
  if (trimmed.length === 0 || trimmed.length > 512) {
    throw new AppError(
      "VALIDATION_ERROR",
      "storageKey must be between 1 and 512 characters.",
    );
  }
  if (trimmed.toLowerCase().startsWith("data:")) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Base64 data URIs are not valid object storage keys.",
    );
  }
  if (trimmed.startsWith("/") || trimmed.includes("..")) {
    throw new AppError(
      "VALIDATION_ERROR",
      "storageKey must be a relative key without path traversal.",
    );
  }
  return trimmed;
}

function isNotFoundS3Error(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const errObj = error as {
    name?: string;
    Code?: string;
    $metadata?: { httpStatusCode?: number };
  };
  return (
    errObj.$metadata?.httpStatusCode === 404 ||
    errObj.name === "NotFound" ||
    errObj.Code === "NotFound"
  );
}

/**
 * S3-compatible object storage adapter for MinIO (local dev), AWS S3, or Cloudflare R2.
 * Note: Business workflows deleting records in PostgreSQL must only invoke
 * `deleteObject()` after the database transaction commits.
 */
export class S3StorageAdapter implements ObjectStorageAdapter {
  private client: S3Client | null = null;
  private readonly explicitConfig?: S3StorageConfig;
  private readonly signUrl: SignedUrlGenerator;

  constructor(options?: {
    config?: S3StorageConfig;
    client?: S3Client;
    signUrl?: SignedUrlGenerator;
  }) {
    this.explicitConfig = options?.config;
    this.client = options?.client ?? null;
    this.signUrl = options?.signUrl ?? getSignedUrl;
  }

  private getConfig(): S3StorageConfig {
    if (this.explicitConfig) {
      return this.explicitConfig;
    }
    const env = getServerEnv();
    return {
      endpoint: env.S3_ENDPOINT,
      region: env.S3_REGION,
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
      uploadsBucket: env.S3_BUCKET_UPLOADS,
      mediaBucket: env.S3_BUCKET_MEDIA,
    };
  }

  private getClient(): S3Client {
    if (!this.client) {
      const cfg = this.getConfig();
      this.client = new S3Client({
        endpoint: cfg.endpoint,
        region: cfg.region,
        forcePathStyle: cfg.forcePathStyle,
        credentials: {
          accessKeyId: cfg.accessKeyId,
          secretAccessKey: cfg.secretAccessKey,
        },
      });
    }
    return this.client;
  }

  private resolveBucket(role: StorageBucketRole): string {
    const cfg = this.getConfig();
    return role === "uploads" ? cfg.uploadsBucket : cfg.mediaBucket;
  }

  async uploadObject(input: UploadObjectInput): Promise<UploadObjectResult> {
    const key = validateStorageKey(input.storageKey);
    const bucketName = this.resolveBucket(input.bucket);

    try {
      const result = (await this.getClient().send(
        new PutObjectCommand({
          Bucket: bucketName,
          Key: key,
          Body: input.body,
          ContentType: input.contentType,
          Metadata: input.metadata,
        }),
      )) as { ETag?: string };

      return {
        bucketName,
        storageKey: key,
        ...(result?.ETag ? { etag: result.ETag } : {}),
      };
    } catch (error) {
      logger.error(
        {
          bucket: bucketName,
          storageKey: key,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
        "Object storage upload failed",
      );
      throw new AppError(
        "SERVICE_UNAVAILABLE",
        "Failed to upload object to storage.",
        { cause: error },
      );
    }
  }

  async deleteObject(input: ObjectReferenceInput): Promise<void> {
    const key = validateStorageKey(input.storageKey);
    const bucketName = this.resolveBucket(input.bucket);

    try {
      await this.getClient().send(
        new DeleteObjectCommand({
          Bucket: bucketName,
          Key: key,
        }),
      );
    } catch (error) {
      logger.error(
        {
          bucket: bucketName,
          storageKey: key,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
        "Object storage deletion failed",
      );
      throw new AppError(
        "SERVICE_UNAVAILABLE",
        "Failed to delete object from storage.",
        { cause: error },
      );
    }
  }

  async objectExists(input: ObjectReferenceInput): Promise<boolean> {
    const key = validateStorageKey(input.storageKey);
    const bucketName = this.resolveBucket(input.bucket);

    try {
      await this.getClient().send(
        new HeadObjectCommand({
          Bucket: bucketName,
          Key: key,
        }),
      );
      return true;
    } catch (error) {
      if (isNotFoundS3Error(error)) {
        return false;
      }
      logger.error(
        {
          bucket: bucketName,
          storageKey: key,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
        "Object storage existence check failed",
      );
      throw new AppError(
        "SERVICE_UNAVAILABLE",
        "Failed to inspect object in storage.",
        { cause: error },
      );
    }
  }

  async getSignedDownloadUrl(input: SignedDownloadUrlInput): Promise<string> {
    const key = validateStorageKey(input.storageKey);
    const bucketName = this.resolveBucket(input.bucket);
    const ttl = input.expiresInSeconds ?? DEFAULT_SIGNED_URL_TTL_SECONDS;

    if (!Number.isInteger(ttl) || ttl < 1 || ttl > MAX_SIGNED_URL_TTL_SECONDS) {
      throw new AppError(
        "VALIDATION_ERROR",
        `expiresInSeconds must be an integer between 1 and ${MAX_SIGNED_URL_TTL_SECONDS}.`,
      );
    }

    try {
      return await this.signUrl(
        this.getClient(),
        new GetObjectCommand({
          Bucket: bucketName,
          Key: key,
        }),
        { expiresIn: ttl },
      );
    } catch (error) {
      logger.error(
        {
          bucket: bucketName,
          storageKey: key,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
        "Failed to generate signed download URL",
      );
      throw new AppError(
        "SERVICE_UNAVAILABLE",
        "Failed to generate signed download URL.",
        { cause: error },
      );
    }
  }
}

export const storageAdapter = new S3StorageAdapter();
