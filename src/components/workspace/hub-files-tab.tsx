"use client";

import { useCallback, useEffect, useState } from "react";
import { ExternalLink, FileText, Loader2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Link } from "@/i18n/navigation";
import type { WorkspaceUploadedFilesResponseDto } from "@/lib/research/workspace/workspace.types";
import { formatBytesToMb, formatWorkspaceDate } from "./workspace-format";

export function HubFilesTab() {
  const t = useTranslations("workspace");
  const loadErrorMessage = t("common.loadError");
  const locale = useLocale();

  const [data, setData] = useState<WorkspaceUploadedFilesResponseDto | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadPage = useCallback(
    async (page: number) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/v1/workspace/files?page=${page}&perPage=20`,
          { method: "GET", cache: "no-store" },
        );
        if (!res.ok) {
          setError(loadErrorMessage);
          return;
        }
        const json = (await res.json()) as {
          success: boolean;
          data?: WorkspaceUploadedFilesResponseDto;
        };
        if (json.success && json.data) {
          setData(json.data);
        }
      } catch {
        setError(loadErrorMessage);
      } finally {
        setLoading(false);
      }
    },
    [loadErrorMessage],
  );

  useEffect(() => {
    void loadPage(1);
  }, [loadPage]);

  const getExtractionLabel = (status: string): string => {
    switch (status) {
      case "COMPLETED":
        return t("filesSection.extractionCompleted");
      case "PROCESSING":
        return t("filesSection.extractionProcessing");
      case "PARTIAL":
        return t("filesSection.extractionPartial");
      case "FAILED":
        return t("filesSection.extractionFailed");
      default:
        return t("filesSection.extractionPending");
    }
  };

  return (
    <div className="space-y-4" data-testid="hub-files-tab">
      <div className="space-y-1">
        <h2 className="text-h3 text-foreground">{t("filesSection.title")}</h2>
        <p className="text-body-sm text-muted-foreground">
          {t("filesSection.description")}
        </p>
        {data ? (
          <p className="text-caption tabular-nums text-fg-tertiary">
            {t("filesSection.quotaUsage", {
              count: data.quota.fileCount,
              maxFiles: data.quota.maxFiles,
              sizeMb: formatBytesToMb(data.quota.totalBytes),
              maxMb: formatBytesToMb(data.quota.maxBytes),
            })}
          </p>
        ) : null}
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-6 text-body-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          <span>{t("common.loading")}</span>
        </div>
      ) : error ? (
        <div
          role="alert"
          className="rounded-lg border border-danger-border bg-danger-soft p-4 text-body-sm text-danger"
        >
          {error}
        </div>
      ) : !data || data.items.length === 0 ? (
        <Card className="bg-surface">
          <CardContent className="py-10 text-center text-body-sm text-muted-foreground">
            <FileText
              className="mx-auto mb-3 h-7 w-7 text-fg-tertiary"
              aria-hidden="true"
            />
            <p data-testid="hub-files-empty">{t("filesSection.empty")}</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3" data-testid="hub-files-list">
          {data.items.map((file) => (
            <Card key={file.id} className="bg-surface">
              <CardContent className="flex flex-wrap items-start justify-between gap-4 p-4">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant={
                        file.scanStatus === "CLEAN" ? "verified" : "outline"
                      }
                    >
                      {file.scanStatus === "CLEAN"
                        ? t("filesSection.statusClean")
                        : t("filesSection.statusPending")}
                    </Badge>
                    <Badge variant="outline">
                      {getExtractionLabel(file.extractionStatus)}
                    </Badge>
                    <span className="text-caption tabular-nums text-fg-tertiary">
                      {formatBytesToMb(file.fileSize)} MB
                    </span>
                  </div>
                  <p className="truncate text-body-sm font-semibold text-foreground">
                    {file.originalFilename}
                  </p>
                  <p className="text-caption text-muted-foreground">
                    {file.paper.title} ·{" "}
                    {formatWorkspaceDate(file.createdAt, locale)}
                  </p>
                </div>

                <Button asChild variant="secondary" size="sm">
                  <Link href={`/papers/${file.paperId}`}>
                    <span>{t("filesSection.openWorkspace")}</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {data && (data.pagination.page > 1 || data.pagination.hasNextPage) ? (
        <div className="flex items-center justify-between pt-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={data.pagination.page <= 1 || loading}
            onClick={() => void loadPage(data.pagination.page - 1)}
          >
            {t("common.previousPage")}
          </Button>
          <span className="text-caption tabular-nums text-muted-foreground">
            {data.pagination.page}
          </span>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={!data.pagination.hasNextPage || loading}
            onClick={() => void loadPage(data.pagination.page + 1)}
          >
            {t("common.nextPage")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
