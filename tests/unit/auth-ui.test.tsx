import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../messages/en.json";
import idMessages from "../../messages/id.json";
import { AuthShell } from "@/components/auth/auth-shell";
import { LoginForm } from "@/components/auth/login-form";
import { RegisterForm } from "@/components/auth/register-form";

const mockPush = vi.fn();
const mockRefresh = vi.fn();
const mockSignIn = vi.fn();

vi.mock("next-auth/react", () => ({
  signIn: (...args: unknown[]) => mockSignIn(...args),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    refresh: mockRefresh,
  }),
}));

vi.mock("@/i18n/navigation", () => ({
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

function renderWithIntl(locale: "id" | "en", ui: ReactNode) {
  const messages = locale === "id" ? idMessages : enMessages;
  return render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      {ui}
    </NextIntlClientProvider>,
  );
}

describe("Category G: Bilingual Auth UI (Login & Register)", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it("renders Indonesian login UI with Knowvia branding and tagline, hiding Google button when disabled", () => {
    renderWithIntl(
      "id",
      <AuthShell
        title={idMessages.auth.loginTitle}
        subtitle={idMessages.auth.loginSubtitle}
        currentPath="/login"
      >
        <LoginForm callbackUrl="https://evil.example/steal" googleEnabled={false} />
      </AuthShell>,
    );

    expect(screen.getByText("Knowvia")).toBeInTheDocument();
    expect(screen.getAllByText("A pathway to knowledge.").length).toBeGreaterThan(0);
    expect(screen.getByText("Masuk ke Knowvia")).toBeInTheDocument();
    expect(screen.getByLabelText("Alamat Email")).toBeInTheDocument();
    expect(screen.getByLabelText("Kata Sandi")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Google/i }),
    ).not.toBeInTheDocument();
  });

  it("renders English login UI with Google OAuth button when enabled and triggers Google sign-in", async () => {
    renderWithIntl(
      "en",
      <AuthShell
        title={enMessages.auth.loginTitle}
        subtitle={enMessages.auth.loginSubtitle}
        currentPath="/login"
      >
        <LoginForm callbackUrl="//evil.example" googleEnabled={true} />
      </AuthShell>,
    );

    expect(screen.getByText("Sign in to Knowvia")).toBeInTheDocument();
    const googleButton = screen.getByRole("button", {
      name: "Continue with Google",
    });
    expect(googleButton).toBeInTheDocument();

    fireEvent.click(googleButton);
    await waitFor(() => {
      expect(mockSignIn).toHaveBeenCalledWith("google", { redirectTo: "/en" });
    });
  });

  it("sanitizes unsafe callbackUrl on successful English credentials login", async () => {
    mockSignIn.mockResolvedValueOnce({
      ok: true,
      error: undefined,
      url: "https://evil.example",
    });

    renderWithIntl(
      "en",
      <LoginForm callbackUrl="//evil.example" googleEnabled={true} />,
    );

    fireEvent.change(screen.getByLabelText("Email Address"), {
      target: { value: "reader@knowvia.local" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "ValidPass123!" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => {
      expect(mockSignIn).toHaveBeenCalledWith("credentials", {
        email: "reader@knowvia.local",
        password: "ValidPass123!",
        redirect: false,
        redirectTo: "/en",
      });
      expect(mockPush).toHaveBeenCalledWith("/en");
    });
  });

  it("shows generic invalid credentials error on failed login", async () => {
    mockSignIn.mockResolvedValueOnce({
      ok: false,
      error: "CredentialsSignin",
      url: null,
    });

    renderWithIntl(
      "id",
      <LoginForm callbackUrl="/id" googleEnabled={false} />,
    );

    fireEvent.change(screen.getByLabelText("Alamat Email"), {
      target: { value: "reader@knowvia.local" },
    });
    fireEvent.change(screen.getByLabelText("Kata Sandi"), {
      target: { value: "WrongPass123!" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Masuk" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Email atau kata sandi tidak valid.",
      );
    });
  });

  it("validates register password confirmation and handles 409 duplicate email cleanly", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: false,
          error: { code: "CONFLICT", message: "Duplicate email" },
        }),
        { status: 409, headers: { "content-type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    renderWithIntl(
      "en",
      <RegisterForm callbackUrl="/en" googleEnabled={false} />,
    );

    fireEvent.change(screen.getByLabelText("Full Name"), {
      target: { value: "Nadia Pratama" },
    });
    fireEvent.change(screen.getByLabelText("Email Address"), {
      target: { value: "nadia@knowvia.local" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "StrongPass#1" },
    });
    fireEvent.change(screen.getByLabelText("Confirm Password"), {
      target: { value: "MismatchPass#1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));

    expect(screen.getByText("Passwords do not match.")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Confirm Password"), {
      target: { value: "StrongPass#1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "An account with this email already exists.",
      );
    });
  });
});
