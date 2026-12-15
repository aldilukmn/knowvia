import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../messages/en.json";
import idMessages from "../../messages/id.json";
import nextConfig from "../../next.config";
import { PublicShell } from "@/components/layout/public-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TooltipProvider } from "@/components/ui/tooltip";

let mockedLocale: "id" | "en" = "id";
const mockPush = vi.fn();
const mockRefresh = vi.fn();
const mockSignOut = vi.fn().mockResolvedValue({ url: "/id" });

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    refresh: mockRefresh,
  }),
}));

vi.mock("next-auth/react", () => ({
  signOut: (...args: unknown[]) => mockSignOut(...args),
}));

vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/",
  Link: ({
    href,
    children,
    locale,
    ...rest
  }: AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
    locale?: string;
    children: ReactNode;
  }) => {
    const activeLocale = locale ?? mockedLocale;
    const resolvedHref =
      href === "/" ? `/${activeLocale}` : `/${activeLocale}${href}`;
    return (
      <a href={resolvedHref} data-locale={activeLocale} {...rest}>
        {children}
      </a>
    );
  },
}));

function renderWithShellIntl(locale: "id" | "en", ui: ReactNode) {
  mockedLocale = locale;
  const messages = locale === "id" ? idMessages : enMessages;
  return render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      <TooltipProvider>{ui}</TooltipProvider>
    </NextIntlClientProvider>,
  );
}

describe("Phase 1.7A: Base UI Primitives & Design System", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders Button variants and handles loading state with disabled + aria-busy", () => {
    render(
      <div>
        <Button type="button" variant="default">
          Save
        </Button>
        <Button type="button" variant="outline" loading>
          Submitting
        </Button>
      </div>,
    );

    const saveBtn = screen.getByRole("button", { name: "Save" });
    expect(saveBtn.className).toContain("bg-primary");

    const loadingBtn = screen.getByRole("button", { name: "Submitting" });
    expect(loadingBtn).toBeDisabled();
    expect(loadingBtn).toHaveAttribute("aria-busy", "true");
  });

  it("renders Input with WCAG 1.4.11 control border and >= 16px mobile text class", () => {
    render(<Input aria-label="DOI input" placeholder="10.1038/example" />);
    const input = screen.getByLabelText("DOI input");
    expect(input.className).toContain("border-border-control");
    expect(input.className).toContain("text-base");
  });

  it("renders separated semantic Badge variants distinctly", () => {
    render(
      <div>
        <Badge variant="verified">Verified Evidence</Badge>
        <Badge variant="openAccess">Open Access</Badge>
        <Badge variant="published">Published</Badge>
        <Badge variant="warning">Pending Verification</Badge>
        <Badge variant="destructive">Evidence Rejected</Badge>
        <Badge variant="info">Paper Reference</Badge>
      </div>,
    );

    expect(screen.getByText("Verified Evidence").className).toContain(
      "text-success",
    );
    expect(screen.getByText("Open Access").className).toContain(
      "text-open-access",
    );
    expect(screen.getByText("Published").className).toContain("text-published");
    expect(screen.getByText("Pending Verification").className).toContain(
      "text-warning",
    );
    expect(screen.getByText("Evidence Rejected").className).toContain(
      "text-destructive",
    );
    expect(screen.getByText("Paper Reference").className).toContain("text-info");
  });

  it("supports interactive Tabs, Switch, and Checkbox primitives", () => {
    const onSwitchChange = vi.fn();
    const onCheckChange = vi.fn();

    render(
      <div>
        <Tabs defaultValue="a">
          <TabsList>
            <TabsTrigger value="a">Simple</TabsTrigger>
            <TabsTrigger value="b">Academic</TabsTrigger>
          </TabsList>
          <TabsContent value="a">Content A</TabsContent>
          <TabsContent value="b">Content B</TabsContent>
        </Tabs>
        <Switch aria-label="Open Access" onCheckedChange={onSwitchChange} />
        <Checkbox aria-label="Include notes" onCheckedChange={onCheckChange} />
      </div>,
    );

    expect(screen.getByText("Content A")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("switch", { name: "Open Access" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Include notes" }));

    expect(onSwitchChange).toHaveBeenCalledWith(true);
    expect(onCheckChange).toHaveBeenCalledWith(true);
  });
});

describe("Phase 1.7A: PublicShell, Locale-Aware Auth Links, & Explore 308 Redirect", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("renders PublicShell in Indonesian with locale-aware /id/login link and search dialog", () => {
    renderWithShellIntl(
      "id",
      <PublicShell>
        <div>Konten Uji</div>
      </PublicShell>,
    );

    expect(screen.getAllByText("Knowvia").length).toBeGreaterThan(0);
    expect(screen.getByText("A pathway to knowledge.")).toBeInTheDocument();
    expect(screen.getByText("Konten Uji")).toBeInTheDocument();

    const loginLinks = screen.getAllByRole("link", { name: "Masuk" });
    expect(loginLinks[0]).toHaveAttribute("href", "/id/login");

    const searchButtons = screen.getAllByRole("button", {
      name: idMessages.nav.searchTrigger,
    });
    expect(searchButtons).toHaveLength(1);
    expect(searchButtons[0]).toHaveTextContent(idMessages.nav.searchTriggerShort);
    fireEvent.click(searchButtons[0]!);

    expect(
      screen.getByRole("dialog", { name: idMessages.searchDialog.title }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(idMessages.searchDialog.noticeTitle),
    ).toBeInTheDocument();

    // Repeated Ctrl+K closes and reopens a single dialog without duplicates
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(
      screen.queryByRole("dialog", { name: idMessages.searchDialog.title }),
    ).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(
      screen.getAllByRole("dialog", { name: idMessages.searchDialog.title }),
    ).toHaveLength(1);
  });

  it("renders PublicShell in English with single Search trigger and locale-aware /en/login link", () => {
    renderWithShellIntl(
      "en",
      <PublicShell>
        <div>English Test Content</div>
      </PublicShell>,
    );

    const searchButtons = screen.getAllByRole("button", {
      name: enMessages.nav.searchTrigger,
    });
    expect(searchButtons).toHaveLength(1);
    expect(searchButtons[0]).toHaveTextContent(enMessages.nav.searchTriggerShort);

    const loginLinks = screen.getAllByRole("link", { name: "Sign in" });
    expect(loginLinks[0]).toHaveAttribute("href", "/en/login");

    const registerLinks = screen.getAllByRole("link", { name: "Sign up" });
    expect(registerLinks[0]).toHaveAttribute("href", "/en/register");
  });

  it("renders authenticated header/footer without Masuk/Daftar, enforces role-scoped menu items, and signs out", async () => {
    renderWithShellIntl(
      "id",
      <PublicShell
        user={{
          id: "user-1",
          name: "Ajeng Pratama",
          email: "ajeng@knowvia.local",
          image: null,
          roles: ["USER"],
        }}
      >
        <div>Authenticated Body</div>
      </PublicShell>,
    );

    expect(screen.queryByRole("link", { name: "Masuk" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Daftar" })).not.toBeInTheDocument();
    expect(screen.getAllByText("Ajeng Pratama").length).toBeGreaterThan(0);
    expect(screen.getByText(/Masuk sebagai/i)).toBeInTheDocument();

    // Open mobile/tablet drawer to verify account state, hidden adminStudio for USER, and signOut trigger
    fireEvent.click(screen.getByRole("button", { name: "Buka menu navigasi" }));
    expect(screen.queryByText("Studio Editorial")).not.toBeInTheDocument();

    const logoutButton = screen.getByRole("button", { name: "Keluar" });
    fireEvent.click(logoutButton);

    await waitFor(() => {
      expect(mockSignOut).toHaveBeenCalledWith({ redirect: false });
      expect(mockPush).toHaveBeenCalledWith("/id");
      expect(mockRefresh).toHaveBeenCalled();
    });

    cleanup();

    renderWithShellIntl(
      "en",
      <PublicShell
        user={{
          id: "editor-1",
          name: "Editor Knowvia",
          email: "editor@knowvia.local",
          image: null,
          roles: ["EDITOR"],
        }}
      >
        <div>Editor Body</div>
      </PublicShell>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Open navigation menu" }));
    expect(screen.getByText("Editorial Studio")).toBeInTheDocument();
  });

  it("configures 308 permanent redirect for /:locale(id|en)/explore to /:locale", async () => {
    expect(typeof nextConfig.redirects).toBe("function");
    const redirects = await nextConfig.redirects?.();
    expect(redirects).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: "/:locale(id|en)/explore",
          destination: "/:locale",
          permanent: true,
        }),
      ]),
    );
  });
});
