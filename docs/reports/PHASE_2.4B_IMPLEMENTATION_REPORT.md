# Laporan Implementasi — Knowvia Phase 2.4B (Full-Text Extraction & OCR)

**Tanggal Implementasi:** 15 Desember 2026  
**Proyek:** Knowvia — *A pathway to knowledge.*  
**Direktori Repositori:** `D:\Website\knowvia`  
**Branch Aktif:** `phase/2.4b-full-text-extraction-ocr`  
**Baseline Phase 2.4A (Tidak Diubah):** `phase/2.4a-document-acquisition-storage` (`7da24567f2fcd7568d4c3bc90e9dccaf524bfbf34e84a13e26d77cb26b13493b`)  
**Desain Rujukan:** [`PHASE_2.4B_FINAL_TECHNICAL_DESIGN_v1.2.md`](file:///D:/Website/knowvia/docs/reports/PHASE_2.4B_FINAL_TECHNICAL_DESIGN_v1.2.md), [`PHASE_2.4B_FINAL_DESIGN_CONSISTENCY_REPORT.md`](file:///D:/Website/knowvia/docs/reports/PHASE_2.4B_FINAL_DESIGN_CONSISTENCY_REPORT.md)  
**Verdict Implementasi:** **`PASS`**

---

## 1. Ringkasan Eksekutif

Implementasi **Phase 2.4B — Full-Text Extraction & OCR** telah diselesaikan penuh di atas branch terdedikasi `phase/2.4b-full-text-extraction-ocr` tanpa mengubah skema inti 30 tabel maupun menyentuh riwayat commit Phase 2.4A (`7da2456...`).

Seluruh komponen inti bekerja secara terintegrasi di dalam Modular Monolith Knowvia: ekstraksi lapisan teks PDF digital (`pdfjs-dist`), OCR halaman scan bahasa Indonesia dan Inggris secara offline tanpa ketergantungan CDN (`@napi-rs/canvas` + `tesseract.js` + `@tesseract.js-data/eng` & `@tesseract.js-data/ind`), isolasi proses anak OS dengan kontrol resource & cleanup Windows/Linux, *batch continuation* otomatis untuk dokumen >60 halaman OCR di atas antrean BullMQ eksisting `DOCUMENT_EXTRACTION`, finalisasi konsisten saat retry batch habis (`pendingOcrPageCount = 0`), mode retry manual `FAILED_ONLY` & `FULL`, endpoint `POST /api/v1/papers/[id]/files/[fileId]/extract`, serta perluasan DTO berkas yang aman.

---

## 2. Detail Skema Database, Migrasi & Dependensi

### A. Migrasi Prisma Aditif (`20261215180000_paper_file_extraction_and_ocr`)

File: [`prisma/schema.prisma`](file:///D:/Website/knowvia/prisma/schema.prisma) dan [`prisma/migrations/20261215180000_paper_file_extraction_and_ocr/migration.sql`](file:///D:/Website/knowvia/prisma/migrations/20261215180000_paper_file_extraction_and_ocr/migration.sql)

- **Enum baru `FileExtractionStatus`:** `PENDING`, `PROCESSING`, `COMPLETED`, `PARTIAL`, `FAILED` (`FileScanStatus` tidak disentuh).
- **7 kolom baru pada `PaperFile` (`paper_files`):**
  1. `extractionStatus FileExtractionStatus @default(PENDING) @map("extraction_status")`
  2. `extractionMethod String? @map("extraction_method") @db.VarChar(32)`
  3. `extractionArtifactKey String? @map("extraction_artifact_key") @db.VarChar(512)`
  4. `extractionMetadata Json? @map("extraction_metadata")`
  5. `extractionError String? @map("extraction_error") @db.Text`
  6. `extractionStartedAt DateTime? @map("extraction_started_at") @db.Timestamptz`
  7. `extractedAt DateTime? @map("extracted_at") @db.Timestamptz`
- **Index baru:** `paper_files_scan_status_extraction_status_created_at_idx` (`@@index([scanStatus, extractionStatus, createdAt])`).
- **Status migrasi:** `4 migrations found in prisma/migrations`, `Database schema is up to date!`, jumlah tabel tetap 30 model.

### B. Versi Dependensi Terpasang ([`package.json`](file:///D:/Website/knowvia/package.json) & [`pnpm-workspace.yaml`](file:///D:/Website/knowvia/pnpm-workspace.yaml))

| Paket | Versi Eksak | Peran |
|---|---|---|
| `pdfjs-dist` | `6.5.438` | Ekstraksi text layer per halaman & inspeksi operator gambar PDF |
| `@napi-rs/canvas` | `1.2.1` | Rasterisasi halaman PDF ke PNG (`200 DPI`) via `NodeCanvasFactory` |
| `tesseract.js` | `7.0.0` | Engine OCR offline (`pnpm-workspace.yaml`: `allowBuilds.tesseract.js: false`) |
| `@tesseract.js-data/eng` | `1.0.0` | Traineddata bahasa Inggris lokal (`4.0.0/eng.traineddata.gz`) |
| `@tesseract.js-data/ind` | `1.0.0` | Traineddata bahasa Indonesia lokal (`4.0.0/ind.traineddata.gz`) |

---

## 3. Arsitektur, Modul yang Dibuat/Dimodifikasi & Alur Pemrosesan

### A. Daftar File Implementasi

| Kategori | File | Ringkasan Tanggung Jawab |
|---|---|---|
| **Domain Ekstraksi** | [`src/lib/research/extraction/extraction-limits.ts`](file:///D:/Website/knowvia/src/lib/research/extraction/extraction-limits.ts) | Konstanta batas (`OCR_MAX_PAGES_PER_JOB = 60`, `OCR_RENDER_DPI = 200`, `OCR_MAX_CANVAS_PIXELS = 16_000_000`, `EXTRACTION_PER_PAGE_OCR_TIMEOUT_MS = 25_000`, `EXTRACTION_BATCH_TIMEOUT_MS = 300_000`, `EXTRACTION_CHILD_MAX_OLD_SPACE_MB = 512`), schema Zod `ExtractionDocumentV1Schema` & `ExtractionMetadataSummarySchema`, helper key S3 & klasifikasi error. |
| **Normalizer & Invarian** | [`src/lib/research/extraction/text-normalizer.ts`](file:///D:/Website/knowvia/src/lib/research/extraction/text-normalizer.ts) | Normalisasi teks akademik `NFC`, deteksi rasio *garbled* (`\uFFFD`/`PUA`), `recalculateExtractionMetrics()`, `resolveTerminalDocumentOutcome()` (memastikan `pendingOcrPageCount === 0`), serta `finalizePendingPagesAsExhausted()`. |
| **Service Orkestrasi** | [`src/lib/research/extraction/paper-extraction.service.ts`](file:///D:/Website/knowvia/src/lib/research/extraction/paper-extraction.service.ts) | `scheduleAutomaticExtractionAfterScanClean()`, `requestManualExtraction()`, `executeExtractionBatch()`, `finalizeExhaustedExtractionBatch()`, `readPaperFileExtractionArtifact()`, `RetryableExtractionError`, dan cleanup artefak yatim. |
| **OS Child Process** | [`src/infrastructure/files/pdf-extraction-process.mjs`](file:///D:/Website/knowvia/src/infrastructure/files/pdf-extraction-process.mjs) & [`src/infrastructure/files/pdf-extraction-runner.ts`](file:///D:/Website/knowvia/src/infrastructure/files/pdf-extraction-runner.ts) | `ExtractionConcurrencySemaphore` (maks `2`), spawn `node --max-old-space-size=512`, interceptor `fetch` offline, penyalinan `eng`/`ind` `.traineddata.gz` ke `tempDir/tessdata`, terminasi tree `SIGTERM`/`SIGKILL` + fallback Windows `taskkill /T /F /PID`, cleanup temp dir di `finally`. |
| **Queue & Worker** | [`src/infrastructure/queue/queues.ts`](file:///D:/Website/knowvia/src/infrastructure/queue/queues.ts), [`src/jobs/handlers/document-extraction.handler.ts`](file:///D:/Website/knowvia/src/jobs/handlers/document-extraction.handler.ts), [`src/jobs/handlers/reconcile-pending-extractions.ts`](file:///D:/Website/knowvia/src/jobs/handlers/reconcile-pending-extractions.ts), [`src/jobs/handlers/paper-ingestion.handler.ts`](file:///D:/Website/knowvia/src/jobs/handlers/paper-ingestion.handler.ts), [`src/jobs/worker.ts`](file:///D:/Website/knowvia/src/jobs/worker.ts) | Handler `DOCUMENT_EXTRACTION` (`concurrency: 2`, `attempts: 3`), enqueue otomatis pasca-`CLEAN`, hook terminal `handleTerminalExtractionFailure()`, Job Scheduler & advisory lock `reconcilePendingExtractions()`, serta terminasi anak saat shutdown worker. |
| **Repositori, Audit & DTO** | [`src/lib/research/files/paper-file.repository.ts`](file:///D:/Website/knowvia/src/lib/research/files/paper-file.repository.ts), [`src/lib/research/files/audit-log.service.ts`](file:///D:/Website/knowvia/src/lib/research/files/audit-log.service.ts), [`src/lib/research/files/paper-file.service.ts`](file:///D:/Website/knowvia/src/lib/research/files/paper-file.service.ts) | Pemetaan kolom ekstraksi, query reconciler ber-keyset, 8 action audit log baru, perluasan aman `PublicPaperFileDto` (`extractionSummary` tanpa membocorkan S3 key), dan penghapusan `extractionArtifactKey` pada `deletePaperFile()` & `deletePaperSafely()`. |
| **API Endpoint** | [`src/app/api/v1/papers/[id]/files/[fileId]/extract/route.ts`](file:///D:/Website/knowvia/src/app/api/v1/papers/[id]/files/[fileId]/extract/route.ts) | `POST /api/v1/papers/[id]/files/[fileId]/extract` (`FAILED_ONLY` / `FULL`). |
| **Unit & Integration Tests** | [`tests/unit/paper-extraction-service.test.ts`](file:///D:/Website/knowvia/tests/unit/paper-extraction-service.test.ts), [`tests/unit/pdf-extraction-runner.test.ts`](file:///D:/Website/knowvia/tests/unit/pdf-extraction-runner.test.ts), [`tests/unit/paper-extraction-route.test.ts`](file:///D:/Website/knowvia/tests/unit/paper-extraction-route.test.ts), [`tests/unit/database-schema.test.ts`](file:///D:/Website/knowvia/tests/unit/database-schema.test.ts), [`tests/integration/paper-extraction-e2e.test.ts`](file:///D:/Website/knowvia/tests/integration/paper-extraction-e2e.test.ts) | Pengujian lengkap unit, rute HTTP, runner anak terisolasi, dan integrasi PostgreSQL 16 + Redis 7 + MinIO nyata. |

### B. Alur Pemrosesan Utama

1. `SCAN_PAPER_FILE` memvalidasi file hingga `scanStatus = "CLEAN"`, lalu pasca-commit memanggil `scheduleAutomaticExtractionAfterScanClean()` ke `QUEUE_NAMES.DOCUMENT_EXTRACTION`.
2. `executeExtractionBatch()` mengklaim baris atomik (`FOR UPDATE`) dengan `generationId` + `activeRunToken`, mengunduh PDF (`<= 25 MiB`) dari bucket privat `uploads`, dan menjalankan `PdfExtractionRunner` (`<= 60` halaman OCR per batch).
3. Snapshot JSON `ExtractionDocumentV1` ditulis ke key S3 berversi `papers/<paperId>/extractions/<fileId>/<runToken>.json` sebelum transaksi commit DB.
4. Jika `pendingOcrPageCount > 0`, DB tetap `PROCESSING` dengan `nextRunToken` baru & `extractionStartedAt` diperbarui, lalu pasca-commit menjadwalkan batch lanjutan (`extract:<fileId>:<generationId>:b<N>`).
5. Saat `pendingOcrPageCount === 0` (baik normal maupun lewat `finalizeExhaustedExtractionBatch()` saat retry BullMQ habis), DB di-commit ke `COMPLETED`, `PARTIAL`, atau `FAILED` dengan menjaga `scanStatus`, `scannedAt`, dan `scanError` tetap utuh. Checkpoint lama hanya dihapus setelah commit sukses.

---

## 4. API & Aturan Otorisasi

- **`POST /api/v1/papers/[id]/files/[fileId]/extract`**
  - Memerlukan sesi terautentikasi (`requireAuth()`), rate limit `10/jam` (`papers:files:extract`), serta verifikasi role langsung dari DB (`fetchUserRolesFromDatabase()`).
  - `USER_UPLOAD`: wajib pemilik (`uploadedBy !== null && uploadedBy === userId`) atau DB-verified `ADMIN`; `EDITOR` ditolak `403`, dan `uploadedBy = null` ditolak `403` untuk non-admin.
  - `OPEN_ACCESS` / `PUBLIC_DOMAIN`: wajib `EDITOR` atau `ADMIN` (`USER` ditolak `403`).
  - `RESTRICTED_REFERENCE`: selalu ditolak `403`; file dengan `scanStatus !== "CLEAN"` ditolak `409 INVALID_STATE_TRANSITION`.
  - Mendukung `retryMode: "FAILED_ONLY"` (default — memproses ulang hanya halaman `FAILED` dan melestarikan halaman sukses) atau `"FULL"` (`202` saat antre, `200` bila `alreadyCompleted` dan bukan `FULL`).
- **`GET /api/v1/papers/[id]/files`**
  - Mengembalikan `extractionStatus`, `extractionMethod`, `extractionError` (terbatas akses aman), `extractedAt`, dan `extractionSummary` pada `PublicPaperFileDto` tanpa mengekspose `extractionArtifactKey` maupun `storageKey`.

---

## 5. Daftar Batas Scope & Keterbatasan Diketahui

- **Tetap Di Luar Scope (Belum Diimplementasikan):** Pembuatan baris `PaperChunk` produksi, generasi embeddings `vector(1536)`, semantic search, analisis LLM, pembuatan `EvidenceCitation`, serta antarmuka UI PDF Reader / Workspace (masuk Phase 2.4C dan fase berikutnya).
- **Keterbatasan Diketahui:**
  1. Kecepatan OCR WASM (`tesseract.js`) ~2 detik/halaman scan (terukur `56,11 s` untuk seluruh 62 halaman ringkas lintas 2 batch di uji integrasi), sehingga dokumen scan ratusan halaman akan diselesaikan dalam beberapa batch sekuensial.
  2. Batas `--max-old-space-size=512` hanya membatasi JS heap; total RAM OS child process mencakup Skia C++ dan WASM (`~288–328 MiB` pada spike), sehingga container Linux produksi wajib dilengkapi limit cgroups (`2–4 GiB`).
  3. Di host Windows dev tanpa Win32 Job Object, terminasi paksa mengandalkan `SIGTERM`/`SIGKILL` dan fallback `taskkill /T /F /PID`.

---

## 6. Jejak Commit Git (SHA-256)

- **Branch Phase 2.4B:** `phase/2.4b-full-text-extraction-ocr` (berbasis Phase 2.4A `7da24567f2fcd7568d4c3bc90e9dccaf524bfbf34e84a13e26d77cb26b13493b`).
- **Commit Milestone 1 (Skema & Dependensi):** `02f43b28c3cb3ee425f3b82bef55bbbf83dd8ca4e14fd69216927bea1c2833dd` — `chore(phase-2.4b): add PaperFile extraction migration and OCR dependencies`
- **Commit Milestone 2 (Engine, Worker, API & Tests):** `89c3650f1c954834cff28cba5e9f6b30b36c38b1695b99be3aa4da5f3c5002ce` — `feat(phase-2.4b): implement full-text extraction, offline OCR, and batch continuation`
- **Commit Milestone 3 (Dokumentasi Laporan):** Menyertakan dokumen ini beserta [`PHASE_2.4B_FINAL_VERIFICATION_REPORT.md`](file:///D:/Website/knowvia/docs/reports/PHASE_2.4B_FINAL_VERIFICATION_REPORT.md).
- **Konfirmasi Phase 2.4A:** Branch `phase/2.4a-document-acquisition-storage` tidak diubah dan tetap di `7da24567f2fcd7568d4c3bc90e9dccaf524bfbf34e84a13e26d77cb26b13493b`.
