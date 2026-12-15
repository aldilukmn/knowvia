import { z } from "zod";
import { enforcePublicReadRateLimit } from "@/lib/api/rate-limit";
import { apiSuccess } from "@/lib/api/response";
import { withApiHandler } from "@/lib/api/with-api-handler";
import { AppError } from "@/lib/errors/app-error";
import { getPapersByTopicSlug } from "@/lib/research/papers";
import { parseUnifiedSearchParams } from "@/lib/research/search";

export const dynamic = "force-dynamic";

const TopicSlugSchema = z
  .string()
  .trim()
  .min(1)
  .max(150)
  .regex(/^[a-zA-Z0-9-]+$/, "Topic slug must be alphanumeric with hyphens");

export const GET = withApiHandler<{ slug: string }>(
  async (req, { requestId, params }) => {
    await enforcePublicReadRateLimit(req, "topics:papers", 60);

    const slug = TopicSlugSchema.parse(params.slug);
    const rawParams: Record<string, string | undefined> = {};
    req.nextUrl.searchParams.forEach((value, key) => {
      rawParams[key] = value;
    });

    const parsedQuery = parseUnifiedSearchParams(rawParams);
    const result = await getPapersByTopicSlug(slug, parsedQuery);

    if (!result) {
      throw new AppError("NOT_FOUND", "Topic was not found.", {
        statusCode: 404,
      });
    }

    return apiSuccess(result, {
      requestId,
      status: 200,
      headers: {
        "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
      },
    });
  },
);
