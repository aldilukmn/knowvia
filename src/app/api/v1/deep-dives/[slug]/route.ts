import { z } from "zod";
import { apiSuccess } from "@/lib/api/response";
import { withApiHandler } from "@/lib/api/with-api-handler";
import { getPublicDeepDiveBySlug } from "@/lib/deep-dive/public-read.service";
import { AppError } from "@/lib/errors/app-error";

export const dynamic = "force-dynamic";

const slugSchema = z
  .string()
  .trim()
  .min(1, "Slug is required")
  .max(200, "Slug must be at most 200 characters")
  .regex(
    /^[a-zA-Z0-9-]+$/,
    "Slug may contain only alphanumeric characters and hyphens",
  );

const langSchema = z.enum(["id", "en"]);

export const GET = withApiHandler<{ slug: string }>(
  async (req, { requestId, params }) => {
    const slug = slugSchema.parse(params.slug);
    const rawLang = req.nextUrl.searchParams.get("lang");
    const lang = rawLang ? langSchema.parse(rawLang) : "id";

    const detail = await getPublicDeepDiveBySlug(slug, lang);

    if (!detail) {
      throw new AppError(
        "NOT_FOUND",
        "Published Deep Dive or requested translation was not found.",
        { statusCode: 404 },
      );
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
