import { z } from "zod";
import { enforcePublicReadRateLimit } from "@/lib/api/rate-limit";
import { apiSuccess } from "@/lib/api/response";
import { withApiHandler } from "@/lib/api/with-api-handler";
import { AppError } from "@/lib/errors/app-error";
import { getPublicPaperDetailById } from "@/lib/research/papers";

export const dynamic = "force-dynamic";

const PaperIdSchema = z.string().uuid("Paper ID must be a valid UUID");

export const GET = withApiHandler<{ id: string }>(
  async (req, { requestId, params }) => {
    await enforcePublicReadRateLimit(req, "papers:detail", 90);

    const paperId = PaperIdSchema.parse(params.id);
    const detail = await getPublicPaperDetailById(paperId);

    if (!detail) {
      throw new AppError("NOT_FOUND", "Paper was not found.", {
        statusCode: 404,
      });
    }

    return apiSuccess(detail, {
      requestId,
      status: 200,
      headers: {
        "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
      },
    });
  },
);
