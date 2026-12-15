# Knowvia — Phase 1.1 Implementation Report
## Project Initialization & Dependencies

**Produk:** Knowvia (*A pathway to knowledge*)  
**Tanggal:** 2026-12-14  
**Target Direktori:** `D:\Website\knowvia` *(sebelumnya `D:\Website\research-platform`, telah diseragamkan pada audit identitas proyek)*  
**Acuan Utama:** [TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md](file:///d:/Website/knowvia/docs/architecture/TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md) & [TYPOGRAPHY_SYSTEM.md](file:///d:/Website/knowvia/docs/design-system/TYPOGRAPHY_SYSTEM.md)  
**Versi Design System:** `1.0.1`

---

## 1. Executive Summary

Implementasi **Phase 1.1 (Project Initialization & Dependencies)** untuk proyek **Knowvia** pada direktori `D:\Website\knowvia` telah selesai dilaksanakan secara incremental tanpa menghapus atau mengubah seluruh dokumen perencanaan (`TECHNICAL_IMPLEMENTATION_PLAN*.md`) maupun spesifikasi desain (`docs/design-system/*`). *(Pada audit konsistensi identitas pasca-Phase 1.1, nama folder proyek diseragamkan dari `research-platform` menjadi `knowvia` dan `name` pada `package.json` menjadi `"knowvia"`.)*

Fondasi aplikasi kini berjalan di atas **Next.js 15.5.29 (App Router)**, **React 19.3.1**, **TypeScript 5.9.3 (`strict: true`)**, **Tailwind CSS 4.3.5**, **shadcn/ui config (`components.json`)**, **`next-intl` 4.17.2** (`id` default, `en` sekunder), **Pino 10.4.0**, **Vitest 5.1.2**, **Playwright 1.66.0**, serta integrasi font self-hosted **Fontsource (`@fontsource-variable/google-sans-flex` `wght.css` dan `@fontsource/google-sans-code` `400.css`/`500.css`)**. Seluruh pemeriksaan `typecheck`, `lint`, `test`, `build`, dan HTTP probe dev server untuk `/`, `/id`, dan `/en` lulus tanpa error.

---

## 2. Environment Audit

Hasil audit environment lokal sebelum dan selama inisialisasi:

| Komponen | Hasil Observasi | Status |
|---|---|---|
| **OS** | Windows (`win32 x64`) | Terverifikasi |
| **Node.js** | `v24.16.0` | Siap |
| **npm** | `11.17.0` | Siap |
| **pnpm** | `12.18.0` | Package manager utama |
| **Git** | `git version 2.54.0.windows.1` *(direktori belum menjadi Git repo)* | Terdeteksi (`.git` tidak diinisialisasi otomatis) |
| **Target Directory** | `D:\Website\knowvia` berisi `docs/` dan 4 dokumen `TECHNICAL_IMPLEMENTATION_PLAN*.md` | Dipelihara utuh |

---

## 3. Project Structure

Struktur direktori proyek setelah Phase 1.1 selesai:

```text
knowvia/
├── .gitignore
├── components.json
├── eslint.config.mjs
├── next-env.d.ts                   (auto-generated saat build)
├── next.config.ts
├── package.json
├── playwright.config.ts
├── pnpm-lock.yaml                  (auto-generated oleh pnpm)
├── pnpm-workspace.yaml             (allowBuilds untuk pnpm v12)
├── postcss.config.mjs
├── tsconfig.json
├── vitest.config.ts
├── PHASE_1.1_IMPLEMENTATION_REPORT.md
├── docs/                           (tidak diubah)
├── messages/
│   ├── en.json
│   └── id.json
├── public/
│   ├── icons/.gitkeep
│   └── images/.gitkeep
├── src/
│   ├── middleware.ts
│   ├── app/
│   │   ├── globals.css
│   │   ├── layout.tsx
│   │   ├── page.tsx
│   │   └── [locale]/
│   │       ├── layout.tsx
│   │       └── page.tsx
│   ├── components/
│   │   └── ui/.gitkeep
│   ├── config/
│   │   └── site.ts
│   ├── i18n/
│   │   ├── navigation.ts
│   │   ├── request.ts
│   │   └── routing.ts
│   └── lib/
│       ├── logger.ts
│       └── utils.ts
└── tests/
    ├── setup.ts
    ├── e2e/.gitkeep
    └── unit/
        └── foundation.test.ts
```

### Daftar Perubahan File

- **Created (28 file sumber & konfigurasi + lockfile/`next-env.d.ts`):**
  `.gitignore`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `tsconfig.json`, `postcss.config.mjs`, `next.config.ts`, `eslint.config.mjs`, `vitest.config.ts`, `playwright.config.ts`, `components.json`, `next-env.d.ts`, `messages/id.json`, `messages/en.json`, `public/images/.gitkeep`, `public/icons/.gitkeep`, `src/components/ui/.gitkeep`, `src/config/site.ts`, `src/lib/utils.ts`, `src/lib/logger.ts`, `src/i18n/routing.ts`, `src/i18n/navigation.ts`, `src/i18n/request.ts`, `src/middleware.ts`, `src/app/globals.css`, `src/app/layout.tsx`, `src/app/page.tsx`, `src/app/[locale]/layout.tsx`, `src/app/[locale]/page.tsx`, `tests/setup.ts`, `tests/e2e/.gitkeep`, `tests/unit/foundation.test.ts`, dan `PHASE_1.1_IMPLEMENTATION_REPORT.md`.
- **Modified:** Tidak ada file blueprint/dokumen lama yang diubah.
- **Deleted:** Tidak ada.

---

## 4. Dependency Installed (Exact Resolved Versions)

### 4.1 Runtime `dependencies`

| Paket | Versi Terpasang | Kategori |
|---|---|---|
| `next` | `15.5.29` | Framework (App Router) |
| `react` | `19.3.1` | UI Runtime |
| `react-dom` | `19.3.1` | DOM Renderer |
| `next-intl` | `4.17.2` | Internationalization (`id`/`en`) |
| `lucide-react` | `1.91.0` | Icon Library |
| `clsx` | `2.1.1` | Classname Utility |
| `tailwind-merge` | `3.7.3` | Tailwind Utility Merger |
| `class-variance-authority` | `0.7.1` | Variant Styling |
| `zod` | `3.25.76` | Schema Validation (`^3.24.2` compatible) |
| `react-hook-form` | `7.93.0` | Form Management |
| `@hookform/resolvers` | `7.0.15` | Zod Form Resolver |
| `@fontsource-variable/google-sans-flex` | `5.3.5` | Self-Hosted Primary Variable Font |
| `@fontsource/google-sans-code` | `5.3.3` | Self-Hosted Monospace Font |
| `pino` | `10.4.0` | Structured JSON Logging |
| `recharts` | `3.11.3` | Data Visualization (Content Engine) |
| `katex` | `0.19.1` | Math Rendering (Content Engine) |
| `react-markdown` | `10.1.0` | Safe Markdown Rendering |

### 4.2 `devDependencies`

| Paket | Versi Terpasang | Kategori |
|---|---|---|
| `typescript` | `5.9.3` | Type Checker |
| `@types/node` | `22.20.8` | Node.js Type Definitions |
| `@types/react` | `19.3.3` | React 19 Types |
| `@types/react-dom` | `19.3.0` | React DOM 19 Types |
| `@types/katex` | `0.16.8` | KaTeX Types |
| `tailwindcss` | `4.3.5` | Tailwind CSS v4 Engine |
| `@tailwindcss/postcss` | `4.3.5` | Tailwind CSS v4 PostCSS Plugin |
| `postcss` | `8.4.31` | CSS Transform Pipeline |
| `eslint` | `9.39.5` | Linter |
| `eslint-config-next` | `15.5.29` | Next.js + TypeScript ESLint Rules |
| `@eslint/eslintrc` | `3.3.7` | FlatCompat Adapter untuk ESLint 9 |
| `vitest` | `5.1.2` | Unit Test Runner |
| `@vitejs/plugin-react` | `6.3.1` | Vite React Plugin untuk Vitest |
| `@playwright/test` | `1.66.0` | E2E Test Framework |
| `@testing-library/react` | `16.3.3` | React Component Testing |
| `@testing-library/jest-dom` | `8.0.0` | DOM Assertions |
| `jsdom` | `31.2.0` | Browser Environment untuk Vitest |

---

## 5. Configuration Changes

1. **`package.json`**: Menambahkan script `dev`, `build`, `start`, `lint`, `typecheck`, `test`, `test:watch`, dan `test:e2e`, serta `"packageManager": "pnpm@12.18.0"`.
2. **`pnpm-workspace.yaml`**: Menyetujui build script pnpm v12 secara eksplisit hanya untuk `@parcel/watcher` dan `@swc/core` (`allowBuilds: true`) agar `next dev`/`next build` berjalan mulus tanpa error `ERR_PNPM_IGNORED_BUILDS`.
3. **`tsconfig.json`**: Mengaktifkan `"strict": true`, `"noUncheckedIndexedAccess": true`, `"paths": { "@/*": ["./src/*"] }`, `moduleResolution: "bundler"`, dan plugin TypeScript Next.js.
4. **`postcss.config.mjs`**: Memasang plugin `@tailwindcss/postcss` untuk Tailwind CSS v4 CSS-first.
5. **`next.config.ts`**: Membungkus konfigurasi dengan `createNextIntlPlugin("./src/i18n/request.ts")` dan menetapkan `serverExternalPackages: ["pino"]`.
6. **`eslint.config.mjs`**: Mengonfigurasi ESLint 9 Flat Config (`next/core-web-vitals` dan `next/typescript`) dengan ignore pattern untuk `.next/**`, `out/**`, `coverage/**`, `playwright-report/**`, dan `test-results/**`.
7. **`vitest.config.ts` & `tests/setup.ts`**: Mengonfigurasi `jsdom`, alias `@`, `setupFiles`, dan matcher `tests/unit/**/*.test.{ts,tsx}`.
8. **`playwright.config.ts`**: Mengonfigurasi `testDir: "./tests/e2e"` dengan target `baseURL: "http://127.0.0.1:3000"`.

---

## 6. Typography Integration & Empirical `node_modules` Findings

Hasil inspeksi langsung terhadap `node_modules` setelah instalasi mengonfirmasi:

1. **`@fontsource-variable/google-sans-flex@5.3.5`:**
   - Stylesheet yang tersedia di paket: `wght.css`, `index.css`, `opsz.css`, `slnt.css`, `wdth.css`, `rond.css`, `standard.css`, `full.css`. *(Catatan empiris: file `wght-italic.css` dan axis `GRAD` tidak tersedia pada paket Fontsource v5.3.5; `metadata.json` mencatat 5 variable axes: `wght`, `opsz`, `slnt`, `wdth`, `ROND`).*
   - Isi aktual `wght.css`: mengekspor `font-family: 'Google Sans Flex Variable'`, `font-style: normal`, `font-display: swap`, `font-weight: 1 1000`, `format('woff2-variations')` dengan pemecahan `unicode-range`.
   - Ukuran payload slice `latin`:
     - `google-sans-flex-latin-wght-normal.woff2`: **`51,080` bytes (~49.9 KB)** -> ringan dan optimal.
     - `google-sans-flex-latin-standard-normal.woff2`: **`641,212` bytes (~626 KB)** -> melampaui batas `<= 150 KB` yang ditetapkan pada `TYPOGRAPHY_SYSTEM.md`.
   - Keputusan: **`wght.css` dipertahankan sebagai import tunggal default** (mengaktifkan axis `wght` saja via `font-weight: 400 | 500 | 600`; `font-optical-sizing` **tidak** diaktifkan maupun diklaim aktif, dan `font-variation-settings` tidak digunakan).
2. **`@fontsource/google-sans-code@5.3.3`:**
   - Stylesheet yang tersedia: `300.css`–`800.css` (`normal` & `italic`).
   - Isi aktual `400.css`: paket statis yang mengekspor `font-family: 'Google Sans Code'`, `font-display: swap`, `unicode-range` per script (`latin` `woff2` `12,796` bytes).
   - Diimpor selektif hanya `400.css` dan `500.css` pada `src/app/layout.tsx` dan digunakan terbatas pada `code, pre, kbd, samp` serta sample pengenal teknis.
3. **Lokasi Import Tunggal (`src/app/layout.tsx`):**
   ```tsx
   import "@fontsource-variable/google-sans-flex/wght.css";
   import "@fontsource/google-sans-code/400.css";
   import "@fontsource/google-sans-code/500.css";
   import "./globals.css";
   ```

---

## 7. Internationalization Setup (`next-intl`)

- **`src/i18n/routing.ts`:** `locales: ["id", "en"]`, `defaultLocale: "id"`, `localePrefix: "always"`.
- **`src/i18n/request.ts` & `src/i18n/navigation.ts`:** Memuat `messages/${locale}.json` secara dinamis dengan fallback aman ke `"id"`, serta menyediakan `Link`, `redirect`, `usePathname`, `useRouter`, dan `getPathname`.
- **`src/middleware.ts`:** Menggunakan `createMiddleware(routing)` pada matcher `["/((?!api|_next|_vercel|.*\\..*).*)"]` untuk mengarahkan `/` ke `/id` tanpa mengganggu aset statis maupun route `/api` nantinya.
- **`messages/id.json` & `messages/en.json`:** Memuat identitas Knowvia (`brand`, `meta`, `nav`, `common`, dan `foundation`) dengan struktur key identik di kedua bahasa.
- **`src/app/[locale]/layout.tsx` & `src/app/[locale]/page.tsx`:** Menggunakan async `params` Next.js 15, `generateStaticParams()`, `setRequestLocale()`, `generateMetadata()`, dan `NextIntlClientProvider`, sementara `<html lang={lang}>` pada `src/app/layout.tsx` menyesuaikan locale aktif (`id` / `en`).

---

## 8. shadcn/ui Setup

- **`components.json`** dibuat untuk skema Tailwind CSS v4 (`style: "new-york"`, `rsc: true`, `tsx: true`, `tailwind.config: ""`, `css: "src/app/globals.css"`, `baseColor: "stone"`, `cssVariables: true`, `iconLibrary: "lucide"`, alias `@/*`).
- **`src/lib/utils.ts`** menyediakan helper `cn(...)` (`clsx` + `tailwind-merge`).
- **`src/app/globals.css`** mendefinisikan `:root` semantic tokens Knowvia Design System v1.0.1 (Warm Paper `#F6F2EB` / `#FFFDF9`, ink `#181715`, status terpisah `--success`, `--status-open-access`, `--editorial-published`, `--warning`, `--destructive`, `--info`, `--border-control: #8C8375`, dan `@theme inline` termasuk `--font-sans` dan `--font-mono`).
- Belum ada komponen UI prematur yang di-generate ke `src/components/ui/` pada fase ini.

---

## 9. Verification Results

Seluruh perintah verifikasi dijalankan langsung di `D:\Website\knowvia`:

| Pemeriksaan | Perintah | Exit Code | Hasil Aktual |
|---|---|---|---|
| **TypeScript Strict** | `pnpm --dir "D:\Website\knowvia" typecheck` | `0` | Lulus dengan `0` error |
| **ESLint** | `pnpm --dir "D:\Website\knowvia" lint` | `0` | Lulus dengan `0` error / warning |
| **Vitest Unit Tests** | `pnpm --dir "D:\Website\knowvia" test` | `0` | `tests/unit/foundation.test.ts` — **5/5 tests passed** |
| **Playwright CLI** | `pnpm --dir "D:\Website\knowvia" exec playwright --version` | `0` | `Version 1.66.0` terpasang siap |
| **Production Build** | `pnpm --dir "D:\Website\knowvia" build` | `0` | Lulus (`0` error) |
| **Dev Server HTTP Probe** | `next dev --port 3005` + `Invoke-WebRequest` | — | `/` -> `307` redirect; `/id` -> `200 OK` (`<html lang="id">`, Knowvia + teks ID); `/en` -> `200 OK` (`<html lang="en">`, Knowvia + teks EN); stderr kosong |

---

## 10. Known Issues

1. **Vitest ESM Config Advisory (Non-Blocking):** `vitest run` mencetak peringatan `ESM syntax in a file loaded as CommonJS (vitest.config.ts:1:1)` karena `package.json` tidak menyetel `"type": "module"`. Pengujian tetap berjalan 100% normal; di fase berikut dapat diganti ekstensi ke `vitest.config.mts` bila ingin log lebih bersih.
2. **Playwright Browser Binaries:** Paket `@playwright/test` `1.66.0` sudah terpasang dan CLI terverifikasi, namun binary Chromium (`playwright install`) belum diunduh karena belum ada E2E test browser pada Phase 1.1.
3. **Peringatan Lokal `.npmrc` Sistem:** Pada mesin lokal Windows ini `pnpm` menampilkan peringatan akses non-blocking terhadap `C:\Users\UPTD SD NEGERI 2\.npmrc` (`os error 5`), tetapi seluruh perintah tetap sukses dengan konfigurasi lokal proyek.
4. **Infrastruktur Phase 1.2 Belum Berjalan:** Docker Compose, PostgreSQL + `pgvector`, Redis, MinIO, Prisma 6, dan Auth.js memang sengaja belum dibuat/dijalankan karena berada di luar scope Phase 1.1.

---

## 11. Deviations from Technical Plan

1. **Tidak Ada Perubahan Arsitektur maupun Stack:** Seluruh stack utama sesuai dengan `TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md` dan `TYPOGRAPHY_SYSTEM.md`.
2. **Klarifikasi Empiris Paket Fontsource (`@fontsource-variable/google-sans-flex@5.3.5`):** Pada `TYPOGRAPHY_SYSTEM.md` v1.0.1, `wght-italic.css` dan `standard.css` ditandai belum terverifikasi di `node_modules`. Pemeriksaan aktual menemukan paket menyediakan `slnt.css` (bukan `wght-italic.css`), tidak mengemas axis `GRAD`, dan `standard.css` berukuran `641 KB` (`latin`), sehingga keputusan memakai **`wght.css` (`51 KB` `latin`)** dikonfirmasi sebagai konfigurasi final MVP.
3. **Penambahan `pnpm-workspace.yaml`:** Ditambahkan untuk kompatibilitas mekanisme `allowBuilds` pada `pnpm@12.18.0` (`@parcel/watcher` dan `@swc/core`).

---

## 12. Final Status & Recommended Next Steps

### **FINAL STATUS: `PHASE 1.1 COMPLETE`**

Seluruh kriteria *Definition of Done* Phase 1.1 terpenuhi dan terverifikasi.

**Rekomendasi Langkah Berikutnya (Phase 1.2 — Local Infrastructure & Database Schema v1.1.2):**
1. Siapkan Docker Desktop di Windows (atau layanan eksternal PostgreSQL 16 + `pgvector`, Redis 7, MinIO/S3) dan buat `docker-compose.yml`, `.env.example`, serta `src/config/env.ts` (Zod).
2. Pasang dependency database & queue (`prisma@^6`, `@prisma/client`, `ioredis`, `bullmq`, `@aws-sdk/client-s3`) dan terapkan 30-model `prisma/schema.prisma` + SQL constraints/triggers v1.1.2.
3. Perbarui `TYPOGRAPHY_SYSTEM.md` (opsional pada dokumentasi) untuk mencatat hasil verifikasi `node_modules` (`standard.css` `641 KB` vs `wght.css` `51 KB`, ketiadaan `wght-italic.css` & `GRAD` di paket Fontsource).
