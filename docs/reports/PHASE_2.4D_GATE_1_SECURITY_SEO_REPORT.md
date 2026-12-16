# Phase 2.4D — Gate 1 Security, Ingestion & SEO Core Report

**Date:** 2026-12-16  
**Project:** Knowvia — *A pathway to knowledge.*  
**Branch:** `phase/2.4d-document-workspace-discovery-seo`  
**Verdict:** **`PASS`** — Zero unresolved P0 security issues; all Gate 1A, 1B, and 1C requirements implemented and verified.

---

## 1. Gate 1A — External Paper Ingestion Safety

| Deliverable | Path | Behavior Implemented |
|---|---|---|
| Strict Same-Origin Validator | `src/lib/api/same-origin.ts` | Resolves expected origin strictly from `NEXT_PUBLIC_APP_URL` (`resolveConfiguredAppOrigin`), ignores `Host`/`X-Forwarded-Host`, rejects `Origin: null` and mismatched `Origin`, allows missing `Origin` only when `Referer` matches expected origin, **fails closed (`403`) when BOTH `Origin` and `Referer` are absent** (blocking anonymous non-browser/M2M POSTs). |
| Public Mutation Rate Limiter | `src/lib/api/rate-limit.ts` | Added `enforcePublicMutationRateLimit` (IP-scoped sliding window `20/hour`, `failMode: "closed"` returning `503` if Redis degrades). |
| Read-Only Preview Service | `src/lib/research/papers/paper-ingestion.service.ts` | Added `previewExternalPaperReadOnly()` sharing Zod input validation and read-only lookup (`IN_LIBRARY` fast reuse or primary-provider fetch `EXTERNAL_PREVIEW` with zero Postgres writes or Crossref/Unpaywall enrichment). |
| External Paper API Route | `src/app/api/v1/papers/external/[provider]/[...externalId]/route.ts` | `GET` uses `previewExternalPaperReadOnly()` (0 DB writes, `X-Robots-Tag: noindex, nofollow`); `POST` enforces 4 strict layers: same-origin -> fail-closed rate limit -> Zod validation -> idempotent `resolveAndIngestExternalPaper()`. |
| Read-Only Preview Page & Actions | `src/app/[locale]/papers/external/[provider]/[...externalId]/page.tsx`, `src/components/papers/external-paper-preview-actions.tsx` | SSR `GET` executes `previewExternalPaperReadOnly()` (redirects if already `IN_LIBRARY`, else renders read-only preview + explicit `POST` button); `generateMetadata` emits `robots: noindex, nofollow`. `PaperResultCard` adds `rel="nofollow"` alongside `prefetch={false}`. |

---

## 2. Gate 1B — SEO Infrastructure Core

| Deliverable | Path | Behavior Implemented |
|---|---|---|
| Shared Indexability Authorities | `src/lib/seo/indexability.ts` | `evaluatePaperIndexability()` (non-placeholder normalized title `>= 3` chars alphanumeric without rigid 3-word cutoff; fast-track for `isCurated` or `PUBLISHED` Deep Dive; else `>= 100`-char `>= 18`-word abstract + `>= 2/3` provenance signal groups), `evaluateTopicIndexability()`, `resolvePaperCanonicalLocale()`. |
| Metadata & `x-default` Builders | `src/lib/seo/metadata.ts` | `getMetadataBaseUrl()`, `resolvePublicMediaPath()` (`/media/<key>` without signed S3 URLs), `resolveDeterministicXDefault()` (`defaultLanguage` -> `id` -> `en` -> `null`), `buildExploreMetadata()`, `buildDeepDiveIndexMetadata()`, `buildDeepDiveDetailMetadata()` (`?depth=` `noindex`), `buildLibraryMetadata()`, `buildTopicMetadata()`, `buildPaperDetailMetadata()` (consolidates canonical cleanly without fake `hreflang`), `buildNoIndexPageMetadata()`. |
| Safe JSON-LD & Highwire Meta | `src/lib/seo/json-ld.ts`, `src/lib/seo/highwire.ts`, `src/components/seo/json-ld-script.tsx` | XSS-escaped `<` (`\u003c`), `WebSite`+`Organization`, `ScholarlyArticle`, `CollectionPage`, `BreadcrumbList`, optional verified-only `citation_*` tags (zero fabricated fields, zero `citation_pdf_url`). |
| Translation Availability & Page Wiring | `src/lib/deep-dive/{types,public-read.service,seed-fixture}.ts`, `src/app/layout.tsx`, `src/app/[locale]/**` | Added `metadataBase`, removed leaked `alternates.languages` from `[locale]/layout.tsx`, populated `availableLanguages` on `PublicDeepDiveDetail`, wired metadata & JSON-LD onto Explore, Deep Dive Detail, Library, Paper Detail, and `noindex, nofollow` on Login/Register. |

---

## 3. Gate 1C Verification Evidence

| Check | Command | Observed Result |
|---|---|---|
| TypeScript | `pnpm typecheck` | **PASS** (0 errors) |
| ESLint | `pnpm lint` | **PASS** (0 errors, 0 warnings) |
| Unit Tests | `pnpm test` (`vitest run`) | **PASS** (`42/42` files, `216/216` tests in `44.91s`), including 4 tests in `tests/unit/same-origin-ingestion.test.ts` and 6 tests in `tests/unit/seo-core.test.ts` |

Proceeding to **Gate 2 — Public Discovery, Media Authorization & Sitemap**.
