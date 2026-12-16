import type { Metadata } from "next";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { DeepDiveReader } from "@/components/deep-dive/deep-dive-reader";
import { PublicShell } from "@/components/layout/public-shell";
import { JsonLdScript } from "@/components/seo/json-ld-script";
import { routing } from "@/i18n/routing";
import { getHeaderSessionUser } from "@/lib/auth/session";
import { getPublicDeepDiveBySlug } from "@/lib/deep-dive/public-read.service";
import type { PublicLocale, ReadingDepth } from "@/lib/deep-dive/types";
import {
  buildBreadcrumbJsonLd,
  buildDeepDiveJsonLd,
} from "@/lib/seo/json-ld";
import { buildDeepDiveDetailMetadata } from "@/lib/seo/metadata";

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
  searchParams,
}: DeepDivePageProps): Promise<Metadata> {
  const [{ locale, slug }, resolvedSearchParams] = await Promise.all([
    params,
    searchParams,
  ]);
  if (!hasLocale(routing.locales, locale)) {
    return {};
  }

  let detail = null;
  try {
    detail = await getPublicDeepDiveBySlug(slug, locale as PublicLocale);
  } catch {
    detail = null;
  }

  return buildDeepDiveDetailMetadata({
    locale: locale as PublicLocale,
    detail,
    hasDepthQueryParam: Boolean(resolvedSearchParams.depth?.trim()),
  });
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

  const [resolvedSearchParams, detail, sessionUser, tNav] = await Promise.all([
    searchParams,
    getPublicDeepDiveBySlug(slug, locale as PublicLocale),
    getHeaderSessionUser(),
    getTranslations({ locale, namespace: "nav" }),
  ]);

  if (!detail) {
    notFound();
  }

  const initialDepth = parseInitialDepth(resolvedSearchParams.depth);
  const typedLocale = locale as PublicLocale;
  const jsonLd = [
    buildDeepDiveJsonLd(typedLocale, detail),
    buildBreadcrumbJsonLd([
      { name: tNav("explore"), path: `/${typedLocale}` },
      { name: tNav("deepDives"), path: `/${typedLocale}/deep-dive` },
      {
        name: detail.translation.title,
        path: `/${typedLocale}/deep-dive/${detail.deepDive.slug}`,
      },
    ]),
  ];

  return (
    <PublicShell user={sessionUser}>
      <JsonLdScript data={jsonLd} />
      <DeepDiveReader
        detail={detail}
        initialDepth={initialDepth}
        isSignedIn={Boolean(sessionUser)}
      />
    </PublicShell>
  );
}
