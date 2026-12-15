import { z } from "zod";
import { enforcePublicReadRateLimit } from "@/lib/api/rate-limit";
import { apiSuccess } from "@/lib/api/response";
import { withApiHandler } from "@/lib/api/with-api-handler";
import { auth } from "@/lib/auth/auth";
import { listPaperFilesForViewer } from "@/lib/research/files/paper-file.service";

export const dynamic = "force-dynamic";

const PaperIdSchema = z.string().uuid("Paper ID must be a valid UUID.");

export const GET = withApiHandler<{ id: string }>(
  async (req, { requestId, params }) => {
    await enforcePublicReadRateLimit(req, "papers:files:list", 60);

    const paperId = PaperIdSchema.parse(params.id);
    const includePendingParam = req.nextUrl.searchParams.get(
      "includePendingForOwner",
    );
    const includePendingForOwner =
      includePendingParam === null
        ? true
        : includePendingParam.trim().toLowerCase() !== "false";

    const session = await auth();
    const viewerUserId = session?.user?.id ?? null;

    const result = await listPaperFilesForViewer({
      paperId,
      viewerUserId,
      includePendingForOwner,
    });

    return apiSuccess(result, {
      requestId,
      status: 200,
      headers: {
        "Cache-Control": "no-store, private",
        "X-Content-Type-Options": "nosniff",
      },
    });
  },
);
