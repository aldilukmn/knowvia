import { z } from "zod";
import { enforceAuthenticatedMutationRateLimit } from "@/lib/api/rate-limit";
import { apiSuccess } from "@/lib/api/response";
import { withApiHandler } from "@/lib/api/with-api-handler";
import { fetchUserRolesFromDatabase, requireAuth } from "@/lib/auth/rbac";
import { AppError } from "@/lib/errors/app-error";
import { requestManualExtraction } from "@/lib/research/extraction/paper-extraction.service";

export const dynamic = "force-dynamic";

const RouteParamsSchema = z.object({
  id: z.string().uuid("Paper ID must be a valid UUID."),
  fileId: z.string().uuid("File ID must be a valid UUID."),
});

const ExtractRequestBodySchema = z
  .object({
    retryMode: z.enum(["FAILED_ONLY", "FULL"]).optional(),
  })
  .strict();

export const POST = withApiHandler<{ id: string; fileId: string }>(
  async (req, { requestId, params }) => {
    const { userId } = await requireAuth();
    await enforceAuthenticatedMutationRateLimit(
      req,
      userId,
      "papers:files:extract",
      10,
      3_600_000,
    );

    const { id: paperId, fileId } = RouteParamsSchema.parse(params);

    let parsedBody: z.infer<typeof ExtractRequestBodySchema> = {};
    const rawText = await req.text();
    if (rawText.trim().length > 0) {
      let json: unknown;
      try {
        json = JSON.parse(rawText);
      } catch {
        throw new AppError(
          "VALIDATION_ERROR",
          "Request body must be valid JSON.",
          { statusCode: 400 },
        );
      }
      parsedBody = ExtractRequestBodySchema.parse(json);
    }

    const roles = await fetchUserRolesFromDatabase(userId);
    const result = await requestManualExtraction({
      paperId,
      fileId,
      actorUserId: userId,
      actorRoles: roles,
      retryMode: parsedBody.retryMode,
      requestId,
    });

    return apiSuccess(result, {
      requestId,
      status: result.alreadyCompleted ? 200 : 202,
      headers: {
        "Cache-Control": "no-store, private",
        "X-Content-Type-Options": "nosniff",
      },
    });
  },
);
