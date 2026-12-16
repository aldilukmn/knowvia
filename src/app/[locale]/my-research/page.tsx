import type { Metadata } from "next";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound, redirect } from "next/navigation";
import { PageContainer } from "@/components/layout/container";
import { PublicShell } from "@/components/layout/public-shell";
import {
  type HubTabKey,
  MyResearchHubClient,
} from "@/components/workspace/my-research-hub-client";
import { siteConfig } from "@/config/site";
import { routing } from "@/i18n/routing";
import { getHeaderSessionUser } from "@/lib/auth/session";
import { WorkspaceService } from "@/lib/research/workspace";
import { buildNoIndexPageMetadata } from "@/lib/seo/metadata";

export const dynamic = "force-dynamic";

type MyResearchPageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ tab?: string }>;
};

function parseInitialTab(raw?: string): HubTabKey {
  if (raw === "history" || raw === "notes" || raw === "files") {
    return raw;
  }
  return "overview";
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const activeLocale = hasLocale(routing.locales, locale)
    ? locale
    : routing.defaultLocale;
  const t = await getTranslations({
    locale: activeLocale,
    namespace: "workspace",
  });
  return buildNoIndexPageMetadata({
    title: `${t("hub.title")} — ${siteConfig.name}`,
    description: t("hub.description"),
  });
}

export default async function MyResearchPage({
  params,
  searchParams,
}: MyResearchPageProps) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }
  setRequestLocale(locale);

  const sessionUser = await getHeaderSessionUser();
  if (!sessionUser) {
    redirect(
      `/${locale}/login?callbackUrl=${encodeURIComponent(`/${locale}/my-research`)}`,
    );
  }

  const [resolvedSearchParams, summary] = await Promise.all([
    searchParams,
    new WorkspaceService().getWorkspaceSummary(sessionUser.id),
  ]);

  return (
    <PublicShell user={sessionUser}>
      <PageContainer size="wide" className="py-8 md:py-10">
        <MyResearchHubClient
          initialSummary={summary}
          initialTab={parseInitialTab(resolvedSearchParams.tab)}
        />
      </PageContainer>
    </PublicShell>
  );
}
