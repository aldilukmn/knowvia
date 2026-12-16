import type { Metadata } from "next";
import { BookOpen, Layers } from "lucide-react";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { FeaturedDeepDiveGrid } from "@/components/explore/featured-deep-dive-grid";
import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { PageContainer, PageSection } from "@/components/layout/container";
import { PublicShell } from "@/components/layout/public-shell";
import { PaperResultCard } from "@/components/papers/paper-result-card";
import { JsonLdScript } from "@/components/seo/json-ld-script";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { getHeaderSessionUser } from "@/lib/auth/session";
import type { PublicLocale } from "@/lib/deep-dive/types";
import { getPublicTopicDiscoveryData } from "@/lib/research/discovery/public-topic.service";
import { parseUnifiedSearchParams } from "@/lib/research/search";
import {
  buildBreadcrumbJsonLd,
  buildTopicCollectionJsonLd,
} from "@/lib/seo/json-ld";
import { buildTopicMetadata } from "@/lib/seo/metadata";

export const dynamic = "force-dynamic";

type TopicPageProps = {
  params: Promise<{ locale: string; slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({
  params,
  searchParams,
}: TopicPageProps): Promise<Metadata> {
  const [{ locale, slug }, resolvedSearchParams] = await Promise.all([
    params,
    searchParams,
  ]);
  if (!hasLocale(routing.locales, locale)) {
    return {};
  }

  const typedLocale = locale as PublicLocale;
  const data = await getPublicTopicDiscoveryData({
    slug,
    locale: typedLocale,
  });

  if (!data) {
    return {
      robots: { index: false, follow: false },
    };
  }

  const tTopics = await getTranslations({
    locale: typedLocale,
    namespace: "topics",
  });
  const localizedName =
    typedLocale === "en" ? data.topic.nameEn : data.topic.nameId;
  const localizedDesc =
    (typedLocale === "en"
      ? data.topic.descriptionEn
      : data.topic.descriptionId) ??
    tTopics("fallbackDescription", { name: localizedName });

  const pageNum = Number.parseInt(
    typeof resolvedSearchParams.page === "string"
      ? resolvedSearchParams.page
      : "1",
    10,
  );
  const hasFilterOrPagination =
    (Number.isFinite(pageNum) && pageNum > 1) ||
    Boolean(resolvedSearchParams.openAccess) ||
    Boolean(resolvedSearchParams.yearFrom) ||
    Boolean(resolvedSearchParams.yearTo) ||
    Boolean(resolvedSearchParams.sort);

  return buildTopicMetadata({
    locale: typedLocale,
    slug: data.topic.slug,
    name: localizedName,
    description: localizedDesc,
    eligibleLocales: {
      id: data.eligibility.eligibilityByLocale.id.indexable,
      en: data.eligibility.eligibilityByLocale.en.indexable,
    },
    hasFilterOrPagination,
  });
}

export default async function TopicDetailPage({
  params,
  searchParams,
}: TopicPageProps) {
  const [{ locale, slug }, resolvedSearchParams] = await Promise.all([
    params,
    searchParams,
  ]);
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }

  setRequestLocale(locale);
  const typedLocale = locale as PublicLocale;

  let parsedQuery;
  try {
    parsedQuery = parseUnifiedSearchParams(resolvedSearchParams);
  } catch {
    parsedQuery = parseUnifiedSearchParams({});
  }

  const [sessionUser, data, tNav, tTopics, tBreadcrumbs] = await Promise.all([
    getHeaderSessionUser(),
    getPublicTopicDiscoveryData({
      slug,
      locale: typedLocale,
      paperQuery: parsedQuery,
    }),
    getTranslations({ locale: typedLocale, namespace: "nav" }),
    getTranslations({ locale: typedLocale, namespace: "topics" }),
    getTranslations({ locale: typedLocale, namespace: "breadcrumbs" }),
  ]);

  if (!data) {
    notFound();
  }

  const topicName =
    typedLocale === "en" ? data.topic.nameEn : data.topic.nameId;
  const topicDescription =
    typedLocale === "en" ? data.topic.descriptionEn : data.topic.descriptionId;

  const jsonLd = [
    buildTopicCollectionJsonLd({
      locale: typedLocale,
      slug: data.topic.slug,
      name: topicName,
      description: topicDescription,
    }),
    buildBreadcrumbJsonLd([
      { name: tNav("explore"), path: `/${typedLocale}` },
      { name: topicName, path: `/${typedLocale}/topics/${data.topic.slug}` },
    ]),
  ];

  const { pagination, items: paperItems } = data.papersResult;

  return (
    <PublicShell user={sessionUser}>
      <JsonLdScript data={jsonLd} />
      <PageContainer size="wide" className="py-8 md:py-10">
        <Breadcrumbs
          ariaLabel={tBreadcrumbs("ariaLabel")}
          className="mb-5"
          items={[
            { label: tNav("explore"), href: "/" },
            { label: topicName },
          ]}
        />

        <PageSection className="pb-6">
          <div className="rounded-xl border border-border bg-surface p-6 md:p-8">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">
                <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{tTopics("eyebrow")}</span>
              </Badge>
              <Badge variant="default" className="tabular-nums">
                {tTopics("deepDiveCount", { count: data.deepDives.length })}
              </Badge>
              <Badge variant="default" className="tabular-nums">
                {tTopics("paperCount", { count: pagination.totalCount })}
              </Badge>
            </div>

            <h1 className="text-h1 mt-3 text-foreground">{topicName}</h1>

            {topicDescription ? (
              <p className="text-body-lg mt-2.5 max-w-3xl text-muted-foreground">
                {topicDescription}
              </p>
            ) : (
              <p className="text-body-sm mt-2.5 italic text-fg-tertiary">
                {tTopics("noDescription")}
              </p>
            )}
          </div>
        </PageSection>

        <PageSection className="space-y-4 py-4">
          <div className="space-y-1">
            <h2 className="text-h2 text-foreground">
              {tTopics("deepDivesHeading")}
            </h2>
            <p className="text-body-sm text-muted-foreground">
              {tTopics("deepDivesSubtitle")}
            </p>
          </div>

          {data.deepDives.length > 0 ? (
            <FeaturedDeepDiveGrid deepDives={data.deepDives} />
          ) : (
            <Card>
              <CardContent className="flex items-center gap-3 p-6 text-body-sm text-muted-foreground">
                <BookOpen className="h-5 w-5 shrink-0 text-fg-tertiary" aria-hidden="true" />
                <span>{tTopics("emptyDeepDives")}</span>
              </CardContent>
            </Card>
          )}
        </PageSection>

        <Separator className="my-8" />

        <PageSection className="space-y-4 pb-10">
          <div className="space-y-1">
            <h2 className="text-h2 text-foreground">
              {tTopics("papersHeading")}
            </h2>
            <p className="text-body-sm text-muted-foreground">
              {tTopics("papersSubtitle")}
            </p>
          </div>

          {paperItems.length > 0 ? (
            <>
              <div
                data-testid="topic-papers-grid"
                className="grid gap-4 md:grid-cols-2"
              >
                {paperItems.map((item) => (
                  <PaperResultCard key={item.resultKey} item={item} />
                ))}
              </div>

              {pagination.page > 1 || pagination.hasNextPage ? (
                <div className="flex items-center justify-between pt-4">
                  <Button
                    asChild={pagination.page > 1}
                    variant="outline"
                    disabled={pagination.page <= 1}
                  >
                    {pagination.page > 1 ? (
                      <Link
                        href={`/topics/${data.topic.slug}?page=${pagination.page - 1}`}
                      >
                        {tTopics("previousPage")}
                      </Link>
                    ) : (
                      <span>{tTopics("previousPage")}</span>
                    )}
                  </Button>

                  <span className="text-body-sm text-muted-foreground">
                    {tTopics("pageIndicator", { page: pagination.page })}
                  </span>

                  <Button
                    asChild={pagination.hasNextPage}
                    variant="outline"
                    disabled={!pagination.hasNextPage}
                  >
                    {pagination.hasNextPage ? (
                      <Link
                        href={`/topics/${data.topic.slug}?page=${pagination.page + 1}`}
                      >
                        {tTopics("nextPage")}
                      </Link>
                    ) : (
                      <span>{tTopics("nextPage")}</span>
                    )}
                  </Button>
                </div>
              ) : null}
            </>
          ) : (
            <Card>
              <CardContent className="p-6 text-body-sm text-muted-foreground">
                {tTopics("emptyPapers")}
              </CardContent>
            </Card>
          )}
        </PageSection>
      </PageContainer>
    </PublicShell>
  );
}
