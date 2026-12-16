import type { Metadata } from "next";
import { AlertTriangle, BookOpen, RotateCcw } from "lucide-react";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { FeaturedDeepDiveGrid } from "@/components/explore/featured-deep-dive-grid";
import { QuestionSearchBar } from "@/components/explore/question-search-bar";
import { TopicChips } from "@/components/explore/topic-chips";
import { PageContainer, PageSection } from "@/components/layout/container";
import { PublicShell } from "@/components/layout/public-shell";
import { JsonLdScript } from "@/components/seo/json-ld-script";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { getHeaderSessionUser } from "@/lib/auth/session";
import { getPublicExploreData } from "@/lib/deep-dive/public-read.service";
import type { PublicExploreData, PublicLocale } from "@/lib/deep-dive/types";
import { logger } from "@/lib/logger";
import { buildWebsiteAndOrganizationJsonLd } from "@/lib/seo/json-ld";
import { buildExploreMetadata } from "@/lib/seo/metadata";

export const dynamic = "force-dynamic";

type LocaleHomePageProps = Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ topic?: string; q?: string }>;
}>;

export async function generateMetadata({
  params,
  searchParams,
}: LocaleHomePageProps): Promise<Metadata> {
  const { locale } = await params;
  const activeLocale = (
    hasLocale(routing.locales, locale) ? locale : routing.defaultLocale
  ) as PublicLocale;
  const [resolvedSearchParams, tMeta] = await Promise.all([
    searchParams,
    getTranslations({ locale: activeLocale, namespace: "meta" }),
  ]);

  const hasFilterOrQuery = Boolean(
    resolvedSearchParams.topic?.trim() || resolvedSearchParams.q?.trim(),
  );

  return buildExploreMetadata({
    locale: activeLocale,
    title: tMeta("title"),
    description: tMeta("description"),
    hasFilterOrQuery,
  });
}

export default async function LocaleHomePage({
  params,
  searchParams,
}: LocaleHomePageProps) {
  const { locale } = await params;

  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }

  setRequestLocale(locale);

  const [resolvedSearchParams, tExplore, sessionUser] = await Promise.all([
    searchParams,
    getTranslations({ locale, namespace: "explore" }),
    getHeaderSessionUser(),
  ]);

  const topicSlug = resolvedSearchParams.topic?.trim() || null;
  const query = resolvedSearchParams.q?.trim() || "";

  let exploreData: PublicExploreData | null = null;
  let loadFailed = false;

  try {
    exploreData = await getPublicExploreData({
      locale: locale as PublicLocale,
      topicSlug,
      query,
    });
  } catch (error) {
    loadFailed = true;
    logger.error(
      {
        event: "explore.load_failed",
        locale,
        errorName: error instanceof Error ? error.name : "UnknownError",
      },
      "Failed to load public Explore catalog from database",
    );
  }

  return (
    <PublicShell user={sessionUser}>
      <JsonLdScript data={buildWebsiteAndOrganizationJsonLd(locale as PublicLocale)} />
      <PageContainer size="main">
        {/* Explore Editorial Hero + Question/Search Entry */}
        <PageSection className="pt-8 pb-6 md:pt-12 md:pb-8">
          <div className="rounded-xl border border-border bg-surface p-6 md:p-10">
            <p className="text-eyebrow text-primary">{tExplore("eyebrow")}</p>
            <h1 className="text-h1 mt-3 max-w-[760px] text-foreground">
              {tExplore("title")}
            </h1>
            <p className="text-body-lg mt-3 max-w-[680px] text-muted-foreground">
              {tExplore("description")}
            </p>

            <div className="mt-6 max-w-[740px]">
              <QuestionSearchBar
                initialQuery={query}
                activeTopicSlug={topicSlug}
              />
            </div>

            {exploreData && exploreData.topics.length > 0 ? (
              <>
                <Separator className="my-6" />
                <TopicChips
                  topics={exploreData.topics}
                  activeTopicSlug={exploreData.activeTopicSlug}
                  query={exploreData.query}
                />
              </>
            ) : null}
          </div>
        </PageSection>

        {/* Published Deep Dives Catalog / Empty State / Honest Error State */}
        <PageSection id="featured-deep-dives" className="pt-2 pb-14">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <div className="space-y-1">
              <h2 className="text-h2 text-foreground">
                {tExplore("deepDives.heading")}
              </h2>
              <p className="text-body-sm text-muted-foreground">
                {tExplore("deepDives.subtitle")}
              </p>
            </div>

            {exploreData ? (
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="default" className="tabular-nums">
                  {tExplore("deepDives.countLabel", {
                    count: exploreData.deepDives.length,
                  })}
                </Badge>
                {topicSlug || query ? (
                  <Link
                    href="/"
                    className="text-body-sm font-medium text-primary hover:text-primary-hover hover:underline"
                  >
                    {tExplore("deepDives.resetFilter")}
                  </Link>
                ) : null}
              </div>
            ) : null}
          </div>

          {loadFailed ? (
            <Card className="border-destructive-border bg-destructive-soft">
              <CardContent className="flex flex-col items-start gap-3 p-6 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <AlertTriangle
                    className="mt-0.5 h-5 w-5 shrink-0 text-destructive"
                    aria-hidden="true"
                  />
                  <div>
                    <h3 className="text-h4 text-destructive">
                      {tExplore("error.title")}
                    </h3>
                    <p className="text-body-sm mt-1 text-foreground">
                      {tExplore("error.description")}
                    </p>
                  </div>
                </div>
                <Button asChild variant="outline">
                  <Link href="/">
                    <RotateCcw aria-hidden="true" />
                    <span>{tExplore("error.retry")}</span>
                  </Link>
                </Button>
              </CardContent>
            </Card>
          ) : exploreData && exploreData.deepDives.length > 0 ? (
            <FeaturedDeepDiveGrid deepDives={exploreData.deepDives} />
          ) : (
            <Card>
              <CardContent className="flex flex-col items-center p-8 text-center">
                <BookOpen
                  className="mb-3 h-8 w-8 text-fg-tertiary"
                  aria-hidden="true"
                />
                <h3 className="text-h4 text-foreground">
                  {tExplore("empty.title")}
                </h3>
                <p className="text-body-sm mt-1.5 max-w-md text-muted-foreground">
                  {tExplore("empty.description")}
                </p>
                {topicSlug || query ? (
                  <Button asChild variant="outline" className="mt-5">
                    <Link href="/">{tExplore("empty.resetFilters")}</Link>
                  </Button>
                ) : null}
              </CardContent>
            </Card>
          )}
        </PageSection>

        <div id="upcoming-modules" className="sr-only" aria-hidden="true" />
      </PageContainer>
    </PublicShell>
  );
}
