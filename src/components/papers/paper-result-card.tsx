"use client";

import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  ExternalLink,
  Globe,
  Lock,
  ShieldCheck,
  Unlock,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Link } from "@/i18n/navigation";
import type { UnifiedSearchResultItem } from "@/lib/research/search/search.types";
import { formatCitationSummary } from "./paper-formatting";

export function PaperAccessStatusPill({
  openAccess,
}: {
  openAccess: boolean | null;
}) {
  const t = useTranslations("papers");

  if (openAccess === true) {
    return (
      <Badge variant="openAccess" data-testid="paper-oa-badge">
        <Unlock aria-hidden="true" />
        <span>{t("status.openAccess")}</span>
      </Badge>
    );
  }

  if (openAccess === false) {
    return (
      <Badge variant="outline" data-testid="paper-closed-badge">
        <Lock aria-hidden="true" />
        <span>{t("status.closedAccess")}</span>
      </Badge>
    );
  }

  return (
    <Badge variant="outline" data-testid="paper-unknown-oa-badge">
      <span>{t("status.accessUnknown")}</span>
    </Badge>
  );
}

interface PaperResultCardProps {
  item: UnifiedSearchResultItem;
}

export function PaperResultCard({ item }: PaperResultCardProps) {
  const t = useTranslations("papers");
  const isExternal = item.sourceStatus === "EXTERNAL";

  const targetHref =
    item.sourceStatus === "IN_LIBRARY" && item.paperId
      ? `/papers/${item.paperId}`
      : item.externalRef
        ? `/papers/external/${item.externalRef.provider}/${encodeURIComponent(item.externalRef.externalId)}`
        : "/papers";

  const authorLine = item.authors.map((a) => a.name).join(", ");
  const venueLine = [
    item.journalName ?? item.publisher,
    item.publicationYear !== null ? String(item.publicationYear) : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const citationLabel = formatCitationSummary(item.citationCount, {
    unknown: t("metrics.citationsUnknown"),
    zero: t("metrics.citationsZero"),
    count: (n) => t("metrics.citationsCount", { count: n }),
  });

  return (
    <Card
      data-testid={`paper-card-${item.resultKey}`}
      data-source-status={item.sourceStatus}
      className="flex flex-col justify-between transition-colors duration-[var(--duration-fast)] hover:border-border-strong"
    >
      <CardHeader className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {item.sourceStatus === "IN_LIBRARY" ? (
            <Badge variant="published" data-testid="paper-source-badge">
              <BookOpen aria-hidden="true" />
              <span>{t("status.inLibrary")}</span>
            </Badge>
          ) : (
            <Badge variant="info" data-testid="paper-source-badge">
              <Globe aria-hidden="true" />
              <span>{t("status.external")}</span>
            </Badge>
          )}

          {item.identityStatus === "AMBIGUOUS_CANDIDATE" ? (
            <Badge variant="warning" data-testid="paper-ambiguous-badge">
              <AlertTriangle aria-hidden="true" />
              <span>{t("status.ambiguous")}</span>
            </Badge>
          ) : null}

          {item.isCurated ? (
            <Badge variant="verified">
              <ShieldCheck aria-hidden="true" />
              <span>{t("status.curated")}</span>
            </Badge>
          ) : null}

          <PaperAccessStatusPill openAccess={item.openAccess} />

          <span className="ml-auto text-caption tabular-nums text-fg-tertiary">
            {citationLabel}
          </span>
        </div>

        <CardTitle className="text-h3 leading-snug">
          <Link
            href={targetHref}
            prefetch={isExternal ? false : undefined}
            rel={isExternal ? "nofollow" : undefined}
            className="text-foreground transition-colors hover:text-primary hover:underline"
          >
            {item.title}
          </Link>
        </CardTitle>

        {(authorLine || venueLine) && (
          <p className="text-caption text-muted-foreground">
            {[authorLine, venueLine].filter(Boolean).join(" — ")}
          </p>
        )}
      </CardHeader>

      <CardContent className="space-y-3">
        {item.abstract ? (
          <p className="line-clamp-3 text-body-sm leading-relaxed text-muted-foreground">
            {item.abstract}
          </p>
        ) : null}

        {item.doi ? (
          <p className="font-mono text-xs text-fg-tertiary">DOI: {item.doi}</p>
        ) : null}
      </CardContent>

      <CardFooter className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-4">
        <Link
          href={targetHref}
          prefetch={isExternal ? false : undefined}
          rel={isExternal ? "nofollow" : undefined}
          data-testid={`open-paper-${item.resultKey}`}
          className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-primary hover:text-primary-hover hover:underline"
        >
          <span>
            {item.sourceStatus === "IN_LIBRARY"
              ? t("actions.openDetail")
              : t("actions.inspectAndSave")}
          </span>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>

        <div className="flex flex-wrap items-center gap-3">
          {item.deepDiveSlug ? (
            <Link
              href={`/deep-dive/${item.deepDiveSlug}`}
              className="inline-flex min-h-9 items-center gap-1 text-xs font-medium text-muted-foreground hover:text-primary hover:underline"
            >
              <span>{t("actions.readDeepDive")}</span>
            </Link>
          ) : null}
          {item.sourceStatus === "EXTERNAL" && item.sourceUrl ? (
            <a
              href={item.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-9 items-center gap-1 text-xs text-fg-tertiary hover:text-foreground hover:underline"
            >
              <span>{item.provider ?? "Source"}</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          ) : null}
        </div>
      </CardFooter>
    </Card>
  );
}
