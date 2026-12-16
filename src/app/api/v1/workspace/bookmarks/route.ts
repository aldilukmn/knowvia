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

export const GET = withWorkspaceApiHandler(async (req, { requestId }) => {
  const { userId } = await requireAuth();
  const service = createWorkspaceService();
  const result = await service.listBookmarks(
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
  await enforceAuthenticatedMutationRateLimit(
    req,
    userId,
    "workspace:bookmarks:mutate",
    60,
    60_000,
  );
  const body = await readBoundedJsonBody(req, GENERAL_WORKSPACE_MAX_BODY_BYTES);
  const service = createWorkspaceService();
  const result = await service.addBookmark(userId, body, { requestId });
  return workspaceJsonSuccess(result, {
    requestId,
    status: result.inserted ? 201 : 200,
  });
});

export const DELETE = withWorkspaceApiHandler(async (req, { requestId }) => {
  assertSameOriginMutationRequest(req);
  const { userId } = await requireAuth();
  await enforceAuthenticatedMutationRateLimit(
    req,
    userId,
    "workspace:bookmarks:mutate",
    60,
    60_000,
  );
  const service = createWorkspaceService();
  await service.removeBookmarkByTarget(
    userId,
    extractQueryParams(req, ["paperId", "deepDiveId"]),
    { requestId },
  );
  return workspaceJsonSuccess({ deleted: true }, { requestId });
});
