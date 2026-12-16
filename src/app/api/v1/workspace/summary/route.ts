import { requireAuth } from "@/lib/auth/rbac";
import {
  createWorkspaceService,
  withWorkspaceApiHandler,
  workspaceJsonSuccess,
} from "@/lib/research/workspace/workspace-http";

export const dynamic = "force-dynamic";

export const GET = withWorkspaceApiHandler(async (_req, { requestId }) => {
  const { userId } = await requireAuth();
  const service = createWorkspaceService();
  const summary = await service.getWorkspaceSummary(userId);
  return workspaceJsonSuccess(summary, { requestId });
});
