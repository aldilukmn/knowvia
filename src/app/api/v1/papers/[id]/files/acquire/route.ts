import { z } from "zod";
import { enforceAuthenticatedMutationRateLimit } from "@/lib/api/rate-limit";
import { apiSuccess } from "@/lib/api/response";
import { withApiHandler } from "@/lib/api/with-api-handler";
import { requireAuth } from "@/lib/auth/rbac";
import { AppError } from "@/lib/errors/app-error";
import { requestExternalPdfAcquisition } from "@/lib/research/files/paper-file.service";

export const dynamic = "force-dynamic";

const PaperIdSchema = z.string().uuid("Paper ID must be a valid UUID.");
const AcquireBodySchema = z
  .object({
    preferredProvider: z.enum(["UNPAYWALL", "OPENALEX"]).optional(),
  })
  .strict();

export const POST = withApiHandler<{ id: string }>(
  async (req, { requestId, params }) => {
    const { userId } = await requireAuth();
    await enforceAuthenticatedMutationRateLimit(
      req,
      userId,
      "papers:files:acquire",
      15,
      3_600_000,
    );

    const paperId = PaperIdSchema.parse(params.id);

    let parsedBody: z.infer<typeof AcquireBodySchema> = {};
    const rawText = await req.text();
    if (rawText.trim().length > 0) {
      let json: unknown;
      try {
        json = JSON.parse(rawText);
      } catch {
        throw new AppError("VALIDATION_ERROR", "Request body must be valid JSON.", {
          statusCode: 400,
        });
      }
      parsedBody = AcquireBodySchema.parse(json);
    }

    const result = await requestExternalPdfAcquisition({
      paperId,
      userId,
      preferredProvider: parsedBody.preferredProvider,
      requestId,
    });

    return apiSuccess(result, {
      requestId,
      status: result.status === "READY" ? 200 : 202,
      headers: {
        "Cache-Control": "no-store, private",
        "X-Content-Type-Options": "nosniff",
      },
    });
  },
);
