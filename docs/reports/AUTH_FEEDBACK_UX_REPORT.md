# Laporan Penyempurnaan UX: Feedback Autentikasi & Siklus Hidup Toast

**Proyek:** Knowvia — *A pathway to knowledge.*  
**Tanggal:** 15 Desember 2026  
**Status:** Selesai & Terverifikasi (Runtime Langsung + Regresi Penuh)

---

## 1. Ringkasan Eksekutif

Perbaikan ini menyelesaikan dua masalah UX pada alur autentikasi Knowvia tanpa menambah dependensi eksternal maupun mengubah logika backend Auth.js, registrasi, hashing password, JWT, atau RBAC:

1. **Notifikasi registrasi tidak lagi menempel permanen:** Banner statis berbasis query `?registered=1` pada halaman login telah diganti dengan sistem toast terpusat yang otomatis tertutup setelah `4500ms`, memiliki tombol tutup manual, dan membersihkan parameter `?registered=1` dari URL jika masih diakses secara langsung.
2. **Feedback kontekstual pada registrasi, login, dan logout:** Pengguna kini menerima notifikasi bilingual (`id` / `en`) yang tampil tepat satu kali setelah aksi berhasil dan tidak pernah muncul kembali setelah refresh halaman atau perpindahan rute berikutnya.

---

## 2. Akar Masalah (*Root Cause*)

### A. Masalah 1 — Notifikasi Registrasi Menempel Permanen
- Sebelumnya, `RegisterForm` (`src/components/auth/register-form.tsx`) mengarahkan alur fallback ke `/${locale}/login?registered=1` (dan tidak menampilkan feedback apa pun saat auto-login berhasil ke `/${locale}`).
- Halaman `LoginPage` (`src/app/[locale]/login/page.tsx`) meneruskan prop `registeredSuccess={resolvedSearchParams.registered === "1"}` secara statis ke `LoginForm`.
- `LoginForm` (`src/components/auth/login-form.tsx`) merender banner `<div role="status">` secara statis selama prop `registeredSuccess` bernilai `true` — tanpa timer auto-dismiss, tanpa tombol tutup manual, dan tanpa menghapus `?registered=1` dari URL browser. Akibatnya, notifikasi tetap bertahan bahkan setelah pengguna mencoba login berulang kali atau memuat ulang halaman.

### B. Masalah 2 — Tidak Ada Feedback Setelah Login Berhasil
- Proyek sebelumnya belum memiliki komponen atau provider toast/notifikasi bersama di `src/`.
- `LoginForm` dan `SiteHeader` (`handleSignOut`) langsung memanggil `router.push(...)` dan `router.refresh()` setelah autentikasi atau keluar berhasil tanpa memicu konfirmasi visual apa pun.

---

## 3. Arsitektur & Siklus Hidup Toast (`ToastProvider`)

Implementasi terpusat ditempatkan pada [`src/components/ui/toast.tsx`](../../src/components/ui/toast.tsx) dan dipasang satu kali di [`src/app/[locale]/layout.tsx`](../../src/app/[locale]/layout.tsx) di dalam `NextIntlClientProvider`.

### Fitur & Jaminan Siklus Hidup
- **Tanpa dependensi baru:** Menggunakan React Context + token semantik **Knowvia Design System v1.0.1** (`--bg-surface-elevated`, `--success`, `--success-soft`, `--success-border`, `--destructive`, `--destructive-soft`, `--destructive-border`, `--info`, `--info-soft`, `--info-border`) serta ikon `lucide-react` (`CheckCircle2`, `AlertCircle`, `Info`, `X`).
- **Durasi otomatis & penutupan manual:**
  - Notifikasi `success` dan `info` otomatis tertutup setelah `4500ms` (logout menggunakan `4000ms`).
  - Notifikasi `error` memiliki default `6000ms`.
  - Setiap kartu memiliki tombol tutup manual (`aria-label` menggunakan terjemahan `common.close`).
- **Deduplikasi & batas tampilan:** Setiap panggilan `toast()` memakai `id` deterministik (atau gabungan `variant + title + description`). Pemanggilan ulang dengan `id` yang sama mengganti item dan mereset timernya tanpa menumpuk duplikat. Maksimal `3` toast aktif ditampilkan bersamaan.
- **Pembersihan timer & bebas state basi antar-rute:**
  - Seluruh timeout disimpan dalam `timersRef` (`Map`) dan dibersihkan saat ditutup manual, diganti, terhapus oleh navigasi, maupun saat unmount.
  - `surviveNavigations` mengontrol perpindahan rute berbasis `usePathname()` (`next/navigation`): redirect autentikasi memakai `surviveNavigations: 1` agar toast tetap tampil tepat di halaman tujuan (`/[locale]/login` → `/[locale]` atau `/[locale]/register` → `/[locale]`), lalu otomatis dibersihkan pada navigasi berikutnya (`/[locale]` → halaman lain) sehingga tidak ada notifikasi basi.
  - Karena status toast hanya hidup di memori React (bukan query string URL atau `localStorage`/`sessionStorage`), refresh halaman (`F5`) tidak pernah memunculkan kembali notifikasi.
- **Aksesibilitas & tata letak responsif:**
  - `role="status"` + `aria-live="polite"` untuk `success`/`info`, dan `role="alert"` + `aria-live="assertive"` untuk `error` (`aria-atomic="true"`).
  - Kontainer berada di `bottom-4` (inset penuh di mobile dengan `inset-x-4`, pojok kanan bawah `max-w-sm` di desktop) dengan `pointer-events-none` pada wrapper agar tidak menutupi navbar atas maupun tombol form.
  - Hook `useToast()` menyediakan fallback *no-op* yang aman jika dipanggil di luar `ToastProvider` (menjaga kompatibilitas penuh pengujian komponen terisolasi).

---

## 4. Implementasi Feedback Autentikasi (ID & EN)

### Terjemahan Simetris (`messages/id.json` & `messages/en.json`)
Ditambahkan kunci simetris di bawah `auth.feedback`:

| Kunci | Bahasa Indonesia (`id`) | English (`en`) |
|---|---|---|
| `registerSuccessTitle` | `Selamat datang di Knowvia!` | `Welcome to Knowvia!` |
| `registerSuccessDescription` | `Akunmu berhasil dibuat. Mari mulai perjalanan menemukan pengetahuan baru.` | `Your account has been created. Let's begin your journey of discovering new knowledge.` |
| `loginSuccessTitle` | `Selamat datang kembali!` | `Welcome back!` |
| `loginSuccessDescription` | `Kamu berhasil masuk ke Knowvia. Selamat melanjutkan eksplorasi pengetahuan.` | `You have successfully signed in to Knowvia. Enjoy continuing your knowledge exploration.` |
| `logoutSuccessTitle` | `Anda berhasil keluar dari Knowvia.` | `You have successfully signed out of Knowvia.` |

### Alur Per Komponen
1. **Registrasi ([`src/components/auth/register-form.tsx`](../../src/components/auth/register-form.tsx)):**
   - Toast `"Selamat datang di Knowvia!"` hanya dipicu setelah `POST /api/v1/auth/register` mengembalikan `response.ok && payload?.success`.
   - Kegagalan registrasi (`409`, `429`, `503`, validasi field, error jaringan) hanya menampilkan alert/error inline tanpa memicu toast sukses.
   - Alur fallback jika auto-`signIn` gagal kini mengarah ke `/${locale}/login` tanpa `?registered=1`.
2. **Login ([`src/components/auth/login-form.tsx`](../../src/components/auth/login-form.tsx)):**
   - Banner statis `registeredSuccess` dihapus.
   - Jika halaman `/[locale]/login?registered=1` tetap dibuka langsung, `useEffect` (dengan `ref` guard) memicu toast registrasi satu kali dan langsung membersihkan `?registered=1` via `window.history.replaceState` sehingga refresh tidak mengulangnya.
   - Login kredensial yang berhasil memicu toast `"Selamat datang kembali!"` dengan `surviveNavigations: 1`, lalu menjalankan `router.push(targetPath)` (tetap memakai `sanitizeCallbackUrl`) dan `router.refresh()`.
   - Login gagal hanya menampilkan `role="alert"` inline tanpa toast sambutan.
3. **Logout ([`src/components/layout/site-header.tsx`](../../src/components/layout/site-header.tsx)):**
   - Setelah `await signOut({ redirect: false })` selesai pada `handleSignOut()`, memicu toast info `"Anda berhasil keluar dari Knowvia."` (`durationMs: 4000`) lalu menutup drawer dan mengarahkan ke `/${locale}` tanpa mengganggu penghapusan sesi.

---

## 5. Daftar File yang Dibuat & Diubah

| Status | File | Ringkasan Perubahan |
|---|---|---|
| Baru | [`src/components/ui/toast.tsx`](../../src/components/ui/toast.tsx) | Implementasi `ToastProvider`, viewport responsif, dan hook `useToast()` |
| Diubah | [`src/app/[locale]/layout.tsx`](../../src/app/[locale]/layout.tsx) | Pemasangan `ToastProvider` di level locale layout |
| Diubah | [`messages/id.json`](../../messages/id.json) | Penambahan kunci `auth.feedback.*` Bahasa Indonesia |
| Diubah | [`messages/en.json`](../../messages/en.json) | Penambahan kunci `auth.feedback.*` Bahasa Inggris |
| Diubah | [`src/components/auth/register-form.tsx`](../../src/components/auth/register-form.tsx) | Trigger toast sukses registrasi & penghapusan fallback `?registered=1` |
| Diubah | [`src/components/auth/login-form.tsx`](../../src/components/auth/login-form.tsx) | Penghapusan banner statis, cleanup `?registered=1`, dan trigger toast sukses login |
| Diubah | [`src/components/layout/site-header.tsx`](../../src/components/layout/site-header.tsx) | Trigger toast konfirmasi setelah `signOut` berhasil |
| Baru | [`tests/unit/toast.test.tsx`](../../tests/unit/toast.test.tsx) | 7 unit test siklus hidup toast, timer, navigasi, dan integrasi form/header |
| Baru | [`docs/reports/AUTH_FEEDBACK_UX_REPORT.md`](./AUTH_FEEDBACK_UX_REPORT.md) | Laporan implementasi & verifikasi ini |
| Diubah | [`docs/README.md`](../README.md) | Indeks laporan baru pada pusat dokumentasi |

---

## 6. Hasil Verifikasi

| Pemeriksaan | Hasil | Detail |
|---|---|---|
| `pnpm typecheck` | PASS | 0 error TypeScript |
| `pnpm lint` | PASS | 0 error/warning ESLint |
| `pnpm test` (Vitest) | PASS | `16` file test lulus (`89/89` test, termasuk paritas kunci i18n dan 7 test di `tests/unit/toast.test.tsx`) |
| Production Build (`next build` dengan `NEXT_DIST_DIR=.next-verify`) | PASS | Kompilasi sukses, 0 error, `tsconfig.json` tetap bersih |
| Regresi Playwright E2E (`tests/e2e/`, `KNOWVIA_E2E_SEED_FIXTURE=1`) | PASS | `25/25` skenario lulus (`explore-deep-dive` & `frontend-foundation`) |
| Verifikasi Live Chromium (server `next start` + PostgreSQL 16 + Redis 7, tanpa fixture) | PASS | `8/8` skenario lulus dengan 0 error console/halaman tak terduga |

### Rincian 8 Skenario Live Browser (Chromium)
1. **Registrasi sukses (`/id/register` → `/id`):** 1 toast `"Selamat datang di Knowvia!"` + deskripsi tampil, URL bersih (`/id`), dan toast otomatis hilang dalam `< 5.2` detik.
2. **Registrasi gagal (email duplikat):** Alert error `"Email ini sudah terdaftar..."` tampil di form, 0 toast sukses muncul.
3. **Login sukses (`/id/login` → `/id`):** 1 toast `"Selamat datang kembali!"` + deskripsi tampil di homepage, URL bersih (`/id`).
4. **Refresh homepage setelah login (`page.reload()`):** Navbar terautentikasi tetap terjaga, toast sambutan tidak muncul ulang (`count = 0`).
5. **Login gagal (password salah):** Alert error `"Email atau kata sandi tidak valid."` tampil, 0 toast sambutan muncul.
6. **Logout sukses:** Navbar kembali ke mode tamu (`Masuk`/`Daftar`), 1 toast `"Anda berhasil keluar dari Knowvia."` tampil dan otomatis tertutup; tidak muncul ulang setelah refresh.
7. **Navigasi antarpages & URL warisan `/id/login?registered=1`:** Toast logout dibersihkan saat berpindah ke halaman Deep Dive, serta kunjungan langsung `/id/login?registered=1` membersihkan parameter `?registered=1` dari URL dan menutup toast otomatis tanpa menempel permanen.
8. **Viewport mobile (`390×844`):** Toast login terbaca utuh tanpa horizontal overflow (`scrollWidth <= 390`) dan posisinya di bawah layar tidak menutupi kontrol header atas (`toastBox.y > headerBox.y + headerBox.height`).

---

## 7. Batasan & Catatan Lanjutan

- **Full-page OAuth redirect:** Jika penyedia Google OAuth diaktifkan di lingkungan produksi nanti, callback OAuth melakukan redirect sisi server penuh (bukan `router.push` klien), sehingga notifikasi pasca-OAuth memerlukan mekanisme flash cookie sisi server apabila dibutuhkan di masa depan.
- **Server development aktif lokal:** Jika `pnpm dev` masih berjalan sejak sebelum perubahan ini, restart dev server agar bundle klien di `.next/` ikut terbarui dengan komponen toast terbaru.
