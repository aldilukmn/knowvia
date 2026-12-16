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
import {
  resetReadingHistoryPingCache,
  WorkspaceItemActions,
} from "@/components/workspace/workspace-item-actions";
import { WorkspaceNotesPanel } from "@/components/workspace/workspace-notes-panel";

vi.mock("@/i18n/navigation", () => ({
  Link: ({
    href,
    children,
    ...rest
  }: AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
    children: ReactNode;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const PAPER_ID = "11111111-1111-4111-8111-111111111111";
const DEEP_DIVE_ID = "22222222-2222-4222-8222-222222222222";
const COLLECTION_ID = "33333333-3333-4333-8333-333333333333";
const NOTE_ID = "44444444-4444-4444-8444-444444444444";

function renderWithEn(ui: ReactNode) {
  return render(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      {ui}
    </NextIntlClientProvider>,
  );
}

describe("Phase 2.5 Gate 3: Contextual Reader Actions & Notes Panels", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    resetReadingHistoryPingCache();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("renders guest sign-in CTAs with callbackUrl and zero workspace fetches for unauthenticated users", () => {
    renderWithEn(
      <>
        <WorkspaceItemActions
          targetType="PAPER"
          targetId={PAPER_ID}
          isSignedIn={false}
          callbackPath={`/en/papers/${PAPER_ID}`}
        />
        <WorkspaceNotesPanel
          targetType="PAPER"
          targetId={PAPER_ID}
          isSignedIn={false}
          callbackPath={`/en/papers/${PAPER_ID}`}
        />
      </>,
    );

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByTestId("workspace-guest-actions")).toBeInTheDocument();
    const links = screen.getAllByRole("link", { name: /sign in to save/i });
    expect(links.length).toBeGreaterThanOrEqual(2);
    expect(links[0]).toHaveAttribute(
      "href",
      `/login?callbackUrl=${encodeURIComponent(`/en/papers/${PAPER_ID}`)}`,
    );
    expect(
      screen.queryByTestId("workspace-collection-trigger"),
    ).not.toBeInTheDocument();
  });

  it("records reading history once, toggles Paper bookmark, and opens Collection picker only on PAPER", async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/reading-history") && init?.method === "POST") {
        return new Response(
          JSON.stringify({ success: true, data: { id: "h1", lastReadAt: "2026-12-16T00:00:00.000Z" } }),
          { status: 200 },
        );
      }
      if (url.includes("/target-state?")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              targetType: "PAPER",
              targetId: PAPER_ID,
              bookmarked: false,
              bookmarkId: null,
              collectionIds: [],
              notesCount: 1,
            },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/bookmarks") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            success: true,
            data: { inserted: true, bookmark: { id: "bm-1" } },
          }),
          { status: 201 },
        );
      }
      if (url.includes("/collections?perPage=50")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              items: [
                {
                  id: COLLECTION_ID,
                  name: "Neurobiology Reading List",
                  description: null,
                  visibility: "PRIVATE",
                  itemCount: 2,
                  createdAt: "2026-12-16T00:00:00.000Z",
                  updatedAt: "2026-12-16T00:00:00.000Z",
                },
              ],
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes(`/collections/${COLLECTION_ID}/items`) && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            success: true,
            data: { created: true, item: { id: "ci-1", paperId: PAPER_ID } },
          }),
          { status: 201 },
        );
      }
      return new Response(JSON.stringify({ success: false }), { status: 404 });
    });

    const { rerender } = renderWithEn(
      <WorkspaceItemActions
        targetType="PAPER"
        targetId={PAPER_ID}
        isSignedIn={true}
        callbackPath={`/en/papers/${PAPER_ID}`}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("workspace-bookmark-toggle")).toHaveAttribute(
        "aria-pressed",
        "false",
      );
    });

    // Re-render must NOT duplicate reading-history POST
    rerender(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <WorkspaceItemActions
          targetType="PAPER"
          targetId={PAPER_ID}
          isSignedIn={true}
          callbackPath={`/en/papers/${PAPER_ID}`}
        />
      </NextIntlClientProvider>,
    );

    const historyCalls = fetchMock.mock.calls.filter(([url]) =>
      String(url).endsWith("/reading-history"),
    );
    expect(historyCalls).toHaveLength(1);

    fireEvent.click(screen.getByTestId("workspace-bookmark-toggle"));
    await waitFor(() => {
      expect(screen.getByTestId("workspace-bookmark-toggle")).toHaveAttribute(
        "aria-pressed",
        "true",
      );
    });

    fireEvent.click(screen.getByTestId("workspace-collection-trigger"));
    await waitFor(() => {
      expect(screen.getByText("Neurobiology Reading List")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("checkbox", { name: "Neurobiology Reading List" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/v1/workspace/collections/${COLLECTION_ID}/items`,
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ paperId: PAPER_ID }),
        }),
      );
    });
  });

  it("never renders Collection picker on DEEP_DIVE targets", async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/reading-history")) {
        return new Response(
          JSON.stringify({ success: true, data: { id: "h2", lastReadAt: "2026-12-16T00:00:00.000Z" } }),
          { status: 200 },
        );
      }
      if (url.includes("/target-state?")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              targetType: "DEEP_DIVE",
              targetId: DEEP_DIVE_ID,
              bookmarked: true,
              bookmarkId: "bm-dd",
              collectionIds: [],
              notesCount: 0,
            },
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ success: false }), { status: 404 });
    });

    renderWithEn(
      <WorkspaceItemActions
        targetType="DEEP_DIVE"
        targetId={DEEP_DIVE_ID}
        isSignedIn={true}
        callbackPath="/en/deep-dive/sleep-memory"
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("workspace-bookmark-toggle")).toHaveAttribute(
        "aria-pressed",
        "true",
      );
    });
    expect(
      screen.queryByTestId("workspace-collection-trigger"),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("workspace-jump-notes")).toBeInTheDocument();
  });

  it("renders SafeMarkdown notes, handles 409 CONFLICT edit banner, and reloads latest revision cleanly", async () => {
    const initialNote = {
      id: NOTE_ID,
      targetType: "PAPER",
      paperId: PAPER_ID,
      deepDiveId: null,
      content: "**Initial insight** [Unsafe](javascript:alert(1))",
      createdAt: "2026-12-16T00:00:00.000Z",
      updatedAt: "2026-12-16T00:00:00.000Z",
      targetTitle: "Sample Paper",
      deepDiveSlug: null,
    };

    const serverLatestNote = {
      ...initialNote,
      content: "**Updated from tab 2**",
      updatedAt: "2026-12-16T01:00:00.000Z",
    };

    let noteListCalls = 0;
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/v1/workspace/notes?") && init?.method === "GET") {
        noteListCalls += 1;
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              items: [noteListCalls === 1 ? initialNote : serverLatestNote],
              pagination: { totalCount: 1 },
            },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith(`/api/v1/workspace/notes/${NOTE_ID}`) && init?.method === "PATCH") {
        return new Response(
          JSON.stringify({
            success: false,
            error: {
              code: "CONFLICT",
              message: "Conflict",
              details: [{ currentUpdatedAt: serverLatestNote.updatedAt }],
            },
          }),
          { status: 409 },
        );
      }
      return new Response(JSON.stringify({ success: false }), { status: 404 });
    });

    renderWithEn(
      <WorkspaceNotesPanel
        targetType="PAPER"
        targetId={PAPER_ID}
        isSignedIn={true}
        callbackPath={`/en/papers/${PAPER_ID}`}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("Initial insight")).toBeInTheDocument();
    });
    // Unsafe javascript: links must never render as active href
    expect(document.querySelector('a[href^="javascript:"]')).toBeNull();

    fireEvent.click(screen.getByTestId("workspace-note-edit-trigger"));
    fireEvent.change(screen.getByTestId("workspace-note-edit-input"), {
      target: { value: "Conflicting local draft" },
    });
    fireEvent.click(screen.getByTestId("workspace-note-edit-save"));

    await waitFor(() => {
      expect(
        screen.getByTestId("workspace-note-conflict-banner"),
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("workspace-note-reload-latest"));
    await waitFor(() => {
      expect(screen.getByTestId("workspace-note-edit-input")).toHaveValue(
        "**Updated from tab 2**",
      );
    });
  });
});
