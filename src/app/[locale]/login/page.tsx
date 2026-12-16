import type { Metadata } from "next";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/auth-shell";
import { LoginForm } from "@/components/auth/login-form";
import { siteConfig } from "@/config/site";
import { routing } from "@/i18n/routing";
import { isGoogleOAuthConfigured } from "@/lib/auth/credentials";
import { sanitizeCallbackUrl } from "@/lib/auth/redirect";
import { getOptionalSession } from "@/lib/auth/session";
import { buildNoIndexPageMetadata } from "@/lib/seo/metadata";

export const dynamic = "force-dynamic";

type LoginPageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{
    callbackUrl?: string;
    error?: string;
    registered?: string;
  }>;
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const activeLocale = hasLocale(routing.locales, locale)
    ? locale
    : routing.defaultLocale;
  const tAuth = await getTranslations({
    locale: activeLocale,
    namespace: "auth",
  });

  return buildNoIndexPageMetadata({
    title: `${tAuth("loginTitle")} — ${siteConfig.name}`,
    description: tAuth("loginSubtitle"),
  });
}

export default async function LoginPage({
  params,
  searchParams,
}: LoginPageProps) {
  const { locale } = await params;
  const activeLocale = hasLocale(routing.locales, locale)
    ? locale
    : routing.defaultLocale;

  setRequestLocale(activeLocale);

  const [tAuth, resolvedSearchParams, session] = await Promise.all([
    getTranslations({ locale: activeLocale, namespace: "auth" }),
    searchParams,
    getOptionalSession(),
  ]);

  const safeCallbackUrl = sanitizeCallbackUrl(
    resolvedSearchParams.callbackUrl,
    `/${activeLocale}`,
  );
  if (session?.user?.id) {
    redirect(safeCallbackUrl);
  }
  const googleEnabled = isGoogleOAuthConfigured();

  return (
    <AuthShell
      title={tAuth("loginTitle")}
      subtitle={tAuth("loginSubtitle")}
      currentPath="/login"
    >
      <LoginForm
        callbackUrl={safeCallbackUrl}
        googleEnabled={googleEnabled}
        initialError={resolvedSearchParams.error}
        registeredSuccess={resolvedSearchParams.registered === "1"}
      />
    </AuthShell>
  );
}
