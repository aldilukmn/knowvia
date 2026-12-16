import { siteConfig } from "@/config/site";
import type { PublicDeepDiveDetail, PublicLocale } from "@/lib/deep-dive/types";
import type { PublicPaperDetail } from "@/lib/research/papers/paper-read.service";
import { normalizeSeoText, resolvePaperCanonicalLocale } from "./indexability";
import { resolveAbsoluteAppUrl, resolvePublicMediaPath } from "./metadata";

export interface BreadcrumbJsonLdItem {
  name: string;
  path: string;
}

/**
 * Serializes JSON-LD safely against `</script>` and JS line-terminator injection.
 */
export function serializeSafeJsonLd(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function buildWebsiteAndOrganizationJsonLd(locale: PublicLocale) {
  const homeUrl = resolveAbsoluteAppUrl(`/${locale}`);
  const rootUrl = resolveAbsoluteAppUrl("/");
  const searchTarget = `${resolveAbsoluteAppUrl(`/${locale}/papers`)}?q={search_term_string}`;

  return [
    {
      "@context": "https://schema.org",
      "@type": "Organization",
      "@id": `${rootUrl}#organization`,
      name: siteConfig.name,
      url: rootUrl,
      description: siteConfig.metadata[locale].description,
    },
    {
      "@context": "https://schema.org",
      "@type": "WebSite",
      "@id": `${homeUrl}#website`,
      name: siteConfig.name,
      url: homeUrl,
      inLanguage: locale,
      publisher: { "@id": `${rootUrl}#organization` },
      potentialAction: {
        "@type": "SearchAction",
        target: searchTarget,
        "query-input": "required name=search_term_string",
      },
    },
  ];
}

export function buildBreadcrumbJsonLd(items: readonly BreadcrumbJsonLdItem[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.name,
      item: resolveAbsoluteAppUrl(item.path),
    })),
  };
}

export function buildDeepDiveJsonLd(
  locale: PublicLocale,
  detail: PublicDeepDiveDetail,
) {
  const url = resolveAbsoluteAppUrl(`/${locale}/deep-dive/${detail.deepDive.slug}`);
  const rootUrl = resolveAbsoluteAppUrl("/");
  const publicCoverPath = resolvePublicMediaPath(detail.deepDive.coverImage);
  const sourcePaper = detail.referencedPapers[detail.deepDive.paperId];
  const doiUrl = sourcePaper?.doi ? `https://doi.org/${sourcePaper.doi}` : null;

  return {
    "@context": "https://schema.org",
    "@type": "ScholarlyArticle",
    mainEntityOfPage: url,
    url,
    headline: detail.translation.title,
    ...(detail.translation.summary
      ? { description: detail.translation.summary }
      : {}),
    inLanguage: detail.translation.language,
    ...(detail.deepDive.publishedAt
      ? { datePublished: detail.deepDive.publishedAt }
      : {}),
    ...(publicCoverPath
      ? { image: resolveAbsoluteAppUrl(publicCoverPath) }
      : {}),
    publisher: {
      "@type": "Organization",
      name: siteConfig.name,
      url: rootUrl,
    },
    ...(sourcePaper
      ? {
          isBasedOn: {
            "@type": "ScholarlyArticle",
            name: sourcePaper.title,
            ...(doiUrl ? { sameAs: doiUrl, identifier: sourcePaper.doi } : {}),
            ...(sourcePaper.publicationYear
              ? { datePublished: String(sourcePaper.publicationYear) }
              : {}),
          },
        }
      : {}),
  };
}

export function buildPaperDetailJsonLd(paper: PublicPaperDetail) {
  const canonicalLocale = resolvePaperCanonicalLocale(paper.language);
  const url = resolveAbsoluteAppUrl(`/${canonicalLocale}/papers/${paper.id}`);
  const doiUrl = paper.doi ? `https://doi.org/${paper.doi}` : null;
  const normalizedLang = normalizeSeoText(paper.language);

  return {
    "@context": "https://schema.org",
    "@type": "ScholarlyArticle",
    mainEntityOfPage: url,
    url,
    name: paper.title,
    headline: paper.title,
    ...(paper.abstract ? { abstract: paper.abstract } : {}),
    ...(normalizedLang.length > 0 ? { inLanguage: normalizedLang } : {}),
    ...(paper.publicationDate
      ? { datePublished: paper.publicationDate }
      : paper.publicationYear !== null
        ? { datePublished: String(paper.publicationYear) }
        : {}),
    ...(paper.authors.length > 0
      ? {
          author: paper.authors.map((author) => ({
            "@type": "Person",
            name: author.name,
            ...(author.orcid
              ? { sameAs: `https://orcid.org/${author.orcid}` }
              : {}),
          })),
        }
      : {}),
    ...(paper.journalName
      ? {
          isPartOf: {
            "@type": "Periodical",
            name: paper.journalName,
          },
        }
      : {}),
    ...(paper.publisher
      ? {
          publisher: {
            "@type": "Organization",
            name: paper.publisher,
          },
        }
      : {}),
    ...(doiUrl
      ? {
          sameAs: doiUrl,
          identifier: {
            "@type": "PropertyValue",
            propertyID: "DOI",
            value: paper.doi,
          },
        }
      : {}),
    ...(paper.openAccess === true ? { isAccessibleForFree: true } : {}),
  };
}

export function buildTopicCollectionJsonLd(input: {
  locale: PublicLocale;
  slug: string;
  name: string;
  description: string | null;
}) {
  const url = resolveAbsoluteAppUrl(`/${input.locale}/topics/${input.slug}`);
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    url,
    name: input.name,
    inLanguage: input.locale,
    ...(input.description ? { description: input.description } : {}),
  };
}
