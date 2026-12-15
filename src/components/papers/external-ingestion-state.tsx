import { AlertCircle, AlertTriangle, ArrowLeft, RotateCcw } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Link } from "@/i18n/navigation";

interface ExternalIngestionStateProps {
  locale: "id" | "en";
  kind: "error" | "not_found" | "ambiguous";
  retryHref?: string;
  ambiguousReason?: string;
  candidatePaperIds?: string[];
  previewTitle?: string;
}

export async function ExternalIngestionState({
  locale,
  kind,
  retryHref,
  ambiguousReason,
  candidatePaperIds = [],
  previewTitle,
}: ExternalIngestionStateProps) {
  const t = await getTranslations({ locale, namespace: "papers" });

  if (kind === "ambiguous") {
    return (
      <Card
        data-testid="external-ingestion-ambiguous"
        className="mx-auto max-w-2xl border-warning-border bg-surface"
      >
        <CardHeader className="space-y-2">
          <div className="flex items-center gap-2">
            <Badge variant="warning">
              <AlertTriangle aria-hidden="true" />
              <span>{t("status.ambiguous")}</span>
            </Badge>
          </div>
          <CardTitle className="text-h2">{t("ingestion.ambiguousTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {previewTitle ? (
            <p className="text-body-sm font-medium text-foreground">
              {previewTitle}
            </p>
          ) : null}
          <p className="text-body-sm text-muted-foreground">
            {t("ingestion.ambiguousDescription")}
          </p>
          {ambiguousReason ? (
            <p className="font-mono text-xs text-fg-tertiary">
              {t("ingestion.ambiguousReasonLabel")}: {ambiguousReason}
            </p>
          ) : null}
          {candidatePaperIds.length > 0 ? (
            <div className="space-y-2">
              <p className="text-label text-fg-tertiary">
                {t("ingestion.ambiguousCandidatesLabel")}
              </p>
              <div className="flex flex-wrap gap-2">
                {candidatePaperIds.map((id, idx) => (
                  <Button key={id} asChild variant="outline" size="sm">
                    <Link href={`/papers/${id}`}>
                      {t("ingestion.inspectCandidate", { index: idx + 1 })}
                    </Link>
                  </Button>
                ))}
              </div>
            </div>
          ) : null}
          <div className="pt-2">
            <Button asChild variant="secondary">
              <Link href="/papers">
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>{t("actions.backToLibrary")}</span>
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  const isNotFound = kind === "not_found";

  return (
    <Card
      data-testid={
        isNotFound
          ? "external-ingestion-not-found"
          : "external-ingestion-error"
      }
      className="mx-auto max-w-2xl border-destructive-border bg-surface"
    >
      <CardHeader className="space-y-2">
        <div className="flex items-center gap-2 text-destructive">
          <AlertCircle className="h-5 w-5" aria-hidden="true" />
          <CardTitle className="text-h2 text-foreground">
            {isNotFound ? t("ingestion.notFoundTitle") : t("ingestion.errorTitle")}
          </CardTitle>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        <p className="text-body-sm text-muted-foreground">
          {isNotFound
            ? t("ingestion.notFoundDescription")
            : t("ingestion.errorDescription")}
        </p>

        <div className="flex flex-wrap gap-3">
          {!isNotFound && retryHref ? (
            <Button asChild variant="default">
              <Link href={retryHref}>
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>{t("actions.retry")}</span>
              </Link>
            </Button>
          ) : null}
          <Button asChild variant="outline">
            <Link href="/papers">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>{t("actions.backToLibrary")}</span>
            </Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
