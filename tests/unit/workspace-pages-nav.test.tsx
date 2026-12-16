import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../messages/en.json";
import idMessages from "../../messages/id.json";

const { redirectMock, getHeaderSessionUserMock } = vi.hoisted(() => ({
  redirectMock: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  getHeaderSessionUserMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
  }),
  redirect: redirectMock,
  notFound: vi.fn(),
}));

vi.mock("next-auth/react", () => ({
  signOut: vi.fn().mockResolvedValue({ url: "/en" }),
}));

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: vi.fn().mockResolvedValue((k: string) => k),
}));

vi.mock("@/lib/auth/session", () => ({
  getHeaderSessionUser: getHeaderSessionUserMock,
}));

vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/my-research",
  Link: ({
    href,
    children,
    ...rest
  }: AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
    children: ReactNode;
  }) => (
    <a href={`/en${href === "/" ? "" : href}`} {...rest}>
      {children}
    </a>
  ),
}));

import MyResearchPage from "@/app/[locale]/my-research/page";
import { PublicShell } from "@/components/layout/public-shell";
import { BookmarksPageClient } from "@/components/workspace/bookmarks-page-client";
import { CollectionsListClient } from "@/components/workspace/collections-list-client";
import { MyResearchHubClient } from "@/components/workspace/my-research-hub-client";
import { TooltipProvider } from "@/components/ui/tooltip";

const PAPER_ID = "11111111-1111-4111-8111-111111111111";
const COLLECTION_ID = "22222222-2222-4222-8222-222222222222";

function renderWithIntl(locale: "id" | "en", ui: ReactNode) {
  return render(
    <NextIntlClientProvider
      locale={locale}
      messages={locale === "en" ? enMessages : idMessages}
    >
      <TooltipProvider>{ui}</TooltipProvider>
    </NextIntlClientProvider>,
  );
}

describe("Phase 2.5 Gate 4: Workspace Pages & Activated Navigation", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("activates My Research, Collections, and Bookmarks links while preserving 3 desktop primary links and disabled placeholders", () => {
    renderWithIntl(
      "en",
      <PublicShell
        user={{
          id: "user-1",
          name: "Ajeng",
          email: "ajeng@knowvia.local",
          image: null,
          roles: ["USER"],
        }}
      >
        <div>Body</div>
      </PublicShell>,
    );

    const primaryNav = screen.getByRole("navigation", {
      name: "Primary navigation",
    });
    expect(primaryNav.querySelectorAll("a")).toHaveLength(3);

    fireEvent.click(screen.getByRole("button", { name: "Open navigation menu" }));

    const myResearchLinks = screen.getAllByRole("link", {
      name: "My Research",
    });
    expect(myResearchLinks.length).toBeGreaterThanOrEqual(1);
    expect(myResearchLinks[0]).toHaveAttribute("href", "/en/my-research");

    const collectionsLinks = screen.getAllByRole("link", {
      name: "Collections",
    });
    expect(collectionsLinks[0]).toHaveAttribute("href", "/en/collections");

    const bookmarksLinks = screen.getAllByRole("link", { name: "Bookmarks" });
    expect(bookmarksLinks[0]).toHaveAttribute("href", "/en/bookmarks");

    const researchLabDisabled = screen
      .getAllByText("Research Lab")
      .find((el) => el.closest('[aria-disabled="true"]'));
    expect(researchLabDisabled).toBeTruthy();
  });

  it("redirects unauthenticated SSR requests to localized login with callbackUrl", async () => {
    getHeaderSessionUserMock.mockResolvedValueOnce(null);

    await expect(
      MyResearchPage({
        params: Promise.resolve({ locale: "id" }),
        searchParams: Promise.resolve({}),
      }),
    ).rejects.toThrow(
      `NEXT_REDIRECT:/id/login?callbackUrl=${encodeURIComponent("/id/my-research")}`,
    );
  });

  it("filters Bookmarks and removes items interactively", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            items: [],
            pagination: {
              page: 1,
              perPage: 20,
              totalCount: 0,
              hasNextPage: false,
            },
          },
        }),
        { status: 200 },
      ),
    );

    renderWithIntl(
      "en",
      <BookmarksPageClient
        initialItems={[
          {
            id: "bm-1",
            targetType: "PAPER",
            paperId: PAPER_ID,
            deepDiveId: null,
            createdAt: "2026-12-16T00:00:00.000Z",
            paper: {
              id: PAPER_ID,
              title: "Sleep Spindles and Memory Consolidation",
              doi: "10.1000/sleep",
              publicationYear: 2025,
              journalName: "Nature Neuroscience",
              openAccess: true,
              authors: ["Dr. A"],
            },
            deepDive: null,
          },
        ]}
        initialPagination={{
          page: 1,
          perPage: 20,
          totalCount: 1,
          hasNextPage: false,
        }}
      />,
    );

    expect(
      screen.getByText("Sleep Spindles and Memory Consolidation"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("bookmark-filter-deep_dive"));
    await waitFor(() => {
      expect(screen.getByTestId("bookmarks-empty")).toBeInTheDocument();
    });
  });

  it("creates PRIVATE-only collections in CollectionsListClient and renders MyResearchHub tabs safely", async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/api/v1/workspace/collections")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              collection: {
                id: COLLECTION_ID,
                name: "Cognitive Meta-Analyses",
                description: null,
                visibility: "PRIVATE",
                itemCount: 0,
                createdAt: "2026-12-16T00:00:00.000Z",
                updatedAt: "2026-12-16T00:00:00.000Z",
              },
            },
          }),
          { status: 201 },
        );
      }
      if (url.includes("/api/v1/workspace/collections?")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              items: [
                {
                  id: COLLECTION_ID,
                  name: "Cognitive Meta-Analyses",
                  description: null,
                  visibility: "PRIVATE",
                  itemCount: 0,
                  createdAt: "2026-12-16T00:00:00.000Z",
                  updatedAt: "2026-12-16T00:00:00.000Z",
                },
              ],
              pagination: {
                page: 1,
                perPage: 20,
                totalCount: 1,
                hasNextPage: false,
              },
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes("/api/v1/workspace/files")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              items: [
                {
                  id: "file-1",
                  paperId: PAPER_ID,
                  originalFilename: "my-private-draft.pdf",
                  mimeType: "application/pdf",
                  fileSize: 1_048_576,
                  accessType: "USER_UPLOAD",
                  scanStatus: "CLEAN",
                  extractionStatus: "COMPLETED",
                  ready: true,
                  createdAt: "2026-12-16T00:00:00.000Z",
                  paper: {
                    id: PAPER_ID,
                    title: "Sleep Spindles Paper",
                    doi: null,
                    publicationYear: 2025,
                  },
                },
              ],
              pagination: {
                page: 1,
                perPage: 20,
                totalCount: 1,
                hasNextPage: false,
              },
              quota: {
                fileCount: 1,
                maxFiles: 25,
                totalBytes: 1_048_576,
                maxBytes: 262_144_000,
              },
            },
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            items: [],
            pagination: {
              page: 1,
              perPage: 20,
              totalCount: 0,
              hasNextPage: false,
            },
          },
        }),
        { status: 200 },
      );
    });

    renderWithIntl(
      "en",
      <CollectionsListClient
        initialItems={[]}
        initialPagination={{
          page: 1,
          perPage: 20,
          totalCount: 0,
          hasNextPage: false,
        }}
      />,
    );

    expect(screen.getByText("Private Only (Phase 2.5)")).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("collection-create-name"), {
      target: { value: "Cognitive Meta-Analyses" },
    });
    fireEvent.click(screen.getByTestId("collection-create-submit"));

    await waitFor(() => {
      expect(screen.getByText("Cognitive Meta-Analyses")).toBeInTheDocument();
    });

    cleanup();

    renderWithIntl(
      "en",
      <MyResearchHubClient
        initialTab="files"
        initialSummary={{
          counts: {
            collections: 1,
            bookmarks: 2,
            notes: 3,
            readingHistory: 4,
            uploadedFiles: 1,
          },
          recentCollections: [],
          recentBookmarks: [],
          recentNotes: [],
          recentHistory: [],
          quota: {
            fileCount: 1,
            maxFiles: 25,
            totalBytes: 1_048_576,
            maxBytes: 262_144_000,
          },
        }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("my-private-draft.pdf")).toBeInTheDocument();
      expect(screen.getByText("Verified Clean")).toBeInTheDocument();
    });
  });
});
