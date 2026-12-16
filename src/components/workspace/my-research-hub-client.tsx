"use client";

import { useCallback, useState } from "react";
import {
  Bookmark,
  FileText,
  FolderKanban,
  History,
  MessageSquareText,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { SafeMarkdown } from "@/components/deep-dive/blocks/safe-markdown";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Link } from "@/i18n/navigation";
import type { WorkspaceSummaryDto } from "@/lib/research/workspace/workspace.types";
import { HubFilesTab } from "./hub-files-tab";
import { HubHistoryTab } from "./hub-history-tab";
import { HubNotesTab } from "./hub-notes-tab";
import {
  formatBytesToMb,
  formatWorkspaceDate,
  resolveDeepDiveTitle,
} from "./workspace-format";

export type HubTabKey = "overview" | "history" | "notes" | "files";

export interface MyResearchHubClientProps {
  initialSummary: WorkspaceSummaryDto;
  initialTab?: HubTabKey;
}

export function MyResearchHubClient({
  initialSummary,
  initialTab = "overview",
}: MyResearchHubClientProps) {
  const t = useTranslations("workspace");
  const locale = useLocale();

  const [activeTab, setActiveTab] = useState<HubTabKey>(initialTab);
  const [summary, setSummary] = useState<WorkspaceSummaryDto>(initialSummary);

  const refreshSummary = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/workspace/summary", {
        method: "GET",
        cache: "no-store",
      });
      if (!res.ok) return;
      const json = (await res.json()) as {
        success: boolean;
        data?: WorkspaceSummaryDto;
      };
      if (json.success && json.data) {
        setSummary(json.data);
      }
    } catch {
      // Keep current snapshot on transient error
    }
  }, []);

  const statCards = [
    {
      label: t("hub.stats.collections"),
      value: summary.counts.collections,
      icon: FolderKanban,
      href: "/collections",
    },
    {
      label: t("hub.stats.bookmarks"),
      value: summary.counts.bookmarks,
      icon: Bookmark,
      href: "/bookmarks",
    },
    {
      label: t("hub.stats.notes"),
      value: summary.counts.notes,
      icon: MessageSquareText,
      tab: "notes" as HubTabKey,
    },
    {
      label: t("hub.stats.history"),
      value: summary.counts.readingHistory,
      icon: History,
      tab: "history" as HubTabKey,
    },
    {
      label: t("hub.stats.uploads"),
      value: summary.counts.uploadedFiles,
      icon: FileText,
      tab: "files" as HubTabKey,
    },
  ];

  return (
    <div className="space-y-8" data-testid="workspace-my-research-page">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-h1 text-foreground">{t("hub.title")}</h1>
          <p className="text-body-sm text-muted-foreground">
            {t("hub.description")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="secondary" size="sm">
            <Link href="/collections">{t("hub.openCollections")}</Link>
          </Button>
          <Button asChild variant="secondary" size="sm">
            <Link href="/bookmarks">{t("hub.openBookmarks")}</Link>
          </Button>
        </div>
      </header>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {statCards.map((stat) => {
          const Icon = stat.icon;
          const cardBody = (
            <Card className="h-full bg-surface-elevated transition-colors hover:border-border-strong">
              <CardContent className="flex items-center justify-between gap-3 p-4">
                <div>
                  <p className="text-caption text-fg-tertiary">{stat.label}</p>
                  <p className="mt-1 text-h2 font-semibold tabular-nums text-foreground">
                    {stat.value}
                  </p>
                </div>
                <Icon className="h-5 w-5 text-primary" aria-hidden="true" />
              </CardContent>
            </Card>
          );
          if (stat.href) {
            return (
              <Link key={stat.label} href={stat.href}>
                {cardBody}
              </Link>
            );
          }
          return (
            <button
              key={stat.label}
              type="button"
              onClick={() => setActiveTab(stat.tab!)}
              className="text-left"
            >
              {cardBody}
            </button>
          );
        })}
      </div>

      <Tabs
        value={activeTab}
        onValueChange={(value) => setActiveTab(value as HubTabKey)}
      >
        <TabsList>
          <TabsTrigger value="overview" data-testid="hub-tab-overview">
            {t("hub.tabs.overview")}
          </TabsTrigger>
          <TabsTrigger value="history" data-testid="hub-tab-history">
            {t("hub.tabs.history")}
          </TabsTrigger>
          <TabsTrigger value="notes" data-testid="hub-tab-notes">
            {t("hub.tabs.notes")}
          </TabsTrigger>
          <TabsTrigger value="files" data-testid="hub-tab-files">
            {t("hub.tabs.files")}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="mt-6 space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="bg-surface">
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="text-h4">
                  {t("hub.recentCollectionsHeading")}
                </CardTitle>
                <Link
                  href="/collections"
                  className="text-caption font-medium text-primary hover:underline"
                >
                  {t("hub.viewAll")}
                </Link>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {summary.recentCollections.length === 0 ? (
                  <p className="text-body-sm text-muted-foreground">
                    {t("hub.emptyOverviewCollections")}
                  </p>
                ) : (
                  summary.recentCollections.map((col) => (
                    <div
                      key={col.id}
                      className="flex items-center justify-between gap-2 rounded-md border border-border/70 px-3 py-2"
                    >
                      <Link
                        href={`/collections/${col.id}`}
                        className="truncate text-body-sm font-medium text-foreground hover:text-primary hover:underline"
                      >
                        {col.name}
                      </Link>
                      <Badge variant="outline" className="tabular-nums">
                        {t("collectionsPage.itemCount", { count: col.itemCount })}
                      </Badge>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card className="bg-surface">
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="text-h4">
                  {t("hub.recentBookmarksHeading")}
                </CardTitle>
                <Link
                  href="/bookmarks"
                  className="text-caption font-medium text-primary hover:underline"
                >
                  {t("hub.viewAll")}
                </Link>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {summary.recentBookmarks.length === 0 ? (
                  <p className="text-body-sm text-muted-foreground">
                    {t("hub.emptyOverviewBookmarks")}
                  </p>
                ) : (
                  summary.recentBookmarks.map((bm) => {
                    const isPaper = bm.targetType === "PAPER" && bm.paper;
                    const href = isPaper
                      ? `/papers/${bm.paper!.id}`
                      : bm.deepDive
                        ? `/deep-dive/${bm.deepDive.slug}`
                        : "/";
                    const title = isPaper
                      ? bm.paper!.title
                      : resolveDeepDiveTitle(bm.deepDive, locale);
                    return (
                      <div
                        key={bm.id}
                        className="flex items-center justify-between gap-2 rounded-md border border-border/70 px-3 py-2"
                      >
                        <Link
                          href={href}
                          className="truncate text-body-sm font-medium text-foreground hover:text-primary hover:underline"
                        >
                          {title}
                        </Link>
                        <Badge variant="outline">
                          {bm.targetType === "PAPER"
                            ? t("common.paperBadge")
                            : t("common.deepDiveBadge")}
                        </Badge>
                      </div>
                    );
                  })
                )}
              </CardContent>
            </Card>

            <Card className="bg-surface">
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="text-h4">
                  {t("hub.recentHistoryHeading")}
                </CardTitle>
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  onClick={() => setActiveTab("history")}
                >
                  {t("hub.viewAll")}
                </Button>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {summary.recentHistory.length === 0 ? (
                  <p className="text-body-sm text-muted-foreground">
                    {t("hub.emptyOverviewHistory")}
                  </p>
                ) : (
                  summary.recentHistory.map((item) => {
                    const isPaper = item.targetType === "PAPER" && item.paper;
                    const href = isPaper
                      ? `/papers/${item.paper!.id}`
                      : item.deepDive
                        ? `/deep-dive/${item.deepDive.slug}`
                        : "/";
                    const title = isPaper
                      ? item.paper!.title
                      : resolveDeepDiveTitle(item.deepDive, locale);
                    return (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 rounded-md border border-border/70 px-3 py-2"
                      >
                        <Link
                          href={href}
                          className="truncate text-body-sm font-medium text-foreground hover:text-primary hover:underline"
                        >
                          {title}
                        </Link>
                        <span className="shrink-0 text-caption text-fg-tertiary">
                          {formatWorkspaceDate(item.lastReadAt, locale)}
                        </span>
                      </div>
                    );
                  })
                )}
              </CardContent>
            </Card>

            <Card className="bg-surface">
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="text-h4">
                  {t("hub.recentNotesHeading")}
                </CardTitle>
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  onClick={() => setActiveTab("notes")}
                >
                  {t("hub.viewAll")}
                </Button>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {summary.recentNotes.length === 0 ? (
                  <p className="text-body-sm text-muted-foreground">
                    {t("hub.emptyOverviewNotes")}
                  </p>
                ) : (
                  summary.recentNotes.map((note) => (
                    <div
                      key={note.id}
                      className="rounded-md border border-border/70 px-3 py-2 text-body-sm"
                    >
                      <p className="mb-1 text-caption font-medium text-fg-tertiary">
                        {note.targetTitle}
                      </p>
                      <div className="line-clamp-2 text-foreground">
                        <SafeMarkdown content={note.content} />
                      </div>
                    </div>
                  ))
                )}
                <p className="pt-1 text-caption text-fg-tertiary tabular-nums">
                  {t("filesSection.quotaUsage", {
                    count: summary.quota.fileCount,
                    maxFiles: summary.quota.maxFiles,
                    sizeMb: formatBytesToMb(summary.quota.totalBytes),
                    maxMb: formatBytesToMb(summary.quota.maxBytes),
                  })}
                </p>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="history" className="mt-6">
          <HubHistoryTab onHistoryChanged={() => void refreshSummary()} />
        </TabsContent>

        <TabsContent value="notes" className="mt-6">
          <HubNotesTab onNotesChanged={() => void refreshSummary()} />
        </TabsContent>

        <TabsContent value="files" className="mt-6">
          <HubFilesTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}
