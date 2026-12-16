import { z } from "zod";
import { enforcePublicReadRateLimit } from "@/lib/api/rate-limit";
import { apiSuccess } from "@/lib/api/response";
import { withApiHandler } from "@/lib/api/with-api-handler";
import { auth } from "@/lib/auth/auth";
import { fetchUserRolesFromDatabase } from "@/lib/auth/rbac";
import { listPaperChunksForViewer } from "@/lib/research/chunking/paper-chunking.service";

export const dynamic = "force-dynamic";

const PaperIdSchema = z.string().uuid("Paper ID must be a valid UUID.");

const ChunkQuerySchema = z.object({
  fileId: z.string().uuid("File ID must be a valid UUID.").optional(),
  section: z.string().trim().min(1).max(120).optional(),
  pageNumber: z.coerce.number().int().min(1).max(10_000).optional(),
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(50).default(20),
});

export const GET = withApiHandler<{ id: string }>(
  async (req, { requestId, params }) => {
    await enforcePublicReadRateLimit(req, "papers:chunks:read", 60);

    const paperId = PaperIdSchema.parse(params.id);
    const rawParams = {
      fileId: req.nextUrl.searchParams.get("fileId") ?? undefined,
      section: req.nextUrl.searchParams.get("section") ?? undefined,
      pageNumber: req.nextUrl.searchParams.get("pageNumber") ?? undefined,
      page: req.nextUrl.searchParams.get("page") ?? undefined,
      perPage: req.nextUrl.searchParams.get("perPage") ?? undefined,
    };

    const query = ChunkQuerySchema.parse(rawParams);
    const session = await auth();
    const viewerUserId = session?.user?.id ?? null;
    const viewerRoles = viewerUserId
      ? await fetchUserRolesFromDatabase(viewerUserId)
      : [];

    const result = await listPaperChunksForViewer({
      paperId,
      viewerUserId,
      viewerRoles,
      fileId: query.fileId,
      section: query.section,
      pageNumber: query.pageNumber,
      page: query.page,
      perPage: query.perPage,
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
