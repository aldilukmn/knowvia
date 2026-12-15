# Knowvia Component Guidelines
## *A pathway to knowledge.*

**Versi Dokumen:** 1.0.1 (Targeted Refinement dari v1.0)  
**Tanggal:** 2026-12-14  
**Status:** Canonical Component Specification (Pre-Phase 1)  
**Basis UI Library:** shadcn/ui (Radix UI primitives + Tailwind CSS v4)

---

## 1. Component Architecture & Strategi Pembagian

Knowvia menggunakan **shadcn/ui** untuk seluruh komponen antarmuka umum dan hanya membangun **custom domain components** untuk kebutuhan ilmiah, Content Engine `ContentDocument v1`, dan Research Lab.

**Aturan Utama:**
1. Jangan membuat komponen custom apabila primitif `shadcn/ui` sudah memenuhi kebutuhan (cukup konfigurasi token di `globals.css` dan `components.json`).
2. Tidak semua item daftar harus berbentuk card (`border + padding + bg`). Gunakan **hairline list rows** untuk katalog pencarian paper dan daftar referensi agar UI tetap ringan.

---

## 2. Inventaris Komponen (8 Kategori)

### 2.1 Primitives & Feedback (`shadcn/ui` Direct Mapping)

| Kategori | Komponen | Sumber | Penyesuaian Token Knowvia |
|---|---|---|---|
| **1. Primitives** | `Button`, `Input`, `Textarea`, `Select`, `Checkbox`, `Switch`, `Badge`, `Separator`, `Label` | `shadcn/ui` langsung | Radius `8px` (`--radius-md`), batas kontrol interaktif memakai `--border-control` (`#8C8375`, `3.35–3.74:1` lulus WCAG 1.4.11), tinggi target sentuh min `40px` desktop / `44px` mobile, fokus `--ring` (`2px solid #2C4CC7`), bobot via `font-weight` standar (tanpa `font-variation-settings`) |
| **2. Navigation** | `Tabs`, `DropdownMenu`, `Sheet` (Mobile Drawer), `Command` (Search `Ctrl+K`), `Breadcrumb` | `shadcn/ui` langsung | Latar `--bg-surface-elevated` untuk overlay, border `--border`, tanpa animasi berat |
| **3. Data Display** | `Table`, `Popover`, `Tooltip`, `Avatar`, `Accordion` | `shadcn/ui` langsung | `Table` dengan header `--bg-surface-muted` & `tabular-nums`; `Popover` dengan `--shadow-md` |
| **8. Feedback & Status** | `Alert`, `Dialog`, `Skeleton`, `Progress`, `Toast / Sonner` | `shadcn/ui` langsung | Mapping ke semantic tokens `--success`, `--status-open-access`, `--editorial-published`, `--warning`, `--destructive`, `--info`, `--accent` |

### 2.2 Komponen Domain Knowvia (Custom / Composed)

| Kategori | Nama Komponen | Komposisi / Teknologi | Deskripsi Fungsi |
|---|---|---|---|
| **4. Search & Filters** | `QuestionSearchBar` | `Input` + `Button` + mode toggle (`Question/Keyword` vs `DOI`) | Entry point pencarian utama di Explore & Library |
| **4. Search & Filters** | `LibraryFilterRail` | `Accordion` + `Checkbox` + `Select` + `Sheet` (mobile) | Filter tahun, topik, penulis, jurnal, Open Access |
| **5. Research-Specific** | `PaperListRow` / `PaperCard` | Custom minimal row (`border-b`) / card detail | Baris hasil katalog paper dengan DOI monospace & badge `Open Access` (`--status-open-access` netral, bukan `--success`) |
| **5. Research-Specific** | `DeepDiveCard` | Custom editorial card | Menampilkan ringkasan Deep Dive, `readingTime`, badge kedalaman, dan `EditorialStatusBadge` (`--editorial-published` `#0F5C58` untuk `PUBLISHED`, bukan `--success`) |
| **5. Research-Specific** | `CitationBadge` & `EvidenceBadge` | `Badge` + status variant | Memisahkan `reference` (`--info`), `evidence VERIFIED` (`--success`), `PENDING`/`UNVERIFIED` (`--warning`), `REJECTED` (`--destructive`), dan fallback historis |
| **5. Research-Specific** | `EvidencePopover` | `Popover` (desktop) / `Sheet` (mobile) | Menampilkan detail bukti, kutipan persis, halaman, status verifikasi, dan metadata paper dari `referencedPapers` |
| **5. Research-Specific** | `PaperComparisonMatrix` | `Table` + `Tabs` (`Per Paper` / `Synthesis`) | Merender hasil Compare 2–3 Papers (`Paper A`/`B`/`C`) tanpa mencampur temuan |
| **6. Reading Components** | `DepthToggle` | `Tabs` / Segmented Control | Switch instan **Simple · Detailed · Academic** |
| **6. Reading Components** | `BlockRenderer` | Switcher 12 blok `ContentDocument v1` | Merender `heading`, `paragraph`, `image`, `image_caption`, `table`, `chart` (Recharts), `blockquote`, `citation`, `callout`, `math` (KaTeX), `list`, `divider` |
| **6. Reading Components** | `ReadingTocSidebar` | Sticky aside (`>= 1200px`, `240px`) + Drawer/Accordion (`< 1200px`) | Daftar section 1..14 (`IntersectionObserver`) + tombol cepat Bookmark, Note, & Open in Lab |
| **7. Workspace & Editorial** | `PdfUploadDropzone` | Dropzone + `Select` lisensi + `Progress` | Upload PDF berizin (`<= 25 MB`) dengan validasi klien & progres |
| **7. Workspace & Editorial** | `AskThePaperPanel` | Chat thread + `CitationBadge` | Tanya jawab RAG dengan penanda jelas bila `insufficientEvidence: true` |
| **7. Workspace & Editorial** | `EditorialStatusBadge` / `ResearchStatus` | `Badge` semantic | Menampilkan 7 status workflow (`DRAFT`..`ARCHIVED`) & 5 status job (`QUEUED`..`CANCELLED`) dengan pemisahan token semantik v1.0.1 |
| **7. Workspace & Editorial** | `ConflictResolutionBanner` | `Alert` (`--warning`) | Menangani `409 CONFLICT` (`expectedUpdatedAt`) saat dua editor menyunting bersamaan |
| **7. Workspace & Editorial** | `RateLimitNotice` | `Alert` (`--warning`) | Menangani `429 RATE_LIMITED` dengan countdown `Retry-After` |

---

## 3. Spesifikasi Detail Komponen Kritis Domain Riset

### 3.1 `DepthToggle` (Simple / Detailed / Academic)
- **Struktur Visual:** Segmented pill/tab container berlatar `--bg-surface-muted` (`#EEE8DE`), padding `4px`, radius `--radius-md` (`8px`). Segmen aktif berlatar `--bg-surface-elevated` (`#FFFFFF`) dengan teks `--fg-primary`, weight `500`, `--shadow-sm`.
- **Perilaku:**
  - Keyboard navigable (`ArrowLeft`, `ArrowRight`, `Home`, `End`, `role="tablist"` / `role="tab"`).
  - Menyertakan keterangan singkat di tooltip atau subtitle kecil (mis. *Simple: ringkasan umum*, *Detailed: konteks ilmiah*, *Academic: metode & statistik*).
  - **Penting:** Pergantian kedalaman tidak boleh menyebabkan pergeseran tata letak header atau ukuran font reading body.

### 3.2 `CitationBadge` & `EvidencePopover` (Wajib Selaras v1.1.2)

Komponen ini wajib membedakan secara visual 4 kondisi data dari `ContentDocument v1` + `referencedPapers` + `referencedEvidence`:

| Kondisi Data | Latar & Border | Warna Teks & Ikon | Label Tampak | Isi `EvidencePopover` |
|---|---|---|---|---|
| **1. Verified Evidence** (`kind: "evidence"` & `status === "VERIFIED"`) | `--success-soft` (`#E7F2E4`), border `--success-border` (`#BDD7B7`) | `--success` (`#246326`), ikon *ShieldCheck* | `[✓ Bukti Terverifikasi · p.4]` *(atau label singkat + `p.4` monospace)* | Badge **Bukti Terverifikasi**, Klaim AI, Kutipan Persis (`quote`), Halaman (`p.4`), serta Judul/Penulis/Tahun/DOI paper dari `referencedPapers` |
| **2. Bibliographic Reference / Manual Editorial Quote** (`kind: "reference"`) | `--info-soft` (`#EAF0FC`), border `--info-border` (`#C1D2F5`) | `--info` (`#24489E`), ikon *BookOpen* | `[Ref · Smith 2024, p.2]` | Label **Referensi Paper (Non-Verified Evidence)**, Judul/Penulis/Tahun/DOI dari `referencedPapers`, dan catatan kutipan editorial bila ada |
| **3. Pending / Unverified / Rejected Evidence** *(Hanya tampil di mode Review/Editor; terblokir dari publik)* | `PENDING`/`UNVERIFIED`: `--warning-soft` / `--warning`; `REJECTED`: `--destructive-soft` / `--destructive` | Ikon *Clock* / *AlertTriangle* | `[Perlu Verifikasi · p.4]` / `[Ditolak · p.4]` | Menampilkan kutipan & tombol aksi cepat editor (`Verify` / `Reject`) menuju `PATCH /admin/evidence-citations/:id/verify` |
| **4. Source Unavailable Fallback** (`kind: "evidence"`, tetapi ID hilang dari `referencedEvidence`) | `--bg-surface-muted` (`#EEE8DE`), border `--border-strong` | `--fg-secondary` (`#57534C`), ikon *Info* | `[Sumber Historis · p.4]` | Menampilkan metadata paper dari `referencedPapers` + snapshot `quote`/`pageNumber` di blok disertai pesan jujur: *"Record bukti sumber tidak lagi tersedia"* |

### 3.3 `BlockRenderer` (12 Tipe Blok `ContentDocument v1`)

| Tipe Blok | Aturan Render & Keamanan |
|---|---|
| `heading` | `level` `2..4` dipetakan ke `<h2>`..`<h4>` dengan anchor ID untuk sinkronisasi TOC |
| `paragraph` | `react-markdown` **tanpa `rehype-raw`**, allowlist elemen (`p`, `strong`, `em`, `code`, `a`, `br`), protokol link hanya `http:`, `https:`, `mailto:` |
| `image` | `<figure>` bersih, radius `--radius-lg`, URL berasal dari media/signed URL adapter (`storageKey`) |
| `image_caption` | `<figcaption>` `13px` `--fg-secondary` tepat di bawah gambar atau terikat `targetBlockId` |
| `table` | Kontainer `overflow-x: auto` berborder `--border` (`radius-lg`); sel angka memakai `tabular-nums` |
| `chart` | Wrapper **Recharts** (`ResponsiveContainer`, tinggi tetap `280px`–`320px`) memakai palet 5 warna Section 4.6 `DESIGN_SYSTEM.md` + `sourceNote` `13px` di bawah grafik |
| `blockquote` | Border kiri `3px solid var(--border-strong)`, teks `16px` `--fg-secondary`, atribusi `13px` |
| `citation` | Dirender via `CitationBadge` + `EvidencePopover` (lihat 3.2) |
| `callout` | Card lembut tanpa shadow dengan border kiri `4px` sesuai `variant` (`info`, `warning`, `limitation`, `finding`) + safe Markdown |
| `math` | **KaTeX** dengan `trust: false`, `maxSize: 10`, `maxExpand: 1000`, `throwOnError: false`; `displayMode: true` dibungkus container `--bg-surface-muted` dengan `overflow-x: auto` |
| `list` | `<ul>` / `<ol>` dengan spasi item `8px` dan safe inline Markdown |
| `divider` | `<Separator />` (`1px solid var(--border)`) dengan margin vertikal `24px` |

### 3.4 Pemetaan Status Semantik Lintas Komponen (`v1.0.1`)

Untuk mencegah tumpang tindih makna antara ketersediaan akses dokumen, penerbitan artikel, dan kebenaran bukti ilmiah, seluruh komponen status wajib menggunakan pemetaan berikut (selalu menyertakan **ikon + label teks eksplisit**, tidak pernah warna saja):

| Komponen | Kondisi / Status | Token Warna | Ikon | Label Teks Standar (`ID` / `EN`) |
|---|---|---|---|---|
| **`EvidenceBadge` & `CitationBadge`** | `VERIFIED` (`kind: "evidence"`) | `--success` (`#246326` / `#E7F2E4`) | `ShieldCheck` | `Bukti Terverifikasi` / `Verified Evidence` |
| **`EvidenceBadge` & `CitationBadge`** | `PENDING` / `UNVERIFIED` *(Editorial & Lab)* | `--warning` (`#8F5109` / `#FEF6E6`) | `Clock` / `HelpCircle` | `Menunggu Verifikasi` / `Pending Verification` |
| **`EvidenceBadge` & `CitationBadge`** | `REJECTED` *(Editorial & Lab)* | `--destructive` (`#B92B1C` / `#FDECE9`) | `XCircle` | `Bukti Ditolak` / `Evidence Rejected` |
| **`CitationBadge`** | `kind: "reference"` *(Non-verified ref)* | `--info` (`#24489E` / `#EAF0FC`) | `BookOpen` | `Referensi Paper` / `Paper Reference` |
| **`PaperCard` / `PaperListRow`** | `openAccess === true` | `--status-open-access` (`#3F3C36` / `#EEE8DE`) | `Unlock` | `Open Access` |
| **`DeepDiveCard` & `EditorialStatusBadge`** | `PUBLISHED` | `--editorial-published` (`#0F5C58` / `#E4F2F0`) | `Globe` | `Terbit` / `Published` |
| **`EditorialStatusBadge`** | `DRAFT` / `ARCHIVED` | `--fg-secondary` (`#57534C` / `#EEE8DE`) | `FileEdit` / `Archive` | `Draf` / `Draft` · `Diarsipkan` / `Archived` |
| **`EditorialStatusBadge`** | `REVIEW` / `APPROVED` | `--info` (`#24489E` / `#EAF0FC`) | `Eye` / `CheckSquare` | `Dalam Review` / `In Review` · `Disetujui` / `Approved` |
| **`EditorialStatusBadge`** | `REVISION` | `--warning` (`#8F5109` / `#FEF6E6`) | `RotateCcw` | `Perlu Revisi` / `Needs Revision` |
| **`EditorialStatusBadge` & `ResearchStatus`** | `PROCESSING` / `QUEUED` | `--accent` (`#5B44B8` / `#EFEBF9`) | `Sparkles` | `Memproses AI` / `Processing` |
| **`ResearchStatus`** | `COMPLETED` *(Run AI selesai)* | `--info` (`#24489E` / `#EAF0FC`) | `CheckCircle2` | `Analisis Selesai` / `Analysis Complete` *(memakai `--info` agar selesai != terverifikasi)* |
| **`ResearchStatus`** | `FAILED` / `CANCELLED` | `--destructive` / `--fg-secondary` | `AlertTriangle` | `Gagal` / `Failed` · `Dibatalkan` / `Cancelled` |
| **`Evidence Explorer` (Research Lab)** | Menampilkan daftar `evidence_citations` milik AI run | Sesuai status `VERIFIED` / `PENDING` / `UNVERIFIED` / `REJECTED` di atas + nomor halaman `--font-mono` (`p. X`) | Sama seperti `EvidenceBadge` | Header panel wajib menampilkan ringkasan hitungan per status (mis. `3 Terverifikasi · 2 Menunggu`) |

---

## 4. Component States Matrix

Setiap komponen interaktif wajib mendukung state konsisten berikut:

| State | Perilaku Visual & Aksesibilitas |
|---|---|
| **Default** | Permukaan bersih sesuai level (`--bg-surface` / `--bg-surface-elevated`), border `--border` |
| **Hover** | Perubahan warna/border halus `100ms`; **tidak ada** pergeseran posisi layout (`translateY` dilarang pada row daftar/card teks panjang) |
| **Focus Visible** | `outline: 2px solid var(--ring); outline-offset: 2px` (`:focus-visible` wajib muncul pada keyboard Tab) |
| **Active / Selected** | Latar `--primary-soft` atau `--bg-surface-elevated`, teks `--primary` atau `--fg-primary` bold `500` |
| **Disabled** | Opasitas `0.5` (`#8C8A87` pada `#FFFDF9`, `3.39:1` — dikecualikan per WCAG 2.1 SC 1.4.3), `cursor-not-allowed`, `aria-disabled="true"` |
| **Loading** | Tombol: spinner kecil + label (`Memproses...`) tanpa mengubah lebar tombol secara drastis. Daftar/Halaman: `Skeleton` berlatar `--bg-surface-muted` |
| **Empty State** | Ikon netral `32px`, judul `18px`, penjelasan ringkas `14px` `--fg-secondary`, dan maksimal 1 CTA pemulihan (mis. *"Reset Filter"* atau *"Upload PDF Pertama"*) |
| **Error State** | `Alert` (`--destructive-soft`, border `--destructive-border`, teks `--destructive`) dengan pesan jelas non-teknis & aksi retry |

---

## 5. Accessibility & Interaction Guidelines (WCAG 2.1 AA+)

1. **Semantic Landmarks:** Setiap halaman memakai `<header>`, `<nav aria-label="...">`, `<main id="main-content">`, `<aside>` (untuk TOC/Filter), dan `<footer>`, ditambah *Skip to Content link* yang terlihat saat fokus.
2. **Minimum Target Size:** Tombol dan tautan aksi minimal `40px` di desktop dan `44px × 44px` di layar sentuh mobile.
3. **Color Is Never Alone:** Status bukti (`VERIFIED`, `PENDING`, `REJECTED`), `Open Access`, dan status editorial (`PUBLISHED`, `REVIEW`, `DRAFT`) selalu menyertakan **ikon + teks label eksplisit** selain warna, agar ramah bagi pengguna buta warna.
4. **Keyboard Shortcuts yang Terdokumentasi:** `Ctrl/Cmd + K` membuka Command Search Modal (`Escape` menutup modal/popover dan mengembalikan fokus ke pemicu).
5. **Form Validation:** Pesan error validasi Zod muncul tepat di bawah field terkait dengan `aria-invalid="true"` dan `aria-describedby`.

---

## 6. Change Log (`v1.0 → v1.0.1`)

| Versi | Perubahan | Alasan |
|---|---|---|
| `1.0` | Rilis awal Component Guidelines | Memetakan 8 kategori komponen ke `shadcn/ui` dan custom components domain riset |
| `1.0.1` | Menambahkan Section 3.4 pemetaan status lintas komponen (`EvidenceBadge`, `CitationBadge`, `PaperCard`/`PaperListRow`, `DeepDiveCard`, `EditorialStatusBadge`/`ResearchStatus`, `Evidence Explorer`); memisahkan `--success`, `--status-open-access`, `--editorial-published`, dan `--accent`; memperbarui `ReadingTocSidebar` ke `>= 1200px` | Menghilangkan ambiguitas semantik status antara akses dokumen, publikasi editorial, penyelesaian job AI, dan verifikasi bukti ilmiah |
| `1.0.1` *(2026-12-14 Micro-Refinement)* | Memperbarui batas kontrol form (`Input`, `Textarea`, `Select`, `Checkbox`, `Switch`, tombol `Outline`) untuk memakai `--border-control` (`#8C8375`, `>= 3.07:1` WCAG 1.4.11); mencatat pengecualian kontras state `Disabled` sesuai WCAG 1.4.3 dan larangan `font-variation-settings` | Memastikan seluruh kontrol form lulus non-text contrast WCAG 2.1 tanpa mengubah tampilan kartu editorial `--border` |
