"use client";

import { useCallback, useState } from "react";
import {
  ArrowLeft,
  ExternalLink,
  Loader2,
  Lock,
  Trash2,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { Link } from "@/i18n/navigation";
import type { WorkspaceCollectionDetailDto } from "@/lib/research/workspace/workspace.types";
import { formatWorkspaceDate } from "./workspace-format";

export interface CollectionDetailClientProps {
  initialDetail: WorkspaceCollectionDetailDto;
}

export function CollectionDetailClient({
  initialDetail,
}: CollectionDetailClientProps) {
  const t = useTranslations("workspace");
  const locale = useLocale();
  const { toast } = useToast();

  const [detail, setDetail] =
    useState<WorkspaceCollectionDetailDto>(initialDetail);
  const [loading, setLoading] = useState(false);
  const [removingPaperId, setRemovingPaperId] = useState<string | null>(null);

  const loadPage = useCallback(
    async (page: number) => {
      setLoading(true);
      try {
        const res = await fetch(
          `/api/v1/workspace/collections/${encodeURIComponent(detail.collection.id)}?page=${page}&perPage=${detail.pagination.perPage}`,
          { method: "GET", cache: "no-store" },
        );
        if (!res.ok) return;
        const json = (await res.json()) as {
          success: boolean;
          data?: WorkspaceCollectionDetailDto;
        };
        if (json.success && json.data) {
          setDetail(json.data);
        }
      } finally {
        setLoading(false);
      }
    },
    [detail.collection.id, detail.pagination.perPage],
  );

  const handleRemovePaper = async (paperId: string) => {
    if (removingPaperId) return;
    setRemovingPaperId(paperId);
    try {
      const res = await fetch(
        `/api/v1/workspace/collections/${encodeURIComponent(detail.collection.id)}/items/${encodeURIComponent(paperId)}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        throw new Error("Remove item failed");
      }
      toast({
        variant: "info",
        title: t("collectionsPage.itemRemovedToast"),
      });
      const remaining = detail.items.length - 1;
      await loadPage(
        remaining === 0 && detail.pagination.page > 1
          ? detail.pagination.page - 1
          : detail.pagination.page,
      );
    } catch {
      toast({
        variant: "error",
        title: t("common.mutationError"),
      });
    } finally {
      setRemovingPaperId(null);
    }
  };

  return (
    <div className="space-y-6" data-testid="workspace-collection-detail-page">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button asChild variant="ghost" size="sm">
          <Link href="/collections">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>{t("collectionsPage.detailBack")}</span>
          </Link>
        </Button>
        <Badge variant="outline">
          <Lock className="h-3 w-3" aria-hidden="true" />
          <span>{t("common.privateLabel")}</span>
        </Badge>
      </div>

      <header className="space-y-2">
        <h1 className="text-h1 text-foreground">{detail.collection.name}</h1>
        {detail.collection.description ? (
          <p className="text-body-sm text-muted-foreground">
            {detail.collection.description}
          </p>
        ) : null}
        <p className="text-caption tabular-nums text-fg-tertiary">
          {t("collectionsPage.itemCount", {
            count: detail.collection.itemCount,
          })}{" "}
          ·{" "}
          {t("collectionsPage.updatedAt", {
            date: formatWorkspaceDate(detail.collection.updatedAt, locale),
          })}
        </p>
      </header>

      {loading ? (
        <div className="flex items-center gap-2 py-8 text-body-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          <span>{t("common.loading")}</span>
        </div>
      ) : detail.items.length === 0 ? (
        <Card className="bg-surface">
          <CardContent className="py-10 text-center text-body-sm text-muted-foreground">
            <p data-testid="collection-detail-empty">
              {t("collectionsPage.detailEmpty")}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3" data-testid="collection-detail-items">
          {detail.items.map((item) => (
            <Card key={item.id} className="bg-surface">
              <CardContent className="flex flex-wrap items-start justify-between gap-4 p-5">
                <div className="min-w-0 flex-1 space-y-1">
                  <h2 className="text-h4 font-semibold text-foreground">
                    <Link
                      href={`/papers/${item.paperId}`}
                      className="hover:text-primary hover:underline"
                    >
                      {item.paper.title}
                    </Link>
                  </h2>
                  <p className="text-caption text-muted-foreground">
                    {[
                      item.paper.authors.slice(0, 3).join(", "),
                      item.paper.journalName ?? t("common.unknownJournal"),
                      item.paper.publicationYear
                        ? String(item.paper.publicationYear)
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Button asChild variant="secondary" size="sm">
                    <Link href={`/papers/${item.paperId}`}>
                      <span>{t("common.openPaper")}</span>
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={removingPaperId === item.paperId}
                    data-testid="collection-item-remove"
                    onClick={() => void handleRemovePaper(item.paperId)}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                    <span>{t("collectionsPage.removeItem")}</span>
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {(detail.pagination.page > 1 || detail.pagination.hasNextPage) && (
        <div className="flex items-center justify-between pt-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={detail.pagination.page <= 1 || loading}
            onClick={() => void loadPage(detail.pagination.page - 1)}
          >
            {t("common.previousPage")}
          </Button>
          <span className="text-caption tabular-nums text-muted-foreground">
            {detail.pagination.page}
          </span>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={!detail.pagination.hasNextPage || loading}
            onClick={() => void loadPage(detail.pagination.page + 1)}
          >
            {t("common.nextPage")}
          </Button>
        </div>
      )}
    </div>
  );
}
