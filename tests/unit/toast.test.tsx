import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../messages/en.json";
import idMessages from "../../messages/id.json";
import { LoginForm } from "@/components/auth/login-form";
import { RegisterForm } from "@/components/auth/register-form";
import { SiteHeader } from "@/components/layout/site-header";
import { ToastProvider, useToast } from "@/components/ui/toast";
import { TooltipProvider } from "@/components/ui/tooltip";

let mockedPathname = "/id";
let mockedIntlPathname = "/";
const mockPush = vi.fn();
const mockRefresh = vi.fn();
const mockSignIn = vi.fn();
const mockSignOut = vi.fn().mockResolvedValue({ url: "/id" });

vi.mock("next/navigation", () => ({
  usePathname: () => mockedPathname,
  useRouter: () => ({
    push: mockPush,
    refresh: mockRefresh,
  }),
}));

vi.mock("next-auth/react", () => ({
  signIn: (...args: unknown[]) => mockSignIn(...args),
  signOut: (...args: unknown[]) => mockSignOut(...args),
}));

vi.mock("@/i18n/navigation", () => ({
  usePathname: () => mockedIntlPathname,
  Link: ({
    href,
    children,
    locale,
    ...rest
  }: AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
    locale?: string;
    children: ReactNode;
  }) => (
    <a href={href} data-locale={locale} {...rest}>
      {children}
    </a>
  ),
}));

function renderWithToast(locale: "id" | "en", ui: ReactNode) {
  const messages = locale === "id" ? idMessages : enMessages;
  return render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      <ToastProvider>
        <TooltipProvider delayDuration={0}>{ui}</TooltipProvider>
      </ToastProvider>
    </NextIntlClientProvider>,
  );
}

function ToastHarness() {
  const { toast } = useToast();
  return (
    <div>
      <button
        type="button"
        onClick={() =>
          toast({
            id: "sample-success",
            variant: "success",
            title: "Berhasil",
            description: "Operasi selesai.",
            durationMs: 4500,
          })
        }
      >
        Trigger Success
      </button>
      <button
        type="button"
        onClick={() =>
          toast({
            id: "redirect-success",
            variant: "success",
            title: "Redirect Notice",
            durationMs: 4500,
            surviveNavigations: 1,
          })
        }
      >
        Trigger Redirect Toast
      </button>
    </div>
  );
}

describe("Toast lifecycle & auth feedback", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    mockedPathname = "/id";
    mockedIntlPathname = "/";
  });

  it("auto-dismisses success notifications after 4500ms and cleans timers", () => {
    vi.useFakeTimers();
    renderWithToast("id", <ToastHarness />);

    fireEvent.click(screen.getByRole("button", { name: "Trigger Success" }));
    expect(screen.getByTestId("knowvia-toast")).toHaveTextContent("Berhasil");

    act(() => {
      vi.advanceTimersByTime(4400);
    });
    expect(screen.getByTestId("knowvia-toast")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(150);
    });
    expect(screen.queryByTestId("knowvia-toast")).not.toBeInTheDocument();
  });

  it("supports manual dismiss and deduplicates notifications sharing the same id", () => {
    vi.useFakeTimers();
    renderWithToast("id", <ToastHarness />);

    const trigger = screen.getByRole("button", { name: "Trigger Success" });
    fireEvent.click(trigger);
    fireEvent.click(trigger);

    expect(screen.getAllByTestId("knowvia-toast")).toHaveLength(1);

    fireEvent.click(screen.getByTestId("knowvia-toast-close"));
    expect(screen.queryByTestId("knowvia-toast")).not.toBeInTheDocument();
  });

  it("clears stale toasts on navigation while allowing redirect-coupled toasts to survive one hop", () => {
    vi.useFakeTimers();
    mockedPathname = "/id/login";
    const { rerender } = renderWithToast("id", <ToastHarness />);

    fireEvent.click(screen.getByRole("button", { name: "Trigger Success" }));
    fireEvent.click(screen.getByRole("button", { name: "Trigger Redirect Toast" }));
    expect(screen.getAllByTestId("knowvia-toast")).toHaveLength(2);

    // First hop (/id/login -> /id): non-redirect toast clears; redirect toast survives.
    mockedPathname = "/id";
    rerender(
      <NextIntlClientProvider locale="id" messages={idMessages}>
        <ToastProvider>
          <TooltipProvider delayDuration={0}>
            <ToastHarness />
          </TooltipProvider>
        </ToastProvider>
      </NextIntlClientProvider>,
    );
    const afterFirstHop = screen.getAllByTestId("knowvia-toast");
    expect(afterFirstHop).toHaveLength(1);
    expect(afterFirstHop[0]).toHaveTextContent("Redirect Notice");

    // Second hop (/id -> /id/deep-dive/sample): redirect toast is now cleared.
    mockedPathname = "/id/deep-dive/sample";
    rerender(
      <NextIntlClientProvider locale="id" messages={idMessages}>
        <ToastProvider>
          <TooltipProvider delayDuration={0}>
            <ToastHarness />
          </TooltipProvider>
        </ToastProvider>
      </NextIntlClientProvider>,
    );
    expect(screen.queryByTestId("knowvia-toast")).not.toBeInTheDocument();
  });

  it("clears active timers cleanly when ToastProvider unmounts", () => {
    vi.useFakeTimers();
    const clearTimeoutSpy = vi.spyOn(globalThis, "clearTimeout");
    const { unmount } = renderWithToast("id", <ToastHarness />);

    fireEvent.click(screen.getByRole("button", { name: "Trigger Success" }));
    unmount();

    expect(clearTimeoutSpy).toHaveBeenCalled();
  });

  it("shows registration welcome toast on success and never on failure", async () => {
    mockedPathname = "/id/register";
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            error: { code: "CONFLICT", message: "Duplicate email" },
          }),
          { status: 409, headers: { "content-type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: { user: { id: "u-1" } },
          }),
          { status: 201, headers: { "content-type": "application/json" } },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);
    mockSignIn.mockResolvedValueOnce({ ok: true, error: undefined, url: "/id" });

    renderWithToast(
      "id",
      <RegisterForm callbackUrl="/id" googleEnabled={false} />,
    );

    fireEvent.change(screen.getByLabelText("Nama Lengkap"), {
      target: { value: "Nadia Pratama" },
    });
    fireEvent.change(screen.getByLabelText("Alamat Email"), {
      target: { value: "nadia@knowvia.local" },
    });
    fireEvent.change(screen.getByLabelText("Kata Sandi"), {
      target: { value: "StrongPass#1" },
    });
    fireEvent.change(screen.getByLabelText("Konfirmasi Kata Sandi"), {
      target: { value: "StrongPass#1" },
    });

    // Attempt 1: 409 duplicate email -> inline alert only, no success toast
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Daftar" }));
    });
    expect(screen.getByRole("alert")).toHaveTextContent(
      idMessages.auth.errors.emailTaken,
    );
    expect(screen.queryByTestId("knowvia-toast")).not.toBeInTheDocument();

    // Attempt 2: 201 success -> welcome toast appears once
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Daftar" }));
    });
    const toasts = screen.getAllByTestId("knowvia-toast");
    expect(toasts).toHaveLength(1);
    expect(toasts[0]).toHaveTextContent("Selamat datang di Knowvia!");
    expect(toasts[0]).toHaveTextContent(
      "Akunmu berhasil dibuat. Mari mulai perjalanan menemukan pengetahuan baru.",
    );
    expect(mockPush).toHaveBeenCalledWith("/id");
  });

  it("shows login welcome toast on success, hides it on failure, and strips ?registered=1", async () => {
    mockedPathname = "/id/login";
    window.history.replaceState(null, "", "/id/login?registered=1");
    mockSignIn
      .mockResolvedValueOnce({ ok: false, error: "CredentialsSignin", url: null })
      .mockResolvedValueOnce({ ok: true, error: undefined, url: "/id" });

    renderWithToast(
      "id",
      <LoginForm
        callbackUrl="/id"
        googleEnabled={false}
        registeredSuccess={true}
      />,
    );

    // Legacy ?registered=1 triggers dismissible toast once and cleans query string
    expect(window.location.search).toBe("");
    expect(screen.getByTestId("knowvia-toast")).toHaveTextContent(
      "Selamat datang di Knowvia!",
    );
    fireEvent.click(screen.getByTestId("knowvia-toast-close"));

    fireEvent.change(screen.getByLabelText("Alamat Email"), {
      target: { value: "nadia@knowvia.local" },
    });
    fireEvent.change(screen.getByLabelText("Kata Sandi"), {
      target: { value: "WrongPass#1" },
    });

    // Failed login -> no welcome toast
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Masuk" }));
    });
    expect(screen.getByRole("alert")).toHaveTextContent(
      idMessages.auth.errors.invalidCredentials,
    );
    expect(screen.queryByTestId("knowvia-toast")).not.toBeInTheDocument();

    // Successful login -> welcome toast
    fireEvent.change(screen.getByLabelText("Kata Sandi"), {
      target: { value: "StrongPass#1" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Masuk" }));
    });
    const toasts = screen.getAllByTestId("knowvia-toast");
    expect(toasts).toHaveLength(1);
    expect(toasts[0]).toHaveClass("items-start");
    expect(toasts[0]).toHaveTextContent("Selamat datang kembali!");
    expect(toasts[0]).toHaveTextContent(
      "Kamu berhasil masuk ke Knowvia. Selamat melanjutkan eksplorasi pengetahuan.",
    );
    expect(mockPush).toHaveBeenCalledWith("/id");
  });

  it("shows logout feedback toast once after signOut resolves", async () => {
    mockedPathname = "/id";
    mockedIntlPathname = "/";
    renderWithToast(
      "id",
      <SiteHeader
        user={{
          id: "u-1",
          name: "Nadia",
          email: "nadia@knowvia.local",
          roles: ["USER"],
        }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Buka menu navigasi" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Keluar" }));
    });

    expect(mockSignOut).toHaveBeenCalledWith({ redirect: false });
    const toast = screen.getByTestId("knowvia-toast");
    expect(toast).toHaveClass("items-center", "sm:w-auto");
    expect(toast).toHaveTextContent("Anda berhasil keluar dari Knowvia.");
    const titleEl = screen.getByText("Anda berhasil keluar dari Knowvia.");
    expect(titleEl.parentElement).toHaveClass("sm:flex-initial");
  });
});
