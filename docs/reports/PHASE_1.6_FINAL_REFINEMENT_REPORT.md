# PHASE 1.6 FINAL REFINEMENT REPORT — RBAC DOCUMENTATION & DEMO SALT
## Knowvia — *A pathway to knowledge.*

**Tanggal:** 15 Desember 2026  
**Direktori Proyek:** `D:\Website\knowvia`  
**Blueprint Acuan:** `docs/architecture/TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md`  
**Final Verdict:** **PASS WITH MINOR ISSUES**

---

## 1. Executive Summary

Refinement akhir **Phase 1.6** telah diselesaikan sebelum Knowvia melangkah ke **Phase 2 — Research Library & External Paper Providers**, mencakup dua sasaran utama tanpa mengubah arsitektur autentikasi maupun otorisasi:

1. **Dokumentasi Verifikasi RBAC Phase 1.6:** Seluruh hasil pengujian RBAC tanggal **15 Desember 2026** (unit test `92/92`, `typecheck`, `lint`, integrasi langsung PostgreSQL 16, Redis 7, server HTTP `next start`, dan Chromium untuk akun `USER`, `EDITOR`, `ADMIN`) telah didokumentasikan pada [`PHASE_1_RBAC_VERIFICATION_REPORT.md`](./PHASE_1_RBAC_VERIFICATION_REPORT.md) dan direferensikan melalui addendum khusus di [`PHASE_1.6_IMPLEMENTATION_REPORT.md`](./PHASE_1.6_IMPLEMENTATION_REPORT.md). Verdict laporan RBAC tetap **`PASS WITH MINOR ISSUES`**, dan verdict keseluruhan Verification Gate awal pada [`PHASE_1_VERIFICATION_REPORT.md`](./PHASE_1_VERIFICATION_REPORT.md) **tidak diubah**.
2. **Perbaikan Salt Unik Akun Demo:** Fungsi `buildDemoUsers()` di [`prisma/seed-data.ts`](../../prisma/seed-data.ts) sebelumnya memanggil `hashPasswordScrypt(password)` satu kali dan membagikan hash/salt yang sama untuk ketiga akun demo (`reader@knowvia.local`, `editor@knowvia.local`, `admin@knowvia.local`). Implementasi telah diperbarui agar setiap akun demo menerima salt kriptografis acak `randomBytes(16)` yang unik, dan ketiga akun di database lokal telah dirotasi secara aman serta lulus pengujian ulang 2x idempotent re-seed dan login Chromium.

---

## 2. Perubahan Dokumentasi yang Dilakukan

| Dokumen | Perubahan | Catatan Batasan |
|---|---|---|
| [`docs/reports/PHASE_1.6_IMPLEMENTATION_REPORT.md`](./PHASE_1.6_IMPLEMENTATION_REPORT.md) | Menambahkan **Bagian 6 — Addendum Verifikasi Runtime & RBAC (15 Desember 2026)** yang merangkum hasil uji unit (`92/92`), `typecheck`, `lint`, runtime PostgreSQL 16 + Redis 7 + HTTP + Chromium (`USER`, `EDITOR`, `ADMIN`), akses `401`/`403`, penolakan manipulasi klaim JWT, perubahan role langsung di DB, fail-closed `503`, penolakan injeksi role saat registrasi (`400`), ringkasan Permission Matrix, dan 3 catatan minor. | Tidak menggantikan ataupun mengubah verdict `D. BLOCKED` pada [`PHASE_1_VERIFICATION_REPORT.md`](./PHASE_1_VERIFICATION_REPORT.md) maupun mengubah verdict `PASS WITH MINOR ISSUES` pada [`PHASE_1_RBAC_VERIFICATION_REPORT.md`](./PHASE_1_RBAC_VERIFICATION_REPORT.md). |
| [`docs/reports/PHASE_1.6_FINAL_REFINEMENT_REPORT.md`](./PHASE_1.6_FINAL_REFINEMENT_REPORT.md) | Laporan hasil refinement akhir Phase 1.6 ini. | — |
| [`docs/README.md`](../README.md) | Menambahkan indeks untuk `PHASE_1.6_FINAL_REFINEMENT_REPORT.md` pada tabel dokumen dan struktur pohon folder. | — |

---

## 3. File Kode yang Berubah

Perubahan kode dijaga seminimal mungkin dan hanya menyentuh logika seed akun demo serta unit test-nya:

| File | Perubahan |
|---|---|
| [`prisma/seed-data.ts`](../../prisma/seed-data.ts) | Menghapus penggunaan variabel tunggal `const passwordHash = hashPasswordScrypt(password)` di dalam `buildDemoUsers()` dan memanggil `hashPasswordScrypt(password)` secara terpisah untuk masing-masing objek akun (`reader@knowvia.local`, `editor@knowvia.local`, `admin@knowvia.local`). |
| [`tests/unit/seed.test.ts`](../../tests/unit/seed.test.ts) | Mengimpor `verifyPassword` dari `@/lib/auth/password`, memverifikasi `3` salt 32-hex yang berbeda (`salts.size === 3`), `3` hash berbeda (`hashes.size === 3`), serta memastikan `verifyPassword()` menerima password demo yang benar (`true`) dan menolak password salah (`false`) untuk tiap akun. |

---

## 4. Penjelasan Perbaikan Salt

- **Mekanisme & Format Hash:** Baik `hashPassword()` di `src/lib/auth/password.ts` maupun `hashPasswordScrypt()` di `prisma/seed-data.ts` menggunakan modul bawaan `node:crypto` (`randomBytes(16).toString("hex")` + `scrypt(..., 64)`) dengan format penyimpanan kanonis `scrypt$<saltHex32>$<derivedKeyHex128>`.
- **Masalah Awal:** Di `buildDemoUsers(password)`, `hashPasswordScrypt(password)` hanya dipanggil sekali sebelum membentuk array 3 user, sehingga ketiga akun demo di PostgreSQL tercatat memiliki awalan salt yang sama (`84cb7e...`, `uniqueSaltCount: 1`).
- **Solusi & Kompatibilitas:**
  1. Memanggil `hashPasswordScrypt(password)` per akun di `buildDemoUsers()` agar tiap eksekusi `prisma/seed.ts` di lingkungan baru selalu menghasilkan 3 salt unik (`randomBytes(16)`).
  2. Karena `prisma/seed.ts` menggunakan `user.upsert({ update: {} })` (agar tidak menimpa password pengguna pada seed ulang), untuk database lokal yang sudah terlanjur ter-seed dengan salt sama dilakukan rotasi `passwordHash` secara transaksional **khusus untuk 3 akun demo** setelah memastikan hash lama cocok dengan `getDemoSeedPassword()`. ID akun, relasi `UserRole -> Role`, dan akun lain tetap utuh.
  3. Diuji dengan menjalankan `pnpm prisma db seed` **2 kali berturut-turut**: hasil mengonfirmasi bahwa ketiga salt unik tetap terjaga (`cb8c8dea...` untuk `ADMIN`, `01d747f0...` untuk `EDITOR`, `b50a88a3...` untuk `USER`) tanpa merusak relasi `User`, `UserRole`, atau `Role`.

---

## 5. Hasil Regression Testing

Seluruh pemeriksaan dijalankan **setelah** perubahan kode terakhir pada `prisma/seed-data.ts` dan `tests/unit/seed.test.ts`:

| Pemeriksaan | Hasil | Bukti Konkret |
|---|---|---|
| `pnpm typecheck` (`tsc --noEmit`) | **PASS** | Exit code `0`, `0` error |
| `pnpm lint` (`eslint .`) | **PASS** | Exit code `0`, `0` error/warning |
| `pnpm test` (`vitest run`) | **PASS** | **`16` file test, `92/92` test lulus**, termasuk pengujian keunikan salt + `verifyPassword()` pada `tests/unit/seed.test.ts` |
| Rotasi & Verifikasi Hash di PostgreSQL 16 | **PASS** | `uniqueSaltCount: 3` (`cb8c8dea...`, `01d747f0...`, `b50a88a3...`), format `scrypt$<32-hex>$<128-hex>` valid |
| Double Idempotent Seed (`pnpm prisma db seed` × 2) | **PASS** | Selesai tanpa error (`roles: 3, users: 3, ...`), relasi `User`/`UserRole`/`Role` utuh, dan 3 salt unik tetap terpelihara |
| Re-verifikasi Matriks RBAC Live PostgreSQL 16 | **PASS** | `ALL_LIVE_DB_RBAC_CHECKS_PASSED` (`401`, `USER`=`403`, `EDITOR`=`200` editorial/`403` admin, `ADMIN`=`200`, pemalsuan JWT=`403`, perubahan role langsung di DB seketika, fail-closed `503`) |
| Production Build (`next build` via `.next-verify`) | **PASS** | Exit code `0`, kompilasi sukses tanpa mengotori `tsconfig.json` |
| Uji Login & Penolakan Password Salah via Chromium Nyata | **PASS** | `ALL_DEMO_SALT_LOGIN_REGRESSION_PASSED` — untuk ketiga akun demo, password salah ditolak dengan `"Email atau kata sandi tidak valid."` dan password benar login ke `/id` dengan sesi role akurat |

---

## 6. Status Kompatibilitas Login Akun Demo

| Email Akun Demo | Role DB | Salt Unik (Prefix 8-Hex) | Password Salah Ditolak (`verifyPassword` + Browser) | Password Benar Diterima (`verifyPassword` + Browser) | Sesi `/api/auth/session` & Menu UI | Status |
|---|---|---|---|---|---|---|
| `reader@knowvia.local` | `USER` | `b50a88a3...` | **PASS** (`false` / alert error) | **PASS** (`true` / redirect `/id`) | `roles: ["USER"]`, `Studio Editorial` tersembunyi | **Kompatibel Penuh** |
| `editor@knowvia.local` | `EDITOR` | `01d747f0...` | **PASS** (`false` / alert error) | **PASS** (`true` / redirect `/id`) | `roles: ["EDITOR"]`, `Studio Editorial` tampil | **Kompatibel Penuh** |
| `admin@knowvia.local` | `ADMIN` | `cb8c8dea...` | **PASS** (`false` / alert error) | **PASS** (`true` / redirect `/id`) | `roles: ["ADMIN"]`, `Studio Editorial` tampil | **Kompatibel Penuh** |

---

## 7. Konfirmasi Tidak Ada Perubahan Autentikasi & RBAC

Dikonfirmasi bahwa tidak ada perubahan apa pun pada:
- Konfigurasi **Auth.js v5** (`src/lib/auth/auth.ts`, `src/lib/auth/auth.config.ts`, `src/app/api/auth/[...nextauth]/route.ts`)
- Mekanisme login, logout, dan registrasi (`src/lib/auth/credentials.ts`, `src/lib/auth/register.ts`, `src/lib/auth/password.ts`, komponen UI auth)
- Guard RBAC berbasis query database langsung (`requireAuth`, `requireRole`, `requireAdmin`, `requireAdminOrEditor`, `withAdminGuard` pada `src/lib/auth/rbac.ts`)
- Struktur JWT, struktur session, permission matrix `USER`/`EDITOR`/`ADMIN`, schema Prisma, maupun file migrasi SQL.

Prinsip inti otorisasi Knowvia tetap dipertahankan penuh: seluruh otorisasi sensitif membaca role aktual dari database (`UserRole -> Role`), bukan mempercayai klaim role pada JWT.

---

## 8. Known Issues yang Masih Tersisa

1. **Tampilan menu `Studio Editorial` (`getHeaderSessionUser()`):** Masih membaca `session.user.roles` dari JWT untuk merender tautan navigasi di `SiteHeader`/`SiteFooter`. Apabila role user dicabut di database, tautan UI bisa tertinggal hingga JWT kedaluwarsa, meskipun akses backend tetap terlindungi (`403 FORBIDDEN`) oleh pengecekan PostgreSQL langsung.
2. **Endpoint Workspace, Editorial, dan Admin belum tersedia di Phase 1:** Rute HTTP `/api/v1/lab/*`, `/api/v1/workspace/*`, dan `/api/v1/admin/*` (beserta pengujian IDOR lintas kepemilikan workspace) dijadwalkan untuk implementasi pada **Phase 2–6**.
3. **Google OAuth runtime masih `BLOCKED`:** Kredensial `AUTH_GOOGLE_ID` dan `AUTH_GOOGLE_SECRET` belum dikonfigurasi pada environment lokal.

---

## 9. Final Verdict

**`PASS WITH MINOR ISSUES`**

Refinement Phase 1.6 selesai dan memenuhi seluruh *Definition of Done*: dokumentasi verifikasi RBAC lengkap tanpa memodifikasi verdict laporan terdahulu, ketiga akun demo memiliki salt `scrypt` unik yang tahan terhadap idempotent re-seed serta terverifikasi login/penolakan sandi salah di Chromium, seluruh regression test (`92/92`, `typecheck`, `lint`, live PostgreSQL RBAC) lulus tanpa menyentuh arsitektur Auth.js dan RBAC, dan Knowvia siap memasuki **Phase 2**.
