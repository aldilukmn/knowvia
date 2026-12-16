import type { Metadata } from "next";
import { BookOpen } from "lucide-react";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { FeaturedDeepDiveGrid } from "@/components/explore/featured-deep-dive-grid";
import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { PageContainer, PageSection } from "@/components/layout/container";
import { PublicShell } from "@/components/layout/public-shell";
import { JsonLdScript } from "@/components/seo/json-ld-script";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { getHeaderSessionUser } from "@/lib/auth/session";
import { getPublicExploreData } from "@/lib/deep-dive/public-read.service";
import type { PublicLocale } from "@/lib/deep-dive/types";
import {
  buildBreadcrumbJsonLd,
  buildTopicCollectionJsonLd,
} from "@/lib/seo/json-ld";
import { buildDeepDiveIndexMetadata } from "@/lib/seo/metadata";

export const dynamic = "force-dynamic";

type DeepDiveCatalogProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ q?: string }>;
};

export async function generateMetadata({
  params,
  searchParams,
}: DeepDiveCatalogProps): Promise<Metadata> {
  const [{ locale }, resolvedSearchParams] = await Promise.all([
    params,
    searchParams,
  ]);
  const activeLocale = (
    hasLocale(routing.locales, locale) ? locale : routing.defaultLocale
  ) as PublicLocale;
  const tCatalog = await getTranslations({
    locale: activeLocale,
    namespace: "deepDiveCatalog",
  });

  const baseMeta = buildDeepDiveIndexMetadata({
    locale: activeLocale,
    title: tCatalog("metaTitle"),
    description: tCatalog("metaDescription"),
  });

  if (resolvedSearchParams.q?.trim()) {
    return {
      title: baseMeta.title,
      description: baseMeta.description,
      robots: { index: false, follow: true },
    };
  }

  return baseMeta;
}

export default async function DeepDiveCatalogPage({
  params,
  searchParams,
}: DeepDiveCatalogProps) {
  const [{ locale }, resolvedSearchParams] = await Promise.all([
    params,
    searchParams,
  ]);
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }

  setRequestLocale(locale);
  const typedLocale = locale as PublicLocale;
  const query = resolvedSearchParams.q?.trim() ?? "";

  const [sessionUser, data, tNav, tCatalog, tBreadcrumbs] = await Promise.all([
    getHeaderSessionUser(),
    getPublicExploreData({
      locale: typedLocale,
      query,
      limit: 24,
    }),
    getTranslations({ locale: typedLocale, namespace: "nav" }),
    getTranslations({ locale: typedLocale, namespace: "deepDiveCatalog" }),
    getTranslations({ locale: typedLocale, namespace: "breadcrumbs" }),
  ]);

  const jsonLd = [
    buildTopicCollectionJsonLd({
      locale: typedLocale,
      slug: "deep-dive",
      name: tCatalog("title"),
      description: tCatalog("description"),
    }),
    buildBreadcrumbJsonLd([
      { name: tNav("explore"), path: `/${typedLocale}` },
      { name: tNav("deepDives"), path: `/${typedLocale}/deep-dive` },
    ]),
  ];

  return (
    <PublicShell user={sessionUser}>
      <JsonLdScript data={jsonLd} />
      <PageContainer size="wide" className="py-8 md:py-10">
        <Breadcrumbs
          ariaLabel={tBreadcrumbs("ariaLabel")}
          className="mb-5"
          items={[
            { label: tNav("explore"), href: "/" },
            { label: tNav("deepDives") },
          ]}
        />

        <PageSection className="pb-6">
          <div className="rounded-xl border border-border bg-surface p-6 md:p-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-eyebrow text-primary">{tCatalog("eyebrow")}</p>
              <Badge variant="default" className="tabular-nums">
                {tCatalog("countLabel", { count: data.deepDives.length })}
              </Badge>
            </div>
            <h1 className="text-h1 mt-2 text-foreground">{tCatalog("title")}</h1>
            <p className="text-body-lg mt-2.5 max-w-3xl text-muted-foreground">
              {tCatalog("description")}
            </p>
          </div>
        </PageSection>

        <PageSection className="pb-12">
          {data.deepDives.length > 0 ? (
            <FeaturedDeepDiveGrid deepDives={data.deepDives} />
          ) : (
            <Card>
              <CardContent className="flex flex-col items-center p-8 text-center">
                <BookOpen
                  className="mb-3 h-8 w-8 text-fg-tertiary"
                  aria-hidden="true"
                />
                <h2 className="text-h4 text-foreground">
                  {tCatalog("emptyTitle")}
                </h2>
                <p className="text-body-sm mt-1.5 max-w-md text-muted-foreground">
                  {tCatalog("emptyDescription")}
                </p>
                <Button asChild variant="outline" className="mt-5">
                  <Link href="/">{tCatalog("backToExplore")}</Link>
                </Button>
              </CardContent>
            </Card>
          )}
        </PageSection>
      </PageContainer>
    </PublicShell>
  );
}
