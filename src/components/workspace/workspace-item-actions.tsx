"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bookmark,
  FolderPlus,
  Loader2,
  LogIn,
  MessageSquareText,
  Plus,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { Link } from "@/i18n/navigation";
import type {
  WorkspaceCollectionSummaryDto,
  WorkspaceTargetStateDto,
  WorkspaceTargetType,
} from "@/lib/research/workspace/workspace.types";

const HISTORY_PING_DEDUP_MS = 5_000;
const recentHistoryPings = new Map<string, number>();

export function resetReadingHistoryPingCache(): void {
  recentHistoryPings.clear();
}

export interface WorkspaceItemActionsProps {
  targetType: WorkspaceTargetType;
  targetId: string;
  isSignedIn: boolean;
  callbackPath: string;
}

export function WorkspaceItemActions({
  targetType,
  targetId,
  isSignedIn,
  callbackPath,
}: WorkspaceItemActionsProps) {
  const t = useTranslations("workspace");
  const loadErrorMessage = t("common.loadError");
  const { toast } = useToast();

  const [state, setState] = useState<WorkspaceTargetStateDto | null>(null);
  const [loadingState, setLoadingState] = useState(isSignedIn);
  const [bookmarkBusy, setBookmarkBusy] = useState(false);

  const [collectionDialogOpen, setCollectionDialogOpen] = useState(false);
  const [collections, setCollections] = useState<
    WorkspaceCollectionSummaryDto[]
  >([]);
  const [collectionsLoading, setCollectionsLoading] = useState(false);
  const [collectionBusyId, setCollectionBusyId] = useState<string | null>(null);
  const [quickColName, setQuickColName] = useState("");
  const [quickCreating, setQuickCreating] = useState(false);
  const [collectionError, setCollectionError] = useState<string | null>(null);

  const targetPayload = useMemo(
    () =>
      targetType === "PAPER"
        ? { paperId: targetId }
        : { deepDiveId: targetId },
    [targetType, targetId],
  );

  const targetQuery = useMemo(
    () =>
      targetType === "PAPER"
        ? `paperId=${encodeURIComponent(targetId)}`
        : `deepDiveId=${encodeURIComponent(targetId)}`,
    [targetType, targetId],
  );

  const loadTargetState = useCallback(async () => {
    if (!isSignedIn) {
      return;
    }
    setLoadingState(true);
    try {
      const res = await fetch(`/api/v1/workspace/target-state?${targetQuery}`, {
        method: "GET",
        cache: "no-store",
      });
      if (!res.ok) {
        return;
      }
      const json = (await res.json()) as {
        success: boolean;
        data?: WorkspaceTargetStateDto;
      };
      if (json.success && json.data) {
        setState(json.data);
      }
    } catch {
      // Non-blocking on target page load
    } finally {
      setLoadingState(false);
    }
  }, [isSignedIn, targetQuery]);

  // Automatic non-blocking reading history tracking for signed-in users
  useEffect(() => {
    if (!isSignedIn) {
      return;
    }
    const cacheKey = `${targetType}:${targetId}`;
    const now = Date.now();
    const lastPing = recentHistoryPings.get(cacheKey);
    if (lastPing && now - lastPing < HISTORY_PING_DEDUP_MS) {
      return;
    }
    recentHistoryPings.set(cacheKey, now);

    fetch("/api/v1/workspace/reading-history", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(targetPayload),
    })
      .then((res) => res.text())
      .catch(() => undefined);
  }, [isSignedIn, targetType, targetId, targetPayload]);

  // Load initial target state and subscribe to local note count changes
  useEffect(() => {
    if (!isSignedIn) {
      setLoadingState(false);
      return;
    }
    void loadTargetState();

    const handleSync = (event: Event) => {
      const custom = event as CustomEvent<{
        targetType?: WorkspaceTargetType;
        targetId?: string;
        notesCount?: number;
      }>;
      if (
        custom.detail?.targetType === targetType &&
        custom.detail?.targetId === targetId
      ) {
        if (typeof custom.detail.notesCount === "number") {
          const nextCount = custom.detail.notesCount;
          setState((prev) =>
            prev ? { ...prev, notesCount: nextCount } : prev,
          );
        } else {
          void loadTargetState();
        }
      }
    };
    window.addEventListener("knowvia:workspace-target-updated", handleSync);
    return () => {
      window.removeEventListener("knowvia:workspace-target-updated", handleSync);
    };
  }, [isSignedIn, loadTargetState, targetType, targetId]);

  const loadPrivateCollections = useCallback(async () => {
    if (!isSignedIn || targetType !== "PAPER") {
      return;
    }
    setCollectionsLoading(true);
    setCollectionError(null);
    try {
      const res = await fetch("/api/v1/workspace/collections?perPage=50", {
        method: "GET",
        cache: "no-store",
      });
      if (!res.ok) {
        setCollectionError(loadErrorMessage);
        return;
      }
      const json = (await res.json()) as {
        success: boolean;
        data?: { items: WorkspaceCollectionSummaryDto[] };
      };
      if (json.success && json.data) {
        setCollections(json.data.items);
      }
    } catch {
      setCollectionError(loadErrorMessage);
    } finally {
      setCollectionsLoading(false);
    }
  }, [isSignedIn, targetType, loadErrorMessage]);

  useEffect(() => {
    if (collectionDialogOpen) {
      void loadPrivateCollections();
    }
  }, [collectionDialogOpen, loadPrivateCollections]);

  const handleToggleBookmark = async () => {
    if (!isSignedIn || bookmarkBusy) {
      return;
    }
    const currentlyBookmarked = state?.bookmarked ?? false;
    setBookmarkBusy(true);
    try {
      if (currentlyBookmarked) {
        const res = await fetch(
          `/api/v1/workspace/bookmarks?${targetQuery}`,
          { method: "DELETE" },
        );
        if (!res.ok) {
          throw new Error("Bookmark delete failed");
        }
        setState((prev) =>
          prev
            ? { ...prev, bookmarked: false, bookmarkId: null }
            : {
                targetType,
                targetId,
                bookmarked: false,
                bookmarkId: null,
                collectionIds: [],
                notesCount: 0,
              },
        );
        toast({
          variant: "info",
          title: t("actions.bookmarkRemovedToast"),
        });
      } else {
        const res = await fetch("/api/v1/workspace/bookmarks", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(targetPayload),
        });
        if (!res.ok) {
          throw new Error("Bookmark save failed");
        }
        const json = (await res.json()) as {
          success: boolean;
          data?: { bookmark: { id: string } };
        };
        setState((prev) =>
          prev
            ? {
                ...prev,
                bookmarked: true,
                bookmarkId: json.data?.bookmark.id ?? null,
              }
            : {
                targetType,
                targetId,
                bookmarked: true,
                bookmarkId: json.data?.bookmark.id ?? null,
                collectionIds: [],
                notesCount: 0,
              },
        );
        toast({
          variant: "success",
          title: t("actions.bookmarkAddedToast"),
        });
      }
    } catch {
      toast({
        variant: "error",
        title: t("common.mutationError"),
      });
    } finally {
      setBookmarkBusy(false);
    }
  };

  const handleToggleCollectionMembership = async (
    collectionId: string,
    currentlyIncluded: boolean,
  ) => {
    if (targetType !== "PAPER" || collectionBusyId) {
      return;
    }
    setCollectionBusyId(collectionId);
    setCollectionError(null);
    try {
      if (currentlyIncluded) {
        const res = await fetch(
          `/api/v1/workspace/collections/${encodeURIComponent(collectionId)}/items/${encodeURIComponent(targetId)}`,
          { method: "DELETE" },
        );
        if (!res.ok) {
          throw new Error("Remove collection item failed");
        }
        setState((prev) =>
          prev
            ? {
                ...prev,
                collectionIds: prev.collectionIds.filter(
                  (id) => id !== collectionId,
                ),
              }
            : prev,
        );
        setCollections((prev) =>
          prev.map((c) =>
            c.id === collectionId
              ? { ...c, itemCount: Math.max(0, c.itemCount - 1) }
              : c,
          ),
        );
        toast({
          variant: "info",
          title: t("collectionPicker.removedToast"),
        });
      } else {
        const res = await fetch(
          `/api/v1/workspace/collections/${encodeURIComponent(collectionId)}/items`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ paperId: targetId }),
          },
        );
        if (!res.ok) {
          throw new Error("Add collection item failed");
        }
        const json = (await res.json()) as {
          success: boolean;
          data?: { created: boolean };
        };
        setState((prev) =>
          prev
            ? {
                ...prev,
                collectionIds: prev.collectionIds.includes(collectionId)
                  ? prev.collectionIds
                  : [...prev.collectionIds, collectionId],
              }
            : prev,
        );
        if (json.data?.created) {
          setCollections((prev) =>
            prev.map((c) =>
              c.id === collectionId ? { ...c, itemCount: c.itemCount + 1 } : c,
            ),
          );
        }
        toast({
          variant: "success",
          title: t("collectionPicker.addedToast"),
        });
      }
    } catch {
      setCollectionError(t("common.mutationError"));
    } finally {
      setCollectionBusyId(null);
    }
  };

  const handleQuickCreateCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (targetType !== "PAPER" || !quickColName.trim() || quickCreating) {
      return;
    }
    setQuickCreating(true);
    setCollectionError(null);
    try {
      const createRes = await fetch("/api/v1/workspace/collections", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: quickColName.trim(),
          visibility: "PRIVATE",
        }),
      });
      if (!createRes.ok) {
        throw new Error("Create collection failed");
      }
      const createJson = (await createRes.json()) as {
        success: boolean;
        data?: { collection: WorkspaceCollectionSummaryDto };
      };
      const newCollection = createJson.data?.collection;
      if (!newCollection) {
        throw new Error("Missing created collection");
      }

      const addRes = await fetch(
        `/api/v1/workspace/collections/${encodeURIComponent(newCollection.id)}/items`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ paperId: targetId }),
        },
      );
      if (!addRes.ok) {
        throw new Error("Add paper to new collection failed");
      }

      setCollections((prev) => [
        { ...newCollection, itemCount: 1 },
        ...prev,
      ]);
      setState((prev) =>
        prev
          ? {
              ...prev,
              collectionIds: [newCollection.id, ...prev.collectionIds],
            }
          : prev,
      );
      setQuickColName("");
      toast({
        variant: "success",
        title: t("collectionPicker.createdToast"),
      });
    } catch {
      setCollectionError(t("common.mutationError"));
    } finally {
      setQuickCreating(false);
    }
  };

  const scrollToNotes = () => {
    const el = document.getElementById("workspace-notes-panel");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  if (!isSignedIn) {
    return (
      <div
        data-testid="workspace-guest-actions"
        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface-elevated px-4 py-3"
      >
        <div className="space-y-0.5">
          <p className="text-body-sm font-medium text-foreground">
            {t("common.signInTitle")}
          </p>
          <p className="text-caption text-muted-foreground">
            {t("common.signInDescription")}
          </p>
        </div>
        <Button asChild variant="secondary" size="sm">
          <Link href={`/login?callbackUrl=${encodeURIComponent(callbackPath)}`}>
            <LogIn className="h-4 w-4" aria-hidden="true" />
            <span>{t("common.signInCta")}</span>
          </Link>
        </Button>
      </div>
    );
  }

  const isBookmarked = state?.bookmarked ?? false;
  const collectionCount = state?.collectionIds.length ?? 0;
  const notesCount = state?.notesCount ?? 0;

  return (
    <div
      data-testid="workspace-item-actions"
      className="flex flex-wrap items-center gap-2.5"
    >
      <Button
        type="button"
        variant={isBookmarked ? "default" : "secondary"}
        size="sm"
        aria-pressed={isBookmarked}
        disabled={loadingState || bookmarkBusy}
        data-testid="workspace-bookmark-toggle"
        onClick={handleToggleBookmark}
      >
        {bookmarkBusy ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        ) : (
          <Bookmark
            className="h-4 w-4"
            aria-hidden="true"
            fill={isBookmarked ? "currentColor" : "none"}
          />
        )}
        <span>
          {isBookmarked ? t("actions.bookmarked") : t("actions.saveBookmark")}
        </span>
      </Button>

      {/* Collection membership is restricted strictly to canonical Paper entities */}
      {targetType === "PAPER" ? (
        <>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={loadingState}
            data-testid="workspace-collection-trigger"
            onClick={() => setCollectionDialogOpen(true)}
          >
            <FolderPlus className="h-4 w-4" aria-hidden="true" />
            <span>{t("actions.addToCollection")}</span>
            {collectionCount > 0 ? (
              <Badge variant="outline" className="ml-1 tabular-nums">
                {collectionCount}
              </Badge>
            ) : null}
          </Button>

          <Dialog
            open={collectionDialogOpen}
            onOpenChange={setCollectionDialogOpen}
          >
            <DialogContent
              closeLabel={t("common.cancel")}
              data-testid="workspace-collection-dialog"
            >
              <DialogHeader>
                <DialogTitle>{t("collectionPicker.title")}</DialogTitle>
                <DialogDescription>
                  {t("collectionPicker.description")}
                </DialogDescription>
              </DialogHeader>

              {collectionError ? (
                <p
                  role="alert"
                  className="rounded-md border border-danger-border bg-danger-soft px-3 py-2 text-caption text-danger"
                >
                  {collectionError}
                </p>
              ) : null}

              <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
                {collectionsLoading ? (
                  <div className="flex items-center gap-2 py-4 text-body-sm text-muted-foreground">
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                    <span>{t("common.loading")}</span>
                  </div>
                ) : collections.length === 0 ? (
                  <p className="py-3 text-body-sm text-muted-foreground">
                    {t("collectionPicker.empty")}
                  </p>
                ) : (
                  collections.map((collection) => {
                    const checked = Boolean(
                      state?.collectionIds.includes(collection.id),
                    );
                    const isBusy = collectionBusyId === collection.id;
                    return (
                      <label
                        key={collection.id}
                        className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-border bg-surface px-3 py-2.5 hover:border-primary/40"
                      >
                        <span className="flex min-w-0 items-center gap-3">
                          <Checkbox
                            checked={checked}
                            disabled={Boolean(collectionBusyId)}
                            onCheckedChange={() =>
                              void handleToggleCollectionMembership(
                                collection.id,
                                checked,
                              )
                            }
                            aria-label={collection.name}
                          />
                          <span className="truncate text-body-sm font-medium text-foreground">
                            {collection.name}
                          </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-2 text-caption text-muted-foreground tabular-nums">
                          {isBusy ? (
                            <Loader2
                              className="h-3.5 w-3.5 animate-spin"
                              aria-hidden="true"
                            />
                          ) : null}
                          <span>
                            {t("collectionPicker.itemCount", {
                              count: collection.itemCount,
                            })}
                          </span>
                        </span>
                      </label>
                    );
                  })
                )}
              </div>

              <form
                onSubmit={handleQuickCreateCollection}
                className="space-y-2 border-t border-border pt-3"
              >
                <p className="text-label text-fg-tertiary">
                  {t("collectionPicker.quickCreateLabel")}
                </p>
                <div className="flex gap-2">
                  <Input
                    value={quickColName}
                    onChange={(e) => setQuickColName(e.target.value)}
                    placeholder={t("collectionPicker.quickCreatePlaceholder")}
                    maxLength={150}
                    disabled={quickCreating}
                    data-testid="workspace-quick-collection-input"
                  />
                  <Button
                    type="submit"
                    variant="default"
                    size="sm"
                    disabled={!quickColName.trim() || quickCreating}
                    loading={quickCreating}
                    data-testid="workspace-quick-collection-submit"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>{t("collectionPicker.quickCreateSubmit")}</span>
                  </Button>
                </div>
              </form>

              <DialogFooter>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setCollectionDialogOpen(false)}
                >
                  {t("common.cancel")}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </>
      ) : null}

      <Button
        type="button"
        variant="ghost"
        size="sm"
        data-testid="workspace-jump-notes"
        onClick={scrollToNotes}
      >
        <MessageSquareText className="h-4 w-4" aria-hidden="true" />
        <span>{t("actions.jumpToNotes")}</span>
        {notesCount > 0 ? (
          <Badge variant="outline" className="ml-1 tabular-nums">
            {notesCount}
          </Badge>
        ) : null}
      </Button>
    </div>
  );
}
