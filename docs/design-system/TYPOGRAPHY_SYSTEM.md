# Knowvia Typography System
## *A pathway to knowledge.*

**Versi Dokumen:** 1.0.1 (Targeted Refinement dari v1.0)  
**Tanggal:** 2026-12-14  
**Status:** Canonical Typography Standard (Pre-Phase 1)  
**Acuan Teknis:** [TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md](file:///d:/Website/knowvia/docs/architecture/TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md)

---

## 1. Official Font Families & Canonical Font Stacks

Knowvia mengadopsi keluarga huruf **Google Sans** (mengikuti standar tipografi Google Antigravity) untuk seluruh antarmuka dan konten bacaan, serta **Google Sans Code** untuk elemen teknis dan pengenal terstruktur. **Penggantian keluarga huruf ini di luar standar resmi tidak diperbolehkan tanpa persetujuan eksplisit.**

### 1.1 UI, Heading, Reading & General Text (`--font-sans`)

```css
--font-sans:
  "Google Sans Flex Variable",
  "Google Sans Flex",
  "Google Sans",
  "Google Sans Text",
  -apple-system,
  BlinkMacSystemFont,
  "Segoe UI",
  Roboto,
  sans-serif;
```

**Cakupan Penggunaan:**
- Seluruh headings (`Display`, `H1`–`H4`)
- Teks baca artikel Deep Dive (`Simple`, `Detailed`, `Academic`)
- Navigasi, tombol, tab, form input, label, badge, dialog, dan metadata umum
- Judul paper, abstrak, dan nama penulis pada katalog Research Library

### 1.2 Monospace & Technical Identifiers (`--font-mono`)

```css
--font-mono:
  "Google Sans Code",
  ui-monospace,
  SFMono-Regular,
  Menlo,
  Monaco,
  Consolas,
  monospace;
```

**Cakupan Penggunaan Terbatas (Fungsional Saja):**
- Tag `<code>`, `<pre>`, dan `<kbd>` (shortcut `Ctrl+K`)
- Identifier DOI (`10.1038/s41586-024-...`) pada detail paper dan badge referensi agar karakter alfanumerik/garis miring terbaca jelas
- Label teknis pendek (mis. nomor halaman sitasi `p. 4`, versi prompt `v1.0.0`, status/ID log di Admin `/admin/jobs`)
- **Larangan:** Jangan memakai `--font-mono` untuk paragraf deskripsi, nama penulis, atau seluruh baris metadata agar antarmuka tetap terasa editorial, bukan terminal developer.

---

## 2. Verifikasi Paket Font, Lisensi & Ketersediaan Variable Axes

Berdasarkan verifikasi terhadap registri npm, Fontsource v5, dan katalog resmi Google Fonts per 2026-12-14:

| Paket / Sumber | Status Ketersediaan | CSS `font-family` yang Diekspor | Dukungan Weight & Axis (Fakta Paket) | Lisensi | Kelayakan Produksi & Self-Hosting |
|---|---|---|---|---|---|
| **`@fontsource-variable/google-sans-flex`** | **Tersedia di npm & Fontsource** | `"Google Sans Flex Variable"` | Font upstream mendukung 6 axes (`wght` `1–1000`, `opsz` `1–144`, `wdth` `25–151`, `slnt` `-10–0`, `GRAD` `0–100`, `ROND` `0–100`). Berdasarkan dokumentasi pola Fontsource v5 (`wght.css`, `standard.css`, `full.css`, `wght-italic.css`), **pemetaan file CSS kemasan paket dan deklarasi `@font-face` axis aktual belum terverifikasi di `node_modules` lokal** sebelum `pnpm add` di Phase 1. Konfigurasi default MVP Knowvia mengimpor `wght.css` (memuat dan mengaktifkan axis `wght` saja). Subset `unicode-range` + `font-display: swap`. | **SIL Open Font License 1.1 (`OFL-1.1`)** | **Legal & Bebas Biaya** untuk penggunaan komersial, modifikasi, dan bundling/self-hosting di aplikasi web produksi |
| **`@fontsource/google-sans-code`** | **Tersedia di npm & Fontsource** | `"Google Sans Code"` | **Paket statis** (tidak memiliki variable axes); menyediakan bobot `300`, `400`, `500`, `600`, `700`, `800` (`normal` & `italic`) per file CSS (`400.css`, `500.css`, dll.) | **SIL Open Font License 1.1 (`OFL-1.1`)** | **Legal & Bebas Biaya** untuk self-hosting dalam aplikasi web produksi |
| **Google Fonts CDN / `next/font/google`** (`Google_Sans_Flex`, `Google_Sans_Code`) | **Tersedia di Google Fonts** | Dihasilkan otomatis oleh `next/font` via CSS variable | Mendukung variable axes pada `Google_Sans_Flex` & static/variable weights pada `Google_Sans_Code` | **SIL OFL-1.1** | Legal, namun pada Next.js 15 memunculkan peringatan build `Failed to find font override values for font 'Google Sans Flex'` (memerlukan `adjustFontFallback: false`) dan membutuhkan konektivitas ke Google saat build/runtime |

### 2.1 Audit Variable Axes `Google Sans Flex` (4 Tingkat Verifikasi)

Jangan mengklaim seluruh 6 axis aktif di browser maupun menganggap pemetaan file paket Fontsource sudah terverifikasi sebelum pemeriksaan `node_modules` dilakukan. Status seluruh 6 axis dibedakan secara eksplisit dalam **4 tingkat**:

1. **Font Upstream (`Google Sans Flex`)**: Axis dan rentang yang tersedia di sumber font resmi.
2. **Paket Fontsource (`@fontsource-variable/google-sans-flex`)**: Pola file CSS pada dokumentasi Fontsource v5 (`wght.css`, `standard.css`, `full.css`, `wght-italic.css`); **ketersediaan file aktual dan deklarasi axis di dalam paket belum terverifikasi di `node_modules`** hingga instalasi Phase 1 (`pnpm add`).
3. **Stylesheet yang Diimpor Default (`wght.css`)**: Axis yang benar-benar dimuat oleh import default Knowvia (`@fontsource-variable/google-sans-flex/wght.css`).
4. **Aktif pada Konfigurasi Knowvia MVP**: Axis yang benar-benar dipakai oleh CSS komponen Knowvia.

| Axis | Makna | 1. Upstream `Google Sans Flex` (Default) | 2. Paket Fontsource *(Belum Terverifikasi di `node_modules`)* | 3. Dimuat oleh Import Default (`wght.css`) | 4. Status Aktif di Knowvia MVP |
|---|---|---|---|---|---|
| **`wght`** | Ketebalan huruf (*Weight*) | `1` – `1000` (`400`) | Pola `wght.css` *(serta varian multi-axis bila tersedia)* | **Ya (Dimuat)** | **Aktif & Wajib.** Dipakai untuk bobot `400`, `500`, `600` via CSS standar `font-weight`. |
| **`opsz`** | *Optical size* (penyesuaian detail ukuran teks kecil vs besar) | `1` – `144` (`18`) | Pola `standard.css` / `full.css` *(belum terverifikasi di `node_modules`)* | **Tidak dimuat** | **Tidak Aktif / Tidak Diklaim Aktif** selama memakai `wght.css`. Hanya dapat dipakai jika stylesheet yang memuat `opsz` dipilih & diverifikasi di `node_modules` pada Phase 1 (dengan slice `latin <= 150 KB`). |
| **`slnt`** | Kemiringan (*Slant* / oblique) | `-10` – `0` (`0`) | Pola `wght-italic.css` / `full.css` *(belum terverifikasi di `node_modules`)* | **Tidak dimuat** | **Tidak Aktif pada Default MVP (`wght.css`).** Opsional dievaluasi saat `pnpm add` jika file italic terpisah tersedia tanpa `full.css`. |
| **`wdth`** | Lebar karakter (*Width*) | `25` – `151` (`100`) | Pola `full.css` / file axis khusus *(belum terverifikasi di `node_modules`)* | **Tidak dimuat** | **Tidak Aktif & Tidak Digunakan.** Tidak relevan untuk UI ilmiah dan dapat merusak konsistensi measure `680px`. |
| **`GRAD`** | Ketebalan optik tanpa reflow (*Grade*) | `0` – `100` (`0`) | Pola `full.css` / file axis khusus *(belum terverifikasi di `node_modules`)* | **Tidak dimuat** | **Tidak Aktif & Tidak Digunakan.** Tidak ada dark theme atau transisi grade di MVP. |
| **`ROND`** | Kebulatan sudut (*Roundness*) | `0` – `100` (`0`) | Pola `full.css` / file axis khusus *(belum terverifikasi di `node_modules`)* | **Tidak dimuat** | **Tidak Aktif & Tidak Digunakan.** Knowvia mempertahankan karakter editorial formal, bukan display rounded. |

> **Aturan Mutlak Fontsource v5:** Impor **hanya satu** varian stylesheet dari `@fontsource-variable/google-sans-flex` (`wght.css` sebagai default MVP, atau satu stylesheet terverifikasi yang dipilih saat Phase 1 — tidak pernah mengimpor varian ganda sekaligus maupun `full.css`) agar tidak terjadi duplikasi definisi `@font-face` dan pembengkakan payload.

---

## 3. Strategi Font Loading: Perbandingan & Rekomendasi Final

### 3.1 Perbandingan Opsi

| Kriteria | Opsi A — Google Fonts CDN / `next/font/google` | Opsi B — Self-Hosted via Fontsource (`@fontsource*`) |
|---|---|---|
| **Kemudahan Integrasi** | Sangat mudah di Next.js (`next/font/google`), kecuali peringatan fallback metric pada `Google_Sans_Flex` | Mudah: `pnpm add` + import CSS selektif di `src/app/layout.tsx` |
| **External Dependency** | Bergantung pada konektivitas ke `fonts.googleapis.com` saat build (`next/font`) atau saat runtime (link `<head>`) | **Nol dependensi eksternal** saat build maupun runtime |
| **Performance & Caching** | Baik via `next/font` (self-host saat build), namun `Google_Sans_Flex` butuh `adjustFontFallback: false` | Bundled langsung sebagai static chunk Next.js dengan hash immutable (`Cache-Control: immutable`) + `unicode-range` subsetting |
| **Privacy** | Aman jika memakai `next/font`, berisiko kebocoran IP jika memakai `<link>` CDN langsung | **100% privat** (nol request ke server Google pihak ketiga) |
| **Offline / Local Dev & Firewall** | Gagal jika mesin development / Docker build / jaringan sekolah terisolasi dari CDN | **100% andal** untuk development offline, Docker CI, dan jaringan institusi pendidikan di Indonesia |

### 3.2 Rekomendasi Final: **Opsi B — Self-Hosted dengan Fontsource**

Knowvia memilih **Self-Hosted via Fontsource** (`@fontsource-variable/google-sans-flex` + `@fontsource/google-sans-code`) dengan strategi optimasi ketat agar payload tetap ringan:

1. **Import Axis/Weight Selektif (Bukan `full.css`):**
   - Untuk `@fontsource-variable/google-sans-flex`, **dilarang** memakai `full.css`. Gunakan **`wght.css`** sebagai default aman MVP (hanya memuat axis `wght`; optical sizing `opsz` tidak dimuat dan tidak diklaim aktif). Peralihan ke stylesheet yang memuat `opsz` (seperti `standard.css`) atau penambahan italic (`wght-italic.css`) hanya boleh dilakukan setelah pemeriksaan aktual `node_modules` di Phase 1 memastikan ketersediaan file, axis yang dimuat, serta ukuran slice `latin <= 150 KB` tanpa mengimpor `full.css`.
   - Untuk `@fontsource/google-sans-code` (paket statis tanpa variable axes), import **hanya `400.css` dan `500.css`**.
2. **`font-display: swap`:** Fontsource menyertakan `font-display: swap` secara bawaan sehingga teks langsung tampil tanpa FOIT (*Flash of Invisible Text*).
3. **Subsetting Otomatis:** File CSS Fontsource memecah font berdasarkan `unicode-range` (`latin`, `latin-ext`, dll.). Browser pengguna berbahasa Indonesia dan Inggris hanya mengunduh slice `latin`.
4. **Pencegahan Layout Shift (CLS):** Pastikan aturan fallback system (`-apple-system`, `Segoe UI`, `Roboto`) terpasang di `--font-sans` dengan `line-height` konsisten.
5. **Preload Selektif:** Hanya preload slice `latin` dari `google-sans-flex` (1 file WOFF2 utama) bila audit Lighthouse menunjukkan pergeseran layout; jangan mem-preload `google-sans-code` karena hanya dipakai sekunder.

### 3.3 Rancangan Integrasi Konseptual (Next.js 15 App Router + Tailwind CSS v4)

*(Catatan: bagian ini adalah rancangan konseptual untuk Phase 1 — bukan implementasi kode saat ini.)*

1. **Satu Lokasi Import di Root Layout (`src/app/layout.tsx`, tepat sebelum `./globals.css`):**
   ```tsx
   // src/app/layout.tsx (konseptual)
   import "@fontsource-variable/google-sans-flex/wght.css";
   import "@fontsource/google-sans-code/400.css";
   import "@fontsource/google-sans-code/500.css";
   import "./globals.css";
   ```
   *(Catatan: `src/app/[locale]/layout.tsx` tidak mengimpor Fontsource lagi agar tidak terjadi duplikasi stylesheet antar-locale.)*
2. **Konfigurasi di `src/app/globals.css` (Tailwind CSS v4 `@theme inline`):**
   ```css
   @theme inline {
     --font-sans:
       "Google Sans Flex Variable",
       "Google Sans Flex",
       "Google Sans",
       "Google Sans Text",
       -apple-system,
       BlinkMacSystemFont,
       "Segoe UI",
       Roboto,
       sans-serif;
     --font-mono:
       "Google Sans Code",
       ui-monospace,
       SFMono-Regular,
       Menlo,
       Monaco,
       Consolas,
       monospace;
   }
   ```
3. Class utilitas standar `font-sans` diterapkan pada `<body>` bersama `antialiased`, dan `font-mono` diterapkan pada `code, pre, kbd, .font-mono`.

### 3.4 Kebijakan Properti CSS Standar vs `font-variation-settings`

Knowvia menerapkan kebijakan properti CSS tipografi berikut pada konfigurasi default MVP (`wght.css`):
1. **`font-weight` Standar Wajib Digunakan:** Seluruh komponen UI dan teks baca wajib menggunakan bobot CSS standar **`400`**, **`500`**, dan **`600`** (`font-normal`, `font-medium`, `font-semibold`), yang secara langsung menggerakkan axis `wght` dari `@fontsource-variable/google-sans-flex/wght.css`.
2. **Kebijakan `font-optical-sizing: auto`:** Selama Knowvia mengimpor `wght.css` (yang hanya mengaktifkan axis `wght`), **optical sizing tidak diklaim aktif** dan tidak dicantumkan sebagai fitur yang aktif pada konfigurasi MVP. `font-optical-sizing: auto` hanya boleh diterapkan dan diklaim aktif apabila di masa depan stylesheet yang benar-benar memuat axis `opsz` dipilih secara eksplisit serta diverifikasi di `node_modules`.
3. **Larangan `font-variation-settings` di Komponen UI MVP:** `font-variation-settings` **tetap tidak digunakan** pada komponen UI MVP. Sesuai aturan CSS Fonts Level 4, properti low-level ini menimpa seluruh axis yang tidak disebut ulang ke nilai default pada elemen turunan dan berisiko merusak pewarisan `font-weight` dari utilitas Tailwind.

---

## 4. Typography Scale & Hierarchy

Skala tipografi menggunakan satuan `rem` berbasis root `16px` dengan **batas minimum mutlak `12px` (`0.75rem`)** untuk teks antarmuka (menghindari teks `11px` dari referensi yang terlalu kecil untuk keterbacaan akademik).

| Element | Font Size (Desktop) | Font Size (Mobile) | Line Height | Weight | Letter Spacing | Family |
|---|---|---|---|---|---|---|
| **Display / Hero** | `3rem` (`48px`, fluid via `clamp`) | `2rem` (`32px`) | `1.12` | `600` | `-0.025em` | `--font-sans` |
| **H1** | `2.25rem` (`36px`, fluid via `clamp`) | `1.625rem` (`26px`) | `1.20` | `600` | `-0.02em` | `--font-sans` |
| **H2** | `1.75rem` (`28px`, fluid via `clamp`) | `1.375rem` (`22px`) | `1.25` | `600` | `-0.015em` | `--font-sans` |
| **H3** | `1.25rem` (`20px`) | `1.125rem` (`18px`) | `1.35` | `600` | `-0.01em` | `--font-sans` |
| **H4** | `1.0625rem` (`17px`) | `1rem` (`16px`) | `1.40` | `600` | `-0.005em` | `--font-sans` |
| **Body Large** | `1.125rem` (`18px`) | `1.0625rem` (`17px`) | `1.65` | `400` | `0em` | `--font-sans` |
| **Body** *(UI Default)* | `1rem` (`16px`) | `1rem` (`16px`) | `1.50` | `400` | `0em` | `--font-sans` |
| **Body Small** | `0.875rem` (`14px`) | `0.875rem` (`14px`) | `1.50` | `400` | `0em` | `--font-sans` |
| **Caption** | `0.8125rem` (`13px`) | `0.8125rem` (`13px`) | `1.45` | `400` | `0.005em` | `--font-sans` |
| **Label** *(Form / Eyebrow / Tab)* | `0.75rem` (`12px`) | `0.75rem` (`12px`) | `1.35` | `500` | `0.03em` *(uppercase eyebrow: `0.06em`)* | `--font-sans` |
| **Button** | `0.875rem` (`14px`) *(CTA besar: `0.9375rem` / `15px`)* | `0.875rem` (`14px`) | `1.25` | `500` | `0em` | `--font-sans` |
| **Input** | `0.9375rem` (`15px`) | `1rem` (`16px`)* | `1.40` | `400` | `0em` | `--font-sans` |
| **Code** *(Block / Inline / DOI / `kbd`)* | `0.875rem` (`14px` block) / `0.8125rem` (`13px` inline) | `0.8125rem` (`13px`) / `0.75rem` (`12px` `kbd`) | `1.60` *(block)* / `1.35` *(inline)* | `400` / `500` | `0em` | `--font-mono` |

*\*Catatan Input Mobile: Ukuran `16px` (`1rem`) pada mobile wajib diterapkan untuk mencegah Safari/iOS melakukan auto-zoom saat kolom pencarian atau form disentuh.*

### Catatan Bilingual (`id` vs `en`)
- Kalimat Bahasa Indonesia rata-rata 10–20% lebih panjang dibanding padanan Bahasa Inggris. Oleh karena itu, **hindari `text-transform: uppercase` pada heading panjang**, dan batasi tracking lebar (`0.06em`) hanya untuk eyebrow label singkat (`1–3` kata).
- Gunakan `font-variant-numeric: tabular-nums` pada angka statistik, jumlah sitasi, tahun publikasi, dan sel angka pada tabel ilmiah agar kolom angka sejajar vertikal.

---

## 5. Deep Dive Reading Typography (Long-Form Standard)

Halaman **Deep Dive Reader** memiliki profil tipografi khusus yang konsisten di seluruh tiga tingkat kedalaman (**Simple**, **Detailed**, **Academic**). Peralihan kedalaman mengubah kompleksitas narasi dan struktur bukti, **bukan** ukuran font dasar maupun ritme baca.

### 5.1 Parameter Dasar Reading Column

| Parameter | Nilai Standar | Alasan Ergonomis |
|---|---|---|
| **Reading Column Width** | `680px` (`max-width: 680px`) | Menghasilkan `62–72` karakter per baris pada ukuran `17px` — rentang optimal untuk bacaan panjang tanpa kelelahan mata |
| **Reading Body Font Size** | `1.0625rem` (`17px` desktop) / `1rem` (`16px` mobile) | Sedikit lebih lega dibanding UI default (`16px`) untuk kenyamanan membaca paragraf ilmiah |
| **Reading Line Height** | `1.75` (`~29.75px` pada `17px`) | Memberi ruang napas cukup bagi subskrip, angka statistik, badge sitasi inline, dan baris persamaan |
| **Paragraph Spacing** | `1.25rem` (`20px`) | Memisahkan gagasan dengan jelas tanpa memutus alur baca |
| **Section Spacing** | `2.5rem` (`40px`) antar section Deep Dive (`1..14`) | Memberi jeda struktural yang jelas antar bagian seperti *Methodology*, *Findings*, dan *Limitations* |
| **Section Heading (`H2`)** | `clamp(1.375rem, 1.2rem + 0.7vw, 1.75rem)` (`22px–28px`), margin-top `32px`, margin-bottom `12px` | Mengikat judul bagian dengan paragraf di bawahnya |
| **Sub-Heading (`H3` / `H4`)** | `20px` (`H3`) / `17px` (`H4`), weight `600` | Memudahkan pemindaian di mode `Detailed` dan `Academic` |

### 5.2 Profil Tipografi Spesifik per Jenis Elemen Konten

| Konteks Konten | Mapping Blok / Elemen | Spesifikasi Tipografi |
|---|---|---|
| **1. Artikel Umum (`Simple`)** | `paragraph`, `heading`, `list` | `17px` / `1.75` (`--fg-primary`), paragraf ringkas, poin `list` dengan jarak `8px` antar-item |
| **2. Artikel Ilmiah (`Detailed` / `Academic`)** | `paragraph`, `heading`, `list` | Tetap `17px` / `1.75` agar konsisten saat toggle kedalaman; mendukung `tabular-nums` untuk nilai *p-value*, CI, dan ukuran sampel |
| **3. Kutipan Paper (`blockquote`)** | `blockquote` (`data.text`, `data.attribution`) | `16px` / `1.65`, italic halus atau regular dengan border kiri `3px solid var(--border-strong)`, padding-left `16px`, `--fg-secondary`; `attribution` memakai `13px` weight `500` |
| **4. Referensi & Sitasi (`citation`)** | `citation` (`kind: "reference"` vs `kind: "evidence"`) | Inline pill badge `12px` (`0.75rem`), weight `500`, `--font-sans` untuk label + `--font-mono` untuk nomor halaman (`p. 4`) atau DOI pendek. Daftar **References** (Section 14) memakai `14px` / `1.6` dengan DOI `--font-mono` `13px` |
| **5. Tabel Ilmiah (`table`)** | `table` (`caption`, `headers`, `rows`) | `headers`: `12px` (`0.75rem`), weight `600`, `--fg-secondary`, bg `--bg-surface-muted`; `rows`: `14px` (`0.875rem`), LH `1.5`, `tabular-nums`; `caption`: `13px` di atas atau bawah tabel (`--fg-tertiary`) |
| **6. Persamaan Matematika (`math`)** | `math` (KaTeX `displayMode: true/false`) | Font bawaan KaTeX pada ukuran `1.05em` relatif terhadap reading body (`~18px`), ditempatkan dalam kontainer scroll horizontal (`overflow-x: auto`) dengan latar `--bg-surface-muted` tipis untuk `displayMode: true` |
| **7. Caption Gambar (`image_caption`)** | `image_caption` (`text`, `credit`) | `13px` (`0.8125rem`), LH `1.45`, `--fg-secondary`; `credit` dipisah `·` memakai `--fg-tertiary` |
| **8. Catatan Editorial (`callout`)** | `callout` (`info`, `warning`, `limitation`, `finding`) | `title`: `14px` (`0.875rem`), weight `600`; `text`: `15px` (`0.9375rem`), LH `1.65`; di dalam kontainer dengan border kiri/penuh sesuai semantic token |
| **9. Evidence Block (`evidence` / Popover)** | `EvidencePopover` & panel verifikasi | Klaim (`claim`): `14px` weight `500` (`--fg-primary`); Kutipan sumber (`quote`): `14px` LH `1.6` di dalam well `--bg-surface-muted`; Metadata sumber (`Paper`, `p. X`, status): `12px` (`--font-mono` untuk `p. X`) |

---

## 6. Responsive Typography Rules

Knowvia memakai `clamp()` hanya pada heading besar (`Display`, `H1`, `H2`) agar penskalaan mulus antar layar tanpa media query berlebih, sementara teks baca dan UI memakai step breakpoint yang terkontrol:

```css
--text-display: clamp(2rem, 1.5rem + 2.2vw, 3rem);     /* 32px -> 48px */
--text-h1:      clamp(1.625rem, 1.35rem + 1.2vw, 2.25rem); /* 26px -> 36px */
--text-h2:      clamp(1.375rem, 1.2rem + 0.7vw, 1.75rem);  /* 22px -> 28px */
```

| Aturan Responsif | Ketentuan Wajib |
|---|---|
| **Minimum Text Floor** | Tidak ada teks yang terbaca pengguna di bawah **`12px` (`0.75rem`)**. |
| **Mobile Input Size** | Seluruh `<input>`, `<textarea>`, dan `<select>` menggunakan **`16px` (`1rem`)** pada layar `< 768px`. |
| **Mobile Reading Comfort** | Reading body di mobile adalah `16px` dengan line-height `1.7` dan padding layar minimal `16px`. |
| **Overflow Guard untuk DOI & Math** | DOI panjang (`overflow-wrap: anywhere`) dan persamaan KaTeX (`overflow-x: auto`) tidak boleh menyebabkan horizontal scroll pada `<body>`. |

---

## 7. Usage Rules & Anti-Patterns

1. **Jangan mencampur font luar:** Tidak menggunakan `Inter`, `Instrument Sans`, `Urbanist`, `DM Mono`, `JetBrains Mono`, atau `Anton` dari file referensi.
2. **Jangan menaikkan weight secara berlebihan:** Gunakan weight `400` untuk body, `500` untuk tombol/label/badge, dan `600` (SemiBold) untuk seluruh heading. Hindari `700`/`800` pada teks panjang karena membuat halaman terasa berat.
3. **Gunakan `tabular-nums` pada data kuantitatif:** Selalu aktifkan pada jumlah sitasi, tahun, persentase statistik, dan timer reading time.
4. **Konsistensi antar bahasa:** Pastikan `lang="id"` atau `lang="en"` disetel pada elemen `<html>` agar fitur *hyphenation* dan *screen reader* bekerja tepat sesuai locale aktif.

---

## 8. Change Log (`v1.0 → v1.0.1`)

| Versi | Perubahan | Alasan |
|---|---|---|
| `1.0` | Rilis awal Typography System Knowvia | Menetapkan font stack Google Sans Flex + Google Sans Code, strategi Fontsource, dan skala tipografi 13 elemen |
| `1.0.1` | Memisahkan kemampuan upstream vs axis yang aktif pada file CSS Fontsource v5 (`wght.css` vs `standard.css` vs `full.css`); menambahkan tabel audit 6 variable axes (`wght`, `opsz`, `wdth`, `slnt`, `GRAD`, `ROND`); mengunci aturan single-import di root layout Next.js App Router; skala tipografi v1.0 dipertahankan 100% | Menghindari klaim axis yang tidak dimuat oleh stylesheet `wght.css` dan menjaga bundle font tetap optimal |
| `1.0.1` *(2026-12-14 Micro-Refinement)* | Melengkapi rentang nilai eksak seluruh 6 axis (`wght 1–1000`, `opsz 1–144`, `wdth 25–151`, `slnt -10–0`, `GRAD 0–100`, `ROND 0–100`); menandai `standard.css` & `wght-italic.css` sebagai `[Belum terverifikasi di node_modules]`; menambahkan Section 3.4 (kewajiban `font-weight` / properti CSS standar vs larangan `font-variation-settings`) dan contoh konkret `src/app/layout.tsx` | Menjaga konsistensi pewarisan bobot Tailwind dan memastikan tidak ada klaim file internal `node_modules` sebelum instalasi Phase 1 |
| `1.0.1` *(2026-12-14 Final Font Patch)* | Menghapus klaim `font-optical-sizing: auto` sebagai fitur aktif pada konfigurasi default `wght.css`; membedakan status 6 variable axes ke dalam 4 tingkat eksplisit (upstream `Google Sans Flex`, paket Fontsource belum terverifikasi di `node_modules`, stylesheet terimpor `wght.css`, dan axis aktif Knowvia MVP); mempertahankan `wght.css` sebagai default MVP tanpa mengubah font stack maupun skala tipografi | Menjamin akurasi teknis penuh bahwa `wght.css` hanya mengaktifkan `wght` dan `font-optical-sizing: auto` tidak diklaim aktif sebelum stylesheet ber-axis `opsz` dipilih dan diverifikasi |
