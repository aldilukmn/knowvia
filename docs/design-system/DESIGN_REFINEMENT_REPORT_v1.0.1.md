# Knowvia Design Refinement Report (`v1.0.1 — Final Accuracy & Responsive Validation`)
## *A pathway to knowledge.*

**Versi Design System:** 1.0.1  
**Tanggal Pembaruan:** 2026-12-14  
**Acuan Teknis:** [TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md](file:///d:/Website/knowvia/docs/architecture/TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md)

---

## Ringkasan Konteks

Laporan ini mendokumentasikan seluruh hasil penyempurnaan `v1.0 → v1.0.1` (pemisahan 5 temuan awal) sekaligus **putaran koreksi akurasi & validasi akhir** terhadap tiga aspek kritis: (1) perhitungan ulang kontras WCAG 2.1, (2) konsistensi axis & import `Google Sans Flex` / `Google Sans Code`, dan (3) audit matematis lebar navigasi pada 6 viewport (`768px`–`1440px`).

---

## 1. Hasil Audit WCAG 2.1 (Seluruh Pasangan Penting)

Seluruh rasio kontras dihitung ulang dengan skrip Node.js menggunakan rumus *relative luminance* WCAG 2.1 eksak (`s <= 0.04045 ? s/12.92 : ((s+0.055)/1.055)^2.4`).

| Element | Foreground | Background | Contrast Ratio | WCAG Requirement | Result |
|---|---|---|---:|---|---|
| Body & heading text on Surface | `#181715` | `#FFFDF9` | 17.63:1 | >= 4.5:1 (AA normal) / 7.0:1 (AAA) | **PASS (AAA)** |
| Body text on Canvas / Muted / Elevated | `#181715` | `#F6F2EB` / `#EEE8DE` / `#FFFFFF` | 16.05:1 / 14.70:1 / 17.91:1 | >= 4.5:1 (AA normal) | **PASS (AAA)** |
| Secondary text & form labels (Surface / Canvas / Muted) | `#57534C` | `#FFFDF9` / `#F6F2EB` / `#EEE8DE` | 7.52:1 / 6.85:1 / 6.27:1 | >= 4.5:1 (AA normal) | **PASS (AA/AAA)** |
| Tertiary metadata (`#6E6960` lama di Muted) | `#6E6960` | `#EEE8DE` | 4.47:1 | >= 4.5:1 (AA normal) | **FAIL -> Dikoreksi ke `#6C675E`** |
| **Tertiary metadata (`#6C675E` terkoreksi)** | `#6C675E` | `#FFFDF9` / `#F6F2EB` / `#EEE8DE` | **5.53:1 / 5.03:1 / 4.61:1** | >= 4.5:1 (AA normal) | **PASS (AA)** |
| Primary button & hover | `#FFFFFF` | `#2C4CC7` / `#223DA6` | 7.08:1 / 9.19:1 | >= 4.5:1 (AA normal) | **PASS (AAA)** |
| Primary link & hover on Surface | `#2C4CC7` / `#223DA6` | `#FFFDF9` | 6.97:1 / 9.04:1 | >= 4.5:1 (AA normal) | **PASS (AA/AAA)** |
| Primary link on Canvas / Active nav pill | `#2C4CC7` | `#F6F2EB` / `#EAF0FC` | 6.35:1 / 6.19:1 | >= 4.5:1 (AA normal) | **PASS (AA)** |
| Secondary button | `#181715` | `#EEE8DE` | 14.70:1 | >= 4.5:1 (AA normal) | **PASS (AAA)** |
| Destructive button & hover | `#FFFFFF` | `#B92B1C` / `#9B2316` | 6.13:1 / 7.94:1 | >= 4.5:1 (AA normal) | **PASS (AA/AAA)** |
| AI Accent solid & processing badge | `#FFFFFF` / `#5B44B8` | `#5B44B8` / `#EFEBF9` | 7.09:1 / 6.05:1 | >= 4.5:1 (AA normal) | **PASS (AA/AAA)** |
| `VERIFIED` evidence badge | `#246326` | `#E7F2E4` | 6.31:1 | >= 4.5:1 (AA normal) | **PASS (AA)** |
| `Open Access` badge | `#3F3C36` | `#EEE8DE` | 9.02:1 | >= 4.5:1 (AA normal) | **PASS (AAA)** |
| `PUBLISHED` editorial badge | `#0F5C58` | `#E4F2F0` | 6.78:1 | >= 4.5:1 (AA normal) | **PASS (AA)** |
| `PENDING` / `UNVERIFIED` / Warning badge | `#8F5109` | `#FEF6E6` | 5.83:1 | >= 4.5:1 (AA normal) | **PASS (AA)** |
| `REJECTED` / Error badge | `#B92B1C` | `#FDECE9` | 5.36:1 | >= 4.5:1 (AA normal) | **PASS (AA)** |
| `Reference` / `REVIEW` / Info badge | `#24489E` | `#EAF0FC` | 7.36:1 | >= 4.5:1 (AA normal) | **PASS (AAA)** |
| Focus ring (`--ring`) on Surface / Canvas / Muted | `#2C4CC7` | `#FFFDF9` / `#F6F2EB` / `#EEE8DE` | 6.97:1 / 6.35:1 / 5.81:1 | >= 3.0:1 (SC 1.4.11 UI) | **PASS** |
| Input border lama (`--border-strong` `#CBC2B4`) | `#CBC2B4` | `#FFFDF9` / `#F6F2EB` | 1.73:1 / 1.58:1 | >= 3.0:1 (SC 1.4.11 UI) | **FAIL -> Diganti `--border-control` `#8C8375`** |
| **Interactive control border (`--border-control`)** | `#8C8375` | `#FFFDF9` / `#F6F2EB` / `#EEE8DE` | **3.68:1 / 3.35:1 / 3.07:1** | >= 3.0:1 (SC 1.4.11 UI) | **PASS** |
| Recharts 5 data series on Surface | `#2C4CC7`, `#246326`, `#B45309`, `#5B44B8`, `#0F766E` | `#FFFDF9` | 6.97 / 7.16 / 4.94 / 6.97 / 5.39 : 1 | >= 3.0:1 (SC 1.4.11) | **PASS** |
| Disabled text (`50%` `#181715` on `#FFFDF9`) | `#8C8A87` | `#FFFDF9` | 3.39:1 | Exempt (WCAG 1.4.3) | **EXEMPT** |

---

## 2. Daftar Nilai Kontras yang Dikoreksi & 2 Perbaikan Warna Minimal

| Item | Nilai Dokumentasi Awal | Nilai Hitung Ulang / Perbaikan Final | Keterangan |
|---|---|---|---|
| `VERIFIED` (`#246326` on `#E7F2E4`) | `6.88:1` | **`6.31:1`** *(on `#FFFDF9`: `7.16:1`)* | Angka dikoreksi; warna dipertahankan (PASS AA) |
| `Open Access` (`#3F3C36` on `#EEE8DE`) | `9.08:1` | **`9.02:1`** | Angka dikoreksi; warna dipertahankan (PASS AAA) |
| `PUBLISHED` (`#0F5C58` on `#E4F2F0`) | `6.78:1` | **`6.78:1`** *(on `#FFFDF9`: `7.68:1`)* | Terverifikasi tepat |
| `PENDING` (`#8F5109` on `#FEF6E6`) | `5.55:1` | **`5.83:1`** | Angka dikoreksi; warna dipertahankan (PASS AA) |
| `REJECTED` (`#B92B1C` on `#FDECE9`) | `5.29:1` | **`5.36:1`** | Angka dikoreksi; warna dipertahankan (PASS AA) |
| `Reference` / `Info` (`#24489E` on `#EAF0FC`) | `7.74:1` | **`7.36:1`** | Angka dikoreksi; warna dipertahankan (PASS AAA) |
| `Primary` / `Secondary` / `Accent` pairs | `17.7`, `7.56`, `8.96`, `7.07` | **`17.63`**, **`7.52`**, **`9.19`**, **`7.09` / `6.05`** | Angka diselaraskan ke rumus WCAG 2.1 eksak |
| `--fg-tertiary` (Perbaikan Warna #1) | `#6E6960` (`4.47:1` FAIL di `#EEE8DE`) | **`#6C675E`** (`4.61:1` PASS di `#EEE8DE`, `5.53:1` di `#FFFDF9`) | Pergeseran 2 nilai RGB netral hangat; tetap menjaga estetika |
| `--border-control` (Perbaikan Warna #2) | Memakai `#CBC2B4` (`1.73:1` FAIL SC 1.4.11) | Token baru **`--border-control: #8C8375`** (`3.68:1` di `#FFFDF9`, `3.35:1` di `#F6F2EB`) | Hanya diterapkan ke batas kontrol interaktif; `#E4DDD2` tetap untuk hairline dekoratif |

---

## 3. Hasil Verifikasi Google Sans Flex & Google Sans Code

1. **Identitas Paket & Lisensi (Terverifikasi):**
   - `@fontsource-variable/google-sans-flex`: Lisensi **SIL OFL-1.1**, CSS family **`"Google Sans Flex Variable"`**, auto `unicode-range` + `font-display: swap`.
   - `@fontsource/google-sans-code`: Paket **statis** (bukan variable), lisensi **SIL OFL-1.1**, CSS family **`"Google Sans Code"`**, weights `300–800`.
2. **Status 6 Variable Axes `Google Sans Flex` (4 Tingkat Verifikasi):**
   - **Tingkat 1 — Font Upstream (`Google Sans Flex`):** Sumber font mendukung 6 axes: `wght` (`1–1000`, default `400`), `opsz` (`1–144`, default `18`), `slnt` (`-10–0`, default `0`), `wdth` (`25–151`, default `100`), `GRAD` (`0–100`, default `0`), dan `ROND` (`0–100`, default `0`).
   - **Tingkat 2 — Paket Fontsource (`@fontsource-variable/google-sans-flex`):** Pola stylesheet Fontsource v5 merujuk pada `wght.css`, `standard.css`, `full.css`, dan `wght-italic.css`, namun **ketersediaan file aktual serta pemetaan axis `@font-face` di dalam paket belum terverifikasi di `node_modules` lokal** sebelum `pnpm add` di Phase 1.
   - **Tingkat 3 — Stylesheet yang Diimpor (Default MVP):** `import "@fontsource-variable/google-sans-flex/wght.css"` — hanya memuat axis **`wght`** (`opsz`, `slnt`, `wdth`, `GRAD`, `ROND` **tidak dimuat**).
   - **Tingkat 4 — Axis Aktif pada Knowvia MVP:** **Hanya `wght`** (via `font-weight: 400 | 500 | 600`). Kelima axis lainnya (`opsz`, `slnt`, `wdth`, `GRAD`, `ROND`) **tidak aktif dan tidak diklaim aktif** pada konfigurasi default `wght.css`.
3. **Kebijakan Properti CSS (`font-weight` vs `font-optical-sizing` vs `font-variation-settings`):** Knowvia mewajibkan penggunaan `font-weight` standar (`400`, `500`, `600`). Selama konfigurasi MVP memakai `wght.css`, **`font-optical-sizing: auto` tidak diklaim aktif** dan hanya digunakan apabila stylesheet yang memuat axis `opsz` benar-benar dipilih serta diverifikasi di `node_modules`. Properti `font-variation-settings` tetap **tidak digunakan** pada komponen UI MVP agar pewarisan bobot Tailwind tidak ter-reset oleh aturan CSS Fonts Level 4.

---

## 4. Konfigurasi Font Final (Next.js 15 App Router + Tailwind CSS v4)

Import dilakukan **satu kali saja** di `src/app/layout.tsx` (sebelum `./globals.css`):

```tsx
import "@fontsource-variable/google-sans-flex/wght.css";
import "@fontsource/google-sans-code/400.css";
import "@fontsource/google-sans-code/500.css";
import "./globals.css";
```

Dan didefinisikan pada `src/app/globals.css` (`@theme inline`) dengan canonical stack resmi `"Google Sans Flex Variable", "Google Sans Flex", "Google Sans", "Google Sans Text", ...` dan `"Google Sans Code", ...`.

---

## 5. Hasil Perhitungan Lebar Navigasi (`768px` – `1440px`)

*Dasar hitungan: Google Sans Flex `14px` weight `500` + padding horizontal; Logo `108px`; `Explore 75px`, `Library 70px`, `Research Library 142px`, `Deep Dives 98px`, `Research Lab 112px`; `ID|EN 72–76px`; worst-case Guest (`Masuk+Daftar 156px` di desktop / `Masuk 72–76px` di tablet); Drawer `44px`; Windows scrollbar `17px` (`>= 1024px`); max container `1280px`.*

| Viewport | Available Width | Navigation Width | Remaining Space | Recommended Layout |
|---|---:|---:|---:|---|
| **768px** (`pad 24×2`, scroll `0`) | `720px` | `663px` | `+57px` | **Tablet Compact (`768–899px`):** 3 link (`Explore`/`Library`/`Deep Dives`) + tombol `Cari` (`88px`) + `ID\|EN` + `Masuk`/Avatar + Drawer `☰` |
| **900px** (`pad 24×2`, scroll `0`) | `852px` | `739px` | `+113px` | **Tablet Expanded (`900–1023px`):** 3 link + Compact Search Pill (`148px`) + `ID\|EN` + `Masuk`/Avatar + Drawer `☰` |
| **1024px** (`pad 32×2`, scroll `17`) | `943px` | `899px` *(vs Full `1067px` = `-124px`)* | `+44px` | **Desktop Compact (`1024–1199px`):** 4 link (`Library` ringkas) + Compact Pill (`156px`) + `ID\|EN` + `Masuk`+`Daftar` |
| **1100px** (`pad 32×2`, scroll `17`) | `1019px` | `899px` *(vs Full `1067px` = `-48px`)* | `+120px` | **Desktop Compact (`1024–1199px`):** 4 link (`Library` ringkas) + Compact Pill (`156px`) — Full masih overflow `-48px` |
| **1200px** (`pad 32×2`, scroll `17`) | `1119px` | `1067px` | `+52px` | **Desktop Full (`>= 1200px`):** 4 link penuh (`Research Library`) + Wide Pill (`240px`) + `ID\|EN` + `Masuk`+`Daftar` |
| **1440px** (`max 1280`, `pad 32×2`) | `1216px` | `1067px` | `+149px` | **Desktop Full (`>= 1200px`):** Centered `1280px` container, Search Pill dapat meluas hingga `280px` |

---

## 6. Keputusan Responsive Final

- **3 Mode Navigasi Resmi:**
  1. **Mobile (`< 768px`):** Logo + Icon Search (`44px`) + Drawer `☰` (`44px`).
  2. **Tablet (`768px–1023px`):** 3 link inti (`Explore`, `Library`, `Deep Dives`) + Search adaptif (`Cari` `88px` di `768–899px`, Pill `148px` di `900–1023px`) + `ID|EN` + `Masuk`/Avatar + Drawer `☰` untuk menu sekunder (`Research Lab`, `My Research`, `Collections`, `Bookmarks`, `Admin Studio`).
  3. **Desktop (`>= 1024px`):** Seluruh 4 menu utama tampil tanpa Drawer — dalam kepadatan **Compact (`1024–1199px`, `899px`)** agar aman di `1024px` & `1100px`, lalu **Full (`>= 1200px`, `1067px`)** selaras dengan breakpoint 2-kolom Deep Dive Reader (`>= 1200px`).
- **Canonical Route Explore:** Tetap `/id` dan `/en`; `/[locale]/explore` menjadi `308 Permanent Redirect`.

---

## 7. Dokumen yang Diperbarui (`v1.0.1`)

- [DESIGN_SYSTEM.md](file:///d:/Website/knowvia/docs/design-system/DESIGN_SYSTEM.md)
- [TYPOGRAPHY_SYSTEM.md](file:///d:/Website/knowvia/docs/design-system/TYPOGRAPHY_SYSTEM.md)
- [UI_UX_ARCHITECTURE.md](file:///d:/Website/knowvia/docs/design-system/UI_UX_ARCHITECTURE.md)
- [COMPONENT_GUIDELINES.md](file:///d:/Website/knowvia/docs/design-system/COMPONENT_GUIDELINES.md)
- [DESIGN_HANDOFF.md](file:///d:/Website/knowvia/docs/design-system/DESIGN_HANDOFF.md)
- [DESIGN_DECISIONS.md](file:///d:/Website/knowvia/docs/design-system/DESIGN_DECISIONS.md)
- [DESIGN_REFINEMENT_REPORT_v1.0.1.md](file:///d:/Website/knowvia/docs/design-system/DESIGN_REFINEMENT_REPORT_v1.0.1.md) *(laporan ini)*

---

## 8. Informasi yang Belum Bisa Diverifikasi & Checklist Pengujian Browser

1. **Belum Dapat Diverifikasi (Menunggu `pnpm add` di Phase 1):**
   - Struktur file CSS aktual dan deklarasi axis `@font-face` di `node_modules/@fontsource-variable/google-sans-flex/` (`wght.css`, `standard.css`, `full.css`, `wght-italic.css`) serta ukuran WOFF2 slice `latin`.
   - Rendering font aktual *anti-aliasing* & lebar piksel literal teks navigasi di browser Chromium/Firefox/Safari pada Windows dan macOS (hitungan di Section 5 berbasis metrik rata-rata `Google Sans Flex 14px` sehingga tetap wajib diuji visual).
2. **Checklist Pengujian Visual Browser (Phase 1):**
   - [ ] Uji Playwright/DevTools pada `390px`, `768px`, `900px`, `1024px`, `1100px`, `1200px`, dan `1440px` untuk memastikan `document.documentElement.scrollWidth <= window.innerWidth` (nol horizontal overflow).
   - [ ] Pastikan top bar Tablet (`768px`) dan Desktop Compact (`1024px`) tetap 1 baris tanpa text wrapping baik dalam locale `ID` maupun `EN`.
   - [ ] Pastikan input/checkbox/switch memakai `--border-control` (`#8C8375`) dan terbaca jelas di `#FFFDF9`, `#F6F2EB`, dan `#EEE8DE`.

---

## 9. Checklist Implementasi Frontend & Verdict Akhir

- [x] Seluruh rasio kontras WCAG 2.1 dihitung ulang dengan rumus eksak dan 2 kegagalan (`--fg-tertiary`, input border) diperbaiki minimal.
- [x] `Google Sans Flex` (pemisahan 4 tingkat untuk 6 axes: upstream vs paket Fontsource yang belum terverifikasi di `node_modules` vs import default `wght.css` vs axis `wght` saja yang aktif di MVP, non-klaim `font-optical-sizing: auto`, serta `font-variation-settings` tidak digunakan) dan `Google Sans Code` (statis `400`/`500`) tercatat konsisten.
- [x] Lebar navigasi dihitung pada 6 viewport (`768`, `900`, `1024`, `1100`, `1200`, `1440`) dengan keputusan breakpoint berbasis data.
- [x] Enam dokumen kanonis dan laporan ini 100% konsisten, tanpa menyentuh source code aplikasi maupun blueprint teknis v1.1.2.

### **VERDICT: `READY WITH MINOR CAVEATS`**

Design System v1.0.1 siap dijadikan acuan resmi implementasi frontend Phase 1. Dua caveat operasional yang wajib diselesaikan saat langkah pertama Phase 1 adalah: (1) memeriksa isi aktual file CSS, deklarasi axis `@font-face`, dan ukuran slice `latin` pada `node_modules/@fontsource-variable/google-sans-flex/` setelah `pnpm add` (khususnya jika ingin mengevaluasi peralihan dari `wght.css` ke stylesheet ber-axis `opsz`/`slnt`), dan (2) menjalankan smoke-check browser/Playwright pada 6 viewport di atas karena pada tahap dokumentasi ini belum ada rendering browser yang dijalankan.

---

## 10. Change Log (`v1.0.1`)

| Versi | Tanggal | Perubahan | Alasan |
|---|---|---|---|
| `1.0.1` | `2026-12-14` | Konsolidasi audit kontras WCAG 2.1, koreksi `--fg-tertiary` & `--border-control`, verifikasi paket font, perhitungan matematis lebar navigasi 6 viewport, dan canonical route `/id` & `/en` | Menyelesaikan temuan akurasi & konsistensi lintas enam dokumen sebelum Phase 1 |
| `1.0.1` *(Final Font Patch)* | `2026-12-14` | Menghapus klaim `font-optical-sizing: auto` sebagai fitur aktif pada default `wght.css`; membedakan 6 variable axes ke dalam 4 tingkat (upstream vs paket Fontsource belum terverifikasi di `node_modules` vs import `wght.css` vs aktif MVP); memperketat status Section 8–9 tanpa mengubah `wght.css`, font stack, maupun skala tipografi | Menjaga kejujuran teknis bahwa `wght.css` hanya mengaktifkan axis `wght` dan pemeriksaan `node_modules` belum dilakukan |
