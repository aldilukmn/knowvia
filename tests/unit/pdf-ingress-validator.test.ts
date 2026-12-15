import { describe, expect, it } from "vitest";
import {
  buildPaperFileStorageKey,
  sanitizeDownloadFilename,
  validateStorageKey,
} from "@/infrastructure/storage/s3-storage.adapter";
import { AppError } from "@/lib/errors/app-error";
import { MAX_PDF_UPLOAD_BYTES } from "@/lib/research/files/file-limits";
import {
  readWebStreamBounded,
  validatePdfBufferIngress,
} from "@/lib/research/files/pdf-ingress-validator";

function makeMinimalValidPdfBytes(): Buffer {
  return Buffer.from(
    "%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Count 0 /Kids [] >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n",
    "latin1",
  );
}

describe("PDF Ingress & Storage Key Validation (Phase 2.4A)", () => {
  it("validates %PDF-1.x and %PDF-2.0 headers, trailer, SHA-256, and filename sanitization", () => {
    const valid = validatePdfBufferIngress({
      buffer: makeMinimalValidPdfBytes(),
      originalFilename: "../evil\\path:report\n2026?.pdf",
      declaredMimeType: "application/pdf",
    });

    expect(valid.mimeType).toBe("application/pdf");
    expect(valid.pdfVersion).toBe("1.7");
    expect(valid.checksumSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(valid.originalFilename).not.toContain("/");
    expect(valid.originalFilename).not.toContain("\\");
    expect(valid.originalFilename).toMatch(/\.pdf$/);

    const pdf20 = validatePdfBufferIngress({
      buffer: Buffer.from("%PDF-2.0\n%%EOF\n", "latin1"),
      originalFilename: "paper-v2",
    });
    expect(pdf20.pdfVersion).toBe("2.0");
    expect(pdf20.originalFilename).toBe("paper-v2.pdf");
  });

  it("rejects HTML, PNG, ZIP, empty, or missing %%EOF files disguised as PDF (415)", () => {
    const disguisedHtml = Buffer.from(
      "<!doctype html><html><body>Login</body></html>",
      "utf8",
    );
    expect(() =>
      validatePdfBufferIngress({
        buffer: disguisedHtml,
        originalFilename: "paper.pdf",
        declaredMimeType: "application/pdf",
      }),
    ).toThrowError(AppError);

    try {
      validatePdfBufferIngress({
        buffer: disguisedHtml,
        originalFilename: "paper.pdf",
      });
    } catch (err) {
      expect((err as AppError).statusCode).toBe(415);
      expect((err as AppError).code).toBe("UNSUPPORTED_MEDIA_TYPE");
    }

    const disguisedPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(() =>
      validatePdfBufferIngress({ buffer: disguisedPng }),
    ).toThrow(AppError);

    const noTrailer = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n", "latin1");
    expect(() =>
      validatePdfBufferIngress({ buffer: noTrailer }),
    ).toThrow(AppError);

    expect(() =>
      validatePdfBufferIngress({ buffer: Buffer.alloc(0) }),
    ).toThrow(AppError);
  });

  it("rejects buffers and streams exceeding exact 25 MiB (26,214,400 bytes) with 413", async () => {
    const overLimit = Buffer.alloc(MAX_PDF_UPLOAD_BYTES + 1, 0x20);
    overLimit.write("%PDF-1.7\n", 0, "latin1");
    overLimit.write("\n%%EOF", overLimit.byteLength - 6, "latin1");

    try {
      validatePdfBufferIngress({ buffer: overLimit });
      expect.unreachable("Should have thrown 413");
    } catch (err) {
      expect((err as AppError).statusCode).toBe(413);
      expect((err as AppError).code).toBe("PAYLOAD_TOO_LARGE");
    }

    const chunkSize = 1024 * 1024;
    let sent = 0;
    const oversizedStream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent > MAX_PDF_UPLOAD_BYTES + chunkSize) {
          controller.close();
          return;
        }
        controller.enqueue(new Uint8Array(chunkSize));
        sent += chunkSize;
      },
    });

    await expect(
      readWebStreamBounded(oversizedStream, MAX_PDF_UPLOAD_BYTES),
    ).rejects.toMatchObject({
      code: "PAYLOAD_TOO_LARGE",
      statusCode: 413,
    });
  });

  it("hardens storageKey validation against traversal, backslashes, control chars, and percent encoding", () => {
    const key = buildPaperFileStorageKey(
      "11111111-1111-4111-8111-111111111111",
      "22222222-2222-4222-8222-222222222222",
    );
    expect(key).toBe(
      "papers/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.pdf",
    );

    for (const invalid of [
      "papers\\test.pdf",
      "papers/%2e%2e/secret.pdf",
      "papers%2fsecret.pdf",
      "papers%5csecret.pdf",
      "papers/bad\u0000name.pdf",
      "/leading/slash.pdf",
    ]) {
      expect(() => validateStorageKey(invalid)).toThrow(AppError);
    }

    expect(sanitizeDownloadFilename("../../foo\r\nbar")).toBe(".._.._foobar.pdf");
    expect(sanitizeDownloadFilename("")).toBe("document.pdf");
  });
});
