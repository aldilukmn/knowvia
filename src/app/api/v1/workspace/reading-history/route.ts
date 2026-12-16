import {
  enforceAuthenticatedMutationRateLimit,
  enforceReadingHistoryRateLimit,
} from "@/lib/api/rate-limit";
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

export const GET = withWorkspaceApiHandler(async (req, { requestId }) => {
  const { userId } = await requireAuth();
  const service = createWorkspaceService();
  const result = await service.listReadingHistory(
    userId,
    extractQueryParams(req, ["type", "page", "perPage"]),
  );
  return workspaceJsonSuccess(result, {
    requestId,
    pagination: result.pagination,
  });
});

export const POST = withWorkspaceApiHandler(async (req, { requestId }) => {
  assertSameOriginMutationRequest(req);
  const { userId } = await requireAuth();
  await enforceReadingHistoryRateLimit(req, userId, 120);
  const body = await readBoundedJsonBody(req, GENERAL_WORKSPACE_MAX_BODY_BYTES);
  const service = createWorkspaceService();
  const recorded = await service.recordReadingHistory(userId, body, {
    requestId,
  });
  return workspaceJsonSuccess(recorded, { requestId });
});

export const DELETE = withWorkspaceApiHandler(async (req, { requestId }) => {
  assertSameOriginMutationRequest(req);
  const { userId } = await requireAuth();
  await enforceAuthenticatedMutationRateLimit(
    req,
    userId,
    "workspace:history:delete",
    60,
    60_000,
  );
  const service = createWorkspaceService();
  const cleared = await service.clearAllReadingHistory(userId, { requestId });
  return workspaceJsonSuccess(cleared, { requestId });
});
