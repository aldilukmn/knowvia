"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Loader2,
  Lock,
  LogIn,
  Pencil,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { SafeMarkdown } from "@/components/deep-dive/blocks/safe-markdown";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { Link } from "@/i18n/navigation";
import {
  NOTE_CONTENT_MAX_LENGTH,
  type WorkspaceNoteDto,
  type WorkspaceTargetType,
} from "@/lib/research/workspace/workspace.types";

export interface WorkspaceNotesPanelProps {
  targetType: WorkspaceTargetType;
  targetId: string;
  isSignedIn: boolean;
  callbackPath: string;
}

function formatNoteDate(iso: string, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale === "en" ? "en-US" : "id-ID", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function WorkspaceNotesPanel({
  targetType,
  targetId,
  isSignedIn,
  callbackPath,
}: WorkspaceNotesPanelProps) {
  const t = useTranslations("workspace");
  const loadErrorMessage = t("common.loadError");
  const locale = useLocale();
  const { toast } = useToast();

  const [notes, setNotes] = useState<WorkspaceNoteDto[]>([]);
  const [loading, setLoading] = useState(isSignedIn);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [draftContent, setDraftContent] = useState("");
  const [creating, setCreating] = useState(false);

  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingContent, setEditingContent] = useState("");
  const [editingExpectedUpdatedAt, setEditingExpectedUpdatedAt] = useState<
    string | null
  >(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [conflictActive, setConflictActive] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const targetQuery = useMemo(
    () =>
      targetType === "PAPER"
        ? `paperId=${encodeURIComponent(targetId)}`
        : `deepDiveId=${encodeURIComponent(targetId)}`,
    [targetType, targetId],
  );

  const targetPayload = useMemo(
    () =>
      targetType === "PAPER"
        ? { paperId: targetId }
        : { deepDiveId: targetId },
    [targetType, targetId],
  );

  const emitTargetSync = useCallback(
    (notesCount: number) => {
      if (typeof window === "undefined") return;
      window.dispatchEvent(
        new CustomEvent("knowvia:workspace-target-updated", {
          detail: { targetType, targetId, notesCount },
        }),
      );
    },
    [targetType, targetId],
  );

  const fetchNotes = useCallback(async (): Promise<WorkspaceNoteDto[] | null> => {
    if (!isSignedIn) {
      return null;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch(
        `/api/v1/workspace/notes?${targetQuery}&perPage=50`,
        {
          method: "GET",
          cache: "no-store",
        },
      );
      if (!res.ok) {
        setLoadError(loadErrorMessage);
        return null;
      }
      const json = (await res.json()) as {
        success: boolean;
        data?: { items: WorkspaceNoteDto[]; pagination: { totalCount: number } };
      };
      if (json.success && json.data) {
        setNotes(json.data.items);
        emitTargetSync(json.data.pagination.totalCount);
        return json.data.items;
      }
      return null;
    } catch {
      setLoadError(loadErrorMessage);
      return null;
    } finally {
      setLoading(false);
    }
  }, [isSignedIn, targetQuery, loadErrorMessage, emitTargetSync]);

  useEffect(() => {
    if (!isSignedIn) {
      setLoading(false);
      return;
    }
    void fetchNotes();
  }, [isSignedIn, fetchNotes]);

  const handleCreateNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draftContent.trim();
    if (!trimmed || creating) {
      return;
    }
    setCreating(true);
    try {
      const res = await fetch("/api/v1/workspace/notes", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...targetPayload,
          content: trimmed,
        }),
      });
      if (!res.ok) {
        throw new Error("Create note failed");
      }
      const json = (await res.json()) as {
        success: boolean;
        data?: { note: WorkspaceNoteDto };
      };
      const created = json.data?.note;
      if (created) {
        setNotes((prev) => {
          const next = [created, ...prev];
          emitTargetSync(next.length);
          return next;
        });
        setDraftContent("");
        toast({
          variant: "success",
          title: t("notes.createdToast"),
        });
      }
    } catch {
      toast({
        variant: "error",
        title: t("common.mutationError"),
      });
    } finally {
      setCreating(false);
    }
  };

  const startEdit = (note: WorkspaceNoteDto) => {
    setEditingNoteId(note.id);
    setEditingContent(note.content);
    setEditingExpectedUpdatedAt(note.updatedAt);
    setConflictActive(false);
  };

  const cancelEdit = () => {
    setEditingNoteId(null);
    setEditingContent("");
    setEditingExpectedUpdatedAt(null);
    setConflictActive(false);
  };

  const handleSaveEdit = async (noteId: string) => {
    const trimmed = editingContent.trim();
    if (!trimmed || !editingExpectedUpdatedAt || savingEdit) {
      return;
    }
    setSavingEdit(true);
    setConflictActive(false);
    try {
      const res = await fetch(
        `/api/v1/workspace/notes/${encodeURIComponent(noteId)}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            content: trimmed,
            expectedUpdatedAt: editingExpectedUpdatedAt,
          }),
        },
      );

      if (res.status === 409) {
        setConflictActive(true);
        return;
      }

      if (!res.ok) {
        throw new Error("Update note failed");
      }

      const json = (await res.json()) as {
        success: boolean;
        data?: { note: WorkspaceNoteDto };
      };
      const updated = json.data?.note;
      if (updated) {
        setNotes((prev) =>
          prev.map((item) => (item.id === updated.id ? updated : item)),
        );
        cancelEdit();
        toast({
          variant: "success",
          title: t("notes.updatedToast"),
        });
      }
    } catch {
      toast({
        variant: "error",
        title: t("common.mutationError"),
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleReloadLatestAfterConflict = async (noteId: string) => {
    const freshItems = await fetchNotes();
    setConflictActive(false);
    const fresh = freshItems?.find((item) => item.id === noteId);
    if (fresh) {
      setEditingExpectedUpdatedAt(fresh.updatedAt);
      setEditingContent(fresh.content);
    } else {
      cancelEdit();
    }
  };

  const handleDeleteNote = async (noteId: string) => {
    if (deletingId) {
      return;
    }
    setDeletingId(noteId);
    try {
      const res = await fetch(
        `/api/v1/workspace/notes/${encodeURIComponent(noteId)}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        throw new Error("Delete note failed");
      }
      setNotes((prev) => {
        const next = prev.filter((item) => item.id !== noteId);
        emitTargetSync(next.length);
        return next;
      });
      if (editingNoteId === noteId) {
        cancelEdit();
      }
      toast({
        variant: "info",
        title: t("notes.deletedToast"),
      });
    } catch {
      toast({
        variant: "error",
        title: t("common.mutationError"),
      });
    } finally {
      setDeletingId(null);
    }
  };

  const targetLabel =
    targetType === "PAPER" ? t("common.paperBadge") : t("common.deepDiveBadge");

  return (
    <section
      id="workspace-notes-panel"
      data-testid="workspace-notes-panel"
      className="mt-8"
    >
      <Card className="bg-surface-elevated">
        <CardHeader className="space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-h3 text-foreground">
              {t("notes.heading")}
            </CardTitle>
            <Badge variant="outline">
              <Lock className="h-3 w-3" aria-hidden="true" />
              <span>{t("common.privateLabel")}</span>
            </Badge>
          </div>
          <CardDescription>{t("notes.subtitle")}</CardDescription>
        </CardHeader>

        <CardContent className="space-y-6">
          {!isSignedIn ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface p-4">
              <p className="text-body-sm text-muted-foreground">
                {t("notes.guestNotice", { target: targetLabel })}
              </p>
              <Button asChild variant="secondary" size="sm">
                <Link
                  href={`/login?callbackUrl=${encodeURIComponent(callbackPath)}`}
                >
                  <LogIn className="h-4 w-4" aria-hidden="true" />
                  <span>{t("common.signInCta")}</span>
                </Link>
              </Button>
            </div>
          ) : (
            <>
              <form onSubmit={handleCreateNote} className="space-y-2.5">
                <Textarea
                  value={draftContent}
                  onChange={(e) => setDraftContent(e.target.value)}
                  placeholder={t("notes.placeholder")}
                  rows={4}
                  maxLength={NOTE_CONTENT_MAX_LENGTH}
                  disabled={creating}
                  data-testid="workspace-note-create-input"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-caption tabular-nums text-fg-tertiary">
                    {t("notes.charCount", {
                      count: draftContent.length,
                      max: NOTE_CONTENT_MAX_LENGTH,
                    })}
                  </span>
                  <Button
                    type="submit"
                    variant="default"
                    size="sm"
                    disabled={!draftContent.trim() || creating}
                    loading={creating}
                    data-testid="workspace-note-create-submit"
                  >
                    {t("notes.createSubmit")}
                  </Button>
                </div>
              </form>

              {loading ? (
                <div className="flex items-center gap-2 py-4 text-body-sm text-muted-foreground">
                  <Loader2
                    className="h-4 w-4 animate-spin"
                    aria-hidden="true"
                  />
                  <span>{t("common.loading")}</span>
                </div>
              ) : loadError ? (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-danger-border bg-danger-soft p-3 text-body-sm text-danger"
                >
                  <span>{loadError}</span>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => void fetchNotes()}
                  >
                    {t("common.retry")}
                  </Button>
                </div>
              ) : notes.length === 0 ? (
                <p
                  data-testid="workspace-notes-empty"
                  className="text-body-sm text-muted-foreground"
                >
                  {t("notes.empty")}
                </p>
              ) : (
                <div className="space-y-3" data-testid="workspace-notes-list">
                  {notes.map((note) => {
                    const isEditing = editingNoteId === note.id;
                    return (
                      <div
                        key={note.id}
                        data-testid="workspace-note-card"
                        className="rounded-lg border border-border bg-surface p-4"
                      >
                        {isEditing ? (
                          <div className="space-y-3">
                            {conflictActive ? (
                              <div
                                role="alert"
                                data-testid="workspace-note-conflict-banner"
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
                                  data-testid="workspace-note-reload-latest"
                                  onClick={() =>
                                    void handleReloadLatestAfterConflict(note.id)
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
                              value={editingContent}
                              onChange={(e) => setEditingContent(e.target.value)}
                              rows={4}
                              maxLength={NOTE_CONTENT_MAX_LENGTH}
                              disabled={savingEdit}
                              data-testid="workspace-note-edit-input"
                            />
                            <div className="flex flex-wrap items-center justify-end gap-2">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={savingEdit}
                                onClick={cancelEdit}
                              >
                                {t("common.cancel")}
                              </Button>
                              <Button
                                type="button"
                                variant="default"
                                size="sm"
                                disabled={!editingContent.trim() || savingEdit}
                                loading={savingEdit}
                                data-testid="workspace-note-edit-save"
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
                            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5 text-caption text-fg-tertiary">
                              <span>
                                {t("notes.updatedAtLabel", {
                                  date: formatNoteDate(note.updatedAt, locale),
                                })}
                              </span>
                              <div className="flex items-center gap-1.5">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  data-testid="workspace-note-edit-trigger"
                                  onClick={() => startEdit(note)}
                                >
                                  <Pencil
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  />
                                  <span>{t("common.edit")}</span>
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  disabled={deletingId === note.id}
                                  data-testid="workspace-note-delete-trigger"
                                  onClick={() => void handleDeleteNote(note.id)}
                                >
                                  <Trash2
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  />
                                  <span>{t("common.delete")}</span>
                                </Button>
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
