import { createHash } from "node:crypto";
import { AppError } from "@/lib/errors/app-error";
import { sanitizeDownloadFilename } from "@/infrastructure/storage/s3-storage.adapter";
import { MAX_PDF_UPLOAD_BYTES } from "./file-limits";

export interface ValidatedPdfBuffer {
  buffer: Buffer;
  fileSize: number;
  checksumSha256: string;
  mimeType: "application/pdf";
  originalFilename: string;
  pdfVersion: string;
}

const TRAILER_SCAN_WINDOW_BYTES = 1024;
const PDF_HEADER_REGEX = /^%PDF-(1\.[0-7]|2\.0)/;

export function computeSha256Hex(buffer: Uint8Array | Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

export function validatePdfHeaderAndTrailer(buffer: Buffer): string {
  if (buffer.byteLength === 0) {
    throw new AppError(
      "UNSUPPORTED_MEDIA_TYPE",
      "Uploaded file is empty and cannot be processed as a PDF.",
      { statusCode: 415 },
    );
  }

  if (buffer.byteLength > MAX_PDF_UPLOAD_BYTES) {
    throw new AppError(
      "PAYLOAD_TOO_LARGE",
      "PDF file exceeds the maximum allowed size of 25 MiB.",
      { statusCode: 413 },
    );
  }

  const head = buffer.subarray(0, 16).toString("latin1");
  const versionMatch = PDF_HEADER_REGEX.exec(head);
  if (!versionMatch) {
    throw new AppError(
      "UNSUPPORTED_MEDIA_TYPE",
      "File signature does not match a valid PDF header (%PDF-1.x or %PDF-2.0).",
      { statusCode: 415 },
    );
  }

  const tailStart = Math.max(0, buffer.byteLength - TRAILER_SCAN_WINDOW_BYTES);
  const tail = buffer.subarray(tailStart).toString("latin1");
  if (!tail.includes("%%EOF")) {
    throw new AppError(
      "UNSUPPORTED_MEDIA_TYPE",
      "File does not contain a valid %%EOF PDF trailer.",
      { statusCode: 415 },
    );
  }

  return versionMatch[1] ?? "1.4";
}

export function assertAcceptedPdfMimeType(mimeType: string | undefined): void {
  if (!mimeType) {
    return;
  }
  const normalized = mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (
    normalized !== "" &&
    normalized !== "application/pdf" &&
    normalized !== "application/x-pdf" &&
    normalized !== "application/octet-stream"
  ) {
    throw new AppError(
      "UNSUPPORTED_MEDIA_TYPE",
      "Unsupported MIME type. Only PDF documents are accepted.",
      { statusCode: 415 },
    );
  }
}

export async function readWebStreamBounded(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number = MAX_PDF_UPLOAD_BYTES,
): Promise<Buffer> {
  const reader = stream.getReader();
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (!value || value.byteLength === 0) {
        continue;
      }
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel("Maximum PDF upload size of 25 MiB exceeded.").catch(
          () => undefined,
        );
        throw new AppError(
          "PAYLOAD_TOO_LARGE",
          "PDF file exceeds the maximum allowed size of 25 MiB.",
          { statusCode: 413 },
        );
      }
      chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks, totalBytes);
}

export function validatePdfBufferIngress(input: {
  buffer: Buffer;
  originalFilename?: string;
  declaredMimeType?: string;
}): ValidatedPdfBuffer {
  assertAcceptedPdfMimeType(input.declaredMimeType);
  const pdfVersion = validatePdfHeaderAndTrailer(input.buffer);
  const checksumSha256 = computeSha256Hex(input.buffer);
  const safeFilename = sanitizeDownloadFilename(input.originalFilename);

  return {
    buffer: input.buffer,
    fileSize: input.buffer.byteLength,
    checksumSha256,
    mimeType: "application/pdf",
    originalFilename: safeFilename,
    pdfVersion,
  };
}
