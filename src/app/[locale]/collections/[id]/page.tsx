import type { Metadata } from "next";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound, redirect } from "next/navigation";
import { PageContainer } from "@/components/layout/container";
import { PublicShell } from "@/components/layout/public-shell";
import { CollectionDetailClient } from "@/components/workspace/collection-detail-client";
import { siteConfig } from "@/config/site";
import { routing } from "@/i18n/routing";
import { getHeaderSessionUser } from "@/lib/auth/session";
import { isAppError } from "@/lib/errors/app-error";
import { WorkspaceService } from "@/lib/research/workspace";
import { buildNoIndexPageMetadata } from "@/lib/seo/metadata";

export const dynamic = "force-dynamic";

type CollectionDetailPageProps = {
  params: Promise<{ locale: string; id: string }>;
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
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
    title: `${t("collectionsPage.title")} — ${siteConfig.name}`,
    description: t("collectionsPage.description"),
  });
}

export default async function CollectionDetailPage({
  params,
}: CollectionDetailPageProps) {
  const { locale, id } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }
  setRequestLocale(locale);

  const sessionUser = await getHeaderSessionUser();
  if (!sessionUser) {
    redirect(
      `/${locale}/login?callbackUrl=${encodeURIComponent(`/${locale}/collections/${id}`)}`,
    );
  }

  let detail;
  try {
    detail = await new WorkspaceService().getCollectionDetail(
      sessionUser.id,
      id,
      { page: 1, perPage: 20 },
    );
  } catch (error) {
    if (isAppError(error) && (error.statusCode === 404 || error.statusCode === 400)) {
      notFound();
    }
    throw error;
  }

  return (
    <PublicShell user={sessionUser}>
      <PageContainer size="wide" className="py-8 md:py-10">
        <CollectionDetailClient initialDetail={detail} />
      </PageContainer>
    </PublicShell>
  );
}
