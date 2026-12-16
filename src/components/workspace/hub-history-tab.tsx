"use client";

import { useCallback, useEffect, useState } from "react";
import { ExternalLink, History, Loader2, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { Link } from "@/i18n/navigation";
import type { WorkspaceReadingHistoryItemDto } from "@/lib/research/workspace/workspace.types";
import {
  formatWorkspaceDate,
  resolveDeepDiveTitle,
} from "./workspace-format";

type HistoryFilter = "ALL" | "PAPER" | "DEEP_DIVE";

export interface HubHistoryTabProps {
  onHistoryChanged?: () => void;
}

export function HubHistoryTab({ onHistoryChanged }: HubHistoryTabProps) {
  const t = useTranslations("workspace");
  const loadErrorMessage = t("common.loadError");
  const locale = useLocale();
  const { toast } = useToast();

  const [filter, setFilter] = useState<HistoryFilter>("ALL");
  const [items, setItems] = useState<WorkspaceReadingHistoryItemDto[]>([]);
  const [pagination, setPagination] = useState({
    page: 1,
    perPage: 20,
    totalCount: 0,
    hasNextPage: false,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);

  const loadPage = useCallback(
    async (nextType: HistoryFilter, nextPage: number) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/v1/workspace/reading-history?type=${nextType}&page=${nextPage}&perPage=20`,
          { method: "GET", cache: "no-store" },
        );
        if (!res.ok) {
          setError(loadErrorMessage);
          return;
        }
        const json = (await res.json()) as {
          success: boolean;
          data?: {
            items: WorkspaceReadingHistoryItemDto[];
            pagination: typeof pagination;
          };
        };
        if (json.success && json.data) {
          setItems(json.data.items);
          setPagination(json.data.pagination);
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
    void loadPage(filter, 1);
  }, [filter, loadPage]);

  const handleDeleteEntry = async (historyId: string) => {
    if (removingId) return;
    setRemovingId(historyId);
    try {
      const res = await fetch(
        `/api/v1/workspace/reading-history/${encodeURIComponent(historyId)}`,
        { method: "DELETE" },
      );
      if (!res.ok) throw new Error("Delete failed");
      toast({ variant: "info", title: t("historySection.removedToast") });
      onHistoryChanged?.();
      const remaining = items.length - 1;
      await loadPage(
        filter,
        remaining === 0 && pagination.page > 1
          ? pagination.page - 1
          : pagination.page,
      );
    } catch {
      toast({ variant: "error", title: t("common.mutationError") });
    } finally {
      setRemovingId(null);
    }
  };

  const handleClearAll = async () => {
    if (clearingAll) return;
    setClearingAll(true);
    try {
      const res = await fetch("/api/v1/workspace/reading-history", {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("Clear failed");
      setConfirmClearOpen(false);
      toast({ variant: "info", title: t("historySection.clearedToast") });
      onHistoryChanged?.();
      await loadPage(filter, 1);
    } catch {
      toast({ variant: "error", title: t("common.mutationError") });
    } finally {
      setClearingAll(false);
    }
  };

  const filters: Array<{ key: HistoryFilter; label: string }> = [
    { key: "ALL", label: t("historySection.filterAll") },
    { key: "PAPER", label: t("historySection.filterPapers") },
    { key: "DEEP_DIVE", label: t("historySection.filterDeepDives") },
  ];

  return (
    <div className="space-y-4" data-testid="hub-history-tab">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-h3 text-foreground">
            {t("historySection.title")}
          </h2>
          <p className="text-body-sm text-muted-foreground">
            {t("historySection.description")}
          </p>
        </div>
        {pagination.totalCount > 0 ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="history-clear-all-trigger"
            onClick={() => setConfirmClearOpen(true)}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span>{t("historySection.clearAll")}</span>
          </Button>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-2">
        {filters.map((f) => (
          <Button
            key={f.key}
            type="button"
            variant={filter === f.key ? "default" : "secondary"}
            size="sm"
            onClick={() => setFilter(f.key)}
          >
            {f.label}
          </Button>
        ))}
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
      ) : items.length === 0 ? (
        <Card className="bg-surface">
          <CardContent className="py-10 text-center text-body-sm text-muted-foreground">
            <History
              className="mx-auto mb-3 h-7 w-7 text-fg-tertiary"
              aria-hidden="true"
            />
            <p data-testid="history-empty">{t("historySection.empty")}</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3" data-testid="history-list">
          {items.map((item) => {
            const isPaper = item.targetType === "PAPER" && item.paper;
            const title = isPaper
              ? item.paper!.title
              : resolveDeepDiveTitle(item.deepDive, locale);
            const href = isPaper
              ? `/papers/${item.paper!.id}`
              : item.deepDive
                ? `/deep-dive/${item.deepDive.slug}`
                : "/";

            return (
              <Card key={item.id} className="bg-surface">
                <CardContent className="flex flex-wrap items-start justify-between gap-4 p-4">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline">
                        {item.targetType === "PAPER"
                          ? t("common.paperBadge")
                          : t("common.deepDiveBadge")}
                      </Badge>
                      <span className="text-caption text-fg-tertiary">
                        {t("historySection.lastReadAt", {
                          date: formatWorkspaceDate(item.lastReadAt, locale),
                        })}
                      </span>
                    </div>
                    <h3 className="text-body-sm font-semibold text-foreground">
                      <Link
                        href={href}
                        className="hover:text-primary hover:underline"
                      >
                        {title}
                      </Link>
                    </h3>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button asChild variant="secondary" size="sm">
                      <Link href={href}>
                        <span>
                          {isPaper
                            ? t("common.openPaper")
                            : t("common.openDeepDive")}
                        </span>
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={removingId === item.id}
                      onClick={() => void handleDeleteEntry(item.id)}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                      <span className="sr-only">
                        {t("historySection.removeItem")}
                      </span>
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {(pagination.page > 1 || pagination.hasNextPage) && (
        <div className="flex items-center justify-between pt-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={pagination.page <= 1 || loading}
            onClick={() => void loadPage(filter, pagination.page - 1)}
          >
            {t("common.previousPage")}
          </Button>
          <span className="text-caption tabular-nums text-muted-foreground">
            {pagination.page}
          </span>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={!pagination.hasNextPage || loading}
            onClick={() => void loadPage(filter, pagination.page + 1)}
          >
            {t("common.nextPage")}
          </Button>
        </div>
      )}

      <Dialog open={confirmClearOpen} onOpenChange={setConfirmClearOpen}>
        <DialogContent closeLabel={t("common.cancel")}>
          <DialogHeader>
            <DialogTitle>{t("historySection.clearAll")}</DialogTitle>
          </DialogHeader>
          <p className="text-body-sm text-muted-foreground">
            {t("historySection.confirmClearAll")}
          </p>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setConfirmClearOpen(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              loading={clearingAll}
              data-testid="history-clear-all-confirm"
              onClick={() => void handleClearAll()}
            >
              {t("historySection.clearAll")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
