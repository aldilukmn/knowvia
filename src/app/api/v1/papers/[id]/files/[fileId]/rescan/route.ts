import { z } from "zod";
import { enforceAuthenticatedMutationRateLimit } from "@/lib/api/rate-limit";
import { apiSuccess } from "@/lib/api/response";
import { withApiHandler } from "@/lib/api/with-api-handler";
import { fetchUserRolesFromDatabase, requireAuth } from "@/lib/auth/rbac";
import { requestManualRescan } from "@/lib/research/files/paper-file.service";

export const dynamic = "force-dynamic";

const RouteParamsSchema = z.object({
  id: z.string().uuid("Paper ID must be a valid UUID."),
  fileId: z.string().uuid("File ID must be a valid UUID."),
});

export const POST = withApiHandler<{ id: string; fileId: string }>(
  async (req, { requestId, params }) => {
    const { userId } = await requireAuth();
    await enforceAuthenticatedMutationRateLimit(
      req,
      userId,
      "papers:files:rescan",
      10,
      3_600_000,
    );

    const { id: paperId, fileId } = RouteParamsSchema.parse(params);
    const roles = await fetchUserRolesFromDatabase(userId);

    const result = await requestManualRescan({
      paperId,
      fileId,
      actorUserId: userId,
      actorRoles: roles,
      requestId,
    });

    return apiSuccess(result, {
      requestId,
      status: 202,
      headers: {
        "Cache-Control": "no-store, private",
        "X-Content-Type-Options": "nosniff",
      },
    });
  },
);
