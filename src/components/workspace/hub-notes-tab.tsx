"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ExternalLink,
  Loader2,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { SafeMarkdown } from "@/components/deep-dive/blocks/safe-markdown";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { Link } from "@/i18n/navigation";
import {
  NOTE_CONTENT_MAX_LENGTH,
  type WorkspaceNoteDto,
} from "@/lib/research/workspace/workspace.types";
import { formatWorkspaceDate } from "./workspace-format";

export interface HubNotesTabProps {
  onNotesChanged?: () => void;
}

export function HubNotesTab({ onNotesChanged }: HubNotesTabProps) {
  const t = useTranslations("workspace");
  const loadErrorMessage = t("common.loadError");
  const locale = useLocale();
  const { toast } = useToast();

  const [query, setQuery] = useState("");
  const [notes, setNotes] = useState<WorkspaceNoteDto[]>([]);
  const [pagination, setPagination] = useState({
    page: 1,
    perPage: 20,
    totalCount: 0,
    hasNextPage: false,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState("");
  const [expectedUpdatedAt, setExpectedUpdatedAt] = useState<string | null>(
    null,
  );
  const [savingEdit, setSavingEdit] = useState(false);
  const [conflictActive, setConflictActive] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadPage = useCallback(
    async (nextPage: number, searchText: string): Promise<WorkspaceNoteDto[] | null> => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          page: String(nextPage),
          perPage: "20",
        });
        if (searchText.trim()) {
          params.set("q", searchText.trim());
        }
        const res = await fetch(`/api/v1/workspace/notes?${params.toString()}`, {
          method: "GET",
          cache: "no-store",
        });
        if (!res.ok) {
          setError(loadErrorMessage);
          return null;
        }
        const json = (await res.json()) as {
          success: boolean;
          data?: {
            items: WorkspaceNoteDto[];
            pagination: typeof pagination;
          };
        };
        if (json.success && json.data) {
          setNotes(json.data.items);
          setPagination(json.data.pagination);
          return json.data.items;
        }
        return null;
      } catch {
        setError(loadErrorMessage);
        return null;
      } finally {
        setLoading(false);
      }
    },
    [loadErrorMessage],
  );

  useEffect(() => {
    void loadPage(1, "");
  }, [loadPage]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    void loadPage(1, query);
  };

  const handleSaveEdit = async (noteId: string) => {
    if (!editContent.trim() || !expectedUpdatedAt || savingEdit) return;
    setSavingEdit(true);
    setConflictActive(false);
    try {
      const res = await fetch(
        `/api/v1/workspace/notes/${encodeURIComponent(noteId)}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            content: editContent.trim(),
            expectedUpdatedAt,
          }),
        },
      );
      if (res.status === 409) {
        setConflictActive(true);
        return;
      }
      if (!res.ok) throw new Error("Update note failed");

      const json = (await res.json()) as {
        success: boolean;
        data?: { note: WorkspaceNoteDto };
      };
      if (json.data?.note) {
        setNotes((prev) =>
          prev.map((n) => (n.id === json.data!.note.id ? json.data!.note : n)),
        );
      }
      setEditingId(null);
      setConflictActive(false);
      toast({ variant: "success", title: t("notes.updatedToast") });
    } catch {
      toast({ variant: "error", title: t("common.mutationError") });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleReloadAfterConflict = async (noteId: string) => {
    const freshList = await loadPage(pagination.page, query);
    setConflictActive(false);
    const fresh = freshList?.find((n) => n.id === noteId);
    if (fresh) {
      setExpectedUpdatedAt(fresh.updatedAt);
      setEditContent(fresh.content);
    } else {
      setEditingId(null);
    }
  };

  const handleDelete = async (noteId: string) => {
    if (deletingId) return;
    setDeletingId(noteId);
    try {
      const res = await fetch(
        `/api/v1/workspace/notes/${encodeURIComponent(noteId)}`,
        { method: "DELETE" },
      );
      if (!res.ok) throw new Error("Delete failed");
      toast({ variant: "info", title: t("notes.deletedToast") });
      onNotesChanged?.();
      const remaining = notes.length - 1;
      await loadPage(
        remaining === 0 && pagination.page > 1
          ? pagination.page - 1
          : pagination.page,
        query,
      );
    } catch {
      toast({ variant: "error", title: t("common.mutationError") });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-4" data-testid="hub-notes-tab">
      <form onSubmit={handleSearch} className="flex flex-wrap gap-2">
        <div className="relative min-w-60 flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-fg-tertiary"
            aria-hidden="true"
          />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("notes.searchPlaceholder")}
            className="pl-9"
          />
        </div>
        <Button type="submit" variant="secondary" size="sm">
          {t("notes.searchPlaceholder")}
        </Button>
      </form>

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
      ) : notes.length === 0 ? (
        <Card className="bg-surface">
          <CardContent className="py-10 text-center text-body-sm text-muted-foreground">
            <p data-testid="hub-notes-empty">{t("notes.empty")}</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3" data-testid="hub-notes-list">
          {notes.map((note) => {
            const href = note.paperId
              ? `/papers/${note.paperId}`
              : note.deepDiveSlug
                ? `/deep-dive/${note.deepDiveSlug}`
                : "/";
            const isEditing = editingId === note.id;

            return (
              <Card key={note.id} className="bg-surface">
                <CardContent className="space-y-3 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline">
                        {note.targetType === "PAPER"
                          ? t("common.paperBadge")
                          : t("common.deepDiveBadge")}
                      </Badge>
                      <Link
                        href={href}
                        className="text-body-sm font-medium text-primary hover:underline"
                      >
                        {note.targetTitle ?? t("common.openPaper")}
                      </Link>
                    </div>
                    <Button asChild variant="ghost" size="sm">
                      <Link href={href}>
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </Button>
                  </div>

                  {isEditing ? (
                    <div className="space-y-2.5">
                      {conflictActive ? (
                        <div
                          role="alert"
                          className="space-y-2 rounded-lg border border-warning-border bg-warning-soft p-3 text-body-sm text-warning"
                        >
                          <div className="flex items-start gap-2">
                            <AlertTriangle
                              className="mt-0.5 h-4 w-4 shrink-0"
                              aria-hidden="true"
                            />
                            <div>
                              <p className="font-semibold">
                                {t("notes.conflictTitle")}
                              </p>
                              <p className="text-caption">
                                {t("notes.conflictDescription")}
                              </p>
                            </div>
                          </div>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              void handleReloadAfterConflict(note.id)
                            }
                          >
                            <RefreshCw
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            <span>{t("notes.reloadLatest")}</span>
                          </Button>
                        </div>
                      ) : null}

                      <Textarea
                        value={editContent}
                        onChange={(e) => setEditContent(e.target.value)}
                        rows={4}
                        maxLength={NOTE_CONTENT_MAX_LENGTH}
                        disabled={savingEdit}
                      />
                      <div className="flex justify-end gap-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setEditingId(null);
                            setConflictActive(false);
                          }}
                        >
                          {t("common.cancel")}
                        </Button>
                        <Button
                          type="button"
                          variant="default"
                          size="sm"
                          loading={savingEdit}
                          onClick={() => void handleSaveEdit(note.id)}
                        >
                          {t("common.save")}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="prose-knowvia text-body-sm text-foreground">
                        <SafeMarkdown content={note.content} />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2 text-caption text-fg-tertiary">
                        <span>
                          {t("notes.updatedAtLabel", {
                            date: formatWorkspaceDate(note.updatedAt, locale),
                          })}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setEditingId(note.id);
                              setEditContent(note.content);
                              setExpectedUpdatedAt(note.updatedAt);
                              setConflictActive(false);
                            }}
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{t("common.edit")}</span>
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={deletingId === note.id}
                            onClick={() => void handleDelete(note.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{t("common.delete")}</span>
                          </Button>
                        </div>
                      </div>
                    </>
                  )}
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
            onClick={() => void loadPage(pagination.page - 1, query)}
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
            onClick={() => void loadPage(pagination.page + 1, query)}
          >
            {t("common.nextPage")}
          </Button>
        </div>
      )}
    </div>
  );
}
