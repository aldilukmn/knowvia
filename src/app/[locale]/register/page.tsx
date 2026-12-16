import type { Metadata } from "next";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/auth-shell";
import { RegisterForm } from "@/components/auth/register-form";
import { siteConfig } from "@/config/site";
import { routing } from "@/i18n/routing";
import { isGoogleOAuthConfigured } from "@/lib/auth/credentials";
import { sanitizeCallbackUrl } from "@/lib/auth/redirect";
import { getOptionalSession } from "@/lib/auth/session";
import { buildNoIndexPageMetadata } from "@/lib/seo/metadata";

export const dynamic = "force-dynamic";

type RegisterPageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{
    callbackUrl?: string;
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
    title: `${tAuth("registerTitle")} — ${siteConfig.name}`,
    description: tAuth("registerSubtitle"),
  });
}

export default async function RegisterPage({
  params,
  searchParams,
}: RegisterPageProps) {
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
      title={tAuth("registerTitle")}
      subtitle={tAuth("registerSubtitle")}
      currentPath="/register"
    >
      <RegisterForm
        callbackUrl={safeCallbackUrl}
        googleEnabled={googleEnabled}
      />
    </AuthShell>
  );
}
