import katex from "katex";
import "katex/dist/katex.min.css";

export const KATEX_SECURITY_OPTIONS = {
  throwOnError: false,
  strict: "warn",
  trust: false,
  maxSize: 10,
  maxExpand: 1000,
} as const;

interface MathBlockProps {
  latex: string;
  displayMode: boolean;
}

export function renderSafeKatexHtml(
  latex: string,
  displayMode: boolean,
): { html: string | null; failed: boolean } {
  try {
    const html = katex.renderToString(latex, {
      ...KATEX_SECURITY_OPTIONS,
      displayMode,
    });
    return { html, failed: false };
  } catch {
    return { html: null, failed: true };
  }
}

export function MathBlock({ latex, displayMode }: MathBlockProps) {
  const { html, failed } = renderSafeKatexHtml(latex, displayMode);

  if (failed || !html) {
    return (
      <div
        className="overflow-x-auto rounded-lg border border-border bg-muted px-4 py-3"
        role="math"
        aria-label={latex}
      >
        <code className="text-code-block text-foreground">{latex}</code>
      </div>
    );
  }

  if (displayMode) {
    return (
      <div
        className="overflow-x-auto rounded-lg border border-border bg-muted px-4 py-3 text-foreground"
        role="math"
        aria-label={latex}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  }

  return (
    <span
      className="inline-block max-w-full overflow-x-auto align-middle text-foreground"
      role="math"
      aria-label={latex}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
