# KNOWVIA — PHASE 2.4D IMPLEMENTATION SUMMARY
## Paper Document Workspace, Public Discovery & Technical / Bilingual / Academic SEO

- **Project:** Knowvia — *A pathway to knowledge.*
- **Branch:** `phase/2.4d-document-workspace-discovery-seo`
- **Base Branch:** `phase/2.4c-chunking-evidence-integration` (`7d0c19effe4cf7467823b5ec088057ea0bc300180fb9f0bfc42dd95d62147ec5`)
- **Date:** 2026-12-16
- **Status:** Complete & Verified (Static + Unit + Live Postgres/Redis/MinIO Integration + Next Production Build + Chromium E2E)

---

## 1. Workstreams Delivered

### Phase 2.4D-A — Paper Document Workspace & Integrated PDF Reader
- **Local Worker Asset:** [`public/pdf/pdf.worker.min.mjs`](file:///D:/Website/knowvia/public/pdf/pdf.worker.min.mjs) copied from `pdfjs-dist@6.5.438` (`1,271,915` bytes) so PDF rendering requires zero external CDN requests; ignored in [`eslint.config.mjs`](file:///D:/Website/knowvia/eslint.config.mjs).
- **Integrated PDF Reader ([`pdf-reader-panel.tsx`](file:///D:/Website/knowvia/src/components/papers/pdf-reader-panel.tsx)):** Client-side PDF.js canvas viewer (`withCredentials: false`) that fetches short-lived signed access URLs via `GET /api/v1/papers/[id]/files/[fileId]/access?disposition=inline`, proactively triggers URL reload at ~75% of the 120s TTL without duplicate requests, handles page navigation, zoom (`75%`–`175%`), PDF cleanup (`PDFDocumentProxy.cleanup()`, `PDFDocumentLoadingTask.destroy()`), download, and external fallback.
- **Extracted Chunks Panel ([`paper-chunks-panel.tsx`](file:///D:/Website/knowvia/src/components/papers/paper-chunks-panel.tsx)):** Interactive explorer over `GET /api/v1/papers/[id]/chunks` with section/page filters, pagination, extraction provenance badges (`TEXT_LAYER` / `OCR`, OCR confidence, partial coverage indicator), and "Open p. N in Reader" integration.
- **Document Workspace ([`paper-document-workspace.tsx`](file:///D:/Website/knowvia/src/components/papers/paper-document-workspace.tsx)):** Lazy-loads `PdfReaderPanel` (`next/dynamic` with `ssr: false`), queries `GET /api/v1/papers/[id]/files` client-side (zero `PaperFile` rows or signed URLs in SSR HTML), supports Open Access acquisition (`POST .../files/acquire` with `422 LICENSE_NOT_PERMITTED` fallback CTA), private PDF upload (`POST .../files/upload` enforcing 25 MiB cap and `rightsAttested`), manual extraction/retry (`POST .../extract`), chunking (`POST .../chunk`), owner deletion (`DELETE .../files/[fileId]`), 4s automatic polling for in-flight jobs, and guest sign-in CTA.
- **Paper Detail Wiring & Translations:** Integrated into [`paper-detail-view.tsx`](file:///D:/Website/knowvia/src/components/papers/paper-detail-view.tsx) and [`src/app/[locale]/papers/[id]/page.tsx`](file:///D:/Website/knowvia/src/app/%5Blocale%5D/papers/%5Bid%5D/page.tsx) with bilingual translations in [`id.json`](file:///D:/Website/knowvia/messages/id.json) and [`en.json`](file:///D:/Website/knowvia/messages/en.json).

### Phase 2.4D-B — Public Discovery Completion & Media Security
- **Same-Origin External Ingestion Hardening:** Created [`same-origin.ts`](file:///D:/Website/knowvia/src/lib/api/same-origin.ts) and fail-closed `enforcePublicMutationRateLimit` in [`rate-limit.ts`](file:///D:/Website/knowvia/src/lib/api/rate-limit.ts). Refactored external paper `GET` (`previewExternalPaperReadOnly` in [`paper-ingestion.service.ts`](file:///D:/Website/knowvia/src/lib/research/papers/paper-ingestion.service.ts)) to perform zero DB writes and moved ingestion to explicit same-origin `POST` via [`external-paper-preview-actions.tsx`](file:///D:/Website/knowvia/src/components/papers/external-paper-preview-actions.tsx).
- **Authorized Public Media Delivery:** Created [`public-media.service.ts`](file:///D:/Website/knowvia/src/lib/research/media/public-media.service.ts) and [`src/app/media/[...key]/route.ts`](file:///D:/Website/knowvia/src/app/media/%5B...key%5D/route.ts) (`GET` & `HEAD`) backed by PostgreSQL `EXISTS` verification strictly against `PUBLISHED` Deep Dives, hardcoded `media` bucket reads, `10 MiB` / `5,000 ms` timeout limits, raster magic-byte verification (JPEG/PNG/WebP), `nosniff`, `default-src 'none'`, `404` on unreferenced/draft/archived assets, and `503` fail-closed behavior on DB failure. Updated [`public-read.service.ts`](file:///D:/Website/knowvia/src/lib/deep-dive/public-read.service.ts) (`resolveMediaImageUrls`) to emit `/media/...` and excluded `/media` in [`middleware.ts`](file:///D:/Website/knowvia/src/middleware.ts).
- **Topic Hub, Deep Dive Catalog, Navigation & Branded 404s:** Built [`public-topic.service.ts`](file:///D:/Website/knowvia/src/lib/research/discovery/public-topic.service.ts), [`[locale]/topics/[slug]/page.tsx`](file:///D:/Website/knowvia/src/app/%5Blocale%5D/topics/%5Bslug%5D/page.tsx), [`[locale]/deep-dive/page.tsx`](file:///D:/Website/knowvia/src/app/%5Blocale%5D/deep-dive/page.tsx), [`breadcrumbs.tsx`](file:///D:/Website/knowvia/src/components/layout/breadcrumbs.tsx), [`src/app/not-found.tsx`](file:///D:/Website/knowvia/src/app/not-found.tsx), and [`src/app/[locale]/not-found.tsx`](file:///D:/Website/knowvia/src/app/%5Blocale%5D/not-found.tsx); updated `SiteHeader`, `SiteFooter`, `TopicChips`, `FeaturedDeepDiveGrid`, and `PaperDetailView`.

### Phase 2.4D-C — Technical, Bilingual & Academic SEO Foundation
- **SEO Modules:** Created [`indexability.ts`](file:///D:/Website/knowvia/src/lib/seo/indexability.ts), [`metadata.ts`](file:///D:/Website/knowvia/src/lib/seo/metadata.ts), [`json-ld.ts`](file:///D:/Website/knowvia/src/lib/seo/json-ld.ts), [`highwire.ts`](file:///D:/Website/knowvia/src/lib/seo/highwire.ts), [`seo/index.ts`](file:///D:/Website/knowvia/src/lib/seo/index.ts), and [`json-ld-script.tsx`](file:///D:/Website/knowvia/src/components/seo/json-ld-script.tsx). Wired canonical URLs, `hreflang` (`id`, `en`, `x-default`), `noindex, nofollow` (including filter queries and external previews), XSS-safe JSON-LD, Highwire `citation_*` metadata, and optional `GOOGLE_SITE_VERIFICATION` via [`env.ts`](file:///D:/Website/knowvia/src/config/env.ts) and [`src/app/layout.tsx`](file:///D:/Website/knowvia/src/app/layout.tsx), plus security & `X-Robots-Tag` headers in [`next.config.ts`](file:///D:/Website/knowvia/next.config.ts).
- **Robots & Complete Snapshot-Partitioned Sitemap:** Added [`robots.ts`](file:///D:/Website/knowvia/src/app/robots.ts), [`sitemap.ts`](file:///D:/Website/knowvia/src/lib/seo/sitemap.ts), [`src/app/sitemap.xml/route.ts`](file:///D:/Website/knowvia/src/app/sitemap.xml/route.ts), and [`src/app/sitemaps/[id]/route.ts`](file:///D:/Website/knowvia/src/app/sitemaps/%5Bid%5D/route.ts) streaming all eligible entities in 5,000-URL snapshot-isolated partitions.

---

## 2. Constraints & Baseline Preservation

- **Database Schema & Migrations:** `0` changes to `prisma/schema.prisma` or `prisma/migrations/`.
- **Dependencies:** `0` additions to `package.json` or `pnpm-lock.yaml`.
- **Environment Files:** `.env` preserved untouched.
- **Git Integrity:** Parent branch `phase/2.4c-chunking-evidence-integration` untouched at `7d0c19effe4cf7467823b5ec088057ea0bc300180fb9f0bfc42dd95d62147ec5`; no merge to `main`, no history rewrite, SHA-256 object format preserved.
