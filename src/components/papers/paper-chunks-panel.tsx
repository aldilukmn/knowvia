"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { AlertCircle, BookOpenCheck, FileText, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { PublicPaperChunkDto } from "@/lib/research/chunking/paper-chunking.service";

interface PaperChunksResponse {
  success?: boolean;
  data?: {
    items: PublicPaperChunkDto[];
    pagination: {
      page: number;
      perPage: number;
      totalCount: number;
      hasNextPage: boolean;
    };
  };
  error?: {
    code?: string;
    message?: string;
  };
}

interface PaperChunksPanelProps {
  paperId: string;
  selectedFileId?: string | null;
  canOpenReader?: boolean;
  refreshSignal?: number;
  onOpenPageInReader?: (fileId: string, pageNumber: number) => void;
  onTotalCountChange?: (totalCount: number) => void;
}

export function PaperChunksPanel({
  paperId,
  selectedFileId = null,
  canOpenReader = false,
  refreshSignal = 0,
  onOpenPageInReader,
  onTotalCountChange,
}: PaperChunksPanelProps) {
  const t = useTranslations("paperWorkspace.chunks");

  const [sectionFilter, setSectionFilter] = useState("");
  const [pageNumberFilter, setPageNumberFilter] = useState("");
  const [appliedSection, setAppliedSection] = useState("");
  const [appliedPageNumber, setAppliedPageNumber] = useState("");
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<PublicPaperChunkDto[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadChunks = useCallback(
    async (signal?: AbortSignal) => {
      setIsLoading(true);
      setErrorMessage(null);

      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("perPage", "10");
      if (selectedFileId) {
        params.set("fileId", selectedFileId);
      }
      if (appliedSection.trim().length > 0) {
        params.set("section", appliedSection.trim());
      }
      const parsedPageNum = Number.parseInt(appliedPageNumber.trim(), 10);
      if (Number.isInteger(parsedPageNum) && parsedPageNum >= 1) {
        params.set("pageNumber", String(parsedPageNum));
      }

      try {
        const res = await fetch(
          `/api/v1/papers/${encodeURIComponent(paperId)}/chunks?${params.toString()}`,
          {
            method: "GET",
            credentials: "same-origin",
            cache: "no-store",
            signal,
          },
        );
        const payload = (await res.json().catch(() => null)) as PaperChunksResponse | null;
        if (!res.ok || !payload?.success || !payload.data) {
          if (res.status === 401 || res.status === 403) {
            setErrorMessage(t("unauthorized"));
          } else {
            setErrorMessage(payload?.error?.message ?? t("error"));
          }
          setItems([]);
          return;
        }

        setItems(payload.data.items);
        setTotalCount(payload.data.pagination.totalCount);
        setHasNextPage(payload.data.pagination.hasNextPage);
        onTotalCountChange?.(payload.data.pagination.totalCount);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        setErrorMessage(t("error"));
      } finally {
        setIsLoading(false);
      }
    },
    [
      appliedPageNumber,
      appliedSection,
      onTotalCountChange,
      page,
      paperId,
      selectedFileId,
      t,
    ],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadChunks(controller.signal);
    return () => controller.abort();
  }, [loadChunks, refreshSignal]);

  function handleFilterSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setAppliedSection(sectionFilter);
    setAppliedPageNumber(pageNumberFilter);
  }

  function handleResetFilters() {
    setSectionFilter("");
    setPageNumberFilter("");
    setAppliedSection("");
    setAppliedPageNumber("");
    setPage(1);
  }

  return (
    <div data-testid="paper-chunks-panel" className="space-y-4">
      <form
        onSubmit={handleFilterSubmit}
        className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-surface-elevated p-3.5"
      >
        <div className="min-w-[180px] flex-1 space-y-1">
          <Label htmlFor="chunk-section-filter">{t("filterSectionLabel")}</Label>
          <Input
            id="chunk-section-filter"
            value={sectionFilter}
            onChange={(e) => setSectionFilter(e.target.value)}
            placeholder={t("filterSectionPlaceholder")}
          />
        </div>
        <div className="w-28 space-y-1">
          <Label htmlFor="chunk-page-filter">{t("filterPageLabel")}</Label>
          <Input
            id="chunk-page-filter"
            type="number"
            min={1}
            value={pageNumberFilter}
            onChange={(e) => setPageNumberFilter(e.target.value)}
            placeholder={t("filterPagePlaceholder")}
          />
        </div>
        <Button type="submit" size="sm">
          {t("applyFilter")}
        </Button>
        {(appliedSection || appliedPageNumber) && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleResetFilters}
          >
            {t("resetFilter")}
          </Button>
        )}
      </form>

      {isLoading ? (
        <div className="flex items-center gap-2 py-8 text-body-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden="true" />
          <span>{t("loading")}</span>
        </div>
      ) : errorMessage ? (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-destructive-border bg-destructive-soft p-4 text-body-sm text-destructive"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      ) : items.length === 0 ? (
        <Card>
          <CardContent className="flex items-center gap-2.5 p-6 text-body-sm text-muted-foreground">
            <FileText className="h-5 w-5 shrink-0 text-fg-tertiary" aria-hidden="true" />
            <span>{t("empty")}</span>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="space-y-3">
            {items.map((chunk) => {
              const targetPage = chunk.startPage ?? chunk.pageNumber ?? 1;
              return (
                <Card
                  key={chunk.id}
                  data-testid={`paper-chunk-card-${chunk.chunkIndex}`}
                  className="bg-surface-elevated"
                >
                  <CardContent className="space-y-2.5 p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline" className="tabular-nums">
                        {t("chunkLabel", { index: chunk.chunkIndex })}
                      </Badge>
                      {chunk.headingFull || chunk.section ? (
                        <Badge variant="info">
                          {chunk.headingFull ?? chunk.section}
                        </Badge>
                      ) : null}
                      {chunk.startPage &&
                      chunk.endPage &&
                      chunk.startPage !== chunk.endPage ? (
                        <Badge variant="default">
                          {t("pageRangeLabel", {
                            start: chunk.startPage,
                            end: chunk.endPage,
                          })}
                        </Badge>
                      ) : chunk.pageNumber !== null ? (
                        <Badge variant="default">
                          {t("pageLabel", { page: chunk.pageNumber })}
                        </Badge>
                      ) : null}
                      {chunk.blockType ? (
                        <span className="font-mono text-xs text-fg-tertiary">
                          {chunk.blockType}
                        </span>
                      ) : null}
                      {chunk.partialExtractionCoverage ? (
                        <Badge variant="warning">{t("partialCoverage")}</Badge>
                      ) : null}
                      {chunk.sourcePagesSummary.length > 0 ? (
                        <span className="font-mono text-xs text-fg-tertiary">
                          {chunk.sourcePagesSummary
                            .map((sp) =>
                              sp.ocrConfidence !== null
                                ? `p.${sp.pageNumber}:${sp.method}(${Math.round(sp.ocrConfidence)}%)`
                                : `p.${sp.pageNumber}:${sp.method}`,
                            )
                            .join(", ")}
                        </span>
                      ) : null}

                      {canOpenReader && onOpenPageInReader ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="ml-auto h-8 text-xs"
                          onClick={() =>
                            onOpenPageInReader(chunk.paperFileId, targetPage)
                          }
                        >
                          <BookOpenCheck className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{t("openPageInReader", { page: targetPage })}</span>
                        </Button>
                      ) : null}
                    </div>

                    <p className="whitespace-pre-wrap text-body-sm leading-relaxed text-foreground">
                      {chunk.content}
                    </p>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              {t("previousPage")}
            </Button>
            <span className="text-caption tabular-nums text-muted-foreground">
              {t("pageIndicator", { page, total: totalCount })}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!hasNextPage}
              onClick={() => setPage((p) => p + 1)}
            >
              {t("nextPage")}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
