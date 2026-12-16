import { enforceAuthenticatedMutationRateLimit } from "@/lib/api/rate-limit";
import {
  GENERAL_WORKSPACE_MAX_BODY_BYTES,
  readBoundedJsonBody,
} from "@/lib/api/request-body";
import { assertSameOriginMutationRequest } from "@/lib/api/same-origin";
import { requireAuth } from "@/lib/auth/rbac";
import {
  createWorkspaceService,
  withWorkspaceApiHandler,
  workspaceJsonSuccess,
} from "@/lib/research/workspace/workspace-http";

export const dynamic = "force-dynamic";

export const POST = withWorkspaceApiHandler<{ id: string }>(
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
    const body = await readBoundedJsonBody(req, GENERAL_WORKSPACE_MAX_BODY_BYTES);
    const service = createWorkspaceService();
    const result = await service.addPaperToCollection(userId, params.id, body, {
      requestId,
    });
    return workspaceJsonSuccess(result, {
      requestId,
      status: result.created ? 201 : 200,
    });
  },
);
