import { NextRequest, NextResponse } from "next/server";
import { enforcePublicReadRateLimit } from "@/lib/api/rate-limit";
import { isAppError } from "@/lib/errors/app-error";
import {
  PUBLIC_MEDIA_CACHE_CONTROL,
  loadAuthorizedPublicMedia,
} from "@/lib/research/media/public-media.service";

export const dynamic = "force-dynamic";

function buildMediaHeaders(
  contentType: string,
  contentLength: number,
): Record<string, string> {
  return {
    "Content-Type": contentType,
    "Content-Length": String(contentLength),
    "Cache-Control": PUBLIC_MEDIA_CACHE_CONTROL,
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'",
    "Cross-Origin-Resource-Policy": "cross-origin",
  };
}

function handleMediaError(error: unknown): NextResponse {
  if (isAppError(error)) {
    return new NextResponse(null, {
      status: error.statusCode,
      headers: {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  return new NextResponse(null, {
    status: 500,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ key: string[] }> },
): Promise<NextResponse> {
  try {
    await enforcePublicReadRateLimit(req, "media:public", 180);
    const { key } = await context.params;
    const result = await loadAuthorizedPublicMedia(key);
    const body = new Uint8Array(result.buffer);

    return new NextResponse(body, {
      status: 200,
      headers: buildMediaHeaders(result.contentType, result.byteLength),
    });
  } catch (error) {
    return handleMediaError(error);
  }
}

export async function HEAD(
  req: NextRequest,
  context: { params: Promise<{ key: string[] }> },
): Promise<NextResponse> {
  try {
    await enforcePublicReadRateLimit(req, "media:public", 180);
    const { key } = await context.params;
    const result = await loadAuthorizedPublicMedia(key);

    return new NextResponse(null, {
      status: 200,
      headers: buildMediaHeaders(result.contentType, result.byteLength),
    });
  } catch (error) {
    return handleMediaError(error);
  }
}
