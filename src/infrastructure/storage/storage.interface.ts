export type StorageBucketRole = "uploads" | "media";

export interface UploadObjectInput {
  bucket: StorageBucketRole;
  storageKey: string;
  body: Uint8Array | Buffer | string;
  contentType: string;
  metadata?: Record<string, string>;
  maxBytes?: number;
}

export interface UploadObjectResult {
  bucketName: string;
  storageKey: string;
  etag?: string;
}

export interface ObjectReferenceInput {
  bucket: StorageBucketRole;
  storageKey: string;
}

export interface ReadObjectBufferInput extends ObjectReferenceInput {
  maxBytes?: number;
  timeoutMs?: number;
}

export type StorageObjectStatus =
  | "EXISTS"
  | "NOT_FOUND"
  | "UNAVAILABLE"
  | "TIMEOUT"
  | "PERMISSION_DENIED"
  | "STORAGE_ERROR";

export interface StorageObjectCheckResult {
  status: StorageObjectStatus;
  httpStatusCode?: number;
  errorName?: string;
}

export interface SignedDownloadUrlInput extends ObjectReferenceInput {
  expiresInSeconds?: number;
  filename?: string;
  disposition?: "inline" | "attachment";
  contentType?: string;
}

export interface ObjectStorageAdapter {
  uploadObject(input: UploadObjectInput): Promise<UploadObjectResult>;
  deleteObject(input: ObjectReferenceInput): Promise<void>;
  objectExists(input: ObjectReferenceInput): Promise<boolean>;
  inspectObjectStatus(
    input: ObjectReferenceInput,
  ): Promise<StorageObjectCheckResult>;
  getObjectBuffer(input: ReadObjectBufferInput): Promise<Buffer>;
  getSignedDownloadUrl(input: SignedDownloadUrlInput): Promise<string>;
}
