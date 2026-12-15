export type StorageBucketRole = "uploads" | "media";

export interface UploadObjectInput {
  bucket: StorageBucketRole;
  storageKey: string;
  body: Uint8Array | Buffer | string;
  contentType: string;
  metadata?: Record<string, string>;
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

export interface SignedDownloadUrlInput extends ObjectReferenceInput {
  expiresInSeconds?: number;
}

export interface ObjectStorageAdapter {
  uploadObject(input: UploadObjectInput): Promise<UploadObjectResult>;
  deleteObject(input: ObjectReferenceInput): Promise<void>;
  objectExists(input: ObjectReferenceInput): Promise<boolean>;
  getSignedDownloadUrl(input: SignedDownloadUrlInput): Promise<string>;
}
