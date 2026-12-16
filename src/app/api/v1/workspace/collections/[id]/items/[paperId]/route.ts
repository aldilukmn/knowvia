import { enforceAuthenticatedMutationRateLimit } from "@/lib/api/rate-limit";
import { assertSameOriginMutationRequest } from "@/lib/api/same-origin";
import { requireAuth } from "@/lib/auth/rbac";
import {
  createWorkspaceService,
  withWorkspaceApiHandler,
  workspaceJsonSuccess,
} from "@/lib/research/workspace/workspace-http";

export const dynamic = "force-dynamic";

export const DELETE = withWorkspaceApiHandler<{ id: string; paperId: string }>(
  async (req, { requestId, params }) => {
    assertSameOriginMutationRequest(req);
    const { userId } = await requireAuth();
    await enforceAuthenticatedMutationRateLimit(
      req,
      userId,
      "workspace:collections:mutate",
      60,
      60_000,
    );
    const service = createWorkspaceService();
    await service.removePaperFromCollection(
      userId,
      params.id,
      params.paperId,
      { requestId },
    );
    return workspaceJsonSuccess({ removed: true }, { requestId });
  },
);
