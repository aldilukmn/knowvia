import type { Metadata } from "next";
import { siteConfig } from "@/config/site";
import type { PublicDeepDiveDetail, PublicLocale } from "@/lib/deep-dive/types";
import type { PublicPaperDetail } from "@/lib/research/papers/paper-read.service";
import { buildHighwireCitationMeta } from "./highwire";
import {
  normalizeSeoText,
  resolvePaperCanonicalLocale,
  type IndexabilityDecision,
} from "./indexability";

export function getMetadataBaseUrl(): URL {
  const raw = process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000";
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed;
    }
  } catch {
    // Fall back safely in test or uninitialized contexts
  }
  return new URL("http://localhost:3000");
}

export function resolveAbsoluteAppUrl(pathOrUrl: string): string {
  return new URL(pathOrUrl, getMetadataBaseUrl()).toString();
}

/**
 * Resolves a stable, non-expiring public `/media/<key>` URL path for Deep Dive covers
 * and editorial ImageBlocks stored in `knowvia-media`. Never returns signed S3 URLs.
 */
export function resolvePublicMediaPath(
  rawStorageKey: string | null | undefined,
  mediaBucketName: string = process.env.S3_BUCKET_MEDIA?.trim() || "knowvia-media",
): string | null {
  const trimmed = rawStorageKey?.trim();
  if (!trimmed) {
    return null;
  }
  if (
    trimmed.toLowerCase().startsWith("data:") ||
    trimmed.startsWith("/") ||
    trimmed.includes("\\") ||
    trimmed.includes("..")
  ) {
    return null;
  }
  const bucketPrefix = `${mediaBucketName}/`;
  const relativeKey =
    trimmed.startsWith(bucketPrefix) && trimmed.length > bucketPrefix.length
      ? trimmed.slice(bucketPrefix.length)
      : trimmed;

  const segments = relativeKey
    .split("/")
    .map((seg) => seg.trim())
    .filter(Boolean);
  if (segments.length === 0) {
    return null;
  }

  return `/media/${segments.map((seg) => encodeURIComponent(seg)).join("/")}`;
}

export function truncateDescriptionAtWordBoundary(
  rawText: string | null | undefined,
  maxLength: number = 160,
): string {
  const normalized = normalizeSeoText(rawText);
  if (normalized.length <= maxLength) {
    return normalized;
  }
  const sliced = normalized.slice(0, maxLength - 1);
  const lastSpace = sliced.lastIndexOf(" ");
  const clean = lastSpace > 40 ? sliced.slice(0, lastSpace) : sliced;
  return `${clean.trimEnd()}…`;
}

/**
 * Deterministic `x-default` fallback rule:
 * 1. `defaultLanguage` when available
 * 2. Indonesian (`id`) when available
 * 3. English (`en`) when available
 * 4. `null` when no valid translation exists
 */
export function resolveDeterministicXDefault(input: {
  defaultLanguage: PublicLocale;
  availableByLocale: Partial<Record<PublicLocale, string>>;
}): string | null {
  const preferred = input.availableByLocale[input.defaultLanguage];
  if (preferred) {
    return preferred;
  }
  if (input.availableByLocale.id) {
    return input.availableByLocale.id;
  }
  if (input.availableByLocale.en) {
    return input.availableByLocale.en;
  }
  return null;
}

export function buildLocalizedAlternates(input: {
  locale: PublicLocale;
  availableByLocale: Partial<Record<PublicLocale, string>>;
  defaultLanguage?: PublicLocale;
}): Metadata["alternates"] | undefined {
  const canonical = input.availableByLocale[input.locale];
  if (!canonical) {
    return undefined;
  }

  const languages: Record<string, string> = {};
  if (input.availableByLocale.id) {
    languages.id = input.availableByLocale.id;
  }
  if (input.availableByLocale.en) {
    languages.en = input.availableByLocale.en;
  }

  const xDefault = resolveDeterministicXDefault({
    defaultLanguage: input.defaultLanguage ?? "id",
    availableByLocale: input.availableByLocale,
  });
  if (xDefault) {
    languages["x-default"] = xDefault;
  }

  return {
    canonical,
    ...(Object.keys(languages).length > 0 ? { languages } : {}),
  };
}

export function buildExploreMetadata(input: {
  locale: PublicLocale;
  title: string;
  description: string;
  hasFilterOrQuery: boolean;
}): Metadata {
  const baseUrlPath = `/${input.locale}`;
  if (input.hasFilterOrQuery) {
    return {
      title: input.title,
      description: input.description,
      robots: { index: false, follow: true },
    };
  }

  return {
    title: input.title,
    description: input.description,
    alternates: buildLocalizedAlternates({
      locale: input.locale,
      defaultLanguage: "id",
      availableByLocale: { id: "/id", en: "/en" },
    }),
    robots: { index: true, follow: true },
    openGraph: {
      type: "website",
      siteName: siteConfig.name,
      locale: input.locale === "en" ? "en_US" : "id_ID",
      title: input.title,
      description: input.description,
      url: baseUrlPath,
    },
    twitter: {
      card: "summary",
      title: input.title,
      description: input.description,
    },
  };
}

export function buildDeepDiveIndexMetadata(input: {
  locale: PublicLocale;
  title: string;
  description: string;
}): Metadata {
  const path = `/${input.locale}/deep-dive`;
  return {
    title: `${input.title} | ${siteConfig.name}`,
    description: input.description,
    alternates: buildLocalizedAlternates({
      locale: input.locale,
      defaultLanguage: "id",
      availableByLocale: {
        id: "/id/deep-dive",
        en: "/en/deep-dive",
      },
    }),
    robots: { index: true, follow: true },
    openGraph: {
      type: "website",
      siteName: siteConfig.name,
      locale: input.locale === "en" ? "en_US" : "id_ID",
      title: `${input.title} | ${siteConfig.name}`,
      description: input.description,
      url: path,
    },
    twitter: {
      card: "summary",
      title: `${input.title} | ${siteConfig.name}`,
      description: input.description,
    },
  };
}

export function buildDeepDiveDetailMetadata(input: {
  locale: PublicLocale;
  detail: PublicDeepDiveDetail | null;
  hasDepthQueryParam?: boolean;
}): Metadata {
  const { locale, detail, hasDepthQueryParam = false } = input;
  if (!detail) {
    return {
      title: siteConfig.name,
      robots: { index: false, follow: false },
    };
  }

  const title = detail.translation.seoTitle || detail.translation.title;
  const description = truncateDescriptionAtWordBoundary(
    detail.translation.seoDescription ||
      detail.translation.summary ||
      siteConfig.metadata[locale].description,
    160,
  );
  const publicCoverPath = resolvePublicMediaPath(detail.deepDive.coverImage);

  if (hasDepthQueryParam) {
    return {
      title: `${title} | ${siteConfig.name}`,
      description,
      robots: { index: false, follow: true },
    };
  }

  const availableByLocale: Partial<Record<PublicLocale, string>> = {};
  for (const lang of detail.deepDive.availableLanguages ?? [locale]) {
    availableByLocale[lang] = `/${lang}/deep-dive/${detail.deepDive.slug}`;
  }
  if (!availableByLocale[locale]) {
    availableByLocale[locale] = `/${locale}/deep-dive/${detail.deepDive.slug}`;
  }

  const canonicalPath = `/${locale}/deep-dive/${detail.deepDive.slug}`;
  return {
    title: `${title} | ${siteConfig.name}`,
    description,
    alternates: buildLocalizedAlternates({
      locale,
      defaultLanguage: detail.deepDive.defaultLanguage,
      availableByLocale,
    }),
    robots: { index: true, follow: true },
    openGraph: {
      type: "article",
      siteName: siteConfig.name,
      locale: locale === "en" ? "en_US" : "id_ID",
      title: `${title} | ${siteConfig.name}`,
      description,
      url: canonicalPath,
      ...(detail.deepDive.publishedAt
        ? { publishedTime: detail.deepDive.publishedAt }
        : {}),
      ...(publicCoverPath
        ? { images: [{ url: resolveAbsoluteAppUrl(publicCoverPath), alt: title }] }
        : {}),
    },
    twitter: {
      card: publicCoverPath ? "summary_large_image" : "summary",
      title: `${title} | ${siteConfig.name}`,
      description,
      ...(publicCoverPath
        ? { images: [resolveAbsoluteAppUrl(publicCoverPath)] }
        : {}),
    },
  };
}

export function buildLibraryMetadata(input: {
  locale: PublicLocale;
  title: string;
  description: string;
  hasSearchOrFilterParams: boolean;
}): Metadata {
  if (input.hasSearchOrFilterParams) {
    return {
      title: `${input.title} | ${siteConfig.name}`,
      description: input.description,
      robots: { index: false, follow: true },
    };
  }

  return {
    title: `${input.title} | ${siteConfig.name}`,
    description: input.description,
    alternates: buildLocalizedAlternates({
      locale: input.locale,
      defaultLanguage: "id",
      availableByLocale: {
        id: "/id/papers",
        en: "/en/papers",
      },
    }),
    robots: { index: true, follow: true },
    openGraph: {
      type: "website",
      siteName: siteConfig.name,
      locale: input.locale === "en" ? "en_US" : "id_ID",
      title: `${input.title} | ${siteConfig.name}`,
      description: input.description,
      url: `/${input.locale}/papers`,
    },
    twitter: {
      card: "summary",
      title: `${input.title} | ${siteConfig.name}`,
      description: input.description,
    },
  };
}

export function buildTopicMetadata(input: {
  locale: PublicLocale;
  slug: string;
  name: string;
  description: string;
  eligibleLocales: Partial<Record<PublicLocale, boolean>>;
  hasFilterOrPagination: boolean;
}): Metadata {
  const isCurrentLocaleIndexable = Boolean(input.eligibleLocales[input.locale]);

  if (input.hasFilterOrPagination || !isCurrentLocaleIndexable) {
    return {
      title: `${input.name} | ${siteConfig.name}`,
      description: input.description,
      robots: { index: false, follow: true },
    };
  }

  const availableByLocale: Partial<Record<PublicLocale, string>> = {};
  if (input.eligibleLocales.id) {
    availableByLocale.id = `/id/topics/${input.slug}`;
  }
  if (input.eligibleLocales.en) {
    availableByLocale.en = `/en/topics/${input.slug}`;
  }

  return {
    title: `${input.name} | ${siteConfig.name}`,
    description: input.description,
    alternates: buildLocalizedAlternates({
      locale: input.locale,
      defaultLanguage: "id",
      availableByLocale,
    }),
    robots: { index: true, follow: true },
    openGraph: {
      type: "website",
      siteName: siteConfig.name,
      locale: input.locale === "en" ? "en_US" : "id_ID",
      title: `${input.name} | ${siteConfig.name}`,
      description: input.description,
      url: `/${input.locale}/topics/${input.slug}`,
    },
    twitter: {
      card: "summary",
      title: `${input.name} | ${siteConfig.name}`,
      description: input.description,
    },
  };
}

/**
 * Builds Paper Detail metadata implementing Refinement E:
 * - Single primary metadata `canonicalLocale` (`"en"` if `paper.language === "en"`, else `"id"`).
 * - Other UI locale consolidates canonical cleanly to `/${canonicalLocale}/papers/${id}` without
 *   false `hreflang` translation claims and without conflicting `noindex` + foreign canonical.
 * - Non-indexable thin papers get `noindex, follow` with self-canonical and no sitemap entry.
 */
export function buildPaperDetailMetadata(input: {
  locale: PublicLocale;
  paper: PublicPaperDetail | null;
  fallbackTitle: string;
  fallbackDescription: string;
  indexability?: IndexabilityDecision;
  includeHighwire?: boolean;
}): Metadata {
  const { locale, paper, fallbackTitle, fallbackDescription } = input;
  if (!paper) {
    return {
      title: `${fallbackTitle} | ${siteConfig.name}`,
      robots: { index: false, follow: false },
    };
  }

  const description = paper.abstract
    ? truncateDescriptionAtWordBoundary(paper.abstract, 160)
    : fallbackDescription;

  const isIndexable = input.indexability?.indexable ?? false;
  if (!isIndexable) {
    return {
      title: `${paper.title} | ${siteConfig.name}`,
      description,
      alternates: {
        canonical: `/${locale}/papers/${paper.id}`,
      },
      robots: { index: false, follow: true },
    };
  }

  const canonicalLocale = resolvePaperCanonicalLocale(paper.language);
  const canonicalPath = `/${canonicalLocale}/papers/${paper.id}`;
  const canonicalAbsoluteUrl = resolveAbsoluteAppUrl(canonicalPath);

  const highwireOther =
    input.includeHighwire === true
      ? buildHighwireCitationMeta({ paper, canonicalAbsoluteUrl })
      : undefined;

  return {
    title: `${paper.title} | ${siteConfig.name}`,
    description,
    alternates: {
      canonical: canonicalPath,
    },
    robots: { index: true, follow: true },
    openGraph: {
      type: "article",
      siteName: siteConfig.name,
      locale: canonicalLocale === "en" ? "en_US" : "id_ID",
      title: `${paper.title} | ${siteConfig.name}`,
      description,
      url: canonicalPath,
      ...(paper.publicationDate ? { publishedTime: paper.publicationDate } : {}),
    },
    twitter: {
      card: "summary",
      title: `${paper.title} | ${siteConfig.name}`,
      description,
    },
    ...(highwireOther && Object.keys(highwireOther).length > 0
      ? { other: highwireOther }
      : {}),
  };
}

export function buildNoIndexPageMetadata(input: {
  title: string;
  description: string;
}): Metadata {
  return {
    title: input.title,
    description: input.description,
    robots: {
      index: false,
      follow: false,
    },
  };
}
