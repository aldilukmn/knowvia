const LOCAL_ORIGIN = "https://knowvia.local";
const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/;

/**
 * Restricts post-authentication redirects to safe same-origin relative paths
 * (preventing protocol-relative `//`, absolute external URLs, `javascript:`, and backslashes).
 */
export function sanitizeCallbackUrl(
  rawUrl: string | null | undefined,
  fallback = "/id",
): string {
  const safeFallback =
    typeof fallback === "string" &&
    fallback.startsWith("/") &&
    !fallback.startsWith("//") &&
    !fallback.includes("\\")
      ? fallback
      : "/id";

  if (typeof rawUrl !== "string") {
    return safeFallback;
  }

  const trimmed = rawUrl.trim();
  if (
    trimmed.length === 0 ||
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\") ||
    trimmed.includes("\\") ||
    CONTROL_CHAR_REGEX.test(trimmed)
  ) {
    return safeFallback;
  }

  try {
    const parsed = new URL(trimmed, LOCAL_ORIGIN);
    if (parsed.origin !== LOCAL_ORIGIN) {
      return safeFallback;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return safeFallback;
  }
}
