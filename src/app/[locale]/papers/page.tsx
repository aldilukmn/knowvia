import type { Metadata } from "next";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { PageContainer } from "@/components/layout/container";
import { PublicShell } from "@/components/layout/public-shell";
import { ResearchLibraryClient } from "@/components/papers/research-library-client";
import { siteConfig } from "@/config/site";
import { routing } from "@/i18n/routing";
import { getHeaderSessionUser } from "@/lib/auth/session";
import {
  parseUnifiedSearchParams,
  searchUnifiedPapers,
  type ParsedUnifiedPaperSearchQuery,
} from "@/lib/research/search";

export const dynamic = "force-dynamic";

type PapersPageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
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
  const t = await getTranslations({ locale: activeLocale, namespace: "papers" });

  return {
    title: `${t("metaTitle")} | ${siteConfig.name}`,
    description: t("metaDescription"),
  };
}

function safeParseLibraryQuery(
  rawParams: Record<string, string | string[] | undefined>,
): ParsedUnifiedPaperSearchQuery {
  try {
    return parseUnifiedSearchParams(rawParams);
  } catch {
    return parseUnifiedSearchParams({});
  }
}

export default async function PapersLibraryPage({
  params,
  searchParams,
}: PapersPageProps) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }

  setRequestLocale(locale);

  const [resolvedSearchParams, sessionUser] = await Promise.all([
    searchParams,
    getHeaderSessionUser(),
  ]);

  const query = safeParseLibraryQuery(resolvedSearchParams);
  const initialData = await searchUnifiedPapers(query);

  return (
    <PublicShell user={sessionUser}>
      <PageContainer size="wide" className="py-8 md:py-10">
        <ResearchLibraryClient initialData={initialData} />
      </PageContainer>
    </PublicShell>
  );
}
