import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import idMessages from "../../messages/id.json";
import { PaperResultCard } from "@/components/papers/paper-result-card";
import { ResearchLibraryClient } from "@/components/papers/research-library-client";
import type {
  UnifiedPaperSearchResponse,
  UnifiedSearchResultItem,
} from "@/lib/research/search/search.types";

vi.mock("@/i18n/navigation", () => ({
  Link: ({
    href,
    children,
    prefetch,
    ...rest
  }: AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
    prefetch?: boolean;
    children: ReactNode;
  }) => (
    <a
      href={href}
      data-prefetch={prefetch === undefined ? "default" : String(prefetch)}
      {...rest}
    >
      {children}
    </a>
  ),
}));

function makeResultItem(
  overrides: Partial<UnifiedSearchResultItem> & { resultKey: string; title: string },
): UnifiedSearchResultItem {
  return {
    sourceStatus: "EXTERNAL",
    identityStatus: "EXTERNAL_NEW",
    paperId: null,
    externalRef: {
      provider: "OPENALEX",
      externalId: "W990001001",
    },
    abstract: "Abstract text.",
    doi: "10.9999/test-paper",
    publicationYear: 2026,
    publicationDate: "2026-03-10",
    publisher: "Open Science Press",
    journalName: "Cognitive STEM Review",
    paperType: "article",
    language: "en",
    authors: [{ name: "Nadia Putri Pratama", orcid: null }],
    citationCount: 0,
    openAccess: null,
    isCurated: false,
    landingPageUrl: "https://example.org/paper",
    sourceUrl: "https://openalex.org/W990001001",
    provider: "OPENALEX",
    retrievedAt: "2026-12-15T12:00:00.000Z",
    deepDiveSlug: null,
    ...overrides,
  };
}

function makeSearchResponse(
  overrides: Partial<UnifiedPaperSearchResponse>,
): UnifiedPaperSearchResponse {
  return {
    query: {
      q: "retrieval",
      page: 1,
      perPage: 10,
      sort: "cited_by_count",
      openAccess: "all",
    },
    items: [],
    pagination: {
      page: 1,
      perPage: 10,
      hasNextPage: true,
      internalTotalCount: 1,
      externalTotalCount: 14,
      combinedTotalCount: null,
    },
    sources: {
      internal: { status: "OK", count: 1 },
      external: {
        provider: "OPENALEX",
        status: "OK",
        count: 10,
        retrievedAt: "2026-12-15T12:00:00.000Z",
      },
    },
    deduplicatedCount: 1,
    ...overrides,
  };
}

interface DeferredFetch {
  url: string;
  signal: AbortSignal | undefined;
  resolveJson: (payload: UnifiedPaperSearchResponse) => void;
}

describe("Phase 2.3.1: ResearchLibraryClient Race Guard & PaperResultCard Prefetch", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    window.history.replaceState(null, "", "/id/papers");
  });

  it("aborts stale requests and ignores late out-of-order responses when user changes page then sort rapidly", async () => {
    window.history.replaceState(null, "", "/id/papers?q=retrieval&page=2&sort=cited_by_count");

    const initialData = makeSearchResponse({
      query: {
        q: "retrieval",
        page: 2,
        perPage: 10,
        sort: "cited_by_count",
        openAccess: "all",
      },
      items: [
        makeResultItem({
          resultKey: "ext:OPENALEX:W990001099",
          externalRef: { provider: "OPENALEX", externalId: "W990001099" },
          title: "Page Two Older Paper",
          citationCount: 12,
        }),
      ],
      pagination: {
        page: 2,
        perPage: 10,
        hasNextPage: false,
        internalTotalCount: 1,
        externalTotalCount: 14,
        combinedTotalCount: null,
      },
    });

    const stalePage1CitedPayload = makeSearchResponse({
      query: {
        q: "retrieval",
        page: 1,
        perPage: 10,
        sort: "cited_by_count",
        openAccess: "all",
      },
      items: [
        makeResultItem({
          resultKey: "ext:OPENALEX:W990001006",
          externalRef: { provider: "OPENALEX", externalId: "W990001006" },
          title: "Longitudinal Memory Retrieval in Physics (Stale Cited)",
          citationCount: 120,
          publicationYear: 2023,
        }),
      ],
    });

    const latestNewestPayload = makeSearchResponse({
      query: {
        q: "retrieval",
        page: 1,
        perPage: 10,
        sort: "publication_date",
        openAccess: "all",
      },
      items: [
        makeResultItem({
          resultKey: "ext:OPENALEX:W990001001",
          externalRef: { provider: "OPENALEX", externalId: "W990001001" },
          title: "Adaptive Retrieval Intervals in Cognitive STEM Curricula",
          citationCount: 0,
          publicationYear: 2026,
        }),
      ],
    });

    const deferredCalls: DeferredFetch[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      return new Promise<Response>((resolve) => {
        deferredCalls.push({
          url,
          signal: init?.signal ?? undefined,
          resolveJson: (payload) => {
            resolve(
              new Response(JSON.stringify({ success: true, data: payload }), {
                status: 200,
                headers: { "Content-Type": "application/json" },
              }),
            );
          },
        });
      });
    });

    render(
      <NextIntlClientProvider locale="id" messages={idMessages}>
        <ResearchLibraryClient initialData={initialData} />
      </NextIntlClientProvider>,
    );

    // 1. User clicks Previous Page while sort is still cited_by_count
    fireEvent.click(screen.getByTestId("papers-prev-page"));
    expect(deferredCalls).toHaveLength(1);
    expect(deferredCalls[0]?.url).toContain("sort=cited_by_count");
    expect(deferredCalls[0]?.signal?.aborted).toBe(false);

    // 2. Before request 1 finishes, user immediately switches sort to publication_date
    fireEvent.change(screen.getByTestId("papers-sort-select"), {
      target: { value: "publication_date" },
    });
    expect(deferredCalls).toHaveLength(2);
    expect(deferredCalls[0]?.signal?.aborted).toBe(true);
    expect(deferredCalls[1]?.url).toContain("sort=publication_date");
    expect(deferredCalls[1]?.signal?.aborted).toBe(false);

    // 3. Newest request completes first
    deferredCalls[1]?.resolveJson(latestNewestPayload);
    await waitFor(() => {
      expect(
        screen.getByTestId("paper-card-ext:OPENALEX:W990001001"),
      ).toBeTruthy();
    });

    // 4. Stale request resolves late -> must NOT overwrite newer sort state or cards
    deferredCalls[0]?.resolveJson(stalePage1CitedPayload);
    await Promise.resolve();
    await Promise.resolve();

    expect(
      screen.getByTestId("paper-card-ext:OPENALEX:W990001001"),
    ).toBeTruthy();
    expect(
      screen.queryByTestId("paper-card-ext:OPENALEX:W990001006"),
    ).toBeNull();
    expect(
      (screen.getByTestId("papers-sort-select") as HTMLSelectElement).value,
    ).toBe("publication_date");
    expect(window.location.search).toContain("sort=publication_date");
  });

  it("disables Next.js link prefetching exclusively on EXTERNAL result cards", () => {
    const externalItem = makeResultItem({
      resultKey: "ext:OPENALEX:W990001001",
      sourceStatus: "EXTERNAL",
      identityStatus: "EXTERNAL_NEW",
      paperId: null,
      externalRef: { provider: "OPENALEX", externalId: "W990001001" },
      title: "External Paper Card",
    });

    const internalItem = makeResultItem({
      resultKey: "paper:50000000-0000-4000-8000-000000000001",
      sourceStatus: "IN_LIBRARY",
      identityStatus: "CANONICAL",
      paperId: "50000000-0000-4000-8000-000000000001",
      externalRef: { provider: "OPENALEX", externalId: "W-KNOWVIA-SAMPLE-001" },
      title: "Internal Canonical Paper Card",
    });

    render(
      <NextIntlClientProvider locale="id" messages={idMessages}>
        <div>
          <PaperResultCard item={externalItem} />
          <PaperResultCard item={internalItem} />
        </div>
      </NextIntlClientProvider>,
    );

    const extTitleLink = screen.getByRole("link", { name: "External Paper Card" });
    const extCtaLink = screen.getByTestId("open-paper-ext:OPENALEX:W990001001");
    expect(extTitleLink.getAttribute("data-prefetch")).toBe("false");
    expect(extCtaLink.getAttribute("data-prefetch")).toBe("false");

    const intTitleLink = screen.getByRole("link", {
      name: "Internal Canonical Paper Card",
    });
    const intCtaLink = screen.getByTestId(
      "open-paper-paper:50000000-0000-4000-8000-000000000001",
    );
    expect(intTitleLink.getAttribute("data-prefetch")).toBe("default");
    expect(intCtaLink.getAttribute("data-prefetch")).toBe("default");
  });
});
