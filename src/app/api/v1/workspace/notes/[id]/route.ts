import { enforceAuthenticatedMutationRateLimit } from "@/lib/api/rate-limit";
import {
  NOTES_WORKSPACE_MAX_BODY_BYTES,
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

export const PATCH = withWorkspaceApiHandler<{ id: string }>(
  async (req, { requestId, params }) => {
    assertSameOriginMutationRequest(req);
    const { userId } = await requireAuth();
    await enforceAuthenticatedMutationRateLimit(
      req,
      userId,
      "workspace:notes:mutate",
      60,
      60_000,
    );
    const body = await readBoundedJsonBody(req, NOTES_WORKSPACE_MAX_BODY_BYTES);
    const service = createWorkspaceService();
    const note = await service.updateNote(userId, params.id, body, {
      requestId,
    });
    return workspaceJsonSuccess({ note }, { requestId });
  },
);

export const DELETE = withWorkspaceApiHandler<{ id: string }>(
  async (req, { requestId, params }) => {
    assertSameOriginMutationRequest(req);
    const { userId } = await requireAuth();
    await enforceAuthenticatedMutationRateLimit(
      req,
      userId,
      "workspace:notes:mutate",
      60,
      60_000,
    );
    const service = createWorkspaceService();
    await service.deleteNote(userId, params.id, { requestId });
    return workspaceJsonSuccess({ deleted: true }, { requestId });
  },
);
