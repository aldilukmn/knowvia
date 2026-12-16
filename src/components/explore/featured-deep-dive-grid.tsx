import { ArrowRight, Clock, Globe, Unlock } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Link } from "@/i18n/navigation";
import type { PublicExploreDeepDiveCard } from "@/lib/deep-dive/types";

interface FeaturedDeepDiveGridProps {
  deepDives: readonly PublicExploreDeepDiveCard[];
}

export function FeaturedDeepDiveGrid({
  deepDives,
}: FeaturedDeepDiveGridProps) {
  const locale = useLocale();
  const t = useTranslations("explore.deepDives");

  return (
    <div className="grid gap-5 md:grid-cols-2">
      {deepDives.map((item) => {
        const href = `/deep-dive/${item.slug}`;
        return (
          <Card
            key={item.id}
            data-testid={`deep-dive-card-${item.slug}`}
            className="flex flex-col justify-between transition-colors duration-[var(--duration-fast)] hover:border-border-strong"
          >
            <CardHeader className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="published">
                  <Globe aria-hidden="true" />
                  <span>{t("publishedBadge")}</span>
                </Badge>

                {item.paper.openAccess === true ? (
                  <Badge variant="openAccess">
                    <Unlock aria-hidden="true" />
                    <span>{t("openAccessBadge")}</span>
                  </Badge>
                ) : null}

                <span className="ml-auto inline-flex items-center gap-1 text-caption tabular-nums text-fg-tertiary">
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {t("readingTimeMinutes", { minutes: item.readingTime })}
                  </span>
                </span>
              </div>

              <CardTitle className="text-h3 leading-snug">
                <Link
                  href={href}
                  className="text-foreground transition-colors hover:text-primary hover:underline"
                >
                  {item.title}
                </Link>
              </CardTitle>

              {item.subtitle ? (
                <p className="text-body-sm font-medium text-muted-foreground">
                  {item.subtitle}
                </p>
              ) : null}
            </CardHeader>

            <CardContent className="space-y-4">
              {item.summary ? (
                <p className="text-body-sm leading-relaxed text-muted-foreground">
                  {item.summary}
                </p>
              ) : null}

              {item.topics.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {item.topics.map((topic) => (
                    <Link key={topic.id} href={`/topics/${topic.slug}`}>
                      <Badge variant="default" className="hover:border-primary">
                        {locale === "en" ? topic.nameEn : topic.nameId}
                      </Badge>
                    </Link>
                  ))}
                </div>
              ) : null}

              <div className="rounded-md border border-border bg-muted px-3 py-2 text-caption text-muted-foreground">
                <p className="line-clamp-1 font-medium text-foreground">
                  {item.paper.title}
                </p>
                <p className="mt-0.5 text-fg-tertiary">
                  {[
                    item.paper.authors.slice(0, 2).join(", "),
                    item.paper.journalName,
                    item.paper.publicationYear
                      ? String(item.paper.publicationYear)
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {item.paper.doi ? (
                  <p className="mt-1 truncate text-fg-tertiary">
                    DOI:{" "}
                    <code className="text-code-inline text-foreground">
                      {item.paper.doi}
                    </code>
                  </p>
                ) : null}
              </div>
            </CardContent>

            <CardFooter className="border-t border-border pt-4">
              <Link
                href={href}
                className="inline-flex min-h-10 items-center gap-1.5 text-body-sm font-medium text-primary hover:text-primary-hover hover:underline"
              >
                <span>{t("readArticle")}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </CardFooter>
          </Card>
        );
      })}
    </div>
  );
}
