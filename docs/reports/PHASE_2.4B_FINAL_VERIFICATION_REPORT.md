# Laporan Verifikasi Final — Knowvia Phase 2.4B (Full-Text Extraction & OCR)

**Tanggal Verifikasi:** 15 Desember 2026  
**Proyek:** Knowvia — *A pathway to knowledge.*  
**Branch:** `phase/2.4a-document-acquisition-storage` (baseline) → `phase/2.4b-full-text-extraction-ocr`  
**Verdict Verifikasi Final:** **`PASS`**

---

## 1. Ringkasan Eksekutif

Seluruh rangkaian pengujian wajib untuk **Phase 2.4B — Full-Text Extraction & OCR** telah dijalankan langsung terhadap kode implementasi aktual serta infrastruktur nyata (**PostgreSQL 16 + pgvector, Redis 7, MinIO S3, dan Chromium Playwright**). **Semua 8 gerbang pemeriksaan verifikasi pada tabel hasil uji (dengan validasi/generasi serta deploy/status Prisma tercatat sebagai dua baris terpisah) dan 14 skenario wajib dinyatakan LULUS tanpa tes gagal maupun dilewati.**

---

## 2. Perintah Uji & Hasil Aktual

| # | Gerbang Verifikasi | Perintah Aktual | Hasil Aktual Teramati | Durasi |
|---|---|---|---|---|
| 1 | **Prisma Validate & Generate** | `pnpm --dir D:\Website\knowvia db:validate; pnpm --dir D:\Website\knowvia db:generate` | **PASS** — Skema valid; Prisma Client `v6.19.3` terbentuk (`580ms`) | `15s` |
| 2 | **Prisma Migrate Deploy & Status** | `pnpm --dir D:\Website\knowvia db:migrate:deploy; pnpm --dir D:\Website\knowvia db:migrate:status` | **PASS** — `4 migrations found`; `20261215180000_paper_file_extraction_and_ocr` diterapkan; **`Database schema is up to date!`** | `14s` |
| 3 | **TypeScript & ESLint** | `pnpm --dir D:\Website\knowvia typecheck; pnpm --dir D:\Website\knowvia lint` | **PASS** — **`0 errors`**, **`0 warnings`** | `~60s` |
| 4 | **Vitest Unit Tests** | `pnpm --dir D:\Website\knowvia test` (`vitest run`) | **PASS** — **`35/35` test files, `193/193` tests lulus** (termasuk `paper-extraction-service` 9 tests, `paper-extraction-route` 4 tests, `pdf-extraction-runner` 3 tests, `database-schema` 4 tests, serta seluruh regresi Phase 1–2.4A) | `127.55s` |
| 5 | **Live Integration Tests** | `pnpm --dir D:\Website\knowvia test:integration` (`vitest run --config vitest.integration.config.ts`) | **PASS** — **`6/6` test files, `20/20` tests lulus** pada PostgreSQL 16, Redis 7, dan MinIO nyata (`paper-extraction-e2e` 3 tests: `125.65s`, `scanner-load` 1 test: `20.85s`, `paper-files-db-storage` 3 tests: `3.77s`, `paper-files-queue-reconciler` 2 tests: `3.05s`, `paper-identity-repository.pg` 7 tests: `2.88s`, `paper-ingestion-search.pg` 4 tests: `1.42s`) | `185.83s` |
| 6 | **Next.js Production Build** | `pnpm --dir D:\Website\knowvia build` (`next build`) | **PASS** — Compiled `57s`, **`12/12` static pages**, rute API `/api/v1/papers/[id]/files/[fileId]/extract` (`180 B` / `103 kB`) berhasil dibangun | `4m51s` |
| 7 | **Playwright E2E Regression** | `$env:KNOWVIA_E2E_SEED_FIXTURE="1"; $env:KNOWVIA_E2E_MOCK_PROVIDERS="1"; pnpm --dir D:\Website\knowvia test:e2e -- --workers=1` | **PASS** — **`30/30` skenario Chromium lulus** (`explore-deep-dive`, `frontend-foundation`, `research-library`, `theme`) | `52.3s` |
| 8 | **Integritas Seed & Kebersihan DB** | `docker exec knowvia-postgres psql -U knowvia -d knowvia -c "SELECT ..."` | **PASS** — `paper_count = 3`, `paper_file_count = 0`, `paper_chunk_count = 0` (zero produksi `PaperChunk` maupun artefak uji tersisa) | `<1s` |

---

## 3. Matriks Bukti Skenario Wajib Phase 2.4B (14/14 Terpenuhi)

| # | Skenario Wajib | Bukti Uji Teramati & Lokasi | Status |
|---|---|---|---|
| 1 | **Digital PDF Extraction** | Teruji di child process (`pdf-extraction-runner.test.ts`) dan end-to-end DB+Redis+MinIO (`paper-extraction-e2e.test.ts`: `TEXT_LAYER`, halaman `1..2`, `scanStatus = CLEAN`). | **PASS** |
| 2 | **Scanned PDF OCR (`id` & `en`)** | Teruji offline via `tesseract.js` + `@tesseract.js-data/eng` & `ind` di `paper-extraction-e2e.test.ts` (teks Indonesia `"Literasi..."` & Inggris `"citations/provenance"` terbaca, 0 CDN download). | **PASS** |
| 3 | **Mixed Digital/Scanned PDF** | Teruji di `pdf-extraction-runner.test.ts` (`TEXT_LAYER` + `OCR`) dan `paper-extraction-e2e.test.ts` (`extractionMethod = "HYBRID"`). | **PASS** |
| 4 | **>60 Halaman OCR dengan Batch Continuation** | Teruji nyata pada **PDF 62 halaman scan** di `paper-extraction-e2e.test.ts` (`56.111 ms`): Batch 1 memproses 60 halaman, otomatis melanjutkan Batch 2 untuk halaman 61–62, selesai `COMPLETED` (`batchCountCompleted = 2`, `pendingOcrPageCount = 0`). | **PASS** |
| 5 | **Exhausted Retry (`PENDING_OCR -> FAILED`)** | Teruji di unit (`paper-extraction-service.test.ts`) dan live worker+Queue (`paper-extraction-e2e.test.ts`): sisa `PENDING_OCR` berubah menjadi `FAILED` (`BATCH_RETRY_EXHAUSTED`), `pendingOcrPageCount = 0`, halaman sukses tersimpan utuh. | **PASS** |
| 6 | **Penentuan `PARTIAL` vs `FAILED`** | Teruji di `paper-extraction-service.test.ts` (`usableCharsTotal >= 50` + gagal parsial/low-confidence → `PARTIAL`; `< 50` / unusable → `FAILED`). | **PASS** |
| 7 | **Stale Failure Event Rejection** | Teruji di `paper-extraction-service.test.ts`: event kegagalan dengan `runToken` usang ditolak `NOOP` (`STALE_OR_UNMATCHED_TOKEN`) tanpa menimpa DB maupun S3. | **PASS** |
| 8 | **Duplicate Failure Event Idempotency** | Teruji di unit dan `paper-extraction-e2e.test.ts`: pemanggilan kedua `finalizeExhaustedExtractionBatch` pada status `PARTIAL` mengembalikan `NOOP` (`ALREADY_PARTIAL`). | **PASS** |
| 9 | **`FAILED_ONLY` Preserving Successful Pages** | Teruji di unit dan `paper-extraction-e2e.test.ts`: halaman 1 `TEXT_LAYER` tetap dipertahankan tanpa re-ekstraksi, sementara halaman 2 `FAILED` diproses ulang ke `OCR` hingga `COMPLETED`. | **PASS** |
| 10 | **`FULL` Retry Restarting Extraction** | Teruji di `paper-extraction-service.test.ts`: `retryMode: "FULL"` meneruskan `checkpointDocument = null` dan memproses ulang seluruh dokumen dari awal. | **PASS** |
| 11 | **Concurrent File Deletion** | Teruji di `paper-extraction-service.test.ts` (hapus saat batch berlangsung → `NOOP` & hapus objek S3 baru) serta `paper-extraction-e2e.test.ts` (`deletePaperFile` membersihkan PDF + `extractionArtifactKey` di MinIO). | **PASS** |
| 12 | **Storage Failures & Checkpoint Recovery** | Teruji di `paper-extraction-service.test.ts`: S3 outage melempar `RetryableExtractionError` sambil mempertahankan `extractionArtifactKey` lama; `reconcilePendingExtractions()` memulihkan job yatim. | **PASS** |
| 13 | **`scanStatus` Remains Unchanged** | Diverifikasi di seluruh unit dan live integration tests bahwa `scanStatus` (`CLEAN`), `scannedAt`, dan `scanError` tidak pernah dimodifikasi oleh alur ekstraksi maupun finalisasi kegagalan. | **PASS** |
| 14 | **Authorization & Access-Control Regression** | Teruji di `paper-extraction-route.test.ts` (`401`/`400`/`202`/`200`) + `paper-extraction-service.test.ts` (non-owner `403`, `EDITOR` pada `USER_UPLOAD` `403`, `uploadedBy = null` `403` non-admin vs `ADMIN` OK, `OA`/`PD` `EDITOR`/`ADMIN` OK vs `USER` `403`, `PENDING` scan `409`), plus regresi penuh `paper-file-service.test.ts` & `paper-files-db-storage.test.ts`. | **PASS** |

---

## 4. Pengukuran Performa & Resource Teramati

- **Uji Beban Scanner Eksisting (`scanner-load.test.ts`, dalam `test:integration`):** `baselineRssMb = 73`, `peakRssMb = 247`, `postDrainRssMb = 71`, `maxObservedActive = 2`, `hangElapsedMs = 15027`, `eventLoopLagP95Ms = 39.81 ms`.
- **Unit & Runner Child Process (`pdf-extraction-runner.test.ts`):** `69.35 s` (termasuk digital PDF + mixed offline OCR `eng+ind` + multi-batch checkpoint + simulasi hang & terminasi timeout + verifikasi zero temp files / zero stray `.traineddata`).
- **Live E2E Multi-Batch 62 Halaman OCR (`paper-extraction-e2e.test.ts`):** `56.11 s` melalui PostgreSQL 16 + Redis 7 + BullMQ + MinIO nyata.
- **Compatibility Spike Acuan (`v1.1/v1.2`):** Digital `178 ms` (`osMaxRssMb: 71.84 MiB`), Scanned ID+EN `4.360 ms` (`osMaxRssMb: 327.63 MiB`, `heapUsed: 11.18 MiB`), Mixed `2.890 ms` (`osMaxRssMb: 288.35 MiB`).

---

## 5. Status Git & Keterbatasan Tersisa

- **Branch Aktif:** `phase/2.4b-full-text-extraction-ocr` (SHA-256 object format).
- **Commit Milestone:**
  1. `02f43b28c3cb3ee425f3b82bef55bbbf83dd8ca4e14fd69216927bea1c2833dd` — Skema `PaperFile`, migrasi `20261215180000_paper_file_extraction_and_ocr`, dependensi `package.json`/`pnpm-lock.yaml`/`pnpm-workspace.yaml`.
  2. `89c3650f1c954834cff28cba5e9f6b30b36c38b1695b99be3aa4da5f3c5002ce` — Implementasi domain ekstraksi, child runner offline OCR, handler BullMQ, reconciler, endpoint `POST .../extract`, serta unit & live integration tests.
  3. Commit laporan final (`PHASE_2.4B_IMPLEMENTATION_REPORT.md` & laporan ini), disusul push ke `origin/phase/2.4b-full-text-extraction-ocr`.
- **Phase 2.4A Baseline:** `phase/2.4a-document-acquisition-storage` tetap utuh pada `7da24567f2fcd7568d4c3bc90e9dccaf524bfbf34e84a13e26d77cb26b13493b` (tanpa merge maupun rewrite).
- **Tes Gagal / Dilewati / Terblokir:** `0 failed`, `0 skipped`, `0 blocked` di seluruh suite (`typecheck`, `lint`, `vitest run`, `test:integration`, `next build`, `test:e2e --workers=1`).
- **Keterbatasan Diketahui:** Lihat Bagian 5 [`PHASE_2.4B_IMPLEMENTATION_REPORT.md`](file:///D:/Website/knowvia/docs/reports/PHASE_2.4B_IMPLEMENTATION_REPORT.md) (perbedaan V8 heap vs OS RSS di Windows dev, throughput OCR WASM untuk dokumen panjang, serta tanggung jawab chunking `PaperChunk`/embeddings/UI reader yang sengaja tetap berada di Phase 2.4C+).

**Verdict Akhir Phase 2.4B:** **`PASS`** — siap ditinjau oleh pemilik proyek sebelum memasuki Phase 2.4C.
