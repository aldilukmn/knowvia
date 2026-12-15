import { handleHealthRequest } from "@/lib/api/health";
import { withApiHandler } from "@/lib/api/with-api-handler";

export const dynamic = "force-dynamic";

export const GET = withApiHandler(async (req, ctx) =>
  handleHealthRequest(req, ctx),
);
