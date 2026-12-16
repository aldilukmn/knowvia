import type { WorkspaceDeepDiveCardSummary } from "@/lib/research/workspace/workspace.types";

export function formatWorkspaceDate(iso: string, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale === "en" ? "en-US" : "id-ID", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function resolveDeepDiveTitle(
  deepDive: WorkspaceDeepDiveCardSummary | null,
  locale: string,
): string {
  if (!deepDive) {
    return "Deep Dive";
  }
  const preferred = locale === "en" ? "en" : "id";
  const fallback = preferred === "en" ? "id" : "en";
  return (
    deepDive.titlesByLocale[preferred] ??
    deepDive.titlesByLocale[fallback] ??
    deepDive.slug
  );
}

export function formatBytesToMb(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1);
}
