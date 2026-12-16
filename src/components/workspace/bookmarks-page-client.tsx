"use client";

import { useCallback, useState } from "react";
import { Bookmark, ExternalLink, Loader2, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { Link } from "@/i18n/navigation";
import type { WorkspaceBookmarkItemDto } from "@/lib/research/workspace/workspace.types";
import {
  formatWorkspaceDate,
  resolveDeepDiveTitle,
} from "./workspace-format";

type BookmarkFilter = "ALL" | "PAPER" | "DEEP_DIVE";

export interface BookmarksPageClientProps {
  initialItems: WorkspaceBookmarkItemDto[];
  initialPagination: {
    page: number;
    perPage: number;
    totalCount: number;
    hasNextPage: boolean;
  };
}

export function BookmarksPageClient({
  initialItems,
  initialPagination,
}: BookmarksPageClientProps) {
  const t = useTranslations("workspace");
  const loadErrorMessage = t("common.loadError");
  const locale = useLocale();
  const { toast } = useToast();

  const [filter, setFilter] = useState<BookmarkFilter>("ALL");
  const [items, setItems] = useState<WorkspaceBookmarkItemDto[]>(initialItems);
  const [pagination, setPagination] = useState(initialPagination);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const loadPage = useCallback(
    async (nextType: BookmarkFilter, nextPage: number) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/v1/workspace/bookmarks?type=${nextType}&page=${nextPage}&perPage=${pagination.perPage}`,
          { method: "GET", cache: "no-store" },
        );
        if (!res.ok) {
          setError(loadErrorMessage);
          return;
        }
        const json = (await res.json()) as {
          success: boolean;
          data?: {
            items: WorkspaceBookmarkItemDto[];
            pagination: typeof initialPagination;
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
    [pagination.perPage, loadErrorMessage],
  );

  const handleFilterChange = (nextType: BookmarkFilter) => {
    setFilter(nextType);
    void loadPage(nextType, 1);
  };

  const handleRemove = async (bookmarkId: string) => {
    if (removingId) return;
    setRemovingId(bookmarkId);
    try {
      const res = await fetch(
        `/api/v1/workspace/bookmarks/${encodeURIComponent(bookmarkId)}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        throw new Error("Delete failed");
      }
      toast({
        variant: "info",
        title: t("bookmarksPage.removedToast"),
      });
      const remainingOnPage = items.length - 1;
      const targetPage =
        remainingOnPage === 0 && pagination.page > 1
          ? pagination.page - 1
          : pagination.page;
      await loadPage(filter, targetPage);
    } catch {
      toast({
        variant: "error",
        title: t("common.mutationError"),
      });
    } finally {
      setRemovingId(null);
    }
  };

  const filterOptions: Array<{ key: BookmarkFilter; label: string }> = [
    { key: "ALL", label: t("bookmarksPage.filterAll") },
    { key: "PAPER", label: t("bookmarksPage.filterPapers") },
    { key: "DEEP_DIVE", label: t("bookmarksPage.filterDeepDives") },
  ];

  return (
    <div className="space-y-6" data-testid="workspace-bookmarks-page">
      <header className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-h1 text-foreground">
              {t("bookmarksPage.title")}
            </h1>
            <p className="text-body-sm text-muted-foreground">
              {t("bookmarksPage.description")}
            </p>
          </div>
          <Button asChild variant="secondary" size="sm">
            <Link href="/my-research">{t("hub.title")}</Link>
          </Button>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2" role="group">
        {filterOptions.map((option) => (
          <Button
            key={option.key}
            type="button"
            variant={filter === option.key ? "default" : "secondary"}
            size="sm"
            aria-pressed={filter === option.key}
            data-testid={`bookmark-filter-${option.key.toLowerCase()}`}
            onClick={() => handleFilterChange(option.key)}
          >
            {option.label}
          </Button>
        ))}
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-8 text-body-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          <span>{t("common.loading")}</span>
        </div>
      ) : error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-danger-border bg-danger-soft p-4 text-body-sm text-danger"
        >
          <span>{error}</span>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void loadPage(filter, pagination.page)}
          >
            {t("common.retry")}
          </Button>
        </div>
      ) : items.length === 0 ? (
        <Card className="bg-surface">
          <CardContent className="py-10 text-center text-body-sm text-muted-foreground">
            <Bookmark
              className="mx-auto mb-3 h-7 w-7 text-fg-tertiary"
              aria-hidden="true"
            />
            <p data-testid="bookmarks-empty">{t("bookmarksPage.empty")}</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3" data-testid="bookmarks-list">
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
            const subtitleParts = isPaper
              ? [
                  item.paper!.authors.slice(0, 3).join(", "),
                  item.paper!.journalName,
                  item.paper!.publicationYear
                    ? String(item.paper!.publicationYear)
                    : null,
                ].filter(Boolean)
              : [];

            return (
              <Card
                key={item.id}
                data-testid="bookmark-card"
                className="bg-surface transition-colors hover:border-border-strong"
              >
                <CardContent className="flex flex-wrap items-start justify-between gap-4 p-5">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline">
                        {item.targetType === "PAPER"
                          ? t("common.paperBadge")
                          : t("common.deepDiveBadge")}
                      </Badge>
                      <span className="text-caption text-fg-tertiary">
                        {formatWorkspaceDate(item.createdAt, locale)}
                      </span>
                    </div>
                    <h2 className="text-h4 font-semibold text-foreground">
                      <Link href={href} className="hover:text-primary hover:underline">
                        {title}
                      </Link>
                    </h2>
                    {subtitleParts.length > 0 ? (
                      <p className="text-caption text-muted-foreground">
                        {subtitleParts.join(" · ")}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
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
                      data-testid="bookmark-remove-button"
                      onClick={() => void handleRemove(item.id)}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                      <span className="sr-only sm:not-sr-only">
                        {t("bookmarksPage.remove")}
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
    </div>
  );
}
