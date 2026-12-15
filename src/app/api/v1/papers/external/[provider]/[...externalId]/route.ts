import { enforcePublicReadRateLimit } from "@/lib/api/rate-limit";
import { apiSuccess } from "@/lib/api/response";
import { withApiHandler } from "@/lib/api/with-api-handler";
import { AppError } from "@/lib/errors/app-error";
import {
  getPublicPaperDetailById,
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

export const GET = withApiHandler<{
  provider: string;
  externalId: string[];
}>(async (req, { requestId, params }) => {
  await enforcePublicReadRateLimit(req, "papers:external-ingest", 30);

  const externalId = decodeExternalIdSegments(params.externalId);
  const result = await resolveAndIngestExternalPaper(params.provider, externalId);

  if (result.status === "AMBIGUOUS") {
    return apiSuccess(result, {
      requestId,
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const paper = await getPublicPaperDetailById(result.paperId);

  return apiSuccess(
    {
      ...result,
      paper,
    },
    {
      requestId,
      status: 200,
      headers: { "Cache-Control": "no-store" },
    },
  );
});
