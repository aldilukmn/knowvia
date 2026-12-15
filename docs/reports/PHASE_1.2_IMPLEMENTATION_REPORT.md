# Laporan Implementasi Phase 1.2 — Docker Compose & Infrastruktur Lokal Knowvia
## *A pathway to knowledge*

**Tanggal:** 2026-12-14  
**Direktori Proyek:** `D:\Website\knowvia`  
**Acuan Teknis:** [TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md](../architecture/TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md)  
**Panduan Terkait:** [LOCAL_DEVELOPMENT.md](../infrastructure/LOCAL_DEVELOPMENT.md)

---

## 1. Ringkasan Eksekutif

Implementasi **Phase 1.2 (Docker Compose & Local Infrastructure)** untuk proyek **Knowvia** telah selesai disiapkan pada lapisan konfigurasi, validasi environment, pengujian unit, serta dokumentasi operasional dalam batas scope yang ditetapkan (tanpa Prisma schema/migrasi, worker BullMQ, Auth.js, maupun endpoint API).

- **Validasi Statis & Kode:** **`PASS`** — Struktur `docker-compose.yml`, skrip SQL `pgvector`, kelengkapan `.env.example`, modul validasi Zod (`src/config/env.ts`), `typecheck`, `lint`, seluruh 10 unit test Vitest (`env.test.ts` + `foundation.test.ts`), dan `next build` semuanya lulus dengan exit code `0`.
- **Verifikasi Runtime Container:** **`BLOCKED`** — Binary `docker` CLI dan aplikasi Docker Desktop belum terpasang pada mesin lokal Windows saat audit dan eksekusi berlangsung, sehingga seluruh pengujian startup container, healthcheck live, ekstensi runtime `pgvector`, Redis `PING`, serta persistensi volume MinIO ditandai `BLOCKED` hingga Docker Desktop tersedia.

---

## 2. Audit Environment

| Komponen / Port | Hasil Observasi Aktual | Status |
|---|---|---|
| **OS & Arsitektur** | Windows (`win32 x64`) | `PASS` |
| **Node.js & pnpm** | `v24.16.0` · `pnpm 12.18.0` | `PASS` |
| **Docker CLI (`Get-Command docker`)** | Tidak ditemukan di `PATH` (`DOCKER_IN_PATH=False`) | **`BLOCKED`** |
| **Docker Desktop (`Docker Desktop.exe`)** | Tidak terpasang pada path standar (`DOCKER_DESKTOP_EXE=False`) | **`BLOCKED`** |
| **PostgreSQL CLI (`psql`)** | Tidak terdeteksi di `PATH` | `BLOCKED` (akan diakses via `docker compose exec` setelah Docker aktif) |
| **File `.env` Lokal** | Belum ada (`ENV_EXISTS=False`), aman dari overwrite | `PASS` |
| **Ketersediaan Port `5432, 6379, 9000, 9001`** | Seluruh 4 port dalam kondisi bebas (`IN_USE=False`) | `PASS` |
| **`.gitignore` & `package.json`** | Sudah melindungi `.env*`; `zod@3.25.76` sudah terpasang | `PASS` |

---

## 3. File yang Dibuat (`Created`)

1. [docker-compose.yml](file:///d:/Website/knowvia/docker-compose.yml) — Konfigurasi 4 service infrastruktur lokal (`postgres`, `redis`, `minio`, `minio-init`).
2. [docker/postgres/init/01-extensions.sql](file:///d:/Website/knowvia/docker/postgres/init/01-extensions.sql) — Inisialisasi idempoten `CREATE EXTENSION IF NOT EXISTS vector;`.
3. [.env.example](file:///d:/Website/knowvia/.env.example) — Templat variabel environment lokal (App, PostgreSQL, Redis, MinIO/S3, Auth.js, AI Engine, Research Providers).
4. [src/config/env.ts](file:///d:/Website/knowvia/src/config/env.ts) — Validasi environment terpusat menggunakan Zod dengan isolasi ketat variabel client vs server.
5. [tests/unit/env.test.ts](file:///d:/Website/knowvia/tests/unit/env.test.ts) — 5 unit test validasi `.env.example`, parsing boolean string, penolakan nilai tidak valid, non-leakage secret error, dan proteksi bundle browser.
6. [docs/infrastructure/LOCAL_DEVELOPMENT.md](file:///d:/Website/knowvia/docs/infrastructure/LOCAL_DEVELOPMENT.md) — Panduan lengkap operasional infrastruktur lokal berbahasa Indonesia (15 bagian).
7. [docs/reports/PHASE_1.2_IMPLEMENTATION_REPORT.md](file:///d:/Website/knowvia/docs/reports/PHASE_1.2_IMPLEMENTATION_REPORT.md) — Laporan implementasi ini.

---

## 4. File yang Diubah (`Modified`)

1. [.gitignore](file:///d:/Website/knowvia/.gitignore) — Menambahkan pola `.env.*.local` dan pengecualian eksplisit `!.env.example` di bagian `# Environment`.
2. [package.json](file:///d:/Website/knowvia/package.json) — Menambahkan script pembantu `infra:up`, `infra:down`, `infra:ps`, dan `infra:logs` tanpa mengubah script lama maupun daftar dependency.
3. [docs/README.md](file:///d:/Website/knowvia/docs/README.md) — Menambahkan entri `docs/infrastructure/LOCAL_DEVELOPMENT.md` dan `docs/reports/PHASE_1.2_IMPLEMENTATION_REPORT.md` ke tabel indeks serta pohon folder.

*(Tidak ada file yang dihapus pada Phase 1.2.)*

---

## 5. Arsitektur Docker Compose

`docker-compose.yml` (`name: knowvia`) mendefinisikan satu bridge network lokal (`knowvia_local`) dan tiga named volumes persisten (`knowvia_postgres_data`, `knowvia_redis_data`, `knowvia_minio_data`):

| Service | Image | Container Name | Port Host (`127.0.0.1`) | Restart Policy | Healthcheck / Dependency |
|---|---|---|---|---|---|
| `postgres` | `pgvector/pgvector:pg16` | `knowvia-postgres` | `5432` | `unless-stopped` | `pg_isready -U ${POSTGRES_USER} -d ${POSTGRES_DB}` |
| `redis` | `redis:7-alpine` | `knowvia-redis` | `6379` | `unless-stopped` | `redis-cli ping` |
| `minio` | `minio/minio:latest` | `knowvia-minio` | `9000`, `9001` | `unless-stopped` | `curl -f http://localhost:9000/minio/health/ready` |
| `minio-init` | `minio/mc:latest` | `knowvia-minio-init` | — | `"no"` | `depends_on: minio (service_healthy)` |

---

## 6. Konfigurasi PostgreSQL (`pgvector`)

- Menggunakan image resmi **`pgvector/pgvector:pg16`** dengan nama database default `knowvia` serta kredensial dari `${POSTGRES_USER}` / `${POSTGRES_PASSWORD}`.
- Skrip [01-extensions.sql](file:///d:/Website/knowvia/docker/postgres/init/01-extensions.sql) di-mount read-only ke `/docker-entrypoint-initdb.d:ro` dan hanya menjalankan `CREATE EXTENSION IF NOT EXISTS vector;`.
- Port `5432` hanya diikat ke `127.0.0.1`, data disimpan pada volume `knowvia_postgres_data`, dan tidak ada tabel aplikasi/Prisma yang dibuat pada fase ini.

---

## 7. Konfigurasi Redis

- Menggunakan image **`redis:7-alpine`** dengan penyimpanan persisten pada `knowvia_redis_data` (`/data`).
- Dijalankan dengan argumen `redis-server --appendonly yes --maxmemory-policy noeviction`:
  - `--appendonly yes` menjaga ketahanan data job/antrean saat restart.
  - `--maxmemory-policy noeviction` mencegah penghapusan key job atau lock BullMQ ketika memori mendekati batas.
- Port `6379` diikat khusus ke `127.0.0.1`.

---

## 8. Konfigurasi MinIO & Inisialisasi Bucket

- Container `minio` menjalankan `server /data --console-address ":9001"` dengan port S3 API `127.0.0.1:9000` dan console `127.0.0.1:9001`, serta volume `knowvia_minio_data`.
- Container one-shot `minio-init` berjalan setelah `minio` berstatus `service_healthy`, menggunakan `set -eu` dan bersifat **idempoten** (`mc mb --ignore-existing`):
  - **`knowvia-uploads`** (`S3_BUCKET_UPLOADS`): dipaksa privat penuh (`mc anonymous set none`) untuk melindungi PDF penelitian.
  - **`knowvia-media`** (`S3_BUCKET_MEDIA`): dikonfigurasi read-only publik (`mc anonymous set download`) khusus untuk aset media/cover editorial.

---

## 9. Variabel Environment (`.env.example`)

Seluruh kelompok konfigurasi pada `TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md` tercantum di [.env.example](file:///d:/Website/knowvia/.env.example) dengan label jelas bahwa nilai bawaan hanya untuk pengembangan lokal:

- **Application:** `NODE_ENV`, `NEXT_PUBLIC_APP_URL`, `DEFAULT_LOCALE`, `LOG_LEVEL`.
- **PostgreSQL:** `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_PORT`, `DATABASE_URL`.
- **Redis:** `REDIS_PORT`, `REDIS_URL`.
- **MinIO / S3:** `MINIO_API_PORT`, `MINIO_CONSOLE_PORT`, `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET_UPLOADS`, `S3_BUCKET_MEDIA`, `S3_FORCE_PATH_STYLE`.
- **Auth.js Placeholders:** `AUTH_SECRET`, `AUTH_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`.
- **AI Placeholders:** `AI_PROVIDER` (`mock`), `AI_MODEL_DEFAULT` (`mock-research-v1`), `AI_EMBEDDING_DIM` (`1536`), `AI_PROMPT_VERSION` (`v1.0.0`).
- **Research Providers:** `OPENALEX_MAILTO`, `CROSSREF_MAILTO`, `UNPAYWALL_EMAIL`, `SEMANTIC_SCHOLAR_API_KEY`, `PUBMED_API_KEY`.

---

## 10. Implementasi Validasi Zod (`src/config/env.ts`)

Modul [src/config/env.ts](file:///d:/Website/knowvia/src/config/env.ts) memanfaatkan paket `zod@3.25.76` yang sudah ada (tanpa dependency tambahan) dengan desain:

1. **Pemisahan Schema Client vs Server:** `clientEnvSchema` hanya memuat `NEXT_PUBLIC_APP_URL`, sedangkan `serverEnvSchema` memuat seluruh konfigurasi rahasia backend.
2. **Proteksi Bundle Browser:** `getClientEnv()` hanya membaca `process.env.NEXT_PUBLIC_APP_URL` secara eksplisit; `getServerEnv()` bersifat *lazy* dan langsung melempar `Error("Security violation...")` apabila dievaluasi ketika `typeof window !== "undefined"`.
3. **Validasi Ketat & Aman:**
   - Validasi protokol URL (`postgresql://`/`postgres://`, `redis://`/`rediss://`, `http://`/`https://`), rentang port `1–65535`, panjang minimum `AUTH_SECRET` (>= 32 karakter) dan `S3_SECRET_ACCESS_KEY` (>= 8 karakter), serta kunci dimensi embedding `AI_EMBEDDING_DIM === 1536`.
   - Helper `booleanStringSchema` memastikan `"false"` / `"0"` diparsing menjadi `false` (menghindari jebakan `Boolean("false") === true`).
   - `.refine()` memastikan `S3_BUCKET_UPLOADS !== S3_BUCKET_MEDIA` dan pasangan `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` konsisten.
   - Pesan error hanya menampilkan path field dan pesan aturan tanpa mencetak nilai rahasia.

---

## 11. Pertimbangan Keamanan

- **Binding Localhost:** Semua port container (`5432`, `6379`, `9000`, `9001`) diikat ke `127.0.0.1` sehingga tidak terbuka ke jaringan luar/LAN.
- **Proteksi Dokumen Unggahan:** Bucket `knowvia-uploads` dikunci `none` (privat); tidak pernah diekspos secara anonim.
- **Isolasi Rahasia Server:** Tidak ada kredensial database, MinIO root key, maupun `AUTH_SECRET` yang memakai awalan `NEXT_PUBLIC_`. `.env` tetap dikecualikan lewat `.gitignore`.
- **Tanpa Kredensial Produksi di Repo:** `.env.example` hanya berisi placeholder khusus local development.

---

## 12. Perintah Verifikasi & Hasil Aktual

| Jenis Pemeriksaan | Perintah | Hasil Aktual | Status |
|---|---|---|---|
| **Static YAML & Compose Parity Check** | Validasi Node.js via `js-yaml@4.3.3` | `COMPOSE_STATIC_OK services=postgres,redis,minio,minio-init vars_checked=11` (exit `0`) | **`PASS`** |
| **TypeScript Strict** | `pnpm --dir "D:\Website\knowvia" typecheck` | `tsc --noEmit` exit `0` (0 error) | **`PASS`** |
| **ESLint** | `pnpm --dir "D:\Website\knowvia" lint` | `eslint .` exit `0` (0 error / warning) | **`PASS`** |
| **Vitest Unit Tests** | `pnpm --dir "D:\Website\knowvia" test` | **2 file, 10/10 test lulus** (`env.test.ts` 5/5 + `foundation.test.ts` 5/5), exit `0` | **`PASS`** |
| **Production Build (Phase 1.1 Intact)** | `pnpm --dir "D:\Website\knowvia" build` | `next build` exit `0` (SSG `/id` & `/en`, Middleware `51.3 kB`) | **`PASS`** |
| **Docker Compose CLI Config** | `docker compose config` | `docker` tidak tersedia di host | **`BLOCKED`** |
| **Container Startup & Healthcheck** | `docker compose up -d` & `docker compose ps` | `docker` tidak tersedia di host | **`BLOCKED`** |
| **PostgreSQL `pgvector` Runtime** | `psql ... SELECT extname FROM pg_extension` | Menunggu container Postgres berjalan | **`BLOCKED`** |
| **Redis `PING` Runtime** | `docker compose exec redis redis-cli PING` | Menunggu container Redis berjalan | **`BLOCKED`** |
| **MinIO Bucket & Persistensi Restart** | Akses console, cek 2 bucket & restart test | Menunggu container MinIO berjalan | **`BLOCKED`** |

---

## 13. Status Runtime

- **Container Startup:** `BLOCKED` (Docker Desktop belum terpasang di mesin lokal).
- **Service Health:** `BLOCKED` (konfigurasi healthcheck sudah terdefinisi untuk `postgres`, `redis`, dan `minio`, belum dieksekusi di daemon Docker).
- **Functional & Persistence Verification:** `BLOCKED` (eksekusi riil menunggu instalasi/aktivasi Docker Desktop).

---

## 14. Known Issues

1. **Docker Desktop Belum Tersedia di Host Lokal:** Satu-satunya blocker verifikasi runtime container pada mesin Windows saat ini adalah belum terpasangnya Docker Desktop (`docker` CLI belum ada di `PATH`). Tidak ada masalah pada konfigurasi statis itu sendiri.
2. **Peringatan Non-Blocking Vitest & `.npmrc`:** Sama seperti Phase 1.1, `vitest` mencetak advisory CommonJS pada `vitest.config.ts` dan `pnpm` mencatat peringatan izin baca `.npmrc` profil sistem, tanpa memengaruhi kelulusan exit code `0`.

---

## 15. Deviasi dari Technical Implementation Plan v1.1.2

1. **Penamaan Bucket & User Lokal Konsisten dengan Nama Produk Knowvia:** Pada blueprint awal `TECHNICAL_IMPLEMENTATION_PLAN.md` (v1.0) sempat disebut contoh nilai lama `research_platform` / `research-uploads` / `research-media`. Karena direktori dan identitas proyek sudah diseragamkan ke `knowvia`, Phase 1.2 memakai `POSTGRES_DB=knowvia`, `POSTGRES_USER=knowvia`, `S3_BUCKET_UPLOADS=knowvia-uploads`, dan `S3_BUCKET_MEDIA=knowvia-media` sesuai arahan resmi Phase 1.2.
2. **Script Tambahan di `package.json`:** Menambahkan 4 shortcut `infra:up`, `infra:down`, `infra:ps`, dan `infra:logs` sebagai utilitas developer opsional tanpa mengubah script yang ada.
3. **Skop Penuh Terjaga:** Tidak ada penambahan dependency, Prisma schema, migrasi, Worker BullMQ, Auth.js, maupun endpoint API.

---

## 16. Status Akhir

### **FINAL STATUS: STATIC FOUNDATION `PASS` · RUNTIME CONTAINER VERIFICATION `BLOCKED`**

Seluruh artefak Phase 1.2 telah selesai dibuat, tervalidasi statis, aman secara isolasi rahasia, dan kompatibel penuh dengan codebase Phase 1.1.

**Checklist Definition of Done:**
- [x] `docker-compose.yml` diimplementasikan (`postgres`, `redis`, `minio`, `minio-init`) — **`PASS`**
- [x] Konfigurasi PostgreSQL 16 + `pgvector` (`01-extensions.sql`) siap — **`PASS`**
- [x] Konfigurasi Redis 7 (`appendonly yes`, `noeviction`) siap — **`PASS`**
- [x] Konfigurasi MinIO & inisialisasi idempoten dua bucket (`knowvia-uploads` privat, `knowvia-media` public-read) siap — **`PASS`**
- [x] `.env.example` lengkap & `.gitignore` melindungi `.env*` — **`PASS`**
- [x] `src/config/env.ts` dengan Zod dan isolasi rahasia server/client siap — **`PASS`**
- [x] Dokumentasi pengembangan lokal ([LOCAL_DEVELOPMENT.md](../infrastructure/LOCAL_DEVELOPMENT.md)) lengkap — **`PASS`**
- [x] Validasi statis & regresi Phase 1.1 (`typecheck`, `lint`, `test` 10/10, `build`) lulus — **`PASS`**
- [ ] Verifikasi runtime Docker (`docker compose config`, `up -d`, `pgvector`, Redis `PING`, MinIO buckets, restart persistence) — **`BLOCKED`** *(menunggu pemasangan/aktivasi Docker Desktop di Windows sebelum atau bersamaan dengan Phase 1.3).*
