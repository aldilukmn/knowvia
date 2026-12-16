"use client";

import { useCallback, useState } from "react";
import {
  FolderKanban,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { Link } from "@/i18n/navigation";
import type { WorkspaceCollectionSummaryDto } from "@/lib/research/workspace/workspace.types";
import { formatWorkspaceDate } from "./workspace-format";

export interface CollectionsListClientProps {
  initialItems: WorkspaceCollectionSummaryDto[];
  initialPagination: {
    page: number;
    perPage: number;
    totalCount: number;
    hasNextPage: boolean;
  };
}

export function CollectionsListClient({
  initialItems,
  initialPagination,
}: CollectionsListClientProps) {
  const t = useTranslations("workspace");
  const locale = useLocale();
  const { toast } = useToast();

  const [items, setItems] =
    useState<WorkspaceCollectionSummaryDto[]>(initialItems);
  const [pagination, setPagination] = useState(initialPagination);
  const [loading, setLoading] = useState(false);

  const [createName, setCreateName] = useState("");
  const [createDescription, setCreateDescription] = useState("");
  const [creating, setCreating] = useState(false);

  const [editing, setEditing] = useState<WorkspaceCollectionSummaryDto | null>(
    null,
  );
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const [deleteTarget, setDeleteTarget] =
    useState<WorkspaceCollectionSummaryDto | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadPage = useCallback(
    async (page: number) => {
      setLoading(true);
      try {
        const res = await fetch(
          `/api/v1/workspace/collections?page=${page}&perPage=${pagination.perPage}`,
          { method: "GET", cache: "no-store" },
        );
        if (!res.ok) return;
        const json = (await res.json()) as {
          success: boolean;
          data?: {
            items: WorkspaceCollectionSummaryDto[];
            pagination: typeof initialPagination;
          };
        };
        if (json.success && json.data) {
          setItems(json.data.items);
          setPagination(json.data.pagination);
        }
      } finally {
        setLoading(false);
      }
    },
    [pagination.perPage],
  );

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createName.trim() || creating) return;
    setCreating(true);
    try {
      const res = await fetch("/api/v1/workspace/collections", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: createName.trim(),
          description: createDescription.trim() || null,
          visibility: "PRIVATE",
        }),
      });
      if (!res.ok) {
        throw new Error("Create collection failed");
      }
      setCreateName("");
      setCreateDescription("");
      toast({
        variant: "success",
        title: t("collectionsPage.createdToast"),
      });
      await loadPage(1);
    } catch {
      toast({
        variant: "error",
        title: t("common.mutationError"),
      });
    } finally {
      setCreating(false);
    }
  };

  const openEdit = (col: WorkspaceCollectionSummaryDto) => {
    setEditing(col);
    setEditName(col.name);
    setEditDescription(col.description ?? "");
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editName.trim() || savingEdit) return;
    setSavingEdit(true);
    try {
      const res = await fetch(
        `/api/v1/workspace/collections/${encodeURIComponent(editing.id)}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            name: editName.trim(),
            description: editDescription.trim() || null,
            visibility: "PRIVATE",
          }),
        },
      );
      if (!res.ok) {
        throw new Error("Update failed");
      }
      const json = (await res.json()) as {
        success: boolean;
        data?: { collection: WorkspaceCollectionSummaryDto };
      };
      if (json.data?.collection) {
        setItems((prev) =>
          prev.map((c) =>
            c.id === json.data!.collection.id ? json.data!.collection : c,
          ),
        );
      }
      setEditing(null);
      toast({
        variant: "success",
        title: t("collectionsPage.updatedToast"),
      });
    } catch {
      toast({
        variant: "error",
        title: t("common.mutationError"),
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const res = await fetch(
        `/api/v1/workspace/collections/${encodeURIComponent(deleteTarget.id)}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        throw new Error("Delete failed");
      }
      setDeleteTarget(null);
      toast({
        variant: "info",
        title: t("collectionsPage.deletedToast"),
      });
      const remaining = items.length - 1;
      await loadPage(
        remaining === 0 && pagination.page > 1
          ? pagination.page - 1
          : pagination.page,
      );
    } catch {
      toast({
        variant: "error",
        title: t("common.mutationError"),
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-8" data-testid="workspace-collections-page">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-h1 text-foreground">
              {t("collectionsPage.title")}
            </h1>
            <Badge variant="outline">
              <Lock className="h-3 w-3" aria-hidden="true" />
              <span>{t("collectionsPage.privatePolicyBadge")}</span>
            </Badge>
          </div>
          <p className="text-body-sm text-muted-foreground">
            {t("collectionsPage.description")}
          </p>
        </div>
        <Button asChild variant="secondary" size="sm">
          <Link href="/my-research">{t("hub.title")}</Link>
        </Button>
      </header>

      <Card className="bg-surface-elevated">
        <CardHeader>
          <CardTitle className="text-h3">
            {t("collectionsPage.createHeading")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="collection-create-name">
                {t("collectionsPage.nameLabel")}
              </Label>
              <Input
                id="collection-create-name"
                value={createName}
                onChange={(e) => setCreateName(e.target.value)}
                placeholder={t("collectionsPage.namePlaceholder")}
                maxLength={150}
                required
                disabled={creating}
                data-testid="collection-create-name"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="collection-create-description">
                {t("collectionsPage.descriptionLabel")}
              </Label>
              <Textarea
                id="collection-create-description"
                value={createDescription}
                onChange={(e) => setCreateDescription(e.target.value)}
                placeholder={t("collectionsPage.descriptionPlaceholder")}
                rows={2}
                maxLength={2000}
                disabled={creating}
                data-testid="collection-create-description"
              />
            </div>
            <Button
              type="submit"
              variant="default"
              size="sm"
              disabled={!createName.trim() || creating}
              loading={creating}
              data-testid="collection-create-submit"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{t("collectionsPage.createSubmit")}</span>
            </Button>
          </form>
        </CardContent>
      </Card>

      {loading ? (
        <div className="flex items-center gap-2 py-8 text-body-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          <span>{t("common.loading")}</span>
        </div>
      ) : items.length === 0 ? (
        <Card className="bg-surface">
          <CardContent className="py-10 text-center text-body-sm text-muted-foreground">
            <FolderKanban
              className="mx-auto mb-3 h-7 w-7 text-fg-tertiary"
              aria-hidden="true"
            />
            <p data-testid="collections-empty">{t("collectionsPage.empty")}</p>
          </CardContent>
        </Card>
      ) : (
        <div
          className="grid gap-4 md:grid-cols-2"
          data-testid="collections-list"
        >
          {items.map((collection) => (
            <Card
              key={collection.id}
              data-testid="collection-card"
              className="flex flex-col justify-between bg-surface"
            >
              <CardHeader className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <CardTitle className="text-h4">
                    <Link
                      href={`/collections/${collection.id}`}
                      className="hover:text-primary hover:underline"
                    >
                      {collection.name}
                    </Link>
                  </CardTitle>
                  <Badge variant="outline">
                    <Lock className="h-3 w-3" aria-hidden="true" />
                    <span>{t("common.privateLabel")}</span>
                  </Badge>
                </div>
                {collection.description ? (
                  <CardDescription>{collection.description}</CardDescription>
                ) : null}
              </CardHeader>
              <CardContent className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
                <div className="text-caption text-fg-tertiary tabular-nums">
                  <span>
                    {t("collectionsPage.itemCount", {
                      count: collection.itemCount,
                    })}
                  </span>
                  <span> · </span>
                  <span>
                    {t("collectionsPage.updatedAt", {
                      date: formatWorkspaceDate(collection.updatedAt, locale),
                    })}
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => openEdit(collection)}
                    data-testid="collection-edit-trigger"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t("common.edit")}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setDeleteTarget(collection)}
                    data-testid="collection-delete-trigger"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t("common.delete")}</span>
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {(pagination.page > 1 || pagination.hasNextPage) && (
        <div className="flex items-center justify-between pt-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={pagination.page <= 1 || loading}
            onClick={() => void loadPage(pagination.page - 1)}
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
            onClick={() => void loadPage(pagination.page + 1)}
          >
            {t("common.nextPage")}
          </Button>
        </div>
      )}

      <Dialog
        open={Boolean(editing)}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
      >
        <DialogContent closeLabel={t("common.cancel")}>
          <DialogHeader>
            <DialogTitle>{t("collectionsPage.editCollection")}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveEdit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="collection-edit-name">
                {t("collectionsPage.nameLabel")}
              </Label>
              <Input
                id="collection-edit-name"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                maxLength={150}
                required
                disabled={savingEdit}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="collection-edit-description">
                {t("collectionsPage.descriptionLabel")}
              </Label>
              <Textarea
                id="collection-edit-description"
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
                rows={3}
                maxLength={2000}
                disabled={savingEdit}
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setEditing(null)}
              >
                {t("common.cancel")}
              </Button>
              <Button
                type="submit"
                variant="default"
                size="sm"
                loading={savingEdit}
              >
                {t("common.save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <DialogContent closeLabel={t("common.cancel")}>
          <DialogHeader>
            <DialogTitle>{t("collectionsPage.deleteCollection")}</DialogTitle>
          </DialogHeader>
          <p className="text-body-sm text-muted-foreground">
            {t("collectionsPage.confirmDelete")}
          </p>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setDeleteTarget(null)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              loading={deleting}
              data-testid="collection-delete-confirm"
              onClick={() => void handleConfirmDelete()}
            >
              {t("collectionsPage.deleteCollection")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
