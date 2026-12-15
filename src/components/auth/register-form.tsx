"use client";

import { useState, type FormEvent } from "react";
import { signIn } from "next-auth/react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useToast } from "@/components/ui/toast";
import { Link } from "@/i18n/navigation";
import { sanitizeCallbackUrl } from "@/lib/auth/redirect";
import {
  AUTH_PASSWORD_MIN_LENGTH,
  registerFormSchema,
} from "@/lib/auth/validation";

interface RegisterFormProps {
  callbackUrl: string;
  googleEnabled: boolean;
}

type FieldErrors = {
  name?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
};

export function RegisterForm({
  callbackUrl,
  googleEnabled,
}: RegisterFormProps) {
  const locale = useLocale();
  const router = useRouter();
  const t = useTranslations("auth");
  const tErrors = useTranslations("auth.errors");
  const { toast } = useToast();

  const safeCallbackUrl = sanitizeCallbackUrl(callbackUrl, `/${locale}`);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGooglePending, setIsGooglePending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);

    const parsed = registerFormSchema.safeParse({
      name,
      email,
      password,
      confirmPassword,
    });

    if (!parsed.success) {
      const nextFieldErrors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key === "name" && !nextFieldErrors.name) {
          nextFieldErrors.name =
            name.trim().length > 100 ? tErrors("nameMax") : tErrors("nameMin");
        }
        if (key === "email" && !nextFieldErrors.email) {
          nextFieldErrors.email =
            email.trim().length === 0
              ? tErrors("emailRequired")
              : tErrors("emailInvalid");
        }
        if (key === "password" && !nextFieldErrors.password) {
          if (password.length < AUTH_PASSWORD_MIN_LENGTH) {
            nextFieldErrors.password = tErrors("passwordMin");
          } else {
            nextFieldErrors.password = tErrors("passwordWhitespace");
          }
        }
        if (key === "confirmPassword" && !nextFieldErrors.confirmPassword) {
          nextFieldErrors.confirmPassword =
            confirmPassword.length === 0
              ? tErrors("confirmPasswordRequired")
              : tErrors("passwordsMismatch");
        }
      }
      setFieldErrors(nextFieldErrors);
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch("/api/v1/auth/register", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: parsed.data.name,
          email: parsed.data.email,
          password: parsed.data.password,
          preferredLanguage: locale === "en" ? "en" : "id",
        }),
      });

      const payload = (await response.json().catch(() => null)) as {
        success?: boolean;
        error?: { code?: string };
      } | null;

      if (!response.ok || !payload?.success) {
        const code = payload?.error?.code;
        if (response.status === 409 || code === "CONFLICT") {
          setFormError(tErrors("emailTaken"));
        } else if (response.status === 429 || code === "RATE_LIMITED") {
          setFormError(tErrors("rateLimited"));
        } else if (response.status === 503 || code === "SERVICE_UNAVAILABLE") {
          setFormError(tErrors("serviceUnavailable"));
        } else {
          setFormError(tErrors("genericError"));
        }
        return;
      }

      toast({
        id: "auth-register-success",
        variant: "success",
        title: t("feedback.registerSuccessTitle"),
        description: t("feedback.registerSuccessDescription"),
        durationMs: 4500,
        surviveNavigations: 1,
      });

      const signInResult = await signIn("credentials", {
        email: parsed.data.email,
        password: parsed.data.password,
        redirect: false,
        redirectTo: safeCallbackUrl,
      });

      if (signInResult?.ok && !signInResult.error) {
        const targetPath = sanitizeCallbackUrl(
          signInResult.url,
          safeCallbackUrl,
        );
        router.push(targetPath);
        router.refresh();
        return;
      }

      router.push(`/${locale}/login`);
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
            htmlFor="register-name"
            className="block text-sm font-medium text-[var(--fg-primary)]"
          >
            {t("nameLabel")}
          </label>
          <input
            id="register-name"
            name="name"
            type="text"
            autoComplete="name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t("namePlaceholder")}
            aria-invalid={Boolean(fieldErrors.name)}
            aria-describedby={fieldErrors.name ? "register-name-error" : undefined}
            disabled={isSubmitting || isGooglePending}
            className="w-full rounded-[var(--radius-md)] border border-[var(--border-control)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm text-[var(--fg-primary)] placeholder:text-[var(--fg-tertiary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:opacity-60"
          />
          {fieldErrors.name ? (
            <p
              id="register-name-error"
              className="text-xs text-[var(--destructive)]"
            >
              {fieldErrors.name}
            </p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="register-email"
            className="block text-sm font-medium text-[var(--fg-primary)]"
          >
            {t("emailLabel")}
          </label>
          <input
            id="register-email"
            name="email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder={t("emailPlaceholder")}
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={
              fieldErrors.email ? "register-email-error" : undefined
            }
            disabled={isSubmitting || isGooglePending}
            className="w-full rounded-[var(--radius-md)] border border-[var(--border-control)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm text-[var(--fg-primary)] placeholder:text-[var(--fg-tertiary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:opacity-60"
          />
          {fieldErrors.email ? (
            <p
              id="register-email-error"
              className="text-xs text-[var(--destructive)]"
            >
              {fieldErrors.email}
            </p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="register-password"
            className="block text-sm font-medium text-[var(--fg-primary)]"
          >
            {t("passwordLabel")}
          </label>
          <input
            id="register-password"
            name="password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder={t("passwordPlaceholder")}
            aria-invalid={Boolean(fieldErrors.password)}
            aria-describedby={
              fieldErrors.password ? "register-password-error" : undefined
            }
            disabled={isSubmitting || isGooglePending}
            className="w-full rounded-[var(--radius-md)] border border-[var(--border-control)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm text-[var(--fg-primary)] placeholder:text-[var(--fg-tertiary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:opacity-60"
          />
          {fieldErrors.password ? (
            <p
              id="register-password-error"
              className="text-xs text-[var(--destructive)]"
            >
              {fieldErrors.password}
            </p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="register-confirm-password"
            className="block text-sm font-medium text-[var(--fg-primary)]"
          >
            {t("confirmPasswordLabel")}
          </label>
          <input
            id="register-confirm-password"
            name="confirmPassword"
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            placeholder={t("confirmPasswordPlaceholder")}
            aria-invalid={Boolean(fieldErrors.confirmPassword)}
            aria-describedby={
              fieldErrors.confirmPassword
                ? "register-confirm-password-error"
                : undefined
            }
            disabled={isSubmitting || isGooglePending}
            className="w-full rounded-[var(--radius-md)] border border-[var(--border-control)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm text-[var(--fg-primary)] placeholder:text-[var(--fg-tertiary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:opacity-60"
          />
          {fieldErrors.confirmPassword ? (
            <p
              id="register-confirm-password-error"
              className="text-xs text-[var(--destructive)]"
            >
              {fieldErrors.confirmPassword}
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
              <span>{t("registerSubmitting")}</span>
            </>
          ) : (
            <span>{t("registerSubmit")}</span>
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
        {t("hasAccountPrompt")}{" "}
        <Link
          href="/login"
          className="font-medium text-[var(--primary)] hover:text-[var(--primary-hover)] underline-offset-4 hover:underline"
        >
          {t("signInLink")}
        </Link>
      </p>
    </div>
  );
}
