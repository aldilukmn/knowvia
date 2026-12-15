# Knowvia Design Handoff & Technical Alignment
## *A pathway to knowledge.*

**Versi Dokumen:** 1.0.1 (Targeted Refinement dari v1.0)  
**Tanggal:** 2026-12-14  
**Status:** Canonical Handoff Guide (Pre-Phase 1)  
**Acuan Teknis:** [TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md](file:///d:/Website/knowvia/docs/architecture/TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md)

---

## 1. Audit Kompatibilitas dengan Blueprint Teknis v1.1.2

Hasil peninjauan menyeluruh terhadap `TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md` memastikan seluruh rancangan UI/UX dan Design System Knowvia **100% kompatibel tanpa memerlukan perubahan pada `schema.prisma`, kontrak API v1, atau arsitektur Modular Monolith**.

### 1.1 Matriks Kebutuhan UI vs Penanganan Teknis

| Kebutuhan UI/UX | Terakomodasi di v1.1.2? | Penanganan (Frontend vs Backend) |
|---|---|---|
| **3 Kedalaman Baca (`Simple`/`Detailed`/`Academic`)** | Ya (`deep_dive_sections` & `analysis_sections`) | **Frontend-only:** State disimpan via URL query (`?depth=`) + `localStorage` tanpa perlu kolom DB |
| **12 Tipe Blok Konten (`ContentDocument v1`)** | Ya (`src/lib/content/content-blocks.schema.ts`) | **Frontend + Existing Contract:** `BlockRenderer` memetakan 1-ke-1 ke 12 tipe blok resmi v1.1.2 |
| **Pembedaan `reference` vs `evidence` & Status Bukti** | Ya (`CitationBlockSchema` + `referencedPapers` + `referencedEvidence`) | **Frontend + Existing API:** `CitationBadge` & `EvidencePopover` membaca map `referencedPapers` & `referencedEvidence` dari `GET /api/v1/deep-dives/:slug` |
| **Suggested Questions di Explore Hero** | Sebagian (endpoint `/explore` & `/trending` sudah ada) | **Frontend-ready:** Gunakan kurasi pertanyaan bilingual per locale (`messages/id.json`, `en.json`) atau turunkan dari topik/featured Deep Dives tanpa tabel DB baru |
| **Reading Progress Bar & Scroll-Synced TOC** | Tidak butuh backend | **Frontend-only:** Dihitung di client menggunakan `IntersectionObserver` & scroll container |
| **Pre-Publish Evidence Verification Checklist** | Ya (`422 UNVERIFIED_EVIDENCE_BLOCKED` / `REJECTED_EVIDENCE_BLOCKED` + `PATCH .../verify`) | **Frontend-derived:** Editor Studio menghitung checklist dari `referencedEvidence` sebelum user menekan `Approve`/`Publish` |
| **Penanganan Race Condition / Stale Edit (`409 CONFLICT`)** | Ya (`expectedUpdatedAt` di `PUT .../sections`) | **Frontend:** `ConflictResolutionBanner` menginstruksikan editor untuk refresh snapshot terbaru tanpa kehilangan draft lokal |
| **Rate Limit AI Endpoints (`429 RATE_LIMITED`)** | Ya (Redis rate limiter di `/research/analyses` & `/questions`) | **Frontend:** `RateLimitNotice` membaca header `Retry-After` dan menampilkan countdown |
| **Knowledge Graph Navigation** | Masuk Post-MVP (`paper_relations` disiapkan di DB) | **IA Decision:** Disembunyikan dari Global Top Bar MVP; relasi kutipan/topik tampil sebagai daftar terstruktur di `/papers/[id]` |
| **Dark Mode** | Tidak diwajibkan PRD MVP | **Deferred Post-MVP:** Token `:root` disiapkan agar ekspansi `.dark` di masa depan tidak merombak komponen |

### 1.2 Prasyarat Operasional Sebelum Phase 1 Dimulai

Mengacu pada Section 12 dari `TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md`:
- Status **`READY FOR PHASE 1`** pada v1.1.2 adalah **keputusan kelayakan pada level blueprint**, bukan bukti bahwa implementasi telah selesai atau diuji.
- Lima verifikasi empiris tetap wajib dijalankan pada awal Phase 1 (`prisma migrate status` zero-drift check untuk composite FK, eksekusi runtime trigger PL/pgSQL `validate_evidence_citation_integrity()`, uji konkurensi 2 koneksi paralel `DELETE Paper` vs `PUT .../sections`, uji `jsonb_path_exists()`, serta kesiapan **Docker Desktop** / `.env` eksternal pada Windows karena `docker` dan `psql` belum terdeteksi di `PATH`).

---

## 2. Rekomendasi Struktur Folder UI (Selaras v1.1.2)

Seluruh komponen UI ditempatkan di dalam struktur `src/` dari v1.1.2 tanpa menambah direktori non-standar:

```text
src/
├── app/
│   ├── globals.css                     # CSS semantic tokens (:root), @theme inline (Tailwind v4), reduced-motion
│   ├── layout.tsx                  # Root fontsource CSS imports (single location), HTML lang, AppShell metadata Knowvia
│   └── [locale]/
│       ├── layout.tsx                  # next-intl provider & locale shell
│       ├── (public)/                   # page.tsx (Canonical Explore /id & /en), explore/ (308 redirect), papers/, topics/, deep-dive/
│       ├── (auth)/                     # Login & Register
│       ├── (workspace)/                # Research Lab, Collections, Bookmarks, Settings
│       └── admin/                      # Deep Dive Studio, Evidence Verification, Papers, Jobs
├── components/
│   ├── ui/                             # shadcn/ui primitives (Button, Input, Tabs, Dialog, Sheet, Table, Popover, Alert, etc.)
│   ├── layout/                         # Navbar, CommandSearchDialog, WorkspaceSidebarRail, MobileDrawer, LocaleSwitcher, Footer
│   ├── explore/                        # QuestionSearchBar, SuggestedQuestions, FeaturedDeepDiveGrid, TopicChips
│   ├── papers/                         # PaperListRow, DoiCopyBadge, PaperMetadataPanel, RelatedPapersList
│   ├── deep-dive/                      # DepthToggle, ReadingTocSidebar, ReadingProgressBar, EvidencePopover, CitationBadge
│   │   └── blocks/                     # BlockRenderer + 12 blok (CitationBlock, ChartBlock, MathBlock, TableBlock, CalloutBlock, etc.)
│   ├── research/                       # PdfUploadDropzone, AnalysisProgressBanner, AskThePaperPanel, PaperComparisonMatrix
│   ├── editorial/                      # DeepDiveSectionEditor, EvidenceChecklistBanner, ConflictResolutionBanner
│   └── shared/                         # EmptyState, RateLimitNotice, ErrorAlert
└── lib/
    └── content/                        # [v1.1.2] content-blocks.schema.ts, mapper.ts, migrator.ts, reading-time.ts
```

---

## 3. Strategi Implementasi Token di Tailwind CSS v4 (Konseptual)

Tailwind CSS v4 menggunakan pendekatan CSS-first via `@theme` di `src/app/globals.css` (tanpa memerlukan `tailwind.config.ts` yang kompleks):

1. **Definisikan Raw & Semantic Tokens di `:root`:** Seluruh warna hex Knowvia (`--bg-canvas`, `--bg-surface`, `--fg-primary`, `--fg-secondary`, `--fg-tertiary: #6C675E`, `--border`, `--border-strong`, `--border-control: #8C8375`, `--primary`, `--accent`, `--success`, `--status-open-access`, `--editorial-published`, `--warning`, `--destructive`, `--info`, radius, shadow, duration) didefinisikan pada `:root`.
2. **Mapping ke Utilitas Tailwind v4 via `@theme inline`:**
   - `--color-background: var(--bg-canvas);`
   - `--color-card: var(--bg-surface);`
   - `--color-popover: var(--bg-surface-elevated);`
   - `--color-muted: var(--bg-surface-muted);`
   - `--color-foreground: var(--fg-primary);`
   - `--color-muted-foreground: var(--fg-secondary);`
   - `--color-border: var(--border);`
   - `--color-input: var(--border-control);`
   - `--color-ring: var(--ring);`
   - `--color-primary: var(--primary);`
   - `--color-primary-foreground: var(--primary-foreground);`
   - `--color-accent: var(--accent);`
   - `--color-success: var(--success);`
   - `--color-open-access: var(--status-open-access);`
   - `--color-published: var(--editorial-published);`
   - `--color-warning: var(--warning);`
   - `--color-destructive: var(--destructive);`
   - `--color-info: var(--info);`
   - `--font-sans: "Google Sans Flex Variable", ...;`
   - `--font-mono: "Google Sans Code", ...;`
3. **Aturan Base Layer:** Set `background-color: var(--bg-canvas); color: var(--fg-primary);` pada `body`, serta aturan `@media (prefers-reduced-motion: reduce)` secara global.

---

## 4. Strategi Integrasi Font & Daftar Dependency Terverifikasi

### 4.1 Dependency UI & Tipografi yang Direkomendasikan

| Paket | Tujuan | Hasil Verifikasi (Per 2026-12-14) | Catatan Instalasi Phase 1 |
|---|---|---|---|
| `@fontsource-variable/google-sans-flex` | Font utama UI, heading & reading | **Tersedia di npm**, lisensi **SIL OFL-1.1**, family `"Google Sans Flex Variable"`, font upstream punya 6 axes (`wght` `1–1000`, `opsz` `1–144`, `wdth` `25–151`, `slnt` `-10–0`, `GRAD` `0–100`, `ROND` `0–100`), auto `unicode-range` + `swap` | Import **hanya satu** stylesheet di `src/app/layout.tsx`: default `wght.css` (hanya axis `wght`), atau `standard.css` *[belum terverifikasi di `node_modules`]* bila slice `latin <= 150 KB`; dilarang `full.css` dan dilarang `font-variation-settings`; gunakan `font-weight` standar |
| `@fontsource/google-sans-code` | Font monospace kode, DOI & `kbd` | **Tersedia di npm**, lisensi **SIL OFL-1.1**, paket **statis** (non-variable), family `"Google Sans Code"`, weights `300–800` | Import hanya `400.css` dan `500.css` di root layout |
| `lucide-react` | Sistem ikon UI konsisten | Standar `shadcn/ui`, MIT license | Gunakan stroke `1.75px` pada ukuran `16px`/`20px` |
| `react-markdown` | Safe rendering blok `paragraph`, `list`, `callout`, `notes` | MIT license | **Dilarang** memasang `rehype-raw`; terapkan `allowedElements` + URL protocol filter sesuai v1.1.2 |
| `katex` | Rendering persamaan blok `math` | Sudah ditetapkan di v1.1.2, MIT license | Import `katex/dist/katex.min.css`; set `trust: false`, `maxSize: 10`, `maxExpand: 1000` |
| `recharts` | Grafik blok `chart` & visualisasi statistik | Sudah ditetapkan di v1.1.2, MIT license | Gunakan palet 5 warna Section 4.6 `DESIGN_SYSTEM.md` |

> **Paket yang Dilarang Ditambah di MVP:** `framer-motion`, `gsap`, `aos` (melanggar kebijakan minimal motion), `@tiptap/*` / editor plugin kompleks di Phase 1 (gunakan form terstruktur per blok terlebih dahulu untuk editorial MVP).

---

## 5. Urutan Implementasi UI/UX yang Direkomendasikan (Selaras Phase 1–5)

1. **Tahap A — Foundation Tokens, Fonts & App Shell (Phase 1):**
   - Pasang `@fontsource-variable/google-sans-flex` & `@fontsource/google-sans-code`, verifikasi file CSS aktual di `node_modules`.
   - Implementasikan `globals.css` (token warna, skala tipografi, `@theme inline`, `prefers-reduced-motion`), komponen `shadcn/ui` dasar, `Navbar`, `LocaleSwitcher`, dan `MobileDrawer`.
2. **Tahap B — Explore & Deep Dive Reader (Phase 1):**
   - Bangun halaman Explore (`QuestionSearchBar`, `SuggestedQuestions`, `FeaturedDeepDiveGrid`, `TopicChips`).
   - Bangun `DepthToggle`, `ReadingTocSidebar`, `ReadingProgressBar`, `BlockRenderer` (12 blok aman), `CitationBadge`, dan `EvidencePopover` (4 state v1.1.2).
3. **Tahap C — Research Library & Paper Detail (Phase 2):**
   - Bangun `LibraryFilterRail`, `PaperListRow` (hairline list, bukan card kotak), dan halaman `/papers/[id]` + `/topics/[slug]`.
4. **Tahap D — Research Lab & AI Analysis UI (Phase 3):**
   - Bangun `PdfUploadDropzone`, progress polling job BullMQ, viewer 12 section × 3 kedalaman, dan `RateLimitNotice` (`429`).
5. **Tahap E — Editorial Studio & Evidence Verification (Phase 4):**
   - Bangun `/admin/deep-dives` (tab `ID`/`EN`, reorder section, `ConflictResolutionBanner` `409`), `EvidenceChecklistBanner` (blokir `PENDING`/`UNVERIFIED`/`REJECTED`), dan `/admin/reviews`.
6. **Tahap F — My Research, Ask the Paper & Compare 2–3 Papers (Phase 5):**
   - Bangun `/collections`, `/bookmarks`, Notes, Reading History, `AskThePaperPanel`, dan `PaperComparisonMatrix`.

---

## 6. Developer Handoff Checklist & Acceptance Criteria

- [ ] Seluruh warna di komponen merujuk token semantik CSS (`bg-card`, `text-foreground`, `border-border`, `text-success`, dll.) — nol raw hex hardcoded di komponen kecuali config Recharts/KaTeX yang merujuk CSS variable.
- [ ] Seluruh warna status membedakan tegas `VERIFIED` (`--success`), `Open Access` (`--status-open-access`), `PUBLISHED` (`--editorial-published`), `PENDING`/`UNVERIFIED` (`--warning`), dan `REJECTED` (`--destructive`) disertai ikon + label tekstual.
- [ ] Seluruh halaman baca Deep Dive memiliki `max-width: 680px` pada kolom teks utama, bebas overflow di `1024px–1199px` (1 kolom + TOC trigger), dan mengaktifkan 2-kolom (`744 + 40 + 240`) mulai `>= 1200px`.
- [ ] Canonical Explore route aktif di `/id` dan `/en`, sedangkan `/[locale]/explore` mengembalikan `308 Permanent Redirect`.
- [ ] Navigasi 3-tier berjalan mulus tanpa overflow saat diuji di browser pada 6 viewport target (`768px`, `900px`, `1024px`, `1100px`, `1200px`, `1440px`): Tablet (`768–1023px`), Desktop Compact (`1024–1199px`), dan Desktop Full (`>= 1200px`).
- [ ] Uji kontras WCAG 2.1 AA tercapai untuk seluruh teks (`>= 4.5:1`, termasuk `--fg-tertiary` `#6C675E` pada `#EEE8DE`) dan kontrol UI (`>= 3.0:1`, termasuk `--border-control` `#8C8375` pada input/checkbox/switch).
- [ ] Uji keyboard navigation: `Tab` menampilkan focus ring `#2C4CC7`, `Ctrl+K` membuka Command Search, `ArrowLeft/Right` menggeser `DepthToggle`, `Escape` menutup popover/modal.
- [ ] Uji mobile `390px`: tidak ada horizontal scroll pada `<body>`, seluruh input `>= 16px`, tabel & KaTeX scroll di dalam kontainernya sendiri.
- [ ] `CitationBadge` membedakan secara visual `kind: "reference"`, `kind: "evidence" (VERIFIED)`, status belum terverifikasi di mode editor, dan fallback historis.
- [ ] `prefers-reduced-motion: reduce` menonaktifkan seluruh transisi/animasi.

---

## 7. Change Log (`v1.0 → v1.0.1`)

| Versi | Perubahan | Alasan |
|---|---|---|
| `1.0` | Rilis awal Design Handoff & Technical Alignment | Memetakan keselarasan dengan blueprint v1.1.2, folder UI, Tailwind v4, dan urutan implementasi |
| `1.0.1` | Menambahkan token `--status-open-access` & `--editorial-published` pada mapping Tailwind v4; menegaskan aturan single-import Fontsource & pembatasan axis aktif; memperbarui struktur route Explore kanonis (`/id`, `/en` + `308` redirect); memperbarui acceptance criteria untuk breakpoint `>= 1200px` dan navigasi Tablet | Menyelaraskan panduan implementasi frontend dengan seluruh revisi v1.0.1 |
| `1.0.1` *(2026-12-14 Micro-Refinement)* | Memetakan `--color-input: var(--border-control)` (`#8C8375`) & `--fg-tertiary` (`#6C675E`); menegaskan larangan `font-variation-settings` dan rentang axis Google Sans Flex; menambahkan uji visual 6 viewport (`768`/`900`/`1024`/`1100`/`1200`/`1440`) ke acceptance criteria | Memastikan implementasi CSS Tailwind v4 mematuhi WCAG 1.4.3 & 1.4.11 serta terverifikasi di browser pada Phase 1 |
