# Knowvia UI/UX & Information Architecture
## *A pathway to knowledge.*

**Versi Dokumen:** 1.0.1 (Targeted Refinement dari v1.0)  
**Tanggal:** 2026-12-14  
**Status:** Canonical IA & Page Blueprint (Pre-Phase 1)  
**Acuan Teknis:** [TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md](file:///d:/Website/knowvia/docs/architecture/TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md)

---

## 1. Product Information Architecture

Struktur informasi Knowvia memetakan 6 modul produk PRD ke dalam tiga zona pengalaman utama (*Public*, *Authenticated Workspace*, dan *Admin / Editorial*), sesuai pembagian route `[locale]` pada blueprint teknis v1.1.2:

| Modul Produk | Zona Akses | Route Kanonis (`/[locale]/...`) | Status MVP |
|---|---|---|---|
| **1. Explore** | Public | `/id` & `/en` (`/[locale]/(public)/page.tsx`) — *canonical*; `/[locale]/explore` -> `308 Permanent Redirect` ke `/[locale]` | MVP (Phase 1) |
| **2. Research Library** | Public | `/papers`, `/papers/[id]`, `/topics/[slug]` | MVP (Phase 2) |
| **3. Deep Dive** | Public | `/deep-dive`, `/deep-dive/[slug]` | MVP (Phase 1 Reader / Phase 4 Catalog) |
| **4. Research Lab** | Authenticated | `/research-lab` (Analyze, Ask the Paper, Compare 2–3 Papers, Evidence Explorer) | MVP (Phase 3 & 5) |
| **5. Knowledge Graph** | Public (Preview di Paper Detail) | *Visualisasi graph interaktif penuh masuk Post-MVP*; relasi kutipan & topik tampil di `/papers/[id]` | Post-MVP *(Relasi dasar di Phase 2)* |
| **6. My Research** | Authenticated | `/collections`, `/bookmarks`, `/settings` *(+ Notes & Reading History)* | MVP (Phase 5) |
| **Editorial & Admin** | Editor / Admin | `/admin/papers`, `/admin/deep-dives`, `/admin/reviews`, `/admin/jobs` | MVP (Phase 4 & 6) |

---

## 2. Navigation Architecture

Knowvia menghindari menumpuk seluruh menu sekaligus. Navigasi dibedakan antara **Top Navigation Bar** (selalu ringkas, tinggi `56px`–`64px`, diadaptasi dari top bar bersih referensi) dan **Contextual Sidebar Rail** (hanya muncul di Workspace dan Admin).

### 2.1 Matriks Navigasi 3-Tier & Validasi Lebar 6 Viewport (`768px – 1440px`)

| Elemen Navigasi | Mobile (`< 768px`) | Tablet (`768px – 1023px`) | Desktop Compact (`1024px – 1199px`) | Desktop Full (`>= 1200px`) |
|---|---|---|---|---|
| **Logo Knowvia** (`108px`) | Kiri top bar | Kiri top bar | Kiri top bar | Kiri top bar |
| **Explore / Library / Deep Dives** | Di dalam Drawer (`☰`) | **3 link inti** (`Explore`, `Library`, `Deep Dives`, `~251px`) | **4 link** (`Explore`, `Library`, `Deep Dives`, `Research Lab`, `~367px`) | **4 link label penuh** (`Explore`, `Research Library`, `Deep Dives`, `Research Lab`, `~439px`) |
| **Research Lab** | Di dalam Drawer (`☰`) | **Di dalam Drawer (`☰`)** | **Tampil di top bar** | **Tampil di top bar** |
| **Search (`Ctrl+K`)** | Icon button `🔍` (`44×44px`) | **768–899px:** Tombol `Cari` (`88px`) · **900–1023px:** Compact Pill (`148px`) | Compact Pill `Cari... Ctrl+K` (`156px`) | Wide Pill (`240px`–`280px`) |
| **Language Switcher (`ID \| EN`)** | Di atas Drawer (`☰`) | **Tampil di top bar** (`72–76px`, tinggi `>= 44px`) | **Tampil di top bar** (`76px`) | **Tampil di top bar** (`76px`) |
| **Account / Auth** | Di dalam Drawer (`☰`) | **Avatar** (login) atau **`Masuk`** (guest, `72–76px`) | **`Masuk`+`Daftar`** (`156px`) atau **`My Research`+Avatar** (`148px`) | **`Masuk`+`Daftar`** (`156px`) atau **`My Research`+Avatar** (`148px`) |
| **Drawer Trigger (`☰`)** | **Aktif** (`44×44px`) | **Aktif** (`44×44px`) untuk menu sekunder (`Research Lab`, `My Research`, `Collections`, `Bookmarks`, `Daftar`, `Admin Studio`) | Tidak digunakan | Tidak digunakan |

**Audit Matematis Kebutuhan Lebar 6 Viewport:**
*Dasar ukuran: Google Sans Flex `14px` weight `500` + padding horizontal item; Logo `108px`; `Explore 75px`, `Library 70px`, `Research Library 142px`, `Deep Dives 98px`, `Research Lab 112px`; `ID|EN 72–76px`; worst-case Guest (`Masuk+Daftar 156px`) di desktop / `Masuk 72–76px` di tablet; `Drawer 44px`; Windows desktop scrollbar `17px` (`>= 1024px`); max container navbar `1280px`.*

| Viewport | Available Width | Navigation Width | Remaining Space | Recommended Layout |
|---|---:|---:|---:|---|
| **768px** (`pad 24×2`, scroll `0`) | `720px` | `663px` | `+57px` | **Tablet Compact (`768–899px`):** 3 link + tombol `Cari` (`88px`) + `ID\|EN` + `Masuk`/Avatar + Drawer `☰` |
| **900px** (`pad 24×2`, scroll `0`) | `852px` | `739px` | `+113px` | **Tablet Expanded (`900–1023px`):** 3 link + Compact Search Pill (`148px`) + `ID\|EN` + `Masuk`/Avatar + Drawer `☰` |
| **1024px** (`pad 32×2`, scroll `17`) | `943px` | `899px` *(vs Full `1067px` = `-124px` FAIL)* | `+44px` | **Desktop Compact (`1024–1199px`):** 4 link (`Library` ringkas) + Compact Pill (`156px`) + `ID\|EN` + `Masuk`+`Daftar` |
| **1100px** (`pad 32×2`, scroll `17`) | `1019px` | `899px` *(vs Full `1067px` = `-48px` FAIL)* | `+120px` | **Desktop Compact (`1024–1199px`):** 4 link (`Library` ringkas) + Compact Pill (`156px`) — versi Full masih overflow `-48px` |
| **1200px** (`pad 32×2`, scroll `17`) | `1119px` | `1067px` | `+52px` | **Desktop Full (`>= 1200px`):** 4 link penuh (`Research Library`) + Wide Pill (`240px`) + `ID\|EN` + `Masuk`+`Daftar` |
| **1440px** (`max 1280`, `pad 32×2`) | `1216px` | `1067px` | `+149px` | **Desktop Full (`>= 1200px`):** Centered `1280px` container, Search Pill dapat meluas hingga `280px` |

> **Catatan Validasi:** Hasil perhitungan membuktikan navigasi Desktop Full (`1067px`) **tidak muat** pada `1024px` (`-124px`) maupun `1100px` (`-48px`), sehingga Knowvia memakai `Desktop Compact` pada `1024–1199px` dan menyelaraskan `Desktop Full` pada `>= 1200px` (seragam dengan breakpoint Deep Dive Reader 2-kolom). Pengujian visual di browser nyata belum dijalankan pada tahap dokumentasi ini dan wajib diverifikasi pada Phase 1.

> **Prinsip Pengurangan Noise:** `Knowledge Graph` **tidak** dimasukkan ke Global Top Bar pada MVP agar tidak menjanjikan fitur post-MVP di navigasi utama, serta tidak ada nested menu di dalam Drawer Tablet.

### 2.2 Contextual Collapsible Left Rail (Workspace & Admin Only)

Diadaptasi dari rail navigasi referensi (`260px` lebar diperluas, `64px` collapsed dengan shortcut `[`), hanya aktif permanen pada desktop (`>= 1024px`) di route `(workspace)` dan `admin`. Pada **Mobile (`< 768px`) dan Tablet (`768px – 1023px`)**, Left Rail tidak dipaksakan sejajar di samping konten, melainkan dibuka lewat tombol menu kontekstual di sub-header menjadi **Sheet Drawer** satu lapis agar area kerja utama tetap lega:
- **Workspace Rail (`My Research` & `Research Lab`):**
  - `Research Lab` (Analyze PDF / Ask the Paper / Compare Papers)
  - `Bookmarks`
  - `Collections`
  - `Notes`
  - `Reading History`
  - `Preferences` (`/settings`)
- **Admin / Editorial Rail (`/admin/*`):**
  - `Deep Dives` (Draft, Review, Published)
  - `Editorial Reviews` & `Evidence Verification`
  - `Paper Catalog` (Curated Metadata & Delete Guard)
  - `Jobs & Audit Logs` (`/admin/jobs`)

### 2.3 Breadcrumb
- **Breadcrumb:** Ditampilkan pada halaman hierarki dalam (`/topics/[slug]`, `/papers/[id]`, `/deep-dive/[slug]`, `/admin/deep-dives/[id]`) memakai teks `13px` `--fg-secondary` dengan separator `/`.

---

## 3. Canonical Route Explore (`/id` dan `/en`) & Visual Direction Halaman Utama

### 3.0 Ketentuan Canonical Route & Konsistensi URL

Halaman utama **Explore** memiliki **satu canonical route per bahasa**:
- **`/id`** — Canonical Explore Homepage Bahasa Indonesia (default)
- **`/en`** — Canonical Explore Homepage Bahasa Inggris
- **`/` (root tanpa locale)** — Diarahkan oleh middleware `next-intl` ke `/id` (atau locale preferensi pengguna).
- **`/[locale]/explore`** — **Tidak dibuat sebagai halaman duplikat.** Route `/id/explore` dan `/en/explore` dikonfigurasi sebagai **`308 Permanent Redirect`** ke `/id` dan `/en` (di `next.config.ts` atau route redirect) agar tidak menimbulkan duplikasi konten, inkonsistensi navigasi, atau split SEO. *(Catatan: endpoint API backend `GET /api/v1/explore` tetap dipertahankan tanpa perubahan.)*

**Audit Konsistensi Canonical & `hreflang` Seluruh Route MVP:**
- Public: `/[locale]`, `/[locale]/papers`, `/[locale]/papers/[id]`, `/[locale]/topics/[slug]`, `/[locale]/deep-dive`, `/[locale]/deep-dive/[slug]` *(tag `<link rel="canonical">` menghapus query `?depth=` agar 3 kedalaman tetap terindeks sebagai 1 URL artikel)*
- Auth: `/[locale]/login`, `/[locale]/register`
- Workspace (`noindex`): `/[locale]/research-lab`, `/[locale]/collections`, `/[locale]/bookmarks`, `/[locale]/settings`
- Admin (`noindex`): `/[locale]/admin/papers`, `/[locale]/admin/deep-dives`, `/[locale]/admin/reviews`, `/[locale]/admin/jobs`

Halaman utama Explore dirancang dengan pendekatan **Search-Led & Question-First Discovery**: pengguna tidak perlu tahu judul jurnal atau DOI untuk mulai belajar.

### 3.1 Elemen Utama Explore (Urutan Hierarki Vertikal)

1. **Search-Led Hero (Tenang, Tanpa Banner Gambar Berat):**
   - Eyebrow badge: `Knowvia · A pathway to knowledge.`
   - Headline (`Display`): *"Pahami penelitian ilmiah dari rasa ingin tahu Anda."* / *"Explore scientific research through layered understanding."*
   - Sub-copy (`Body Large`, `--fg-secondary`, max-width `600px`): Penjelasan singkat tiga kedalaman baca (*Simple*, *Detailed*, *Academic*) dan analisis berbasis bukti.
   - **Primary Search Bar:** Input besar berfokus (`radius-xl`, border `--border-strong`) dengan toggle mode cepat (`Tanya / Kata Kunci` vs `DOI Lookup`) + tombol CTA `--primary`.
   - **Suggested Questions (`3–4` chip klik-langsung):** Contoh pertanyaan riset nyata yang langsung memicu pencarian topik/paper *(dikelola di frontend dari konfigurasi kurasi per locale atau dihubungkan ke topik populer tanpa tabel DB baru)*.
2. **Featured Deep Dives (Maks 3 Artikel Pilihan):**
   - Menampilkan kartu editorial berstatus `PUBLISHED` dalam bahasa aktif (`id` / `en`) dengan indikator badge kedalaman (`Simple · Detailed · Academic`), estimasi `readingTime` bahasa terkait, judul paper sumber, dan tahun terbit.
3. **Explore by Topic (Grid Ringkas 6–8 Kategori):**
   - Menampilkan `topics` bilingual (`nameId` / `nameEn`) sebagai daftar/grid ringan berborder hairline dengan jumlah paper atau deskripsi singkat 1 baris.
4. **Latest Curated Research & Popular Questions (List Row Bergaris Tipis):**
   - Daftar ringkas penelitian terbaru (`papers` dari database) tanpa membungkus setiap item dengan card tebal — cukup judul, penulis utama, tahun, badge `Open Access` bila tersedia, dan link ke Paper Detail.

### 3.2 Wireframe Tekstual: Explore Homepage

#### Desktop (`>= 1024px`, max-width `1160px` di atas `--bg-canvas` `#F6F2EB`)

```text
+----------------------------------------------------------------------------------+
| [Knowvia]   Explore   Library   Deep Dives   Research Lab   [ Search... Ctrl+K ] | [ID|EN] [Masuk]
+----------------------------------------------------------------------------------+
|                                                                                  |
|                     KNOWVIA · A PATHWAY TO KNOWLEDGE                             |
|          Pahami penelitian ilmiah, mulai dari pertanyaan Anda.                   |
|    Penjelasan bertingkat (Simple, Detailed, Academic) & analisis berbasis bukti. |
|                                                                                  |
|   +--------------------------------------------------------------------------+   |
|   | [🔍] Ketik pertanyaan penelitian, topik, atau tempel DOI...    [ Telusuri ] |
|   +--------------------------------------------------------------------------+   |
|   Pertanyaan populer: (Bagaimana tidur memengaruhi memori?) (Efek mikroplastik?) |
|                                                                                  |
| -------------------------------------------------------------------------------- |
| Deep Dive Pilihan                                              Lihat semua ->   |
| +-------------------------+ +-------------------------+ +----------------------+ |
| | [Topik]  · 6 mnt baca   | | [Topik]  · 8 mnt baca   | | [Topik] · 5 mnt baca | |
| | Judul Deep Dive 1       | | Judul Deep Dive 2       | | Judul Deep Dive 3    | |
| | Ringkasan 2 baris...    | | Ringkasan 2 baris...    | | Ringkasan 2 baris... | |
| | Simple·Detailed·Academic| | Simple·Detailed·Academic| | Simple·Detailed·Acad | |
| +-------------------------+ +-------------------------+ +----------------------+ |
|                                                                                  |
| Jelajahi Berdasarkan Topik                                                       |
| [ Ilmu Saraf ]  [ Kesehatan Masyarakat ]  [ Perubahan Iklim ]  [ Pendidikan ]   |
| [ Kecerdasan Buatan ]  [ Ekonomi Perilaku ]  [ Bioteknologi ]  [ Semua Topik ->] |
|                                                                                  |
| Penelitian Terbaru di Katalog                                  Buka Library ->   |
| -------------------------------------------------------------------------------- |
| Judul Paper Ilmiah Pertama · Penulis A, Penulis B (2025) · [Open Access]   [->] |
| -------------------------------------------------------------------------------- |
| Judul Paper Ilmiah Kedua · Penulis C (2024) · Nature Medicine              [->] |
| -------------------------------------------------------------------------------- |
+----------------------------------------------------------------------------------+
```

#### Mobile (`390px`, padding `16px`)

```text
+--------------------------------------+
| [Knowvia]              [🔍]  [☰ Menu]|
+--------------------------------------+
| KNOWVIA · A PATHWAY TO KNOWLEDGE     |
| Pahami penelitian ilmiah, mulai      |
| dari pertanyaan Anda.                |
|                                      |
| +----------------------------------+ |
| | Tanya, cari topik, atau DOI...   | |
| +----------------------------------+ |
| [           Telusuri Riset         ] |
|                                      |
| Pertanyaan populer:                  |
| [Bagaimana tidur memengaruhi memori?] |
| [Dampak mikroplastik pada manusia?]  |
| ------------------------------------ |
| Deep Dive Pilihan          Semua ->  |
| +----------------------------------+ |
| | [Topik] · 6 mnt baca             | |
| | Judul Deep Dive 1                | |
| | Ringkasan singkat 2 baris...     | |
| +----------------------------------+ |
| (Scroll horizontal / stack maks 3)   |
| ------------------------------------ |
| Topik Riset                          |
| [Ilmu Saraf] [Pendidikan] [Iklim]    |
| ------------------------------------ |
| Penelitian Terbaru                   |
| Judul Paper Pertama (2025) · OA [->] |
| Judul Paper Kedua (2024)        [->] |
+--------------------------------------+
```

---

## 4. Deep Dive Reader Design (Dedicated Architecture)

**Deep Dive Reader** (`/[locale]/deep-dive/[slug]`) adalah pengalaman membaca paling krusial di Knowvia dan terikat langsung dengan skema `ContentDocument v1` (12 tipe blok JSONB) serta kebijakan integritas bukti v1.1.2.

### 4.1 Prinsip Tata Letak & Interaksi Reader

1. **Kanvas Kertas Tenang (`--bg-surface` `#FFFDF9`):** Seluruh kolom baca (`max-width: 680px`) duduk di bidang kertas bersih dengan garis tepi lembut.
2. **Sticky Reading Header & Depth Selector:**
   - Baris atas kolom baca (atau sticky bar tipis saat scroll) menampung **Depth Selector (`Simple` | `Detailed` | `Academic`)** berbasis segmented control.
   - Mengganti kedalaman mengupdate konten 14 section secara instan di client (karena payload API sudah menyertakan ketiga kedalaman), menyinkronkan query param `?depth=...` dan `localStorage`, serta menjaga posisi baca pada section yang sama.
3. **Reading Progress Bar:** Garis progress tipis `2px` (`--primary`) di bagian paling bawah sticky bar, dihitung murni di client tanpa request tambahan.
4. **Breakpoint & Kebutuhan Ruang Aktual Deep Dive Reader (`>= 1200px` untuk 2-Kolom):**
   - Perhitungan kebutuhan lebar 2-kolom agar ukuran teks baca (`680px`) tidak pernah menyempit atau overflow:
     - Reading text measure: **`680px`**
     - Reading surface container (`680px` + `32px` padding kiri/kanan): **`744px`**
     - Gap kolom: **`40px`**
     - Sticky right TOC sidebar: **`240px`**
     - Outer page margins (`32px × 2`): **`64px`**
     - Buffer scrollbar desktop (Windows classic): **`20px`**
     - **Total minimal lebar viewport:** `744 + 40 + 240 + 64 + 20 = 1108px`
   - Karena itu, breakpoint `1024px` (yang juga merupakan lebar efektif layar laptop `1280px` pada Windows scaling `125%`) **tidak memadai** untuk 2 kolom dan menghasilkan selisih minus `~84px`. Layout Deep Dive Reader ditetapkan menjadi 4 tier:

| Tier Viewport | Rentang | Layout Deep Dive Reader | Penanganan TOC & Aksi |
|---|---|---|---|
| **Mobile** | `< 768px` | 1 kolom penuh (`16px` margin) | Sticky compact `DepthToggle` + collapsible TOC accordion |
| **Tablet** | `768px – 1023px` | 1 kolom terpusat (`max-width: 680px` teks / `728px` surface, `24px` margin) | Collapsible TOC accordion di atas artikel + sticky bar |
| **Desktop Kecil** | `1024px – 1199px` | **1 kolom terpusat** (`680px` teks / `744px` surface, `32px` margin; total `828px <= 1024px`) | Tombol **`Daftar Bagian`** di sticky reading bar membuka TOC Drawer / Popover agar kenyamanan baca tetap terjaga |
| **Desktop Lebar** | `>= 1200px` | **2 kolom** (`1024px` shell = `744px` surface baca + `40px` gap + `240px` sticky TOC) | TOC `240px` sticky permanen tersinkronisasi via `IntersectionObserver` + tombol **Bookmark**, **Note**, **Open in Lab** |

5. **Visualisasi Evidence yang Jujur & Jelas (Sesuai v1.1.2):**
   - **Blok `citation` dengan `kind: "evidence"` + `VERIFIED`:** Badge hijau (`--success` `#246326` / `--success-soft` `#E7F2E4`) dengan ikon perisai centang + label + `p. X`. Klik membuka **`EvidencePopover`** berisi: klaim terkait, kutipan sumber persis (`quote`), halaman, lencana **"Bukti Terverifikasi"**, dan metadata bibliografis paper dari `referencedPapers`.
   - **Blok `citation` dengan `kind: "reference"`:** Pill biru-abu (`--info` `#24489E` / `--info-soft` `#EAF0FC`) dengan ikon buku. Klik membuka popover metadata bibliografis paper (`referencedPapers`) dan catatan editorial bila ada — **secara visual jelas bukan bukti terverifikasi**.
   - **Fallback jika `evidenceCitationId` dihapus dari source run:** Badge batu netral (`--fg-secondary` `#57534C` / `--bg-surface-muted` `#EEE8DE`) tetap menampilkan info paper + kutipan snapshot dengan keterangan eksplisit *"Catatan historis — record bukti sumber tidak lagi tersedia"*, tidak pernah menampilkan badge terverifikasi.
   - *(Pada mode Preview Editor/Review sebelum publish, status `PENDING`/`UNVERIFIED` memakai badge amber `--warning` `#8F5109` / `#FEF6E6` dan `REJECTED` memakai merah `--destructive` `#B92B1C` / `#FDECE9`, lengkap dengan checklist sebelum `approve`/`publish`.)*

### 4.2 Wireframe Tekstual: Deep Dive Reader

#### Desktop Lebar (`>= 1200px`, Reading Shell `1024px` centered; di `1024px–1199px` kolom baca `744px` tampil 1 kolom terpusat + tombol TOC di sticky bar)

```text
+----------------------------------------------------------------------------------+
| [Knowvia]   Explore   Library   Deep Dives   Research Lab   [ Search... Ctrl+K ] | [ID|EN] [Avatar]
+----------------------------------------------------------------------------------+
| [Sticky Reading Bar: Judul singkat... | [Simple | *Detailed* | Academic] | [🔖] [📝] ]
| [==Reading Progress 35%==========================================================]
+----------------------------------------------------------------------------------+
|                                                                                  |
|   Explore / Deep Dives / Ilmu Saraf                                              |
|   [!] Terjemahan fallback indicator (jika bahasa diminta belum tersedia)         |
|                                                                                  |
|   +------------------------------------------------+   +-----------------------+ |
|   | DEEP DIVE · 7 MENIT BACA · DIPERBARUI DES 2026 |   | DAFTAR BAGIAN (TOC)   | |
|   | Judul Artikel Deep Dive (H1, 36px)             |   |  1. Pertanyaan Riset  | |
|   | Sub-judul penjelas konteks penelitian          |   | >2. Latar Belakang    | |
|   |                                                |   |  3. Tujuan            | |
|   | Sumber Paper: "Original Journal Title..."      |   |  4. Hipotesis         | |
|   | Penulis Jurnal · 2025 · DOI: 10.1038/...       |   |  5. Metodologi        | |
|   | Editor: Nama Editor · Reviewer: Nama Reviewer  |   |  6. Sampel            | |
|   |                                                |   |  7. Temuan (Exp 1)    | |
|   | [ Depth:  Simple  |  *Detailed*  |  Academic ] |   |  8. Temuan (Exp 2)    | |
|   | ---------------------------------------------- |   |  ...                  | |
|   |                                                |   | 14. Referensi         | |
|   | 2. Latar Belakang (H2)                         |   | --------------------- | |
|   | Paragraf teks baca 17px / line-height 1.75...  |   | [🔖 Simpan Artikel]   | |
|   | [Ref: Smith et al., p.2] <-- kind: reference   |   | [📝 Tulis Catatan]    | |
|   |                                                |   | [🔬 Buka di Lab]      | |
|   | +--------------------------------------------+ |   +-----------------------+ |
|   | | [✓ Bukti Terverifikasi · p.4]              | |                             |
|   | | "Students scored 18% higher (p < 0.01)."   | |                             |
|   | +--------------------------------------------+ |                             |
|   |                                                |                             |
|   | [Table / Recharts Chart / KaTeX Math / Callout]|                             |
|   |                                                |                             |
|   | ---------------------------------------------- |                             |
|   | Paper Terkait & Deep Dive Lanjutan             |                             |
|   +------------------------------------------------+                             |
+----------------------------------------------------------------------------------+
```

#### Mobile (`390px`)

```text
+--------------------------------------+
| [<- Kembali]  Deep Dive   [🔖] [📝]  |
| [ Simple  | *Detailed* | Academic ]  |  <-- Sticky compact segmented bar
| [====Progress 35%==================] |
+--------------------------------------+
| [v Daftar Bagian (2/14): Latar Blk]  |  <-- Collapsible TOC accordion
+--------------------------------------+
| DEEP DIVE · 7 MENIT BACA             |
| Judul Artikel Deep Dive (26px)       |
| Sub-judul singkat...                 |
|                                      |
| Sumber: Original Journal Title (2025)|
| DOI: 10.1038/...                     |
| ------------------------------------ |
| 2. Latar Belakang                    |
| Teks baca 16px / line-height 1.7...  |
| [✓ Bukti Terverifikasi · p.4]        |  <-- Tap membuka Bottom Sheet/Popover
|                                      |
| [Table scrollable horizontal]        |
| [Math scrollable horizontal]         |
+--------------------------------------+
```

---

## 5. Pengalaman Modul Lainnya (Ringkas & Terpadu)

### 5.1 Research Library (`/papers`, `/papers/[id]`, `/topics/[slug]`)
- **Search & Filter (`/papers`):** Layout 2 kolom desktop (`240px` filter sidebar kiri: Tahun Publikasi, Bidang Topik, Penulis, Jurnal/Publisher, Open Access toggle; kanan: daftar hasil berupa **list rows bergaris hairline**, bukan kotak card). Di mobile, filter dibuka via tombol `Filter (n)` yang memunculkan Sheet.
- **Paper Detail (`/papers/[id]`):** Menampilkan metadata lengkap (judul, penulis + ORCID, jurnal, tahun, DOI dalam `--font-mono` dengan tombol *Copy DOI*, status Open Access), abstrak, tautan ke Deep Dive jika sudah tersedia, daftar **Related Research & Citations** (persiapan data relasional sebelum Knowledge Graph interaktif pasca-MVP), serta tombol aksi `Simpan ke Koleksi`, `Bookmark`, dan `Analisis di Research Lab`.

### 5.2 Authenticated Workspace (`My Research` & `Research Lab`)
- **My Research (`/collections`, `/bookmarks`, `/settings`):** Shell dengan Left Rail navigasi; mendukung CRUD koleksi, bookmark paper/Deep Dive, catatan pribadi Markdown (`notes`), daftar `reading_history`, dan preferensi bahasa (`id` / `en`).
- **Research Lab (`/research-lab`):**
  - **Upload & Analyze PDF:** Dropzone besar bergaris putus-putus (`radius-xl`, diadaptasi dari PDF dropzone pada referensi), pilihan deklarasi hak akses/lisensi (`USER_UPLOAD` / `OPEN_ACCESS` / `PUBLIC_DOMAIN`), lalu status polling asinkron (`QUEUED` -> `PROCESSING` -> `COMPLETED` atau recovery banner `429 RATE_LIMITED`).
  - **Layered Analysis Viewer:** Menampilkan 12 section analisis AI dengan `DepthToggle` (`Simple` / `Detailed` / `Academic`) dan panel kanan **Evidence Explorer** yang memetakan setiap klaim ke halaman PDF sumber.
  - **Ask the Paper:** Panel tanya-jawab RAG di sisi kanan/tab khusus; selalu menampilkan kutipan potongan teks (`paper_chunks`) dan secara eksplisit menampilkan callout informatif jika `insufficientEvidence: true`.
  - **Compare Papers (2–3 Paper MVP):** Pemilih 2–3 paper (`Paper A`, `Paper B`, `Paper C`) dengan tampilan matriks terpisah jelas antara **Temuan per Paper** (`metadata.perPaper[]`) dan **Sintesis Perbedaan/Kesamaan** (`metadata.synthesis`) — tidak pernah mencampurkan temuan antarpaper.

### 5.3 Editorial & Admin Studio (`/admin/*`)
- **Deep Dive Studio (`/admin/deep-dives`):** Tab terpisah jelas untuk bahasa **`ID`** dan **`EN`** (masing-masing mengelola `title`, `subtitle`, `summary`, `readingTime`, SEO, serta daftar section yang bisa ditambah berulang & di-reorder).
- **Evidence & Publish Guardrail UI:** Menampilkan banner peringatan otomatis apabila ada blok `kind: "evidence"` yang masih `PENDING`/`UNVERIFIED` atau `REJECTED`, lengkap dengan tombol akses cepat ke `PATCH /admin/evidence-citations/:id/verify`. Menyertakan penanganan konflik `409 CONFLICT` (`expectedUpdatedAt` kadaluarsa) dan konfirmasi dialog `clearSectionProvenance`.

---

## 6. Behavior Summary: Guest vs Authenticated vs Editor/Admin

| Fitur / Aksi | Guest | Authenticated (`USER`) | `EDITOR` / `ADMIN` |
|---|---|---|---|
| Explore, Search Library, Topic, Paper Detail, Published Deep Dive | Akses penuh | Akses penuh | Akses penuh |
| Switch `Simple` / `Detailed` / `Academic` & `ID` / `EN` | Akses penuh (client + URL) | Tersimpan di preferensi bahasa | Tersimpan di preferensi bahasa |
| Bookmark, Collections, Notes, Reading History | Prompt login kontekstual | Akses penuh (private, anti-IDOR) | Akses penuh |
| Upload PDF, Private AI Analysis, Ask the Paper, Compare 2–3 Papers | Prompt login kontekstual | Akses penuh (rate-limited) | Akses penuh |
| Create/Edit Deep Dive, Verify Evidence, Approve, Publish, Delete Paper | Tidak terlihat / 403 | Tidak terlihat / 403 | Akses penuh sesuai role + Audit Log |

---

## 7. Change Log (`v1.0 → v1.0.1`)

| Versi | Perubahan | Alasan |
|---|---|---|
| `1.0` | Rilis awal IA, wireframe Explore & Deep Dive Reader | Menetapkan struktur 6 modul produk, navigasi utama, dan pola tata letak |
| `1.0.1` | Mengunci `/id` dan `/en` sebagai satu-satunya canonical route Explore (`/[locale]/explore` menjadi `308 Permanent Redirect`); memindahkan aktivasi layout 2-kolom Deep Dive Reader dari `1024px` ke `>= 1200px` berdasarkan budget lebar aktual `1108px`; menyusun matriks navigasi 3-tier lengkap termasuk aturan Tablet `768–1023px` (`~702px <= 720px`) | Mencegah duplikasi halaman Explore, mencegah penyempitan/overflow Reader pada `1024px`, dan memberikan aturan navigasi Tablet yang terukur |
| `1.0.1` *(2026-12-14 Micro-Refinement)* | Melakukan audit matematis lebar navigasi pada 6 viewport (`768`, `900`, `1024`, `1100`, `1200`, `1440`); membuktikan Desktop Full (`1067px`) overflow pada `1024px` (`-124px`) dan `1100px` (`-48px`); menetapkan `Desktop Compact` (`1024–1199px`, `899px`) dan `Desktop Full` (`>= 1200px`, `1067px`), serta menyempurnakan `Tablet Compact` (`768–899px`, tombol `Cari` `88px` = `663px <= 720px`) dan `Tablet Expanded` (`900–1023px`, `739px <= 852px`) | Memastikan top bar bebas overflow maupun wrapping pada seluruh viewport desktop dan tablet sebelum pengujian browser di Phase 1 |
