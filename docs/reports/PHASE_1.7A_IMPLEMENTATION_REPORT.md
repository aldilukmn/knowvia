# LAPORAN IMPLEMENTASI PHASE 1.7A — FRONTEND FOUNDATION & DESIGN SYSTEM
## Knowvia — *A pathway to knowledge.*

**Tanggal:** 2026-12-14  
**Direktori Proyek:** `D:\Website\knowvia`  
**Blueprint Teknis Acuan:** `docs/architecture/TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md`  
**Acuan Design System:** `docs/design-system/` (Versi `1.0.1`)  
**Status Fase:**
- **Static Checks (`typecheck`, `lint`), Unit Tests (`67/67`), & Production Build (`next build`):** **PASS**
- **Playwright Responsive & Accessibility Browser Tests (`19/19` pada 7 viewport × `id`/`en`):** **PASS**
- **Live PostgreSQL / Redis / Google OAuth Consent Flow:** **NOT TESTED / BLOCKED** *(di luar cakupan Phase 1.7A; layanan Docker/PostgreSQL/Redis lokal belum dijalankan)*

---

## 1. Ringkasan Eksekutif

Phase 1.7A membangun fondasi antarmuka **Knowvia** berdasarkan **Knowvia Design System v1.0.1** (*Calm Academic Editorial*) tanpa mengubah arsitektur Modular Monolith, skema database Prisma, migrasi, seed data, maupun alur inti Auth.js Phase 1.6.

Pencapaian utama fase ini meliputi:
1. Penyempurnaan semantic design tokens *Warm Paper Light-First* dan hierarki tipografi kanonis pada [`src/app/globals.css`](../../src/app/globals.css).
2. Verifikasi empiris paket font `Google Sans Flex Variable` dan `Google Sans Code` langsung di `node_modules`.
3. Implementasi 17 komponen primitif `shadcn/ui` berbasis `@radix-ui/*` di [`src/components/ui/`](../../src/components/ui/) dengan target sentuh aksesibel, fokus `:focus-visible`, batas kontrol `#8C8375`, serta ukuran input mobile `>= 16px`.
4. Pembangunan Public Application Shell ([`PublicShell`](../../src/components/layout/public-shell.tsx), [`SiteHeader`](../../src/components/layout/site-header.tsx), [`SiteFooter`](../../src/components/layout/site-footer.tsx), [`SearchTriggerDialog`](../../src/components/layout/search-trigger-dialog.tsx), [`LocaleSwitcher`](../../src/components/layout/locale-switcher.tsx), [`LocaleHtmlSync`](../../src/components/layout/locale-html-sync.tsx), dan [`PageContainer`](../../src/components/layout/container.tsx)) dengan navigasi responsif 3 mode (*Mobile*, *Tablet*, *Desktop Compact/Full*).
5. Konfigurasi `308 Permanent Redirect` kanonis untuk `/:locale(id|en)/explore` → `/:locale` di [`next.config.ts`](../../next.config.ts).
6. Pengujian terautomasi penuh menggunakan Vitest (`13` file, `67/67` tes lulus) dan Chromium Playwright nyata pada seluruh 7 viewport target (`390px`, `768px`, `900px`, `1024px`, `1100px`, `1200px`, `1440px`) untuk bahasa `id` dan `en` (`19/19` tes lulus).

---

## 2. Audit Pra-Implementasi

Sebelum menulis kode, seluruh dokumen kanonis (`TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md` serta 7 dokumen di `docs/design-system/`) dan kode eksisting diaudit:

- **Sudah tersedia & dipertahankan:**
  - [`src/app/layout.tsx`](../../src/app/layout.tsx) sudah mengimpor `@fontsource-variable/google-sans-flex/wght.css`, `@fontsource/google-sans-code/400.css`, dan `@fontsource/google-sans-code/500.css` **hanya satu kali** di root layout.
  - [`src/app/globals.css`](../../src/app/globals.css) sudah memiliki sebagian besar token hex v1.0.1 (`--bg-canvas`, `--bg-surface`, `--fg-tertiary: #6c675e`, `--border-control: #8c8375`, status semantik terpisah, dan `@media (prefers-reduced-motion: reduce)`).
  - [`components.json`](../../components.json), [`src/lib/utils.ts`](../../src/lib/utils.ts) (`cn()`), [`src/config/site.ts`](../../src/config/site.ts), [`src/i18n/routing.ts`](../../src/i18n/routing.ts), dan [`src/i18n/navigation.ts`](../../src/i18n/navigation.ts) sudah sesuai.
- **Kesenjangan yang ditemukan & ditindaklanjuti:**
  - `src/components/ui/` hanya berisi `.gitkeep` dan belum ada paket `@radix-ui/*` terpasang.
  - Token container (`--container-*`), warna grafik (`--chart-1..5`), `--accent-border`, `--secondary-hover`, mapping utilitas Tailwind v4 lengkap pada `@theme inline`, aturan global `:focus-visible`, dan class hierarki tipografi `.text-display`/`.text-h1`..`.text-code-block` belum lengkap di `globals.css`.
  - Redirect `308` untuk `/[locale]/explore` → `/[locale]` belum dikonfigurasi di `next.config.ts`.
  - Belum ada Public App Shell, navigasi 3-tier, footer editorial, maupun sinkronisasi atribut `<html lang>` ketika berpindah locale di sisi klien.
- **Konflik & penanganan:** `tests/unit/foundation.test.ts` mensyaratkan kesetaraan 100% *leaf keys* antara `messages/id.json` dan `messages/en.json` serta nilai persis `siteConfig.tagline === "A pathway to knowledge"`. Keduanya dipertahankan, sementara tampilan visual tagline pada UI `footer`/`auth` menjaga titik editorial *`A pathway to knowledge.`*.

---

## 3. Komponen Eksisting yang Digunakan Kembali

- [`src/lib/utils.ts`](../../src/lib/utils.ts): Helper `cn()` digunakan oleh seluruh 17 komponen `src/components/ui/` dan komponen layout.
- [`src/app/layout.tsx`](../../src/app/layout.tsx): Dipertahankan utuh sebagai satu-satunya lokasi import CSS Fontsource.
- [`src/i18n/routing.ts`](../../src/i18n/routing.ts) & [`src/i18n/navigation.ts`](../../src/i18n/navigation.ts): `routing`, `Link`, dan `usePathname` dipakai ulang di `SiteHeader`, `SiteFooter`, `LocaleSwitcher`, dan halaman utama `[locale]/page.tsx`.
- [`src/config/site.ts`](../../src/config/site.ts): Konfigurasi `siteConfig` (`name`, `tagline`, `locales`, `metadata`) dipertahankan tanpa perubahan kontrak.
- `lucide-react` (`^1.91.0`): Digunakan untuk seluruh ikon UI (`Menu`, `Search`, `ShieldCheck`, `Unlock`, `Globe`, `Clock`, `XCircle`, `BookOpen`, `Check`, `ChevronDown`, `X`, `Loader2`, `Info`).

---

## 4. File Baru yang Dibuat

| Kategori | File | Peran |
|---|---|---|
| **UI Primitives** | `src/components/ui/button.tsx` | Tombol `cva` (`default`, `secondary`, `outline`, `ghost`, `destructive`, `accent`, `link`), `asChild`, state `loading` |
| **UI Primitives** | `src/components/ui/input.tsx` | Input dengan `--border-control`, `min-h-11` mobile, dan `text-base` (`16px` mobile) |
| **UI Primitives** | `src/components/ui/textarea.tsx` | Textarea dengan `--border-control` dan `text-base` (`16px` mobile) |
| **UI Primitives** | `src/components/ui/label.tsx` | Label berbasis `@radix-ui/react-label` |
| **UI Primitives** | `src/components/ui/badge.tsx` | Badge semantik terpisah (`default`, `verified`, `openAccess`, `published`, `warning`, `destructive`, `info`, `accent`, `outline`) |
| **UI Primitives** | `src/components/ui/card.tsx` | `Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardContent`, `CardFooter` (`shadow-none`) |
| **UI Primitives** | `src/components/ui/separator.tsx` | Pemisah hairline berbasis `@radix-ui/react-separator` |
| **UI Primitives** | `src/components/ui/skeleton.tsx` | Skeleton placeholder berlatar `--bg-surface-muted` |
| **UI Primitives** | `src/components/ui/avatar.tsx` | Avatar berbasis `@radix-ui/react-avatar` |
| **UI Primitives** | `src/components/ui/dialog.tsx` | Modal dialog aksesibel berbasis `@radix-ui/react-dialog` |
| **UI Primitives** | `src/components/ui/sheet.tsx` | Drawer samping berbasis `@radix-ui/react-dialog` (`left` / `right`) |
| **UI Primitives** | `src/components/ui/dropdown-menu.tsx` | Menu dropdown berbasis `@radix-ui/react-dropdown-menu` |
| **UI Primitives** | `src/components/ui/tooltip.tsx` | Tooltip & `TooltipProvider` berbasis `@radix-ui/react-tooltip` |
| **UI Primitives** | `src/components/ui/tabs.tsx` | Segmented/tabs berbasis `@radix-ui/react-tabs` |
| **UI Primitives** | `src/components/ui/switch.tsx` | Toggle switch berbasis `@radix-ui/react-switch` |
| **UI Primitives** | `src/components/ui/checkbox.tsx` | Checkbox berbasis `@radix-ui/react-checkbox` |
| **UI Primitives** | `src/components/ui/select.tsx` | Select menu berbasis `@radix-ui/react-select` (`16px` mobile trigger) |
| **Application Shell** | `src/components/layout/container.tsx` | `PageContainer` (`reading`, `readingShell`, `main`, `wide`) & `PageSection` |
| **Application Shell** | `src/components/layout/locale-switcher.tsx` | Switcher `ID \| EN` yang mempertahankan path rute aktif |
| **Application Shell** | `src/components/layout/locale-html-sync.tsx` | Sinkronisasi `<html lang>` saat navigasi locale sisi klien |
| **Application Shell** | `src/components/layout/search-trigger-dialog.tsx` | Trigger pencarian adaptif 5 ukuran layar + modal `Ctrl+K` / `Escape` (placeholder) |
| **Application Shell** | `src/components/layout/site-header.tsx` | Header responsif 3 mode (*Mobile*, *Tablet*, *Desktop Compact/Full*) + Drawer |
| **Application Shell** | `src/components/layout/site-footer.tsx` | Footer editorial bilingual Knowvia |
| **Application Shell** | `src/components/layout/public-shell.tsx` | Shell publik lengkap + link *Skip to main content* |
| **Foundation Demo** | `src/components/foundation/foundation-primitives-demo.tsx` | Pratinjau interaktif komponen dasar pada halaman utama fondasi |
| **Tests** | `tests/unit/ui-foundation.test.tsx` | Unit test UI primitives, `PublicShell`, link auth berlocale, dan redirect `308` (`7` tes) |
| **Tests** | `tests/e2e/frontend-foundation.spec.ts` | Pengujian Playwright 7 viewport × 2 bahasa, drawer, keyboard, font, & auth (`19` tes) |
| **Dokumentasi** | `docs/reports/PHASE_1.7A_IMPLEMENTATION_REPORT.md` | Laporan implementasi Phase 1.7A ini |

---

## 5. File Eksisting yang Dimodifikasi

| File | Perubahan yang Dilakukan |
|---|---|
| `package.json`, `pnpm-lock.yaml` | Menambahkan 11 paket `@radix-ui/react-*` |
| `src/app/globals.css` | Menambahkan `--accent-border`, `--secondary-hover`, `--chart-1..5`, `--container-*`, perluasan `@theme inline`, `:focus-visible`, dan class skala tipografi kanonis |
| `next.config.ts` | Menambahkan rule `redirects()` permanen (`308`) untuk `/:locale(id\|en)/explore` → `/:locale` |
| `messages/id.json`, `messages/en.json` | Memperluas terjemahan simetris untuk `nav`, `searchDialog`, `footer`, `common.close`, dan `foundation` |
| `src/app/[locale]/layout.tsx` | Membungkus children dengan `<LocaleHtmlSync locale={locale} />` dan `<TooltipProvider delayDuration={150}>` |
| `src/app/[locale]/page.tsx` | Menerapkan `<PublicShell>`, hierarki tipografi, 6 badge status semantik terpisah, demo kontrol formulir, serta placeholder roadmap modul |
| `playwright.config.ts` | Menambahkan `webServer` (`pnpm exec next start -H 127.0.0.1 -p 3000`) dan fallback portabel untuk `chromium_headless_shell-1223` lokal bila `1259` tidak tersedia |
| `docs/README.md` | Menambahkan tautan dan entri struktur direktori untuk `PHASE_1.7A_IMPLEMENTATION_REPORT.md` |

---

## 6. Design Tokens yang Diimplementasikan

Seluruh token di [`src/app/globals.css`](../../src/app/globals.css) mengikuti spesifikasi **Design System v1.0.1**:
- **Permukaan Warm Paper:** `--bg-canvas: #f6f2eb`, `--bg-surface: #fffdf9`, `--bg-surface-muted: #eee8de`, `--bg-surface-elevated: #ffffff`, `--bg-overlay: rgba(24, 23, 21, 0.45)`.
- **Foreground & Keterbacaan:** `--fg-primary: #181715`, `--fg-secondary: #57534c`, `--fg-tertiary: #6c675e` *(nilai terkoreksi untuk lulus WCAG AA pada `#eee8de`)*.
- **Border & Fokus:** `--border: #e4ddd2`, `--border-strong: #cbc2b4`, `--border-control: #8c8375` *(WCAG SC 1.4.11 `>= 3.07:1`)*, `--ring: #2c4cc7`.
- **Interaktif & Aksen:** `--primary: #2c4cc7`, `--primary-hover: #223da6`, `--primary-soft: #eaf0fc`, `--accent: #5b44b8`, `--accent-soft: #efebf9`, `--accent-border: #d2c7ee`, `--secondary: #eee8de`, `--secondary-hover: #e4ddd2`.
- **Semantik Status Terpisah:**
  - `VERIFIED`: `--success` (`#246326`) / `#e7f2e4` / `#bdd7b7`
  - `Open Access`: `--status-open-access` (`#3f3c36`) / `#eee8de` / `#cbc2b4`
  - `PUBLISHED`: `--editorial-published` (`#0f5c58`) / `#e4f2f0` / `#b2d6d1`
  - `PENDING` / `UNVERIFIED` / `Warning`: `--warning` (`#8f5109`) / `#fef6e6` / `#ebd2a0`
  - `REJECTED` / `Destructive`: `--destructive` (`#b92b1c`) / `#fdece9` / `#f2beb7`
  - `Reference` / `Info`: `--info` (`#24489e`) / `#eaf0fc` / `#c1d2f5`
- **Tidak ada dark mode** maupun tema tambahan yang ditambahkan pada fase ini.

---

## 7. Implementasi Tipografi & Verifikasi Paket Font Aktual (`node_modules`)

Pemeriksaan langsung isi paket di `node_modules` menghasilkan fakta berikut:

1. **`@fontsource-variable/google-sans-flex` (`5.3.5`, lisensi `OFL-1.1`):**
   - File CSS tersedia: `wght.css`, `standard.css`, `full.css`, `opsz.css`, `wdth.css`, `slnt.css`, `rond.css`, `index.css`.
   - `metadata.json` (`v28`): `family: "Google Sans Flex"`, `styles: ["normal"]` (tidak ada `wght-italic.css`), dengan 5 axis pada variabel: `wght` (`1–1000`), `opsz` (`1–144`), `slnt` (`-10–0`), `wdth` (`25–151`), `ROND` (`0–100`). Axis `GRAD` tidak tersedia pada kemasan Fontsource ini.
   - CSS family di `@font-face` pada `wght.css`: `'Google Sans Flex Variable'`, `font-weight: 1 1000`, `font-display: swap`.
   - Ukuran file WOFF2 subset `latin`:
     - `google-sans-flex-latin-wght-normal.woff2`: **`51,080 B`** (~49.9 KB — di bawah batas 150 KB)
     - `google-sans-flex-latin-opsz-normal.woff2`: `136,252 B`
     - `google-sans-flex-latin-standard-normal.woff2`: **`641,212 B`** (~626.2 KB — melebihi batas `<= 150 KB`)
     - `google-sans-flex-latin-full-normal.woff2`: `1,033,408 B` (~1.01 MB)
   - **Keputusan:** Tetap mempertahankan import tunggal `@fontsource-variable/google-sans-flex/wght.css` di `src/app/layout.tsx`. Hanya axis `wght` (`400`, `500`, `600`) yang aktif dan diklaim aktif; `opsz` tidak diklaim aktif, `full.css` tidak dipakai, dan `font-variation-settings` tidak digunakan di komponen.
2. **`@fontsource/google-sans-code` (`5.3.3`, lisensi `OFL-1.1`):**
   - Paket statis (`300.css`..`800.css` + `-italic.css`), CSS family `"Google Sans Code"`. Hanya `400.css` dan `500.css` yang diimpor di root layout.
3. **Skala Tipografi & Verifikasi Browser:**
   - Seluruh skala (`Display`, `H1`–`H4`, `Body Large`, `Body`, `Body Small`, `Caption`, `Label`, `Button`, `Input`, `Code Inline/Block`) diterapkan di `globals.css` dengan floor minimum `12px` (`0.75rem`).
   - Pengujian Playwright di `390px` mengonfirmasi `computedStyle(document.body).fontFamily` memuat `"Google Sans Flex Variable"`, `computedStyle(code).fontFamily` memuat `"Google Sans Code"`, dan `computedStyle(input).fontSize >= 16px`.

---

## 8. Komponen UI yang Diimplementasikan

Sebanyak **17 komponen dasar `shadcn/ui`** dibangun di `src/components/ui/`:
`Button`, `Input`, `Textarea`, `Label`, `Badge`, `Card` (`CardHeader`, `CardTitle`, `CardDescription`, `CardContent`, `CardFooter`), `Separator`, `Skeleton`, `Avatar` (`AvatarImage`, `AvatarFallback`), `Dialog`, `Sheet`, `DropdownMenu`, `Tooltip` (`TooltipProvider`, `TooltipTrigger`, `TooltipContent`), `Tabs` (`TabsList`, `TabsTrigger`, `TabsContent`), `Switch`, `Checkbox`, dan `Select`.

Komponen lain yang belum dibutuhkan pada Phase 1.7A (`Table`, `Popover`, `Accordion`, `Command` full search, `Breadcrumb`, `Progress`, `Toast`) tidak dibuat terlebih dahulu untuk mencegah penumpukan komponen yang belum terpakai.

---

## 9. Application Shell dan Navigasi 3-Tier

- **Brand & Identitas:** Logo jalur geometris + wordmark **Knowvia** di header; tagline *A pathway to knowledge.* di footer dan modul auth.
- **Tiga Mode Navigasi Responsif (`SiteHeader`):**
  1. **Mobile (`< 768px`):** Logo Knowvia + tombol icon Search `44×44px` (`md:hidden`) + tombol Drawer `☰` `44×44px` (`lg:hidden`). Link utama, menu sekunder placeholder (*Research Lab*, *My Research*, *Collections*, *Bookmarks*, *Studio Editorial*), aksi auth, dan switcher `ID | EN` tersedia di dalam `Sheet` drawer.
  2. **Tablet (`768px–1023px`):** 3 link utama (*Explore*, `Pustaka`/`Library` kompak, *Deep Dives*) + kontrol Search adaptif (`Cari`/`Search` `88px` di `768–899px`; pill `148px` di `900–1023px`) + `ID | EN` + tombol `Masuk`/`Sign in` + tombol Drawer `☰` untuk menu sekunder dan `Daftar`/`Sign up`.
  3. **Desktop (`>= 1024px`):** 4 link utama tampil tanpa drawer — **Compact (`1024–1199px`)** menampilkan `Pustaka`/`Library` + pill Search `156px` (`Ctrl+K`) + `Masuk`/`Daftar`; **Full (`>= 1200px`)** menampilkan label lengkap `Perpustakaan Riset`/`Research Library` + pill Search `220px–260px` (`Ctrl+K`) + `Masuk`/`Daftar` (atau `Avatar` + `DropdownMenu` jika properti `user` diberikan).
- **Kejujuran Placeholder:** Seluruh modul masa depan (*Library*, *Deep Dives*, *Research Lab*, *My Research*, *Admin Studio*) diberi badge `Segera` / `Soon` dan mengarah ke roadmap `#upcoming-modules`, serta dialog `Ctrl+K` menampilkan pemberitahuan eksplisit bahwa indeks pencarian terhubung pada fase berikutnya.

---

## 10. Perilaku Responsif & Hasil Pengujian Playwright (7 Viewport)

Pengujian dijalankan langsung terhadap build produksi (`next start -H 127.0.0.1 -p 3000`) menggunakan Chromium Playwright pada `id` dan `en`:

| Viewport | `id` Overflow (`scrollWidth <= innerWidth`) | `en` Overflow (`scrollWidth <= innerWidth`) | Mode Navigasi & Hasil Baris Tunggal (`height <= 44px`) | Status |
|---:|---|---|---|---|
| **390px** | Terverifikasi `<= 390` | Terverifikasi `<= 390` | Mobile: `0` link nav topbar, Drawer `☰` terlihat & tutup via `Escape`, Search `44px`, input `>= 16px` | **PASS** |
| **768px** | Terverifikasi `<= 768` | Terverifikasi `<= 768` | Tablet Compact: `3` link nav sebaris (`<= 44px`), Drawer `☰` terlihat | **PASS** |
| **900px** | Terverifikasi `<= 900` | Terverifikasi `<= 900` | Tablet Expanded: `3` link nav sebaris (`<= 44px`), Drawer `☰` terlihat | **PASS** |
| **1024px** | Terverifikasi `<= 1024` | Terverifikasi `<= 1024` | Desktop Compact: `4` link nav sebaris (`<= 44px`), Drawer tersembunyi | **PASS** |
| **1100px** | Terverifikasi `<= 1100` | Terverifikasi `<= 1100` | Desktop Compact: `4` link nav sebaris (`<= 44px`), Drawer tersembunyi | **PASS** |
| **1200px** | Terverifikasi `<= 1200` | Terverifikasi `<= 1200` | Desktop Full: `4` link nav sebaris (`<= 44px`, label lengkap), Drawer tersembunyi | **PASS** |
| **1440px** | Terverifikasi `<= 1440` | Terverifikasi `<= 1440` | Desktop Full: `4` link nav sebaris (`<= 44px`, max container `1280px`), Drawer tersembunyi | **PASS** |

---

## 11. Verifikasi Aksesibilitas

- **Skip-to-Content & Tab Order:** Teruji di Playwright — penekanan `Tab` pertama di `/en` memfokuskan tautan `"Skip to main content"` yang mengarah ke `<main id="main-content">`.
- **Keyboard Shortcuts Modal & Drawer:** Teruji di Playwright — `Control+k` membuka dialog pencarian, `Escape` menutup dialog pencarian maupun mobile `Sheet` drawer.
- **Sinkronisasi `<html lang>`:** Teruji di Playwright — berpindah dari `/id` ke `/en` memperbarui `<html lang>` menjadi `"en"` (melalui [`LocaleHtmlSync`](../../src/components/layout/locale-html-sync.tsx)) dan kembali ke `"id"`.
- **Target Sentuh & Input Mobile:** Kontrol di mobile menggunakan `min-h-11` (`44px`), dan `Input`/`Textarea`/`SelectTrigger` menggunakan `text-base` (`16px` pada viewport `< 768px`, teruji `>= 16px` di Chromium `390px`).
- **Kontras Warna & Motion:** Mempertahankan token teraudit WCAG 2.1 (`--fg-tertiary: #6c675e`, `--border-control: #8c8375`, status semantik `>= 5.36:1`) serta aturan `@media (prefers-reduced-motion: reduce)`.

---

## 12. Temuan Tindak Lanjut Locale & Autentikasi

1. **Follow-up #1 — Locale-aware Sign-in:**
   - **Verifikasi UI (`PASS`):** Di unit test (`ui-foundation.test.tsx`) dan Playwright (`/en` → klik `Sign in`), seluruh tautan autentikasi di `SiteHeader`, `SiteFooter`, dan `LocaleHomePage` menggunakan `@/i18n/navigation` `<Link href="/login">` sehingga pengguna Bahasa Inggris diarahkan ke `/en/login` (bukan `/id/login`).
   - **Catatan Teknis `auth.config.ts`:** Pada [`src/lib/auth/auth.config.ts`](../../src/lib/auth/auth.config.ts), opsi `pages.signIn` Auth.js tetap disetel ke `"/id/login"` karena Auth.js hanya menerima satu string statis. Hal ini aman untuk tautan UI saat ini, namun ketika rute terproteksi (`/research-lab`, `/collections`, `/admin/*`) diaktifkan pada Phase 3+, redirect unauthenticated harus mengarahkan secara eksplisit ke `/${locale}/login`.
2. **Follow-up #2 — Konfigurasi Runtime Google OAuth pada Build Produksi (`PASS`):**
   - **Pengujian Empiris Tanpa Rebuild:** Aplikasi di-build terlebih dahulu saat `AUTH_GOOGLE_ID` & `AUTH_GOOGLE_SECRET` **kosong**, kemudian server dijalankan dengan `next start` sambil menyuntikkan `AUTH_GOOGLE_ID="test-client-id"` & `AUTH_GOOGLE_SECRET="test-client-secret"` di environment runtime.
   - **Hasil:** Playwright memverifikasi tombol `"Continue with Google"` tampil (`visible`) pada `/en/login` secara dinamis tanpa perlu `next build` ulang, karena [`src/app/[locale]/login/page.tsx`](../../src/app/%5Blocale%5D/login/page.tsx) mengekspor `dynamic = "force-dynamic"` dan tidak ada rute statis `/id/login` atau `/en/login` yang di-cache di `.next/prerender-manifest.json`. Tidak diperlukan perubahan kode pada modul Auth.js Phase 1.6.

---

## 13. Dependensi yang Ditambahkan Beserta Justifikasi

Dipasang menggunakan `pnpm add`:

| Paket | Versi | Justifikasi |
|---|---|---|
| `@radix-ui/react-slot` | `1.5.3` | Komposisi `asChild` pada `Button` untuk tautan `next-intl` `<Link>` yang aksesibel |
| `@radix-ui/react-label` | `2.1.20` | Asosiasi aksesibel `Label` dengan kontrol form |
| `@radix-ui/react-separator` | `1.2.3` | Primitif pemisah semantik `Separator` |
| `@radix-ui/react-avatar` | `1.3.4` | Primitif `Avatar` + fallback inisial pengguna untuk header terautentikasi |
| `@radix-ui/react-dialog` | `1.3.4` | Basis `Dialog` (Search `Ctrl+K`) & `Sheet` (Drawer mobile/tablet) dengan focus trap dan `Escape` |
| `@radix-ui/react-dropdown-menu` | `2.2.4` | Menu akun pengguna aksesibel dengan keyboard |
| `@radix-ui/react-tooltip` | `1.4.4` | Primitif `Tooltip` + `TooltipProvider` |
| `@radix-ui/react-tabs` | `1.2.4` | Primitif `Tabs` (fondasi pola `DepthToggle` pada fase berikutnya) |
| `@radix-ui/react-switch` | `1.4.4` | Primitif toggle switch aksesibel (`role="switch"`) |
| `@radix-ui/react-checkbox` | `1.4.4` | Primitif checkbox aksesibel untuk filter Library pada fase berikutnya |
| `@radix-ui/react-select` | `2.4.4` | Primitif select aksesibel dengan keyboard navigation |

*Tidak ada library animasi (`framer-motion`, `gsap`, `aos`) maupun framework UI kedua yang ditambahkan.*

---

## 14. Hasil `typecheck`, `lint`, `test`, `build`, dan `playwright`

Seluruh pemeriksaan dijalankan **setelah edit kode terakhir**:

| Pemeriksaan | Perintah | Status | Detail Observasi |
|---|---|---|---|
| TypeScript | `pnpm --dir "D:\Website\knowvia" typecheck` | **PASS** | `tsc --noEmit` selesai dengan `0` error (exit `0`) |
| ESLint | `pnpm --dir "D:\Website\knowvia" lint` | **PASS** | `eslint .` selesai dengan `0` error dan `0` warning (exit `0`) |
| Unit Tests (Vitest) | `pnpm --dir "D:\Website\knowvia" test` | **PASS** | `13` file tes lulus, **`67/67` tes lulus** (`7` tes baru di `ui-foundation.test.tsx` + `60` tes Phase 1.1–1.6) |
| Production Build | `pnpm --dir "D:\Website\knowvia" build` | **PASS** | `Next.js 15.5.29` kompilasi sukses (`4.4s`), `10/10` halaman statis, middleware `51.3 kB` (exit `0`) |
| Browser E2E (Playwright) | `pnpm --dir "D:\Website\knowvia" exec playwright test` | **PASS** | **`19/19` tes Chromium lulus** (`7.8s`) mencakup 7 viewport × `id`/`en`, drawer `390px`, switcher `ID\|EN` + `<html lang>`, keyboard `Tab`/`Ctrl+K`/`Escape`, redirect `308` `/explore`, dan Follow-up #1 & #2 |
| Live DB/Redis/Google OAuth Consent | — | **NOT TESTED** | Di luar cakupan Phase 1.7A; layanan PostgreSQL & Redis lokal belum aktif |

---

## 15. Keterbatasan yang Diketahui

1. **Lingkungan Eksekusi Chromium Lokal:** Mesin lokal memiliki biner `chromium_headless_shell-1223`, sedangkan `@playwright/test@1.66.0` secara default mencari revisi `1259`. [`playwright.config.ts`](../../playwright.config.ts) menyertakan fallback portabel menuju biner lokal `1223` apabila `1259` tidak ada, dan pengujian browser harus dijalankan di luar sandbox Windows (`BypassSandbox: true`) agar biner di `%LOCALAPPDATA%\ms-playwright` dapat diluncurkan.
2. **Halaman Placeholder Modul:** Tautan *Research Library*, *Deep Dives*, *Research Lab*, *My Research*, dan *Editorial Studio* serta modal pencarian `Ctrl+K` masih berupa placeholder yang ditandai `Segera`/`Soon` hingga implementasi backend & reader masing-masing fase.
3. **Header Pengguna Terautentikasi:** `SiteHeader` sudah mendukung tampilan `Avatar` + `DropdownMenu` via prop `user`, namun halaman publik `[locale]/page.tsx` sengaja tidak memanggil `auth()` agar rute Explore tetap optimal untuk prerender/cache publik; integrasi sesi pada shell workspace terautentikasi dilakukan pada fase berikutnya.

---

## 16. Deviasi dari Dokumen Desain Kanonis

**Tidak ada deviasi desain atau arsitektur yang dilakukan.** Seluruh warna hex, margin/container (`max-w-[1280px]` wide, `1160px` main, `680px` reading), aturan 3-tier navigation, tipografi (`wght.css` + `400/500.css`, tanpa `font-variation-settings`), kebijakan *Zero Decorative Motion*, dan aturan `308` redirect `/[locale]/explore` mengikuti **Design System v1.0.1** secara ketat.

*(Catatan tambahan implementasi kecil: ditambahkannya [`LocaleHtmlSync`](../../src/components/layout/locale-html-sync.tsx) untuk menyinkronkan `<html lang>` saat perpindahan rute klien agar aturan aksesibilitas bahasa pada `TYPOGRAPHY_SYSTEM.md` §7 terpenuhi di SPA Next.js App Router.)*

---

## 17. Konfirmasi Tidak Ada Perubahan Database Schema / Migrasi

Dikonfirmasi secara eksplisit bahwa pada Phase 1.7A:
- **`prisma/schema.prisma` TIDAK diubah.**
- **`prisma/migrations/` TIDAK ditambah atau diubah.**
- **`prisma/seed.ts` dan `prisma/seed-data.ts` TIDAK diubah.**
- **Infrastruktur Phase 1.5 dan logika autentikasi Phase 1.6 TIDAK diubah.**

---

## 18. Rekomendasi Langkah Selanjutnya

Lanjutkan ke **Phase 1.7B — Explore & Deep Dive Reader** di atas fondasi UI & token v1.0.1 yang sudah siap:
1. Implementasikan halaman Explore penuh (`/id`, `/en`) dengan `QuestionSearchBar`, `SuggestedQuestions`, `FeaturedDeepDiveGrid`, dan `TopicChips` yang terhubung ke endpoint `/api/v1/explore` & `/api/v1/deep-dives`.
2. Implementasikan komponen domain Deep Dive Reader (`DepthToggle`, `ReadingProgressBar`, `ReadingTocSidebar` aktif 2-kolom di `>= 1200px`, `BlockRenderer` untuk 12 tipe blok `ContentDocument v1` dengan `react-markdown` aman & `katex` `trust: false` + `recharts`, `CitationBadge`, dan `EvidencePopover` dengan 4 status integritas v1.1.2).
3. Tambahkan primitif lanjutan yang baru dibutuhkan pada fase tersebut (`Popover`, `Accordion`, `Table`, `Breadcrumb`).
