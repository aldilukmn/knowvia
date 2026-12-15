# PHASE 1.7C IMPLEMENTATION REPORT — THEME SYSTEM & DARK MODE
## Knowvia — *A pathway to knowledge.*

**Tanggal:** 15 Desember 2026  
**Direktori Proyek:** `D:\Website\knowvia`  
**Blueprint Acuan:** `docs/architecture/TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md` & Knowvia Design System v1.0.1  
**Status:** **PASS — READY FOR REVIEW**

---

## 1. Executive Summary

Phase 1.7C menyelesaikan fondasi **Theme System & Dark Mode** pada Knowvia dengan dukungan tiga mode (**Light**, **Dark**, dan **System** sebagai *default* pengguna baru), pencegahan *Flash of Incorrect Theme (FOUC)* sebelum render pertama, persistensi lokal (`localStorage`), deteksi perubahan preferensi perangkat secara *real-time*, serta pembaruan penuh sistem token CSS agar seluruh halaman dan komponen Phase 1 bekerja nyaman di tema terang maupun gelap tanpa menambah dependensi eksternal baru.

Seluruh pengujian statis (`typecheck`, `lint`), `96/96` unit test (`17` file), production build, regresi Playwright (`25/25` skenario lintas 7 viewport), dan verifikasi Chromium langsung (Light, Dark, System, anti-FOUC saat reload, serta screenshot visual) lulus dengan **0 error**.

---

## 2. Existing Architecture Audit

Sebelum implementasi, audit dilakukan terhadap seluruh fondasi Phase 1.1–1.7B:
- **CSS & Tailwind v4 ([`src/app/globals.css`](../../src/app/globals.css)):** Token Warm Paper Light Mode sudah terpusat melalui `@theme inline`, namun belum memiliki `@custom-variant dark`, blok `.dark`, `color-scheme`, maupun token semantic `--sidebar*` dan eksposur `--color-chart-1..5`.
- **Root Layout ([`src/app/layout.tsx`](../../src/app/layout.tsx)):** Sudah memiliki `suppressHydrationWarning` pada `<html>`, tetapi belum memiliki *ThemeProvider* maupun skrip sinkron `<head>` untuk mencegah FOUC.
- **Pemindaian Hardcoded Colors di `src/`:** Ditemukan hanya di [`src/components/deep-dive/blocks/chart-block-inner.tsx`](../../src/components/deep-dive/blocks/chart-block-inner.tsx) (warna hex palette grafik, `CartesianGrid stroke="#E4DDD2"`, `XAxis`/`YAxis stroke="#6C675E"`, serta Recharts `<Tooltip />` bawaan). Seluruh komponen `ui/`, `layout/`, `explore/`, `deep-dive/`, dan `auth/` lainnya sudah memakai semantic CSS variables.

---

## 3. Design Decisions

- **Tiga Pilihan & Default:** Mendukung `"light"`, `"dark"`, dan `"system"` dengan default `"system"` bagi pengguna baru sesuai keputusan final.
- **Inspirasi Visual & Kedalaman Permukaan (*Surface Depth*):** Mengacu pada struktur kedalaman netral dan hubungan light/dark surface pada `henrrygarcia.com`, Knowvia mempertahankan identitas **Warm Paper** pada Light Mode (`#F6F2EB` / `#FFFDF9` / `#FFFFFF`) dan menghadirkan **Deep Charcoal** bertingkat pada Dark Mode (`#0E0E0D` canvas → `#171715` surface → `#1F1F1C` muted → `#262622` elevated), menghindari pure black (`#000000`), warna neon, maupun glow berlebihan demi kenyamanan baca artikel ilmiah jangka panjang.
- **Tanpa Dependensi Baru:** Memilih implementasi ringan native Next.js 15 App Router ([`src/lib/theme/theme.ts`](../../src/lib/theme/theme.ts) + [`src/components/theme/theme-provider.tsx`](../../src/components/theme/theme-provider.tsx)) dibanding menambahkan paket pihak ketiga (`next-themes`) agar bebas risiko kompatibilitas React 19 dan menjaga ukuran bundle tetap minimal.

---

## 4. Token Changes

Seluruh token disatukan dalam satu sumber kebenaran CSS variables di [`src/app/globals.css`](../../src/app/globals.css) dengan `@custom-variant dark (&:where(.dark, .dark *));`:

| Peran Token | Light Mode (`:root`) | Dark Mode (`.dark`) |
|---|---|---|
| `color-scheme` | `light` | `dark` |
| `--bg-canvas` / `--background` | `#F6F2EB` | `#0E0E0D` |
| `--bg-surface` / `--card` | `#FFFDF9` | `#171715` |
| `--bg-surface-muted` / `--muted` | `#EEE8DE` | `#1F1F1C` |
| `--bg-surface-elevated` / `--popover` | `#FFFFFF` | `#262622` |
| `--fg-primary` / `--foreground` | `#181715` | `#F6F2EB` |
| `--fg-secondary` / `--muted-foreground` | `#57534C` | `#B8B3A9` |
| `--fg-tertiary` | `#6C675E` | `#9A958B` |
| `--border` / `--border-strong` / `--border-control` | `#E4DDD2` / `#CBC2B4` / `#8C8375` | `#2C2B27` / `#3F3D37` / `#787368` |
| `--primary` / `--primary-hover` / `--primary-foreground` | `#2C4CC7` / `#223DA6` / `#FFFFFF` | `#7BA4FF` / `#96B7FF` / `#0E1320` |
| `--primary-soft` / `--ring` | `#EAF0FC` / `#2C4CC7` | `#1A243D` / `#7BA4FF` |
| `--accent` / `--accent-foreground` / `--accent-soft` | `#5B44B8` / `#FFFFFF` / `#EFEBF9` | `#B39EF5` / `#140F24` / `#241E38` |
| `--success` / `--success-soft` / `--success-border` | `#246326` / `#E7F2E4` / `#BDD7B7` | `#6FCF77` / `#152918` / `#2B5431` |
| `--status-open-access` / `-soft` / `-border` | `#3F3C36` / `#EEE8DE` / `#CBC2B4` | `#D6D1C7` / `#242320` / `#45433D` |
| `--editorial-published` / `-soft` / `-border` | `#0F5C58` / `#E4F2F0` / `#B2D6D1` | `#5ED0C6` / `#122928` / `#25524E` |
| `--warning` / `--warning-soft` / `--warning-border` | `#8F5109` / `#FEF6E6` / `#EBD2A0` | `#F0B45C` / `#2C2112` / `#5C431F` |
| `--destructive` / `--destructive-foreground` / `-soft` | `#B92B1C` / `#FFFFFF` / `#FDECE9` | `#F27C6E` / `#1C0B09` / `#311715` |
| `--info` / `--info-soft` / `--info-border` | `#24489E` / `#EAF0FC` / `#C1D2F5` | `#7BA4FF` / `#18233B` / `#2E4578` |
| `--sidebar` / `--sidebar-foreground` / `--sidebar-border` | `#FFFDF9` / `#181715` / `#E4DDD2` | `#171715` / `#F6F2EB` / `#2C2B27` |
| `--chart-1..5` | `#2C4CC7`, `#246326`, `#B45309`, `#5B44B8`, `#0F766E` | `#7BA4FF`, `#6FCF77`, `#F0B45C`, `#B39EF5`, `#5ED0C6` |

Juga ditambahkan aturan `.katex { color: inherit; }` di `@layer base` serta pemetaan `--color-sidebar*` dan `--color-chart-1..5` pada `@theme inline`.

---

## 5. Theme Provider Implementation

- **[`src/lib/theme/theme.ts`](../../src/lib/theme/theme.ts):** Mendefinisikan `THEME_STORAGE_KEY = "knowvia-theme"`, tipe `ThemePreference` (`"light" | "dark" | "system"`), utilitas baca/tulis aman (`try/catch`), `applyThemeToDocument()`, serta `THEME_INIT_SCRIPT` sinkron yang dijalankan di dalam `<head>` sebelum *first paint* untuk mencegah FOUC.
- **[`src/components/theme/theme-provider.tsx`](../../src/components/theme/theme-provider.tsx):** Mengelola state tema tanpa *hydration mismatch* (`mounted` guard agar SSR & render pertama klien konsisten), menyimpan perubahan ke `localStorage`, memantau event `matchMedia("(prefers-color-scheme: dark)")` secara *real-time* saat mode `"system"` aktif, serta menyinkronkan antar-tab lewat event `storage`. Hook `useTheme()` juga memiliki nilai fallback aman di luar provider agar unit test komponen terisolasi tetap kompatibel.
- **[`src/app/layout.tsx`](../../src/app/layout.tsx):** Memasang `<script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />` pada `<head>` dan membungkus `{children}` dengan `<ThemeProvider>`.

---

## 6. Theme Switcher Implementation

Komponen [`src/components/theme/theme-switcher.tsx`](../../src/components/theme/theme-switcher.tsx) menyediakan dua varian menggunakan ikon `Sun`, `Moon`, `Monitor`, dan `Check` (`lucide-react`) dengan terjemahan simetris `id`/`en` (`messages/id.json` & `messages/en.json`):
- **`variant="dropdown"`:** Tombol ikon kompak (`h-10 w-10`) yang membuka Radix `DropdownMenu` dengan 3 opsi (`Terang`/`Light`, `Gelap`/`Dark`, `Sistem`/`System`) berindikator centang aktif dan `role="menuitemradio"`. Dipasang pada **SiteHeader** desktop/tablet (`md+` di samping `LocaleSwitcher`) dan **AuthShell** header (`/login` & `/register`).
- **`variant="segmented"`:** Kontrol `role="radiogroup"` tiga pilihan bertombol `role="radio"` (`aria-checked`) yang dipasang di **SiteHeader** mobile drawer (`< 768px`) dan **SiteFooter**.

---

## 7. Component Compatibility

Seluruh 20 area komponen pada Section 4D telah diaudit dan kompatibel untuk Light, Dark, dan System:

| Area Komponen | Status | Catatan Teknis |
|---|---|---|
| 1. Public layout (`PublicShell`, `LocaleLayout`, `RootLayout`) | **PASS** | `bg-[var(--bg-canvas)]` & `ThemeProvider` terpusat |
| 2. Header & navigation (`SiteHeader`, drawer, dropdown) | **PASS** | Dropdown & segmented `ThemeSwitcher` terpasang tanpa membungkus nav (`390–1440px`) |
| 3. Footer (`SiteFooter`) | **PASS** | Menggunakan `bg-surface`, `border-border`, dan `ThemeSwitcher` segmented |
| 4. Explore page (`/[locale]`) | **PASS** | Hero card, filter topik, dan katalog memakai semantic tokens |
| 5. Deep Dive Reader (`DeepDiveReader`, `DepthToggle`) | **PASS** | `bg-surface`, `text-foreground`, prose contrast tinggi (`16.09:1` di Dark) |
| 6. Article cards (`FeaturedDeepDiveGrid`) | **PASS** | Border, badge status terpisah, & hover pakai semantic tokens |
| 7. Search interface (`QuestionSearchBar`, `SearchTriggerDialog`) | **PASS** | Input border `#787368` (Dark) & dialog elevated surface |
| 8. Forms & inputs (`LoginForm`, `RegisterForm`, `Input`, `AuthShell`) | **PASS** | Kontras border, label, placeholder, dan error alert terjaga |
| 9. Buttons (`Button` all variants) | **PASS** | Primary/Secondary/Outline/Ghost/Destructive/Accent punya teks kontras AA |
| 10. Badges (`Badge` domain-separated statuses) | **PASS** | Status `VERIFIED`, `Open Access`, `PUBLISHED`, `PENDING`, `REJECTED`, `Info` terpisah di Light & Dark |
| 11. Dropdown & popovers (`DropdownMenu`, `EvidencePopover`, `Tooltip`) | **PASS** | Permukaan `bg-surface-elevated` (`#262622` di Dark) & `border-strong` |
| 12. Dialog & modal (`Dialog`, `Sheet`, `ToastProvider`) | **PASS** | Backdrop `--bg-overlay` dan kartu `bg-surface-elevated` |
| 13. Tables (`Table`, `TableHeader`, `TableRow`, `TableCell`) | **PASS** | Header `bg-muted` dan pemisah baris `--border` (`#2C2B27`) tetap jelas |
| 14. Citation components (`EvidencePopover`, badge) | **PASS** | Tetap membedakan Verified vs Reference vs Fallback di kedua tema |
| 15. Code & math blocks (`text-code-*`, `MathBlock`) | **PASS** | `bg-muted` + `text-foreground` + `.katex { color: inherit; }` |
| 16. Empty states (Explore & Not Found) | **PASS** | Memakai `bg-surface`, `text-foreground`, `text-muted-foreground` |
| 17. Loading states (`Skeleton`, spinner) | **PASS** | `Skeleton` memakai `bg-muted` |
| 18. Error states (`role="alert"`, degraded Explore) | **PASS** | Memakai `--destructive*` dan `--warning*` |
| 19. Sidebar (`ReadingTocSidebar`) | **PASS** | Diperbarui memakai token `bg-sidebar`, `text-sidebar-foreground`, `border-sidebar-border` |
| 20. Charts (`ChartBlockInner` Recharts) | **PASS** | Seluruh warna hex statis diganti ke `var(--chart-1..5)`, `var(--border)`, `var(--fg-tertiary)`, dan tooltip `var(--popover)` |

---

## 8. Accessibility Evaluation

Audit kontras matematis sesuai **WCAG 2.1 AA** telah dihitung pada seluruh 25 pasangan warna Dark Mode (melengkapi audit Light Mode v1.0.1 yang tetap utuh):

| Pasangan Elemen (Dark Mode) | Foreground | Background | Rasio Kontras | Standar | Hasil |
|---|---|---|---:|---|---|
| Teks utama di canvas | `#F6F2EB` | `#0E0E0D` | `17.31:1` | >= 4.5:1 | **PASS** |
| Teks utama di surface (`card`) | `#F6F2EB` | `#171715` | `16.09:1` | >= 4.5:1 | **PASS** |
| Teks utama di elevated (`popover`) | `#F6F2EB` | `#262622` | `13.61:1` | >= 4.5:1 | **PASS** |
| Teks sekunder di canvas / surface | `#B8B3A9` | `#0E0E0D` / `#171715` | `9.25:1` / `8.60:1` | >= 4.5:1 | **PASS** |
| Teks tersier di canvas / surface / muted | `#9A958B` | `#0E0E0D` / `#171715` / `#1F1F1C` | `6.48:1` / `6.02:1` / `5.54:1` | >= 4.5:1 | **PASS** |
| Tautan primary di canvas / surface | `#7BA4FF` | `#0E0E0D` / `#171715` | `7.91:1` / `7.35:1` | >= 4.5:1 | **PASS** |
| Teks tombol Primary | `#0E1320` | `#7BA4FF` | `7.59:1` | >= 4.5:1 | **PASS** |
| Teks tombol Destructive | `#1C0B09` | `#F27C6E` | `7.16:1` | >= 4.5:1 | **PASS** |
| Status `VERIFIED` / `Open Access` / `PUBLISHED` | `#6FCF77` / `#D6D1C7` / `#5ED0C6` | `*-soft` masing-masing | `7.98:1` / `10.33:1` / `8.24:1` | >= 4.5:1 | **PASS** |
| Status `PENDING` / `REJECTED` / `Info` | `#F0B45C` / `#F27C6E` / `#7BA4FF` | `*-soft` masing-masing | `8.54:1` / `6.24:1` / `6.40:1` | >= 4.5:1 | **PASS** |
| Border kontrol input di surface / elevated | `#787368` | `#171715` / `#262622` | `3.80:1` / `3.22:1` | >= 3.0:1 | **PASS** |
| Focus indicator (`--ring`) di canvas | `#7BA4FF` | `#0E0E0D` | `7.91:1` | >= 3.0:1 | **PASS** |

- **Navigasi Keyboard & Screen Reader:** `ThemeSwitcher` mendukung fokus `Tab`, aktivasi keyboard Radix `DropdownMenu` (`menuitemradio` + `aria-checked`) dan `radiogroup` (`role="radio"` + `aria-checked`), label bilingual jelas, serta ring fokus 2px kontras tinggi.

---

## 9. Testing Results

Seluruh pemeriksaan dijalankan **setelah** perubahan kode terakhir:

| Pemeriksaan | Hasil | Detail Observasi |
|---|---|---|
| Pemindaian warna hardcoded (`src/`) | **PASS** | `0` warna hex/`bg-white`/`text-black` tersisa pada komponen & halaman |
| `pnpm typecheck` (`tsc --noEmit`) | **PASS** | Exit code `0` |
| `pnpm lint` (`eslint .`) | **PASS** | Exit code `0` |
| `pnpm test` (`vitest run`) | **PASS** | **`17` file test, `96/96` test lulus** (termasuk 4 test baru di `tests/unit/theme.test.tsx`) |
| `pnpm exec next build` (`NEXT_DIST_DIR=.next-verify`) | **PASS** | Exit code `0` (`10/10` halaman statis + API/App routes, `tsconfig.json` tetap bersih) |
| Playwright Regression (`25` skenario) | **PASS** | **`25/25` skenario lulus** (`explore-deep-dive.spec.ts` & `frontend-foundation.spec.ts`, `390–1440px`, `id` & `en`) |
| Live Chromium Functional & Anti-FOUC (`verify_theme_browser.cjs`, tanpa fixture) | **PASS** | `PHASE_1_7C_BROWSER_VERIFICATION_PASSED` — default `"system"`, perubahan OS dinamis, override Light/Dark, verifikasi `.dark` sudah aktif di `domcontentloaded` saat reload (0 FOUC), mobile drawer `390×844` `0` overflow, `0` error console/JS |

### Bukti Screenshot Visual (Light vs Dark)
- Explore (ID): [`explore-light.png`](./assets/phase-1.7c/explore-light.png) | [`explore-dark.png`](./assets/phase-1.7c/explore-dark.png)
- Deep Dive Reader Academic (ID): [`deep-dive-light.png`](./assets/phase-1.7c/deep-dive-light.png) | [`deep-dive-dark.png`](./assets/phase-1.7c/deep-dive-dark.png)
- Login (ID): [`login-light.png`](./assets/phase-1.7c/login-light.png) | [`login-dark.png`](./assets/phase-1.7c/login-dark.png)

---

## 10. Regression Findings

- Penambahan `ThemeSwitcher` (tombol ikon kompak `40×40px`) pada `SiteHeader` (`md+`) tidak menimbulkan *line wrapping* maupun *horizontal overflow* di satu pun dari 7 viewport uji (`390, 768, 900, 1024, 1100, 1200, 1440`) baik untuk bahasa Indonesia maupun Inggris (`25/25` Playwright lulus).
- Seluruh 16 suite unit test sebelumnya (`92` test) tetap lulus 100% bersama 4 unit test tema baru (`96/96`).

---

## 11. Known Limitations

1. **Preferensi tema berbasis browser (`localStorage`):** Sesuai scope Phase 1.7C (tanpa mengubah skema database), preferensi tema disimpan per browser pada `localStorage["knowvia-theme"]`, belum tersinkron lintas perangkat di profil database pengguna (dapat ditambahkan di Phase 5 Settings).
2. **Halaman Settings khusus belum ada di Phase 1:** `ThemeSwitcher` sudah terintegrasi penuh di `SiteHeader`, mobile drawer, `SiteFooter`, dan `AuthShell`; halaman Settings / User Preferences akan mengonsumsi hook `useTheme()` dan komponen `<ThemeSwitcher variant="segmented" />` yang sama pada Phase 5.

---

## 12. Modified & Created Files

| Status | File | Keterangan |
|---|---|---|
| Baru | [`src/lib/theme/theme.ts`](../../src/lib/theme/theme.ts) | Tipe tema, storage helpers, `resolveThemePreference`, `applyThemeToDocument`, `THEME_INIT_SCRIPT` |
| Baru | [`src/components/theme/theme-provider.tsx`](../../src/components/theme/theme-provider.tsx) | `ThemeProvider` dan `useTheme()` (`matchMedia` + cross-tab `storage` sync) |
| Baru | [`src/components/theme/theme-switcher.tsx`](../../src/components/theme/theme-switcher.tsx) | Komponen `ThemeSwitcher` (`dropdown` & `segmented`) dengan ikon Lucide |
| Baru | [`tests/unit/theme.test.tsx`](../../tests/unit/theme.test.tsx) | 4 unit test sistem tema, anti-FOUC script, dan `ThemeSwitcher` (ID/EN) |
| Baru | [`docs/reports/assets/phase-1.7c/`](./assets/phase-1.7c/) | 6 screenshot verifikasi visual Light & Dark |
| Baru | [`docs/reports/PHASE_1.7C_IMPLEMENTATION_REPORT.md`](./PHASE_1.7C_IMPLEMENTATION_REPORT.md) | Laporan implementasi Phase 1.7C ini |
| Diubah | [`src/app/globals.css`](../../src/app/globals.css) | `@custom-variant dark`, token `.dark` Deep Charcoal WCAG AA, token Sidebar & Chart, `.katex { color: inherit; }` |
| Diubah | [`src/app/layout.tsx`](../../src/app/layout.tsx) | Pemasangan `THEME_INIT_SCRIPT` di `<head>` dan `<ThemeProvider>` |
| Diubah | [`src/components/layout/site-header.tsx`](../../src/components/layout/site-header.tsx) | Integrasi `ThemeSwitcher` dropdown (`md+`) & segmented di drawer mobile |
| Diubah | [`src/components/layout/site-footer.tsx`](../../src/components/layout/site-footer.tsx) | Integrasi `ThemeSwitcher` segmented di footer |
| Diubah | [`src/components/auth/auth-shell.tsx`](../../src/components/auth/auth-shell.tsx) | Integrasi `ThemeSwitcher` dropdown di halaman auth |
| Diubah | [`src/components/deep-dive/blocks/chart-block-inner.tsx`](../../src/components/deep-dive/blocks/chart-block-inner.tsx) | Penggantian seluruh warna hex statis ke semantic CSS variables |
| Diubah | [`src/components/deep-dive/reading-toc-sidebar.tsx`](../../src/components/deep-dive/reading-toc-sidebar.tsx) | Penggunaan token semantic `--sidebar*` |
| Diubah | [`messages/id.json`](../../messages/id.json), [`messages/en.json`](../../messages/en.json) | Penambahan namespace simetris `theme.*` |
| Diubah | [`docs/README.md`](../README.md) | Penambahan indeks `PHASE_1.7C_IMPLEMENTATION_REPORT.md` |

---

## 13. Dependencies Added or Changed

**Tidak ada (`None`).** Seluruh fitur Phase 1.7C diimplementasikan tanpa menambah ataupun mengubah versi dependensi di `package.json` atau `pnpm-lock.yaml`.

---

## 14. Recommendations for Theme Regression Verification

1. Saat membangun modul Phase 2–6 (Research Library, Research Lab, Editorial Studio, Admin), wajib memakai semantic CSS variables dari [`globals.css`](../../src/app/globals.css) tanpa warna hex statis agar kompatibel otomatis dengan Light, Dark, dan System.
2. Pada Phase 5 (Settings / User Preferences), gunakan ulang `<ThemeSwitcher variant="segmented" />` atau `useTheme()` agar preferensi tema tetap konsisten dari satu sumber.
3. Pertahankan skrip uji [`tests/unit/theme.test.tsx`](../../tests/unit/theme.test.tsx) serta pertimbangkan menambahkan 1 spesifikasi Playwright khusus dark-mode screenshot/contrast ke `tests/e2e/` apabila alur CI visual regression diaktifkan di fase lanjutan.
