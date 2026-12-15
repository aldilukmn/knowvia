import { z } from "zod";
import { enforcePublicReadRateLimit } from "@/lib/api/rate-limit";
import { apiSuccess } from "@/lib/api/response";
import { withApiHandler } from "@/lib/api/with-api-handler";
import { auth } from "@/lib/auth/auth";
import { fetchUserRolesFromDatabase } from "@/lib/auth/rbac";
import { issuePaperFileAccessUrl } from "@/lib/research/files/paper-file.service";

export const dynamic = "force-dynamic";

const RouteParamsSchema = z.object({
  id: z.string().uuid("Paper ID must be a valid UUID."),
  fileId: z.string().uuid("File ID must be a valid UUID."),
});

const AccessQuerySchema = z.object({
  disposition: z.enum(["inline", "attachment"]).default("inline"),
});

export const GET = withApiHandler<{ id: string; fileId: string }>(
  async (req, { requestId, params }) => {
    await enforcePublicReadRateLimit(req, "papers:files:access", 60);

    const { id: paperId, fileId } = RouteParamsSchema.parse(params);
    const { disposition } = AccessQuerySchema.parse({
      disposition: req.nextUrl.searchParams.get("disposition") ?? undefined,
    });

    const session = await auth();
    const viewerUserId = session?.user?.id ?? null;
    const viewerRoles = viewerUserId
      ? await fetchUserRolesFromDatabase(viewerUserId)
      : [];

    const result = await issuePaperFileAccessUrl({
      paperId,
      fileId,
      viewerUserId,
      viewerRoles,
      disposition,
      requestId,
    });

    return apiSuccess(result, {
      requestId,
      status: 200,
      headers: {
        "Cache-Control": "no-store, private",
        Pragma: "no-cache",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
      },
    });
  },
);
