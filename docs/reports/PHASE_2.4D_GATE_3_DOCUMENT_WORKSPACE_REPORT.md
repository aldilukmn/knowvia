# KNOWVIA — PHASE 2.4D GATE 3 REPORT
## Paper Document Workspace & Integrated PDF Reader (Phase 2.4D-A)

- **Project:** Knowvia — *A pathway to knowledge.*
- **Branch:** `phase/2.4d-document-workspace-discovery-seo`
- **Date:** 2026-12-16
- **Gate Status:** PASS (Static + Unit Verified; Live Runtime/E2E scheduled in Global Verification Gate)

---

## 1. Objectives & Implementation Scope

Implemented the full Paper Document Workspace, Integrated PDF Reader, and Extracted Chunks Explorer on top of existing Phase 2.4A–2.4C backend endpoints without altering the Prisma schema or installing new packages:

1. **Local Same-Origin PDF.js Worker Asset:**
   - Copied `node_modules/pdfjs-dist/build/pdf.worker.min.mjs` (`1,271,915` bytes) to [pdf.worker.min.mjs](file:///D:/Website/knowvia/public/pdf/pdf.worker.min.mjs) with explicit ESLint ignore (`public/pdf/**`) in [eslint.config.mjs](file:///D:/Website/knowvia/eslint.config.mjs).
2. **Integrated PDF Reader (`PdfReaderPanel`):**
   - Implemented [pdf-reader-panel.tsx](file:///D:/Website/knowvia/src/components/papers/pdf-reader-panel.tsx) with client-only execution, configuring `pdfjs.GlobalWorkerOptions.workerSrc = "/pdf/pdf.worker.min.mjs"` and `getDocument({ url: accessUrl, withCredentials: false })`.
   - Fetches short-lived signed access URLs on demand via `GET /api/v1/papers/[id]/files/[fileId]/access?disposition=inline` and proactively refreshes before the 120s TTL expires (~75% TTL without duplicate access calls).
   - Provides page navigation, zoom controls (`75%`–`175%`), `PDFDocumentProxy.cleanup()` / `PDFDocumentLoadingTask.destroy()` cleanup, secure attachment download link, and external fallback link.
3. **Extracted Chunks Panel (`PaperChunksPanel`):**
   - Implemented [paper-chunks-panel.tsx](file:///D:/Website/knowvia/src/components/papers/paper-chunks-panel.tsx) consuming `GET /api/v1/papers/[id]/chunks`, supporting section and page filters, pagination, provenance badges (`TEXT_LAYER` / `OCR`, OCR confidence, partial coverage badge), and direct "Open p. N in Reader" triggers.
4. **Paper Document Workspace (`PaperDocumentWorkspace`):**
   - Implemented [paper-document-workspace.tsx](file:///D:/Website/knowvia/src/components/papers/paper-document-workspace.tsx) lazy-loading `PdfReaderPanel` (`next/dynamic` with `ssr: false`), fetching visible files via `GET /api/v1/papers/[id]/files` client-side so no `PaperFile` rows or signed URLs are embedded in SSR HTML.
   - Supports Open Access acquisition (`POST /api/v1/papers/[id]/files/acquire`, including `422 LICENSE_NOT_PERMITTED` fallback CTA), private PDF upload (`POST /api/v1/papers/[id]/files/upload` with client-side 25 MiB guard and mandatory `rightsAttested` checkbox), extraction/retry (`POST .../extract`), chunking (`POST .../chunk`), owner delete (`DELETE .../files/[fileId]`), 4s automatic polling while background jobs remain in flight, and guest sign-in prompt.
5. **Paper Detail Integration & Bilingual Translations:**
   - Integrated `PaperDocumentWorkspace` in [paper-detail-view.tsx](file:///D:/Website/knowvia/src/components/papers/paper-detail-view.tsx) and [page.tsx](file:///D:/Website/knowvia/src/app/%5Blocale%5D/papers/%5Bid%5D/page.tsx), passing only `isSignedIn={Boolean(sessionUser)}`.
   - Added complete `paperWorkspace` translations to [id.json](file:///D:/Website/knowvia/messages/id.json) and [en.json](file:///D:/Website/knowvia/messages/en.json).

---

## 2. Verification Results

Executed immediately after final Gate 3 edits:

| Check | Command | Result | Details |
|---|---|---|---|
| TypeScript | `pnpm typecheck` | PASS | 0 errors |
| ESLint | `pnpm lint` | PASS | 0 errors, 0 warnings |
| Unit Tests | `pnpm test` | PASS | **45/45 files**, **226/226 tests** (incl. 4 new tests in `tests/unit/paper-document-workspace.test.tsx`) |

---

## 3. Gate 3 Sign-Off

Gate 3 static checks and component/service unit tests are complete with zero failures. Proceeding to Gate 2/3 integration tests, Playwright E2E tests, and Global Verification Gate.
