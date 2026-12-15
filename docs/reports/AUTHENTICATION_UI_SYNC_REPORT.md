# LAPORAN PERBAIKAN SINKRONISASI UI & SESI AUTENTIKASI
## Knowvia — *A pathway to knowledge*

**Tanggal:** 2026-12-14  
**Direktori Proyek:** `D:\Website\knowvia`  
**Cakupan:** Sinkronisasi sesi Auth.js v5 pada `PublicShell`, `SiteHeader`, `SiteFooter`, halaman Explore, halaman Deep Dive, dan proteksi akses halaman `/login` & `/register` saat sudah terautentikasi.

---

## 1. Akar Masalah (*Root Cause*)

Meskipun backend Auth.js v5 (`POST /api/auth/callback/credentials`, `GET /api/auth/session`, `auth()`) sudah membentuk sesi JWT dan cookie `authjs.session-token` dengan benar, antarmuka pengguna tidak tersinkronisasi karena tiga celah berikut:

1. **`PublicShell` tidak pernah menerima data sesi dari Server Components:**
   - Komponen `SiteHeader` ([`site-header.tsx`](../../src/components/layout/site-header.tsx)) sejak awal sudah menerima prop opsional `user?: HeaderUserSummary | null` dan memiliki cabang tampilan menu akun terautentikasi.
   - Namun seluruh pemanggil `PublicShell` ([`src/app/[locale]/page.tsx`](../../src/app/%5Blocale%5D/page.tsx), [`src/app/[locale]/deep-dive/[slug]/page.tsx`](../../src/app/%5Blocale%5D/deep-dive/%5Bslug%5D/page.tsx), dan [`src/app/[locale]/deep-dive/[slug]/not-found.tsx`](../../src/app/%5Blocale%5D/deep-dive/%5Bslug%5D/not-found.tsx)) merender `<PublicShell>` **tanpa memanggil `auth()` di server dan tanpa meneruskan prop `user`**, sehingga `user` selalu bernilai `null` pada setiap halaman publik meskipun cookie sesi aktif.
   - Komponen [`SiteFooter`](../../src/components/layout/site-footer.tsx) juga selalu menampilkan tautan `"Masuk"` dan `"Daftar"` tanpa memeriksa status pengguna.
2. **Belum adanya aksi Logout (`signOut`) & tampilan akun mobile pada `SiteHeader`:**
   - Dropdown akun desktop tidak memiliki tombol *"Keluar"* / *"Sign out"* dan menampilkan entri `Studio Editorial` kepada semua role termasuk `USER`.
   - Drawer navigasi mobile/tablet (`Sheet`) menyembunyikan tombol login/register ketika `user` ada, tetapi tidak menampilkan ringkasan akun maupun tombol Logout.
3. **Halaman `/[locale]/login` dan `/[locale]/register` tidak memeriksa sesi aktif:**
   - Pengguna yang sudah masuk tetap dapat membuka kembali halaman `/id/login` atau `/id/register` alih-alih diarahkan ke halaman tujuan terautentikasi (`safeCallbackUrl`, default `/${activeLocale}`).

---

## 2. Daftar File yang Diubah

| Jenis | File | Ringkasan Perubahan |
|---|---|---|
| **Created** | [`src/lib/auth/session.ts`](../../src/lib/auth/session.ts) | Helper server-side `getOptionalSession()` dan `getHeaderSessionUser()` untuk membaca sesi Auth.js v5 secara aman dengan least-privilege field allowlist (`id`, `name`, `email`, `image`, `roles`). |
| **Modified** | [`messages/id.json`](../../messages/id.json) & [`messages/en.json`](../../messages/en.json) | Penambahan key simetris `nav.logout`, `nav.loggingOut`, dan `nav.signedInAs`. |
| **Modified** | [`src/components/layout/site-header.tsx`](../../src/components/layout/site-header.tsx) | Menampilkan detail user + email pada dropdown akun, memfilter item `adminStudio` hanya untuk `ADMIN`/`EDITOR`, menambahkan tombol Logout (`signOut({ redirect: false })` + `router.push` + `router.refresh()`), serta ringkasan akun + tombol Logout di drawer mobile/tablet. |
| **Modified** | [`src/components/layout/site-footer.tsx`](../../src/components/layout/site-footer.tsx) | Menerima prop `user` dan menampilkan indikator *"Masuk sebagai ..."* sebagai pengganti tautan *"Masuk / Daftar"* saat pengguna sudah login. |
| **Modified** | [`src/components/layout/public-shell.tsx`](../../src/components/layout/public-shell.tsx) | Meneruskan prop `user` ke `<SiteHeader user={user} />` dan `<SiteFooter user={user} />`. |
| **Modified** | [`src/app/[locale]/page.tsx`](../../src/app/%5Blocale%5D/page.tsx) | Memanggil `getHeaderSessionUser()` di server dan meneruskan `user={sessionUser}` ke `<PublicShell>`. |
| **Modified** | [`src/app/[locale]/deep-dive/[slug]/page.tsx`](../../src/app/%5Blocale%5D/deep-dive/%5Bslug%5D/page.tsx) | Memanggil `getHeaderSessionUser()` secara paralel dan meneruskan `user={sessionUser}` ke `<PublicShell>`. |
| **Modified** | [`src/app/[locale]/deep-dive/[slug]/not-found.tsx`](../../src/app/%5Blocale%5D/deep-dive/%5Bslug%5D/not-found.tsx) | Dikonversi ke async Server Component agar juga menyertakan `user={sessionUser}` pada `<PublicShell>`. |
| **Modified** | [`src/app/[locale]/login/page.tsx`](../../src/app/%5Blocale%5D/login/page.tsx) | Memeriksa `getOptionalSession()`; bila sudah terautentikasi langsung memanggil `redirect(safeCallbackUrl)`. |
| **Modified** | [`src/app/[locale]/register/page.tsx`](../../src/app/%5Blocale%5D/register/page.tsx) | Memeriksa `getOptionalSession()`; bila sudah terautentikasi langsung memanggil `redirect(safeCallbackUrl)`. |
| **Modified** | [`tests/unit/ui-foundation.test.tsx`](../../tests/unit/ui-foundation.test.tsx) | Menambahkan unit test navbar & footer terautentikasi, visibilitas `Studio Editorial` berbasis role, dan eksekusi Logout `signOut`. |
| **Created** | [`docs/reports/AUTHENTICATION_UI_SYNC_REPORT.md`](./AUTHENTICATION_UI_SYNC_REPORT.md) | Laporan ini. |
| **Modified** | [`docs/README.md`](../README.md) | Menambahkan tautan indeks ke laporan ini. |

---

## 3. Detail Implementasi

1. **Server-Side Session Propagation tanpa Duplikasi State:**
   - Alih-alih menambah client store baru atau membungkus seluruh aplikasi dengan client `SessionProvider`, `getHeaderSessionUser()` memanggil `auth()` langsung di Server Component pada setiap halaman dinamis (`export const dynamic = "force-dynamic"`).
   - Data sesi yang diteruskan ke komponen Client (`SiteHeader`, `SiteFooter`) dibatasi strictly pada `id`, `name`, `email`, `image`, dan `roles` — tanpa `passwordHash`, `AUTH_SECRET`, maupun token OAuth.
   - `getOptionalSession()` membungkus pemanggilan `auth()` dalam `try/catch` agar halaman publik tetap aman apabila env server belum aktif atau pada skenario rendering terisolasi.
2. **Sinkronisasi Klien Pasca-Login & Logout:**
   - Saat login berhasil di `LoginForm` (`router.push(targetPath)` + `router.refresh()`), Server Component halaman tujuan langsung membaca cookie `authjs.session-token` yang baru dibuat sehingga navbar otomatis berganti ke menu akun tanpa perlu refresh manual.
   - Saat tombol `Keluar` / `Sign out` ditekan pada `SiteHeader`, `signOut({ redirect: false })` menghapus cookie sesi melalui `/api/auth/signout`, lalu `router.push("/" + locale)` + `router.refresh()` memperbarui shell server ke state guest.
3. **Proteksi Halaman Auth untuk Pengguna Sudah Login:**
   - `/[locale]/login` dan `/[locale]/register` memanggil `getOptionalSession()` sebelum merender form dan melakukan `redirect(safeCallbackUrl)` apabila sesi aktif, menjaga tetap di locale aktif pengguna (`/id` atau `/en`).

---

## 4. Perilaku Sebelum vs Sesudah (*Before / After*)

| Kondisi | Sebelum Perbaikan | Sesudah Perbaikan |
|---|---|---|
| **Setelah login berhasil & redirect ke `/id`** | Navbar tetap menampilkan tombol *"Masuk"* & *"Daftar"*; footer juga tetap menampilkan *"Masuk"* & *"Daftar"*. | Navbar langsung menyembunyikan *"Masuk"* & *"Daftar"* dan menampilkan menu akun dengan nama/inisial pengguna; footer menampilkan *"Masuk sebagai <Nama>"*. |
| **Refresh homepage (`/id`) & navigasi ke Deep Dive** | Navbar kembali/tetap menampilkan *"Masuk"* & *"Daftar"*. | Menu akun tetap tampil konsisten di seluruh rute publik. |
| **Membuka `/id/login` atau `/id/register` saat sudah login** | Form login / registrasi masih bisa dibuka dan diisi ulang. | Langsung diarahkan (`redirect`) kembali ke `safeCallbackUrl` (`/id`). |
| **Klik `Keluar` dari menu akun** | Belum tersedia tombol Logout di UI navbar/drawer. | Cookie sesi dihapus, navbar & footer kembali menampilkan *"Masuk"* dan *"Daftar"*, dan tetap logged out setelah refresh. |

---

## 5. Hasil Verifikasi State Guest & Authenticated

### A. Skenario Runtime Browser Nyata (Chromium Headless melawan `next start` port `3005` + PostgreSQL 16 + Redis 7, tanpa fixture)

| Skenario | Hasil Aktual | Status |
|---|---|---|
| **Open homepage as guest (`/id`)** | Tombol *"Masuk"* (`1`) dan *"Daftar"* (`1`) tampil di header; tombol *"Menu akun"* tidak ada (`0`) | **`PASS`** |
| **Login with valid credentials (`reg-verify-1797263883847@knowvia.local`)** | Mengarahkan ke `http://127.0.0.1:3005/id` | **`PASS`** |
| **After login (tanpa refresh manual)** | Tombol *"Masuk"* (`0`) dan *"Daftar"* (`0`) hilang; *"Menu akun"* langsung tampil dengan `"Runtime Verify User"` di header dan `"Masuk sebagai Runtime Verify User"` di footer | **`PASS`** |
| **Refresh homepage (`page.reload()`)** | *"Menu akun"* tetap terlihat (`true`), *"Masuk"* tidak tampil (`0`) | **`PASS`** |
| **Navigate to another page (`/id/deep-dive/spaced-retrieval-long-term-retention` dari PostgreSQL nyata)** | *"Menu akun"* tetap aktif (`true`), *"Masuk"* tidak tampil (`0`) | **`PASS`** |
| **Open `/id/login` and `/id/register` while authenticated** | Keduanya otomatis redirect kembali ke `http://127.0.0.1:3005/id` | **`PASS`** |
| **Logout via UI (`Menu akun` → `Keluar`)** | Role `USER` tidak melihat `"Studio Editorial"` (`false`); setelah klik `"Keluar"`, navbar kembali menampilkan *"Masuk"* (`1`) dan *"Menu akun"* hilang (`0`) | **`PASS`** |
| **Refresh after logout (`page.reload()`)** | Navbar tetap state guest (*"Masuk"* `1`, *"Menu akun"* `0`) dan `GET /api/auth/session` mengembalikan `null` | **`PASS`** |
| **Console / Page errors selama alur E2E** | `[]` (`0` error) | **`PASS`** |
| **Protected route guard as guest vs `USER` (RBAC server)** | Terverifikasi pada `tests/unit/auth-register-rbac.test.ts` (guest → `401 UNAUTHORIZED`; `USER` gagal `requireAdmin` → `403 FORBIDDEN`) dan verifikasi role PostgreSQL nyata (`dbRoles: ["USER"]`) | **`PASS`** |

### B. Quality Gates & Regresi Otomatis

| Pemeriksaan | Perintah | Hasil |
|---|---|---|
| TypeScript Strict | `pnpm --dir "D:\Website\knowvia" typecheck` | **`PASS`** (`exit 0`, `11.51s`) |
| ESLint | `pnpm --dir "D:\Website\knowvia" lint` | **`PASS`** (`exit 0`, `24.94s`) |
| Unit & API Tests | `pnpm --dir "D:\Website\knowvia" test` | **`PASS`** (`exit 0`, **15 file, 82/82 test lulus**, `26.35s`) |
| Production Build | `pnpm --dir "D:\Website\knowvia" build` | **`PASS`** (`exit 0`, `48.68s` pada build terakhir) |
| Playwright UI & Responsive Regression | `pnpm exec playwright test` *(mode fixture terkontrol `KNOWVIA_E2E_SEED_FIXTURE=1`, port terisolasi `3005`)* | **`PASS`** (`exit 0`, **25/25 Chromium test lulus**, `16.3s`) |

---

## 6. Keterbatasan Tersisa (*Remaining Limitations*)

1. **Tautan Workspace pada Dropdown Akun (`Research Lab`, `Riset Saya`, `Koleksi`, `Markah`, `Studio Editorial`):** Saat ini masih mengarah ke `/` sebagai placeholder navigasi Phase 1 sambil menunggu implementasi halaman modul workspace dan admin di Phase 2–6.
2. **Konfigurasi Statis `pages.signIn: "/id/login"`:** Tetap berlaku sebagai fallback internal Auth.js jika nantinya route UI terproteksi ditambahkan di luar login eksplisit.
3. **Catatan Server Dev Port `3000`:** Menjalankan `next build` menimpa artefak `.next/` milik proses `next dev` yang sedang berjalan pada port `3000`. Jika server `next dev` pada port `3000` masih terbuka sejak sebelum perbaikan, jalankan ulang `pnpm dev` (`Ctrl+C`, lalu `pnpm dev`) agar `.next` dev server kembali bersih.
