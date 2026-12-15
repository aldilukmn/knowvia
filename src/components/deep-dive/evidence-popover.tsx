"use client";

import { AlertCircle, BookOpen, Info, ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import type { CitationBlock } from "@/lib/content/content-blocks.schema";
import type {
  PublicReferencedEvidence,
  PublicReferencedPaper,
} from "@/lib/deep-dive/types";

interface EvidencePopoverProps {
  block: CitationBlock;
  referencedPapers: Record<string, PublicReferencedPaper>;
  referencedEvidence: Record<string, PublicReferencedEvidence>;
}

function formatPaperCitationLine(paper: PublicReferencedPaper): string {
  const parts: string[] = [];
  if (paper.authors.length > 0) {
    parts.push(
      paper.authors.length > 2
        ? `${paper.authors[0]} et al.`
        : paper.authors.join(", "),
    );
  }
  if (paper.publicationYear) {
    parts.push(String(paper.publicationYear));
  }
  if (paper.journalName) {
    parts.push(paper.journalName);
  }
  return parts.join(" · ");
}

export function EvidencePopover({
  block,
  referencedPapers,
  referencedEvidence,
}: EvidencePopoverProps) {
  const t = useTranslations("deepDive.citation");

  const data = block.data;
  const paper = referencedPapers[data.paperId];
  const evidence =
    data.kind === "evidence"
      ? referencedEvidence[data.evidenceCitationId]
      : undefined;

  const hasPaperMismatch = Boolean(
    data.kind === "evidence" && evidence && evidence.paperId !== data.paperId,
  );
  const isVerifiedEvidence = Boolean(
    data.kind === "evidence" &&
      evidence &&
      !hasPaperMismatch &&
      evidence.verificationStatus === "VERIFIED",
  );
  const isMissingEvidence = Boolean(data.kind === "evidence" && !evidence);

  const pageNumber =
    data.pageNumber ?? (isVerifiedEvidence ? evidence?.pageNumber : undefined);
  const shortLabel = data.label?.trim();

  if (data.kind === "reference") {
    return (
      <div className="my-2">
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="inline-flex max-w-full items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <Badge variant="info" className="max-w-full cursor-pointer py-1">
                <BookOpen aria-hidden="true" />
                <span className="truncate">
                  {shortLabel || t("referenceBadge")}
                </span>
                {pageNumber ? (
                  <span className="text-code-inline font-medium">
                    p. {pageNumber}
                  </span>
                ) : null}
              </Badge>
            </button>
          </PopoverTrigger>
          <PopoverContent>
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <Badge variant="info">
                  <BookOpen aria-hidden="true" />
                  <span>{t("referenceBadge")}</span>
                </Badge>
                {pageNumber ? (
                  <span className="text-code-inline text-fg-tertiary">
                    p. {pageNumber}
                  </span>
                ) : null}
              </div>

              <p className="text-caption text-muted-foreground">
                {t("referenceExplanation")}
              </p>

              {data.quote ? (
                <blockquote className="rounded-md bg-muted p-2.5 text-caption leading-relaxed text-foreground">
                  &ldquo;{data.quote}&rdquo;
                </blockquote>
              ) : null}

              {paper ? (
                <div className="border-t border-border pt-2 text-caption">
                  <p className="font-medium text-foreground">{paper.title}</p>
                  <p className="mt-0.5 text-fg-tertiary">
                    {formatPaperCitationLine(paper)}
                  </p>
                  {paper.doi ? (
                    <p className="text-code-inline mt-1 break-all text-muted-foreground">
                      DOI: {paper.doi}
                    </p>
                  ) : null}
                </div>
              ) : (
                <p className="text-caption text-fg-tertiary">
                  {t("paperUnavailable")}
                </p>
              )}
            </div>
          </PopoverContent>
        </Popover>
      </div>
    );
  }

  if (isVerifiedEvidence && evidence) {
    return (
      <div className="my-2">
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="inline-flex max-w-full items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <Badge
                variant="verified"
                className="max-w-full cursor-pointer py-1"
              >
                <ShieldCheck aria-hidden="true" />
                <span className="truncate">
                  {t("verifiedBadge")}
                  {shortLabel ? ` · ${shortLabel}` : ""}
                </span>
                {pageNumber ? (
                  <span className="text-code-inline font-medium">
                    p. {pageNumber}
                  </span>
                ) : null}
              </Badge>
            </button>
          </PopoverTrigger>
          <PopoverContent>
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <Badge variant="verified">
                  <ShieldCheck aria-hidden="true" />
                  <span>{t("verifiedBadge")}</span>
                </Badge>
                {pageNumber ? (
                  <span className="text-code-inline text-fg-tertiary">
                    p. {pageNumber}
                  </span>
                ) : null}
              </div>

              {evidence.claim ? (
                <div>
                  <p className="text-label text-fg-tertiary">
                    {t("claimLabel")}
                  </p>
                  <p className="mt-0.5 text-body-sm font-medium text-foreground">
                    {evidence.claim}
                  </p>
                </div>
              ) : null}

              {(evidence.quote || data.quote) ? (
                <blockquote className="rounded-md bg-muted p-2.5 text-caption leading-relaxed text-foreground">
                  &ldquo;{evidence.quote || data.quote}&rdquo;
                </blockquote>
              ) : null}

              {paper ? (
                <div className="border-t border-border pt-2 text-caption">
                  <p className="font-medium text-foreground">{paper.title}</p>
                  <p className="mt-0.5 text-fg-tertiary">
                    {formatPaperCitationLine(paper)}
                  </p>
                  {paper.doi ? (
                    <p className="text-code-inline mt-1 break-all text-muted-foreground">
                      DOI: {paper.doi}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          </PopoverContent>
        </Popover>
      </div>
    );
  }

  // Non-VERIFIED (PENDING, UNVERIFIED, REJECTED), cross-paper mismatch, or missing record:
  // Never show Verified badge and never expose internal editorial status details publicly.
  const fallbackMessage = isMissingEvidence
    ? t("missingEvidenceFallback")
    : t("unverifiedEvidenceFallback");

  return (
    <div className="my-2">
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="inline-flex max-w-full items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <Badge variant="outline" className="max-w-full cursor-pointer py-1">
              {isMissingEvidence ? (
                <Info aria-hidden="true" />
              ) : (
                <AlertCircle aria-hidden="true" />
              )}
              <span className="truncate">
                {shortLabel || t("unavailableBadge")}
              </span>
              {data.pageNumber ? (
                <span className="text-code-inline font-medium">
                  p. {data.pageNumber}
                </span>
              ) : null}
            </Badge>
          </button>
        </PopoverTrigger>
        <PopoverContent>
          <div className="space-y-2.5">
            <Badge variant="outline">
              <Info aria-hidden="true" />
              <span>{t("unavailableBadge")}</span>
            </Badge>

            <p className="text-body-sm text-foreground">{fallbackMessage}</p>

            {data.quote ? (
              <blockquote className="rounded-md bg-muted p-2.5 text-caption leading-relaxed text-muted-foreground">
                &ldquo;{data.quote}&rdquo;
              </blockquote>
            ) : null}

            {paper ? (
              <div className="border-t border-border pt-2 text-caption">
                <p className="font-medium text-foreground">{paper.title}</p>
                <p className="mt-0.5 text-fg-tertiary">
                  {formatPaperCitationLine(paper)}
                </p>
              </div>
            ) : null}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
