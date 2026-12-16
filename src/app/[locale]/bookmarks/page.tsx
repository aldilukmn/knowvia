import type { Metadata } from "next";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound, redirect } from "next/navigation";
import { PageContainer } from "@/components/layout/container";
import { PublicShell } from "@/components/layout/public-shell";
import { BookmarksPageClient } from "@/components/workspace/bookmarks-page-client";
import { siteConfig } from "@/config/site";
import { routing } from "@/i18n/routing";
import { getHeaderSessionUser } from "@/lib/auth/session";
import { WorkspaceService } from "@/lib/research/workspace";
import { buildNoIndexPageMetadata } from "@/lib/seo/metadata";

export const dynamic = "force-dynamic";

type BookmarksPageProps = {
  params: Promise<{ locale: string }>;
};

export async function generateMetadata({
  params,
}: BookmarksPageProps): Promise<Metadata> {
  const { locale } = await params;
  const activeLocale = hasLocale(routing.locales, locale)
    ? locale
    : routing.defaultLocale;
  const t = await getTranslations({
    locale: activeLocale,
    namespace: "workspace",
  });
  return buildNoIndexPageMetadata({
    title: `${t("bookmarksPage.title")} — ${siteConfig.name}`,
    description: t("bookmarksPage.description"),
  });
}

export default async function BookmarksPage({ params }: BookmarksPageProps) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }
  setRequestLocale(locale);

  const sessionUser = await getHeaderSessionUser();
  if (!sessionUser) {
    redirect(
      `/${locale}/login?callbackUrl=${encodeURIComponent(`/${locale}/bookmarks`)}`,
    );
  }

  const initialBookmarks = await new WorkspaceService().listBookmarks(
    sessionUser.id,
    { type: "ALL", page: 1, perPage: 20 },
  );

  return (
    <PublicShell user={sessionUser}>
      <PageContainer size="wide" className="py-8 md:py-10">
        <BookmarksPageClient
          initialItems={initialBookmarks.items}
          initialPagination={initialBookmarks.pagination}
        />
      </PageContainer>
    </PublicShell>
  );
}
