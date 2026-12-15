import { z } from "zod";
import { enforceAuthenticatedMutationRateLimit } from "@/lib/api/rate-limit";
import { apiSuccess } from "@/lib/api/response";
import { withApiHandler } from "@/lib/api/with-api-handler";
import { fetchUserRolesFromDatabase, requireAuth } from "@/lib/auth/rbac";
import { AppError } from "@/lib/errors/app-error";
import { deletePaperFile } from "@/lib/research/files/paper-file.service";

export const dynamic = "force-dynamic";

const RouteParamsSchema = z.object({
  id: z.string().uuid("Paper ID must be a valid UUID."),
  fileId: z.string().uuid("File ID must be a valid UUID."),
});

const DeleteBodySchema = z
  .object({
    takedownReason: z.string().trim().min(1).max(500).optional(),
    referenceId: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

export const DELETE = withApiHandler<{ id: string; fileId: string }>(
  async (req, { requestId, params }) => {
    const { userId } = await requireAuth();
    await enforceAuthenticatedMutationRateLimit(
      req,
      userId,
      "papers:files:delete",
      20,
      3_600_000,
    );

    const { id: paperId, fileId } = RouteParamsSchema.parse(params);
    const roles = await fetchUserRolesFromDatabase(userId);

    let body: z.infer<typeof DeleteBodySchema> = {};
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
      body = DeleteBodySchema.parse(json);
    }

    const result = await deletePaperFile({
      paperId,
      fileId,
      actorUserId: userId,
      actorRoles: roles,
      takedownReason: body.takedownReason,
      referenceId: body.referenceId,
      requestId,
    });

    return apiSuccess(result, {
      requestId,
      status: 200,
      headers: {
        "Cache-Control": "no-store, private",
        "X-Content-Type-Options": "nosniff",
      },
    });
  },
);
