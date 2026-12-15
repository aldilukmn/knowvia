import { hasLocale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { notFound, redirect } from "next/navigation";
import { PageContainer } from "@/components/layout/container";
import { PublicShell } from "@/components/layout/public-shell";
import { ExternalIngestionState } from "@/components/papers/external-ingestion-state";
import { routing } from "@/i18n/routing";
import { getHeaderSessionUser } from "@/lib/auth/session";
import { isAppError } from "@/lib/errors/app-error";
import {
  resolveAndIngestExternalPaper,
  type ResolveAndIngestResult,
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

export default async function ExternalPaperResolutionPage({
  params,
}: ExternalPaperPageProps) {
  const { locale, provider, externalId: rawSegments } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }

  setRequestLocale(locale);
  const sessionUser = await getHeaderSessionUser();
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

  let result: ResolveAndIngestResult | null = null;
  let failureKind: "error" | "not_found" | null = null;

  try {
    result = await resolveAndIngestExternalPaper(provider, decodedExternalId);
  } catch (error) {
    if (isAppError(error) && (error.statusCode === 404 || error.statusCode === 400)) {
      failureKind = "not_found";
    } else {
      failureKind = "error";
    }
  }

  if (result?.status === "READY") {
    redirect(`/${locale}/papers/${result.paperId}`);
  }

  const retryHref = `/papers/external/${encodeURIComponent(provider)}/${encodeURIComponent(decodedExternalId)}`;

  return (
    <PublicShell user={sessionUser}>
      <PageContainer size="wide" className="py-10">
        {result?.status === "AMBIGUOUS" ? (
          <ExternalIngestionState
            locale={locale as "id" | "en"}
            kind="ambiguous"
            ambiguousReason={result.resolution.reason}
            candidatePaperIds={result.resolution.candidatePaperIds}
            previewTitle={result.preview.title}
          />
        ) : (
          <ExternalIngestionState
            locale={locale as "id" | "en"}
            kind={failureKind ?? "error"}
            retryHref={retryHref}
          />
        )}
      </PageContainer>
    </PublicShell>
  );
}
