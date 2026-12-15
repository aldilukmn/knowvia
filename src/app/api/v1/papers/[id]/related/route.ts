import { z } from "zod";
import { enforcePublicReadRateLimit } from "@/lib/api/rate-limit";
import { apiSuccess } from "@/lib/api/response";
import { withApiHandler } from "@/lib/api/with-api-handler";
import { AppError } from "@/lib/errors/app-error";
import { getRelatedPapersByPaperId } from "@/lib/research/papers";

export const dynamic = "force-dynamic";

const PaperIdSchema = z.string().uuid("Paper ID must be a valid UUID");

export const GET = withApiHandler<{ id: string }>(
  async (req, { requestId, params }) => {
    await enforcePublicReadRateLimit(req, "papers:related", 90);

    const paperId = PaperIdSchema.parse(params.id);
    const related = await getRelatedPapersByPaperId(paperId);

    if (related === null) {
      throw new AppError("NOT_FOUND", "Paper was not found.", {
        statusCode: 404,
      });
    }

    return apiSuccess(
      {
        paperId,
        items: related,
      },
      {
        requestId,
        status: 200,
        headers: {
          "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
        },
      },
    );
  },
);
