# Laporan Verifikasi Final — Knowvia Phase 2.4C (Chunking & Evidence Integration)

**Tanggal Verifikasi:** 16 Desember 2026  
**Proyek:** Knowvia — *A pathway to knowledge.*  
**Branch:** `phase/2.4b-full-text-extraction-ocr` (baseline) → `phase/2.4c-chunking-evidence-integration`  
**Verdict Verifikasi Final:** **`PASS`**

---

## 1. Ringkasan Eksekutif

Seluruh gerbang verifikasi statis, unit/property tests, integrasi nyata (**PostgreSQL 16 + pgvector, Redis 7, MinIO S3**), production build Next.js, regresi UI E2E Playwright Chromium, dan inspeksi kebersihan database untuk **Phase 2.4C — Chunking & Evidence Integration** telah dijalankan setelah seluruh perubahan kode selesai. **Semua 7 gerbang verifikasi dan seluruh 36 cakupan skenario dinyatakan LULUS tanpa tes gagal maupun dilewati.**

---

## 2. Perintah Uji & Hasil Aktual Teramati

| # | Gerbang Verifikasi | Perintah Aktual | Hasil Aktual Teramati | Durasi |
|---|---|---|---|---|
| 1 | **Prisma Validate & Migrate Status** | `pnpm --dir D:\Website\knowvia db:validate; pnpm --dir D:\Website\knowvia db:migrate:status` | **PASS** — Skema `prisma/schema.prisma` valid; `4 migrations found in prisma/migrations`, **`Database schema is up to date!`** (0 migrasi baru). | `<10s` |
| 2 | **TypeScript & ESLint** | `pnpm --dir D:\Website\knowvia typecheck; pnpm --dir D:\Website\knowvia lint` | **PASS** — `tsc --noEmit`: **`0 errors`**; `eslint .`: **`0 errors`**, **`0 warnings`**. | `~20s` |
| 3 | **Vitest Unit & Property Suite** | `pnpm --dir D:\Website\knowvia test` (`vitest run`) | **PASS** — **`40/40` test files, `206/206` tests lulus** (termasuk `academic-chunker` 5 tests + property UTF-16 offset, `paper-chunking-service` 3 tests, `paper-chunk-routes` 2 tests, `evidence-citation-service` 2 tests, `evidence-popover` 1 test, serta regresi penuh Phase 1–2.4B). | `35.15s` |
| 4 | **Live Integration Suite** | `pnpm --dir D:\Website\knowvia test:integration` (`vitest run --config vitest.integration.config.ts`) | **PASS** — **`8/8` test files, `22/22` tests lulus** pada PostgreSQL 16, Redis 7, dan MinIO nyata (`paper-chunking-e2e` 10.83s, `evidence-integration` 4.17s, `paper-extraction-e2e` 3 tests 73.64s, `scanner-load` 19.17s [`peakRssMb=245, postDrainRssMb=71, maxObservedActive=2, eventLoopLagP95Ms=32.31`], `paper-files-db-storage` 3 tests 2.48s, `paper-files-queue-reconciler` 2 tests 2.08s, `paper-ingestion-search.pg` 4 tests 0.94s, `paper-identity-repository.pg` 7 tests 1.55s). | `138.20s` |
| 5 | **Next.js Production Build** | `pnpm --dir D:\Website\knowvia build` (`next build`) | **PASS** — Compiled `26.4s`, **`12/12` static pages**, rute API baru `/api/v1/papers/[id]/chunks` (`184 B` / `103 kB`) dan `/api/v1/papers/[id]/files/[fileId]/chunk` (`184 B` / `103 kB`) berhasil dibangun. | `~45s` |
| 6 | **Playwright E2E Regression** | `$env:KNOWVIA_E2E_SEED_FIXTURE="1"; $env:KNOWVIA_E2E_MOCK_PROVIDERS="1"; pnpm --dir D:\Website\knowvia test:e2e -- --workers=1` | **PASS** — **`30/30` skenario Chromium lulus** (`explore-deep-dive`, `frontend-foundation`, `research-library`, `theme`). | `1.4m` (`86s`) |
| 7 | **Kebersihan & Seed DB** | `docker exec knowvia-postgres psql -U knowvia -d knowvia -c "SELECT ..."` | **PASS** — `paper_count = 3`, `paper_file_count = 0`, `paper_chunk_count = 0`, `evidence_citation_count = 3` (zero artefak uji tertinggal; `embedding IS NULL` terverifikasi pada test live). | `<1s` |

---

## 3. Matriks Bukti Cakupan Wajib (Skenario #1–#36)

| Kelompok Skenario | Lokasi Bukti Terverifikasi | Hasil |
|---|---|---|
| **1–12. Chunking, Bahasa ID/EN, Structural Parsing & UTF-16 MappedAtom** | [`tests/unit/academic-chunker.test.ts`](file:///D:/Website/knowvia/tests/unit/academic-chunker.test.ts) + [`tests/integration/paper-chunking-e2e.test.ts`](file:///D:/Website/knowvia/tests/integration/paper-chunking-e2e.test.ts) | **PASS** — Digital PDF, Scanned ID/EN, Mixed/`PARTIAL`, cross-page paragraph `sourcePages[]`, gap `EMPTY`/`FAILED` isolation, long paragraph split + de-hyphenation (`APPROXIMATE`), repeated header/footer strip, `REFERENCES`/`APPENDIX`/`TABLE_LIKE`/`EQUATION_HEAVY`/`FOOTNOTE_LIKE`, intra-section overlap provenance, dan assertion property `EXACT` `chunk.content.slice(...) === page.text.slice(...)` atas Unicode/surrogate/whitespace berulang. |
| **13–20. Idempotency, Concurrency, Swap, Stale Guard, Reconciler & Outage** | [`tests/unit/paper-chunking-service.test.ts`](file:///D:/Website/knowvia/tests/unit/paper-chunking-service.test.ts) + [`tests/integration/paper-chunking-e2e.test.ts`](file:///D:/Website/knowvia/tests/integration/paper-chunking-e2e.test.ts) | **PASS** — Repeated job `NOOP`, `lockPapersInOrder` + `FOR UPDATE` concurrent swap (`0` `P2002`), negative index atomic swap (`0..N-1` clean), stale `extractionGenerationId`/`runToken` rejected, S3 outage preserves old valid chunks (`RetryableChunkingError`), exhausted retry `FAILED`, reconciler `RECONCILE_PENDING_CHUNKS` recovers unchunked `COMPLETED` file. |
| **21–29. Evidence Lifecycle, Trigger SQL, AuditLog & Public UI** | [`tests/unit/evidence-citation-service.test.ts`](file:///D:/Website/knowvia/tests/unit/evidence-citation-service.test.ts), [`tests/unit/evidence-popover.test.tsx`](file:///D:/Website/knowvia/tests/unit/evidence-popover.test.tsx), [`tests/integration/evidence-integration.test.ts`](file:///D:/Website/knowvia/tests/integration/evidence-integration.test.ts) | **PASS** — Grounded quote `PENDING`, ungrounded `422` rejected, re-anchor quote identik menjaga `VERIFIED`, re-anchor gagal/perubahan ekstraksi menurunkan `VERIFIED`/`UNVERIFIED` → `PENDING` sambil menjaga `REJECTED`, `deletePaperFile()` menurunkan `VERIFIED` → `PENDING` + `editorialReviewRequired: true`, `AuditLog` menyimpan `beforeState`/`afterState`, trigger `trg_validate_evidence_citation_integrity` menolak cross-paper (`23514`), dan `<EvidencePopover />` menyembunyikan badge `"Bukti Terverifikasi"` pada status `PENDING`. |
| **30–36. RBAC, Privasi DTO & Regresi Phase 1–2.4B** | [`tests/unit/paper-chunking-service.test.ts`](file:///D:/Website/knowvia/tests/unit/paper-chunking-service.test.ts), [`tests/unit/paper-chunk-routes.test.ts`](file:///D:/Website/knowvia/tests/unit/paper-chunk-routes.test.ts), [`tests/integration/paper-chunking-e2e.test.ts`](file:///D:/Website/knowvia/tests/integration/paper-chunking-e2e.test.ts), + full `vitest` / `test:integration` / `test:e2e` | **PASS** — `USER_UPLOAD` owner/non-owner/`ADMIN`, `OPEN_ACCESS` `EDITOR`/`ADMIN`/`USER`, `RESTRICTED_REFERENCE` (`403`), nol kebocoran `storageKey`/`extractionArtifactKey`/`uploadedBy`/`embedding`, dan seluruh regresi Phase 1–2.4B lulus 100%. |

---

## 4. Kesimpulan & Status Verifikasi

- **Tes Gagal / Dilewati / Terblokir:** **`0 failed`**, **`0 skipped`**, **`0 blocked`**.
- **Verdict Akhir Phase 2.4C:** **`PASS`** — seluruh implementasi dan verifikasi runtime memenuhi kontrak teknis [`PHASE_2.4C_FINAL_TECHNICAL_DESIGN_v1.1.md`](file:///D:/Website/knowvia/docs/reports/PHASE_2.4C_FINAL_TECHNICAL_DESIGN_v1.1.md).
