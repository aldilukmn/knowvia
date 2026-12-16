import type { Metadata } from "next";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { PageContainer } from "@/components/layout/container";
import { PublicShell } from "@/components/layout/public-shell";
import { PaperDetailView } from "@/components/papers/paper-detail-view";
import { JsonLdScript } from "@/components/seo/json-ld-script";
import { routing } from "@/i18n/routing";
import { getHeaderSessionUser } from "@/lib/auth/session";
import type { PublicLocale } from "@/lib/deep-dive/types";
import { getPublicPaperDetailById } from "@/lib/research/papers";
import { evaluatePaperIndexability } from "@/lib/seo/indexability";
import {
  buildBreadcrumbJsonLd,
  buildPaperDetailJsonLd,
} from "@/lib/seo/json-ld";
import { buildPaperDetailMetadata } from "@/lib/seo/metadata";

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

  const indexability = paper
    ? evaluatePaperIndexability({
        title: paper.title,
        abstract: paper.abstract,
        doi: paper.doi,
        landingPageUrl: paper.landingPageUrl,
        publicationYear: paper.publicationYear,
        journalName: paper.journalName,
        publisher: paper.publisher,
        isCurated: paper.isCurated,
        authorCount: paper.authors.length,
        publishedDeepDiveCount: paper.deepDives.length,
      })
    : undefined;

  return buildPaperDetailMetadata({
    locale: locale as PublicLocale,
    paper,
    fallbackTitle: t("detail.metaFallbackTitle"),
    fallbackDescription: t("metaDescription"),
    indexability,
    includeHighwire: true,
  });
}

export default async function PaperDetailPage({
  params,
}: PaperDetailPageProps) {
  const { locale, id } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }

  setRequestLocale(locale);

  const [paper, sessionUser, tNav] = await Promise.all([
    getPublicPaperDetailById(id),
    getHeaderSessionUser(),
    getTranslations({ locale, namespace: "nav" }),
  ]);

  if (!paper) {
    notFound();
  }

  const typedLocale = locale as PublicLocale;
  const jsonLd = [
    buildPaperDetailJsonLd(paper),
    buildBreadcrumbJsonLd([
      { name: tNav("explore"), path: `/${typedLocale}` },
      { name: tNav("library"), path: `/${typedLocale}/papers` },
      { name: paper.title, path: `/${typedLocale}/papers/${paper.id}` },
    ]),
  ];

  return (
    <PublicShell user={sessionUser}>
      <JsonLdScript data={jsonLd} />
      <PageContainer size="wide" className="py-8 md:py-10">
        <PaperDetailView
          paper={paper}
          locale={typedLocale}
          isSignedIn={Boolean(sessionUser)}
        />
      </PageContainer>
    </PublicShell>
  );
}
