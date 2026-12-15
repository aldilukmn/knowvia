const DOI_PREFIX_REGEX = /^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i;
const CANONICAL_DOI_REGEX = /^10\.\d{4,9}\/\S+$/;
const MAX_DOI_LENGTH = 255;

const ORCID_PREFIX_REGEX = /^(?:https?:\/\/(?:www\.)?orcid\.org\/|orcid:\s*)/i;
const HYPHENATED_ORCID_REGEX = /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/;
const COMPACT_ORCID_REGEX = /^\d{15}[\dX]$/;

const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/;
const DISALLOWED_CONTROL_CHAR_REGEX = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const SCRIPT_STYLE_BLOCK_REGEX = /<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi;
const BLOCK_BOUNDARY_TAG_REGEX =
  /<\/?(?:p|div|br|li|tr|td|th|h[1-6]|blockquote)\b[^>]*>/gi;
const HTML_TAG_REGEX = /<[^>]+>/g;

function decodeBasicHtmlEntities(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_match, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code >= 32 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : " ";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_match, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code >= 32 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : " ";
    })
    .replace(/&nbsp;/gi, " ")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&");
}

/**
 * Strips script/style blocks and HTML markup, decodes basic XML/HTML entities,
 * and collapses whitespace into a normalized single-line string (or `null` if empty).
 */
export function stripUnsafeHtmlAndNormalizeText(raw: unknown): string | null {
  if (typeof raw !== "string") {
    return null;
  }

  const withoutHtml = raw
    .replace(DISALLOWED_CONTROL_CHAR_REGEX, " ")
    .replace(SCRIPT_STYLE_BLOCK_REGEX, " ")
    .replace(BLOCK_BOUNDARY_TAG_REGEX, " ")
    .replace(HTML_TAG_REGEX, "");

  const decoded = decodeBasicHtmlEntities(withoutHtml)
    .replace(DISALLOWED_CONTROL_CHAR_REGEX, " ")
    .replace(/\s+/g, " ")
    .trim();

  return decoded.length > 0 ? decoded : null;
}

/**
 * Normalizes a raw DOI string or DOI URL into Knowvia's canonical lowercase format
 * (`10.xxxx/...`) capped at 255 characters to match `Paper.doi`.
 */
export function normalizeDoi(raw: unknown): string | null {
  if (typeof raw !== "string") {
    return null;
  }

  const trimmed = raw.trim();
  if (trimmed.length === 0 || CONTROL_CHAR_REGEX.test(trimmed)) {
    return null;
  }

  const stripped = trimmed
    .replace(DOI_PREFIX_REGEX, "")
    .trim()
    .replace(/[),.;:]+$/g, "")
    .toLowerCase();
  if (
    stripped.length === 0 ||
    stripped.length > MAX_DOI_LENGTH ||
    !CANONICAL_DOI_REGEX.test(stripped)
  ) {
    return null;
  }

  return stripped;
}

/**
 * Validates the ISO 7064 Mod 11-2 checksum digit of a canonical `0000-0000-0000-000X` ORCID.
 */
export function isValidOrcidChecksum(orcid: string): boolean {
  const digits = orcid.replace(/-/g, "").toUpperCase();
  if (!COMPACT_ORCID_REGEX.test(digits)) {
    return false;
  }

  let total = 0;
  for (let i = 0; i < 15; i += 1) {
    const ch = digits[i];
    if (!ch) {
      return false;
    }
    total = (total + Number.parseInt(ch, 10)) * 2;
  }

  const remainder = total % 11;
  const checkValue = (12 - remainder) % 11;
  const expected = checkValue === 10 ? "X" : String(checkValue);
  return digits[15] === expected;
}

/**
 * Normalizes a raw ORCID URL or identifier into canonical `0000-0000-0000-000X` format
 * with strict ISO 7064 Mod 11-2 checksum verification.
 */
export function normalizeOrcid(raw: unknown): string | null {
  if (typeof raw !== "string") {
    return null;
  }

  const trimmed = raw.trim();
  if (trimmed.length === 0 || CONTROL_CHAR_REGEX.test(trimmed)) {
    return null;
  }

  const stripped = trimmed
    .replace(ORCID_PREFIX_REGEX, "")
    .trim()
    .toUpperCase();

  const canonical = COMPACT_ORCID_REGEX.test(stripped)
    ? `${stripped.slice(0, 4)}-${stripped.slice(4, 8)}-${stripped.slice(8, 12)}-${stripped.slice(12, 16)}`
    : stripped;

  if (
    !HYPHENATED_ORCID_REGEX.test(canonical) ||
    !isValidOrcidChecksum(canonical)
  ) {
    return null;
  }

  return canonical;
}

/**
 * Produces a diacritic-stripped, lowercase, whitespace-collapsed lookup key
 * aligned with `Author.normalizedName` (`VarChar(255)`).
 */
export function normalizeAuthorName(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 255);
}

/**
 * Validates that an external URL uses `http:` or `https:` without control characters
 * or embedded `username:password` credentials.
 */
export function sanitizeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== "string") {
    return null;
  }

  const trimmed = raw.trim();
  if (
    trimmed.length === 0 ||
    trimmed.startsWith("//") ||
    CONTROL_CHAR_REGEX.test(trimmed)
  ) {
    return null;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    if (parsed.username || parsed.password) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}
