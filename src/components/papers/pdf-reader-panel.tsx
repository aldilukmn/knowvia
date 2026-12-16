"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useTranslations } from "next-intl";
import type {
  PDFDocumentLoadingTask,
  PDFDocumentProxy,
  RenderTask,
} from "pdfjs-dist/types/src/display/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export interface PdfReaderPanelProps {
  paperId: string;
  fileId: string;
  filename: string;
  initialPage?: number;
  externalFallbackUrl?: string | null;
}

interface SignedAccessResponse {
  success?: boolean;
  data?: {
    accessUrl: string;
    expiresInSeconds: number;
    filename: string;
  };
  error?: {
    code?: string;
    message?: string;
  };
}

const ZOOM_STEPS = [0.75, 1, 1.25, 1.5, 1.75] as const;

export function PdfReaderPanel({
  paperId,
  fileId,
  filename,
  initialPage = 1,
  externalFallbackUrl = null,
}: PdfReaderPanelProps) {
  const t = useTranslations("paperWorkspace.reader");

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadingTaskRef = useRef<PDFDocumentLoadingTask | null>(null);
  const pdfDocRef = useRef<PDFDocumentProxy | null>(null);
  const renderTaskRef = useRef<RenderTask | null>(null);
  const refreshTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(Math.max(1, initialPage));
  const [zoomIndex, setZoomIndex] = useState(1); // 100%
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshingUrl, setIsRefreshingUrl] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const clearScheduledRefresh = useCallback(() => {
    if (refreshTimerRef.current !== null && typeof window !== "undefined") {
      window.clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = null;
    }
  }, []);

  const destroyCurrentDocument = useCallback(async () => {
    if (renderTaskRef.current) {
      try {
        renderTaskRef.current.cancel();
      } catch {
        // Ignore cancelled task cleanup errors
      }
      renderTaskRef.current = null;
    }
    if (pdfDocRef.current) {
      const existing = pdfDocRef.current;
      pdfDocRef.current = null;
      await existing.cleanup().catch(() => undefined);
    }
    if (loadingTaskRef.current) {
      const existingTask = loadingTaskRef.current;
      loadingTaskRef.current = null;
      await existingTask.destroy().catch(() => undefined);
    }
  }, []);

  const fetchSignedAccessUrl = useCallback(
    async (
      disposition: "inline" | "attachment",
      signal?: AbortSignal,
    ): Promise<{ accessUrl: string; expiresInSeconds: number }> => {
      const res = await fetch(
        `/api/v1/papers/${encodeURIComponent(paperId)}/files/${encodeURIComponent(fileId)}/access?disposition=${disposition}`,
        {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          signal,
        },
      );
      const payload = (await res.json().catch(() => null)) as SignedAccessResponse | null;
      if (!res.ok || !payload?.success || !payload.data?.accessUrl) {
        if (res.status === 401 || res.status === 403) {
          throw new Error(t("unauthorizedError"));
        }
        if (res.status === 409) {
          throw new Error(t("scanPendingDenied"));
        }
        throw new Error(payload?.error?.message ?? t("unavailableError"));
      }
      return {
        accessUrl: payload.data.accessUrl,
        expiresInSeconds: payload.data.expiresInSeconds,
      };
    },
    [fileId, paperId, t],
  );

  // Sync external "Open p. N in Reader" triggers
  useEffect(() => {
    if (initialPage >= 1) {
      setCurrentPage((prev) =>
        numPages > 0 ? Math.min(numPages, initialPage) : initialPage || prev,
      );
    }
  }, [initialPage, numPages]);

  const scheduleUrlRefresh = useCallback(
    (expiresInSeconds: number) => {
      clearScheduledRefresh();
      if (typeof window === "undefined") {
        return;
      }
      // Proactively trigger reload with fresh short-lived 120s URL before expiry (~75% of TTL, min 15s)
      const refreshAfterMs = Math.max(
        15_000,
        Math.floor(expiresInSeconds * 0.75 * 1000),
      );
      refreshTimerRef.current = window.setTimeout(() => {
        if (!mountedRef.current) {
          return;
        }
        setIsRefreshingUrl(true);
        setReloadNonce((n) => n + 1);
      }, refreshAfterMs);
    },
    [clearScheduledRefresh],
  );

  // Load PDF document whenever file changes or reload requested
  useEffect(() => {
    mountedRef.current = true;
    const controller = new AbortController();
    let cancelled = false;

    async function loadPdf() {
      setIsLoading(true);
      setErrorMessage(null);
      await destroyCurrentDocument();

      try {
        const { accessUrl, expiresInSeconds } = await fetchSignedAccessUrl(
          "inline",
          controller.signal,
        );
        if (cancelled) {
          return;
        }

        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf/pdf.worker.min.mjs";

        const loadingTask = pdfjs.getDocument({
          url: accessUrl,
          withCredentials: false,
        });
        loadingTaskRef.current = loadingTask;

        const doc = await loadingTask.promise;
        if (cancelled) {
          await doc.cleanup().catch(() => undefined);
          await loadingTask.destroy().catch(() => undefined);
          return;
        }

        pdfDocRef.current = doc;
        setNumPages(doc.numPages);
        setCurrentPage((prev) => Math.min(Math.max(1, prev), doc.numPages));
        scheduleUrlRefresh(expiresInSeconds);
      } catch (err) {
        if (cancelled || (err instanceof DOMException && err.name === "AbortError")) {
          return;
        }
        setErrorMessage(
          err instanceof Error ? err.message : t("unavailableError"),
        );
      } finally {
        if (!cancelled) {
          setIsLoading(false);
          setIsRefreshingUrl(false);
        }
      }
    }

    void loadPdf();

    return () => {
      cancelled = true;
      mountedRef.current = false;
      controller.abort();
      clearScheduledRefresh();
      void destroyCurrentDocument();
    };
  }, [
    clearScheduledRefresh,
    destroyCurrentDocument,
    fetchSignedAccessUrl,
    fileId,
    paperId,
    reloadNonce,
    scheduleUrlRefresh,
    t,
  ]);

  // Render active page onto canvas cleanly
  useEffect(() => {
    const doc = pdfDocRef.current;
    const canvas = canvasRef.current;
    if (!doc || !canvas || currentPage < 1 || currentPage > doc.numPages) {
      return;
    }

    let cancelled = false;

    async function renderPage() {
      if (!doc || !canvas) {
        return;
      }
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // Ignore cancellation cleanup
        }
        renderTaskRef.current = null;
      }

      try {
        const page = await doc.getPage(currentPage);
        if (cancelled) {
          return;
        }
        const scale = ZOOM_STEPS[zoomIndex] ?? 1;
        const viewport = page.getViewport({ scale });
        const pixelRatio =
          typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;

        canvas.width = Math.floor(viewport.width * pixelRatio);
        canvas.height = Math.floor(viewport.height * pixelRatio);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const ctx = canvas.getContext("2d");
        if (ctx && pixelRatio !== 1) {
          ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
        }

        const task = page.render({
          canvas,
          viewport,
        });
        renderTaskRef.current = task;
        await task.promise;
      } catch (err) {
        if (
          cancelled ||
          (err instanceof Error && err.name === "RenderingCancelledException")
        ) {
          return;
        }
        setErrorMessage(t("unavailableError"));
      }
    }

    void renderPage();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // Ignore cancellation
        }
      }
    };
  }, [currentPage, numPages, t, zoomIndex]);

  async function handleDownload() {
    try {
      const { accessUrl } = await fetchSignedAccessUrl("attachment");
      window.open(accessUrl, "_blank", "noopener,noreferrer");
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : t("unavailableError"),
      );
    }
  }

  const currentZoomPct = Math.round((ZOOM_STEPS[zoomIndex] ?? 1) * 100);

  return (
    <Card data-testid="pdf-reader-panel" className="bg-surface">
      <CardHeader className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-2">
          <FileText className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          <CardTitle className="truncate text-body-sm font-semibold text-foreground">
            {filename}
          </CardTitle>
          {isRefreshingUrl ? (
            <span className="text-xs text-fg-tertiary">{t("refreshingUrl")}</span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            disabled={isLoading || currentPage <= 1}
            aria-label={t("previousPage")}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </Button>
          <span
            data-testid="pdf-reader-page-indicator"
            className="text-caption tabular-nums text-foreground"
          >
            {numPages > 0
              ? t("pageOf", { page: currentPage, total: numPages })
              : "—"}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              setCurrentPage((p) => (numPages > 0 ? Math.min(numPages, p + 1) : p))
            }
            disabled={isLoading || numPages === 0 || currentPage >= numPages}
            aria-label={t("nextPage")}
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setZoomIndex((z) => Math.max(0, z - 1))}
            disabled={zoomIndex <= 0}
            aria-label={t("zoomOut")}
          >
            <ZoomOut className="h-4 w-4" aria-hidden="true" />
          </Button>
          <span className="min-w-11 text-center text-xs tabular-nums text-muted-foreground">
            {currentZoomPct}%
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              setZoomIndex((z) => Math.min(ZOOM_STEPS.length - 1, z + 1))
            }
            disabled={zoomIndex >= ZOOM_STEPS.length - 1}
            aria-label={t("zoomIn")}
          >
            <ZoomIn className="h-4 w-4" aria-hidden="true" />
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              void handleDownload();
            }}
            data-testid="pdf-reader-download"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>{t("downloadPdf")}</span>
          </Button>

          {externalFallbackUrl ? (
            <Button asChild variant="ghost" size="sm">
              <a
                href={externalFallbackUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <span>{t("openExternalFallback")}</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </Button>
          ) : null}
        </div>
      </CardHeader>

      <CardContent className="p-4">
        {isLoading ? (
          <div
            data-testid="pdf-reader-loading"
            className="flex min-h-[360px] flex-col items-center justify-center gap-2 text-body-sm text-muted-foreground"
          >
            <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden="true" />
            <span>{t("loadingDocument")}</span>
          </div>
        ) : errorMessage ? (
          <div
            role="alert"
            data-testid="pdf-reader-error"
            className="flex min-h-[240px] flex-col items-center justify-center gap-4 rounded-lg border border-destructive-border bg-destructive-soft p-6 text-center"
          >
            <div className="flex items-center gap-2 text-destructive">
              <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
              <p className="text-body-sm font-medium">{errorMessage}</p>
            </div>
            <div className="flex flex-wrap justify-center gap-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setReloadNonce((n) => n + 1)}
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>{t("retryLoad")}</span>
              </Button>
              {externalFallbackUrl ? (
                <Button asChild variant="default" size="sm">
                  <a
                    href={externalFallbackUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <span>{t("openExternalFallback")}</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                </Button>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="overflow-auto rounded-lg border border-border bg-muted/40 p-3">
            <canvas
              ref={canvasRef}
              data-testid="pdf-reader-canvas"
              className="mx-auto block rounded-sm bg-white shadow-[var(--shadow-sm)]"
            />
          </div>
        )}
      </CardContent>
    </Card>
  );
}
