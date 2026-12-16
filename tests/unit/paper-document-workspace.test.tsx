import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../messages/en.json";
import idMessages from "../../messages/id.json";
import { PaperDocumentWorkspace } from "@/components/papers/paper-document-workspace";
import { PdfReaderPanel } from "@/components/papers/pdf-reader-panel";
import type { PublicPaperFileDto } from "@/lib/research/files/paper-file.service";

const mockGetDocument = vi.fn();
const mockWorkerOptions = { workerSrc: "" };

vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: mockWorkerOptions,
  getDocument: (params: unknown) => mockGetDocument(params),
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({
    href,
    children,
    prefetch,
    ...rest
  }: AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
    prefetch?: boolean;
    children: ReactNode;
  }) => (
    <a
      href={href}
      data-prefetch={prefetch === undefined ? "default" : String(prefetch)}
      {...rest}
    >
      {children}
    </a>
  ),
}));

function makeFileDto(overrides: Partial<PublicPaperFileDto> = {}): PublicPaperFileDto {
  return {
    id: "file-1",
    paperId: "paper-1",
    originalFilename: "study-paper.pdf",
    mimeType: "application/pdf",
    fileSize: 245_760,
    checksumSha256: "abc123",
    accessType: "OPEN_ACCESS",
    license: "CC-BY-4.0",
    sourceProvider: "OPENALEX",
    sourceUrl: "https://example.org/study.pdf",
    scanStatus: "CLEAN",
    scanError: null,
    scannedAt: "2026-12-16T00:00:30.000Z",
    extractionStatus: "COMPLETED",
    extractionMethod: "TEXT_LAYER",
    extractionError: null,
    extractedAt: "2026-12-16T00:01:00.000Z",
    isOwner: false,
    ready: true,
    createdAt: "2026-12-16T00:00:00.000Z",
    extractionSummary: {
      pageCount: 4,
      textLayerPages: 4,
      ocrPages: 0,
      emptyPages: 0,
      failedPages: 0,
      pendingOcrPages: 0,
      lowConfidencePages: 0,
      avgOcrConfidence: null,
      usableCharsTotal: 3200,
    },
    chunkSummary: {
      status: "COMPLETED",
      chunkCount: 6,
      totalChunkChars: 3100,
      chunkerVersion: "v1",
      partialCoverage: false,
      chunkedAt: "2026-12-16T00:02:00.000Z",
      chunkError: null,
    },
    ...overrides,
  };
}

function makeMockPdfDoc(numPages = 3) {
  return {
    numPages,
    cleanup: vi.fn().mockResolvedValue(undefined),
    destroy: vi.fn().mockResolvedValue(undefined),
    getPage: vi.fn().mockResolvedValue({
      getViewport: ({ scale }: { scale: number }) => ({
        width: 600 * scale,
        height: 800 * scale,
      }),
      render: () => ({
        promise: Promise.resolve(),
        cancel: vi.fn(),
      }),
    }),
  };
}

function renderWithIntl(ui: ReactNode, locale: "id" | "en" = "en") {
  return render(
    <NextIntlClientProvider
      locale={locale}
      messages={locale === "id" ? idMessages : enMessages}
    >
      {ui}
    </NextIntlClientProvider>,
  );
}

describe("PaperDocumentWorkspace & PdfReaderPanel", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockWorkerOptions.workerSrc = "";
    mockGetDocument.mockReset();

    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };

    HTMLCanvasElement.prototype.getContext = vi.fn().mockReturnValue({
      clearRect: vi.fn(),
    }) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it("renders guest sign-in CTA and hides upload form & OA acquisition button when unauthenticated", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/files")) {
        return new Response(
          JSON.stringify({ success: true, data: { files: [] } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/chunks")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              items: [],
              pagination: { page: 1, perPage: 10, totalCount: 0, hasNextPage: false },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderWithIntl(
      <PaperDocumentWorkspace
        paperId="paper-1"
        isSignedIn={false}
        externalFallbackUrl="https://example.org/paper/1"
      />,
      "id",
    );

    expect(screen.getByTestId("workspace-guest-signin-cta")).toBeInTheDocument();
    expect(screen.queryByTestId("workspace-upload-form")).not.toBeInTheDocument();
    expect(screen.queryByTestId("workspace-acquire-oa-button")).not.toBeInTheDocument();
    expect(screen.getByTestId("workspace-external-source-cta")).toHaveAttribute(
      "href",
      "https://example.org/paper/1",
    );

    await waitFor(() => {
      expect(screen.getByTestId("workspace-files-empty")).toBeInTheDocument();
    });
  });

  it("enforces file selection, 25 MiB guard, and rights attestation before posting upload FormData", async () => {
    const pendingFile = makeFileDto({
      id: "file-pending",
      originalFilename: "my-upload.pdf",
      accessType: "USER_UPLOAD",
      scanStatus: "PENDING",
      extractionStatus: "PENDING",
      ready: false,
      isOwner: true,
      extractionSummary: null,
      chunkSummary: null,
    });

    let filesState: PublicPaperFileDto[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/files") && (!init?.method || init.method === "GET")) {
        return new Response(
          JSON.stringify({ success: true, data: { files: filesState } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/files/upload") && init?.method === "POST") {
        const body = init.body as FormData;
        expect(body.get("rightsAttested")).toBe("true");
        expect(body.get("file")).toBeInstanceOf(File);
        filesState = [pendingFile];
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              queued: true,
              alreadyInFlight: false,
              fileId: "file-pending",
              scanStatus: "PENDING",
            },
          }),
          { status: 202, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/chunks")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              items: [],
              pagination: { page: 1, perPage: 10, totalCount: 0, hasNextPage: false },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderWithIntl(<PaperDocumentWorkspace paperId="paper-1" isSignedIn={true} />, "en");

    await waitFor(() => {
      expect(screen.getByTestId("workspace-files-empty")).toBeInTheDocument();
    });

    // Reject oversized file (> 25 MiB) without hitting upload endpoint
    const fileInput = screen.getByTestId("workspace-upload-file-input") as HTMLInputElement;
    const oversizedFile = new File(["pdf"], "huge.pdf", { type: "application/pdf" });
    Object.defineProperty(oversizedFile, "size", { value: 26 * 1024 * 1024 });
    fireEvent.change(fileInput, { target: { files: [oversizedFile] } });
    fireEvent.submit(screen.getByTestId("workspace-upload-form"));

    expect(screen.getByTestId("workspace-feedback-banner")).toHaveTextContent(
      /25 MiB/i,
    );
    expect(fetchMock).not.toHaveBeenCalledWith(
      expect.stringContaining("/files/upload"),
      expect.anything(),
    );

    // Valid file without rights attestation is rejected client-side
    const validFile = new File(["%PDF-1.4"], "valid.pdf", { type: "application/pdf" });
    fireEvent.change(fileInput, { target: { files: [validFile] } });
    fireEvent.submit(screen.getByTestId("workspace-upload-form"));

    expect(screen.getByTestId("workspace-feedback-banner")).toHaveTextContent(
      /lawful rights/i,
    );

    // Check attestation and submit
    fireEvent.click(screen.getByTestId("workspace-upload-rights-checkbox"));
    fireEvent.submit(screen.getByTestId("workspace-upload-form"));

    await waitFor(() => {
      expect(screen.getByTestId("paper-file-scan-badge-file-pending")).toHaveTextContent(
        "Security Scanning",
      );
    });
    expect(
      screen.getByTestId("paper-file-scan-pending-hint-file-pending"),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("paper-file-open-reader-file-pending"),
    ).not.toBeInTheDocument();
  });

  it("renders CLEAN PDF via PdfReaderPanel with local worker, withCredentials: false, and 422 fallback banner on OA block", async () => {
    const cleanFile = makeFileDto({
      id: "file-clean",
      originalFilename: "open-access.pdf",
      isOwner: true,
    });

    const mockDoc = makeMockPdfDoc(2);
    mockGetDocument.mockReturnValue({
      promise: Promise.resolve(mockDoc),
      destroy: vi.fn().mockResolvedValue(undefined),
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/files") && (!init?.method || init.method === "GET")) {
        return new Response(
          JSON.stringify({ success: true, data: { files: [cleanFile] } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/files/file-clean/access")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              accessUrl: "http://127.0.0.1:9000/uploads/signed-test-url",
              expiresInSeconds: 120,
              filename: "open-access.pdf",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/files/acquire") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            success: false,
            error: {
              code: "LICENSE_NOT_PERMITTED",
              message: "External license does not allow local storage.",
              details: [{ fallbackUrl: "https://publisher.example/article" }],
            },
          }),
          { status: 422, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/chunks")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              items: [
                {
                  id: "chunk-1",
                  paperId: "paper-1",
                  paperFileId: "file-clean",
                  chunkIndex: 0,
                  content: "Evidence text on page 2.",
                  tokenCount: 12,
                  pageNumber: 2,
                  startPage: 2,
                  endPage: 2,
                  section: "Methods",
                  headingFull: "Methods",
                  blockType: "paragraph",
                  partialExtractionCoverage: false,
                  sourcePagesSummary: [
                    { pageNumber: 2, method: "TEXT_LAYER", ocrConfidence: null },
                  ],
                },
              ],
              pagination: { page: 1, perPage: 10, totalCount: 1, hasNextPage: false },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderWithIntl(<PaperDocumentWorkspace paperId="paper-1" isSignedIn={true} />, "en");

    // PdfReaderPanel auto-selects the ready file and renders canvas
    await waitFor(() => {
      expect(screen.getByTestId("pdf-reader-canvas")).toBeInTheDocument();
    });
    expect(mockWorkerOptions.workerSrc).toBe("/pdf/pdf.worker.min.mjs");
    expect(mockGetDocument).toHaveBeenCalledWith({
      url: "http://127.0.0.1:9000/uploads/signed-test-url",
      withCredentials: false,
    });
    expect(screen.getByTestId("pdf-reader-page-indicator")).toHaveTextContent(
      "Page 1 of 2",
    );

    // Click Acquire OA -> displays 422 error + fallback URL
    fireEvent.click(screen.getByTestId("workspace-acquire-oa-button"));
    await waitFor(() => {
      expect(screen.getByTestId("workspace-feedback-banner")).toHaveTextContent(
        "External license does not allow local storage.",
      );
    });
  });

  it("refreshes short-lived signed accessUrl before 120s expiry and shows authorization error on 403", async () => {
    vi.useFakeTimers();

    const mockDoc = makeMockPdfDoc(1);
    mockGetDocument.mockReturnValue({
      promise: Promise.resolve(mockDoc),
      destroy: vi.fn().mockResolvedValue(undefined),
    });

    let accessCount = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/access?disposition=inline")) {
        accessCount += 1;
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              accessUrl: `http://127.0.0.1:9000/uploads/signed-${accessCount}`,
              expiresInSeconds: 120,
              filename: "private.pdf",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderWithIntl(
      <PdfReaderPanel
        paperId="paper-1"
        fileId="file-private"
        filename="private.pdf"
      />,
      "en",
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(accessCount).toBe(1);

    // Advance 90s (75% of 120s TTL) -> triggers proactive refresh
    await act(async () => {
      vi.advanceTimersByTime(90_000);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(accessCount).toBe(2);

    vi.useRealTimers();
    cleanup();

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            success: false,
            error: { code: "FORBIDDEN", message: "Forbidden" },
          }),
          { status: 403, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    renderWithIntl(
      <PdfReaderPanel
        paperId="paper-1"
        fileId="file-other-owner"
        filename="other.pdf"
      />,
      "en",
    );

    await waitFor(() => {
      expect(screen.getByTestId("pdf-reader-error")).toHaveTextContent(
        /not authorized/i,
      );
    });
  });
});
