# Phase 2.4D — Gate 0 Baseline & Contract Verification Report

**Date:** 2026-12-16  
**Project:** Knowvia — *A pathway to knowledge.*  
**Specification:** [`PHASE_2.4D_TECHNICAL_PLANNING_SPECIFICATION_v1.2.md`](file:///D:/Website/knowvia/docs/reports/PHASE_2.4D_TECHNICAL_PLANNING_SPECIFICATION_v1.2.md)  
**Verdict:** **`PASS`** — Baseline, branch, dependencies, contracts, and baseline tests verified cleanly; cleared to proceed to **Gate 1**.

---

## 1. Verified Git Baseline & Target Branch

| Check | Verified Output | Status |
|---|---|---|
| **Parent Branch (Untouched)** | `phase/2.4c-chunking-evidence-integration` @ `7d0c19effe4cf7467823b5ec088057ea0bc300180fb9f0bfc42dd95d62147ec5` | **MATCH** |
| **Created Implementation Branch** | `phase/2.4d-document-workspace-discovery-seo` (created cleanly from `phase/2.4c-chunking-evidence-integration`, `0` commits ahead) | **CREATED** |
| **Remote `origin/phase/2.4d-*`** | Did not pre-exist (`git ls-remote origin phase/2.4d-document-workspace-discovery-seo` empty) | **VERIFIED** |
| **Git Object Format** | `sha256` (`git config --get extensions.objectformat`) | **MATCH** |
| **Working Tree (Tracked Files)** | `0` modified, staged, or deleted tracked files | **CLEAN** |
| **Pre-Existing Untracked Files** | All 24 pre-existing reports in `docs/reports/` preserved intact | **PRESERVED** |

---

## 2. Schema & Dependency Sufficiency Confirmation

- **Prisma Schema / Migrations:** `0` schema changes required (`prisma/schema.prisma` valid; 30 models intact).
- **Dependencies:** `0` new dependencies required (`pdfjs-dist@6.5.438` already installed with `node_modules/pdfjs-dist/build/pdf.worker.min.mjs` = `1,271,915` bytes ready for same-origin local worker bundling/serving; `next@15.5.29`, `react@19.3.1`, `next-intl@4.17.2`, `@aws-sdk/client-s3@3.1189.0`, `vitest@5.1.2`, `@playwright/test@1.66.0`).

---

## 3. Existing Implementation Map & Proposed File Map

### Reusable Existing Components
- **External Paper Ingestion:** `src/lib/research/papers/paper-ingestion.service.ts`, `src/infrastructure/database/paper-identity.repository.ts`, `src/app/[locale]/papers/external/[provider]/[...externalId]/page.tsx`, `src/app/api/v1/papers/external/[provider]/[...externalId]/route.ts`, `src/components/papers/external-ingestion-state.tsx`.
- **Public Read & Storage:** `src/lib/deep-dive/public-read.service.ts` (`normalizeMediaStorageKey`, `getPublicExploreData`, `getPublicDeepDiveBySlug`), `src/lib/research/papers/paper-read.service.ts` (`getPublicPaperDetailById`, `getPapersByTopicSlug`), `src/infrastructure/database/citation-integrity.ts` (`jsonb_path_exists`), `src/infrastructure/storage/s3-storage.adapter.ts` (`readObjectBuffer`, `validateStorageKey`).
- **Phase 2.4A–2.4C Document APIs:** `/api/v1/papers/[id]/files` (`GET`), `/files/acquire` (`POST`), `/files/upload` (`POST`), `/files/[fileId]/access` (`GET`), `/files/[fileId]` (`DELETE`), `/files/[fileId]/extract` (`POST`), `/files/[fileId]/chunk` (`POST`), `/chunks` (`GET`).
- **UI & i18n:** `SiteHeader`, `SiteFooter`, `TopicChips`, `FeaturedDeepDiveGrid`, `PaperDetailView`, `messages/id.json`, `messages/en.json`.

### Planned Files by Gate
- **Gate 1 (P0 Security & SEO Core):** `src/lib/api/same-origin.ts`, `src/lib/research/papers/paper-ingestion.service.ts` (`previewExternalPaperReadOnly`), `src/app/[locale]/papers/external/[provider]/[...externalId]/page.tsx`, `src/app/api/v1/papers/external/[provider]/[...externalId]/route.ts`, `src/components/papers/external-paper-preview-actions.tsx`, `src/lib/seo/{metadata,indexability,json-ld,highwire}.ts`, `src/app/layout.tsx`, `src/app/[locale]/layout.tsx`, `src/app/[locale]/page.tsx`, `src/app/[locale]/deep-dive/[slug]/page.tsx`, `src/app/[locale]/papers/page.tsx`, `src/app/[locale]/papers/[id]/page.tsx`, `src/app/[locale]/login/page.tsx`, `src/app/[locale]/register/page.tsx`, `src/lib/deep-dive/public-read.service.ts` (`availableLanguages`), `src/lib/research/papers/paper-read.service.ts` (indexability fields), plus Gate 1 unit tests & Phase 2.3 test alignment.
- **Gate 2 (Public Discovery, Media Auth & Sitemap):** `src/infrastructure/storage/{storage.interface.ts,s3-storage.adapter.ts}` (`timeoutMs` support), `src/lib/research/media/public-media.service.ts`, `src/app/media/[...key]/route.ts`, `src/middleware.ts`, `src/config/env.ts` (`GOOGLE_SITE_VERIFICATION`), `next.config.ts` (security/`X-Robots-Tag` headers), `src/app/robots.ts`, `src/app/sitemap.ts` + root sitemap index routing, `src/app/not-found.tsx`, `src/app/[locale]/not-found.tsx`, `src/app/[locale]/topics/[slug]/page.tsx`, `src/app/[locale]/deep-dive/page.tsx`, `src/components/layout/breadcrumbs.tsx`, navigation updates (`SiteHeader`, `SiteFooter`, `TopicChips`, `FeaturedDeepDiveGrid`, `PaperDetailView`), `messages/{id,en}.json`, plus Gate 2 unit & integration tests.
- **Gate 3 (Paper Document Workspace & Reader):** `public/pdf/pdf.worker.min.mjs`, `src/components/papers/{paper-document-workspace,pdf-reader-panel,paper-chunks-panel}.tsx`, integration inside `src/components/papers/paper-detail-view.tsx`, `messages/{id,en}.json`, plus Gate 3 unit & Playwright E2E tests.

### Identified Spec vs Existing Test Alignment Notes
1. `tests/e2e/research-library.spec.ts` currently asserts auto-ingestion on direct `page.goto("/id/papers/external/OPENALEX/W990001001")` — Gate 1 converts `GET` to read-only preview + explicit `POST` action per Refinement R4/Gate 1A, so `tests/e2e/research-library.spec.ts` and `tests/unit/paper-ingestion-enrichment.test.ts` must be updated to assert `GET` zero-writes + `POST` ingestion.
2. `tests/e2e/explore-deep-dive.spec.ts` currently clicks a `TopicChips` link expecting `**/id?topic=climate-sustainability`, and `tests/e2e/frontend-foundation.spec.ts` asserts `4` `<nav>` `<a>` links on `>= 1024px`. Gate 2C fixes `SiteHeader`/`SiteFooter`/`TopicChips` placeholder links honestly (`/topics/[slug]`, `/deep-dive`, removing dead `/` placeholders) and will keep E2E assertions accurately aligned.

---

## 4. Baseline Verification Results

| Check | Command | Result |
|---|---|---|
| Schema validation | `pnpm db:validate` | **PASS** (30 models valid) |
| TypeScript | `pnpm typecheck` | **PASS** (0 errors) |
| ESLint | `pnpm lint` | **PASS** (0 errors/warnings) |
| Unit test suite | `pnpm test` (`vitest run`) | **PASS** (`40/40` files, `206/206` tests in `41.01s`) |
