"use client";

import { useState, useTransition, type FormEvent } from "react";
import { Search, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface QuestionSearchBarProps {
  initialQuery?: string;
  activeTopicSlug?: string | null;
}

export function QuestionSearchBar({
  initialQuery = "",
  activeTopicSlug = null,
}: QuestionSearchBarProps) {
  const locale = useLocale();
  const router = useRouter();
  const t = useTranslations("explore.search");
  const [query, setQuery] = useState(initialQuery);
  const [isPending, startTransition] = useTransition();

  function navigateWithQuery(nextQuery: string) {
    const params = new URLSearchParams();
    if (activeTopicSlug) {
      params.set("topic", activeTopicSlug);
    }
    const trimmed = nextQuery.trim();
    if (trimmed.length > 0) {
      params.set("q", trimmed);
    }
    const qs = params.toString();
    const targetUrl = qs.length > 0 ? `/${locale}?${qs}` : `/${locale}`;
    startTransition(() => {
      router.push(targetUrl);
    });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    navigateWithQuery(query);
  }

  function handleClear() {
    setQuery("");
    navigateWithQuery("");
  }

  return (
    <form
      onSubmit={handleSubmit}
      role="search"
      aria-label={t("ariaLabel")}
      className="space-y-2.5"
    >
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-fg-tertiary"
            aria-hidden="true"
          />
          <Input
            id="explore-search-input"
            name="q"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("placeholder")}
            aria-label={t("ariaLabel")}
            disabled={isPending}
            className="pr-10 pl-10"
          />
          {query.length > 0 ? (
            <button
              type="button"
              onClick={handleClear}
              aria-label={t("clearLabel")}
              className="absolute top-1/2 right-2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <Button
          type="submit"
          variant="default"
          loading={isPending}
          className="sm:shrink-0"
        >
          <span>{t("submitLabel")}</span>
        </Button>
      </div>

      <p className="text-caption text-fg-tertiary">{t("capabilityNote")}</p>
    </form>
  );
}
