import { enforceAuthenticatedMutationRateLimit } from "@/lib/api/rate-limit";
import {
  GENERAL_WORKSPACE_MAX_BODY_BYTES,
  readBoundedJsonBody,
} from "@/lib/api/request-body";
import { assertSameOriginMutationRequest } from "@/lib/api/same-origin";
import { requireAuth } from "@/lib/auth/rbac";
import {
  createWorkspaceService,
  extractQueryParams,
  withWorkspaceApiHandler,
  workspaceJsonSuccess,
} from "@/lib/research/workspace/workspace-http";

export const dynamic = "force-dynamic";

export const GET = withWorkspaceApiHandler<{ id: string }>(
  async (req, { requestId, params }) => {
    const { userId } = await requireAuth();
    const service = createWorkspaceService();
    const detail = await service.getCollectionDetail(
      userId,
      params.id,
      extractQueryParams(req, ["page", "perPage"]),
    );
    return workspaceJsonSuccess(detail, {
      requestId,
      pagination: detail.pagination,
    });
  },
);

export const PATCH = withWorkspaceApiHandler<{ id: string }>(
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
    const updated = await service.updateCollection(userId, params.id, body, {
      requestId,
    });
    return workspaceJsonSuccess({ collection: updated }, { requestId });
  },
);

export const DELETE = withWorkspaceApiHandler<{ id: string }>(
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
    await service.deleteCollection(userId, params.id, { requestId });
    return workspaceJsonSuccess({ deleted: true }, { requestId });
  },
);
