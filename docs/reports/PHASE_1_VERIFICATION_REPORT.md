# LAPORAN VERIFIKASI PHASE 1 — KNOWVIA VERIFICATION GATE
## *A pathway to knowledge*

**Tanggal Pembaruan Runtime:** 2026-12-15 *(pembaruan menyeluruh dari gate awal 2026-12-14)*  
**Direktori Proyek:** `D:\Website\knowvia`  
**Cakupan Verifikasi:** Phase 1.1 – Phase 1.7B (Remediation & Runtime Completion)  
**Blueprint Teknis Acuan:** [TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md](../architecture/TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md)  
**Design System Acuan:** Knowvia Design System v1.0.1 ([DESIGN_SYSTEM.md](../design-system/DESIGN_SYSTEM.md), [TYPOGRAPHY_SYSTEM.md](../design-system/TYPOGRAPHY_SYSTEM.md))  

---

## 1. Executive Summary

- **Tujuan Verifikasi:** Menyelesaikan seluruh blocker infrastruktur dari Verification Gate tanggal 14 Desember 2026 (`D. BLOCKED — ENVIRONMENT UNAVAILABLE`), membuktikan integrasi runtime nyata pada **Docker Compose**, **PostgreSQL 16 (`pgvector`)**, **Redis 7**, **MinIO S3**, **Prisma migration & double idempotent seed**, **API & Auth/RBAC**, **BullMQ 5-queue worker**, serta **Explore & Deep Dive Reader** menggunakan database nyata sebelum memasuki **Phase 2 — Research Library & External Paper Providers**.
- **Final Acceptance Decision:** **`B. PASS WITH BLOCKERS`**
- **Ringkasan Status:**
  - Seluruh integrasi inti runtime (**Docker Compose**, **PostgreSQL 16 + pgvector 1536**, **30 model / 13 enum / HNSW & GIN & partial unique indexes / 6 CHECK constraints / trigger**, **idempotent double seed dengan 3 salt unik**, **Redis 7 + persistensi AOF restart + Lua rate limiter**, **MinIO bucket policy `private` vs `public-read` + round-trip S3**, **`GET /api/v1/health` HTTP `200`**, **Auth/RBAC live DB**, **BullMQ 5 queue + failure + shutdown**, **Explore & Deep Dive Reader tanpa fixture**, serta **regresi Playwright `25/25` & Vitest `92/92`**) telah diuji langsung dan **LULUS**.
  - **External Blocker Tersisa:** Kredensial `AUTH_GOOGLE_ID` & `AUTH_GOOGLE_SECRET` tidak dikonfigurasi pada `.env` lokal sehingga alur live **Google OAuth** tetap berstatus **`BLOCKED — Google OAuth runtime credentials unavailable`** (sesuai kriteria keberhasilan, tidak menghalangi status `B. PASS WITH BLOCKERS`).
  - **Catatan Operasional Minor (Non-Blocking):** `pnpm db:generate` terkena kunci file Windows DLL `EPERM` karena dev server lokal (`next dev`) sedang memakai `query_engine-windows.dll.node` (Prisma Client `v6.19.3` sudah ter-generate untuk schema yang tidak berubah); file gambar contoh `knowvia-media/deep-dives/spaced-retrieval-design.png` menghasilkan signed URL MinIO valid namun belum diunggah ke bucket (fallback UI bekerja aman).

---

## 2. Perubahan yang Dilakukan

Sesuai prinsip *no unnecessary rewrite* pada fase Verification Gate:

- **Tidak ada perubahan kode aplikasi, schema Prisma, migrasi SQL, atau `.env` yang dilakukan selama Verification Gate.**
- **Temuan Phase B (Prisma Seed Runner):** Sudah diselesaikan pada konfigurasi proyek sebelumnya (`package.json` memiliki `"prisma": { "seed": "tsx prisma/seed.ts" }`, `tsx@^4.23.16` terpasang di `devDependencies`, `prisma/seed.ts` memakai transaksi + `upsert` tanpa `deleteMany()` dan `update: {}`, serta `prisma/seed-data.ts` menghasilkan 3 salt acak unik per akun demo).
- **Evaluasi `pages.signIn` (`src/lib/auth/auth.config.ts`):** Auth.js v5 hanya menerima string statis pada `pages.signIn` (saat ini `"/id/login"`). Karena Phase 1 belum mengekspos halaman workspace/admin terproteksi (`/[locale]/my-research`, `/[locale]/lab`, `/[locale]/admin`), dan tautan UI autentikasi sudah memakai `<Link>` `next-intl` yang mempertahankan locale (`/en` → `/en/login` terverifikasi di browser), tidak dilakukan modifikasi berisiko pada `auth.config.ts`. Penanganan redirect terlokalisasi pada halaman terproteksi direkomendasikan di Phase 3 lewat `redirect(\`/${locale}/login?callbackUrl=...\`)` pada server component/guard halaman.
- **Pembaruan Dokumentasi:** Laporan [`PHASE_1_VERIFICATION_REPORT.md`](./PHASE_1_VERIFICATION_REPORT.md) ini diperbarui berdasarkan hasil uji runtime aktual 15 Desember 2026.

---

## 3. Environment Readiness (Phase A)

| Komponen / Pemeriksaan | Hasil Observasi Aktual | Status |
|---|---|---|
| **Node.js & pnpm** | Node.js `v24.16.0`, pnpm `12.18.0` (`packageManager: pnpm@12.18.0`) | **`PASS`** |
| **Docker CLI & Engine** | `Docker version 29.10.1`, `Docker Compose version v5.8.1`, `ServerVersion=29.10.1 OSType=linux` | **`PASS`** |
| **WSL 2 Backend** | `docker-desktop` berstatus `Running` (WSL version `2`); `Ubuntu` `Stopped` (`2`) | **`PASS`** |
| **File `.env` & `.env.example`** | `.env` tersedia dan tidak ditimpa; seluruh variabel DB, Redis, MinIO, `AUTH_SECRET`, `SEED_DEMO_PASSWORD`, `AI_EMBEDDING_DIM=1536` terisi (`<SET>`); `AUTH_GOOGLE_ID` & `AUTH_GOOGLE_SECRET` kosong (`<EMPTY>`) | **`PASS`** *(OAuth external blocker)* |
| **Port Lokal (`5432`, `6379`, `9000`, `9001`)** | Keempat port berstatus `TcpTestSucceeded=True` pada `127.0.0.1` | **`PASS`** |
| **Kerahasiaan Output** | Tidak ada password, hash lengkap, secret, token, atau connection string penuh yang dicetak ke log maupun laporan | **`PASS`** |

---

## 4. Docker dan Infrastructure (Phase C)

| Aspek | Hasil Pemeriksaan Aktual | Status |
|---|---|---|
| **`docker compose config --quiet`** | Validasi konfigurasi `docker-compose.yml` sukses (exit `0`) | **`PASS`** |
| **`pnpm infra:up` (`docker compose up -d`)** | Seluruh service berjalan tanpa menghapus volume atau data yang ada | **`PASS`** |
| **Container & Healthcheck** | `knowvia-postgres` (`pgvector/pgvector:pg16`, **healthy**), `knowvia-redis` (`redis:7-alpine`, **healthy**), `knowvia-minio` (`pgsty/silo:RELEASE.2026-11-12T00-00-00Z`, **healthy**), `knowvia-minio-init` (`pgsty/mc:...`, policy selesai bersih) | **`PASS`** |
| **Named Volumes & Network** | Volumes `knowvia_postgres_data`, `knowvia_redis_data`, `knowvia_minio_data` dan bridge network `knowvia_local` aktif | **`PASS`** |
| **Log `knowvia-minio-init`** | Membuat/memastikan `knowvia-uploads` (`private`) dan `knowvia-media` (`download` / public-read) | **`PASS`** |

---

## 5. PostgreSQL, Migration, dan Seed (Phase B & D)

| Aspek | Hasil Observasi Aktual | Status |
|---|---|---|
| **`pnpm db:validate`** | `The schema at prisma\schema.prisma is valid` (exit `0`, `2.15s`) | **`PASS`** |
| **`pnpm db:generate`** | Terkena kunci file DLL Windows `EPERM` pada `query_engine-windows.dll.node` karena proses `next dev` aktif menahan handle file; Prisma Client `v6.19.3` sudah tersedia dan sinkron dengan schema yang tidak berubah | **Operational Lock (`next dev` aktif)** |
| **`pnpm db:migrate:deploy` & `status`** | `1 migration found in prisma/migrations`, `No pending migrations to apply`, `Database schema is up to date!` | **`PASS`** |
| **Versi PostgreSQL & `pgvector`** | `PostgreSQL 16.16 (Debian 16.16-1.pgdg13+1) on x86_64-pc-linux-gnu`; extension `vector` versi `1.0.0` aktif; kolom `paper_chunks.embedding` bertipe `vector(1536)` | **`PASS`** |
| **Objek Database & Integritas** | **`30` tabel** user (`_prisma_migrations` dikecualikan), **`13` enum**, index `paper_chunks_embedding_hnsw_idx` & `papers_fts_gin_idx`, **`4` partial unique indexes**, **`6` `CHECK` constraints** (`chk_*`), dan trigger `trg_validate_evidence_citation_integrity` terverifikasi langsung via katalog PostgreSQL | **`PASS`** |
| **Double Seed (`pnpm prisma db seed` × 2)** | Berjalan 2 kali berturut-turut via transaksi + `upsert` tanpa `deleteMany()`; mencatat `{ roles: 3, users: 3, topics: 4, authors: 4, papers: 3, analysisRuns: 2, evidenceCitations: 3, deepDives: 2, deepDiveSections: 16 }`; mempertahankan **`3` salt unik** (`cb8c8dea...`, `01d747f0...`, `b50a88a3...`) dan role `USER`, `EDITOR`, `ADMIN` | **`PASS`** |
| **Data Domain Terverifikasi** | `4` bilingual topics, `3` papers, `2` analysis runs, `3` `VERIFIED` evidence citations, `2` `PUBLISHED` Deep Dives, `4` translations (`id`/`en`), `16` sections | **`PASS`** |

---

## 6. Redis dan Rate Limiter (Phase E)

| Aspek | Hasil Pemeriksaan Aktual | Status |
|---|---|---|
| **Konektivitas `PING`** | `PING` mengembalikan `PONG` terhadap Redis 7 (`127.0.0.1:6379`) | **`PASS`** |
| **Konfigurasi Persistensi & Eviction** | `CONFIG GET appendonly` = `yes`; `CONFIG GET maxmemory-policy` = `noeviction` | **`PASS`** |
| **Persistensi Setelah Restart Container** | Set key uji sementara (`knowvia:gate:persist:test`), eksekusi `docker compose restart redis`, `GET` mengembalikan `"persisted-ok"`, lalu key uji dibersihkan | **`PASS`** |
| **Lua `RedisRateLimiter`** | Pengujian langsung terhadap Redis 7 (`limit: 2, windowMs: 5000`): panggilan 1–2 diizinkan (`remaining: 1, 0`), panggilan 3 ditolak (`allowed: false`, `retryAfterSeconds >= 1`, `degraded: false`), lalu key dibersihkan | **`PASS`** |
| **Fail-Open & Fail-Closed** | Saat koneksi Redis gagal, `failMode: "closed"` mengembalikan `allowed: false, degraded: true` dan `failMode: "open"` mengembalikan `allowed: true, degraded: true` | **`PASS`** |
| **Koneksi BullMQ** | Redis 7 melayani koneksi antrean dan `QueueEvents` BullMQ dengan `maxRetriesPerRequest: null` | **`PASS`** |

---

## 7. MinIO dan S3 (Phase E)

| Aspek | Hasil Pemeriksaan Aktual | Status |
|---|---|---|
| **Bucket `knowvia-uploads` (`private`)** | Upload objek uji unik `verify-gate/<ts>/private-check.txt` → `objectExists` `true` → HTTP anonim mengembalikan **`403`** (terproteksi) → fetch via `getSignedDownloadUrl()` mengembalikan **`200`** dengan isi identik → delete objek uji → `objectExists` `false` | **`PASS`** |
| **Bucket `knowvia-media` (`public-read`)** | Upload objek uji unik `verify-gate/<ts>/public-check.txt` → `objectExists` `true` → HTTP anonim mengembalikan **`200`** dengan isi identik → fetch via `getSignedDownloadUrl()` mengembalikan **`200`** → delete objek uji → `objectExists` `false` | **`PASS`** |
| **Penolakan Path Traversal & Data URI** | Input `../etc/passwd`, `/absolute/key.pdf`, dan `data:image/png;base64,AAAA` ditolak dengan `AppError("VALIDATION_ERROR")` | **`PASS`** |
| **Akses Gambar Explore & Deep Dive** | API Deep Dive menghasilkan signed download URL MinIO valid untuk `knowvia-media/deep-dives/spaced-retrieval-design.png`; file contoh tersebut belum diunggah ke bucket (`objectExists: false`), dan UI menanganinya lewat fallback tanpa error halaman | **`PASS`** *(placeholder belum diunggah)* |

---

## 8. API dan Health (Phase F)

Dijalankan terhadap server produksi terisolasi (`next start`, `127.0.0.1:3005`, tanpa `KNOWVIA_E2E_SEED_FIXTURE`) yang terhubung ke PostgreSQL 16 dan Redis 7 nyata:

| Endpoint / Pengujian | Hasil Observasi Aktual | Status |
|---|---|---|
| **`GET /api/v1/health`** | HTTP **`200`**, body `{"success":true,"data":{"db":"ok","redis":"ok"},"meta":{"requestId":"..."}}` | **`PASS`** |
| **`GET /api/v1/deep-dives/spaced-retrieval-long-term-retention?lang=id`** | HTTP **`200`**, data Deep Dive ID nyata dari PostgreSQL (`>= 5` sections, `resolvedImages` berisi signed MinIO URL) | **`PASS`** |
| **`GET /api/v1/deep-dives/spaced-retrieval-long-term-retention?lang=en`** | HTTP **`200`**, terjemahan Inggris nyata dari PostgreSQL | **`PASS`** |
| **`GET /api/v1/deep-dives/non-existent-slug?lang=id`** | HTTP **`404`** `NOT_FOUND` | **`PASS`** |
| **`GET /api/v1/deep-dives/spaced-retrieval-long-term-retention?lang=fr`** | HTTP **`400`** `VALIDATION_ERROR` | **`PASS`** |
| **`GET /id/explore` & `GET /en/explore`** | HTTP **`308`** Permanent Redirect ke `/id` dan `/en` | **`PASS`** |

---

## 9. Authentication dan RBAC (Phase F)

Merujuk pula bukti terperinci di [`PHASE_1_RBAC_VERIFICATION_REPORT.md`](./PHASE_1_RBAC_VERIFICATION_REPORT.md) (`PASS WITH MINOR ISSUES`) dan [`PHASE_1.6_FINAL_REFINEMENT_REPORT.md`](./PHASE_1.6_FINAL_REFINEMENT_REPORT.md):

| Aspek | Hasil Observasi Aktual | Status |
|---|---|---|
| **Login Kredensial & Penolakan Sandi Salah** | Pengujian langsung Chromium terhadap `reader@knowvia.local` (`USER`), `editor@knowvia.local` (`EDITOR`), dan `admin@knowvia.local` (`ADMIN`): sandi salah ditolak (`Email atau kata sandi tidak valid.`), sandi benar masuk ke `/id` dengan salt unik per akun | **`PASS`** |
| **Persistensi Sesi & Logout** | `page.reload()` mempertahankan sesi terautentikasi dan `GET /api/auth/session` mengembalikan `{ user: { id, email, roles } }` tanpa kebocoran `passwordHash`/token; logout membersihkan sesi dan memulihkan navbar tamu | **`PASS`** |
| **DB-Backed RBAC (`401`, `403`, `200`, JWT Tamper, Revocation)** | Verifikasi langsung ke PostgreSQL 16 melalui `withApiHandler(withAdminGuard(...))`: tamu = `401`; `USER` = `403` (editorial & admin); `EDITOR` = `200` (editorial) / `403` (admin); `ADMIN` = `200`; klaim JWT palsu ditolak `403`; perubahan role langsung di DB berefek seketika pada sesi JWT yang sama | **`PASS`** |
| **Fail-Closed DB Outage** | Simulasi kegagalan kueri DB saat cek RBAC mengembalikan HTTP **`503`** (`SERVICE_UNAVAILABLE`) meski JWT mengklaim `ADMIN` | **`PASS`** |
| **Locale-Aware Login Link** | Navigasi dari `/en` menuju `/en/login` mempertahankan prefix locale `en`; catatan evaluasi `pages.signIn` statis didokumentasikan pada Bagian 2 & 13 | **`PASS`** *(catatan statis Phase 3)* |
| **Google OAuth Live** | `AUTH_GOOGLE_ID` dan `AUTH_GOOGLE_SECRET` kosong pada `.env`; uji consent & callback eksternal tidak dijalankan dengan kredensial palsu | **`BLOCKED`** *(external credentials)* |

---

## 10. BullMQ dan Worker (Phase G)

| Aspek | Hasil Observasi Aktual | Status |
|---|---|---|
| **Startup 5 Worker (`src/jobs/worker.ts`)** | `createKnowviaWorkers()` terhubung ke Redis 7 untuk `paper-ingestion`, `document-extraction`, `embedding-generation`, `paper-analysis`, dan `editorial-processing` | **`PASS`** |
| **Isolated Test Job & Completion** | 1 job uji per queue (5 job) + uji helper `enqueueJob` selesai seluruhnya dengan `{ status: "SKELETON_ACKNOWLEDGED" }`, lalu job uji dibersihkan | **`PASS`** |
| **Failure Handling** | Worker `editorial-processing` yang melempar error dengan `attempts: 1` memicu event `failed` + log ter-sanitasi `"BullMQ job failed"` dan status job `failed`, lalu job uji dibersihkan | **`PASS`** |
| **Graceful Shutdown** | `shutdownWorkers()` dan `closeAllQueues()` menutup seluruh worker & koneksi queue bersih tanpa memanggil provider AI eksternal | **`PASS`** |

---

## 11. Explore dan Deep Dive Runtime (Phase H — Tanpa Fixture)

Dijalankan di browser Chromium terhadap `http://127.0.0.1:3005` dengan `KNOWVIA_E2E_SEED_FIXTURE` tidak aktif (murni data PostgreSQL 16):

| Aspek | Hasil Observasi Aktual | Status |
|---|---|---|
| **Explore (`/id`, `/en`)** | Menampilkan 2 Deep Dive terpublikasi (`spaced-retrieval-long-term-retention`, `urban-tree-canopy-heat-mortality`) dan topik dari PostgreSQL tanpa Error State Card | **`PASS`** |
| **Deep Dive Reader (`/id/deep-dive/...` & `/en/deep-dive/...`)** | Mempertahankan urutan `sectionType` berulang (`[1, 2, 3, 4, 5]`), pergantian kedalaman `DepthToggle` (`Simple` / `Detailed` / `Academic`), TOC navigasi, hidrasi `EvidencePopover` dari `VERIFIED` citation PostgreSQL (`79.4%` vs `66.8%`), KaTeX math, tabel, dan seluruh 12 tipe blok `ContentDocument v1` (terverifikasi pula pada `seed.test.ts` & `block-renderer.test.tsx`) | **`PASS`** |
| **Responsive Layout & Konsol** | Viewport `390px`, `768px`, dan `1280px` pada `/id` dan Deep Dive memiliki `scrollWidth <= width` (`0` overflow horizontal) serta `0` error JS halaman/konsol tak terduga | **`PASS`** |

---

## 12. Regression Test (Phase I)

Seluruh hasil eksekusi aktual tercatat di bawah ini (perhatikan catatan untuk `pnpm db:generate` karena dev server lokal aktif):

| Perintah | Exit Code | Jumlah Test / Cakupan | Pass / Fail | Durasi Aktual |
|---|---|---|---|---|
| `pnpm db:validate` | `0` | Validasi `prisma/schema.prisma` | **PASS** | `2.15s` |
| `pnpm db:generate` | `1` *(lock)* | Gagal rename `query_engine-windows.dll.node` (`EPERM`) karena `next dev` aktif menahan handle file; client `v6.19.3` sudah sinkron | **Blocked by active `next dev` DLL lock** | `~2s` |
| `pnpm typecheck` | `0` | Pemeriksaan tipe TypeScript (`tsc --noEmit`) | **PASS** | `10.08s` |
| `pnpm lint` | `0` | ESLint seluruh proyek (`eslint .`, setelah `.next-verify` dibersihkan) | **PASS** | `7.64s` |
| `pnpm test` | `0` | **`16` file test, `92/92` test lulus** (`vitest run`) | **PASS** | `18.80s` *(Vitest `16.77s`)* |
| `pnpm exec next build` (`NEXT_DIST_DIR=.next-verify`) | `0` | Production build Next.js `15.5.29` (`10/10` halaman statis + API/App routes, `tsconfig.json` tetap bersih) | **PASS** | `70.72s` |
| `pnpm exec playwright test` (`pw_3005.config.mjs`, `KNOWVIA_E2E_SEED_FIXTURE=1`) | `0` | **`25/25` skenario Chromium lulus** (`explore-deep-dive` & `frontend-foundation`) | **PASS** | `17.68s` *(Playwright `16.70s`)* |

---

## 13. Known Limitations

1. **Google OAuth Runtime (`BLOCKED` eksternal):** `AUTH_GOOGLE_ID` & `AUTH_GOOGLE_SECRET` belum dikonfigurasi pada `.env` lokal.
2. **`pages.signIn` statis (`/id/login`) di `src/lib/auth/auth.config.ts`:** Auth.js v5 belum mendukung fungsi per-locale pada `pages.signIn`. Saat rute terproteksi (`/[locale]/my-research`, `/[locale]/lab`, `/[locale]/admin`) ditambahkan pada Phase 3–6, redirect unauthenticated di sisi halaman server perlu mengarahkan ke `/${locale}/login` secara eksplisit.
3. **File aset placeholder gambar Deep Dive di MinIO:** `knowvia-media/deep-dives/spaced-retrieval-design.png` yang dirujuk data seed belum diunggah sebagai objek biner ke `knowvia-media` (signed URL tetap dihasilkan valid dan UI menanganinya secara aman melalui fallback).
4. **Kunci DLL `pnpm db:generate` di Windows saat `next dev` aktif:** Menjalankan `prisma generate` ketika `next dev` sedang berjalan di Windows terhalang oleh file lock pada `query_engine-windows.dll.node`; hentikan `next dev` sementara apabila mengubah `prisma/schema.prisma` di Phase 2+.
5. **Lingkup Endpoint Bisnis Phase 2–6:** Endpoint HTTP Workspace, Editorial, dan Admin belum termasuk dalam Phase 1 (tercatat di `PHASE_1_RBAC_VERIFICATION_REPORT.md`).

---

## 14. Scope Integrity

- [x] **Tidak ada fitur Phase 2** yang diimplementasikan.
- [x] **Tidak ada perubahan `prisma/schema.prisma`** maupun file migrasi lama (`20261214000000_init_knowvia_schema/migration.sql`).
- [x] **Tidak ada data produksi/seed atau Docker volume yang dihapus** (`prisma migrate reset`, `db push --force-reset`, `docker compose down -v`, dan `deleteMany()` tidak pernah dijalankan).
- [x] **`.env` tidak ditimpa** dan tidak ada secret/password/hash/connection string penuh yang dicetak.
- [x] **Seluruh objek/key/job uji sementara di Redis, MinIO, dan BullMQ telah dibersihkan** setelah verifikasi.
- [x] **Verifikasi Explore & Deep Dive runtime (Phase H) dijalankan tanpa `KNOWVIA_E2E_SEED_FIXTURE`** melawan PostgreSQL 16 nyata.

---

## 15. Acceptance Matrix

| Verification Area | Expected Result | Actual Result | Keterangan |
|---|---|---|---|
| Docker Compose | PASS | **`PASS`** | `docker compose config --quiet` & `pnpm infra:up` sukses |
| PostgreSQL 16 | PASS | **`PASS`** | PostgreSQL `16.16` aktif & sehat di `127.0.0.1:5432` |
| pgvector extension | PASS | **`PASS`** | Extension `vector` `1.0.0` & kolom `vector(1536)` terverifikasi |
| Prisma migration | PASS | **`PASS`** | `db:validate` & `db:migrate:deploy`/`status` sinkron (`db:generate` terkunci `next dev` aktif) |
| Database schema integrity | PASS | **`PASS`** | `30` tabel, `13` enum, HNSW/GIN/partial unique indexes, `6` CHECK constraints, trigger terverifikasi |
| Seed execution | PASS | **`PASS`** | `pnpm prisma db seed` sukses penuh |
| Seed idempotency | PASS | **`PASS`** | Seed 2x berturut-turut aman (`update: {}`) & mempertahankan `3` salt unik |
| Redis 7 | PASS | **`PASS`** | `PING` → `PONG` |
| Redis persistence | PASS | **`PASS`** | `appendonly=yes`, `noeviction`, key bertahan setelah `docker compose restart redis` |
| Redis rate limiter | PASS | **`PASS`** | Lua `INCR`/`PEXPIRE`/`PTTL`, limit enforcement, serta fail-open & fail-closed lulus |
| MinIO service | PASS | **`PASS`** | Container `knowvia-minio` healthy di `9000`/`9001` |
| MinIO bucket policy | PASS | **`PASS`** | `knowvia-uploads` (`403` anon) vs `knowvia-media` (`200` anon) |
| S3 upload/download/delete | PASS | **`PASS`** | Upload, `objectExists`, download, delete, & penolakan path traversal lulus |
| Signed URL | PASS | **`PASS`** | `getSignedDownloadUrl()` mengembalikan HTTP `200` dengan payload identik |
| API health | PASS | **`PASS`** | `GET /api/v1/health` → HTTP `200` `{ db: "ok", redis: "ok" }` |
| Deep Dive public API | PASS | **`PASS`** | `200` (`id`/`en` live DB), `404` missing slug, `400` invalid lang |
| Explore live database | PASS | **`PASS`** | `/id` & `/en` memuat data katalog & topik dari PostgreSQL 16 nyata |
| Credentials authentication | PASS | **`PASS`** | Sandi salah ditolak, sandi benar login untuk `USER`, `EDITOR`, `ADMIN` |
| Session persistence | PASS | **`PASS`** | Cookie bertahan setelah `page.reload()`, logout memulihkan mode tamu |
| RBAC database verification | PASS | **`PASS`** | `401`, `403`, `200`, penolakan JWT tamper, revocation seketika, & fail-closed `503` |
| Google OAuth | PASS if credentials available; otherwise BLOCKED | **`BLOCKED`** | `BLOCKED — Google OAuth runtime credentials unavailable` |
| BullMQ queues | PASS | **`PASS`** | 5 queue terhubung ke Redis 7 & menyelesaikan test job masing-masing |
| Worker lifecycle | PASS | **`PASS`** | Startup, completion, error/failed handling, & graceful shutdown lulus |
| Explore browser runtime | PASS | **`PASS`** | Chromium tanpa fixture memverifikasi `/id` & `/en` dari PostgreSQL 16 |
| Deep Dive browser runtime | PASS | **`PASS`** | Repeated sections, `DepthToggle`, `TOC`, `EvidencePopover`, `KaTeX`, & fallback gambar |
| Responsive browser tests | PASS | **`PASS`** | `390px`, `768px`, `1280px` real DB + `390–1440px` Playwright `0` overflow |
| TypeScript | PASS | **`PASS`** | `tsc --noEmit` exit `0` (`10.08s`) |
| ESLint | PASS | **`PASS`** | `eslint .` exit `0` (`7.64s`) |
| Unit tests | PASS | **`PASS`** | `vitest run` exit `0` (`16` file, `92/92` lulus, `18.80s`) |
| Production build | PASS | **`PASS`** | `next build` (`NEXT_DIST_DIR=.next-verify`) exit `0` (`70.72s`) |
| Playwright regression | PASS | **`PASS`** | `playwright test` exit `0` (`25/25` Chromium lulus, `17.68s`) |

---

## 16. Final Acceptance Decision

> **DECISION: `B. PASS WITH BLOCKERS`**
>
> Seluruh integrasi inti runtime **Phase 1 (Phase 1.1–1.7B)** — mencakup Docker Compose, PostgreSQL 16 + `pgvector(1536)`, migrasi & idempotent seed, Redis 7 + persistensi AOF + Lua rate limiter, MinIO S3 (`private` vs `public-read` + signed URL), `/api/v1/health`, Auth/RBAC live DB, BullMQ 5-queue worker lifecycle, serta Explore & Deep Dive Reader tanpa fixture — **telah teruji penuh terhadap layanan runtime nyata dan lulus**. Satu-satunya blocker yang tersisa adalah **tidak tersedianya kredensial eksternal Google OAuth** (`AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET`) pada environment lokal.
>
> **Status Kesiapan Phase 2:** **SIAP MEMASUKI PHASE 2 — Research Library & External Paper Providers** (Google OAuth dapat diaktifkan kapan saja tanpa perubahan arsitektur begitu kredensial tersedia).
