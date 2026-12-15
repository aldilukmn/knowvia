# LAPORAN INVESTIGASI & PERBAIKAN AUTENTIKASI LOGIN
## Knowvia — *A pathway to knowledge*

**Tanggal:** 2026-12-14  
**Direktori Proyek:** `D:\Website\knowvia`  
**Endpoint Terdampak:** `POST /api/auth/callback/credentials` (Auth.js v5)  
**Gejala:** Login dengan kredensial valid selalu menampilkan *"Email atau kata sandi tidak valid"* meskipun server merespons `POST /api/auth/callback/credentials? 200`.

---

## 1. Akar Masalah (*Root Cause*)

Reproduksi langsung terhadap `http://localhost:3000/api/auth/callback/credentials?` menemukan akar masalah pasti:

1. Ketika `LoginForm` memanggil `signIn("credentials", { email, password, redirect: false, redirectTo: safeCallbackUrl })`, klien `next-auth/react` (`5.0.0-beta.32`, di `node_modules/next-auth/react.js:159-163`) mengirim form-urlencoded ke `POST /api/auth/callback/credentials?` yang berisi:
   - `email`
   - `password`
   - `csrfToken`
   - `callbackUrl`
2. Auth.js v5 meneruskan **seluruh objek form** tersebut ke callback `Credentials.authorize(credentials)` di [`src/lib/auth/auth.ts`](../../src/lib/auth/auth.ts), yang memanggil `authorizeCredentials(rawCredentials)` di [`src/lib/auth/credentials.ts`](../../src/lib/auth/credentials.ts).
3. `authorizeCredentials()` langsung menjalankan `loginSchema.safeParse(rawCredentials)`, sedangkan `loginSchema` di [`src/lib/auth/validation.ts`](../../src/lib/auth/validation.ts) memakai **`.strict()`**.
4. Akibat `.strict()`, `loginSchema.safeParse()` selalu gagal dengan error Zod:
   ```text
   unrecognized_keys: [ 'csrfToken', 'callbackUrl', ... ]
   ```
   sehingga `authorizeCredentials()` langsung mengembalikan `null` **sebelum sempat melakukan query Prisma maupun memanggil `verifyPassword()`**.
5. Auth.js v5 mengembalikan respons HTTP `200` berisikan `{"url":"http://localhost:3000/id/login?error=CredentialsSignin&code=credentials"}` tanpa cookie sesi (`Set-Cookie` kosong), sehingga `LoginForm` membaca `result.error === "CredentialsSignin"` dan menampilkan *"Email atau kata sandi tidak valid."*
6. Unit test sebelumnya pada `tests/unit/auth-password-credentials.test.ts` hanya mengirim `{ email, password }` tanpa key metadata Auth.js (`csrfToken`, `callbackUrl`), sehingga mismatch ini tidak tertangkap saat unit test.

---

## 2. File yang Diubah dan Penjelasan

| File | Perubahan & Penjelasan |
|---|---|
| [`src/lib/auth/credentials.ts`](../../src/lib/auth/credentials.ts) | Pada `authorizeCredentials(rawCredentials, deps)`, mengekstrak secara eksplisit hanya field `{ email, password }` dari `rawCredentials` (bila berupa objek non-null) sebelum memanggil `loginSchema.safeParse(candidate)`. `loginSchema.strict()` tetap dipertahankan utuh untuk validasi ketat form dan payload, sementara key transport Auth.js v5 (`csrfToken`, `callbackUrl`, `redirect`, `json`) diabaikan secara aman. |
| [`tests/unit/auth-password-credentials.test.ts`](../../tests/unit/auth-password-credentials.test.ts) | Menambahkan unit test regresi di `Category B: Credentials Provider Authentication` yang mengirim objek beserta `csrfToken`, `callbackUrl`, `redirect`, dan `json` ke `authorizeCredentials()` untuk memastikan otentikasi tetap berhasil, email ternormalisasi, dan `passwordHash` tidak pernah dikembalikan. |

*(Tidak ada perubahan pada logika registrasi, `password.ts`, `auth.ts`, `auth.config.ts`, schema database, ataupun migrasi.)*

---

## 3. Perilaku Sebelum vs Sesudah (*Before / After*)

| Skenario | Sebelum Perbaikan | Sesudah Perbaikan |
|---|---|---|
| **Login kredensial valid (`POST /api/auth/callback/credentials?`)** | `loginSchema.strict()` gagal karena `csrfToken`/`callbackUrl`; `authorizeCredentials()` mengembalikan `null`; respons `200 {"url":".../id/login?error=CredentialsSignin&code=credentials"}`, tanpa cookie sesi; UI menampilkan *"Email atau kata sandi tidak valid."* | `{ email, password }` diekstrak; query Prisma & `verifyPassword()` berjalan; Auth.js menetapkan cookie `authjs.session-token` dan mengembalikan URL redirect target (`/id` pada `localhost:3000`) tanpa `error=`. |
| **Session (`GET /api/auth/session`)** | Selalu `null` karena login gagal | Mengembalikan objek session lengkap berisi `user.id`, `user.email`, dan `user.roles = ["USER"]` tanpa `passwordHash`. |
| **Password salah / email tidak terdaftar** | Sama-sama ditolak sebelum lookup (`CredentialsSignin`) | Lookup + verifikasi constant-time berjalan, tetap mengembalikan `error=CredentialsSignin` secara identik dan tidak menetapkan cookie sesi. |
| **Logout (`POST /api/auth/signout`)** | Tidak tercapai karena tidak ada sesi | Menghapus `authjs.session-token` (`Max-Age=0`) dan `GET /api/auth/session` kembali `null`. |

---

## 4. Perintah dan Hasil Pengujian

### A. Quality Gates & Unit Tests

| Pemeriksaan | Perintah | Hasil |
|---|---|---|
| TypeScript Strict | `pnpm --dir "D:\Website\knowvia" typecheck` | **`PASS`** (`exit 0`, `16.67s`) |
| ESLint | `pnpm --dir "D:\Website\knowvia" lint` | **`PASS`** (`exit 0`, `32.12s`) |
| Unit & API Tests | `pnpm --dir "D:\Website\knowvia" test` | **`PASS`** (`exit 0`, **15 file, 81/81 test lulus**, `30.83s`) |
| Production Build | `pnpm --dir "D:\Website\knowvia" build` | **`PASS`** (`exit 0`, `next build` `102.55s`) |

### B. Verifikasi Runtime End-to-End (Server Next.js + PostgreSQL 16 + Redis 7 Nyata)

Dijalankan pada server terisolasi `next dev -H 127.0.0.1 -p 3005` serta verifikasi tambahan pada `http://localhost:3000`:

1. **Login valid (`reg-verify-1797263883847@knowvia.local`):**
   - Port `3005`: `POST /api/auth/callback/credentials?` → HTTP **`200`**, `errorParam: null`, cookie `authjs.session-token` terpasang (`hasSessionCookie: true`).
   - Port `3000` (server dev aktif pengguna): `POST /api/auth/callback/credentials?` → HTTP **`200`**, `url: http://localhost:3000/id`, cookie `authjs.callback-url` & `authjs.session-token` terpasang.
2. **Verifikasi Session (`GET /api/auth/session`):**
   - HTTP **`200`**, `user.id = "9958e925-f8f9-46fa-ab0d-149d6a3a3c2d"`, `user.email = "reg-verify-1797263883847@knowvia.local"`, `user.roles = ["USER"]`, `hasPasswordHashField = false`.
3. **Password salah:**
   - HTTP **`200`** dengan `urlPath = "/id/login?error=CredentialsSignin&code=credentials"`, `hasSessionCookie = false`.
4. **Email tidak terdaftar:**
   - HTTP **`200`** dengan respons identik `urlPath = "/id/login?error=CredentialsSignin&code=credentials"`, `hasSessionCookie = false`.
5. **Pengenalan Session oleh RBAC / Protected Guard (`UserRole -> Role` di PostgreSQL):**
   - Pengecekan role berbasis `session.user.id` terhadap PostgreSQL mengembalikan `dbRoles = ["USER"]` (cocok dengan `session.user.roles`), mengizinkan akses role `USER`, dan menolak guard khusus `ADMIN` (`rejectsAdminOnly: true`).
6. **Logout (`POST /api/auth/signout`):**
   - HTTP **`200`**, cookie `authjs.session-token` dihapus, dan panggilan `GET /api/auth/session` setelah logout mengembalikan **`null`**.
7. **Registrasi eksisting + login langsung (`POST /api/v1/auth/register`):**
   - Pendaftaran akun baru (`login-fix-verify-1797265336222@knowvia.local`) berhasil dengan HTTP **`201`** (`roles: ["USER"]`), lalu langsung login dan menghasilkan sesi aktif dengan `user.id` yang sama (`idsMatch: true`) serta `roles: ["USER"]`.

---

## 5. Keterbatasan Tersisa (*Remaining Limitations*)

1. **Belum Ada Halaman UI Terproteksi & Menu Logout pada Shell Phase 1:** Route halaman khusus pengguna terautentikasi (`/my-research`, `/lab`, `/admin`) dan tautan aksi *Sign Out* di dropdown header masih merupakan cakupan fase implementasi berikutnya; saat ini session & guard (`requireAuth`, `requireRole`, `withAdminGuard`) dan endpoint `/api/auth/signout` sudah siap digunakan.
2. **Konfigurasi Statis `pages.signIn: "/id/login"` (`auth.config.ts`):** Ketika route UI terproteksi ditambahkan pada fase berikutnya, redirect otomatis Auth.js masih mengarah ke `/id/login` kecuali disesuaikan untuk mempertahankan locale aktif (`/en` vs `/id`).
3. **Google OAuth:** Masih nonaktif selama `AUTH_GOOGLE_ID` dan `AUTH_GOOGLE_SECRET` di `.env` kosong (kredensial eksternal belum disediakan).
