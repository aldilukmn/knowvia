/**
 * Shared formatting helpers for Research Library paper displays.
 * Safe for both Server Components and Client Components.
 */
export function formatCitationSummary(
  citationCount: number | null,
  labels: {
    unknown: string;
    zero: string;
    count: (n: number) => string;
  },
): string {
  if (citationCount === null) {
    return labels.unknown;
  }
  if (citationCount === 0) {
    return labels.zero;
  }
  return labels.count(citationCount);
}
