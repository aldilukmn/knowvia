"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { AlertCircle, AlertTriangle, RotateCcw, Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import type {
  ParsedUnifiedPaperSearchQuery,
  UnifiedPaperSearchResponse,
} from "@/lib/research/search/search.types";
import { PaperResultCard } from "./paper-result-card";

interface ResearchLibraryClientProps {
  initialData: UnifiedPaperSearchResponse;
}

function buildSearchUrlParams(q: ParsedUnifiedPaperSearchQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (q.q.trim().length > 0) params.set("q", q.q.trim());
  if (q.page > 1) params.set("page", String(q.page));
  if (q.perPage !== 10) params.set("perPage", String(q.perPage));
  if (q.sort !== "relevance") params.set("sort", q.sort);
  if (q.yearFrom !== undefined) params.set("yearFrom", String(q.yearFrom));
  if (q.yearTo !== undefined) params.set("yearTo", String(q.yearTo));
  if (q.openAccess === "true") params.set("openAccess", "true");
  return params;
}

export function ResearchLibraryClient({
  initialData,
}: ResearchLibraryClientProps) {
  const t = useTranslations("papers");

  const [data, setData] = useState<UnifiedPaperSearchResponse>(initialData);
  const [queryText, setQueryText] = useState(initialData.query.q);
  const [yearFrom, setYearFrom] = useState(
    initialData.query.yearFrom !== undefined
      ? String(initialData.query.yearFrom)
      : "",
  );
  const [yearTo, setYearTo] = useState(
    initialData.query.yearTo !== undefined
      ? String(initialData.query.yearTo)
      : "",
  );
  const [openAccess, setOpenAccess] = useState<"all" | "true">(
    initialData.query.openAccess,
  );
  const [sort, setSort] = useState<"relevance" | "cited_by_count" | "publication_date">(
    initialData.query.sort,
  );
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    requestSeqRef.current += 1;

    setIsLoading(false);
    setErrorMessage(null);
    setData(initialData);
    setQueryText(initialData.query.q);
    setYearFrom(
      initialData.query.yearFrom !== undefined
        ? String(initialData.query.yearFrom)
        : "",
    );
    setYearTo(
      initialData.query.yearTo !== undefined
        ? String(initialData.query.yearTo)
        : "",
    );
    setOpenAccess(initialData.query.openAccess);
    setSort(initialData.query.sort);
  }, [initialData]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  async function executeSearch(
    nextQuery: ParsedUnifiedPaperSearchQuery,
    syncUrl: boolean = true,
  ) {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const requestId = ++requestSeqRef.current;

    setIsLoading(true);
    setErrorMessage(null);

    const urlParams = buildSearchUrlParams(nextQuery);
    const qs = urlParams.toString();

    if (syncUrl && typeof window !== "undefined") {
      const nextHref = qs
        ? `${window.location.pathname}?${qs}`
        : window.location.pathname;
      window.history.replaceState(window.history.state, "", nextHref);
    }

    try {
      const response = await fetch(
        qs ? `/api/v1/papers/search?${qs}` : "/api/v1/papers/search",
        {
          method: "GET",
          headers: { Accept: "application/json" },
          signal: controller.signal,
        },
      );

      if (requestId !== requestSeqRef.current || controller.signal.aborted) {
        return;
      }

      const json = (await response.json()) as {
        success: boolean;
        data?: UnifiedPaperSearchResponse;
        error?: { message?: string };
      };

      if (requestId !== requestSeqRef.current || controller.signal.aborted) {
        return;
      }

      if (!response.ok || !json.success || !json.data) {
        setErrorMessage(
          json.error?.message || t("states.errorDescription"),
        );
        return;
      }

      setData(json.data);
      setQueryText(json.data.query.q);
      setYearFrom(
        json.data.query.yearFrom !== undefined
          ? String(json.data.query.yearFrom)
          : "",
      );
      setYearTo(
        json.data.query.yearTo !== undefined
          ? String(json.data.query.yearTo)
          : "",
      );
      setOpenAccess(json.data.query.openAccess);
      setSort(json.data.query.sort);
    } catch (error) {
      if (
        (error instanceof Error && error.name === "AbortError") ||
        requestId !== requestSeqRef.current ||
        controller.signal.aborted
      ) {
        return;
      }
      setErrorMessage(t("states.errorDescription"));
    } finally {
      if (requestId === requestSeqRef.current) {
        setIsLoading(false);
      }
    }
  }

  function buildFormQuery(targetPage: number): ParsedUnifiedPaperSearchQuery {
    const parsedYearFrom =
      yearFrom.trim().length > 0 ? Number.parseInt(yearFrom.trim(), 10) : undefined;
    const parsedYearTo =
      yearTo.trim().length > 0 ? Number.parseInt(yearTo.trim(), 10) : undefined;

    return {
      q: queryText.trim(),
      page: targetPage,
      perPage: data.query.perPage,
      sort,
      yearFrom: Number.isInteger(parsedYearFrom) ? parsedYearFrom : undefined,
      yearTo: Number.isInteger(parsedYearTo) ? parsedYearTo : undefined,
      openAccess,
    };
  }

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void executeSearch(buildFormQuery(1));
  }

  function handleResetFilters() {
    setQueryText("");
    setYearFrom("");
    setYearTo("");
    setOpenAccess("all");
    setSort("relevance");
    void executeSearch({
      q: "",
      page: 1,
      perPage: 10,
      sort: "relevance",
      openAccess: "all",
    });
  }

  return (
    <div className="space-y-8">
      <section className="rounded-xl border border-border bg-surface p-6 shadow-[var(--shadow-xs)] md:p-8">
        <p className="text-label uppercase tracking-wider text-primary">
          {t("eyebrow")}
        </p>
        <h1 className="mt-2 max-w-3xl text-h1 text-foreground">
          {t("heading")}
        </h1>
        <p className="mt-3 max-w-2xl text-body text-muted-foreground">
          {t("description")}
        </p>

        <form onSubmit={handleSearchSubmit} className="mt-6 space-y-4">
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-fg-tertiary"
                aria-hidden="true"
              />
              <Input
                value={queryText}
                onChange={(event) => setQueryText(event.target.value)}
                placeholder={t("searchPlaceholder")}
                aria-label={t("searchLabel")}
                data-testid="papers-search-input"
                className="h-11 pl-10 text-base md:text-sm"
              />
            </div>
            <Button
              type="submit"
              data-testid="papers-search-submit"
              className="h-11 px-6"
              disabled={isLoading}
            >
              {t("searchButton")}
            </Button>
          </div>

          <div className="grid gap-3 pt-1 sm:grid-cols-2 lg:grid-cols-5">
            <div className="space-y-1.5">
              <Label htmlFor="papers-year-from" className="text-caption">
                {t("filters.yearFromLabel")}
              </Label>
              <Input
                id="papers-year-from"
                type="number"
                min={1800}
                max={2100}
                inputMode="numeric"
                value={yearFrom}
                onChange={(event) => setYearFrom(event.target.value)}
                placeholder={t("filters.yearFromPlaceholder")}
                data-testid="papers-filter-year-from"
                className="h-10 text-base md:text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="papers-year-to" className="text-caption">
                {t("filters.yearToLabel")}
              </Label>
              <Input
                id="papers-year-to"
                type="number"
                min={1800}
                max={2100}
                inputMode="numeric"
                value={yearTo}
                onChange={(event) => setYearTo(event.target.value)}
                placeholder={t("filters.yearToPlaceholder")}
                data-testid="papers-filter-year-to"
                className="h-10 text-base md:text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="papers-open-access" className="text-caption">
                {t("filters.openAccessLabel")}
              </Label>
              <select
                id="papers-open-access"
                value={openAccess}
                onChange={(event) => {
                  const nextVal = event.target.value === "true" ? "true" : "all";
                  setOpenAccess(nextVal);
                  void executeSearch({
                    ...buildFormQuery(1),
                    openAccess: nextVal,
                  });
                }}
                data-testid="papers-filter-open-access"
                className="flex h-10 w-full rounded-md border border-border-control bg-surface-elevated px-3 text-base text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:text-sm"
              >
                <option value="all">{t("filters.openAccessAll")}</option>
                <option value="true">{t("filters.openAccessOnly")}</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="papers-sort" className="text-caption">
                {t("filters.sortLabel")}
              </Label>
              <select
                id="papers-sort"
                value={sort}
                onChange={(event) => {
                  const rawSort = event.target.value;
                  const nextSort =
                    rawSort === "cited_by_count" || rawSort === "publication_date"
                      ? rawSort
                      : "relevance";
                  setSort(nextSort);
                  void executeSearch({
                    ...buildFormQuery(1),
                    sort: nextSort,
                  });
                }}
                data-testid="papers-sort-select"
                className="flex h-10 w-full rounded-md border border-border-control bg-surface-elevated px-3 text-base text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:text-sm"
              >
                <option value="relevance">{t("filters.sortRelevance")}</option>
                <option value="cited_by_count">
                  {t("filters.sortCitations")}
                </option>
                <option value="publication_date">
                  {t("filters.sortNewest")}
                </option>
              </select>
            </div>

            <div className="flex items-end gap-2">
              <Button
                type="submit"
                variant="secondary"
                className="h-10 flex-1"
                disabled={isLoading}
                data-testid="papers-apply-filters"
              >
                {t("filters.applyFilters")}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="h-10"
                onClick={handleResetFilters}
                disabled={isLoading}
                aria-label={t("resetFilters")}
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </form>
      </section>

      {data.sources.external.status === "DEGRADED" ? (
        <div
          role="status"
          data-testid="papers-external-degraded-banner"
          className="rounded-lg border border-warning-border bg-warning-soft p-4 text-warning"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="space-y-1">
              <p className="text-sm font-medium">{t("states.degradedTitle")}</p>
              <p className="text-caption text-foreground">
                {t("states.degradedDescription")}
              </p>
            </div>
          </div>
        </div>
      ) : null}

      {errorMessage ? (
        <div
          role="alert"
          data-testid="papers-error-state"
          className="rounded-lg border border-destructive-border bg-destructive-soft p-5 text-destructive"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div className="space-y-1">
                <p className="text-sm font-medium">{t("states.errorTitle")}</p>
                <p className="text-caption text-foreground">{errorMessage}</p>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void executeSearch(buildFormQuery(data.query.page))}
            >
              {t("actions.retry")}
            </Button>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 text-caption text-fg-tertiary">
        <div className="flex flex-wrap items-center gap-3">
          <span>
            {t("metrics.internalCount", {
              count: data.sources.internal.count,
            })}
          </span>
          {data.sources.external.status === "OK" ? (
            <span>
              ·{" "}
              {t("metrics.externalCount", {
                count: data.sources.external.count,
              })}
            </span>
          ) : null}
          {data.deduplicatedCount > 0 ? (
            <span data-testid="papers-dedup-note">
              ·{" "}
              {t("metrics.deduplicatedNote", {
                count: data.deduplicatedCount,
              })}
            </span>
          ) : null}
        </div>
        <span>
          {t("states.pageIndicator", { page: data.pagination.page })}
        </span>
      </div>

      {isLoading ? (
        <div className="grid gap-5 md:grid-cols-2" aria-busy="true">
          <span className="sr-only">{t("states.loadingTitle")}</span>
          {Array.from({ length: 4 }).map((_, idx) => (
            <Skeleton key={idx} className="h-56 w-full rounded-xl" />
          ))}
        </div>
      ) : data.items.length === 0 ? (
        <div
          data-testid="papers-empty-state"
          className="rounded-xl border border-dashed border-border-strong bg-surface p-10 text-center"
        >
          <h2 className="text-h3 text-foreground">{t("states.emptyTitle")}</h2>
          <p className="mx-auto mt-2 max-w-md text-body-sm text-muted-foreground">
            {t("states.emptyDescription")}
          </p>
        </div>
      ) : (
        <div
          data-testid="papers-results-grid"
          className="grid gap-5 md:grid-cols-2"
        >
          {data.items.map((item) => (
            <PaperResultCard key={item.resultKey} item={item} />
          ))}
        </div>
      )}

      <nav
        aria-label="Pagination"
        className="flex items-center justify-between border-t border-border pt-5"
      >
        <Button
          type="button"
          variant="outline"
          data-testid="papers-prev-page"
          disabled={isLoading || data.pagination.page <= 1}
          onClick={() =>
            void executeSearch(buildFormQuery(Math.max(1, data.pagination.page - 1)))
          }
        >
          {t("actions.previousPage")}
        </Button>

        <span className="text-caption tabular-nums text-fg-tertiary">
          {t("states.pageIndicator", { page: data.pagination.page })}
        </span>

        <Button
          type="button"
          variant="outline"
          data-testid="papers-next-page"
          disabled={isLoading || !data.pagination.hasNextPage}
          onClick={() =>
            void executeSearch(buildFormQuery(data.pagination.page + 1))
          }
        >
          {t("actions.nextPage")}
        </Button>
      </nav>
    </div>
  );
}
