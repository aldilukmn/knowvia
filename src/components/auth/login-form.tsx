"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { signIn } from "next-auth/react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useToast } from "@/components/ui/toast";
import { Link } from "@/i18n/navigation";
import { sanitizeCallbackUrl } from "@/lib/auth/redirect";
import { loginSchema } from "@/lib/auth/validation";

interface LoginFormProps {
  callbackUrl: string;
  googleEnabled: boolean;
  initialError?: string;
  registeredSuccess?: boolean;
}

type FieldErrors = {
  email?: string;
  password?: string;
};

export function LoginForm({
  callbackUrl,
  googleEnabled,
  initialError,
  registeredSuccess = false,
}: LoginFormProps) {
  const locale = useLocale();
  const router = useRouter();
  const t = useTranslations("auth");
  const tErrors = useTranslations("auth.errors");
  const { toast } = useToast();
  const handledRegisteredParamRef = useRef(false);

  useEffect(() => {
    if (!registeredSuccess || handledRegisteredParamRef.current) {
      return;
    }
    handledRegisteredParamRef.current = true;

    toast({
      id: "auth-register-success",
      variant: "success",
      title: t("feedback.registerSuccessTitle"),
      description: t("feedback.registerSuccessDescription"),
      durationMs: 4500,
      surviveNavigations: 0,
    });

    if (typeof window !== "undefined") {
      const currentUrl = new URL(window.location.href);
      if (currentUrl.searchParams.has("registered")) {
        currentUrl.searchParams.delete("registered");
        const searchString = currentUrl.searchParams.toString();
        const cleanedUrl = `${currentUrl.pathname}${searchString ? `?${searchString}` : ""}${currentUrl.hash}`;
        window.history.replaceState(null, "", cleanedUrl);
      }
    }
  }, [registeredSuccess, t, toast]);

  const safeCallbackUrl = sanitizeCallbackUrl(callbackUrl, `/${locale}`);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(() => {
    if (!initialError) {
      return null;
    }
    if (initialError === "CredentialsSignin") {
      return tErrors("invalidCredentials");
    }
    return tErrors("oauthError");
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGooglePending, setIsGooglePending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);

    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      const nextFieldErrors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key === "email" && !nextFieldErrors.email) {
          nextFieldErrors.email =
            email.trim().length === 0
              ? tErrors("emailRequired")
              : tErrors("emailInvalid");
        }
        if (key === "password" && !nextFieldErrors.password) {
          nextFieldErrors.password = tErrors("passwordRequired");
        }
      }
      setFieldErrors(nextFieldErrors);
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await signIn("credentials", {
        email: parsed.data.email,
        password: parsed.data.password,
        redirect: false,
        redirectTo: safeCallbackUrl,
      });

      if (!result || result.error || !result.ok) {
        setFormError(tErrors("invalidCredentials"));
        return;
      }

      const targetPath = sanitizeCallbackUrl(result.url, safeCallbackUrl);
      toast({
        id: "auth-login-success",
        variant: "success",
        title: t("feedback.loginSuccessTitle"),
        description: t("feedback.loginSuccessDescription"),
        durationMs: 4500,
        surviveNavigations: 1,
      });
      router.push(targetPath);
      router.refresh();
    } catch {
      setFormError(tErrors("serviceUnavailable"));
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleGoogleSignIn() {
    if (!googleEnabled || isSubmitting || isGooglePending) {
      return;
    }
    setFormError(null);
    setIsGooglePending(true);
    try {
      await signIn("google", { redirectTo: safeCallbackUrl });
    } catch {
      setFormError(tErrors("oauthError"));
      setIsGooglePending(false);
    }
  }

  return (
    <div className="space-y-5">
      {formError ? (
        <div
          role="alert"
          className="rounded-[var(--radius-md)] border border-[var(--destructive-border)] bg-[var(--destructive-soft)] px-3.5 py-2.5 text-sm text-[var(--destructive)]"
        >
          {formError}
        </div>
      ) : null}

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div className="space-y-1.5">
          <label
            htmlFor="login-email"
            className="block text-sm font-medium text-[var(--fg-primary)]"
          >
            {t("emailLabel")}
          </label>
          <input
            id="login-email"
            name="email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder={t("emailPlaceholder")}
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={fieldErrors.email ? "login-email-error" : undefined}
            disabled={isSubmitting || isGooglePending}
            className="w-full rounded-[var(--radius-md)] border border-[var(--border-control)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm text-[var(--fg-primary)] placeholder:text-[var(--fg-tertiary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:opacity-60"
          />
          {fieldErrors.email ? (
            <p
              id="login-email-error"
              className="text-xs text-[var(--destructive)]"
            >
              {fieldErrors.email}
            </p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="login-password"
            className="block text-sm font-medium text-[var(--fg-primary)]"
          >
            {t("passwordLabel")}
          </label>
          <input
            id="login-password"
            name="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder={t("passwordPlaceholder")}
            aria-invalid={Boolean(fieldErrors.password)}
            aria-describedby={
              fieldErrors.password ? "login-password-error" : undefined
            }
            disabled={isSubmitting || isGooglePending}
            className="w-full rounded-[var(--radius-md)] border border-[var(--border-control)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm text-[var(--fg-primary)] placeholder:text-[var(--fg-tertiary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:opacity-60"
          />
          {fieldErrors.password ? (
            <p
              id="login-password-error"
              className="text-xs text-[var(--destructive)]"
            >
              {fieldErrors.password}
            </p>
          ) : null}
        </div>

        <button
          type="submit"
          disabled={isSubmitting || isGooglePending}
          className="inline-flex w-full items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--primary)] px-4 py-2.5 text-sm font-medium text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>{t("loginSubmitting")}</span>
            </>
          ) : (
            <span>{t("loginSubmit")}</span>
          )}
        </button>
      </form>

      {googleEnabled ? (
        <>
          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-[var(--border)]" />
            <span className="mx-3 shrink-0 text-xs text-[var(--fg-tertiary)]">
              {t("dividerOr")}
            </span>
            <div className="flex-grow border-t border-[var(--border)]" />
          </div>

          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={isSubmitting || isGooglePending}
            className="inline-flex w-full items-center justify-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-4 py-2.5 text-sm font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-surface-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isGooglePending ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : null}
            <span>{t("continueWithGoogle")}</span>
          </button>
        </>
      ) : null}

      <p className="text-center text-sm text-[var(--fg-secondary)]">
        {t("noAccountPrompt")}{" "}
        <Link
          href="/register"
          className="font-medium text-[var(--primary)] hover:text-[var(--primary-hover)] underline-offset-4 hover:underline"
        >
          {t("createAccountLink")}
        </Link>
      </p>
    </div>
  );
}
