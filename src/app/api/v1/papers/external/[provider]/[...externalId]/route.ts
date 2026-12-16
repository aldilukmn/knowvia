import {
  enforcePublicMutationRateLimit,
  enforcePublicReadRateLimit,
} from "@/lib/api/rate-limit";
import { apiSuccess } from "@/lib/api/response";
import { assertSameOriginPostRequest } from "@/lib/api/same-origin";
import { withApiHandler } from "@/lib/api/with-api-handler";
import { AppError } from "@/lib/errors/app-error";
import {
  getPublicPaperDetailById,
  previewExternalPaperReadOnly,
  resolveAndIngestExternalPaper,
} from "@/lib/research/papers";

export const dynamic = "force-dynamic";

function decodeExternalIdSegments(segments: string[]): string {
  const joined = segments.join("/");
  try {
    return decodeURIComponent(joined);
  } catch {
    throw new AppError(
      "VALIDATION_ERROR",
      "Malformed external paper identifier encoding.",
      { statusCode: 400 },
    );
  }
}

/**
 * Strictly read-only external paper preview / lookup.
 * Performs ZERO database writes and ZERO secondary enrichment calls.
 */
export const GET = withApiHandler<{
  provider: string;
  externalId: string[];
}>(async (req, { requestId, params }) => {
  await enforcePublicReadRateLimit(req, "papers:external-preview", 30);

  const externalId = decodeExternalIdSegments(params.externalId);
  const result = await previewExternalPaperReadOnly(params.provider, externalId);

  if (result.status === "IN_LIBRARY") {
    const paper = await getPublicPaperDetailById(result.paperId);
    return apiSuccess(
      {
        ...result,
        paper,
      },
      {
        requestId,
        status: 200,
        headers: {
          "Cache-Control": "no-store",
          "X-Robots-Tag": "noindex, nofollow",
        },
      },
    );
  }

  return apiSuccess(result, {
    requestId,
    status: 200,
    headers: {
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
});

/**
 * Explicit user-triggered external paper ingestion mutation.
 * Layered guards:
 * 1. Strict same-origin check (`Origin` or `Referer` matching `NEXT_PUBLIC_APP_URL`; rejects missing both).
 * 2. Fail-closed IP rate limiting.
 * 3. Zod parameter validation + explicit encoding guard.
 * 4. Idempotent persistence + selective Crossref/Unpaywall enrichment.
 */
export const POST = withApiHandler<{
  provider: string;
  externalId: string[];
}>(async (req, { requestId, params }) => {
  // Stage 1: Strict browser same-origin verification (fail-closed)
  assertSameOriginPostRequest(req);

  // Stage 2: Public mutation rate limiting (fail-closed on Redis outage)
  await enforcePublicMutationRateLimit(
    req,
    "papers:external-ingest-post",
    20,
    3_600_000,
  );

  // Stage 3: Strict path validation & optional empty-or-JSON body check
  const externalId = decodeExternalIdSegments(params.externalId);
  const rawBody = await req.text();
  if (rawBody.trim().length > 0) {
    try {
      const parsed: unknown = JSON.parse(rawBody);
      if (
        typeof parsed !== "object" ||
        parsed === null ||
        Array.isArray(parsed) ||
        Object.keys(parsed).length > 0
      ) {
        throw new AppError(
          "VALIDATION_ERROR",
          "Request body must be empty or an empty JSON object.",
          { statusCode: 400 },
        );
      }
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      throw new AppError(
        "VALIDATION_ERROR",
        "Request body must be valid JSON.",
        { statusCode: 400 },
      );
    }
  }

  // Stage 4: Idempotent identity resolution, ingestion & enrichment
  const result = await resolveAndIngestExternalPaper(params.provider, externalId);

  if (result.status === "AMBIGUOUS") {
    return apiSuccess(result, {
      requestId,
      status: 200,
      headers: {
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex, nofollow",
      },
    });
  }

  const paper = await getPublicPaperDetailById(result.paperId);
  const statusCode = result.action === "REUSED" ? 200 : 201;

  return apiSuccess(
    {
      ...result,
      paper,
    },
    {
      requestId,
      status: statusCode,
      headers: {
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex, nofollow",
      },
    },
  );
});
