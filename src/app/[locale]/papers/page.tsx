import type { Metadata } from "next";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { PageContainer } from "@/components/layout/container";
import { PublicShell } from "@/components/layout/public-shell";
import { ResearchLibraryClient } from "@/components/papers/research-library-client";
import { routing } from "@/i18n/routing";
import { getHeaderSessionUser } from "@/lib/auth/session";
import type { PublicLocale } from "@/lib/deep-dive/types";
import {
  parseUnifiedSearchParams,
  searchUnifiedPapers,
  type ParsedUnifiedPaperSearchQuery,
} from "@/lib/research/search";
import { buildLibraryMetadata } from "@/lib/seo/metadata";

export const dynamic = "force-dynamic";

type PapersPageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({
  params,
  searchParams,
}: PapersPageProps): Promise<Metadata> {
  const [{ locale }, resolvedSearchParams] = await Promise.all([
    params,
    searchParams,
  ]);
  const activeLocale = (
    hasLocale(routing.locales, locale) ? locale : routing.defaultLocale
  ) as PublicLocale;
  const t = await getTranslations({ locale: activeLocale, namespace: "papers" });
  const hasSearchOrFilterParams = Object.entries(resolvedSearchParams).some(
    ([, val]) =>
      Array.isArray(val)
        ? val.some((entry) => entry.trim().length > 0)
        : typeof val === "string" && val.trim().length > 0,
  );

  return buildLibraryMetadata({
    locale: activeLocale,
    title: t("metaTitle"),
    description: t("metaDescription"),
    hasSearchOrFilterParams,
  });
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
