import { z } from "zod";
import { enforceAuthenticatedMutationRateLimit } from "@/lib/api/rate-limit";
import { apiSuccess } from "@/lib/api/response";
import { withApiHandler } from "@/lib/api/with-api-handler";
import { requireAuth } from "@/lib/auth/rbac";
import { AppError } from "@/lib/errors/app-error";
import { MAX_PDF_UPLOAD_BYTES } from "@/lib/research/files/file-limits";
import { uploadUserPdfForPaper } from "@/lib/research/files/paper-file.service";
import { readWebStreamBounded } from "@/lib/research/files/pdf-ingress-validator";

export const dynamic = "force-dynamic";

const PaperIdSchema = z.string().uuid("Paper ID must be a valid UUID.");
const MULTIPART_ENVELOPE_OVERHEAD_BYTES = 128 * 1024; // 128 KiB boundary & field overhead

export const POST = withApiHandler<{ id: string }>(
  async (req, { requestId, params }) => {
    const { userId } = await requireAuth();
    await enforceAuthenticatedMutationRateLimit(
      req,
      userId,
      "papers:files:upload",
      10,
      3_600_000,
    );

    const paperId = PaperIdSchema.parse(params.id);

    const contentLengthHeader = req.headers.get("content-length");
    if (contentLengthHeader) {
      const contentLength = Number.parseInt(contentLengthHeader, 10);
      if (
        Number.isFinite(contentLength) &&
        contentLength > MAX_PDF_UPLOAD_BYTES + MULTIPART_ENVELOPE_OVERHEAD_BYTES
      ) {
        throw new AppError(
          "PAYLOAD_TOO_LARGE",
          "Upload request exceeds maximum allowed PDF size of 25 MiB.",
          { statusCode: 413 },
        );
      }
    }

    let formData: FormData;
    try {
      formData = await req.formData();
    } catch {
      throw new AppError(
        "VALIDATION_ERROR",
        "Request body must be valid multipart/form-data.",
        { statusCode: 400 },
      );
    }

    const rightsAttestedRaw = formData.get("rightsAttested");
    const rightsAttested =
      typeof rightsAttestedRaw === "string" &&
      rightsAttestedRaw.trim().toLowerCase() === "true";

    if (!rightsAttested) {
      throw new AppError(
        "VALIDATION_ERROR",
        "RIGHTS_ATTESTATION_REQUIRED: You must confirm lawful rights before uploading a PDF.",
        { statusCode: 400 },
      );
    }

    const uploadedEntry = formData.get("file");
    if (
      !uploadedEntry ||
      typeof uploadedEntry === "string" ||
      typeof uploadedEntry.stream !== "function"
    ) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Form field 'file' must be a PDF file.",
        { statusCode: 400 },
      );
    }

    if (uploadedEntry.size > MAX_PDF_UPLOAD_BYTES) {
      throw new AppError(
        "PAYLOAD_TOO_LARGE",
        "PDF file exceeds the maximum allowed size of 25 MiB.",
        { statusCode: 413 },
      );
    }

    const buffer = await readWebStreamBounded(
      uploadedEntry.stream(),
      MAX_PDF_UPLOAD_BYTES,
    );

    const result = await uploadUserPdfForPaper({
      paperId,
      userId,
      rightsAttested: true,
      buffer,
      originalFilename:
        "name" in uploadedEntry && typeof uploadedEntry.name === "string"
          ? uploadedEntry.name
          : "document.pdf",
      declaredMimeType: uploadedEntry.type,
      requestId,
    });

    return apiSuccess(result, {
      requestId,
      status: result.deduplicated && result.status === "READY" ? 200 : 202,
      headers: {
        "Cache-Control": "no-store, private",
        "X-Content-Type-Options": "nosniff",
      },
    });
  },
);
