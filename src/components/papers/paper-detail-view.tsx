import {
  ArrowLeft,
  BookOpen,
  ExternalLink,
  ShieldCheck,
} from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Link } from "@/i18n/navigation";
import type { PublicPaperDetail } from "@/lib/research/papers/paper-read.service";
import { formatCitationSummary } from "./paper-formatting";
import { PaperDocumentWorkspace } from "./paper-document-workspace";
import { PaperAccessStatusPill } from "./paper-result-card";
import { WorkspaceItemActions } from "@/components/workspace/workspace-item-actions";
import { WorkspaceNotesPanel } from "@/components/workspace/workspace-notes-panel";

interface PaperDetailViewProps {
  paper: PublicPaperDetail;
  locale: "id" | "en";
  isSignedIn?: boolean;
}

export async function PaperDetailView({
  paper,
  locale,
  isSignedIn = false,
}: PaperDetailViewProps) {
  const [t, tNav, tBreadcrumbs] = await Promise.all([
    getTranslations({ locale, namespace: "papers" }),
    getTranslations({ locale, namespace: "nav" }),
    getTranslations({ locale, namespace: "breadcrumbs" }),
  ]);

  const citationLabel = formatCitationSummary(paper.citationCount, {
    unknown: t("metrics.citationsUnknown"),
    zero: t("metrics.citationsZero"),
    count: (n) => t("metrics.citationsCount", { count: n }),
  });

  const oaStatusText =
    paper.openAccess === true
      ? t("status.openAccess")
      : paper.openAccess === false
        ? t("status.closedAccess")
        : t("status.accessUnknown");

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Breadcrumbs
          ariaLabel={tBreadcrumbs("ariaLabel")}
          items={[
            { label: tNav("explore"), href: "/" },
            { label: tNav("library"), href: "/papers" },
            { label: paper.title },
          ]}
        />
        <Link
          href="/papers"
          className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-primary hover:underline"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{t("actions.backToLibrary")}</span>
        </Link>
      </div>

      <article
        data-testid="paper-detail-article"
        data-paper-id={paper.id}
        className="rounded-xl border border-border bg-surface p-6 shadow-[var(--shadow-xs)] md:p-8"
      >
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="published" data-testid="paper-detail-in-library-badge">
            <BookOpen aria-hidden="true" />
            <span>{t("status.inLibrary")}</span>
          </Badge>

          {paper.isCurated ? (
            <Badge variant="verified">
              <ShieldCheck aria-hidden="true" />
              <span>{t("status.curated")}</span>
            </Badge>
          ) : null}

          <PaperAccessStatusPill openAccess={paper.openAccess} />

          <span
            data-testid="paper-detail-citations"
            className="ml-auto text-caption tabular-nums text-fg-tertiary"
          >
            {citationLabel}
          </span>
        </div>

        <h1 className="mt-4 text-h1 text-foreground">{paper.title}</h1>

        {paper.isCurated ? (
          <p className="mt-3 text-caption text-success">{t("detail.curatedNote")}</p>
        ) : null}

        <div className="mt-5">
          <WorkspaceItemActions
            targetType="PAPER"
            targetId={paper.id}
            isSignedIn={isSignedIn}
            callbackPath={`/${locale}/papers/${paper.id}`}
          />
        </div>

        <Separator className="my-6" />

        <div className="grid gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(280px,1fr)]">
          <div className="space-y-8">
            <section className="space-y-2.5">
              <h2 className="text-h3 text-foreground">
                {t("detail.abstractHeading")}
              </h2>
              {paper.abstract ? (
                <p className="text-body leading-relaxed text-foreground">
                  {paper.abstract}
                </p>
              ) : (
                <p className="text-body-sm italic text-fg-tertiary">
                  {t("detail.noAbstract")}
                </p>
              )}
            </section>

            <section className="space-y-3">
              <h2 className="text-h3 text-foreground">
                {t("detail.authorsHeading")}
              </h2>
              {paper.authors.length === 0 ? (
                <p className="text-body-sm text-fg-tertiary">
                  {t("detail.noAuthors")}
                </p>
              ) : (
                <ol className="space-y-2">
                  {paper.authors.map((author) => (
                    <li
                      key={`${author.id}-${author.authorOrder}`}
                      className="flex flex-wrap items-center gap-2 rounded-lg border border-border/70 bg-surface-elevated px-3.5 py-2.5 text-body-sm"
                    >
                      <span className="text-xs font-medium tabular-nums text-fg-tertiary">
                        {author.authorOrder}.
                      </span>
                      <span className="font-medium text-foreground">
                        {author.name}
                      </span>
                      {author.affiliation ? (
                        <span className="text-caption text-muted-foreground">
                          · {author.affiliation}
                        </span>
                      ) : null}
                      {author.isCorresponding ? (
                        <Badge variant="outline">
                          {t("detail.correspondingAuthor")}
                        </Badge>
                      ) : null}
                      {author.orcid ? (
                        <span className="ml-auto font-mono text-xs text-fg-tertiary">
                          ORCID: {author.orcid}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ol>
              )}
            </section>

            {paper.deepDives.length > 0 ? (
              <section className="space-y-3">
                <h2 className="text-h3 text-foreground">
                  {t("detail.deepDivesHeading")}
                </h2>
                <div className="grid gap-3">
                  {paper.deepDives.map((dd) => (
                    <Link
                      key={dd.id}
                      href={`/deep-dive/${dd.slug}`}
                      className="flex items-center justify-between rounded-lg border border-border bg-surface-elevated px-4 py-3 text-sm font-medium text-primary hover:border-border-strong hover:underline"
                    >
                      <span>
                        {dd.titlesByLocale[locale] ??
                          dd.titlesByLocale.id ??
                          dd.titlesByLocale.en ??
                          dd.slug}
                      </span>
                      <span>{t("actions.readDeepDive")}</span>
                    </Link>
                  ))}
                </div>
              </section>
            ) : null}

            {paper.relatedPapers.length > 0 ? (
              <section className="space-y-3">
                <h2 className="text-h3 text-foreground">
                  {t("detail.relatedHeading")}
                </h2>
                <div className="grid gap-3">
                  {paper.relatedPapers.map((rel) => (
                    <Card key={rel.id} className="bg-surface-elevated">
                      <CardHeader className="pb-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="outline">{rel.relationType}</Badge>
                          <PaperAccessStatusPill openAccess={rel.openAccess} />
                        </div>
                        <CardTitle className="text-body font-semibold">
                          <Link
                            href={`/papers/${rel.id}`}
                            className="text-foreground hover:text-primary hover:underline"
                          >
                            {rel.title}
                          </Link>
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="text-caption text-muted-foreground">
                        {[
                          rel.authors.join(", "),
                          rel.journalName,
                          rel.publicationYear ? String(rel.publicationYear) : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </CardContent>
                    </Card>
                  ))}
                </div>
              </section>
            ) : null}
          </div>

          <aside className="space-y-5">
            <Card className="bg-surface-elevated">
              <CardHeader>
                <CardTitle className="text-h4">
                  {t("detail.metadataHeading")}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-body-sm">
                <div>
                  <dt className="text-label text-fg-tertiary">
                    {t("detail.doiLabel")}
                  </dt>
                  <dd className="mt-0.5 break-all font-mono text-xs text-foreground">
                    {paper.doi ?? t("detail.unavailable")}
                  </dd>
                </div>

                <div>
                  <dt className="text-label text-fg-tertiary">
                    {t("detail.yearLabel")}
                  </dt>
                  <dd className="mt-0.5 text-foreground">
                    {paper.publicationYear !== null
                      ? paper.publicationYear
                      : t("detail.unavailable")}
                  </dd>
                </div>

                <div>
                  <dt className="text-label text-fg-tertiary">
                    {t("detail.dateLabel")}
                  </dt>
                  <dd className="mt-0.5 text-foreground">
                    {paper.publicationDate ?? t("detail.unavailable")}
                  </dd>
                </div>

                <div>
                  <dt className="text-label text-fg-tertiary">
                    {t("detail.journalLabel")}
                  </dt>
                  <dd className="mt-0.5 text-foreground">
                    {paper.journalName ?? t("detail.unavailable")}
                  </dd>
                </div>

                <div>
                  <dt className="text-label text-fg-tertiary">
                    {t("detail.publisherLabel")}
                  </dt>
                  <dd className="mt-0.5 text-foreground">
                    {paper.publisher ?? t("detail.unavailable")}
                  </dd>
                </div>

                <div>
                  <dt className="text-label text-fg-tertiary">
                    {t("detail.typeLabel")}
                  </dt>
                  <dd className="mt-0.5 text-foreground">
                    {paper.paperType ?? t("detail.unavailable")}
                  </dd>
                </div>

                <div>
                  <dt className="text-label text-fg-tertiary">
                    {t("detail.languageLabel")}
                  </dt>
                  <dd className="mt-0.5 uppercase text-foreground">
                    {paper.language ?? t("detail.unavailable")}
                  </dd>
                </div>

                <div>
                  <dt className="text-label text-fg-tertiary">
                    {t("detail.citationsLabel")}
                  </dt>
                  <dd className="mt-0.5 text-foreground">{citationLabel}</dd>
                </div>

                <div>
                  <dt className="text-label text-fg-tertiary">
                    {t("detail.openAccessLabel")}
                  </dt>
                  <dd className="mt-0.5 text-foreground">{oaStatusText}</dd>
                </div>

                {paper.landingPageUrl ? (
                  <div className="pt-2">
                    <a
                      href={paper.landingPageUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-primary hover:underline"
                    >
                      <span>{t("actions.viewLandingPage")}</span>
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  </div>
                ) : null}
              </CardContent>
            </Card>

            {paper.topics.length > 0 ? (
              <Card className="bg-surface-elevated">
                <CardHeader>
                  <CardTitle className="text-h4">
                    {t("detail.topicsHeading")}
                  </CardTitle>
                </CardHeader>
                <CardContent className="flex flex-wrap gap-2">
                  {paper.topics.map((topic) => (
                    <Link key={topic.id} href={`/topics/${topic.slug}`}>
                      <Badge variant="outline" className="hover:border-primary">
                        {locale === "en" ? topic.nameEn : topic.nameId}
                      </Badge>
                    </Link>
                  ))}
                </CardContent>
              </Card>
            ) : null}

            {paper.externalSources.length > 0 ? (
              <Card className="bg-surface-elevated">
                <CardHeader>
                  <CardTitle className="text-h4">
                    {t("detail.sourcesHeading")}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-xs">
                  {paper.externalSources.map((src) => (
                    <div
                      key={`${src.provider}:${src.externalId}`}
                      className="flex items-center justify-between gap-2"
                    >
                      <span className="font-mono text-muted-foreground">
                        {src.provider}: {src.externalId}
                      </span>
                      {src.sourceUrl ? (
                        <a
                          href={src.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer nofollow"
                          className="inline-flex items-center gap-1 text-primary hover:underline"
                        >
                          <span>{t("actions.viewExternalRecord")}</span>
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                      ) : null}
                    </div>
                  ))}
                </CardContent>
              </Card>
            ) : null}
          </aside>
        </div>

        <PaperDocumentWorkspace
          paperId={paper.id}
          isSignedIn={isSignedIn}
          externalFallbackUrl={
            paper.landingPageUrl ?? paper.externalSources[0]?.sourceUrl ?? null
          }
        />

        <WorkspaceNotesPanel
          targetType="PAPER"
          targetId={paper.id}
          isSignedIn={isSignedIn}
          callbackPath={`/${locale}/papers/${paper.id}`}
        />
      </article>
    </div>
  );
}
