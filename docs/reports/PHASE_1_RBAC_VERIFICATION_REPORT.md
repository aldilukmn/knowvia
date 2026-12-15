# Laporan Verifikasi RBAC Phase 1 — Knowvia

**Proyek:** Knowvia — *A pathway to knowledge.*  
**Tanggal:** 15 Desember 2026  
**Blueprint Acuan:** `docs/architecture/TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md`  
**Lingkup Audit:** Role-Based Access Control (RBAC) untuk role `USER`, `EDITOR`, dan `ADMIN` (Phase 1)  
**Verdict Akhir:** **PASS WITH MINOR ISSUES**

---

## 1. Ringkasan Eksekutif

Verifikasi menyeluruh telah dilakukan terhadap arsitektur RBAC Knowvia pada level kode sumber, unit test terautomasi, integrasi database **PostgreSQL 16** langsung (tanpa mock), HTTP endpoint aktual, dan browser **Chromium** nyata menggunakan ketiga akun demo (`USER`, `EDITOR`, `ADMIN`).

- **Lapisan RBAC & autentikasi Phase 1 beroperasi sesuai blueprint v1.1.2:** Autentikasi memakai Auth.js v5 strategi JWT dengan allowlist field ketat (`buildJwtToken` & `buildSessionFromToken`), penolakan *mass-assignment* `role`/`roles` pada registrasi (`registerSchema.strict()`), serta verifikasi otorisasi otoritatif yang selalu melakukan kueri ulang langsung ke tabel `UserRole -> Role` di PostgreSQL (`fetchUserRolesFromDatabase`) dengan perilaku *fail-closed* HTTP `503` saat database gagal.
- **Alasan Verdict `PASS WITH MINOR ISSUES`:** Seluruh mekanisme RBAC Phase 1 yang sudah tersedia lulus 100% baik di unit test maupun runtime PostgreSQL + Redis + Chromium, **namun** endpoint HTTP untuk **Own Workspace**, **Editorial Management**, dan **Administrative Management** memang belum dibangun di Phase 1 (dijadwalkan di Phase 2–6), sehingga pengujian endpoint HTTP langsung dan pemeriksaan IDOR lintas kepemilikan workspace belum berlaku di level HTTP, ditambah 2 temuan minor/informasional pada sinkronisasi tampilan UI header dan *salt* akun demo dev.

---

## 2. Audit Arsitektur RBAC

| Komponen | Lokasi | Hasil Audit | Kesesuaian v1.1.2 |
|---|---|---|---|
| **Guard RBAC & DB Lookup** | [`src/lib/auth/rbac.ts`](../../src/lib/auth/rbac.ts) | `requireAuth()` menolak sesi kosong dengan `401 UNAUTHORIZED`. `requireRole()`, `requireAdmin()`, `requireAdminOrEditor()`, dan `withAdminGuard()` memanggil `fetchUserRolesFromDatabase(userId)` ke PostgreSQL (mengabaikan klaim `session.user.roles` dari JWT) dan melempar `503 SERVICE_UNAVAILABLE` jika DB error (*fail-closed*). | **Sesuai** |
| **Auth.js Server Config** | [`src/lib/auth/auth.ts`](../../src/lib/auth/auth.ts) | Menggunakan `PrismaAdapter`, `Credentials` (`authorizeCredentials`), dan `Google` kondisional (`allowDangerousEmailAccountLinking: false`). Event `createUser` memanggil `assignDefaultUserRole(user.id)`. Callback `jwt` memuat role awal dari DB saat login. | **Sesuai** |
| **Edge-Safe JWT & Session** | [`src/lib/auth/auth.config.ts`](../../src/lib/auth/auth.config.ts) | `session.strategy = "jwt"`. `buildJwtToken()` dan `buildSessionFromToken()` memfilter field dengan allowlist ketat (tidak pernah menyimpan `passwordHash` atau token OAuth) dan memvalidasi role terhadap `{ USER, EDITOR, ADMIN }`. | **Sesuai** |
| **Session UI Helper** | [`src/lib/auth/session.ts`](../../src/lib/auth/session.ts) | `getOptionalSession()` dan `getHeaderSessionUser()` membaca sesi Auth.js secara aman di server dengan profil minimal (`id`, `name`, `email`, `image`, `roles`). | **Sesuai** |
| **Registrasi & Validasi** | [`src/lib/auth/register.ts`](../../src/lib/auth/register.ts), [`src/lib/auth/validation.ts`](../../src/lib/auth/validation.ts), [`src/app/api/v1/auth/register/route.ts`](../../src/app/api/v1/auth/register/route.ts) | `registerSchema` memakai `.strict()` sehingga field asing (`role`, `roles`, `passwordHash`) ditolak dengan `ZodError` → `400 VALIDATION_ERROR`. `registerUser()` mengikat role `USER` secara atomik dalam transaksi setelah `scrypt` hashing dan dilindungi rate limiter `failMode: "closed"`. | **Sesuai** |
| **Middleware** | [`src/middleware.ts`](../../src/middleware.ts) | Saat ini hanya menangani routing i18n `next-intl` (`id`/`en`) dengan matcher mengecualikan `/api`, `/_next`, `_vercel`. Belum ada rute `/admin` yang diekspos di Phase 1. | **Sesuai cakupan Phase 1** |
| **API Routes Aktif** | [`src/app/api/`](../../src/app/api) | Tersedia 4 endpoint: `/api/auth/[...nextauth]`, `/api/v1/auth/register`, `/api/v1/deep-dives/[slug]` (hanya `status = PUBLISHED`), dan `/api/v1/health`. | **Sesuai cakupan Phase 1** |
| **Seed Data Demo** | [`prisma/seed-data.ts`](../../prisma/seed-data.ts), [`prisma/seed.ts`](../../prisma/seed.ts) | Menyediakan 3 role (`USER`, `EDITOR`, `ADMIN`) dan 3 akun demo idempoten (`update: {}` agar password/role eksisting tidak tertimpa). | **Sesuai (1 catatan minor salt)** |

---

## 3. Permission Matrix (Status Aktual Phase 1)

| Resource | USER | EDITOR | ADMIN | Catatan Verifikasi Aktual |
|---|---|---|---|---|
| **Public Explore** (`GET /id`, `GET /en`) | **ALLOW** (200) | **ALLOW** (200) | **ALLOW** (200) | Terverifikasi live HTTP + Chromium untuk tamu & 3 akun demo |
| **Public Deep Dive** (`GET /id/deep-dive/[slug]`, `GET /api/v1/deep-dives/[slug]`) | **ALLOW** (200) | **ALLOW** (200) | **ALLOW** (200) | Hanya konten `PUBLISHED`; slug draft/non-eksisten ditolak `404` |
| **Own Workspace** (`/lab`, `/my-research`, API workspace) | **ALLOW (Guard Level)** | **ALLOW (Guard Level)** | **ALLOW (Guard Level)** | `requireAuth()` terverifikasi terhadap PostgreSQL (`userId` valid → ALLOW, tamu → `401`). **Endpoint HTTP belum tersedia (Phase 3 & 5)** |
| **Editorial Management** (`withAdminGuard({ allowedRoles: ["ADMIN", "EDITOR"] })`) | **DENY** (403) | **ALLOW** (200) | **ALLOW** (200) | Terverifikasi melalui unit test & live PostgreSQL `withApiHandler(withAdminGuard(...))`, serta visibilitas menu UI `Studio Editorial`. **Endpoint HTTP belum tersedia (Phase 4)** |
| **Administrative Management** (`withAdminGuard({ allowedRoles: ["ADMIN"] })`) | **DENY** (403) | **DENY** (403) | **ALLOW** (200) | Terverifikasi melalui unit test & live PostgreSQL `withApiHandler(withAdminGuard(...))`. **Endpoint HTTP belum tersedia (Phase 6)** |

---

## 4. Daftar Test Case, Hasil Aktual & HTTP Status

### A. Pengujian Unit Terautomasi (`tests/unit/`)
Seluruh **16 file test (`92/92` test)**, `pnpm typecheck`, dan `pnpm lint` lulus setelah ekspansi pengujian RBAC di [`tests/unit/auth-register-rbac.test.ts`](../../tests/unit/auth-register-rbac.test.ts).

| ID | Skenario Uji | Expected | HTTP / Hasil Aktual | Status |
|---|---|---|---|---|
| U-01 | Request tak terautentikasi ke `withAdminGuard` | Ditolak `UNAUTHORIZED` | `401` (`UNAUTHORIZED`) | **PASS** |
| U-02 | `USER` mengakses guard `ADMIN` & guard `ADMIN/EDITOR` | Ditolak `FORBIDDEN` | `403` (`FORBIDDEN`) pada keduanya | **PASS** |
| U-03 | `EDITOR` mengakses guard `ADMIN/EDITOR` vs guard `ADMIN` | `200` editorial, `403` admin | `200` (editorial), `403` (admin) | **PASS** |
| U-04 | `ADMIN` mengakses guard `ADMIN/EDITOR` & guard `ADMIN` | Diizinkan | `200` pada keduanya | **PASS** |
| U-05 | Manipulasi klaim JWT (`USER` mengaku `["ADMIN","EDITOR"]`, `EDITOR` mengaku `["ADMIN"]`) | Ditolak berdasar DB | `403` (`FORBIDDEN`) | **PASS** |
| U-06 | Pencabutan/promosi role DB dengan sesi JWT belum kedaluwarsa | Berubah seketika | `200` → diturunkan ke `USER`: `403` → dinaikkan ke `EDITOR`: `200` | **PASS** |
| U-07 | Kegagalan DB saat `fetchUserRolesFromDatabase` meski JWT `ADMIN` | Fail-closed | `503` (`SERVICE_UNAVAILABLE`) | **PASS** |
| U-08 | `POST /api/v1/auth/register` dengan payload `role: "ADMIN"` dan `roles: ["ADMIN"]` | Ditolak validasi ketat | `400` (`VALIDATION_ERROR`) | **PASS** |
| U-09 | Pembersihan token sensitif (`passwordHash`, `accessToken`, `refreshToken`) & `INVALID_ROLE` di `auth.config.ts` | Dihapus/disanitasi | Lulus di `auth-password-credentials.test.ts` | **PASS** |

### B. Pengujian Integrasi PostgreSQL 16 Langsung (Tanpa Mock Prisma)
Dijalankan terhadap PostgreSQL 16 lokal (`127.0.0.1:5432`) setelah verifikasi `pnpm db:migrate:status` (migrasi sinkron) dan `pnpm prisma db seed` (idempoten).

| ID | Skenario Uji Live PostgreSQL | Expected | HTTP / Hasil Aktual | Status |
|---|---|---|---|---|
| DB-01 | Verifikasi 3 akun demo pada tabel `users` & `user_roles` | Role persis `USER`, `EDITOR`, `ADMIN` | `reader@knowvia.local`=`["USER"]`, `editor@knowvia.local`=`["EDITOR"]`, `admin@knowvia.local`=`["ADMIN"]` | **PASS** |
| DB-02 | Guard `ADMIN` & `ADMIN/EDITOR` tanpa sesi (`null`) | Ditolak `401` | `401` | **PASS** |
| DB-03 | Guard `requireAuth`, `ADMIN/EDITOR`, dan `ADMIN` dengan `userId` nyata `reader@knowvia.local` | Allow `requireAuth`, `403` editorial/admin | `requireAuth` ALLOW, `403` (editorial & admin) | **PASS** |
| DB-04 | Guard `ADMIN/EDITOR` & `ADMIN` dengan `userId` nyata `editor@knowvia.local` | `200` editorial, `403` admin | `200` (editorial), `403` (admin) | **PASS** |
| DB-05 | Guard `ADMIN/EDITOR` & `ADMIN` dengan `userId` nyata `admin@knowvia.local` | `200` pada keduanya | `200` (editorial & admin) | **PASS** |
| DB-06 | Pemalsuan `session.user.roles` (`USER`→`["ADMIN","EDITOR"]`, `EDITOR`→`["ADMIN"]`) terhadap DB nyata | Ditolak `403` | `403` pada kedua kasus | **PASS** |
| DB-07 | Pencabutan & promosi role langsung di PostgreSQL pada user uji sementara (`ephemeral`) menggunakan objek JWT tak kedaluwarsa yang sama (lalu user sementara dihapus di `finally`) | Efek langsung tanpa tunggu JWT expired | Awal `ADMIN`=`200` → ubah DB ke `USER`=`403` → ubah DB ke `EDITOR`=`200` (editorial) & `403` (admin) | **PASS** |
| DB-08 | Simulasi kegagalan koneksi DB melalui `withApiHandler(withAdminGuard(...))` dengan sesi `ADMIN` | Fail-closed `503` | `503` (`SERVICE_UNAVAILABLE`) | **PASS** |

### C. Pengujian HTTP Nyata & Browser Chromium (Server `next start` + PostgreSQL 16 + Redis 7)
Dijalankan pada server produksi terisolasi `127.0.0.1:3005` (`GET /api/v1/health` mengembalikan `200`) tanpa fixture mock.

| ID | Skenario Uji Live HTTP & Browser | Expected | HTTP / Hasil Aktual | Status |
|---|---|---|---|---|
| RT-01 | Permintaan tamu ke `/api/auth/session`, `/id`, `/api/v1/deep-dives/spaced-retrieval-long-term-retention`, dan slug non-eksisten | `200` (`null`), `200`, `200`, `404` | `200` (`null`), `200`, `200`, `404` | **PASS** |
| RT-02 | Serangan *mass-assignment* live `POST /api/v1/auth/register` dengan `role: "ADMIN"` dan `roles: ["ADMIN"]` | Ditolak `400`, user tidak dibuat | `400` (`VALIDATION_ERROR`) pada kedua payload | **PASS** |
| RT-03 | Login Chromium `reader@knowvia.local` (`USER`) → `/api/auth/session` → `/id` → Deep Dive → menu UI → logout | Sesi `["USER"]`, bebas field sensitif, `200` Explore/Deep Dive, `Studio Editorial` tersembunyi | `/api/auth/session` `200` (`roles: ["USER"]`), Explore `200`, Deep Dive `200`, `Studio Editorial` count = `0`, logout bersih | **PASS** |
| RT-04 | Login Chromium `editor@knowvia.local` (`EDITOR`) → `/api/auth/session` → `/id` → Deep Dive → menu UI → logout | Sesi `["EDITOR"]`, `200` Explore/Deep Dive, `Studio Editorial` tampil | `/api/auth/session` `200` (`roles: ["EDITOR"]`), Explore `200`, Deep Dive `200`, `Studio Editorial` count >= `1`, logout bersih | **PASS** |
| RT-05 | Login Chromium `admin@knowvia.local` (`ADMIN`) → `/api/auth/session` → `/id` → Deep Dive → menu UI → logout | Sesi `["ADMIN"]`, `200` Explore/Deep Dive, `Studio Editorial` tampil | `/api/auth/session` `200` (`roles: ["ADMIN"]`), Explore `200`, Deep Dive `200`, `Studio Editorial` count >= `1`, logout bersih | **PASS** |

---

## 5. Bukti Pengujian Unit & Runtime

- **`pnpm typecheck` (`tsc --noEmit`):** PASS (`0` error).
- **`pnpm lint` (`eslint .`):** PASS (`0` error).
- **`pnpm test` (`vitest run`):** PASS (`16` file test, `92/92` test lulus, termasuk 10 test pada `tests/unit/auth-register-rbac.test.ts` dan 10 test pada `tests/unit/auth-password-credentials.test.ts`).
- **`pnpm db:migrate:status`:** `1 migration found in prisma/migrations`, `Database schema is up to date!`.
- **`pnpm prisma db seed`:** `Knowvia seed completed: { roles: 3, users: 3, topics: 4, authors: 4, papers: 3, analysisRuns: 2, evidenceCitations: 3, deepDives: 2, deepDiveSections: 16 }`.
- **Integrasi DB Langsung (`tsx` terhadap PostgreSQL 16):** `ALL_LIVE_DB_RBAC_CHECKS_PASSED` (tanpa mengubah password atau role akun demo maupun akun pengguna lain).
- **Live HTTP + Chromium (`next start` + PostgreSQL 16 + Redis 7):** `HEALTH_3005=200`, `ALL_BROWSER_HTTP_RBAC_CHECKS_PASSED` (direktori sementara `.next-verify` dihapus dan `tsconfig.json` tetap bersih setelah uji selesai).

---

## 6. Temuan Keamanan & Tingkat Keparahan

| Kode | Temuan | Tingkat Keparahan | Dampak & Status |
|---|---|---|---|
| **RBAC-01** | `getHeaderSessionUser()` (`src/lib/auth/session.ts`) membaca `session.user.roles` dari JWT untuk menentukan apakah tautan UI `Studio Editorial` dirender di `SiteHeader`/`SiteFooter`. | **Low / Informational** | Jika role `EDITOR`/`ADMIN` dicabut di DB saat sesi JWT belum kedaluwarsa, tautan menu UI masih tampak hingga JWT expired. Namun **keamanan sisi server tetap terjaga** karena `withAdminGuard` / `requireRole` selalu memeriksa PostgreSQL sehingga aksi akan ditolak `403 FORBIDDEN`. |
| **RBAC-02** | `buildDemoUsers()` (`prisma/seed-data.ts`) memanggil `hashPasswordScrypt(password)` satu kali lalu memakai hash yang sama untuk ketiga akun demo dev. | **Low / Informational (Dev Seed Only)** | Ketiga akun demo lokal memakai *salt* yang identik. Tidak memengaruhi alur registrasi pengguna nyata (`registerUser()` menghasilkan salt acak 16-byte per akun). |
| **RBAC-03** | Belum ada proteksi rute halaman `/[locale]/admin/*` di `src/middleware.ts` dan belum ada route `/api/v1/admin/*` maupun workspace API di `src/app/api/`. | **Informational (Sesuai Scope Phase 1)** | Wajar karena modul Research Lab, My Research, Editorial Studio, dan Admin baru masuk Phase 3–6. IDOR lintas kepemilikan workspace belum dapat diuji di layer HTTP hingga endpoint tersebut dibuat. |

Tidak ditemukan kerentanan tingkat **Critical**, **High**, maupun **Medium** pada implementasi RBAC Phase 1.

---

## 7. Daftar Endpoint yang Belum Tersedia (Phase 2–6)

Endpoint berikut belum diimplementasikan pada Phase 1 (termasuk pengujian **IDOR / kepemilikan workspace** lintas akun):

1. **Own Workspace & Research Lab (Phase 3 & 5):**
   - `/api/v1/lab/*` (upload PDF, analisis AI, Ask the Paper, Compare Papers, Evidence Explorer)
   - `/api/v1/workspace/*`, `/api/v1/bookmarks`, `/api/v1/collections`, `/api/v1/notes`, `/api/v1/reading-history`
   - Halaman terproteksi `/[locale]/lab`, `/[locale]/my-research`
2. **Editorial Management (Phase 4):**
   - `/api/v1/admin/deep-dives/*`, `/api/v1/admin/evidence/*`, `/api/v1/admin/papers/*`
   - Halaman terproteksi `/[locale]/admin/deep-dives/*`, `/[locale]/admin/editorial/*`
3. **Administrative Management (Phase 6):**
   - `/api/v1/admin/users/*`, `/api/v1/admin/roles/*`, `/api/v1/admin/audit-logs`, `/api/v1/admin/topics/*`

---

## 8. Status Verifikasi per Kategori

| Kategori | Status | Keterangan |
|---|---|---|
| Audit Arsitektur & Blueprint v1.1.2 | **PASS** | Seluruh guard DB, JWT least-privilege, dan strict validation sesuai blueprint |
| Unit Test RBAC (`vitest run`) | **PASS** | `92/92` test lulus (`16` file) |
| Live PostgreSQL 16 RBAC Integration | **PASS** | `401`, `403`, `200`, JWT forgery, DB role revocation/promotion seketika, & fail-closed `503` lulus |
| Live HTTP & Browser Chromium (3 Role Demo) | **PASS** | `USER`, `EDITOR`, `ADMIN` terverifikasi terhadap `/api/auth/session`, Explore, Deep Dive, UI menu, & registrasi ketat |
| Pengujian HTTP Endpoint Workspace / Editorial / Admin & IDOR | **BLOCKED (Belum Tersedia di Phase 1)** | Endpoint HTTP modul Phase 3–6 belum diimplementasikan |

---

## 9. Rekomendasi Perbaikan Minimal

1. **Pada implementasi endpoint Phase 3–6 nanti:**
   - Wajib membungkus seluruh handler `/api/v1/admin/*` dengan `withAdminGuard(...)` (`allowedRoles: ["ADMIN"]` untuk manajemen pengguna/sistem, dan `["ADMIN", "EDITOR"]` untuk endpoint editorial).
   - Wajib memfilter setiap query workspace pribadi (`bookmarks`, `collections`, `notes`, `reading_history`, `analysis_runs`) dengan `userId === auth.userId` dari `requireAuth()` untuk mencegah IDOR, disertai uji integrasi lintas-user di Phase 3 & 5.
2. **Opsional pada seed dev (`prisma/seed-data.ts`):** Hasilkan `hashPasswordScrypt(password)` per akun demo di `buildDemoUsers()` agar tiap akun dev memiliki salt unik.
3. **Opsional pada tampilan header (`getHeaderSessionUser()`):** Jika diinginkan konsistensi tampilan tautan `Studio Editorial` secara real-time saat role dicabut tanpa menunggu JWT kedaluwarsa, `getHeaderSessionUser()` dapat membaca role dari `fetchUserRolesFromDatabase()` pada phase admin/editorial nanti (tetap menjaga `getOptionalSession()` ringan di rute publik).

---

## Verdict Akhir

**`PASS WITH MINOR ISSUES`** — Fondasi RBAC Phase 1 (`USER`, `EDITOR`, `ADMIN`) terverifikasi kuat dan berfungsi penuh secara live terhadap PostgreSQL 16, Redis 7, HTTP API, dan Chromium, dengan catatan bahwa pengujian HTTP endpoint serta IDOR untuk modul Workspace, Editorial, dan Admin masih menunggu implementasi endpoint masing-masing pada Phase 2–6.
