# Laporan Implementasi Phase 1.5 — Core Infrastructure, Locking Helpers & API Foundation Knowvia
## *A pathway to knowledge*

**Tanggal:** 2026-12-14  
**Direktori Proyek:** `D:\Website\knowvia`  
**Acuan Teknis:** [TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md](../architecture/TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md)

---

## 1. Ringkasan Eksekutif

Implementasi **Phase 1.5 (Core Infrastructure, Locking Helpers & API Foundation)** pada proyek **Knowvia** telah selesai dibangun secara terstruktur di `src/infrastructure/`, `src/lib/`, `src/jobs/`, dan `src/app/api/v1/health/` mengikuti arsitektur Modular Monolith v1.1.2 tanpa melampaui batasan scope Phase 1.6+.

- **Komponen yang Berhasil Dibangun (A–K):** Prisma Client singleton server-only (`prisma.ts`), repository `pgvector(1536)`, Redis client & atomic fixed-window rate limiter (Lua), adapter S3/MinIO, BullMQ queue skeleton (5 queue) + worker entrypoint terpisah (`src/jobs/worker.ts`), kontrak `AIProvider` + `MockAIProvider` deterministik, `AppError` + `withApiHandler` + envelope respons v1, endpoint `GET /api/v1/health`, protokol global locking (`lockPapersInOrder`, `lockDeepDive`, `lockDeepDiveTranslation`), exact citation integrity helper (`jsonb_path_exists()`), serta helper upsert concurrency-safe `reading_history` dan `bookmarks`.
- **Status Keseluruhan:** **`PASS WITH BLOCKERS`** — seluruh validasi statis, TypeScript strict, ESLint, `next build`, serta **39 unit test di 9 suite Vitest** lulus penuh (`PASS`), sementara verifikasi runtime terhadap instance live PostgreSQL 16, Redis 7, dan MinIO tetap berstatus **`BLOCKED`** karena Docker Desktop belum terpasang pada mesin lokal Windows.

---

## 2. Audit Pra-Implementasi

Sebelum implementasi dimulai:
1. **Struktur & Artefak Phase 1.1–1.4:** `D:\Website\knowvia` telah memiliki `next@15.5.29`, `react@19.3.1`, `zod@3.25.76`, `pino@10.4.0`, `@prisma/client@6.19.3`, `src/config/env.ts`, `src/lib/logger.ts`, `src/infrastructure/database/prisma.ts`, serta `prisma/schema.prisma` (30 model, 13 enum) dan `src/lib/content/`.
2. **Penyesuaian Dependency:** Blueprint v1.1.2 mensyaratkan Redis + BullMQ dan S3-compatible object storage yang belum terpasang pada `package.json`, sehingga 4 paket resmi ditambahkan: `ioredis@6.1.1`, `bullmq@6.7.14`, `@aws-sdk/client-s3@3.1189.0`, dan `@aws-sdk/s3-request-presigner@3.1189.0`.
3. **Audit Environment Lokal:** `DOCKER_IN_PATH=False`, `.env` belum dibuat (`ENV_EXISTS=False`), dan port `5432`, `6379`, `9000`, `9001` tidak aktif — mengonfirmasi bahwa layanan runtime belum tersedia.

---

## 3. Daftar File

### File Baru (`Created`)

| File | Alasan & Peran |
|---|---|
| [src/lib/errors/app-error.ts](../../src/lib/errors/app-error.ts) | Definisi `AppError` & kode error standar v1.1.2 dengan mapping status HTTP |
| [src/infrastructure/database/pgvector.repository.ts](../../src/infrastructure/database/pgvector.repository.ts) | Repository `pgvector(1536)` dengan parameterized raw SQL & validasi dimensi |
| [src/infrastructure/database/locking.ts](../../src/infrastructure/database/locking.ts) | Helper Global Lock Ordering (`lockPapersInOrder`, `lockDeepDive`, `lockDeepDiveTranslation`) |
| [src/infrastructure/database/citation-integrity.ts](../../src/infrastructure/database/citation-integrity.ts) | Pengecekan eksak blok sitasi pada 3 kolom JSONB via `jsonb_path_exists()` |
| [src/infrastructure/database/workspace-upsert.ts](../../src/infrastructure/database/workspace-upsert.ts) | Upsert `reading_history` & `bookmarks` memakai partial unique indexes + aturan XOR |
| [src/infrastructure/cache/redis.ts](../../src/infrastructure/cache/redis.ts) | Lazy singleton `ioredis`, parser URL aman tanpa bocor password ke log, & `checkRedisHealth` |
| [src/infrastructure/cache/rate-limiter.ts](../../src/infrastructure/cache/rate-limiter.ts) | `RedisRateLimiter` atomik berbasis Lua script dengan strategi eksplisit `failMode: "closed" \| "open"` |
| [src/infrastructure/storage/storage.interface.ts](../../src/infrastructure/storage/storage.interface.ts) | Kontrak abstrak `ObjectStorageAdapter` (`uploads` & `media`) |
| [src/infrastructure/storage/s3-storage.adapter.ts](../../src/infrastructure/storage/s3-storage.adapter.ts) | Adapter S3/MinIO (`uploadObject`, `deleteObject`, `objectExists`, `getSignedDownloadUrl`) |
| [src/infrastructure/queue/queues.ts](../../src/infrastructure/queue/queues.ts) | Konfigurasi terpusat 5 queue BullMQ, `getQueue`, `enqueueJob`, & `closeAllQueues` |
| [src/jobs/worker.ts](../../src/jobs/worker.ts) | Entrypoint worker BullMQ terpisah dari proses Next.js beserta graceful shutdown `SIGINT`/`SIGTERM` |
| [src/infrastructure/ai/ai-provider.interface.ts](../../src/infrastructure/ai/ai-provider.interface.ts) | Kontrak `AIProvider` (`generate`, `embed`) sesuai blueprint |
| [src/infrastructure/ai/mock-ai.provider.ts](../../src/infrastructure/ai/mock-ai.provider.ts) | Implementasi deterministik `MockAIProvider` (embedding 1536-dim ternormalisasi & ringkasan berbasis `contextChunks`) |
| [src/infrastructure/ai/index.ts](../../src/infrastructure/ai/index.ts) | Barrel & factory `getAIProvider()` |
| [src/lib/api/response.ts](../../src/lib/api/response.ts) | Helper envelope standar `apiSuccess` & `apiError` |
| [src/lib/api/with-api-handler.ts](../../src/lib/api/with-api-handler.ts) | Wrapper Route Handler Next.js 15 dengan `requestId`, child Pino logger, `ZodError`, & `AppError` |
| [src/lib/api/health.ts](../../src/lib/api/health.ts) | Logika probe read-only PostgreSQL & Redis (`checkSystemHealth`, `handleHealthRequest`) |
| [src/app/api/v1/health/route.ts](../../src/app/api/v1/health/route.ts) | Endpoint publik `GET /api/v1/health` (`force-dynamic`) |
| [tests/unit/database-helpers.test.ts](../../tests/unit/database-helpers.test.ts) | Unit test Prisma singleton, `pgvector`, `lockPapersInOrder`, citation JSONB, & workspace upserts |
| [tests/unit/redis-rate-limiter.test.ts](../../tests/unit/redis-rate-limiter.test.ts) | Unit test parsing/sanitasi Redis URL & atomic rate limiter (`closed`/`open`) |
| [tests/unit/storage-queue-ai.test.ts](../../tests/unit/storage-queue-ai.test.ts) | Unit test S3StorageAdapter, konfigurasi 5 queue + worker shutdown, & MockAIProvider |
| [tests/unit/api-health.test.ts](../../tests/unit/api-health.test.ts) | Unit test `withApiHandler` & endpoint `/api/v1/health` (`200` vs `503`) |
| [docs/reports/PHASE_1.5_IMPLEMENTATION_REPORT.md](./PHASE_1.5_IMPLEMENTATION_REPORT.md) | Laporan implementasi Phase 1.5 ini |

### File Diubah (`Modified`)

| File | Perubahan & Alasan |
|---|---|
| [package.json](../../package.json) | Penambahan `ioredis`, `bullmq`, `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner` |
| [pnpm-lock.yaml](../../pnpm-lock.yaml) & [pnpm-workspace.yaml](../../pnpm-workspace.yaml) | Sinkronisasi lockfile dan build script opsional `msgpackr-extract` |
| [next.config.ts](../../next.config.ts) | Menambahkan `"ioredis"` dan `"bullmq"` ke `serverExternalPackages` |
| [src/infrastructure/database/prisma.ts](../../src/infrastructure/database/prisma.ts) | Menyempurnakan singleton Phase 1.3 dengan event logging aman, `checkPrismaHealth`, `disconnectPrisma`, dan helper test |
| [docs/README.md](../README.md) | Menambahkan tautan `PHASE_1.5_IMPLEMENTATION_REPORT.md` ke indeks dokumentasi |

---

## 4. Detail Implementasi Komponen (A–K)

- **A. Prisma Singleton ([prisma.ts](../../src/infrastructure/database/prisma.ts)):** Memakai `globalThis.__knowviaPrisma` untuk HMR safety, mengambil `DATABASE_URL` via `getServerEnv()` (terisolasi dari browser), mengarahkan event `warn`/`error` Prisma ke logger Pino, dan menyediakan hook test `setPrismaClientForTests` / `resetPrismaClientForTests`.
- **B. Repository pgvector ([pgvector.repository.ts](../../src/infrastructure/database/pgvector.repository.ts)):** Mengunci dimensi `1536`, menolak vektor kosong/panjang salah/`NaN`/`Infinity`, serta menjalankan parameterized `Prisma.sql` `UPDATE` dan cosine similarity (`1 - (embedding <=> vector)`) dengan filter opsional `paperId`, batas `limit` (`1..100`), dan dukungan transaction client `tx`.
- **C. Redis Client & Rate Limiter ([redis.ts](../../src/infrastructure/cache/redis.ts), [rate-limiter.ts](../../src/infrastructure/cache/rate-limiter.ts)):** Lazy singleton `ioredis`, sanitasi URI pada pesan error, dan `RedisRateLimiter` berbasis Lua script atomik (`INCR` + `PEXPIRE` + `PTTL`) mengembalikan `{ allowed, limit, remaining, resetAt, retryAfterSeconds, degraded }` dengan strategi `failMode: "closed" | "open"`.
- **D. S3 / MinIO Adapter ([storage.interface.ts](../../src/infrastructure/storage/storage.interface.ts), [s3-storage.adapter.ts](../../src/infrastructure/storage/s3-storage.adapter.ts)):** Memisahkan kontrak dari `S3StorageAdapter`, mendukung upload, delete, cek keberadaan (`HeadObject`), dan signed URL (default TTL 300s), menolak path traversal (`..`) serta `data:` URI.
- **E. BullMQ Queue Skeleton & Worker ([queues.ts](../../src/infrastructure/queue/queues.ts), [worker.ts](../../src/jobs/worker.ts)):** Mendefinisikan 5 queue (`paper-ingestion`, `document-extraction`, `embedding-generation`, `paper-analysis`, `editorial-processing`) beserta concurrency dan exponential backoff blueprint, memisahkan producer dari worker process, dan menangani `SIGINT`/`SIGTERM`.
- **F. `AIProvider` & `MockAIProvider` ([ai-provider.interface.ts](../../src/infrastructure/ai/ai-provider.interface.ts), [mock-ai.provider.ts](../../src/infrastructure/ai/mock-ai.provider.ts)):** Implementasi deterministik 1536-dim ternormalisasi via hashing SHA-256 (`embed`) dan generasi ringkasan bilingual yang hanya mengutip `contextChunks` yang tersedia.
- **G. API Foundation ([app-error.ts](../../src/lib/errors/app-error.ts), [response.ts](../../src/lib/api/response.ts), [with-api-handler.ts](../../src/lib/api/with-api-handler.ts)):** Membungkus Route Handler Next.js 15 dengan `requestId` (`x-request-id`), child logger Pino, konversi `ZodError` (`400`) & `AppError`, serta penyembunyian internal stack trace (`500`).
- **H. Health Endpoint ([health.ts](../../src/lib/api/health.ts), [route.ts](../../src/app/api/v1/health/route.ts)):** Pemeriksaan read-only PostgreSQL (`SELECT 1`) dan Redis (`PING`) -> HTTP `200 { success: true, data: { db: "ok", redis: "ok" } }` saat sehat atau HTTP `503 SERVICE_UNAVAILABLE` bila salah satu gagal.
- **I. Global Lock Ordering ([locking.ts](../../src/infrastructure/database/locking.ts)):** `lockPapersInOrder(tx, paperIds)` mendeduplikasi dan mengurutkan UUID menaik sebelum `ORDER BY id ASC FOR UPDATE` (Level 1), ditambah `lockDeepDive` (Level 2) dan `lockDeepDiveTranslation` (Level 3).
- **J. Citation Integrity Helper ([citation-integrity.ts](../../src/infrastructure/database/citation-integrity.ts)):** Query `jsonb_path_exists()` eksak terhadap `simple_content`, `detailed_content`, dan `academic_content`.
- **K. Upsert Workspace ([workspace-upsert.ts](../../src/infrastructure/database/workspace-upsert.ts)):** Validasi XOR (`paperId` vs `deepDiveId`) dan parameterized `$queryRaw`/`$executeRaw` dengan `ON CONFLICT ... WHERE ... DO UPDATE` (`reading_history`) atau `DO NOTHING` (`bookmarks`).

---

## 5. Arsitektur dan Integrasi

- **Web Request Flow:** `Route Handler` → `withApiHandler` (`requestId`, `logger.child`) → handler/infra → `apiSuccess` / `apiError`.
- **Database Transaction Flow:** `tx` masuk ke `lockPapersInOrder` (Level 1) → `lockDeepDive` (Level 2) → `lockDeepDiveTranslation` (Level 3) → `isPaperReferencedInDeepDives` / `PgVectorRepository` / `workspace-upsert`.
- **Background Job Flow:** API producer memanggil `enqueueJob()` via `queues.ts` ke Redis → proses terpisah `src/jobs/worker.ts` memproses antrean secara asinkron dengan graceful shutdown.
- **AI & Storage Abstraction:** Bisnis hanya bergantung pada interface `AIProvider` dan `ObjectStorageAdapter`, sehingga transisi ke LLM real dan AWS S3/R2 nanti hanya mengubah env/adapter.

---

## 6. Hasil Pengujian

| Pemeriksaan | Perintah | Hasil Aktual | Status |
|---|---|---|---|
| **Prisma Validate** | `pnpm --dir "D:\Website\knowvia" db:validate` | `The schema at prisma\schema.prisma is valid` (exit `0`) | **`PASS`** |
| **Prisma Generate** | `pnpm --dir "D:\Website\knowvia" db:generate` | `Generated Prisma Client (v6.19.3) in 989ms` (exit `0`) | **`PASS`** |
| **TypeScript Strict** | `pnpm --dir "D:\Website\knowvia" typecheck` | `tsc --noEmit` exit `0` (`0` error) | **`PASS`** |
| **ESLint** | `pnpm --dir "D:\Website\knowvia" lint` | `eslint .` exit `0` (`0` error/warning) | **`PASS`** |
| **Vitest Unit Tests** | `pnpm --dir "D:\Website\knowvia" test` | **9 file, 39/39 test lulus** (`18.88s`), mencakup `database-helpers.test.ts` (5), `redis-rate-limiter.test.ts` (3), `storage-queue-ai.test.ts` (3), `api-health.test.ts` (2), serta seluruh suite Phase 1.1–1.4 | **`PASS`** |
| **Next.js Production Build** | `pnpm --dir "D:\Website\knowvia" build` | `next build` exit `0` (`ƒ /api/v1/health`, SSG `/id` & `/en`, Middleware `51.3 kB`) | **`PASS`** |
| **Runtime DB, Redis, MinIO, BullMQ, Live Health** | — | Docker Desktop & layanan PostgreSQL/Redis/MinIO tidak tersedia pada host lokal | **`BLOCKED`** |
| **Playwright E2E** | `pnpm test:e2e` | Di luar scope Phase 1.5 | **`NOT RUN`** |

---

## 7. Pemeriksaan Keamanan

- **Kredensial:** Seluruh akses ke `DATABASE_URL`, `REDIS_URL`, dan `S3_*` diambil melalui `getServerEnv()` (`src/config/env.ts`) yang menolak eksekusi di browser (`typeof window !== "undefined"`).
- **Parameterized SQL:** Seluruh raw query (`pgvector.repository.ts`, `locking.ts`, `citation-integrity.ts`, `workspace-upsert.ts`) memakai `Prisma.sql` tagged templates dengan tipe eksplisit (`::uuid`, `::uuid[]`, `::vector(1536)`, `::text`) dan validasi UUID/vektor lebih dulu.
- **Error Handling & Logging:** `sanitizeRedisErrorMessage()` menghapus `redis://...@` dari log; `withApiHandler` menyembunyikan detail error internal `500` dari payload HTTP client; S3 adapter tidak pernah mencetak access key/secret key ke log.
- **Storage Isolation:** Bucket `uploads` vs `media` dipisah, dan `validateStorageKey()` menolak `data:` URI maupun `..`.

---

## 8. Deviasi dan Keputusan Teknis

1. **Penempatan Modul di `src/infrastructure/` Alih-alih Duplikasi di `src/lib/`:** Karena Phase 1.3 sudah menempatkan singleton database pada `src/infrastructure/database/prisma.ts`, komponen infrastruktur (`pgvector`, `locking`, `citation-integrity`, `workspace-upsert`, `cache/redis`, `storage`, `queue`, `ai`) dikonsolidasikan konsisten di `src/infrastructure/`, sedangkan cross-cutting utilities (`api/`, `errors/`, `content/`, `logger.ts`) tetap di `src/lib/` dan `src/jobs/worker.ts` sesuai konvensi aktual proyek.
2. **Penambahan 4 Dependency Blueprint:** Menambahkan `ioredis`, `bullmq`, `@aws-sdk/client-s3`, dan `@aws-sdk/s3-request-presigner` yang memang menjadi komponen wajib arsitektur Phase 1.5 pada blueprint v1.1.2.
3. **Pemisahan `src/lib/api/health.ts`:** Dipisah dari `src/app/api/v1/health/route.ts` agar sesuai aturan ketat Next.js 15 App Router yang melarang non-route helper exports di dalam file `route.ts`.

---

## 9. Remaining Issues

1. **Docker Desktop & Eksekusi Runtime Verification Gate Phase 1:** Setelah Docker Desktop aktif pada mesin lokal Windows, jalankan `.env` setup, `pnpm infra:up`, `pnpm db:migrate:deploy`, seed `prisma/seed.ts`, uji concurrency 2 koneksi paralel pada `lockPapersInOrder`, uji partial-index upsert `reading_history`/`bookmarks` live di PostgreSQL 16, uji MinIO upload/delete/signed URL, uji BullMQ worker process, dan `GET /api/v1/health` HTTP `200`.

---

## 10. Final Verdict

### **VERDICT: `PASS WITH BLOCKERS`**

Seluruh 15 item komponen dan persyaratan teknis **Phase 1.5** telah terimplementasi lengkap, bersih, terisolasi aman, serta lulus penuh pada `db:validate`, `db:generate`, `typecheck`, `lint`, **39/39 unit test**, dan `next build`; pengujian runtime terhadap Docker/PostgreSQL/Redis/MinIO tetap ditandai `BLOCKED` hingga layanan container tersedia di host lokal.
