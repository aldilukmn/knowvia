import type { Metadata } from "next";
import { hasLocale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { DeepDiveReader } from "@/components/deep-dive/deep-dive-reader";
import { PublicShell } from "@/components/layout/public-shell";
import { siteConfig } from "@/config/site";
import { routing } from "@/i18n/routing";
import { getHeaderSessionUser } from "@/lib/auth/session";
import { getPublicDeepDiveBySlug } from "@/lib/deep-dive/public-read.service";
import type { PublicLocale, ReadingDepth } from "@/lib/deep-dive/types";

export const dynamic = "force-dynamic";

type DeepDivePageProps = {
  params: Promise<{ locale: string; slug: string }>;
  searchParams: Promise<{ depth?: string }>;
};

function parseInitialDepth(rawDepth?: string): ReadingDepth {
  if (rawDepth === "simple" || rawDepth === "detailed" || rawDepth === "academic") {
    return rawDepth;
  }
  return "detailed";
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale, slug } = await params;
  if (!hasLocale(routing.locales, locale)) {
    return {};
  }

  let detail = null;
  try {
    detail = await getPublicDeepDiveBySlug(slug, locale as PublicLocale);
  } catch {
    detail = null;
  }

  if (!detail) {
    return {
      title: siteConfig.name,
    };
  }

  const canonicalPath = `/${locale}/deep-dive/${detail.deepDive.slug}`;
  return {
    title: detail.translation.seoTitle || detail.translation.title,
    description:
      detail.translation.seoDescription ||
      detail.translation.summary ||
      siteConfig.metadata[locale as PublicLocale].description,
    alternates: {
      canonical: canonicalPath,
    },
  };
}

export default async function DeepDivePage({
  params,
  searchParams,
}: DeepDivePageProps) {
  const { locale, slug } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }

  setRequestLocale(locale);

  const [resolvedSearchParams, detail, sessionUser] = await Promise.all([
    searchParams,
    getPublicDeepDiveBySlug(slug, locale as PublicLocale),
    getHeaderSessionUser(),
  ]);

  if (!detail) {
    notFound();
  }

  const initialDepth = parseInitialDepth(resolvedSearchParams.depth);

  return (
    <PublicShell user={sessionUser}>
      <DeepDiveReader detail={detail} initialDepth={initialDepth} />
    </PublicShell>
  );
}
