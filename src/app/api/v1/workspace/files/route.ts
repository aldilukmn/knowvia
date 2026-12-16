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
  const result = await service.listUserUploadedFiles(
    userId,
    extractQueryParams(req, ["page", "perPage"]),
  );
  return workspaceJsonSuccess(result, {
    requestId,
    pagination: result.pagination,
  });
});
