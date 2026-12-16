"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  DownloadCloud,
  ExternalLink,
  FileText,
  Layers,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PaperChunksPanel } from "@/components/papers/paper-chunks-panel";
import type { PdfReaderPanelProps } from "@/components/papers/pdf-reader-panel";
import type { PublicPaperFileDto } from "@/lib/research/files/paper-file.service";

const PdfReaderPanel = dynamic<PdfReaderPanelProps>(
  () => import("@/components/papers/pdf-reader-panel").then((mod) => mod.PdfReaderPanel),
  {
    ssr: false,
    loading: () => (
      <div
        className="flex min-h-[260px] items-center justify-center rounded-xl border border-border bg-muted/40 p-6 text-sm text-muted-foreground"
        data-testid="pdf-reader-loading-fallback"
      >
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        <span>Loading PDF Reader...</span>
      </div>
    ),
  },
);

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const POLL_INTERVAL_MS = 4000;

interface ApiEnvelope<T> {
  success?: boolean;
  data?: T;
  error?: {
    code?: string;
    message?: string;
    details?: Array<{
      fallbackUrl?: string | null;
      field?: string;
      message?: string;
    }>;
  };
}

export interface PaperDocumentWorkspaceProps {
  paperId: string;
  isSignedIn: boolean;
  externalFallbackUrl?: string | null;
}

function formatFileSize(sizeBytes: number | null): string | null {
  if (sizeBytes === null || !Number.isFinite(sizeBytes)) {
    return null;
  }

  if (sizeBytes < 1024) {
    return `${sizeBytes} B`;
  }
  if (sizeBytes < 1024 * 1024) {
    return `${(sizeBytes / 1024).toFixed(1)} KB`;
  }
  return `${(sizeBytes / (1024 * 1024)).toFixed(2)} MB`;
}

function scanBadgeVariant(
  status: PublicPaperFileDto["scanStatus"],
): "verified" | "warning" | "destructive" {
  switch (status) {
    case "CLEAN":
      return "verified";
    case "REJECTED":
      return "destructive";
    default:
      return "warning";
  }
}

function isFileInFlight(file: PublicPaperFileDto): boolean {
  if (file.scanStatus === "PENDING") {
    return true;
  }
  if (file.extractionStatus === "PROCESSING") {
    return true;
  }
  if (file.scanStatus === "CLEAN" && file.extractionStatus === "PENDING") {
    return true;
  }
  if (file.chunkSummary?.status === "PROCESSING") {
    return true;
  }
  return false;
}

export function PaperDocumentWorkspace({
  paperId,
  isSignedIn,
  externalFallbackUrl = null,
}: PaperDocumentWorkspaceProps) {
  const t = useTranslations("paperWorkspace");

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const [files, setFiles] = useState<PublicPaperFileDto[]>([]);
  const [isLoadingFiles, setIsLoadingFiles] = useState(true);
  const [filesError, setFilesError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<"reader" | "chunks">("reader");
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);
  const [readerInitialPage, setReaderInitialPage] = useState(1);
  const [chunksCount, setChunksCount] = useState(0);
  const [chunksRefreshSignal, setChunksRefreshSignal] = useState(0);

  const [selectedUploadFile, setSelectedUploadFile] = useState<File | null>(null);
  const [rightsAttested, setRightsAttested] = useState(false);
  const [isUploading, setIsUploading] = useState(false);

  const [isAcquiringOa, setIsAcquiringOa] = useState(false);
  const [extractingFileId, setExtractingFileId] = useState<string | null>(null);
  const [chunkingFileId, setChunkingFileId] = useState<string | null>(null);
  const [deletingFileId, setDeletingFileId] = useState<string | null>(null);

  const [feedbackBanner, setFeedbackBanner] = useState<{
    kind: "success" | "error";
    message: string;
    fallbackUrl?: string | null;
  } | null>(null);

  const loadFiles = useCallback(async () => {
    setFilesError(null);
    try {
      const response = await fetch(`/api/v1/papers/${encodeURIComponent(paperId)}/files`, {
        method: "GET",
        cache: "no-store",
      });
      const payload = (await response.json()) as ApiEnvelope<{
        files: PublicPaperFileDto[];
      }>;

      if (!response.ok || !payload.success || !payload.data) {
        setFilesError(payload.error?.message ?? t("files.loadError"));
        setIsLoadingFiles(false);
        return;
      }

      const nextFiles = payload.data.files;
      setFiles(nextFiles);
      setIsLoadingFiles(false);

      setSelectedFileId((previousId) => {
        if (
          previousId &&
          nextFiles.some((item) => item.id === previousId && item.ready)
        ) {
          return previousId;
        }
        const firstReady = nextFiles.find((item) => item.ready);
        return firstReady?.id ?? null;
      });
    } catch {
      setFilesError(t("files.loadError"));
      setIsLoadingFiles(false);
    }
  }, [paperId, t]);

  useEffect(() => {
    void loadFiles();
  }, [loadFiles]);

  const hasInFlightFile = useMemo(
    () => files.some((item) => isFileInFlight(item)),
    [files],
  );

  useEffect(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }

    if (!hasInFlightFile) {
      return;
    }

    pollTimerRef.current = window.setInterval(() => {
      void loadFiles();
      setChunksRefreshSignal((value) => value + 1);
    }, POLL_INTERVAL_MS);

    return () => {
      if (pollTimerRef.current !== null) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [hasInFlightFile, loadFiles]);

  const selectedFile = useMemo(
    () => files.find((item) => item.id === selectedFileId) ?? null,
    [files, selectedFileId],
  );

  const canOpenAnyReader = useMemo(
    () => files.some((item) => item.ready),
    [files],
  );

  const handleAcquireOa = async () => {
    setFeedbackBanner(null);
    setIsAcquiringOa(true);

    try {
      const response = await fetch(
        `/api/v1/papers/${encodeURIComponent(paperId)}/files/acquire`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        },
      );

      const payload = (await response.json()) as ApiEnvelope<{
        status: string;
        fileId?: string;
        fallbackUrl?: string | null;
      }>;

      if (!response.ok || !payload.success || !payload.data) {
        const fallbackFromDetails =
          payload.error?.details?.[0]?.fallbackUrl ?? externalFallbackUrl;
        setFeedbackBanner({
          kind: "error",
          message: payload.error?.message ?? t("files.loadError"),
          fallbackUrl: fallbackFromDetails,
        });
        return;
      }

      setFeedbackBanner({
        kind: "success",
        message:
          payload.data.status === "READY"
            ? t("feedback.acquireReady")
            : t("feedback.acquireQueued"),
      });
      await loadFiles();
    } catch {
      setFeedbackBanner({
        kind: "error",
        message: t("files.loadError"),
      });
    } finally {
      setIsAcquiringOa(false);
    }
  };

  const handleUploadSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedbackBanner(null);

    if (!selectedUploadFile) {
      setFeedbackBanner({
        kind: "error",
        message: t("upload.fileRequired"),
      });
      return;
    }

    if (selectedUploadFile.size > MAX_UPLOAD_BYTES) {
      setFeedbackBanner({
        kind: "error",
        message: t("upload.fileTooLarge"),
      });
      return;
    }

    if (!rightsAttested) {
      setFeedbackBanner({
        kind: "error",
        message: t("upload.rightsRequired"),
      });
      return;
    }

    setIsUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", selectedUploadFile);
      formData.append("rightsAttested", "true");

      const response = await fetch(
        `/api/v1/papers/${encodeURIComponent(paperId)}/files/upload`,
        {
          method: "POST",
          body: formData,
        },
      );

      const payload = (await response.json()) as ApiEnvelope<{
        queued?: boolean;
        alreadyInFlight?: boolean;
        fileId?: string;
      }>;

      if (!response.ok || !payload.success) {
        setFeedbackBanner({
          kind: "error",
          message: payload.error?.message ?? t("files.loadError"),
        });
        return;
      }

      setFeedbackBanner({
        kind: "success",
        message: t("feedback.uploadQueued"),
      });
      setSelectedUploadFile(null);
      setRightsAttested(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      await loadFiles();
    } catch {
      setFeedbackBanner({
        kind: "error",
        message: t("files.loadError"),
      });
    } finally {
      setIsUploading(false);
    }
  };

  const handleTriggerExtract = async (
    fileId: string,
    retryMode: "FAILED_ONLY" | "FULL",
  ) => {
    setFeedbackBanner(null);
    setExtractingFileId(fileId);
    try {
      const response = await fetch(
        `/api/v1/papers/${encodeURIComponent(paperId)}/files/${encodeURIComponent(fileId)}/extract`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ retryMode }),
        },
      );
      const payload = (await response.json()) as ApiEnvelope<{ status?: string }>;

      if (!response.ok || !payload.success) {
        setFeedbackBanner({
          kind: "error",
          message: payload.error?.message ?? t("files.loadError"),
        });
        return;
      }

      setFeedbackBanner({
        kind: "success",
        message: t("feedback.extractQueued"),
      });
      await loadFiles();
    } catch {
      setFeedbackBanner({
        kind: "error",
        message: t("files.loadError"),
      });
    } finally {
      setExtractingFileId(null);
    }
  };

  const handleTriggerChunk = async (fileId: string, forceRechunk: boolean) => {
    setFeedbackBanner(null);
    setChunkingFileId(fileId);
    try {
      const response = await fetch(
        `/api/v1/papers/${encodeURIComponent(paperId)}/files/${encodeURIComponent(fileId)}/chunk`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ forceRechunk }),
        },
      );
      const payload = (await response.json()) as ApiEnvelope<{ status?: string }>;

      if (!response.ok || !payload.success) {
        setFeedbackBanner({
          kind: "error",
          message: payload.error?.message ?? t("files.loadError"),
        });
        return;
      }

      setFeedbackBanner({
        kind: "success",
        message: t("feedback.chunkQueued"),
      });
      await loadFiles();
      setChunksRefreshSignal((value) => value + 1);
    } catch {
      setFeedbackBanner({
        kind: "error",
        message: t("files.loadError"),
      });
    } finally {
      setChunkingFileId(null);
    }
  };

  const handleDeleteFile = async (fileId: string) => {
    setFeedbackBanner(null);
    setDeletingFileId(fileId);
    try {
      const response = await fetch(
        `/api/v1/papers/${encodeURIComponent(paperId)}/files/${encodeURIComponent(fileId)}`,
        {
          method: "DELETE",
        },
      );
      const payload = (await response.json()) as ApiEnvelope<{ deleted?: boolean }>;

      if (!response.ok || !payload.success) {
        setFeedbackBanner({
          kind: "error",
          message: payload.error?.message ?? t("files.loadError"),
        });
        return;
      }

      if (selectedFileId === fileId) {
        setSelectedFileId(null);
      }

      setFeedbackBanner({
        kind: "success",
        message: t("feedback.deletedSuccess"),
      });
      await loadFiles();
      setChunksRefreshSignal((value) => value + 1);
    } catch {
      setFeedbackBanner({
        kind: "error",
        message: t("files.loadError"),
      });
    } finally {
      setDeletingFileId(null);
    }
  };

  const handleOpenPageInReader = (fileId: string, pageNumber: number) => {
    const targetFile = files.find((item) => item.id === fileId && item.ready);
    if (!targetFile) {
      return;
    }
    setSelectedFileId(targetFile.id);
    setReaderInitialPage(pageNumber);
    setActiveTab("reader");
  };

  return (
    <section
      className="space-y-6 border-t border-border pt-8"
      data-testid="paper-document-workspace"
      aria-labelledby="paper-document-workspace-heading"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <h2
            id="paper-document-workspace-heading"
            className="text-xl font-semibold tracking-tight text-foreground"
          >
            {t("heading")}
          </h2>
          <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">
            {t("subtitle")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {externalFallbackUrl ? (
            <Button variant="outline" size="sm" asChild>
              <a
                href={externalFallbackUrl}
                target="_blank"
                rel="noopener noreferrer nofollow"
                data-testid="workspace-external-source-cta"
              >
                <ExternalLink className="h-4 w-4" />
                <span>{t("externalSourceCta")}</span>
              </a>
            </Button>
          ) : null}

          {isSignedIn ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void handleAcquireOa()}
              disabled={isAcquiringOa}
              data-testid="workspace-acquire-oa-button"
            >
              {isAcquiringOa ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <DownloadCloud className="h-4 w-4" />
              )}
              <span>{isAcquiringOa ? t("acquiringOa") : t("acquireOaButton")}</span>
            </Button>
          ) : null}

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              void loadFiles();
              setChunksRefreshSignal((value) => value + 1);
            }}
            data-testid="workspace-refresh-files"
          >
            <RefreshCw className="h-4 w-4" />
            <span>{t("refreshFiles")}</span>
          </Button>
        </div>
      </div>

      {feedbackBanner ? (
        <div
          role={feedbackBanner.kind === "error" ? "alert" : "status"}
          data-testid="workspace-feedback-banner"
          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
            feedbackBanner.kind === "error"
              ? "border-destructive-border bg-destructive-soft text-destructive"
              : "border-success-border bg-success-soft text-success"
          }`}
        >
          <div className="flex items-center gap-2">
            {feedbackBanner.kind === "error" ? (
              <AlertCircle className="h-4 w-4 shrink-0" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            )}
            <span>{feedbackBanner.message}</span>
          </div>
          {feedbackBanner.fallbackUrl ? (
            <a
              href={feedbackBanner.fallbackUrl}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="inline-flex items-center gap-1 font-medium underline underline-offset-4"
            >
              <span>{t("externalSourceCta")}</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          ) : null}
        </div>
      ) : null}

      {!isSignedIn ? (
        <Card className="bg-muted/40" data-testid="workspace-guest-signin-cta">
          <CardContent className="flex flex-wrap items-center justify-between gap-4 py-4">
            <p className="text-sm text-muted-foreground">{t("signInPrompt")}</p>
            <Button size="sm" asChild>
              <Link href="/login">{t("signInAction")}</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card className="bg-surface-elevated" data-testid="workspace-upload-card">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Upload className="h-4 w-4 text-primary" />
              <span>{t("upload.title")}</span>
            </CardTitle>
            <p className="text-sm text-muted-foreground">{t("upload.description")}</p>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={(event) => void handleUploadSubmit(event)}
              className="space-y-4"
              data-testid="workspace-upload-form"
            >
              <div className="space-y-1.5">
                <Label htmlFor={`paper-upload-input-${paperId}`}>
                  {t("upload.fileLabel")}
                </Label>
                <Input
                  ref={fileInputRef}
                  id={`paper-upload-input-${paperId}`}
                  type="file"
                  accept="application/pdf,.pdf"
                  data-testid="workspace-upload-file-input"
                  onChange={(event) => {
                    const nextFile = event.target.files?.[0] ?? null;
                    setSelectedUploadFile(nextFile);
                  }}
                />
              </div>

              <div className="flex items-start gap-2.5">
                <Checkbox
                  id={`paper-upload-rights-${paperId}`}
                  checked={rightsAttested}
                  onCheckedChange={(checked) => setRightsAttested(checked === true)}
                  data-testid="workspace-upload-rights-checkbox"
                />
                <Label
                  htmlFor={`paper-upload-rights-${paperId}`}
                  className="text-sm font-normal leading-snug text-muted-foreground"
                >
                  {t("upload.rightsLabel")}
                </Label>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="submit"
                  size="sm"
                  disabled={isUploading}
                  data-testid="workspace-upload-submit"
                >
                  {isUploading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Upload className="h-4 w-4" />
                  )}
                  <span>{isUploading ? t("upload.uploading") : t("upload.submit")}</span>
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {isLoadingFiles ? (
        <div
          className="flex items-center gap-2 rounded-xl border border-border bg-muted/40 px-4 py-6 text-sm text-muted-foreground"
          data-testid="workspace-files-loading"
        >
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>{t("files.loading")}</span>
        </div>
      ) : filesError ? (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-destructive-border bg-destructive-soft px-4 py-4 text-sm text-destructive"
          data-testid="workspace-files-error"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{filesError}</span>
        </div>
      ) : files.length === 0 ? (
        <div
          className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-6 text-sm text-muted-foreground"
          data-testid="workspace-files-empty"
        >
          {t("files.empty")}
        </div>
      ) : (
        <div className="space-y-3" data-testid="workspace-files-list">
          {files.map((file) => {
            const sizeLabel = formatFileSize(file.fileSize);
            const isSelected = selectedFileId === file.id;
            const canRetryPartialExtract =
              file.scanStatus === "CLEAN" &&
              (file.extractionStatus === "PARTIAL" ||
                file.extractionStatus === "FAILED");
            const canRunInitialExtract =
              file.scanStatus === "CLEAN" &&
              (file.extractionStatus === "PENDING" ||
                file.extractionStatus === "COMPLETED");
            const hasUsableExtraction =
              file.scanStatus === "CLEAN" &&
              (file.extractionStatus === "COMPLETED" ||
                file.extractionStatus === "PARTIAL");

            return (
              <Card
                key={file.id}
                data-testid={`paper-file-row-${file.id}`}
                className={isSelected ? "border-primary/50" : undefined}
              >
                <CardContent className="space-y-3 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <FileText className="h-4 w-4 text-primary" />
                        <span className="font-medium text-foreground">
                          {file.originalFilename}
                        </span>
                        {sizeLabel ? (
                          <span className="text-xs text-fg-tertiary">{sizeLabel}</span>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline">
                          {t(`accessTypes.${file.accessType}`)}
                        </Badge>
                        <Badge
                          variant={scanBadgeVariant(file.scanStatus)}
                          data-testid={`paper-file-scan-badge-${file.id}`}
                        >
                          {file.scanStatus === "CLEAN" ? (
                            <ShieldCheck className="mr-1 h-3 w-3" />
                          ) : (
                            <ShieldAlert className="mr-1 h-3 w-3" />
                          )}
                          <span>{t(`scanStatuses.${file.scanStatus}`)}</span>
                        </Badge>
                        <Badge
                          variant="default"
                          data-testid={`paper-file-extraction-badge-${file.id}`}
                        >
                          {t(`extractionStatuses.${file.extractionStatus}`)}
                        </Badge>
                        {file.chunkSummary ? (
                          <Badge
                            variant="default"
                            data-testid={`paper-file-chunk-badge-${file.id}`}
                          >
                            {t(`chunkStatuses.${file.chunkSummary.status}`)}
                          </Badge>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {file.ready ? (
                        <Button
                          type="button"
                          size="sm"
                          variant={isSelected ? "default" : "outline"}
                          data-testid={`paper-file-open-reader-${file.id}`}
                          onClick={() => {
                            setSelectedFileId(file.id);
                            setReaderInitialPage(1);
                            setActiveTab("reader");
                          }}
                        >
                          <BookOpen className="h-4 w-4" />
                          <span>
                            {isSelected
                              ? t("files.activeReader")
                              : t("files.openReader")}
                          </span>
                        </Button>
                      ) : null}

                      {isSignedIn && canRetryPartialExtract ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={extractingFileId === file.id}
                          data-testid={`paper-file-extract-${file.id}`}
                          onClick={() =>
                            void handleTriggerExtract(
                              file.id,
                              file.extractionStatus === "PARTIAL"
                                ? "FAILED_ONLY"
                                : "FULL",
                            )
                          }
                        >
                          {extractingFileId === file.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <RefreshCw className="h-4 w-4" />
                          )}
                          <span>
                            {file.extractionStatus === "PARTIAL"
                              ? t("files.extractRetryFailed")
                              : t("files.extractRun")}
                          </span>
                        </Button>
                      ) : isSignedIn && canRunInitialExtract ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={extractingFileId === file.id}
                          data-testid={`paper-file-extract-${file.id}`}
                          onClick={() => void handleTriggerExtract(file.id, "FULL")}
                        >
                          {extractingFileId === file.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <RefreshCw className="h-4 w-4" />
                          )}
                          <span>{t("files.extractRun")}</span>
                        </Button>
                      ) : null}

                      {isSignedIn && hasUsableExtraction ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={chunkingFileId === file.id}
                          data-testid={`paper-file-chunk-${file.id}`}
                          onClick={() =>
                            void handleTriggerChunk(
                              file.id,
                              file.chunkSummary?.status === "COMPLETED",
                            )
                          }
                        >
                          {chunkingFileId === file.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Layers className="h-4 w-4" />
                          )}
                          <span>{t("files.chunkRun")}</span>
                        </Button>
                      ) : null}

                      {file.isOwner ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={deletingFileId === file.id}
                          data-testid={`paper-file-delete-${file.id}`}
                          onClick={() => void handleDeleteFile(file.id)}
                        >
                          {deletingFileId === file.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Trash2 className="h-4 w-4 text-destructive" />
                          )}
                          <span>
                            {deletingFileId === file.id
                              ? t("files.deletingFile")
                              : t("files.deleteFile")}
                          </span>
                        </Button>
                      ) : null}
                    </div>
                  </div>

                  {file.scanStatus === "PENDING" ? (
                    <p
                      className="text-xs text-muted-foreground"
                      data-testid={`paper-file-scan-pending-hint-${file.id}`}
                    >
                      {t("files.scanPendingHint")}
                    </p>
                  ) : file.scanStatus === "REJECTED" ? (
                    <p
                      className="text-xs text-destructive"
                      data-testid={`paper-file-scan-rejected-hint-${file.id}`}
                    >
                      {t("files.scanRejectedHint")}
                    </p>
                  ) : null}

                  {file.extractionSummary || file.chunkSummary ? (
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-tertiary">
                      {file.extractionSummary ? (
                        <span>
                          {t("files.extractionMetrics", {
                            pages: file.extractionSummary.pageCount ?? 0,
                            textLayer: file.extractionSummary.textLayerPages,
                            ocr: file.extractionSummary.ocrPages,
                            chars: file.extractionSummary.usableCharsTotal,
                          })}
                        </span>
                      ) : null}
                      {file.chunkSummary ? (
                        <span>
                          {t("files.chunkMetrics", {
                            count: file.chunkSummary.chunkCount,
                            chars: file.chunkSummary.totalChunkChars,
                          })}
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Tabs
        value={activeTab}
        onValueChange={(value) =>
          setActiveTab(value === "chunks" ? "chunks" : "reader")
        }
      >
        <TabsList>
          <TabsTrigger value="reader" data-testid="workspace-tab-reader">
            {t("tabs.reader")}
          </TabsTrigger>
          <TabsTrigger value="chunks" data-testid="workspace-tab-chunks">
            {t("tabs.chunks", { count: chunksCount })}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="reader">
          {selectedFile && selectedFile.ready ? (
            <PdfReaderPanel
              key={`${selectedFile.id}:${readerInitialPage}`}
              paperId={paperId}
              fileId={selectedFile.id}
              filename={selectedFile.originalFilename}
              initialPage={readerInitialPage}
              externalFallbackUrl={externalFallbackUrl}
            />
          ) : (
            <div
              className="rounded-xl border border-dashed border-border bg-muted/30 px-4 py-8 text-center text-sm text-muted-foreground"
              data-testid="pdf-reader-select-prompt"
            >
              {t("reader.selectPrompt")}
            </div>
          )}
        </TabsContent>

        <TabsContent value="chunks">
          <PaperChunksPanel
            paperId={paperId}
            selectedFileId={selectedFileId}
            canOpenReader={canOpenAnyReader}
            refreshSignal={chunksRefreshSignal}
            onOpenPageInReader={handleOpenPageInReader}
            onTotalCountChange={setChunksCount}
          />
        </TabsContent>
      </Tabs>
    </section>
  );
}
