# PHASE 1.6 IMPLEMENTATION REPORT — AUTH.JS V5 & RBAC
## Knowvia — *A pathway to knowledge.*

**Tanggal:** 2026-12-14  
**Direktori Proyek:** `D:\Website\knowvia`  
**Blueprint Acuan:** `docs/architecture/TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md`  
**Status Fase:**
- **Static Implementation, Unit Tests (Mocked DB/Redis), & Production Build:** **PASS**
- **Live Runtime Integration (PostgreSQL / Redis / Google OAuth):** **BLOCKED** (Docker Desktop / PostgreSQL / Redis lokal belum berjalan dan kredensial Google OAuth tidak tersedia)

---

## 1. Ringkasan Eksekutif

Phase 1.6 menyelesaikan fondasi autentikasi dan otorisasi **Knowvia** menggunakan **Auth.js v5** (`next-auth@5.0.0-beta.32` + `@auth/prisma-adapter@2.11.3`), strategi sesi JWT (`session.strategy = "jwt"`), hashing kata sandi berbasis `node:crypto` (`scrypt` + `timingSafeEqual`), registrasi akun baru yang atomik, otorisasi **RBAC** terverifikasi langsung ke database untuk rute admin, serta halaman login/registrasi bilingual (`id` dan `en`).

Seluruh perubahan menjaga arsitektur **Modular Monolith** dan tidak mengubah `prisma/schema.prisma`, riwayat migrasi, Content Engine (`src/lib/content/`), `prisma/seed.ts`, maupun infrastruktur inti Phase 1.5.

---

## 2. Arsitektur & Keputusan Keamanan

### A. Pemisahan Konfigurasi Auth.js v5 (Edge-Safe vs Server-Only)
- [`src/lib/auth/auth.config.ts`](../../src/lib/auth/auth.config.ts): Konfigurasi `NextAuthConfig` murni tanpa dependensi Node/Prisma (`strategy: "jwt"`, halaman `signIn: "/id/login"`), berisi helper `buildJwtToken()` dan `buildSessionFromToken()` dengan prinsip *least privilege* (hanya menyimpan `sub`, `userId`, `roles`, `name`, `email`, `picture`; membuang `passwordHash` serta token OAuth).
- [`src/lib/auth/auth.ts`](../../src/lib/auth/auth.ts): Konfigurasi server lazy (`NextAuth(() => createServerAuthConfig())`) dengan `PrismaAdapter` di atas `Proxy` lazy menuju `getPrismaClient()` agar tidak mengevaluasi `getServerEnv()` atau koneksi database saat `next build`.
- [`src/types/next-auth.d.ts`](../../src/types/next-auth.d.ts): Type augmentation resmi untuk `Session.user.id`, `Session.user.roles`, `User.roles`, dan `JWT`.
- [`src/app/api/auth/[...nextauth]/route.ts`](../../src/app/api/auth/%5B...nextauth%5D/route.ts): Mengekspos `GET` dan `POST` handler Auth.js v5 (`dynamic = "force-dynamic"`).

### B. Password Hashing (`crypto.scrypt`)
- [`src/lib/auth/password.ts`](../../src/lib/auth/password.ts): Menggunakan `node:crypto` (`randomBytes(16)`, `scrypt`, `timingSafeEqual`) tanpa pustaka eksternal (`bcrypt` dsb.).
- Format penyimpanan: `scrypt$<saltHex32>$<derivedKeyHex128>`, konsisten penuh dengan akun demo seeded pada Phase 1.4 (`prisma/seed-data.ts`).
- `verifyPassword()` mengembalikan `false` secara aman untuk hash tidak valid, kosong, atau `null`.

### C. Credentials Provider
- [`src/lib/auth/credentials.ts`](../../src/lib/auth/credentials.ts) (`authorizeCredentials()`):
  - Validasi input ketat menggunakan `loginSchema` (`normalizeEmail`: `trim().toLowerCase()`).
  - Menolak akun tidak ditemukan, akun OAuth tanpa `passwordHash`, maupun kata sandi salah dengan hasil seragam `null` (mencegah enumerasi akun).
  - Mengambil role dari relasi `UserRole -> Role` tanpa pernah mengembalikan atau mencatat `passwordHash`.

### D. Google OAuth Kondisional
- `getGoogleOAuthConfig()` dan `isGoogleOAuthConfigured()` membaca pasangan `AUTH_GOOGLE_ID` + `AUTH_GOOGLE_SECRET` (dengan fallback `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET`).
- Jika salah satu atau keduanya kosong, Google Provider tidak didaftarkan dan UI tidak menampilkan tombol login Google — aplikasi tetap berjalan dan lolos `next build` tanpa kredensial palsu.
- Ketika aktif, Google Provider menggunakan `allowDangerousEmailAccountLinking: false` dan `events.createUser` / fallback `jwt` memanggil `assignDefaultUserRole()` secara idempoten agar pengguna OAuth baru memperoleh role `USER`.

### E. RBAC Terverifikasi Database (`/api/v1/admin/*`)
- [`src/lib/auth/rbac.ts`](../../src/lib/auth/rbac.ts): Menyediakan `fetchUserRolesFromDatabase()`, `requireAuth()`, `requireRole()`, `requireAdmin()`, `requireAdminOrEditor()`, dan `withAdminGuard()`.
- Otorisasi **selalu** melakukan query ulang ke tabel `UserRole -> Role` di PostgreSQL memakai `session.user.id`, mengabaikan klaim `roles` pada JWT sebagai sumber kebenaran otorisasi.
- Kegagalan query database bersifat *fail-closed* (`AppError("SERVICE_UNAVAILABLE", ..., 503)`).

### F. Registrasi & Proteksi Penyalahgunaan
- [`src/lib/auth/validation.ts`](../../src/lib/auth/validation.ts): `registerSchema` menggunakan `.strict()` sehingga field asing seperti `role`, `roles`, atau `passwordHash` langsung ditolak (`400 VALIDATION_ERROR`).
- [`src/lib/auth/register.ts`](../../src/lib/auth/register.ts): `registerUser()` berjalan dalam `prisma.$transaction`, memastikan record `Role(USER)` tersedia sebelum membuat `User` + `UserRole`, menolak duplikasi email (baik pra-cek maupun `P2002`) dengan `409 CONFLICT`, dan tidak mengembalikan `passwordHash`.
- [`src/app/api/v1/auth/register/route.ts`](../../src/app/api/v1/auth/register/route.ts): Menggunakan `withApiHandler` + Redis `rateLimiter.consume(..., { limit: 10, windowMs: 60_000, failMode: "closed" })`, mengembalikan `429 RATE_LIMITED` saat melebihi batas atau `503 SERVICE_UNAVAILABLE` saat rate limiter berada pada mode terdegradasi.

### G. UI Login & Registrasi Bilingual + Anti Open-Redirect
- [`src/lib/auth/redirect.ts`](../../src/lib/auth/redirect.ts): `sanitizeCallbackUrl()` hanya mengizinkan path relatif single-leading-`/` (menolak `//`, URL eksternal `http(s)://`, `javascript:`, dan backslash `\`).
- [`src/components/auth/auth-shell.tsx`](../../src/components/auth/auth-shell.tsx), [`src/components/auth/login-form.tsx`](../../src/components/auth/login-form.tsx), [`src/components/auth/register-form.tsx`](../../src/components/auth/register-form.tsx), [`src/app/[locale]/login/page.tsx`](../../src/app/%5Blocale%5D/login/page.tsx), [`src/app/[locale]/register/page.tsx`](../../src/app/%5Blocale%5D/register/page.tsx).
- Mendukung `id` (default) dan `en` via `next-intl`, menampilkan identitas **Knowvia** + *A pathway to knowledge.*, validasi sisi klien, state loading, banner error aman, dan pengalihan pasca-login melalui `next/navigation` `useRouter` agar prefix locale tidak tergandakan.

---

## 3. Daftar File yang Dibuat & Diubah

### File Baru
| File | Peran |
|---|---|
| `src/types/next-auth.d.ts` | Type augmentation Auth.js `Session`, `User`, `JWT` |
| `src/lib/auth/password.ts` | `hashPassword()` dan `verifyPassword()` (`crypto.scrypt`) |
| `src/lib/auth/validation.ts` | `normalizeEmail()`, `loginSchema`, `registerSchema`, `registerFormSchema` |
| `src/lib/auth/redirect.ts` | `sanitizeCallbackUrl()` (proteksi open-redirect) |
| `src/lib/auth/auth.config.ts` | Konfigurasi Edge-safe Auth.js + JWT/Session builders |
| `src/lib/auth/credentials.ts` | `authorizeCredentials()`, `getGoogleOAuthConfig()`, `assignDefaultUserRole()` |
| `src/lib/auth/rbac.ts` | Guard RBAC live-DB (`requireAuth`, `requireRole`, `withAdminGuard`) |
| `src/lib/auth/auth.ts` | Konfigurasi server Auth.js v5 (`handlers`, `auth`, `signIn`, `signOut`) |
| `src/lib/auth/register.ts` | `registerUser()` transaksional dengan role default `USER` |
| `src/app/api/auth/[...nextauth]/route.ts` | Endpoint Auth.js App Router (`GET`, `POST`) |
| `src/app/api/v1/auth/register/route.ts` | Endpoint `POST /api/v1/auth/register` dengan rate limiter |
| `src/components/auth/auth-shell.tsx` | Layout editorial kartu auth + switcher bahasa `ID`/`EN` |
| `src/components/auth/login-form.tsx` | Form login klien (Credentials + Google kondisional) |
| `src/components/auth/register-form.tsx` | Form registrasi klien + auto sign-in pasca-daftar |
| `src/app/[locale]/login/page.tsx` | Halaman login bilingual `/[locale]/login` |
| `src/app/[locale]/register/page.tsx` | Halaman registrasi bilingual `/[locale]/register` |
| `tests/unit/auth-password-credentials.test.ts` | Unit test Kategori A, B, D, F (`9` test) |
| `tests/unit/auth-register-rbac.test.ts` | Unit test Kategori C & E (`7` test) |
| `tests/unit/auth-ui.test.tsx` | Unit test Kategori G UI bilingual (`5` test) |
| `docs/reports/PHASE_1.6_IMPLEMENTATION_REPORT.md` | Laporan implementasi Phase 1.6 ini |

### File yang Dimodifikasi
| File | Perubahan |
|---|---|
| `package.json`, `pnpm-lock.yaml` | Penambahan `next-auth@5.0.0-beta.32` & `@auth/prisma-adapter@2.11.3` |
| `.env.example` | Penambahan `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`, serta dokumentasi dev callback URL |
| `src/config/env.ts` | Penambahan validasi berpasangan `AUTH_GOOGLE_ID` & `AUTH_GOOGLE_SECRET` |
| `messages/id.json`, `messages/en.json` | Penambahan namespace `auth` lengkap (ID & EN) |
| `vitest.config.ts` | Penambahan `server.deps.inline: ["next-auth"]` untuk resolusi ESM `next/server` |
| `docs/README.md` | Penambahan entri `PHASE_1.6_IMPLEMENTATION_REPORT.md` |

---

## 4. Hasil Verifikasi

### A. Static, Unit Tests, & Production Build (Terverifikasi setelah edit kode terakhir)

Dijalankan berurutan dengan `$env:DATABASE_URL="postgresql://knowvia:knowvia_dev_password@localhost:5432/knowvia?schema=public"` (untuk validasi Prisma CLI tanpa `.env` lokal):

| Pemeriksaan | Perintah | Status | Detail Observasi |
|---|---|---|---|
| Prisma Validate | `pnpm db:validate` | **PASS** | `prisma\schema.prisma` valid (exit `0`) |
| Prisma Generate | `pnpm db:generate` | **PASS** | Prisma Client `v6.19.3` ter-generate (exit `0`) |
| TypeScript | `pnpm typecheck` | **PASS** | `tsc --noEmit` selesai tanpa error (exit `0`) |
| ESLint | `pnpm lint` | **PASS** | `eslint .` selesai dengan 0 error dan 0 warning (exit `0`) |
| Unit Test Suite | `pnpm test` | **PASS** | `12` file test lulus, `60/60` test lulus (`21` test baru Phase 1.6 + `39` test Phase 1.1–1.5; menggunakan mock/in-memory doubles untuk DB/Redis/NextAuth client) |
| Production Build | `pnpm build` | **PASS** | `Next.js 15.5.29` kompilasi sukses (`26.5s`), 10/10 halaman statis, route `/api/auth/[...nextauth]` & `/api/v1/auth/register` terbentuk (exit `0`) |

### B. Runtime Integration Verification

| Pemeriksaan | Status | Keterangan |
|---|---|---|
| Migrasi & seed live PostgreSQL untuk `User`/`Role`/`UserRole`/`Account` | **BLOCKED** | Docker Desktop dan service PostgreSQL lokal belum aktif di mesin ini |
| Round-trip login Credentials & session cookie pada browser/HTTP nyata | **BLOCKED** | Membutuhkan PostgreSQL + server Next.js runtime aktif |
| Rate limiter `POST /api/v1/auth/register` melawan Redis 7 nyata | **BLOCKED** | Membutuhkan Redis lokal aktif |
| Alur live Google OAuth consent & `events.createUser` | **BLOCKED** | Tidak ada kredensial `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET` dan koneksi eksternal |

---

## 5. Catatan & Keterbatasan Diketahui

1. **Prerendering Halaman Auth Saat Build (`● (SSG)`):** Pada output `next build`, `/[locale]/login` dan `/[locale]/register` masih ter-build sebagai `● (SSG)` untuk `id` dan `en` karena `src/app/[locale]/layout.tsx` mengekspor `generateStaticParams()`. Apabila tombol Google OAuth perlu berubah secara dinamis per container runtime tanpa rebuild ketika `AUTH_GOOGLE_*` disuntikkan setelah build, pertimbangkan memanggil `await connection()` dari `next/server` pada `login/page.tsx` dan `register/page.tsx` saat penyebaran Phase 2+.
2. **Belum Ada Endpoint Admin Bisnis:** Sesuai batas scope, belum ada rute `/api/v1/admin/*` yang dibuat; guard `withAdminGuard`, `requireAdmin`, dan `requireAdminOrEditor` sudah siap dipakai oleh modul admin pada Phase 2+.
3. **Verifikasi Runtime Terbuka:** Seluruh pengujian runtime nyata (login user seeded `reader@knowvia.local` / `editor@knowvia.local` / `admin@knowvia.local`, transaksi `POST /api/v1/auth/register`, dan callback Google OAuth) wajib dijalankan begitu Docker Compose (PostgreSQL + Redis + MinIO) diaktifkan.

---

## 6. Addendum Verifikasi Runtime & RBAC (15 Desember 2026)

Setelah layanan **PostgreSQL 16**, **Redis 7**, **HTTP server (`next start`)**, dan **Chromium** tersedia di lingkungan lokal, verifikasi menyeluruh RBAC Phase 1.6 dilaksanakan pada **15 Desember 2026** dan dicatat lengkap pada [`PHASE_1_RBAC_VERIFICATION_REPORT.md`](./PHASE_1_RBAC_VERIFICATION_REPORT.md) dengan verdict **`PASS WITH MINOR ISSUES`**.

> **Catatan Batas Dokumen:** Hasil ini merupakan bukti verifikasi khusus komponen **Phase 1.6 (Auth.js v5 & RBAC)** dan **tidak menggantikan ataupun mengubah verdict keseluruhan** [`PHASE_1_VERIFICATION_REPORT.md`](./PHASE_1_VERIFICATION_REPORT.md) (yang tetap merangkum Phase 1 Verification Gate awal per 2026-12-14). Alur live **Google OAuth** tetap berstatus **`BLOCKED`** karena kredensial OAuth tidak dikonfigurasi.

### A. Ringkasan Bukti Pengujian RBAC (15 Desember 2026)
- **Kualitas Statis & Unit Test:** `pnpm typecheck` (`tsc --noEmit`) **PASS**, `pnpm lint` (`eslint .`) **PASS**, dan `pnpm test` (`vitest run`) **92/92 unit test lulus** pada 16 file test (termasuk 10 test pada `tests/unit/auth-register-rbac.test.ts`).
- **Lingkungan Runtime Uji:** PostgreSQL 16, Redis 7, server Next.js (`next start` + `/api/v1/health` HTTP `200`), dan browser Chromium nyata menggunakan akun demo `reader@knowvia.local` (`USER`), `editor@knowvia.local` (`EDITOR`), dan `admin@knowvia.local` (`ADMIN`).
- **Cakupan Keamanan Terverifikasi:**
  - Akses tak terautentikasi ditolak dengan **HTTP `401`** (`UNAUTHORIZED`).
  - Akses tidak berwenang (`USER` ke guard Editorial/Admin, `EDITOR` ke guard Admin) ditolak dengan **HTTP `403`** (`FORBIDDEN`).
  - Manipulasi klaim role JWT (`USER` mengaku `["ADMIN","EDITOR"]`, `EDITOR` mengaku `["ADMIN"]`) tetap ditolak **HTTP `403`** karena otorisasi memverifikasi tabel `UserRole -> Role` langsung di PostgreSQL.
  - Perubahan role langsung di database (penurunan `ADMIN → USER` dan kenaikan ke `EDITOR`) berefek seketika pada sesi JWT tak kedaluwarsa yang sama.
  - Kegagalan koneksi database memicu mekanisme *fail-closed* **HTTP `503`** (`SERVICE_UNAVAILABLE`) meskipun JWT mengklaim `ADMIN`.
  - Registrasi publik (`POST /api/v1/auth/register`) menolak payload manipulasi `role` atau `roles` dengan **HTTP `400`** (`VALIDATION_ERROR`).

### B. Ringkasan Permission Matrix Terverifikasi (Phase 1.6)

| Resource / Guard | `USER` | `EDITOR` | `ADMIN` | Catatan |
|---|---|---|---|---|
| **Public Explore** (`GET /id`, `/en`) | `ALLOW` (`200`) | `ALLOW` (`200`) | `ALLOW` (`200`) | Live HTTP + Chromium |
| **Public Deep Dive** (`GET /api/v1/deep-dives/[slug]`) | `ALLOW` (`200`) | `ALLOW` (`200`) | `ALLOW` (`200`) | Hanya status `PUBLISHED` |
| **Own Workspace** (`requireAuth()`) | `ALLOW` | `ALLOW` | `ALLOW` | Terverifikasi di level guard; endpoint HTTP tersedia pada Phase 3 & 5 |
| **Editorial Management** (`withAdminGuard` `ADMIN/EDITOR`) | `DENY` (`403`) | `ALLOW` (`200`) | `ALLOW` (`200`) | Terverifikasi di guard & live DB; endpoint HTTP tersedia pada Phase 4 |
| **Administrative Management** (`withAdminGuard` `ADMIN`) | `DENY` (`403`) | `DENY` (`403`) | `ALLOW` (`200`) | Terverifikasi di guard & live DB; endpoint HTTP tersedia pada Phase 6 |

### C. Tiga Catatan Minor dari Verifikasi RBAC
1. **Menu `Studio Editorial` pada UI header/drawer (`getHeaderSessionUser()`):** Masih membaca role dari JWT untuk kebutuhan tampilan navigasi, sehingga tampilan tautan UI dapat tertinggal hingga JWT kedaluwarsa apabila role dicabut di database (otorisasi backend tetap aman via pengecekan PostgreSQL langsung).
2. **Salt akun demo dev pada `buildDemoUsers()`:** Pada saat verifikasi 15 Desember 2026 tercatat ketiga akun demo berbagi salt `scrypt` yang sama; temuan ini ditindaklanjuti langsung pada refinement demo salt di `prisma/seed-data.ts` (lihat [`PHASE_1.6_FINAL_REFINEMENT_REPORT.md`](./PHASE_1.6_FINAL_REFINEMENT_REPORT.md)).
3. **Endpoint bisnis Editorial, Admin, dan Workspace belum tersedia di Phase 1:** Sesuai batas cakupan Phase 1, rute HTTP `/api/v1/lab/*`, `/api/v1/workspace/*`, dan `/api/v1/admin/*` (termasuk pengujian IDOR lintas kepemilikan workspace) masuk pada Phase 2–6.

---

## 7. Kesiapan Fase Berikutnya

Fondasi Auth.js v5 dan RBAC telah terimplementasi sesuai blueprint teknis **v1.1.2**, lolos pemeriksaan statis, unit test (`92/92`), serta verifikasi RBAC runtime (PostgreSQL 16 + Redis 7 + Chromium) dengan verdict **`PASS WITH MINOR ISSUES`**, dan siap dilanjutkan ke pengembangan domain Phase 2+.
