import { enforceAuthenticatedMutationRateLimit } from "@/lib/api/rate-limit";
import {
  NOTES_WORKSPACE_MAX_BODY_BYTES,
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
  const result = await service.listNotes(
    userId,
    extractQueryParams(req, ["paperId", "deepDiveId", "q", "page", "perPage"]),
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
    "workspace:notes:mutate",
    60,
    60_000,
  );
  const body = await readBoundedJsonBody(req, NOTES_WORKSPACE_MAX_BODY_BYTES);
  const service = createWorkspaceService();
  const note = await service.createNote(userId, body, { requestId });
  return workspaceJsonSuccess({ note }, { requestId, status: 201 });
});
