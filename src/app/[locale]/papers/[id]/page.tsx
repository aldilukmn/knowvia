import type { Metadata } from "next";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { PageContainer } from "@/components/layout/container";
import { PublicShell } from "@/components/layout/public-shell";
import { PaperDetailView } from "@/components/papers/paper-detail-view";
import { siteConfig } from "@/config/site";
import { routing } from "@/i18n/routing";
import { getHeaderSessionUser } from "@/lib/auth/session";
import { getPublicPaperDetailById } from "@/lib/research/papers";

export const dynamic = "force-dynamic";

type PaperDetailPageProps = {
  params: Promise<{ locale: string; id: string }>;
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}): Promise<Metadata> {
  const { locale, id } = await params;
  if (!hasLocale(routing.locales, locale)) {
    return {};
  }

  const t = await getTranslations({ locale, namespace: "papers" });
  let paper = null;
  try {
    paper = await getPublicPaperDetailById(id);
  } catch {
    paper = null;
  }

  if (!paper) {
    return {
      title: `${t("detail.metaFallbackTitle")} | ${siteConfig.name}`,
    };
  }

  return {
    title: `${paper.title} | ${siteConfig.name}`,
    description:
      paper.abstract?.slice(0, 160) ??
      t("metaDescription"),
    alternates: {
      canonical: `/${locale}/papers/${paper.id}`,
    },
  };
}

export default async function PaperDetailPage({
  params,
}: PaperDetailPageProps) {
  const { locale, id } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }

  setRequestLocale(locale);

  const [paper, sessionUser] = await Promise.all([
    getPublicPaperDetailById(id),
    getHeaderSessionUser(),
  ]);

  if (!paper) {
    notFound();
  }

  return (
    <PublicShell user={sessionUser}>
      <PageContainer size="wide" className="py-8 md:py-10">
        <PaperDetailView paper={paper} locale={locale as "id" | "en"} />
      </PageContainer>
    </PublicShell>
  );
}
