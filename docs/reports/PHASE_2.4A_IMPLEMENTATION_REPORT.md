# Laporan Implementasi — Knowvia Phase 2.4A (Document Acquisition & Storage)

**Proyek:** Knowvia — *A pathway to knowledge.*  
**Phase / Subphase:** Phase 2.4 (*Research Content Experience & Full-Text Access*) — Subphase **2.4A: Document Acquisition & Storage**  
**Dokumen Desain Acuan:** [`PHASE_2.4A_FINAL_TECHNICAL_DESIGN_v1.2.md`](./PHASE_2.4A_FINAL_TECHNICAL_DESIGN_v1.2.md)  
**Tanggal Implementasi:** 15 Desember 2026  
**Verdict Akhir:** **`PASS`**

---

## 1. Ringkasan Eksekutif & Verdict

**Verdict Akhir:** **`PASS`**

Seluruh cakupan **Phase 2.4A — Document Acquisition & Storage** telah diimplementasikan sesuai desain terhardening [`PHASE_2.4A_FINAL_TECHNICAL_DESIGN_v1.2.md`](./PHASE_2.4A_FINAL_TECHNICAL_DESIGN_v1.2.md) di atas cabang khusus `phase/2.4a-document-acquisition-storage`, terverifikasi penuh melalui pengujian statis (`tsc --noEmit`, `eslint .`), 177/177 unit test (`vitest run`), 17/17 integration & scanner load test nyata terhadap PostgreSQL 16 + Redis 7 + MinIO (`pgsty/silo`), production build (`next build`), serta 30/30 regresi browser Playwright E2E tanpa regresi Phase 1–2.3.1.

Seluruh 4 keputusan **Opsi A** Pemilik Produk dipatuhi penuh:
- **Database Opsi A:** 4 kolom nullable baru pada `PaperFile` (`sourceProvider`, `sourceUrl`, `scannedAt`, `scanError`), indeks `(paper_id, checksum_sha256)`, dan 2 partial unique index SQL — **0 tabel baru** dan **0 enum value baru**.
- **Kebijakan Lisensi Legal Opsi A:** Allowlist penyimpanan lokal hanya `CC0`, `Public Domain`, dan `CC BY` (selain NC/ND/SA); `Bronze OA`, `Closed`, tak dikenal, dan `CC BY-SA`/`NC`/`ND` tetap *link-out only* (`422`).
- **Kuota Biner Opsi A:** `25 MiB` (`26.214.400` byte)/file, `25` file aktif `USER_UPLOAD`, dan total `250 MiB` (`262.144.000` byte) per user.
- **Security Scanner Opsi A:** `pdf-lib@1.17.1` + inspeksi konten aktif di dalam `node:worker_threads` terisolasi (`SCANNER_MAX_CONCURRENCY = 2`, timeout keras `15.000 ms`, *fail-closed*).

---

## 2. Informasi Git

- **Cabang Aktif:** `phase/2.4a-document-acquisition-storage`
- **Commit Baseline:** `df4ad9900c45bd726bffea671109f5309493ac860e8f7fee2122030ac7c62319` (`phase/2.3-federated-search-ingestion`)
- **Format Objek Git:** `sha256` (terverifikasi melalui `git config extensions.objectformat`)
- **Remote Target:** `origin/phase/2.4a-document-acquisition-storage` (tanpa merge, tanpa force-push, tanpa branch `main`)
- **Commit Implementasi:** Dibuat langsung di atas cabang `phase/2.4a-document-acquisition-storage` dengan pesan `feat(phase-2.4a): implement document acquisition and storage` *(hash commit spesifik dicatat pada ringkasan serah terima pasca-commit agar histori Git tetap tunggal tanpa amend).*
- **Kebersihan Workspace:** Berkas laporan/audit pra-eksisting (`GITGUARDIAN_SECURITY_AUDIT.md`, `GIT_PHASE_COMMIT_REPORT.md`, `PHASE_2.4A_REPOSITORY_AUDIT_AND_TECHNICAL_DESIGN.md`, `PHASE_2.4A_FINAL_TECHNICAL_DESIGN.md`, `PHASE_2.4A_FINAL_TECHNICAL_DESIGN_v1.1.md`, `PHASE_2.4A_FINAL_TECHNICAL_DESIGN_v1.2.md`) dan `.env` tidak dimodifikasi maupun di-commit.

---

## 3. Daftar File Dibuat, Dimodifikasi & Dihapus

### A. File Dimodifikasi (12 File)
1. [`package.json`](file:///D:/Website/knowvia/package.json) — menambahkan dependency `pdf-lib` (`1.17.1`) dan script `"worker": "tsx src/jobs/worker.ts"`.
2. [`pnpm-lock.yaml`](file:///D:/Website/knowvia/pnpm-lock.yaml) — diperbarui untuk `pdf-lib@1.17.1`.
3. [`prisma/schema.prisma`](file:///D:/Website/knowvia/prisma/schema.prisma) — menambah 4 kolom nullable provenance/scan & `@@index([paperId, checksumSha256])` pada `PaperFile`.
4. [`src/lib/errors/app-error.ts`](file:///D:/Website/knowvia/src/lib/errors/app-error.ts) — menambah `QUOTA_EXCEEDED` (`422`) dan `LICENSE_NOT_PERMITTED` (`422`).
5. [`src/lib/logger.ts`](file:///D:/Website/knowvia/src/lib/logger.ts) — menambah Pino `redact` (`*.accessUrl`, `*.signedUrl`, `*.ephemeralDownloadUrl`, header auth/cookie, password/secret).
6. [`src/infrastructure/database/prisma.ts`](file:///D:/Website/knowvia/src/infrastructure/database/prisma.ts) — menambah `buildSingleConnectionDatabaseUrl()` dan `createReconcilerLockClient()` (`connection_limit=1`, `pool_timeout=5`).
7. [`src/infrastructure/database/locking.ts`](file:///D:/Website/knowvia/src/infrastructure/database/locking.ts) — menambah Level 0 `lockUserForQuota(tx, userId)`.
8. [`src/infrastructure/storage/storage.interface.ts`](file:///D:/Website/knowvia/src/infrastructure/storage/storage.interface.ts) — menambah `inspectObjectStatus`, `getObjectBuffer`, serta opsi header & ukuran pada upload/signed URL.
9. [`src/infrastructure/storage/s3-storage.adapter.ts`](file:///D:/Website/knowvia/src/infrastructure/storage/s3-storage.adapter.ts) — hardening `validateStorageKey`, `buildPaperFileStorageKey`, `sanitizeDownloadFilename`, bounded `uploadObject` (`ContentLength` & `ChecksumSHA256`), bounded `getObjectBuffer`, klasifikasi ketat `inspectObjectStatus`, idempoten `deleteObject`, dan presigned `GetObjectCommand` (`ResponseContentType`, `ResponseContentDisposition`, `ResponseCacheControl`).
10. [`src/infrastructure/queue/queues.ts`](file:///D:/Website/knowvia/src/infrastructure/queue/queues.ts) — memperluas `PAPER_INGESTION` job union (`SCAN_PAPER_FILE`, `ACQUIRE_EXTERNAL_PDF`, `CLEANUP_ORPHAN_OBJECT`, `RECONCILE_PENDING_SCANS`), dukungan `deduplication` pada `enqueueJob`, serta helper `isDeduplicatedJobInFlight`.
11. [`src/jobs/worker.ts`](file:///D:/Website/knowvia/src/jobs/worker.ts) — mengaitkan handler produksi `PAPER_INGESTION`, audit kegagalan scan terminal, dan satu BullMQ Job Scheduler (`registerReconcileJobScheduler`) saat startup worker.
12. [`src/lib/api/rate-limit.ts`](file:///D:/Website/knowvia/src/lib/api/rate-limit.ts) — menambah `enforceAuthenticatedMutationRateLimit()` dengan `failMode: "closed"`.

### B. File Dibuat (28 File)
- **Migrasi:**
  - `prisma/migrations/20261215120000_paper_file_acquisition_and_scanning/migration.sql`
- **Infrastruktur File & Scanner:**
  - `src/infrastructure/files/pdf-scanner-thread.mjs`
  - `src/infrastructure/files/pdf-structural-scanner.ts`
  - `src/infrastructure/files/ssrf-safe-pdf-fetcher.ts`
- **Domain & Layanan Berkas Riset:**
  - `src/lib/research/files/file-limits.ts`
  - `src/lib/research/files/pdf-ingress-validator.ts`
  - `src/lib/research/files/file-scanner.interface.ts`
  - `src/lib/research/files/legal-license-policy.ts`
  - `src/lib/research/files/audit-log.service.ts`
  - `src/lib/research/files/paper-file.repository.ts`
  - `src/lib/research/files/paper-file.service.ts`
- **Job Handlers:**
  - `src/jobs/handlers/reconcile-pending-scans.ts`
  - `src/jobs/handlers/paper-ingestion.handler.ts`
- **API Route Handlers:**
  - `src/app/api/v1/papers/[id]/files/route.ts`
  - `src/app/api/v1/papers/[id]/files/upload/route.ts`
  - `src/app/api/v1/papers/[id]/files/acquire/route.ts`
  - `src/app/api/v1/papers/[id]/files/[fileId]/route.ts`
  - `src/app/api/v1/papers/[id]/files/[fileId]/access/route.ts`
  - `src/app/api/v1/papers/[id]/files/[fileId]/rescan/route.ts`
  - `src/app/api/v1/admin/papers/[id]/route.ts`
- **Pengujian & Laporan:**
  - `tests/unit/pdf-ingress-validator.test.ts`
  - `tests/unit/legal-license-policy.test.ts`
  - `tests/unit/ssrf-safe-pdf-fetcher.test.ts`
  - `tests/unit/pdf-structural-scanner.test.ts`
  - `tests/unit/paper-file-service.test.ts`
  - `tests/integration/paper-files-db-storage.test.ts`
  - `tests/integration/paper-files-queue-reconciler.test.ts`
  - `tests/integration/scanner-load.test.ts`
  - `docs/reports/PHASE_2.4A_IMPLEMENTATION_REPORT.md`

### C. File Dihapus
- **Tidak ada** (`0` file dihapus).

---

## 4. Detail Migrasi Database

Migrasi [`20261215120000_paper_file_acquisition_and_scanning/migration.sql`](file:///D:/Website/knowvia/prisma/migrations/20261215120000_paper_file_acquisition_and_scanning/migration.sql) menerapkan perubahan aditif murni pada tabel `paper_files`:
- Menambahkan 4 kolom nullable: `source_provider` (`"PaperProvider"`), `source_url` (`TEXT`), `scanned_at` (`TIMESTAMPTZ`), dan `scan_error` (`TEXT`).
- Menambahkan indeks komposit: `paper_files_paper_id_checksum_sha256_idx` pada `(paper_id, checksum_sha256)`.
- Menambahkan *partial unique index* OA/PD: `paper_files_shared_checksum_uidx` (`WHERE access_type IN ('OPEN_ACCESS', 'PUBLIC_DOMAIN') AND scan_status <> 'REJECTED'`).
- Menambahkan *partial unique index* pribadi: `paper_files_user_checksum_uidx` (`WHERE access_type = 'USER_UPLOAD' AND uploaded_by IS NOT NULL AND scan_status <> 'REJECTED'`).
- Query *preflight* pada PostgreSQL 16 lokal menunjukkan `0` duplikasi (`0` baris awal pada `paper_files`), `prisma migrate deploy` & `prisma migrate status` lulus bersih, dan seluruh **3 data benih `papers`** beserta `paper_chunks` tetap utuh.

---

## 5. Endpoint API Phase 2.4A

| Endpoint | Method | Otorisasi & Rate Limit | Fungsi Utama |
|---|---|---|---|
| `/api/v1/papers/[id]/files` | `GET` | Opsional `auth()`, publik `60/menit` (`failMode: "open"`) | Menampilkan OA/PD `CLEAN` dan `USER_UPLOAD` milik viewer (termasuk `PENDING`/`REJECTED` milik sendiri) tanpa `storageKey`/`accessUrl`. |
| `/api/v1/papers/[id]/files/upload` | `POST` | `requireAuth()`, `10/jam` (`failMode: "closed"`) | Menerima PDF `<= 25 MiB`, wajib `rightsAttested === "true"`, validasi header/trailer/SHA-256, simpan ke `knowvia-uploads`, set `sourceProvider = null` & `sourceUrl = null`, kembalikan `202`. |
| `/api/v1/papers/[id]/files/acquire` | `POST` | `requireAuth()`, `15/jam` (`failMode: "closed"`) | Cek OA `CLEAN` (`200`) / `PENDING` (`202`), verifikasi allowlist lisensi via `Unpaywall`/`OpenAlex`, tolak `422 LICENSE_NOT_PERMITTED` + `fallbackUrl` jika tidak diizinkan, atau antrekan `ACQUIRE_EXTERNAL_PDF` (`202`). |
| `/api/v1/papers/[id]/files/[fileId]/access` | `GET` | `OPEN_ACCESS`/`PUBLIC_DOMAIN` publik; `USER_UPLOAD` wajib pemilik (`uploadedBy === viewerUserId`) atau DB-verified `ADMIN` + audit wajib; `60/menit` | Hanya mengizinkan `scanStatus === "CLEAN"` (`409` untuk `PENDING`/`REJECTED`; `403` jika `uploadedBy === null`). Menerbitkan signed URL TTL `120s` disertai header `Cache-Control: no-store, private`, `Pragma: no-cache`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`. |
| `/api/v1/papers/[id]/files/[fileId]` | `DELETE` | Pemilik/`ADMIN` (`USER_UPLOAD`) atau `EDITOR`/`ADMIN` (`OA`/`PD`), `20/jam` (`failMode: "closed"`) | Menghapus berkas & menjalankan siklus takedown 4 tahap dengan hapus S3 pasca-commit. |
| `/api/v1/papers/[id]/files/[fileId]/rescan` | `POST` | Pemilik (`USER_UPLOAD`) atau `EDITOR`/`ADMIN`, `10/jam` (`failMode: "closed"`) | Mengantrekan ulang berkas `PENDING` (`409` jika bukan `PENDING`), mereset counter `attempt=0`, deduplikasi aktif via `scan:{fileId}`. |
| `/api/v1/admin/papers/[id]` | `DELETE` | `withAdminGuard()` (DB-verified `ADMIN`), `30/jam` (`failMode: "closed"`) | Menghapus paper secara aman setelah memverifikasi nol referensi di `deep_dives`, `analysis_run_papers`, serta blok JSONB JSONPath, disusul cleanup S3 pasca-commit. |

---

## 6. Implementasi Penyimpanan & Keamanan

- **Bucket Privat `knowvia-uploads`:** Diverifikasi langsung terhadap container `knowvia-minio` (`pgsty/silo:RELEASE.2026-11-12T00-00-00Z`): akses HTTP langsung tanpa tanda tangan mendapat **`403 Forbidden`**.
- **Header Respons Presigned Aktual dari MinIO:** Uji `GET` langsung ke `accessUrl` membuktikan `knowvia-minio` memantulkan **`Content-Type: application/pdf`**, **`Content-Disposition: inline; filename="live-reader-check.pdf"; filename*=UTF-8''live-reader-check.pdf`**, dan **`Cache-Control: private, no-store, max-age=0`**.
- **SSRF Downloader Terpisah (`ssrf-safe-pdf-fetcher.ts`):** Memblokir HTTP, non-443 port, IP literal, domain `.local`/`.internal`/`.localhost`, kredensial URL, rentang IPv4/IPv6 privat/loopback/metadata/CGNAT (termasuk IPv4-mapped IPv6), mengunci IP publik ke `https.request` custom `lookup` (*anti-DNS rebinding*), membatasi redirect manual `<= 5` hop dengan revalidasi tiap hop, timeout `20s`, batas `25 MiB`, penolakan `401`/`403`/HTML, serta menjaga `ephemeralDownloadUrl` hanya di RAM.
- **Pemisahan Provenance URL:** Token/parameter sensitif pada URL unduhan hanya hidup di memori (`ephemeralDownloadUrl`) dan dilucuti oleh `sanitizeProvenanceUrl()` sebelum disimpan ke `PaperFile.sourceUrl` dan `AuditLog`. Pino logger mengonfigurasi `redact` otomatis untuk URL bertanda tangan, cookie, dan secret.

---

## 7. Implementasi Scanner & Keterbatasannya

- **Implementasi:** [`PdfStructuralScanner`](file:///D:/Website/knowvia/src/infrastructure/files/pdf-structural-scanner.ts) mengeksekusi [`pdf-scanner-thread.mjs`](file:///D:/Website/knowvia/src/infrastructure/files/pdf-scanner-thread.mjs) menggunakan `pdf-lib@1.17.1` (dibundle sebagai modul tunggal `pdf-lib/dist/pdf-lib.js` agar startup thread cepat pada Windows NTFS) di dalam `node:worker_threads` *one-shot* dengan transfer `Transferable` *zero-copy*, `resourceLimits` (`256 MB` old-gen / `64 MB` young-gen), timeout keras `15.000 ms` (`worker.terminate()`), serta `ScannerConcurrencySemaphore` (`SCANNER_MAX_CONCURRENCY = 2` default).
- **Cakupan Deteksi:** Menolak PDF kosong (`PDF_EMPTY`), terenkripsi (`PDF_ENCRYPTED`), korup/lazy-parse error (`PDF_MALFORMED`), kompleksitas berlebihan (`> 2.000` halaman, `> 100.000` indirect objects, kedalaman `> 64`), *FlateDecode / `/ObjStm` decompression bomb* (`> 64 MiB`), dan konten aktif (`/JS`, `/JavaScript`, `/Launch`, `/AA`, `/EmbeddedFile`, `/EmbeddedFiles`, `/XFA`, `/RichMedia`, `/SubmitForm`, `/ImportData`, `/GoToE`, `/GoToR`, serta `/OpenAction` action dictionary baik langsung maupun di dalam `/ObjStm`), sementara tetap mengizinkan `/OpenAction` berupa array destinasi halaman navigasi yang sah.
- **Keterbatasan Terdokumentasi:**
  1. Pemindai struktural MVP bukan antivirus biner lengkap terhadap eksploitasi rasterizer gambar/font klien; ekstensi ClamAV disiapkan melalui kontrak `FileScannerAdapter`.
  2. `SCANNER_MAX_CONCURRENCY` bersifat *process-local* untuk deployment tunggal proses worker; bila nantinya dijalankan multi-proses dengan parser native C/C++ / OCR pada Phase 2.4B, isolasi harus dinaikkan ke tingkat proses OS / kontainer terpisah.

---

## 8. Perilaku BullMQ & Reconciler

- **Antrean Tunggal:** Hanya menggunakan `QUEUE_NAMES.PAPER_INGESTION` (`concurrency: 5`, `attempts: 3`, exponential backoff `2000ms`, `removeOnComplete: { count: 100 }`, `removeOnFail: { count: 500 }`).
- **BullMQ `deduplication` (*Simple Mode* murni):** Menggunakan kunci `scan:{fileId}`, `acquire:{paperId}`, dan `cleanup:{sha256(key)}` tanpa custom `jobId` tetap serta tanpa opsi `keepLastIfActive: false`. Terverifikasi pada Redis nyata bahwa setelah job selesai (`completed`) maupun gagal permanen (`failed`) dan tetap berada dalam histori retensi Redis, `/rescan` maupun akuisisi ulang berhasil menjadwalkan job baru tanpa terblokir.
- **Job Scheduler Tunggal:** `registerReconcileJobScheduler()` memakai `queue.upsertJobScheduler("reconcile-pending-scans", { every: 300_000 }, ...)` dengan `attempts: 1`, tanpa `setInterval()` ganda.
- **Reconciler & Advisory Lock Aman (`reconcile-pending-scans.ts`):** Memakai guard lokal `reconciliationInFlight`, `createReconcilerLockClient()` (`connection_limit=1`) sehingga `pg_try_advisory_lock` dan `pg_advisory_unlock` berjalan pada **koneksi PostgreSQL fisik yang sama** di seluruh jalur (disertai `$disconnect()` pada `finally`), pagination *keyset* `(created_at ASC, id ASC)` (50/batch, maks 10 batch, anggaran `60s`), `FOR UPDATE SKIP LOCKED` + penghitungan retry terstruktur di `PaperFile.scanError` (`attempt=1..3`), serta klasifikasi S3 di mana **hanya `404 NOT_FOUND`** yang menandai `REJECTED (STORAGE_OBJECT_MISSING)`, sedangkan `503`/timeout membiarkan berkas tetap `PENDING` (*retryable*) dan penolakan keamanan (`ACTIVE_CONTENT_DETECTED:*`, dll.) tidak pernah di-retry otomatis.

---

## 9. Otorisasi & Kuota

- Akses `USER_UPLOAD` terkunci ketat pada pemilik (`uploadedBy !== null && uploadedBy === viewerUserId`) serta `ADMIN` dengan pencatatan wajib `PAPER_FILE_ADMIN_ACCESS`; berkas yatim dengan `uploadedBy = null` selalu gagal tertutup (`403 FORBIDDEN`).
- Unggahan langsung `USER_UPLOAD` wajib menyertakan `rightsAttested === "true"` (`400 VALIDATION_ERROR` bila tidak), selalu menyimpan `sourceProvider = null` dan `sourceUrl = null`, dan diserialisasi oleh protokol penguncian **Level 0 (`users`) → Level 1 (`papers`)** untuk menegakkan batas maksimal **25 MiB**, **25 file aktif**, dan total **250 MiB** lintas paper paralel, sementara berkas `REJECTED` dan `OPEN_ACCESS`/`PUBLIC_DOMAIN` tidak memakan kuota pengguna.

---

## 10. Perilaku `AuditLog` & Takedown 4 Tahap

- Memanfaatkan sepenuhnya model `audit_logs` tanpa tabel baru untuk mencatat atestasi hak unggah (`rightsAttested: true`, `attestationVersion: "v1"`, `attestedAt`), antrean upload/acquire/rescan, hasil scan, akses admin/pengguna, cleanup S3, kehabisan kuota rekonsiliasi, penghapusan paper, dan takedown.
- Siklus takedown 4 tahap (`ACCEPTED` → `ACCESS_BLOCKED` [`PAPER_FILE_TAKEDOWN_DELETED`] → `PHYSICALLY_DELETED` [`PAPER_FILE_STORAGE_CLEANED`] → `FULLY_COMPLETED`) teruji penuh pada kedua kondisi:
  1. Saat S3 delete langsung berhasil pasca-commit DB → `/access` langsung `404`, signed URL lama langsung mendapat `404` dari MinIO, dan `PaperChunk` ter-cascade hapus sementara **`EvidenceCitation.quote` & `pageNumber` tetap utuh (`paperChunkId = NULL`)**.
  2. Saat S3 delete gagal pasca-commit DB → API mengembalikan `200 { deleted: true, storageDeleted: false, takedownStage: "ACCESS_BLOCKED" }` (mengakui secara jujur bahwa signed URL yang telanjur terbit tetap berlaku hingga objek dihapus `CLEANUP_ORPHAN_OBJECT` atau TTL `<= 120s` kedaluwarsa), lalu worker cleanup menuntaskan penghapusan S3 dan mencatat `PAPER_FILE_STORAGE_CLEANED`.

---

## 11. Pengujian yang Dijalankan & Hasil Aktual

Seluruh perintah berikut dieksekusi langsung setelah pengeditan kode terakhir dan seluruhnya **LULUS (0 failed, 0 skipped)**:

| Pemeriksaan | Perintah Aktual | Hasil Aktual | Cakupan |
|---|---|---|---|
| **Prisma Validate** | `pnpm --dir D:\Website\knowvia db:validate` | **PASS** | Skema Prisma valid |
| **Prisma Migrate Deploy & Status** | `pnpm --dir D:\Website\knowvia db:migrate:deploy` & `db:migrate:status` | **PASS** (`3 migrations`, `Database schema is up to date!`) | Migrasi `20261215120000_paper_file_acquisition_and_scanning` diterapkan ke PostgreSQL 16 |
| **TypeScript Check** | `pnpm --dir D:\Website\knowvia typecheck` (`tsc --noEmit`) | **PASS** (`0 errors`) | Strict typecheck seluruh proyek & test |
| **ESLint** | `pnpm --dir D:\Website\knowvia lint` (`eslint .`) | **PASS** (`0 errors`, `0 warnings`) | Seluruh `src/` dan `tests/` |
| **Unit Tests** | `pnpm --dir D:\Website\knowvia test` (`vitest run`) | **PASS** (**32/32 file, 177/177 test**, `109.19s`) | Termasuk 5 suite baru Phase 2.4A (`pdf-ingress-validator`, `legal-license-policy`, `ssrf-safe-pdf-fetcher`, `pdf-structural-scanner`, `paper-file-service`) + seluruh regresi Phase 1–2.3.1 |
| **Integration & Load Tests** | `pnpm --dir D:\Website\knowvia test:integration` | **PASS** (**5/5 file, 17/17 test**, `44.46s`) | PostgreSQL 16, Redis 7, MinIO nyata, termasuk `paper-files-db-storage` (3), `paper-files-queue-reconciler` (2), `scanner-load` (1), `paper-identity-repository.pg` (7), `paper-ingestion-search.pg` (4) |
| **Production Build** | `pnpm --dir D:\Website\knowvia build` (`next build`) | **PASS** (`12/12` static pages + seluruh 7 rute API Phase 2.4A) | Tanpa error kompilasi maupun bundling `worker_threads`/Prisma |
| **Playwright E2E Regression** | `$env:KNOWVIA_E2E_SEED_FIXTURE="1"; $env:KNOWVIA_E2E_MOCK_PROVIDERS="1"; pnpm --dir D:\Website\knowvia test:e2e -- --workers=1` | **PASS** (**30/30 skenario Chromium**, `55.5s`) | `explore-deep-dive` (7), `frontend-foundation` (18), `research-library` (1), `theme` (4). Memakai `--workers=1` untuk stabilitas eksekusi di Windows. |
| **Seed Integrity Check** | `docker exec knowvia-postgres psql -U knowvia -d knowvia ...` | **PASS** (`paper_count = 3`, `paper_file_count = 0`) | 3 paper benih utuh; seluruh rekaman uji bersih terhapus |

---

## 12. Pengukuran Uji Performa Scanner (`scanner-load.test.ts`)

Diukur secara nyata pada eksekusi [`tests/integration/scanner-load.test.ts`](file:///D:/Website/knowvia/tests/integration/scanner-load.test.ts) terhadap `PdfStructuralScanner` dengan 10 pekerjaan serentak campuran (PDF bersih 25–80 halaman, *decompression bomb* 70 MiB > batas `64 MiB`, dan worker macet simulasi timeout `15.000 ms`):

| Metrik Uji Beban | Ambang Batas `v1.2` | Pengukuran Aktual | Status |
|---|---|---|---|
| **Konkurensi Scanner Aktif Maksimum** | `<= 2` (`SCANNER_MAX_CONCURRENCY = 2`) | **`2`** | **PASS** |
| **RSS Baseline Proses** | — | **`72 MiB`** | — |
| **Peak RSS Selama Beban** | `< 1.228 MiB` (`1,2 GB`) | **`241 MiB`** | **PASS** |
| **RSS Pasca-Beban (+1.5s drain/GC)** | Pulih mendekati baseline (`< 1,2 GB`) | **`71 MiB`** | **PASS** |
| **Waktu Terminasi Worker Macet** | `15.000 ms ± 1.000 ms` | **`15.023 ms`** | **PASS** |
| **Event Loop Lag Induk (p95)** | `< 250 ms` | **`36,11 ms`** | **PASS** |
| **Hasil `CLEAN` Palsu (Bom / Timeout)** | `0` | **`0`** (`bomb -> REJECTED`, `timeout -> INDETERMINATE`) | **PASS** |

---

## 13. Keterbatasan yang Diketahui & Isu Tersisa

1. **Cakupan Non-Antivirus Struktural MVP:** Sesuai Keputusan Opsi A, pemindai struktural `pdf-lib` tidak menggantikan antivirus biner penuh; adapter ClamAV opsional dicadangkan lewat `FileScannerAdapter`.
2. **Semafor Lokal Proses Tunggal:** `ScannerConcurrencySemaphore` membatasi worker dalam satu proses Node (`src/jobs/worker.ts`), bukan batas terdistribusi lintas banyak replika worker.
3. **Eskalasi Isolasi di Phase 2.4B:** Apabila Phase 2.4B menambahkan parser PDF native C/C++ atau binary OCR (Poppler/Tesseract), isolasi harus ditingkatkan dari `worker_threads` ke proses OS / kontainer terpisah.
4. **Pengujian Route Handler HTTP End-to-End via Playwright:** API route Phase 2.4A telah diverifikasi kompilasinya via `next build` dan seluruh logika service/storage/queue/authz-nya telah diuji penuh via unit test & integration test PostgreSQL/Redis/MinIO; antarmuka UI upload/reader PDF dan uji klik browser atas tombol upload baru masuk pada scope Phase 2.4B/selanjutnya.

---

## 14. Konfirmasi Batas Scope Phase 2.4A

Dikonfirmasi bahwa implementasi **strictly terbatas pada Phase 2.4A** dan **tidak** mengimplementasikan cakupan Phase 2.4B maupun fase berikutnya:
- Tidak ada OCR.
- Tidak ada ekstraksi teks penuh PDF (`DOCUMENT_EXTRACTION` worker tetap skeleton).
- Tidak ada pembuatan `PaperChunk` produksi maupun `embedding` pgvector.
- Tidak ada pencarian semantik penuh, analisis AI, atau integrasi LLM nyata.
- Tidak ada komponen UI PDF Reader, UI Workspace Upload, maupun Collection Sharing UI.
- Tidak ada tabel database baru, nilai enum `FileScanStatus` baru, antrean BullMQ baru, maupun microservice tambahan.

---

## 15. Perintah Reproduksi Verifikasi

```powershell
# 1. Validasi & migrasi database
pnpm --dir D:\Website\knowvia db:validate
pnpm --dir D:\Website\knowvia db:migrate:status
pnpm --dir D:\Website\knowvia db:generate

# 2. TypeScript, ESLint, dan Unit Tests
pnpm --dir D:\Website\knowvia typecheck
pnpm --dir D:\Website\knowvia lint
pnpm --dir D:\Website\knowvia test

# 3. Live Integration & Scanner Load Tests (membutuhkan container Postgres, Redis, MinIO aktif)
pnpm --dir D:\Website\knowvia test:integration

# 4. Production Build & Playwright E2E Regression (Windows 1 worker)
pnpm --dir D:\Website\knowvia build
$env:KNOWVIA_E2E_SEED_FIXTURE="1"
$env:KNOWVIA_E2E_MOCK_PROVIDERS="1"
pnpm --dir D:\Website\knowvia test:e2e -- --workers=1
```
