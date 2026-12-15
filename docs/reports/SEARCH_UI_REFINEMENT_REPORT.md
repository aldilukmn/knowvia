# LAPORAN PENYEMPURNAAN UI PENCARIAN NAVBAR
## Knowvia — *A pathway to knowledge*

**Tanggal:** 2026-12-15  
**Direktori Proyek:** `D:\Website\knowvia`  
**Komponen Terdampak:** `SearchTriggerDialog` (`src/components/layout/search-trigger-dialog.tsx`), terintegrasi di `SiteHeader` (`src/components/layout/site-header.tsx`).

---

## 1. Akar Masalah Munculnya 3 Kontrol Pencarian di Navbar

Audit terhadap [`src/components/layout/search-trigger-dialog.tsx`](../../src/components/layout/search-trigger-dialog.tsx) dan hasil kompilasi CSS Tailwind CSS v4 (`.next/static/css/app/layout.css`) membuktikan penyebab pasti mengapa tiga tombol pencarian muncul berdampingan pada viewport desktop:

1. **Lima Elemen `<button>` Terpisah di DOM:**
   `SearchTriggerDialog` sebelumnya merender **5 tombol pemicu berbeda** untuk 5 rentang lebar layar (`< 768px`, `768–899px`, `900–1023px`, `1024–1199px`, dan `>= 1200px`), lalu mengandalkan kombinasi class Tailwind `hidden`, `md:inline-flex`, `min-[900px]:hidden`, `min-[900px]:inline-flex`, `lg:hidden`, `lg:inline-flex`, `min-[1200px]:hidden`, dan `min-[1200px]:inline-flex` agar hanya satu yang tampil.
2. **Urutan Cascade Tailwind CSS v4 antara Breakpoint Arbitrary dan Named:**
   Pada CSS terkompilasi `layout.css`, Tailwind CSS v4 memancarkan seluruh utility media query arbitrary (`min-[900px]:`, `min-[1200px]:`) **lebih awal** (baris `1949–1972`) daripada named theme breakpoints `md:` (`48rem`, baris `2033`) dan `lg:` (`64rem`, baris `2093`):
   - Tombol ke-2 (`md:inline-flex min-[900px]:hidden` — `"Cari"`) tetap tampil di desktop karena `.md:inline-flex` (baris `2033`) menimpa `.min-[900px]:hidden` (baris `1949`).
   - Tombol ke-4 (`lg:inline-flex min-[1200px]:hidden` — `"Cari... Ctrl+K"`) tetap tampil di desktop `>= 1200px` karena `.lg:inline-flex` (baris `2093`) menimpa `.min-[1200px]:hidden` (baris `1966`).
   - Tombol ke-5 (`min-[1200px]:inline-flex` — `"Cari riset, topik, ... Ctrl+K"`) juga aktif pada `>= 1200px`.
   - Akibatnya, pada desktop `>= 1200px`, **ketiga kontrol tampil bersamaan** di sebelah satu sama lain.

---

## 2. Fungsi Aktual Setiap Kontrol & Audit Shortcut

| Kontrol yang Sebelumnya Tampil | Lokasi & Komponen | Fungsi Aktual | Konflik Shortcut / State? |
|---|---|---|---|
| **1. Tombol `"Cari"`** | `SearchTriggerDialog` (tombol ke-2) | Memanggil `setOpen(true)` untuk membuka `<Dialog>` global *"Telusuri Knowvia"*. | Tidak; berbagi satu state `open` di `SearchTriggerDialog`. |
| **2. Tombol `"Cari..."` + `Ctrl+K`** | `SearchTriggerDialog` (tombol ke-4) | Memanggil `setOpen(true)` untuk membuka **dialog yang sama persis** (*"Telusuri Knowvia"*). | Tidak; hanya indikator UI duplikat. |
| **3. Tombol `"Cari riset, topik, ..."` + `Ctrl+K`** | `SearchTriggerDialog` (tombol ke-5) | Memanggil `setOpen(true)` untuk membuka **dialog yang sama persis** (*"Telusuri Knowvia"*). | Tidak; hanya terdapat **1 listener `window.addEventListener("keydown")`** di `SearchTriggerDialog`. |
| **Input Hero `"Cari judul Deep Dive, pertanyaan riset, atau DOI..."`** | [`QuestionSearchBar`](../../src/components/explore/question-search-bar.tsx) (di halaman Explore) | **Berbeda tujuan:** Melakukan pencarian langsung katalog Deep Dive `PUBLISHED` pada PostgreSQL melalui parameter URL (`/${locale}?q=...`), independen dari dialog global. | Tidak; tidak mendaftarkan `Ctrl+K` dan tetap dipertahankan utuh. |

---

## 3. Daftar File yang Diubah

| File | Perubahan & Penjelasan |
|---|---|
| [`src/components/layout/search-trigger-dialog.tsx`](../../src/components/layout/search-trigger-dialog.tsx) | Mengonsolidasi 5 tombol pemicu duplikat menjadi **1 elemen `<button data-testid="navbar-search-trigger">` tunggal** yang responsif secara murni via visibilitas child (`Search` ikon selalu tampil; label singkat `"Cari"` / `"Search"` tampil mulai `md:`; `<kbd>Ctrl+K</kbd>` tampil mulai `lg:`), menghapus import `Button` yang tidak lagi terpakai, serta mempertahankan 1 listener `Ctrl+K`/`Cmd+K` dan `<Dialog>` global. |
| [`next.config.ts`](../../next.config.ts) | Menambahkan `distDir: process.env.NEXT_DIST_DIR || ".next"` agar build & verifikasi Playwright dapat diisolasi ke `.next-verify` tanpa bertabrakan dengan `.next` server dev yang sedang berjalan. |
| [`tests/unit/ui-foundation.test.tsx`](../../tests/unit/ui-foundation.test.tsx) | Memperketat assertion agar jumlah tombol pemicu pencarian di navbar persis `1` pada `id` (`"Cari"`) dan `en` (`"Search"`), serta menguji toggle berulang `Ctrl+K` tanpa menghasilkan dialog duplikat. |
| [`tests/e2e/frontend-foundation.spec.ts`](../../tests/e2e/frontend-foundation.spec.ts) | Menambahkan verifikasi jumlah trigger pencarian terlihat di `<header>` (`visibleSearchTriggers === 1`) pada seluruh 7 viewport × 2 bahasa (`14` kombinasi), serta pengujian klik tombol trigger navbar + toggle `Ctrl+K` berulang. |
| [`docs/reports/SEARCH_UI_REFINEMENT_REPORT.md`](./SEARCH_UI_REFINEMENT_REPORT.md) | Laporan ini. |
| [`docs/README.md`](../README.md) | Menambahkan indeks ke laporan ini. |

---

## 4. Arsitektur Interaksi Pencarian Final

1. **Navbar Global (`SearchTriggerDialog` di `SiteHeader`):**
   - Hanya merender **1 tombol** dengan `data-testid="navbar-search-trigger"`, `aria-label="Cari riset, topik, atau DOI..."` (`id`) / `"Search research, topics, or DOI..."` (`en`):
     - **Mobile (`< 768px`):** Tombol ikon `44×44px` (`h-11 w-11`).
     - **Tablet (`768px–1023px`):** Pill ringkas ikon + label `"Cari"` / `"Search"` (`75px` `id`, `90px` `en`), tanpa badge `Ctrl+K`.
     - **Desktop (`>= 1024px`):** Pill ringkas ikon + `"Cari"` / `"Search"` + 1 badge `<kbd>Ctrl+K</kbd>` (`140px` `id`, `156px` `en`).
   - Klik tombol maupun shortcut keyboard **`Ctrl+K` / `Cmd+K`** (1 listener tunggal pada `window`) membuka dan men-toggle 1 `<Dialog>` global yang sama.
2. **Explore Hero (`QuestionSearchBar` di `/[locale]`):**
   - Tetap menjadi antarmuka pencarian langsung utama di halaman Explore (`#explore-search-input`, `"Cari judul Deep Dive, pertanyaan riset, atau DOI..."`), menavigasikan ke `/${locale}?q=...` tanpa membuka modal global.

---

## 5. Hasil Verifikasi Browser & Responsivitas

### A. Verifikasi Chromium Live (Tanpa Fixture, `next start` port `3005` + PostgreSQL 16 Nyata)

| Viewport & Locale | Jumlah Trigger Terlihat | Teks Terlihat | Lebar Trigger | `Ctrl+K` Terlihat | Horizontal Overflow | Status |
|---|---:|---|---:|---|---|---|
| `/id` `390px` (Mobile) | `1` | *(ikon saja)* | `44px` | `false` | `false` | **`PASS`** |
| `/id` `768px` (Tablet) | `1` | `Cari` | `75px` | `false` | `false` | **`PASS`** |
| `/id` `1024px` (Desktop) | `1` | `Cari Ctrl+K` | `140px` | `true` | `false` | **`PASS`** |
| `/id` `1280px` (Desktop) | `1` | `Cari Ctrl+K` | `140px` | `true` | `false` | **`PASS`** |
| `/id` `1440px` (Desktop) | `1` | `Cari Ctrl+K` | `140px` | `true` | `false` | **`PASS`** |
| `/en` `390px` (Mobile) | `1` | *(ikon saja)* | `44px` | `false` | `false` | **`PASS`** |
| `/en` `768px` (Tablet) | `1` | `Search` | `90px` | `false` | `false` | **`PASS`** |
| `/en` `1024px` (Desktop) | `1` | `Search Ctrl+K` | `156px` | `true` | `false` | **`PASS`** |
| `/en` `1280px` (Desktop) | `1` | `Search Ctrl+K` | `156px` | `true` | `false` | **`PASS`** |
| `/en` `1440px` (Desktop) | `1` | `Search Ctrl+K` | `156px` | `true` | `false` | **`PASS`** |

**Verifikasi Interaksi Fungsional Live (`0` console/page errors):**
- `Ctrl+K` membuka tepat `1` dialog *"Telusuri Knowvia"*; tekan `Ctrl+K` kedua kali menutup dialog tanpa duplikasi.
- Klik `[data-testid="navbar-search-trigger"]` membuka dialog yang sama; `Escape` menutupnya.
- Submit `"kanopi"` pada `#explore-search-input` menavigasi ke `/id?q=kanopi` dan menampilkan kartu Deep Dive terkait secara independen tanpa membuka modal.
- Setelah navigasi ke `/id/deep-dive/urban-tree-canopy-heat-mortality`, trigger navbar tetap tunggal (`1`) dan berfungsi normal saat diklik.

### B. Quality Gates & Regresi Otomatis

| Pemeriksaan | Perintah | Hasil |
|---|---|---|
| TypeScript Strict | `pnpm --dir "D:\Website\knowvia" typecheck` | **`PASS`** (`exit 0`, `49.54s`) |
| ESLint | `pnpm --dir "D:\Website\knowvia" lint` | **`PASS`** (`exit 0`, `38.56s`) |
| Unit & API Tests | `pnpm --dir "D:\Website\knowvia" test` | **`PASS`** (`exit 0`, **15 file, 82/82 test lulus**, `76.20s`) |
| Production Build | `NEXT_DIST_DIR=.next-verify pnpm --dir "D:\Website\knowvia" build` | **`PASS`** (`exit 0`, `185.03s` saat verifikasi penuh; `.next-verify` dibersihkan setelah selesai) |
| Playwright Regression Suite | `pnpm exec playwright test` *(mode fixture terkontrol `KNOWVIA_E2E_SEED_FIXTURE=1`, 7 viewport `390–1440px` × `id`/`en`)* | **`PASS`** (`exit 0`, **25/25 Chromium test lulus**, `18.4s`) |

---

## 6. Keterbatasan Tersisa

1. **Dialog Pencarian Global Masih Placeholder Informatif Phase 1:** Input di dalam dialog `"Telusuri Knowvia"` / `"Search Knowvia"` belum terhubung ke indeks pencarian hibrida & lookup DOI (sesuai roadmap Phase 2, sebagaimana dijelaskan pada notice di dalam dialog), sedangkan pencarian katalog Deep Dive aktif ditangani oleh `QuestionSearchBar` di Explore.
2. **Server Dev Port `3000`:** Karena server dev sebelumnya (`next dev`) mengalami konflik `.next/` sebelum `NEXT_DIST_DIR` ditambahkan, bila Anda masih menjalankan `pnpm dev` lama pada port `3000`, hentikan (`Ctrl+C`) lalu jalankan ulang `pnpm dev` agar tampilan browser lokal Anda bersih dan bebas cache lama.
