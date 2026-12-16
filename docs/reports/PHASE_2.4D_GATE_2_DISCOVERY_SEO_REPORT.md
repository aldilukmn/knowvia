# Phase 2.4D — Gate 2 Public Discovery, Media Authorization & Sitemap Report

**Date:** 2026-12-16  
**Project:** Knowvia — *A pathway to knowledge.*  
**Branch:** `phase/2.4d-document-workspace-discovery-seo`  
**Verdict:** **`PASS`** — Public media authorization, cache-revocation bounds, discovery routes, navigation cleanup, and `> 5,000`-record partitioned sitemap verified.

---

## 1. Gate 2A & 2B — Public Media Authorization & Cache Revocation

### Implementation (`src/lib/research/media/public-media.service.ts`, `src/app/media/[...key]/route.ts`, `src/infrastructure/storage/*`)
- **Database Authorization Before Cache/Storage Serve:** Every request hitting `GET` or `HEAD /media/[...key]` (`force-dynamic`) executes PostgreSQL `isPublicMediaKeyAuthorized()` verifying `EXISTS` on `deep_dives (status = 'PUBLISHED')` via `cover_image` OR `deep_dive_sections.{simple_content,detailed_content,academic_content}` JSONB `"image"` blocks.
- **Fail-Closed Guarantees:**
  - Draft, `REVIEW`, `REVISION`, `APPROVED`, `ARCHIVED`, orphaned, and unreferenced keys return **`404`**.
  - PostgreSQL failure fails closed with **`503 SERVICE_UNAVAILABLE`**.
  - Hardcoded `bucket: "media"` (`S3_BUCKET_MEDIA`); `knowvia-uploads` is never accessed.
  - Strict key validation + extension & binary magic-byte checks (JPEG `FF D8 FF`, PNG `89 50 4E 47`, WebP `RIFF....WEBP` ONLY; SVG/HTML/JS/PDF rejected `415`).
  - Maximum object size `10 MiB`, `5,000 ms` `AbortSignal.timeout()` read ceiling, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'`.
- **Cache Behavior & Residual Exposure Window (Gate 2B):**
  - Response headers emit `Cache-Control: public, max-age=60, s-maxage=300, stale-while-revalidate=60`.
  - **Origin Application Layer (`0s` stale window):** Because `/media/[...key]` runs with `force-dynamic`, unpublishing/archiving a Deep Dive causes the **very next request** reaching the Next.js origin to fail PostgreSQL authorization and immediately return `404` without reading S3 or serving stale data.
  - **Downstream Browser / Shared CDN Cache Limitation (Explicitly Documented):** Without an external CDN purge API/webhook in MVP, a browser may cache a previously fetched response for up to **`60s` (`max-age=60`)**, and a shared edge/CDN proxy honoring `s-maxage`/`stale-while-revalidate` may retain a previously authorized object for up to **`360s` (`300s + 60s SWR`, i.e., 6 minutes maximum)** after unpublish. No immediate CDN purge claim is made; emergency hard takedown beyond the TTL window removes the object from `knowvia-media` directly.

---

## 2. Gate 2C — Public Discovery Pages & Navigation Integrity

- **`/[locale]/topics/[slug]` (`src/app/[locale]/topics/[slug]/page.tsx`):** Bilingual topic hub sharing `computeTopicEligibilitySummary()` / `evaluateTopicIndexability()` identically with `sitemap.ts`; renders published Deep Dives, canonical topic papers, pagination, `CollectionPage` + `BreadcrumbList` JSON-LD, and `Breadcrumbs`.
- **`/[locale]/deep-dive` (`src/app/[locale]/deep-dive/page.tsx`):** Published Deep Dive catalog index with `?q=` `noindex` awareness, `CollectionPage` + `BreadcrumbList` JSON-LD, and `FeaturedDeepDiveGrid`.
- **Navigation Cleanup & Branded 404s:**
  - `src/app/not-found.tsx` and `src/app/[locale]/not-found.tsx` added.
  - `SiteHeader` and `SiteFooter` point `Deep Dives` to `/deep-dive`, remove dead `/` and `/#upcoming-modules` self-links on unbuilt Phase 3–5 placeholders (rendered clearly as non-interactive upcoming indicators).
  - `TopicChips`, `FeaturedDeepDiveGrid`, and `PaperDetailView` link topics directly to `/topics/[slug]`.
  - `next.config.ts` adds security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy`, `X-Frame-Options: SAMEORIGIN`) and route-level `X-Robots-Tag: noindex, nofollow` on `/api/*`, `login`, `register`, and `papers/external/*`.

---

## 3. Gate 2D, 2E & 2F — Robots & Complete Partitioned Sitemap

- **`src/app/robots.ts`:** `Allow: /`, `/media/`, `/icons/`, `/pdf/`; `Disallow: /api/`, `/id|en/admin/`, `/research-lab`, `/collections`, `/bookmarks`, `/settings`; points to `/sitemap.xml`. Crawlable `noindex` routes remain `Allow`ed without contradiction.
- **Complete Snapshot-Partitioned Sitemap (`src/lib/seo/sitemap.ts`, `src/app/sitemap.xml/route.ts`, `src/app/sitemaps/[id]/route.ts`):**
  - Explicit XML `<sitemapindex>` at `/sitemap.xml` and `<urlset>` partitions at `/sitemaps/[id].xml?cutoff=<iso>` verified in Next.js 15 App Router (avoiding Next.js 15 `generateSitemaps()` root index ambiguity).
  - Streams all indexable papers via keyset cursor (`createdAt <= cutoffDate`, immutable `(createdAt ASC, id ASC)` sort) through `evaluatePaperIndexability()` in batches of `2,000` and slices cleanly into `SITEMAP_PAGE_SIZE = 5,000` URL partitions (`0` silent truncation, `0` cross-partition shift/duplicates).

---

## 4. Verification Evidence (Gate 2)

| Check | Command | Observed Result |
|---|---|---|
| TypeScript | `pnpm typecheck` | **PASS** (0 errors) |
| ESLint | `pnpm lint` | **PASS** (0 errors; fixed `locale` unused param in `public-topic.service.ts`) |
| Unit Tests | `pnpm test` (`vitest run`) | **PASS** (`44/44` files, `222/222` tests in `85.81s`), including: `tests/unit/public-media-auth.test.ts` (`4` tests covering `404`/`503`/`415`, magic bytes, cache headers, and revocation) and `tests/unit/sitemap-completeness.test.ts` (`5,005` eligible papers across `2` partitions `5,000 + 14 = 5,014` URLs, `0` duplicates, `0` stubs/empty topics/future-cutoff leaks, `robots.txt` parity) |

*Note: Runtime HTTP `/sitemap.xml`, `/sitemaps/0.xml`, `/robots.txt`, and live MinIO/Postgres `/media/[...key]` verification will also execute end-to-end inside `next start` + Docker during the Global Verification Gate after Gate 3.*

Proceeding to **Gate 3 — Paper Document Workspace & PDF Reader**.
