"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Info, Search } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

export function SearchTriggerDialog() {
  const locale = useLocale();
  const router = useRouter();
  const tNav = useTranslations("nav");
  const tSearch = useTranslations("searchDialog");
  const tCommon = useTranslations("common");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((prev) => !prev);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = query.trim();
    const targetUrl =
      trimmed.length > 0
        ? `/${locale}/papers?q=${encodeURIComponent(trimmed)}`
        : `/${locale}/papers`;
    setOpen(false);
    router.push(targetUrl);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={tNav("searchTrigger")}
        data-testid="navbar-search-trigger"
        className="inline-flex h-11 w-11 shrink-0 items-center justify-center gap-2 rounded-md border border-border-control bg-surface-elevated text-xs font-medium text-muted-foreground transition-colors duration-[var(--duration-fast)] hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:h-10 md:w-auto md:px-3"
      >
        <Search className="h-4 w-4 shrink-0 md:h-3.5 md:w-3.5" aria-hidden="true" />
        <span className="hidden md:inline">{tNav("searchTriggerShort")}</span>
        <kbd className="hidden shrink-0 rounded-sm border border-border bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground lg:inline-flex">
          {tNav("searchShortcut")}
        </kbd>
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent closeLabel={tCommon("close")}>
          <DialogHeader>
            <DialogTitle>{tSearch("title")}</DialogTitle>
            <DialogDescription>{tSearch("description")}</DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-fg-tertiary"
                  aria-hidden="true"
                />
                <Input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={tSearch("placeholder")}
                  aria-label={tSearch("title")}
                  className="pl-9"
                  autoFocus
                />
              </div>
              <Button type="submit">{tSearch("submit")}</Button>
            </div>

            <div className="rounded-lg border border-info-border bg-info-soft p-3.5 text-info">
              <div className="flex items-start gap-2.5">
                <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="text-sm font-medium">{tSearch("noticeTitle")}</p>
                  <p className="text-caption leading-relaxed text-foreground">
                    {tSearch("noticeBody")}
                  </p>
                </div>
              </div>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
