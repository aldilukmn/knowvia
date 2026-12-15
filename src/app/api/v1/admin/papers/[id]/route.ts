import { z } from "zod";
import { enforceAuthenticatedMutationRateLimit } from "@/lib/api/rate-limit";
import { apiSuccess } from "@/lib/api/response";
import { withApiHandler } from "@/lib/api/with-api-handler";
import { withAdminGuard } from "@/lib/auth/rbac";
import { deletePaperSafely } from "@/lib/research/files/paper-file.service";

export const dynamic = "force-dynamic";

const PaperIdSchema = z.string().uuid("Paper ID must be a valid UUID.");

export const DELETE = withApiHandler<{ id: string }>(
  withAdminGuard<{ id: string }>(async (req, { requestId, params, auth }) => {
    await enforceAuthenticatedMutationRateLimit(
      req,
      auth.userId,
      "admin:papers:delete",
      30,
      3_600_000,
    );

    const paperId = PaperIdSchema.parse(params.id);
    const result = await deletePaperSafely({
      paperId,
      actorUserId: auth.userId,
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
  }),
);
