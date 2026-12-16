import type { NextRequest } from "next/server";
import { AppError } from "@/lib/errors/app-error";

export const GENERAL_WORKSPACE_MAX_BODY_BYTES = 64 * 1024; // 65,536 bytes
export const NOTES_WORKSPACE_MAX_BODY_BYTES = 256 * 1024; // 262,144 bytes

function parseStrictContentLength(raw: string | null): number | null {
  if (raw === null) {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (!/^\d+$/.test(trimmed)) {
    throw new AppError("VALIDATION_ERROR", "Invalid Content-Length header.", {
      statusCode: 400,
    });
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new AppError("VALIDATION_ERROR", "Invalid Content-Length header.", {
      statusCode: 400,
    });
  }
  return parsed;
}

/**
 * Reads and parses a JSON request body under a strict byte ceiling (`maxBytes`).
 * - Pre-checks `Content-Length` if provided.
 * - Counts stream bytes incrementally before buffering / `JSON.parse()`.
 * - Rejects oversized payloads with `413 PAYLOAD_TOO_LARGE` and malformed JSON
 *   with `400 VALIDATION_ERROR`.
 */
export async function readBoundedJsonBody<T = unknown>(
  req: NextRequest | Request,
  maxBytes: number = GENERAL_WORKSPACE_MAX_BODY_BYTES,
): Promise<T> {
  if (!Number.isInteger(maxBytes) || maxBytes <= 0) {
    throw new AppError("INTERNAL_ERROR", "Invalid request body byte limit.", {
      statusCode: 500,
    });
  }

  const declaredLength = parseStrictContentLength(
    req.headers.get("content-length"),
  );
  if (declaredLength !== null && declaredLength > maxBytes) {
    throw new AppError(
      "PAYLOAD_TOO_LARGE",
      `Request body exceeds maximum allowed size of ${maxBytes} bytes.`,
      {
        statusCode: 413,
        details: [{ maxBytes, declaredBytes: declaredLength }],
      },
    );
  }

  let rawBuffer: Buffer;

  if (req.body) {
    const reader = req.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        if (value && value.byteLength > 0) {
          totalBytes += value.byteLength;
          if (totalBytes > maxBytes) {
            await reader.cancel().catch(() => undefined);
            throw new AppError(
              "PAYLOAD_TOO_LARGE",
              `Request body exceeds maximum allowed size of ${maxBytes} bytes.`,
              {
                statusCode: 413,
                details: [{ maxBytes, observedBytes: totalBytes }],
              },
            );
          }
          chunks.push(value);
        }
      }
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      throw new AppError("VALIDATION_ERROR", "Unable to read request body.", {
        statusCode: 400,
        cause: error,
      });
    }

    rawBuffer = Buffer.concat(chunks, totalBytes);
  } else {
    const textFallback = await req.text();
    const byteLength = Buffer.byteLength(textFallback, "utf8");
    if (byteLength > maxBytes) {
      throw new AppError(
        "PAYLOAD_TOO_LARGE",
        `Request body exceeds maximum allowed size of ${maxBytes} bytes.`,
        {
          statusCode: 413,
          details: [{ maxBytes, observedBytes: byteLength }],
        },
      );
    }
    rawBuffer = Buffer.from(textFallback, "utf8");
  }

  if (rawBuffer.byteLength === 0) {
    throw new AppError("VALIDATION_ERROR", "Request body must not be empty.", {
      statusCode: 400,
    });
  }

  let decoded: string;
  try {
    decoded = new TextDecoder("utf-8", { fatal: true }).decode(rawBuffer);
  } catch (error) {
    throw new AppError("VALIDATION_ERROR", "Request body must be valid UTF-8.", {
      statusCode: 400,
      cause: error,
    });
  }

  try {
    return JSON.parse(decoded) as T;
  } catch (error) {
    throw new AppError("VALIDATION_ERROR", "Malformed JSON request body.", {
      statusCode: 400,
      cause: error,
    });
  }
}
