import type { Metadata } from "next";
import { Globe } from "lucide-react";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound, redirect } from "next/navigation";
import { PageContainer } from "@/components/layout/container";
import { PublicShell } from "@/components/layout/public-shell";
import { ExternalIngestionState } from "@/components/papers/external-ingestion-state";
import { ExternalPaperPreviewActions } from "@/components/papers/external-paper-preview-actions";
import { formatCitationSummary } from "@/components/papers/paper-formatting";
import { PaperAccessStatusPill } from "@/components/papers/paper-result-card";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { siteConfig } from "@/config/site";
import { routing } from "@/i18n/routing";
import { getHeaderSessionUser } from "@/lib/auth/session";
import { isAppError } from "@/lib/errors/app-error";
import {
  previewExternalPaperReadOnly,
  type ExternalPaperPreviewResult,
} from "@/lib/research/papers";

export const dynamic = "force-dynamic";

type ExternalPaperPageProps = {
  params: Promise<{
    locale: string;
    provider: string;
    externalId: string[];
  }>;
};

function decodeExternalId(segments: string[]): string | null {
  const joined = segments.join("/");
  try {
    return decodeURIComponent(joined);
  } catch {
    return null;
  }
}

export async function generateMetadata({
  params,
}: ExternalPaperPageProps): Promise<Metadata> {
  const { locale } = await params;
  const activeLocale = hasLocale(routing.locales, locale)
    ? locale
    : routing.defaultLocale;
  const t = await getTranslations({ locale: activeLocale, namespace: "papers" });

  return {
    title: `${t("ingestion.previewTitle")} | ${siteConfig.name}`,
    description: t("metaDescription"),
    robots: {
      index: false,
      follow: false,
    },
  };
}

/**
 * Strictly read-only external paper preview page.
 * Crawlers, link unfurlers, and browser GET navigations NEVER mutate PostgreSQL;
 * persistence occurs exclusively when the user submits the explicit POST action.
 */
export default async function ExternalPaperResolutionPage({
  params,
}: ExternalPaperPageProps) {
  const { locale, provider, externalId: rawSegments } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }

  setRequestLocale(locale);
  const [sessionUser, t] = await Promise.all([
    getHeaderSessionUser(),
    getTranslations({ locale, namespace: "papers" }),
  ]);
  const decodedExternalId = decodeExternalId(rawSegments);

  if (!decodedExternalId) {
    return (
      <PublicShell user={sessionUser}>
        <PageContainer size="wide" className="py-10">
          <ExternalIngestionState locale={locale as "id" | "en"} kind="not_found" />
        </PageContainer>
      </PublicShell>
    );
  }

  let result: ExternalPaperPreviewResult | null = null;
  let failureKind: "error" | "not_found" | null = null;

  try {
    result = await previewExternalPaperReadOnly(provider, decodedExternalId);
  } catch (error) {
    if (isAppError(error) && (error.statusCode === 404 || error.statusCode === 400)) {
      failureKind = "not_found";
    } else {
      failureKind = "error";
    }
  }

  if (result?.status === "IN_LIBRARY") {
    redirect(`/${locale}/papers/${result.paperId}`);
  }

  const retryHref = `/papers/external/${encodeURIComponent(provider)}/${encodeURIComponent(decodedExternalId)}`;

  if (!result || result.status !== "EXTERNAL_PREVIEW") {
    return (
      <PublicShell user={sessionUser}>
        <PageContainer size="wide" className="py-10">
          <ExternalIngestionState
            locale={locale as "id" | "en"}
            kind={failureKind ?? "error"}
            retryHref={retryHref}
          />
        </PageContainer>
      </PublicShell>
    );
  }

  const { preview } = result;
  const citationLabel = formatCitationSummary(preview.citationCount, {
    unknown: t("metrics.citationsUnknown"),
    zero: t("metrics.citationsZero"),
    count: (n) => t("metrics.citationsCount", { count: n }),
  });

  const authorLine = preview.authors.map((a) => a.name).join(", ");
  const venueLine = [
    preview.journalName ?? preview.publisher,
    preview.publicationYear !== null ? String(preview.publicationYear) : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <PublicShell user={sessionUser}>
      <PageContainer size="wide" className="py-8 md:py-10">
        <Card
          data-testid="external-paper-preview-card"
          className="mx-auto max-w-3xl bg-surface"
        >
          <CardHeader className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="info" data-testid="paper-source-badge">
                <Globe aria-hidden="true" />
                <span>{t("status.external")}</span>
              </Badge>
              <Badge variant="outline">{result.provider}</Badge>
              <PaperAccessStatusPill openAccess={preview.openAccess.isOpenAccess} />
              <span className="ml-auto text-caption tabular-nums text-fg-tertiary">
                {citationLabel}
              </span>
            </div>

            <CardTitle className="text-h1 leading-snug text-foreground">
              {preview.title}
            </CardTitle>

            {(authorLine || venueLine) && (
              <p className="text-body-sm text-muted-foreground">
                {[authorLine, venueLine].filter(Boolean).join(" — ")}
              </p>
            )}
          </CardHeader>

          <CardContent className="space-y-6">
            <div className="rounded-lg border border-border bg-surface-elevated p-4 text-body-sm text-muted-foreground">
              {t("ingestion.previewNotice")}
            </div>

            <section className="space-y-2">
              <h2 className="text-h4 text-foreground">
                {t("detail.abstractHeading")}
              </h2>
              {preview.abstract ? (
                <p className="text-body leading-relaxed text-foreground">
                  {preview.abstract}
                </p>
              ) : (
                <p className="text-body-sm italic text-fg-tertiary">
                  {t("detail.noAbstract")}
                </p>
              )}
            </section>

            {preview.doi ? (
              <p className="font-mono text-xs text-fg-tertiary">
                DOI: {preview.doi}
              </p>
            ) : null}

            <Separator />

            <ExternalPaperPreviewActions
              locale={locale as "id" | "en"}
              provider={result.provider}
              externalId={result.externalId}
              sourceUrl={preview.sourceUrl ?? preview.landingPageUrl}
            />
          </CardContent>
        </Card>
      </PageContainer>
    </PublicShell>
  );
}
