const DOI_PREFIX_REGEX = /^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i;
const CANONICAL_DOI_REGEX = /^10\.\d{4,9}\/\S+$/;
const MAX_DOI_LENGTH = 255;

const ORCID_PREFIX_REGEX = /^(?:https?:\/\/orcid\.org\/|orcid:\s*)/i;
const CANONICAL_ORCID_REGEX = /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/;

const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/;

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

  const stripped = trimmed.replace(DOI_PREFIX_REGEX, "").trim().toLowerCase();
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
 * Normalizes a raw ORCID URL or identifier into canonical `0000-0000-0000-000X` format.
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

  return CANONICAL_ORCID_REGEX.test(stripped) ? stripped : null;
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
 * Validates that an external URL uses `http:` or `https:` without control characters.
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
    return parsed.toString();
  } catch {
    return null;
  }
}
