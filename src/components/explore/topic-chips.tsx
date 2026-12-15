import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import type { PublicTopicSummary } from "@/lib/deep-dive/types";
import { cn } from "@/lib/utils";

interface TopicChipsProps {
  topics: readonly PublicTopicSummary[];
  activeTopicSlug: string | null;
  query?: string;
}

export function TopicChips({
  topics,
  activeTopicSlug,
  query = "",
}: TopicChipsProps) {
  const locale = useLocale();
  const t = useTranslations("explore.topics");

  if (topics.length === 0) {
    return null;
  }

  function buildTopicHref(slug: string | null): string {
    const params = new URLSearchParams();
    if (slug) {
      params.set("topic", slug);
    }
    if (query.trim().length > 0) {
      params.set("q", query.trim());
    }
    const qs = params.toString();
    return qs.length > 0 ? `/?${qs}` : "/";
  }

  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-h4 text-foreground">{t("heading")}</h2>
      </div>

      <nav
        aria-label={t("ariaLabel")}
        className="flex flex-wrap items-center gap-2"
      >
        <Link
          href={buildTopicHref(null)}
          aria-current={!activeTopicSlug ? "page" : undefined}
          className={cn(
            "inline-flex min-h-10 items-center rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
            !activeTopicSlug
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border-strong bg-surface text-foreground hover:bg-muted",
          )}
        >
          {t("allTopics")}
        </Link>

        {topics.map((topic) => {
          const isActive = activeTopicSlug === topic.slug;
          const label = locale === "en" ? topic.nameEn : topic.nameId;
          return (
            <Link
              key={topic.id}
              href={buildTopicHref(topic.slug)}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "inline-flex min-h-10 items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                isActive
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border-strong bg-surface text-foreground hover:bg-muted",
              )}
            >
              <span>{label}</span>
              {topic.publishedDeepDiveCount > 0 ? (
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.5 text-xs tabular-nums",
                    isActive
                      ? "bg-primary-foreground/20 text-primary-foreground"
                      : "bg-muted text-muted-foreground",
                  )}
                >
                  {topic.publishedDeepDiveCount}
                </span>
              ) : null}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
