"use client";

import { useState } from "react";
import { AlertCircle, ArrowLeft, BookPlus, ExternalLink, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";

interface ExternalPaperPreviewActionsProps {
  locale: "id" | "en";
  provider: string;
  externalId: string;
  sourceUrl: string | null;
}

interface AmbiguousResponseState {
  reason: string;
  candidatePaperIds: string[];
}

export function ExternalPaperPreviewActions({
  locale,
  provider,
  externalId,
  sourceUrl,
}: ExternalPaperPreviewActionsProps) {
  const t = useTranslations("papers");
  const router = useRouter();

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [ambiguousState, setAmbiguousState] =
    useState<AmbiguousResponseState | null>(null);

  async function handleIngestAndOpen() {
    if (isSubmitting) {
      return;
    }
    setIsSubmitting(true);
    setErrorMessage(null);
    setAmbiguousState(null);

    try {
      const endpoint = `/api/v1/papers/external/${encodeURIComponent(provider)}/${encodeURIComponent(externalId)}`;
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: "{}",
      });

      const payload = (await response.json().catch(() => null)) as {
        success?: boolean;
        data?: {
          status?: "READY" | "AMBIGUOUS";
          paperId?: string | null;
          resolution?: {
            reason?: string;
            candidatePaperIds?: string[];
          };
        };
        error?: { message?: string };
      } | null;

      if (!response.ok || !payload?.success || !payload.data) {
        setErrorMessage(
          payload?.error?.message ?? t("ingestion.errorDescription"),
        );
        return;
      }

      if (payload.data.status === "READY" && payload.data.paperId) {
        router.replace(`/${locale}/papers/${payload.data.paperId}`);
        router.refresh();
        return;
      }

      if (payload.data.status === "AMBIGUOUS") {
        setAmbiguousState({
          reason: payload.data.resolution?.reason ?? "AMBIGUOUS",
          candidatePaperIds: payload.data.resolution?.candidatePaperIds ?? [],
        });
        return;
      }

      setErrorMessage(t("ingestion.errorDescription"));
    } catch {
      setErrorMessage(t("ingestion.errorDescription"));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="default"
          disabled={isSubmitting}
          onClick={() => {
            void handleIngestAndOpen();
          }}
          data-testid="external-paper-ingest-submit"
        >
          {isSubmitting ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <BookPlus className="h-4 w-4" aria-hidden="true" />
          )}
          <span>
            {isSubmitting
              ? t("ingestion.savingToLibrary")
              : t("actions.inspectAndSave")}
          </span>
        </Button>

        {sourceUrl ? (
          <Button asChild variant="outline">
            <a href={sourceUrl} target="_blank" rel="noopener noreferrer">
              <span>{t("actions.viewExternalRecord")}</span>
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
            </a>
          </Button>
        ) : null}

        <Button asChild variant="ghost">
          <Link href="/papers">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>{t("actions.backToLibrary")}</span>
          </Link>
        </Button>
      </div>

      {errorMessage ? (
        <div
          role="alert"
          data-testid="external-paper-ingest-error"
          className="flex items-start gap-2.5 rounded-lg border border-destructive-border bg-destructive-soft p-3.5 text-body-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      {ambiguousState ? (
        <div
          data-testid="external-ingestion-ambiguous"
          className="space-y-3 rounded-lg border border-warning-border bg-warning-soft p-4"
        >
          <div className="flex items-center gap-2">
            <Badge variant="warning">{t("status.ambiguous")}</Badge>
            <span className="font-mono text-xs text-fg-tertiary">
              {t("ingestion.ambiguousReasonLabel")}: {ambiguousState.reason}
            </span>
          </div>
          <p className="text-body-sm text-foreground">
            {t("ingestion.ambiguousDescription")}
          </p>
          {ambiguousState.candidatePaperIds.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {ambiguousState.candidatePaperIds.map((candidateId, index) => (
                <Button key={candidateId} asChild variant="outline" size="sm">
                  <Link href={`/papers/${candidateId}`}>
                    {t("ingestion.inspectCandidate", { index: index + 1 })}
                  </Link>
                </Button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
