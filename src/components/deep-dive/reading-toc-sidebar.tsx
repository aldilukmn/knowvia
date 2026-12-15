"use client";

import { useEffect, useState } from "react";
import { ChevronDown, ListTree } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

export interface TocSectionEntry {
  id: string;
  anchorId: string;
  orderIndex: number;
  label: string;
  sectionType: string;
}

interface ReadingTocSidebarProps {
  entries: readonly TocSectionEntry[];
}

export function ReadingTocSidebar({ entries }: ReadingTocSidebarProps) {
  const t = useTranslations("deepDive.toc");
  const [activeId, setActiveId] = useState<string>(
    entries[0]?.anchorId ?? "",
  );
  const [mobileExpanded, setMobileExpanded] = useState(false);

  useEffect(() => {
    if (entries.length === 0 || typeof IntersectionObserver === "undefined") {
      return;
    }

    const observer = new IntersectionObserver(
      (observed) => {
        for (const item of observed) {
          if (item.isIntersecting) {
            setActiveId(item.target.id);
          }
        }
      },
      {
        rootMargin: "-20% 0px -65% 0px",
        threshold: 0.05,
      },
    );

    for (const entry of entries) {
      const el = document.getElementById(entry.anchorId);
      if (el) {
        observer.observe(el);
      }
    }

    return () => observer.disconnect();
  }, [entries]);

  if (entries.length === 0) {
    return null;
  }

  const listMarkup = (onSelect?: () => void) => (
    <ol className="space-y-1">
      {entries.map((entry, idx) => {
        const isActive = activeId === entry.anchorId;
        return (
          <li key={entry.id}>
            <a
              href={`#${entry.anchorId}`}
              onClick={() => {
                setActiveId(entry.anchorId);
                onSelect?.();
              }}
              aria-current={isActive ? "location" : undefined}
              className={cn(
                "flex items-start gap-2 rounded-md px-2.5 py-2 text-body-sm transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                isActive
                  ? "bg-primary-soft font-medium text-primary"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <span className="mt-0.5 shrink-0 font-mono text-xs tabular-nums text-fg-tertiary">
                {idx + 1}.
              </span>
              <span className="leading-snug">{entry.label}</span>
            </a>
          </li>
        );
      })}
    </ol>
  );

  return (
    <>
      {/* Mobile & Compact Desktop (< 1200px): collapsible TOC panel */}
      <div className="mb-6 rounded-lg border border-sidebar-border bg-sidebar p-3 text-sidebar-foreground min-[1200px]:hidden">
        <button
          type="button"
          aria-expanded={mobileExpanded}
          onClick={() => setMobileExpanded((prev) => !prev)}
          className="flex min-h-10 w-full items-center justify-between gap-2 rounded-md px-2 text-left text-sm font-medium text-foreground hover:bg-muted"
        >
          <span className="flex items-center gap-2">
            <ListTree className="h-4 w-4 text-primary" aria-hidden="true" />
            <span>{t("heading")}</span>
          </span>
          <ChevronDown
            className={cn(
              "h-4 w-4 text-muted-foreground transition-transform duration-[var(--duration-fast)]",
              mobileExpanded && "rotate-180",
            )}
            aria-hidden="true"
          />
        </button>

        {mobileExpanded ? (
          <nav aria-label={t("heading")} className="mt-2 border-t border-border pt-2">
            {listMarkup(() => setMobileExpanded(false))}
          </nav>
        ) : null}
      </div>

      {/* Wide Desktop (>= 1200px): secondary sticky sidebar (240px) */}
      <aside
        aria-label={t("heading")}
        className="hidden w-[240px] shrink-0 min-[1200px]:block"
      >
        <div className="sticky top-28 rounded-lg border border-sidebar-border bg-sidebar p-4 text-sidebar-foreground">
          <p className="text-label mb-3 text-fg-tertiary">{t("heading")}</p>
          <nav aria-label={t("heading")}>{listMarkup()}</nav>
        </div>
      </aside>
    </>
  );
}
