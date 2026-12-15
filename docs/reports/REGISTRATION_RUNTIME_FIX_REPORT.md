# LAPORAN INVESTIGASI & PERBAIKAN RUNTIME REGISTRASI (`P2028`)
## Knowvia — *A pathway to knowledge*

**Tanggal:** 2026-12-14  
**Direktori Proyek:** `D:\Website\knowvia`  
**Endpoint Terdampak:** `POST /api/v1/auth/register`  
**Error Target:** `PrismaClientKnownRequestError` (`P2028`) — *Transaction API error: Unable to start a transaction in the given time.*  

---

## 1. Ringkasan Eksekutif

Kegagalan `POST /api/v1/auth/register` dengan `P2028` di lingkungan pengembangan lokal Windows 11 **berhasil direproduksi, ditemukan akar masalahnya secara empiris, dan diperbaiki secara minimal serta terarah** tanpa mengubah skema database, migrasi, `max_connections`, ataupun menonaktifkan transaksi atomik.

- **Akar Masalah Utama:** Pada Windows 11, konfigurasi `DATABASE_URL` memakai hostname `localhost:5432` sementara Docker Compose (`docker-compose.yml`) hanya mengikat PostgreSQL pada IPv4 `127.0.0.1:5432`. Resolusi DNS Windows mendahulukan IPv6 `::1`, sehingga **setiap koneksi baru** oleh engine Rust Prisma mengalami timeout loopback IPv6 selama **~2.073–2.188 ms** sebelum fallback ke `127.0.0.1`. Karena batas bawaan `maxWait` interactive transaction Prisma adalah **2.000 ms**, setiap kali pool Prisma membuka koneksi baru di dalam `$transaction(...)` (saat pool bertambah ketika ada query paralel atau transaksi bersamaan), pengadaan transaksi gagal tepat pada ~2.017–2.020 ms sebelum callback transaksi sempat dimulai (`cbStarted = false`).
- **Faktor Kontributor:**
  1. `hashPassword()` (`crypto.scrypt`) dijalankan **di dalam** blok `$transaction(...)`, menahan koneksi pool lebih lama saat pekerjaan CPU berlangsung.
  2. `getPrismaClient()` hanya menyimpan singleton pada `globalThis.__knowviaPrisma` saat `NODE_ENV !== "production"`, sehingga di mode produksi tidak ada caching singleton.
- **Hasil Verifikasi Setelah Perbaikan:** `typecheck` (`exit 0`), `lint` (`exit 0`), `vitest` (**15 file / 80 test lulus**), `next build` (`exit 0`), serta uji runtime nyata pada `next dev` terisolasi (port `3005`) dengan PostgreSQL 16 & Redis 7 menghasilkan **HTTP `201`** untuk registrasi baru, verifikasi langsung record `users` (`scrypt$...`) + `user_roles` (`USER`) di PostgreSQL, **HTTP `409`** untuk email duplikat, dan **0 error `P2028`** pada uji konkurensi.

---

## 2. Analisis Akar Masalah (*Root Cause Analysis*) dengan Bukti

### 2.1 Mengapa Diagnostik Node.js Standalone Berhasil, Sedangkan Request Runtime Gagal

1. **Binding Jaringan Docker pada Windows 11:**
   Pemeriksaan `Get-NetTCPConnection` menunjukkan seluruh layanan Docker Desktop hanya *listening* pada IPv4 `127.0.0.1`:
   - `127.0.0.1:5432` (`postgres`), `127.0.0.1:6379` (`redis`), `127.0.0.1:9000` & `9001` (`minio`).
   - Pengujian TCP mentah membuktikan:
     - `::1:5432` → `ECONNREFUSED` (`27 ms` pada Node `net`, ~`2.084 ms` pada dial engine Rust/Tokio Prisma).
     - `127.0.0.1:5432` → `CONNECTED` dalam **`0–15 ms`**.
2. **Perbedaan Timeout `pool_timeout` (10s) vs Transaction `maxWait` (2s):**
   - Pada skrip diagnostik berurutan yang menjalankan `SELECT 1` terlebih dahulu sebelum `$transaction()`, query pertama menggunakan `pool_timeout` default Prisma (`10s`). Engine Rust Prisma butuh **`2.073–2.188 ms`** (`DEBUG=prisma:client:libraryEngine` mencatat `library started +2084ms`) untuk membuka koneksi #1 ke `localhost`, lalu transaksi berikutnya memakai koneksi #1 yang sudah hangat dalam **`13–46 ms`**.
   - Sebaliknya, pada aplikasi Next.js nyata (ketika koneksi #1 sedang dipakai query lain seperti halaman Explore/reader/health check, atau ketika dua request tiba berdekatan), `$transaction()` memicu pembukaan koneksi baru di pool (`mobc`). Engine Prisma memakai batas **`maxWait` default 2.000 ms** untuk memperoleh koneksi transaksi. Karena failover `::1 -> 127.0.0.1` memakan ~2.08–2.18 detik, `maxWait` habis terlebih dahulu sebelum koneksi baru selesai handshake.
3. **Reproduksi Terkontrol (`P2028`, `cbStarted = false`):**
   - Menahan 1 koneksi pool dengan `pg_sleep(0.5)` lalu menjalankan satu `$transaction()` ke `localhost` (memaksa pool tumbuh ke koneksi #2) mereproduksi error secara konsisten 2/2 kali:
     - `[LOCALHOST] TX FAIL in 2020ms (cb=false) code=P2028 meta={"error":"Unable to start a transaction in the given time."}`
     - `[LOCALHOST_RUN2] TX FAIL in 2017ms (cb=false) code=P2028`
   - Dua `$transaction()` dingin bersamaan ke `localhost` juga gagal pada transaksi kedua (`T2: FAIL in 4121ms (cb=false) code=P2028`).
   - Pengujian identik terhadap `127.0.0.1` **lulus 100%** dalam **`66 ms`** (pool growth) dan **`268 ms / 277 ms`** (dua transaksi dingin paralel).
4. **Temuan Sekunder dari Audit Kode:**
   - Di [`src/lib/auth/register.ts`](../../src/lib/auth/register.ts), `await hashPassword(input.password)` dieksekusi setelah `$transaction()` dimulai, membuat koneksi database tertahan selama komputasi `crypto.scrypt`.
   - Di [`src/infrastructure/database/prisma.ts`](../../src/infrastructure/database/prisma.ts), `globalForPrisma.__knowviaPrisma = client` dilewati ketika `NODE_ENV === "production"`.
   - Di [`src/lib/api/with-api-handler.ts`](../../src/lib/api/with-api-handler.ts), log `Unhandled API error` belum menyertakan `errorCode` (seperti `P2028`) untuk observabilitas yang aman.

---

## 3. Perbaikan Minimal & Terarah

Seluruh perbaikan menjaga kontrak Auth.js, RBAC, atomisitas transaksi User + Role `USER`, serta validasi environment tanpa menambah dependency atau mengubah schema/migrasi:

| File | Perubahan yang Dilakukan |
|---|---|
| [`src/infrastructure/database/prisma.ts`](../../src/infrastructure/database/prisma.ts) | Menambahkan helper `normalizeLocalDatabaseUrl(rawUrl, platform)` yang menormalisasi hostname `localhost` menjadi `127.0.0.1` secara otomatis pada platform `win32` (mempertahankan kredensial, port, path, dan query parameter), menggunakannya di `getPrismaClient()`, serta menyimpan singleton `globalForPrisma.__knowviaPrisma` di semua environment termasuk `production`. |
| [`src/lib/auth/register.ts`](../../src/lib/auth/register.ts) | Memindahkan `await hashPassword(input.password)` ke **sebelum** `executeTransaction(...)` agar hashing `crypto.scrypt` tidak menahan koneksi pool database selama transaksi. Operasi `role.findUnique`, `user.findUnique`, `user.create`, dan `userRole.create` tetap atomik di dalam `$transaction`. |
| [`src/lib/api/with-api-handler.ts`](../../src/lib/api/with-api-handler.ts) | Menambahkan ekstraksi `errorCode` yang aman (string `error.code` seperti `P2028`) pada log `Unhandled API error` tanpa membocorkan kredensial atau password. |
| [`.env.example`](../../.env.example) | Memperbarui host `DATABASE_URL` dari `localhost:5432` menjadi `127.0.0.1:5432` agar selaras dengan port binding `127.0.0.1:5432:5432` pada `docker-compose.yml`. *(File `.env` milik pengguna tidak disentuh/ditimpa.)* |

---

## 4. Cakupan Pengujian & Quality Gates

### A. Penambahan Unit Test

- [`tests/unit/database-helpers.test.ts`](../../tests/unit/database-helpers.test.ts): Memverifikasi caching singleton `getPrismaClient()` pada `NODE_ENV=production` serta `normalizeLocalDatabaseUrl()` untuk `win32` (`localhost` → `127.0.0.1`), `linux` (tidak berubah), dan host non-localhost.
- [`tests/unit/auth-register-rbac.test.ts`](../../tests/unit/auth-register-rbac.test.ts): Memperluas `Category C: User Registration & Security` dengan skenario:
  - Registrasi sukses + hash `scrypt$` + role `USER`.
  - Email duplikat (`409 CONFLICT`), penolakan mass assignment `role`, dan race condition `P2002` → `409 CONFLICT`.
  - Role `USER` tidak tersedia di DB → `500 INTERNAL_ERROR` tanpa membuat user.
  - Rollback atomik saat `userRole.create` gagal.
  - Urutan eksekusi `hashPassword` selesai sebelum `$transaction` dimulai serta respons HTTP `500 INTERNAL_ERROR` yang ter-sanitasi saat `$transaction` gagal (`P2028`), tanpa membocorkan password, hash, maupun URL DB.

### B. Hasil Quality Gates

| Pemeriksaan | Perintah | Hasil |
|---|---|---|
| TypeScript Strict | `pnpm --dir "D:\Website\knowvia" typecheck` | **`PASS`** (`exit 0`, 107.41s) |
| ESLint | `pnpm --dir "D:\Website\knowvia" lint` | **`PASS`** (`exit 0`, 47.48s) |
| Unit & API Tests | `pnpm --dir "D:\Website\knowvia" test` | **`PASS`** (`exit 0`, **15 file, 80/80 test lulus**) |
| Production Build | `pnpm --dir "D:\Website\knowvia" build` | **`PASS`** (`exit 0`, `next build` 83.66s) |

---

## 5. Verifikasi Runtime Next.js Nyata & PostgreSQL

Pengujian dijalankan pada instance `next dev -H 127.0.0.1 -p 3005` yang terisolasi menggunakan `.env` lokal aktual (yang masih menggunakan `localhost:5432`, sekaligus membuktikan normalisasi otomatis pada runtime) terhadap container **PostgreSQL 16** dan **Redis 7** nyata:

1. **Registrasi User Baru (`POST /api/v1/auth/register`):**
   - Respons: **HTTP `201 Created`** dalam `2928 ms` (termasuk kompilasi awal Webpack `1378 ms`).
   - Payload: `user.id = 9958e925-f8f9-46fa-ab0d-149d6a3a3c2d`, `email = reg-verify-1797263883847@knowvia.local`, `roles = ["USER"]`, `preferredLanguage = "id"`, tanpa field `passwordHash`.
2. **Verifikasi Record Langsung di PostgreSQL:**
   - Query ke tabel `users` dan `user_roles` → `roles` mengonfirmasi user tersimpan (`found: true`), `passwordHash` terformat `scrypt$<salt32>$<key128>` (`hasScryptHash: true`), dan relasi role **`["USER"]`** terpasang secara atomik.
3. **Pengujian Email Duplikat (`POST /api/v1/auth/register`):**
   - Respons: **HTTP `409 Conflict`** (`code: "CONFLICT"`) dalam `102 ms`.
4. **Pengujian Konkurensi (`GET /api/v1/health` + 3x `POST /api/v1/auth/register` paralel):**
   - Seluruh 4 request selesai bersamaan dalam **`906 ms`**: `/api/v1/health` mengembalikan **HTTP `200`** (`{ db: "ok", redis: "ok" }`) dan ketiga request registrasi duplikat mengembalikan **HTTP `409 CONFLICT`**, dengan **0 error `P2028`** pada stdout/stderr server.

---

## 6. Catatan Operasional

1. **Restart Server `next dev` di Port `3000`:** Selama investigasi berlangsung, proses `next dev` pengguna pada port `3000` tetap dibiarkan berjalan tanpa dihentikan. Karena proses tersebut masih memegang singleton `globalThis.__knowviaPrisma` lama di memori dengan `localhost:5432`, **restart server `next dev` (`Ctrl+C`, lalu jalankan ulang `pnpm dev`)** agar proses port `3000` memuat perbaikan terbaru.
2. **Opsional untuk `.env` Lokal:** Perbaikan kode di `src/infrastructure/database/prisma.ts` sudah menangani `localhost` secara otomatis di Windows. Meski demikian, mengganti `@localhost:5432` menjadi `@127.0.0.1:5432` di `.env` lokal tetap direkomendasikan agar Prisma CLI dan skrip diagnostik eksternal juga bebas dari penundaan fallback IPv6 `2s`.
