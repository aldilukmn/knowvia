"use client";

import ReactMarkdown from "react-markdown";
import type { Components } from "react-markdown";

const ALLOWED_MARKDOWN_ELEMENTS = [
  "p",
  "strong",
  "em",
  "code",
  "a",
  "ul",
  "ol",
  "li",
  "br",
];

const ALLOWED_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

export function sanitizeMarkdownUrl(rawUrl: string | undefined): string | null {
  if (typeof rawUrl !== "string") {
    return null;
  }
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) {
    return null;
  }

  // Reject protocol-relative or whitespace/control-obfuscated schemes
  if (trimmed.startsWith("//") || /[\u0000-\u001F\u007F]/.test(trimmed)) {
    return null;
  }

  try {
    const parsed = new URL(trimmed);
    if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

interface SafeMarkdownProps {
  content: string;
  inline?: boolean;
  className?: string;
}

export function SafeMarkdown({
  content,
  inline = false,
  className,
}: SafeMarkdownProps) {
  const components: Components = {
    p: ({ children }) =>
      inline ? (
        <span className={className}>{children}</span>
      ) : (
        <p
          className={
            className ??
            "text-base leading-[1.7] text-foreground md:text-[17px] md:leading-[1.75] [&:not(:last-child)]:mb-4"
          }
        >
          {children}
        </p>
      ),
    strong: ({ children }) => (
      <strong className="font-semibold text-foreground">{children}</strong>
    ),
    em: ({ children }) => <em className="italic">{children}</em>,
    code: ({ children }) => (
      <code className="text-code-inline rounded-sm bg-muted px-1.5 py-0.5 text-foreground">
        {children}
      </code>
    ),
    ul: ({ children }) => (
      <ul className="my-3 list-disc space-y-2 pl-6 text-base leading-[1.7] text-foreground md:text-[17px]">
        {children}
      </ul>
    ),
    ol: ({ children }) => (
      <ol className="my-3 list-decimal space-y-2 pl-6 text-base leading-[1.7] text-foreground md:text-[17px]">
        {children}
      </ol>
    ),
    li: ({ children }) => <li className="leading-[1.7]">{children}</li>,
    a: ({ href, children }) => {
      const safeHref = sanitizeMarkdownUrl(href);
      if (!safeHref) {
        return <span className="underline decoration-dotted">{children}</span>;
      }
      const isHttp =
        safeHref.startsWith("http://") || safeHref.startsWith("https://");
      return (
        <a
          href={safeHref}
          target={isHttp ? "_blank" : undefined}
          rel={isHttp ? "noopener noreferrer" : undefined}
          className="font-medium text-primary underline underline-offset-4 hover:text-primary-hover"
        >
          {children}
        </a>
      );
    },
  };

  return (
    <ReactMarkdown
      allowedElements={ALLOWED_MARKDOWN_ELEMENTS}
      unwrapDisallowed={true}
      urlTransform={(url) => sanitizeMarkdownUrl(url) ?? ""}
      components={components}
    >
      {content}
    </ReactMarkdown>
  );
}
