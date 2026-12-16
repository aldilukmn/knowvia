"use client";

import { useCallback, useMemo, useState } from "react";
import { ArrowLeft, Clock, Globe, Unlock } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { PageContainer } from "@/components/layout/container";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Link } from "@/i18n/navigation";
import type { ContentDocumentV1 } from "@/lib/content/content-blocks.schema";
import type {
  PublicDeepDiveDetail,
  PublicDeepDiveSection,
  ReadingDepth,
} from "@/lib/deep-dive/types";
import { BlockRenderer } from "./blocks/block-renderer";
import { DepthToggle } from "./depth-toggle";
import { ReadingProgressBar } from "./reading-progress-bar";
import {
  ReadingTocSidebar,
  type TocSectionEntry,
} from "./reading-toc-sidebar";
import { WorkspaceItemActions } from "@/components/workspace/workspace-item-actions";
import { WorkspaceNotesPanel } from "@/components/workspace/workspace-notes-panel";

interface DeepDiveReaderProps {
  detail: PublicDeepDiveDetail;
  initialDepth?: ReadingDepth;
  isSignedIn?: boolean;
}

function getSectionDocumentForDepth(
  section: PublicDeepDiveSection,
  depth: ReadingDepth,
): ContentDocumentV1 | null {
  switch (depth) {
    case "simple":
      return section.simpleContent;
    case "detailed":
      return section.detailedContent;
    case "academic":
      return section.academicContent;
  }
}

export function DeepDiveReader({
  detail,
  initialDepth = "detailed",
  isSignedIn = false,
}: DeepDiveReaderProps) {
  const locale = useLocale();
  const t = useTranslations("deepDive");
  const tNav = useTranslations("nav");
  const tBreadcrumbs = useTranslations("breadcrumbs");
  const [depth, setDepth] = useState<ReadingDepth>(initialDepth);

  const { deepDive, translation, sections, referencedPapers, referencedEvidence, resolvedImages } =
    detail;
  const sourcePaper = referencedPapers[deepDive.paperId];

  const tocEntries: TocSectionEntry[] = useMemo(
    () =>
      sections.map((section, idx) => ({
        id: section.id,
        anchorId: `section-${section.id}`,
        orderIndex: section.orderIndex,
        sectionType: section.sectionType,
        label:
          section.title?.trim() ||
          `${t("sectionFallbackLabel")} ${idx + 1}`,
      })),
    [sections, t],
  );

  const handleDepthChange = useCallback((nextDepth: ReadingDepth) => {
    // Capture current active section anchor offset so switching depths preserves visual scroll position
    let anchorSectionId: string | null = null;
    let previousTop = 0;

    if (typeof document !== "undefined") {
      const sectionNodes = Array.from(
        document.querySelectorAll<HTMLElement>("[data-deep-dive-section]"),
      );
      for (const node of sectionNodes) {
        const rect = node.getBoundingClientRect();
        if (rect.bottom > 120) {
          anchorSectionId = node.id;
          previousTop = rect.top;
          break;
        }
      }
    }

    setDepth(nextDepth);

    if (anchorSectionId && typeof window !== "undefined") {
      window.requestAnimationFrame(() => {
        const nextNode = document.getElementById(anchorSectionId);
        if (nextNode && typeof window.scrollBy === "function") {
          const newTop = nextNode.getBoundingClientRect().top;
          const delta = newTop - previousTop;
          if (Math.abs(delta) > 4) {
            window.scrollBy({ top: delta, behavior: "auto" });
          }
        }
      });
    }
  }, []);

  const formattedPublishedDate = useMemo(() => {
    if (!deepDive.publishedAt) {
      return null;
    }
    try {
      return new Intl.DateTimeFormat(locale === "en" ? "en-US" : "id-ID", {
        year: "numeric",
        month: "long",
        day: "numeric",
      }).format(new Date(deepDive.publishedAt));
    } catch {
      return null;
    }
  }, [deepDive.publishedAt, locale]);

  return (
    <div className="pb-16">
      {/* Sticky Depth & Reading Progress Bar */}
      <div className="sticky top-16 z-30 border-b border-border bg-surface">
        <PageContainer size="wide" className="py-2.5">
          <div className="mx-auto flex max-w-[1024px] flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Breadcrumbs
                ariaLabel={tBreadcrumbs("ariaLabel")}
                items={[
                  { label: tNav("explore"), href: "/" },
                  { label: tNav("deepDives"), href: "/deep-dive" },
                  { label: translation.title },
                ]}
              />

              <Link
                href="/"
                className="inline-flex min-h-9 items-center gap-1.5 text-body-sm font-medium text-primary hover:text-primary-hover hover:underline"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>{t("backToExplore")}</span>
              </Link>
            </div>

            <DepthToggle value={depth} onChange={handleDepthChange} />
          </div>
        </PageContainer>
        <ReadingProgressBar targetId="deep-dive-article" />
      </div>

      {/* Main Two-Column Reading Shell (2 columns >= 1200px; single column below) */}
      <PageContainer size="wide" className="pt-6 md:pt-8">
        <div className="mx-auto flex w-full max-w-[1024px] flex-col min-[1200px]:flex-row min-[1200px]:items-start min-[1200px]:gap-10">
          <div className="min-[1200px]:order-2">
            <ReadingTocSidebar entries={tocEntries} />
          </div>

          <article
            id="deep-dive-article"
            data-testid="deep-dive-article"
            className="w-full max-w-[744px] rounded-xl border border-border bg-surface p-5 sm:p-8 min-[1200px]:order-1"
          >
            <div className="mx-auto max-w-[680px]">
              {/* Editorial Metadata Header */}
              <header className="space-y-4">
                <div className="flex flex-wrap items-center gap-2.5">
                  <Badge variant="published">
                    <Globe aria-hidden="true" />
                    <span>{t("publishedBadge")}</span>
                  </Badge>

                  <span className="inline-flex items-center gap-1.5 text-caption tabular-nums text-fg-tertiary">
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {t("readingTimeMinutes", {
                        minutes: translation.readingTime,
                      })}
                    </span>
                  </span>

                  {formattedPublishedDate ? (
                    <span className="text-caption text-fg-tertiary">
                      · {t("publishedOn")} {formattedPublishedDate}
                    </span>
                  ) : null}
                </div>

                <h1 className="text-h1 text-foreground">
                  {translation.title}
                </h1>

                {translation.subtitle ? (
                  <p className="text-body-lg text-muted-foreground">
                    {translation.subtitle}
                  </p>
                ) : null}

                {translation.summary ? (
                  <div className="rounded-lg border border-border bg-muted p-4 text-body-sm leading-relaxed text-foreground">
                    <p className="text-label mb-1 text-fg-tertiary">
                      {t("summaryLabel")}
                    </p>
                    <p>{translation.summary}</p>
                  </div>
                ) : null}

                {sourcePaper ? (
                  <div className="rounded-lg border border-border bg-surface-elevated p-4 text-caption">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-label text-fg-tertiary">
                        {t("sourcePaperLabel")}
                      </span>
                      {sourcePaper.openAccess === true ? (
                        <Badge variant="openAccess">
                          <Unlock aria-hidden="true" />
                          <span>{t("openAccessBadge")}</span>
                        </Badge>
                      ) : null}
                    </div>
                    <p className="mt-1.5 text-body-sm font-medium text-foreground">
                      {sourcePaper.title}
                    </p>
                    <p className="mt-1 text-fg-tertiary">
                      {[
                        sourcePaper.authors.join(", "),
                        sourcePaper.journalName,
                        sourcePaper.publicationYear
                          ? String(sourcePaper.publicationYear)
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {sourcePaper.doi ? (
                      <p className="text-code-inline mt-1 break-all text-muted-foreground">
                        DOI: {sourcePaper.doi}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </header>

              <div className="mt-5">
                <WorkspaceItemActions
                  targetType="DEEP_DIVE"
                  targetId={deepDive.id}
                  isSignedIn={isSignedIn}
                  callbackPath={`/${locale}/deep-dive/${deepDive.slug}`}
                />
              </div>

              <Separator className="my-7" />

              {/* Ordered Sections */}
              <div className="space-y-10">
                {sections.map((section, idx) => {
                  const doc = getSectionDocumentForDepth(section, depth);
                  const firstBlockIsH2 =
                    doc?.blocks[0]?.type === "heading" &&
                    doc.blocks[0].data.level === 2;

                  return (
                    <section
                      key={section.id}
                      id={`section-${section.id}`}
                      data-deep-dive-section=""
                      data-section-id={section.id}
                      data-section-type={section.sectionType}
                      data-order-index={section.orderIndex}
                      className="scroll-mt-36"
                    >
                      {section.title ? (
                        firstBlockIsH2 ? (
                          <p className="text-eyebrow mb-1 text-primary tabular-nums">
                            {idx + 1}. {section.title}
                          </p>
                        ) : (
                          <h2 className="text-h2 mb-3 text-foreground">
                            <span className="mr-2 text-primary tabular-nums">
                              {idx + 1}.
                            </span>
                            {section.title}
                          </h2>
                        )
                      ) : null}

                      {doc ? (
                        <BlockRenderer
                          document={doc}
                          referencedPapers={referencedPapers}
                          referencedEvidence={referencedEvidence}
                          resolvedImages={resolvedImages}
                        />
                      ) : (
                        <div
                          role="alert"
                          className="rounded-lg border border-warning-border bg-warning-soft p-4 text-sm text-warning"
                        >
                          {t("invalidDepthContent")}
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>

              <Separator className="my-8" />

              <WorkspaceNotesPanel
                targetType="DEEP_DIVE"
                targetId={deepDive.id}
                isSignedIn={isSignedIn}
                callbackPath={`/${locale}/deep-dive/${deepDive.slug}`}
              />
            </div>
          </article>
        </div>
      </PageContainer>
    </div>
  );
}
