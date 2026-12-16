import { createHash } from "node:crypto";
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
  ReadObjectBufferInput,
  SignedDownloadUrlInput,
  StorageBucketRole,
  StorageObjectCheckResult,
  StorageObjectStatus,
  UploadObjectInput,
  UploadObjectResult,
} from "./storage.interface";

const DEFAULT_MEDIA_SIGNED_URL_TTL_SECONDS = 300;
const MAX_MEDIA_SIGNED_URL_TTL_SECONDS = 3600;
const DEFAULT_UPLOADS_SIGNED_URL_TTL_SECONDS = 120;
const MAX_UPLOADS_SIGNED_URL_TTL_SECONDS = 300;
const DEFAULT_UPLOADS_MAX_BYTES = 25 * 1024 * 1024; // 25 MiB = 26,214,400 bytes

export interface S3ClientLike {
  send(command: unknown, options?: { abortSignal?: AbortSignal }): Promise<unknown>;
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

export function buildPaperFileStorageKey(paperId: string, fileId: string): string {
  return validateStorageKey(`papers/${paperId}/${fileId}.pdf`);
}

export function sanitizeDownloadFilename(filename?: string): string {
  const raw = (filename ?? "document.pdf")
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .replace(/[/\\:"*?<>|]/g, "_")
    .replace(/\s+/g, " ")
    .trim();

  const collapsed = raw.length > 0 ? raw : "document.pdf";
  const limited = collapsed.slice(0, 120).trim();
  if (!limited || limited === "." || limited === "..") {
    return "document.pdf";
  }
  return limited.toLowerCase().endsWith(".pdf") ? limited : `${limited}.pdf`;
}

function buildContentDispositionHeader(
  disposition: "inline" | "attachment",
  filename?: string,
): string {
  const safeUtf8 = sanitizeDownloadFilename(filename);
  const asciiFallback =
    safeUtf8.replace(/[^\x20-\x7E]/g, "_").replace(/["\\;]/g, "_") ||
    "document.pdf";
  const encodedUtf8 = encodeURIComponent(safeUtf8).replace(
    /['()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encodedUtf8}`;
}

export function validateStorageKey(storageKey: string): string {
  const trimmed = storageKey.trim();
  if (trimmed.length === 0 || trimmed.length > 512) {
    throw new AppError(
      "VALIDATION_ERROR",
      "storageKey must be between 1 and 512 characters.",
    );
  }
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "storageKey must not contain ASCII control characters.",
    );
  }
  if (trimmed.toLowerCase().startsWith("data:")) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Base64 data URIs are not valid object storage keys.",
    );
  }
  if (
    trimmed.startsWith("/") ||
    trimmed.includes("\\") ||
    trimmed.includes("..")
  ) {
    throw new AppError(
      "VALIDATION_ERROR",
      "storageKey must be a relative key without path traversal.",
    );
  }
  const lower = trimmed.toLowerCase();
  if (
    lower.includes("%2e") ||
    lower.includes("%2f") ||
    lower.includes("%5c")
  ) {
    throw new AppError(
      "VALIDATION_ERROR",
      "storageKey must not contain percent-encoded traversal sequences.",
    );
  }
  return trimmed;
}

interface S3ErrorShape {
  name?: string;
  Code?: string;
  code?: string;
  message?: string;
  $metadata?: { httpStatusCode?: number };
  cause?: unknown;
}

function classifyS3Error(error: unknown): Omit<StorageObjectCheckResult, "status"> & {
  status: Exclude<StorageObjectStatus, "EXISTS">;
} {
  if (!error || typeof error !== "object") {
    return { status: "STORAGE_ERROR" };
  }

  const errObj = error as S3ErrorShape;
  const statusCode = errObj.$metadata?.httpStatusCode;
  const name = errObj.name;
  const s3Code = errObj.Code ?? errObj.code;
  const message = (errObj.message ?? "").toLowerCase();

  if (
    statusCode === 404 ||
    name === "NotFound" ||
    name === "NoSuchKey" ||
    s3Code === "NotFound" ||
    s3Code === "NoSuchKey"
  ) {
    return { status: "NOT_FOUND", httpStatusCode: statusCode ?? 404, errorName: name };
  }

  if (
    statusCode === 403 ||
    name === "AccessDenied" ||
    s3Code === "AccessDenied" ||
    s3Code === "SignatureDoesNotMatch"
  ) {
    return {
      status: "PERMISSION_DENIED",
      httpStatusCode: statusCode ?? 403,
      errorName: name ?? s3Code,
    };
  }

  if (
    name === "AbortError" ||
    name === "TimeoutError" ||
    s3Code === "ETIMEDOUT" ||
    s3Code === "ESOCKETTIMEDOUT" ||
    message.includes("timed out") ||
    message.includes("timeout")
  ) {
    return { status: "TIMEOUT", httpStatusCode: statusCode, errorName: name ?? s3Code };
  }

  if (
    statusCode === 500 ||
    statusCode === 502 ||
    statusCode === 503 ||
    statusCode === 504 ||
    statusCode === 429 ||
    s3Code === "ECONNREFUSED" ||
    s3Code === "ECONNRESET" ||
    s3Code === "ENOTFOUND" ||
    s3Code === "EAI_AGAIN" ||
    s3Code === "SlowDown" ||
    s3Code === "ServiceUnavailable"
  ) {
    return {
      status: "UNAVAILABLE",
      httpStatusCode: statusCode,
      errorName: name ?? s3Code,
    };
  }

  return {
    status: "STORAGE_ERROR",
    httpStatusCode: statusCode,
    errorName: name ?? s3Code,
  };
}

async function readBodyStreamBounded(
  body: unknown,
  maxBytes: number,
): Promise<Buffer> {
  if (!body) {
    throw new AppError(
      "SERVICE_UNAVAILABLE",
      "Object storage returned an empty body.",
    );
  }

  if (Buffer.isBuffer(body)) {
    if (body.byteLength > maxBytes) {
      throw new AppError(
        "PAYLOAD_TOO_LARGE",
        `Stored object exceeds maximum allowed size of ${maxBytes} bytes.`,
      );
    }
    return body;
  }

  if (body instanceof Uint8Array) {
    if (body.byteLength > maxBytes) {
      throw new AppError(
        "PAYLOAD_TOO_LARGE",
        `Stored object exceeds maximum allowed size of ${maxBytes} bytes.`,
      );
    }
    return Buffer.from(body.buffer, body.byteOffset, body.byteLength);
  }

  const bodyObj = body as {
    transformToByteArray?: () => Promise<Uint8Array>;
    [Symbol.asyncIterator]?: () => AsyncIterator<Uint8Array | Buffer | string>;
  };

  if (typeof bodyObj[Symbol.asyncIterator] === "function") {
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    for await (const chunk of bodyObj as AsyncIterable<
      Uint8Array | Buffer | string
    >) {
      const buf = Buffer.isBuffer(chunk)
        ? chunk
        : typeof chunk === "string"
          ? Buffer.from(chunk)
          : Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
      totalBytes += buf.byteLength;
      if (totalBytes > maxBytes) {
        throw new AppError(
          "PAYLOAD_TOO_LARGE",
          `Stored object exceeds maximum allowed size of ${maxBytes} bytes.`,
        );
      }
      chunks.push(buf);
    }

    return Buffer.concat(chunks, totalBytes);
  }

  if (typeof bodyObj.transformToByteArray === "function") {
    const arr = await bodyObj.transformToByteArray();
    if (arr.byteLength > maxBytes) {
      throw new AppError(
        "PAYLOAD_TOO_LARGE",
        `Stored object exceeds maximum allowed size of ${maxBytes} bytes.`,
      );
    }
    return Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
  }

  throw new AppError(
    "SERVICE_UNAVAILABLE",
    "Unsupported object storage stream body type.",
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
    const maxBytes =
      input.maxBytes ??
      (input.bucket === "uploads" ? DEFAULT_UPLOADS_MAX_BYTES : undefined);

    const bodyBuffer =
      typeof input.body === "string"
        ? Buffer.from(input.body)
        : Buffer.isBuffer(input.body)
          ? input.body
          : Buffer.from(
              input.body.buffer,
              input.body.byteOffset,
              input.body.byteLength,
            );

    if (maxBytes !== undefined && bodyBuffer.byteLength > maxBytes) {
      throw new AppError(
        "PAYLOAD_TOO_LARGE",
        `Object exceeds maximum allowed upload size of ${maxBytes} bytes.`,
      );
    }

    const checksumSha256 = createHash("sha256")
      .update(bodyBuffer)
      .digest("base64");

    try {
      const result = (await this.getClient().send(
        new PutObjectCommand({
          Bucket: bucketName,
          Key: key,
          Body: bodyBuffer,
          ContentType: input.contentType,
          ContentLength: bodyBuffer.byteLength,
          ChecksumSHA256: checksumSha256,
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
      const classified = classifyS3Error(error);
      if (classified.status === "NOT_FOUND") {
        return;
      }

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

  async inspectObjectStatus(
    input: ObjectReferenceInput,
  ): Promise<StorageObjectCheckResult> {
    const key = validateStorageKey(input.storageKey);
    const bucketName = this.resolveBucket(input.bucket);

    try {
      await this.getClient().send(
        new HeadObjectCommand({
          Bucket: bucketName,
          Key: key,
        }),
      );
      return { status: "EXISTS", httpStatusCode: 200 };
    } catch (error) {
      const classified = classifyS3Error(error);
      if (classified.status !== "NOT_FOUND") {
        logger.warn(
          {
            bucket: bucketName,
            storageKey: key,
            storageStatus: classified.status,
            httpStatusCode: classified.httpStatusCode,
            errorName: classified.errorName,
          },
          "Object storage inspection returned non-not-found error",
        );
      }
      return classified;
    }
  }

  async objectExists(input: ObjectReferenceInput): Promise<boolean> {
    const result = await this.inspectObjectStatus(input);
    if (result.status === "EXISTS") {
      return true;
    }
    if (result.status === "NOT_FOUND") {
      return false;
    }
    throw new AppError(
      "SERVICE_UNAVAILABLE",
      "Failed to inspect object in storage.",
    );
  }

  async getObjectBuffer(input: ReadObjectBufferInput): Promise<Buffer> {
    const key = validateStorageKey(input.storageKey);
    const bucketName = this.resolveBucket(input.bucket);
    const maxBytes = input.maxBytes ?? DEFAULT_UPLOADS_MAX_BYTES;
    const abortSignal =
      typeof input.timeoutMs === "number" && input.timeoutMs > 0
        ? AbortSignal.timeout(input.timeoutMs)
        : undefined;

    let response: { Body?: unknown; ContentLength?: number };
    try {
      response = (await this.getClient().send(
        new GetObjectCommand({
          Bucket: bucketName,
          Key: key,
        }),
        abortSignal ? { abortSignal } : undefined,
      )) as { Body?: unknown; ContentLength?: number };
    } catch (error) {
      const classified = classifyS3Error(error);
      if (classified.status === "NOT_FOUND") {
        throw new AppError("NOT_FOUND", "Stored object was not found.", {
          statusCode: 404,
          cause: error,
        });
      }
      logger.error(
        {
          bucket: bucketName,
          storageKey: key,
          storageStatus: classified.status,
          errorName: classified.errorName,
        },
        "Object storage retrieval failed",
      );
      throw new AppError(
        "SERVICE_UNAVAILABLE",
        classified.status === "TIMEOUT"
          ? "Object storage read timed out."
          : "Failed to read object from storage.",
        {
          statusCode: classified.status === "TIMEOUT" ? 504 : 503,
          cause: error,
        },
      );
    }

    if (
      typeof response.ContentLength === "number" &&
      response.ContentLength > maxBytes
    ) {
      throw new AppError(
        "PAYLOAD_TOO_LARGE",
        `Stored object exceeds maximum allowed size of ${maxBytes} bytes.`,
      );
    }

    return readBodyStreamBounded(response.Body, maxBytes);
  }

  async getSignedDownloadUrl(input: SignedDownloadUrlInput): Promise<string> {
    const key = validateStorageKey(input.storageKey);
    const bucketName = this.resolveBucket(input.bucket);
    const isUploads = input.bucket === "uploads";
    const defaultTtl = isUploads
      ? DEFAULT_UPLOADS_SIGNED_URL_TTL_SECONDS
      : DEFAULT_MEDIA_SIGNED_URL_TTL_SECONDS;
    const maxTtl = isUploads
      ? MAX_UPLOADS_SIGNED_URL_TTL_SECONDS
      : MAX_MEDIA_SIGNED_URL_TTL_SECONDS;
    const ttl = input.expiresInSeconds ?? defaultTtl;

    if (!Number.isInteger(ttl) || ttl < 1 || ttl > maxTtl) {
      throw new AppError(
        "VALIDATION_ERROR",
        `expiresInSeconds must be an integer between 1 and ${maxTtl}.`,
      );
    }

    const commandInput = isUploads
      ? {
          Bucket: bucketName,
          Key: key,
          ResponseContentType: input.contentType ?? "application/pdf",
          ResponseContentDisposition: buildContentDispositionHeader(
            input.disposition ?? "inline",
            input.filename,
          ),
          ResponseCacheControl: "private, no-store, max-age=0",
        }
      : {
          Bucket: bucketName,
          Key: key,
          ...(input.contentType ? { ResponseContentType: input.contentType } : {}),
          ...(input.filename || input.disposition
            ? {
                ResponseContentDisposition: buildContentDispositionHeader(
                  input.disposition ?? "inline",
                  input.filename,
                ),
              }
            : {}),
        };

    try {
      return await this.signUrl(
        this.getClient(),
        new GetObjectCommand(commandInput),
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
