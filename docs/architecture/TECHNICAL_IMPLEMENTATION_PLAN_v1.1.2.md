# TECHNICAL IMPLEMENTATION PLAN (v1.1.2 — Final Integrity Patch)
## Knowvia — A pathway to knowledge.

**Versi:** 1.1.2 (Final Pre-Phase 1 Integrity Patch dari v1.1.1)  
**Tanggal:** 2026-12-14  
**Produk:** Knowvia — Research Discovery & Exploration Platform  
**Tagline:** *A pathway to knowledge.*  
**Status:** Final Pre-Phase 1 Blueprint (Patched)  
**Target Direktori Proyek:** `d:/Website/knowvia`  
**Bahasa Produk:** Indonesian (`id`, default) & English (`en`)

---

## 1. Ringkasan Perubahan & Change Log (`v1.1.1 → v1.1.2`)

Dokumen v1.1.2 ini menutup **tiga temuan integritas terakhir** pada [TECHNICAL_IMPLEMENTATION_PLAN_v1.1.1.md](file:///d:/Website/knowvia/docs/architecture/archive/TECHNICAL_IMPLEMENTATION_PLAN_v1.1.1.md) sebelum Phase 1 dan migrasi database pertama dimulai:
1. **Ketegasan Kontrak `citation` Evidence & Kebijakan Status Bukti:** Setiap blok `citation` dengan `kind: "evidence"` wajib memiliki `paperId` **dan** `evidenceCitationId` (tidak ada jalur bukti manual tanpa record `EvidenceCitation`), disertai kebijakan eksplisit untuk status `PENDING`, `UNVERIFIED`, `REJECTED`, dan `VERIFIED`.
2. **Validasi AI Provenance (`AnalysisRun` ↔ `AnalysisSection` ↔ `DeepDive` ↔ `DeepDiveSection`):** Memastikan `DeepDive.paperId` cocok dengan `AnalysisRun` tunggal atau anggota `AnalysisRunPaper`, serta `DeepDiveSection.analysisSectionId` wajib berasal dari `DeepDive.sourceAnalysisRunId`.
3. **Pencegahan Race Condition Penghapusan Paper vs Penyimpanan Citation:** Menetapkan **Global Lock Ordering Protocol** (`papers` → `deep_dives` → `deep_dive_translations`, `ORDER BY id ASC FOR UPDATE`) dan pengecekan `jsonb_path_exists()` di dalam transaksi yang sama tanpa menambah tabel baru.

Seluruh arsitektur inti v1.1.1 (Modular Monolith, 30 tabel Prisma, 12 tipe blok JSONB `ContentDocument v1`, `pgvector(1536)`, Redis + BullMQ worker, Auth.js v5, `MockAIProvider`, dan roadmap Phase 1–6) **dipertahankan penuh**.

### Change Log (v1.1.1 → v1.1.2)

| Area | v1.1.1 | v1.1.2 | Reason |
|---|---|---|---|
| **Citation Evidence Contract (`ContentDocument v1`)** | `kind: "evidence"` mengizinkan `evidenceCitationId` opsional jika ada `quote + pageNumber` | `CitationBlockSchema` memakai `z.discriminatedUnion("kind", ...)` + `.strict()`: `kind: "reference"` wajib `paperId` & melarang `evidenceCitationId`; `kind: "evidence"` **wajib** memiliki `paperId` **dan** `evidenceCitationId`. Kutipan manual editor memakai `kind: "reference"` (atau `blockquote`/`callout` + `reference`) | Mencegah kutipan manual yang belum terverifikasi dianggap sebagai bukti ilmiah berstatus evidence |
| **Evidence Publication Policy** | Hanya memblokir status `REJECTED` saat publikasi | Kebijakan lengkap 4 status: `PENDING` & `UNVERIFIED` hanya boleh di `DRAFT`/`REVIEW`/`REVISION`; `APPROVED` & `PUBLISHED` mewajibkan seluruh blok `kind: "evidence"` merujuk bukti berstatus **`VERIFIED`** (`422 UNVERIFIED_EVIDENCE_BLOCKED` / `REJECTED_EVIDENCE_BLOCKED`) | Menjamin artikel Deep Dive publik hanya menyajikan bukti yang telah diverifikasi editor |
| **AI Provenance Validation** | Mengandalkan FK `sourceAnalysisRunId` dan `analysisSectionId` tanpa validasi kesesuaian paper & run di service | Menambahkan aturan transaksional di `editorial.service.ts`: `PAPER_ANALYSIS` (`run.paperId === deepDive.paperId`), `COMPARISON` (`deepDive.paperId` anggota `analysis_run_papers`), `section.analysisSectionId` wajib milik `deepDive.sourceAnalysisRunId`, dan larangan klaim section jika `sourceAnalysisRunId` kosong | Menutup celah provenance silang antara Deep Dive, AnalysisRun, dan AnalysisSection |
| **Paper Deletion vs Citation Race Condition** | Cek `LIKE` pada JSONB tanpa penguncian row `papers` terhadap transaksi penulisan citation yang berjalan bersamaan | Menetapkan **Global Lock Ordering Protocol** (`Level 1: papers ORDER BY id ASC FOR UPDATE` → `Level 2: deep_dives` → `Level 3: deep_dive_translations`) pada `PUT .../sections`, `DELETE /admin/papers/:id`, `DELETE PaperFile`, `DELETE AnalysisRun`, dan `analysis.service.ts`, serta mengganti `LIKE` dengan `jsonb_path_exists()` | Menghilangkan race condition dan mencegah deadlock tanpa menambah tabel relasi citation baru |
| **Test Cases Wajib** | 15 skenario test dasar | Ditambah 7 skenario eksplisit untuk evidence tanpa `evidenceCitationId`, cross-paper evidence, kebijakan `PENDING`/`UNVERIFIED`, provenance `AnalysisRun`/`ComparisonRun`, dan concurrency lock hapus vs simpan citation | Memastikan seluruh patch v1.1.2 terverifikasi otomatis saat implementasi |

---

## 2. Keputusan Teknis Final, Anti-Over-Engineering Guardrails & Matriks Format

### 2.1 Ringkasan Keputusan Teknis Final & Kesiapan Environment

| Aspek | Keputusan Final v1.1.2 |
|---|---|
| **Produk & Direktori** | **Knowvia** (*A pathway to knowledge.*) — `d:/Website/knowvia` |
| **Arsitektur** | Modular Monolith (1 codebase, batas domain ketat di `src/modules/*`) |
| **Frontend & UI** | Next.js 15 App Router, React 19, TypeScript strict, Tailwind CSS v4, shadcn/ui, Recharts, KaTeX |
| **Backend & Validasi** | Next.js Route Handlers (`/api/v1/*`) + Zod |
| **Database & Vector Search** | PostgreSQL 16 + ekstensi `pgvector` (dimensi tunggal `1536`), Prisma 6 (**30 tabel tetap**) |
| **Cache, Queue & Rate Limit** | Redis 7 + BullMQ (`ioredis`), worker dijalankan pada proses terpisah `src/jobs/worker.ts` |
| **Object Storage** | S3-compatible storage (lokal via MinIO; produksi via AWS S3 / Cloudflare R2) |
| **Autentikasi & Otorisasi** | Auth.js v5 (`PrismaAdapter`, JWT session + re-check RBAC DB untuk `/api/v1/admin/*`), Credentials (`crypto.scrypt`) + Google OAuth |
| **AI Provider Awal** | `AIProvider` interface + `MockAIProvider` deterministik untuk Phase 1–2 & automated test; provider LLM real diintegrasikan pada Phase 3 |
| **Content Engine** | PostgreSQL `JSONB` block-based (`ContentDocument v1`, **12 tipe blok tetap**) khusus untuk Deep Dive editorial |
| **i18n, Testing & Logging** | `next-intl` (`id` default, `en`), Vitest, Playwright, Pino structured JSON logging |

> **Status Environment Lokal:** Pada mesin development saat ini terdeteksi `Node v24.16.0`, `npm 11.17.0`, dan `pnpm` siap digunakan. Binary `docker` dan `psql` belum terdeteksi pada `PATH`, sehingga pemasangan/aktivasi **Docker Desktop** (atau penyediaan kredensial Postgres `pgvector` / Redis / S3 eksternal di `.env`) tetap menjadi prasyarat operasional sebelum menjalankan `docker compose up -d` dan `prisma migrate deploy`.

### 2.2 Batasan Anti-Over-Engineering (Non-Negotiable)

1. **No Microservices:** Seluruh domain dan BullMQ worker berada dalam satu repository `knowvia`.
2. **No Separate CMS:** Editorial workflow dan block editor ringan berjalan di Next.js + PostgreSQL `JSONB`.
3. **No Table-per-Block-Type & No Citation Join Table:** Tidak menambah tabel blok maupun tabel relasi citation JSONB tambahan; race condition diselesaikan lewat `SELECT ... FOR UPDATE` + `jsonb_path_exists()` dalam transaksi.
4. **No Second Search Database:** Pencarian lokal menggunakan PostgreSQL FTS (`GIN to_tsvector`); tidak menambah Elasticsearch/OpenSearch/Algolia.
5. **No Multi-Model Embedding Registry:** MVP hanya memakai satu kolom `vector(1536)` aktif.
6. **No Complex Editor Plugin System:** Render dan validasi hanya 12 tipe blok resmi pada `ContentDocument v1`.
7. **No Complex Comparison Engine:** Compare Papers MVP dibatasi **2–3 paper** dengan struktur section seragam + atribusi `perPaper[]`.
8. **No Layered AI Agent Orchestration:** Pipeline analisis berjalan deterministik per tahap BullMQ job.
9. **No Advanced Knowledge Graph in MVP:** Relasi `paper_relations` disiapkan di DB & API dasar; visualisasi graph interaktif masuk post-MVP.
10. **No Code/Migration Yet:** Dokumen v1.1.2 hanya blueprint final; penulisan kode dan migrasi baru dimulai saat eksekusi Phase 1 disetujui.

### 2.3 Matriks Pemilihan Format Penyimpanan Konten

| Jenis Konten | Tabel / Kolom | Format Penyimpanan | Alasan Teknis |
|---|---|---|---|
| **Personal Notes** | `notes.content` | `TEXT` (Plain text / Markdown ringan) | Catatan pribadi bersifat linear, ringan, dan tidak memerlukan struktur blok visual |
| **Editorial Deep Dive** | `deep_dive_sections.simpleContent`, `detailedContent`, `academicContent` | `JSONB` (`ContentDocument v1`) | Membutuhkan blok kaya yang dapat disusun ulang (tabel, grafik Recharts, KaTeX math, gambar, callout, sitasi terhubung ID) dengan `version: 1` |
| **AI-Generated Analysis** | `analysis_sections.simpleContent`, `detailedContent`, `academicContent` + `metadata` | `TEXT` (Markdown terstruktur) + `JSONB` ringan (`metadata`) | Output LLM stabil dan mudah diaudit sebagai teks terstruktur; `metadata` menyimpan breakdown `perPaper[]` & `synthesis` pada mode comparison |
| **Research Citations & Evidence** | `evidence_citations`, `paper_relations`, `analysis_questions.citations` | Relasional (`UUID` foreign keys + kolom skalar `quote`, `claim`, `pageNumber`, `verificationStatus`) | Menjaga integritas referensial penuh (`papers.id`, `paper_chunks.id`) dan mencegah duplikasi metadata jurnal di JSONB |

---

## 3. Content Engine Specification (`JSONB ContentDocument v1`)

### 3.1 Struktur Dokumen Root

Setiap kolom kedalaman (`simpleContent`, `detailedContent`, `academicContent`) pada `deep_dive_sections` menyimpan objek JSONB bertipe `ContentDocument`:

```json
{
  "version": 1,
  "blocks": [
    {
      "id": "blk-01JFG8A9K2M1",
      "type": "heading",
      "data": {
        "level": 2,
        "text": "Latar Belakang Penelitian"
      }
    },
    {
      "id": "blk-01JFG8A9K2M2",
      "type": "citation",
      "data": {
        "kind": "reference",
        "paperId": "550e8400-e29b-41d4-a716-446655440000",
        "pageNumber": 2,
        "label": "Konteks studi terdahulu (kutipan catatan editorial)"
      }
    },
    {
      "id": "blk-01JFG8A9K2M3",
      "type": "citation",
      "data": {
        "kind": "evidence",
        "paperId": "550e8400-e29b-41d4-a716-446655440000",
        "evidenceCitationId": "660e8400-e29b-41d4-a716-446655440111",
        "pageNumber": 4,
        "quote": "Students in the intervention group scored 18% higher (p < 0.01).",
        "label": "Temuan utama kelompok intervensi"
      }
    }
  ]
}
```

### 3.2 Spesifikasi 12 Tipe Blok Resmi

Seluruh tipe blok divalidasi dengan `z.discriminatedUnion("type", [...])` di `src/lib/content/content-blocks.schema.ts`:

| # | `type` | Skema `data` (Zod) | Renderer UI | Catatan Penting |
|---|---|---|---|---|
| 1 | `heading` | `{ level: 2 \| 3 \| 4, text: string (1..300) }` | `<h2>`–`<h4>` | Level 1 dicadangkan untuk judul artikel Deep Dive |
| 2 | `paragraph` | `{ text: string (1..10000) }` | `react-markdown` safe allowlist | Hanya inline Markdown ringan (`**bold**`, `*italic*`, `` `code` ``, link `https://`) |
| 3 | `image` | `{ storageKey: string, alt: string (1..300), width?: number, height?: number }` | `<Image>` via media/signed URL | Mengacu `storageKey` di MinIO/S3, bukan base64 inline |
| 4 | `image_caption` | `{ text: string (1..500), credit?: string (1..200), targetBlockId?: string }` | `<figcaption>` | Opsional merujuk `id` blok `image` |
| 5 | `table` | `{ caption?: string, headers: string[] (1..12), rows: string[][] (1..100) }` | `<table>` shadcn/ui | Jumlah sel tiap `row` divalidasi sama dengan `headers.length` via `.refine()` |
| 6 | `chart` | `{ chartType: "bar" \| "line" \| "scatter" \| "pie", title: string, xKey: string, yKeys: string[] (1..5), data: Array<Record<string, string \| number>>, sourceNote?: string }` | Wrapper **Recharts** | Maks 200 titik data |
| 7 | `blockquote` | `{ text: string (1..2000), attribution?: string (1..300) }` | `<blockquote>` | Kutipan naratif umum; dapat dipasangkan dengan blok `citation` (`kind: "reference"`) |
| 8 | `citation` | Discriminated union berdasarkan `kind: "reference" \| "evidence"` (`.strict()`, lihat Section 3.3) | Badge sitasi / badge bukti | **Dilarang** menyisipkan metadata jurnal (`title`, `doi`, `authors`, `journalName`) ke JSONB |
| 9 | `callout` | `{ variant: "info" \| "warning" \| "limitation" \| "finding", title?: string, text: string (1..3000) }` | Alert card per `variant` | Konten `text` memakai `react-markdown` safe allowlist |
| 10 | `math` | `{ latex: string (1..1000), displayMode: boolean }` | **KaTeX** (`trust: false`) | Persamaan inline/block untuk metodologi & statistik |
| 11 | `list` | `{ style: "unordered" \| "ordered", items: string[] (1..50) }` | `<ul>` / `<ol>` | Tiap item dirender dengan safe inline Markdown |
| 12 | `divider` | `{}` | `<Separator />` | Pemisah visual antar gagasan dalam satu section |

### 3.3 Updated Zod Schema untuk Blok `citation`

Untuk memisahkan secara tegas antara **referensi bibliografis** vs **bukti ilmiah pendukung klaim**, skema blok `citation` pada `src/lib/content/content-blocks.schema.ts` didefinisikan sebagai nested discriminated union ketat:

```typescript
const ReferenceCitationDataSchema = z.object({
  kind: z.literal("reference"),
  paperId: z.string().uuid(),
  pageNumber: z.number().int().min(1).optional(),
  quote: z.string().min(1).max(1500).optional(),
  label: z.string().min(1).max(200).optional(),
}).strict();

const EvidenceCitationDataSchema = z.object({
  kind: z.literal("evidence"),
  paperId: z.string().uuid(),
  evidenceCitationId: z.string().uuid(),
  pageNumber: z.number().int().min(1).optional(),
  quote: z.string().min(1).max(1500).optional(),
  label: z.string().min(1).max(200).optional(),
}).strict();

export const CitationBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal("citation"),
  data: z.discriminatedUnion("kind", [
    ReferenceCitationDataSchema,
    EvidenceCitationDataSchema,
  ]),
});
```

**Aturan Kutipan Manual Editorial (Tanpa Mengubah Makna `kind: "evidence"`):**
- Jika editor ingin menyertakan kutipan manual dari paper yang **tidak** memiliki record `EvidenceCitation` di database, editor **tidak boleh** memakai `kind: "evidence"` (karena ditolak Zod tanpa `evidenceCitationId`).
- Editor menyimpannya memakai blok `blockquote` / `callout` (misalnya `variant: "info"`) yang dipasangkan dengan blok `citation` **`kind: "reference"`** (`paperId` + `pageNumber?` + `quote?` + `label?`).
- UI selalu membedakan keduanya: `kind: "reference"` tampil sebagai **Referensi Paper / Catatan Editorial (Non-Verified Evidence)**, sedangkan hanya `kind: "evidence"` dengan `verificationStatus === "VERIFIED"` yang tampil sebagai **Bukti Terverifikasi**.

### 3.4 Kebijakan Status Bukti (`VerificationStatus`) & Integritas Write / Publish / Read

1. **Kebijakan Publikasi Status Bukti:**

| `verificationStatus` | Boleh di `DRAFT` / `REVIEW` / `REVISION`? | Boleh di `APPROVED` / `PUBLISHED`? | Kode Error jika Ditolak Saat Approve/Publish | Perilaku Render Publik |
|---|---|---|---|---|
| `VERIFIED` | Ya | **Ya (Wajib)** | — | Render badge **"Bukti Terverifikasi"** + popover halaman & kutipan |
| `PENDING` | Ya (menunggu review editor) | **Tidak** | `422 UNVERIFIED_EVIDENCE_BLOCKED` | Tidak boleh lolos ke artikel terpublikasi |
| `UNVERIFIED` | Ya (perlu revisi/klarifikasi) | **Tidak** | `422 UNVERIFIED_EVIDENCE_BLOCKED` | Tidak boleh lolos ke artikel terpublikasi |
| `REJECTED` | Ya (harus diganti/dihapus sebelum approve) | **Tidak** | `422 REJECTED_EVIDENCE_BLOCKED` | Tidak boleh lolos ke artikel terpublikasi |

> **Catatan Pasca-Publikasi:** Jika suatu `EvidenceCitation` yang terhubung ke artikel `PUBLISHED` diturunkan statusnya oleh admin (atau hilang karena penghapusan `AnalysisRun`), UI publik tidak pernah menampilkan badge "Bukti Terverifikasi" kecuali `referencedEvidence[id]?.verificationStatus === "VERIFIED"`, serta mencatat peringatan ke `audit_logs`.

2. **Validasi Write-Time (`editorial.service.ts` dalam transaksi terkunci):**
   - Mengekstrak seluruh `paperId` dan `evidenceCitationId` unik dari semua blok `citation`.
   - Mengunci row `papers` terkait dalam urutan UUID menaik (`ORDER BY id ASC FOR UPDATE`) lalu memverifikasi seluruh `paperId` eksis -> jika hilang: `422 CITATION_INTEGRITY_ERROR`.
   - Untuk setiap blok `kind: "evidence"`:
     - Memverifikasi `evidenceCitationId` eksis di tabel `evidence_citations`.
     - Memverifikasi **`evidenceCitation.paperId === block.data.paperId`** -> jika berbeda: `422 CITATION_INTEGRITY_ERROR`.
     - Jika `evidenceCitation.verificationStatus === "REJECTED"`, beri penanda peringatan pada review editorial (atau tolak sesuai aturan state target).
3. **Read-Time Batch Hydration (`GET /api/v1/deep-dives/:slug`):**
   - Mengumpulkan seluruh `paperId` dan `evidenceCitationId` unik lewat `extractCitationRefs(sections)` lalu mengambilnya dalam **2 batch query** (`referencedPapers` dan `referencedEvidence`).
   - Jika suatu `evidenceCitationId` sudah tidak ada di `referencedEvidence` (misalnya `AnalysisRun` pemiliknya dihapus), UI tetap aman menggunakan `referencedPapers[paperId]` dan menampilkan keterangan fallback (`"Bukti sumber asli tidak lagi tersedia"`).
4. **ID Blok Stabil & Evolusi Versi:**
   - Setiap blok wajib memiliki `id` unik (`^[a-zA-Z0-9_-]{4,64}$`) dalam satu `ContentDocument`.
   - `version: 1` wajib ada; `migrateContentDocument()` menangani upgrade skema di masa depan.

---

## 4. Updated Database Design & Integrity Architecture

Desain database mempertahankan **6 domain utama** dan **30 tabel** (nol tabel tambahan dibanding v1.1.1).

### 4.1 Desain Deep Dive (3 Tabel Inti)

```text
deep_dives (metadata artikel utama, slug, status editorial, paperId subjek, sourceAnalysisRunId?)
   └── 1:N ──> deep_dive_translations (per bahasa: 'id' | 'en', title, subtitle, summary, readingTime, SEO)
                  └── 1:N ──> deep_dive_sections (sectionType, orderIndex, title?, simpleContent JSONB, detailedContent JSONB, academicContent JSONB, analysisSectionId?)
```

- `deep_dive_sections` mereferensikan `deep_dive_translations.id` (`onDelete: Cascade`), sehingga bahasa `id` dan `en` dikelola terpisah penuh.
- `sectionType` **tidak unik** per translation sehingga tipe section yang sama dapat muncul berulang.
- Index `[translationId, orderIndex]` bersifat non-unik; `readingTime` disimpan per `deep_dive_translations`.

### 4.2 Evidence Referential Integrity (`papers` ↔ `paper_files` ↔ `paper_chunks` ↔ `analysis_runs` ↔ `evidence_citations`)

1. **`PaperChunk` ↔ `PaperFile` ↔ `Paper`:** `PaperFile` memiliki `@@unique([id, paperId])` dan `PaperChunk` memakai composite FK `(paperFileId, paperId) -> paper_files(id, paperId)` (`onDelete: Cascade`).
2. **`AnalysisRun` ↔ `Paper` & `AnalysisRunPaper`:** `AnalysisRun.paper` memakai `onDelete: Cascade`, `AnalysisRunPaper.paper` memakai `onDelete: Restrict`, ditambah `CHECK` constraint `chk_analysis_runs_comparison_paper` dan `chk_analysis_run_papers_order` (`1..3`).
3. **`EvidenceCitation` Dual-Layer Protection:** Divalidasi dalam transaksi `evidence.service.ts` dan dikunci di PostgreSQL lewat trigger `validate_evidence_citation_integrity()` (`chunk.paper_id = citation.paper_id` bila `paper_chunk_id IS NOT NULL`, serta `citation.paper_id` cocok dengan `analysis_runs.paper_id` atau anggota `analysis_run_papers`).

### 4.3 Compare Papers Validation (2–3 Paper MVP)

- `POST /api/v1/research/comparisons` menerima **2–3 `paperIds` unik**.
- `analysis_sections.metadata` wajib lolos `ComparisonSectionMetadataSchema` dengan `perPaper[]` (`paperId`, `label`, `findings[]`, `keyMetrics[]`, `missingInfo[]`) terpisah dari `synthesis` (`agreements[]`, `differences[]`, `nonComparableFactors[]`), serta diverifikasi cocok 1-ke-1 dengan `analysis_run_papers` milik run tersebut.

### 4.4 AI Provenance Rules, Editorial Immutability & Deletion Behavior Matrix

**Aturan AI Provenance Wajib (Dieksekusi dalam Transaksi `editorial.service.ts`):**
- **Rule 2A (Single-Paper Provenance):** Jika `DeepDive.sourceAnalysisRunId` menunjuk `AnalysisRun` bertipe `PAPER_ANALYSIS`, `CRITICAL_REVIEW`, atau `CUSTOM_QUESTION`, wajib berlaku **`analysisRun.paperId === deepDive.paperId`** (`422 PROVENANCE_INTEGRITY_ERROR`).
- **Rule 2B (Comparison Provenance):** Jika `DeepDive.sourceAnalysisRunId` menunjuk `AnalysisRun` bertipe `COMPARISON`, **`deepDive.paperId` wajib ada di dalam `analysis_run_papers`** milik run tersebut (`422 PROVENANCE_INTEGRITY_ERROR`).
- **Rule 2C (Section-to-Run Consistency):** Jika `DeepDiveSection.analysisSectionId` diisi:
  1. `DeepDive.sourceAnalysisRunId` **tidak boleh `NULL`** (section tidak diizinkan mengklaim provenance apabila Deep Dive induk tidak terhubung ke `AnalysisRun`).
  2. `analysisSection.analysisRunId` **harus sama dengan `deepDive.sourceAnalysisRunId`**.
  3. Mengubah atau menghapus (`NULL`) `DeepDive.sourceAnalysisRunId` ketika masih ada section dengan `analysisSectionId IS NOT NULL` ditolak (`409 PROVENANCE_CONFLICT`), kecuali request secara eksplisit menyertakan `clearSectionProvenance: true` sehingga seluruh `analysisSectionId` pada Deep Dive tersebut di-set `NULL` dalam transaksi yang sama.

**Deletion Behavior Matrix:**

| Entitas Dihapus | Aturan Database & Service Guard | Efek ke AI Provenance & Editorial Deep Dive |
|---|---|---|
| **`Paper`** | Dilindungi lock Level 1 (`SELECT ... FOR UPDATE`). **Diblokir (`409 CONFLICT`)** bila menjadi subjek `DeepDive` (`onDelete: Restrict`), anggota `AnalysisRunPaper` (`onDelete: Restrict`), atau masih disitasi di JSONB `deep_dive_sections` (via `jsonb_path_exists()`). Jika bebas, hapus di DB lalu hapus object S3 pasca-commit. | Tidak ada Deep Dive atau perbandingan yang kehilangan paper rujukannya (bebas race condition). |
| **`PaperFile` (PDF)** | Lock Level 1 `papers`, lalu hapus `paper_files` (`PaperChunk` cascade, `EvidenceCitation.paperChunkId` menjadi `NULL`), lalu hapus object S3 pasca-commit. | Bukti sitasi & Deep Dive tetap utuh. |
| **`PaperChunk`** | Dihapus dari `paper_chunks`; `EvidenceCitation.paperChunkId` menjadi `NULL` (`onDelete: SetNull`, diizinkan trigger). | `quote` & `pageNumber` bukti historis tetap utuh. |
| **`AnalysisRun`** | `AnalysisSection`, `AnalysisRunPaper`, `AnalysisQuestion`, dan `EvidenceCitation` ikut terhapus (`onDelete: Cascade`). Pada `DeepDive`: `sourceAnalysisRunId` menjadi `NULL` (`onDelete: SetNull`); pada `DeepDiveSection`: `analysisSectionId` menjadi `NULL` (`onDelete: SetNull`). | Konten JSONB Deep Dive tetap utuh; aturan 2C tetap konsisten karena kedua pointer menjadi `NULL` serentak. |
| **`AnalysisSection`** | `EvidenceCitation` milik section ikut terhapus (`onDelete: Cascade`); `DeepDiveSection.analysisSectionId` menjadi `NULL` (`onDelete: SetNull`). | Konten JSONB Deep Dive tetap utuh. |
| **`EvidenceCitation`** | Hanya dapat terhapus lewat penghapusan parent `AnalysisRun`/`AnalysisSection` oleh pemiliknya. Read path Deep Dive menangani ID yang hilang dengan fallback ke `referencedPapers[paperId]`. | Halaman Deep Dive tetap terbuka tanpa error 500. |

### 4.5 Kebijakan Konfigurasi Embedding (`pgvector`)

- Kolom tunggal aktif `paper_chunks.embedding` bertipe `Unsupported("vector(1536)")?` + index `HNSW (embedding vector_cosine_ops)` + tracking `embeddingModel String?`.
- Perubahan dimensi selain `1536` pasca-MVP wajib melalui migrasi SQL + re-embedding.
- `MockAIProvider.embed()` hanya untuk uji pipeline/DB/automated test, **bukan** semantic search produksi.

### 4.6 Bilingual Topics, Canonical DOI & Workspace Integrity

- `topics` memakai `nameId`, `nameEn`, `descriptionId?`, `descriptionEn?`.
- `notes`, `bookmarks`, dan `reading_history` memakai aturan XOR (`paperId` vs `deepDiveId`) + partial unique indexes untuk `bookmarks` & `reading_history`.
- `papers.doi` disimpan lowercase canonical; `papers.isCurated = true` melindungi metadata editorial dari overwrite sync provider.

---

## 5. Updated Prisma Schema Blueprint

Schema Prisma (`prisma/schema.prisma`) mempertahankan **30 model lengkap** dari v1.1.1 tanpa penambahan tabel baru:

```prisma
generator client {
  provider        = "prisma-client-js"
  previewFeatures = ["postgresqlExtensions"]
}

datasource db {
  provider   = "postgresql"
  url        = env("DATABASE_URL")
  extensions = [vector]
}

// ==========================================
// ENUMS
// ==========================================

enum RoleName {
  USER
  EDITOR
  ADMIN
}

enum LanguageCode {
  id
  en
}

enum PaperProvider {
  OPENALEX
  SEMANTIC_SCHOLAR
  CROSSREF
  PUBMED
  UNPAYWALL
  USER_UPLOAD
}

enum PaperRelationType {
  CITES
  CITED_BY
  RELATED
  SUPPORTS
  CONTRADICTS
  EXTENDS
}

enum FileAccessType {
  OPEN_ACCESS
  USER_UPLOAD
  PUBLIC_DOMAIN
  RESTRICTED_REFERENCE
}

enum FileScanStatus {
  PENDING
  CLEAN
  REJECTED
}

enum AnalysisType {
  PAPER_ANALYSIS
  COMPARISON
  CRITICAL_REVIEW
  CUSTOM_QUESTION
}

enum AnalysisStatus {
  QUEUED
  PROCESSING
  COMPLETED
  FAILED
  CANCELLED
}

enum AnalysisSectionType {
  RESEARCH_QUESTION
  BACKGROUND
  OBJECTIVE
  HYPOTHESIS
  METHODOLOGY
  SAMPLE
  FINDINGS
  STATISTICS
  INTERPRETATION
  LIMITATIONS
  CRITICAL_ANALYSIS
  IMPLICATIONS
}

enum DeepDiveSectionType {
  RESEARCH_QUESTION
  BACKGROUND
  OBJECTIVE
  HYPOTHESIS
  METHODOLOGY
  SAMPLE
  FINDINGS
  STATISTICS
  INTERPRETATION
  LIMITATIONS
  CRITICAL_ANALYSIS
  IMPLICATIONS
  RELATED_RESEARCH
  REFERENCES
}

enum VerificationStatus {
  PENDING
  VERIFIED
  UNVERIFIED
  REJECTED
}

enum ContentStatus {
  DRAFT
  PROCESSING
  REVIEW
  REVISION
  APPROVED
  PUBLISHED
  ARCHIVED
}

enum CollectionVisibility {
  PRIVATE
  PUBLIC
}

// ==========================================
// 1. IDENTITY & ACCESS
// ==========================================

model User {
  id                String       @id @default(uuid()) @db.Uuid
  name              String?      @db.VarChar(150)
  email             String       @unique @db.VarChar(255)
  emailVerified     DateTime?    @map("email_verified") @db.Timestamptz
  passwordHash      String?      @map("password_hash") @db.Text
  image             String?      @db.Text
  preferredLanguage LanguageCode @default(id) @map("preferred_language")
  createdAt         DateTime     @default(now()) @map("created_at") @db.Timestamptz
  updatedAt         DateTime     @updatedAt @map("updated_at") @db.Timestamptz

  accounts          Account[]
  sessions          Session[]
  userRoles         UserRole[]
  uploadedFiles     PaperFile[]
  verifiedRelations PaperRelation[]    @relation("VerifiedRelations")
  analysisRuns      AnalysisRun[]
  analysisQuestions AnalysisQuestion[]
  authoredDeepDives DeepDive[]         @relation("DeepDiveAuthor")
  reviewedDeepDives DeepDive[]         @relation("DeepDiveReviewer")
  editorialReviews  EditorialReview[]
  auditLogs         AuditLog[]
  collections       Collection[]
  notes             Note[]
  bookmarks         Bookmark[]
  readingHistory    ReadingHistory[]

  @@map("users")
}

model Account {
  id                String  @id @default(uuid()) @db.Uuid
  userId            String  @map("user_id") @db.Uuid
  type              String  @db.VarChar(50)
  provider          String  @db.VarChar(50)
  providerAccountId String  @map("provider_account_id") @db.VarChar(255)
  refresh_token     String? @db.Text
  access_token      String? @db.Text
  expires_at        Int?
  token_type        String? @db.VarChar(50)
  scope             String? @db.Text
  id_token          String? @db.Text
  session_state     String? @db.Text

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([provider, providerAccountId])
  @@index([userId])
  @@map("accounts")
}

model Session {
  id           String   @id @default(uuid()) @db.Uuid
  sessionToken String   @unique @map("session_token") @db.VarChar(255)
  userId       String   @map("user_id") @db.Uuid
  expires      DateTime @db.Timestamptz

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId])
  @@map("sessions")
}

model VerificationToken {
  identifier String   @db.VarChar(255)
  token      String   @db.VarChar(255)
  expires    DateTime @db.Timestamptz

  @@unique([identifier, token])
  @@map("verification_tokens")
}

model Role {
  id          String   @id @default(uuid()) @db.Uuid
  name        RoleName @unique
  description String?  @db.VarChar(255)

  userRoles UserRole[]

  @@map("roles")
}

model UserRole {
  userId String @map("user_id") @db.Uuid
  roleId String @map("role_id") @db.Uuid

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)
  role Role @relation(fields: [roleId], references: [id], onDelete: Cascade)

  @@id([userId, roleId])
  @@map("user_roles")
}

// ==========================================
// 2. RESEARCH METADATA & TOPICS
// ==========================================

model Paper {
  id              String    @id @default(uuid()) @db.Uuid
  doi             String?   @unique @db.VarChar(255)
  title           String    @db.Text
  abstract        String?   @db.Text
  publicationYear Int?      @map("publication_year")
  publicationDate DateTime? @map("publication_date") @db.Date
  publisher       String?   @db.VarChar(255)
  journalName     String?   @map("journal_name") @db.VarChar(255)
  paperType       String?   @map("paper_type") @db.VarChar(100)
  language        String?   @db.VarChar(16)
  citationCount   Int       @default(0) @map("citation_count")
  openAccess      Boolean   @default(false) @map("open_access")
  landingPageUrl  String?   @map("landing_page_url") @db.Text
  isCurated       Boolean   @default(false) @map("is_curated")
  createdAt       DateTime  @default(now()) @map("created_at") @db.Timestamptz
  updatedAt       DateTime  @updatedAt @map("updated_at") @db.Timestamptz

  externalIds       PaperExternalId[]
  paperAuthors      PaperAuthor[]
  paperTopics       PaperTopic[]
  outgoingRelations PaperRelation[]    @relation("SourcePaper")
  incomingRelations PaperRelation[]    @relation("TargetPaper")
  files             PaperFile[]
  chunks            PaperChunk[]
  analysisRuns      AnalysisRun[]      @relation("SinglePaperRun")
  comparisonRuns    AnalysisRunPaper[]
  evidenceCitations EvidenceCitation[]
  analysisQuestions AnalysisQuestion[]
  deepDives         DeepDive[]
  collectionItems   CollectionItem[]
  notes             Note[]
  bookmarks         Bookmark[]
  readingHistory    ReadingHistory[]

  @@index([publicationYear])
  @@index([citationCount])
  @@index([openAccess])
  @@map("papers")
}

model PaperExternalId {
  id           String        @id @default(uuid()) @db.Uuid
  paperId      String        @map("paper_id") @db.Uuid
  provider     PaperProvider
  externalId   String        @map("external_id") @db.VarChar(255)
  sourceUrl    String?       @map("source_url") @db.Text
  lastSyncedAt DateTime      @default(now()) @map("last_synced_at") @db.Timestamptz

  paper Paper @relation(fields: [paperId], references: [id], onDelete: Cascade)

  @@unique([provider, externalId])
  @@index([paperId])
  @@map("paper_external_ids")
}

model Author {
  id             String  @id @default(uuid()) @db.Uuid
  name           String  @db.VarChar(255)
  normalizedName String  @map("normalized_name") @db.VarChar(255)
  orcid          String? @unique @db.VarChar(64)
  affiliation    String? @db.VarChar(255)

  paperAuthors PaperAuthor[]

  @@index([normalizedName])
  @@map("authors")
}

model PaperAuthor {
  paperId         String  @map("paper_id") @db.Uuid
  authorId        String  @map("author_id") @db.Uuid
  authorOrder     Int     @map("author_order")
  isCorresponding Boolean @default(false) @map("is_corresponding")

  paper  Paper  @relation(fields: [paperId], references: [id], onDelete: Cascade)
  author Author @relation(fields: [authorId], references: [id], onDelete: Cascade)

  @@id([paperId, authorId])
  @@index([authorId])
  @@map("paper_authors")
}

model Topic {
  id            String   @id @default(uuid()) @db.Uuid
  nameId        String   @map("name_id") @db.VarChar(150)
  nameEn        String   @map("name_en") @db.VarChar(150)
  slug          String   @unique @db.VarChar(150)
  descriptionId String?  @map("description_id") @db.Text
  descriptionEn String?  @map("description_en") @db.Text
  parentId      String?  @map("parent_id") @db.Uuid
  createdAt     DateTime @default(now()) @map("created_at") @db.Timestamptz

  parent      Topic?       @relation("TopicHierarchy", fields: [parentId], references: [id], onDelete: SetNull)
  children    Topic[]      @relation("TopicHierarchy")
  paperTopics PaperTopic[]

  @@index([parentId])
  @@map("topics")
}

model PaperTopic {
  paperId    String @map("paper_id") @db.Uuid
  topicId    String @map("topic_id") @db.Uuid
  confidence Float  @default(1.0)
  source     String @db.VarChar(64)

  paper Paper @relation(fields: [paperId], references: [id], onDelete: Cascade)
  topic Topic @relation(fields: [topicId], references: [id], onDelete: Cascade)

  @@id([paperId, topicId])
  @@index([topicId])
  @@map("paper_topics")
}

// ==========================================
// 3. RESEARCH RELATIONSHIPS & PAPER FILES
// ==========================================

model PaperRelation {
  id             String            @id @default(uuid()) @db.Uuid
  sourcePaperId  String            @map("source_paper_id") @db.Uuid
  targetPaperId  String            @map("target_paper_id") @db.Uuid
  relationType   PaperRelationType @map("relation_type")
  evidenceSource String            @map("evidence_source") @db.VarChar(150)
  confidence     Float             @default(1.0)
  verifiedById   String?           @map("verified_by_id") @db.Uuid
  verifiedAt     DateTime?         @map("verified_at") @db.Timestamptz
  createdAt      DateTime          @default(now()) @map("created_at") @db.Timestamptz

  sourcePaper Paper @relation("SourcePaper", fields: [sourcePaperId], references: [id], onDelete: Cascade)
  targetPaper Paper @relation("TargetPaper", fields: [targetPaperId], references: [id], onDelete: Cascade)
  verifiedBy  User? @relation("VerifiedRelations", fields: [verifiedById], references: [id], onDelete: SetNull)

  @@unique([sourcePaperId, targetPaperId, relationType])
  @@index([targetPaperId, relationType])
  @@map("paper_relations")
}

model PaperFile {
  id               String         @id @default(uuid()) @db.Uuid
  paperId          String         @map("paper_id") @db.Uuid
  storageKey       String         @unique @map("storage_key") @db.VarChar(512)
  originalFilename String         @map("original_filename") @db.VarChar(255)
  mimeType         String         @map("mime_type") @db.VarChar(100)
  fileSize         Int            @map("file_size")
  checksumSha256   String         @map("checksum_sha256") @db.Char(64)
  accessType       FileAccessType @map("access_type")
  license          String?        @db.VarChar(120)
  scanStatus       FileScanStatus @default(PENDING) @map("scan_status")
  uploadedBy       String?        @map("uploaded_by") @db.Uuid
  createdAt        DateTime       @default(now()) @map("created_at") @db.Timestamptz

  paper    Paper        @relation(fields: [paperId], references: [id], onDelete: Cascade)
  uploader User?        @relation(fields: [uploadedBy], references: [id], onDelete: SetNull)
  chunks   PaperChunk[]

  @@unique([id, paperId])
  @@index([paperId])
  @@index([uploadedBy])
  @@map("paper_files")
}

// ==========================================
// 4. AI ANALYSIS & EVIDENCE (RAG)
// ==========================================

model AnalysisRun {
  id            String         @id @default(uuid()) @db.Uuid
  paperId       String?        @map("paper_id") @db.Uuid
  userId        String?        @map("user_id") @db.Uuid
  analysisType  AnalysisType   @map("analysis_type")
  status        AnalysisStatus @default(QUEUED)
  modelProvider String         @map("model_provider") @db.VarChar(64)
  modelName     String         @map("model_name") @db.VarChar(128)
  promptVersion String         @map("prompt_version") @db.VarChar(32)
  language      LanguageCode
  tokenUsage    Json?          @map("token_usage")
  errorMessage  String?        @map("error_message") @db.Text
  startedAt     DateTime?      @map("started_at") @db.Timestamptz
  completedAt   DateTime?      @map("completed_at") @db.Timestamptz
  createdAt     DateTime       @default(now()) @map("created_at") @db.Timestamptz

  paper           Paper?             @relation("SinglePaperRun", fields: [paperId], references: [id], onDelete: Cascade)
  user            User?              @relation(fields: [userId], references: [id], onDelete: SetNull)
  comparisonItems AnalysisRunPaper[]
  sections        AnalysisSection[]
  questions       AnalysisQuestion[]
  derivedDives    DeepDive[]

  @@index([userId, createdAt])
  @@index([paperId, createdAt])
  @@index([status])
  @@map("analysis_runs")
}

model AnalysisRunPaper {
  id            String @id @default(uuid()) @db.Uuid
  analysisRunId String @map("analysis_run_id") @db.Uuid
  paperId       String @map("paper_id") @db.Uuid
  orderIndex    Int    @map("order_index")
  label         String @db.VarChar(32)

  analysisRun AnalysisRun @relation(fields: [analysisRunId], references: [id], onDelete: Cascade)
  paper       Paper       @relation(fields: [paperId], references: [id], onDelete: Restrict)

  @@unique([analysisRunId, paperId])
  @@unique([analysisRunId, orderIndex])
  @@index([paperId])
  @@map("analysis_run_papers")
}

model AnalysisSection {
  id              String              @id @default(uuid()) @db.Uuid
  analysisRunId   String              @map("analysis_run_id") @db.Uuid
  sectionType     AnalysisSectionType @map("section_type")
  simpleContent   String              @map("simple_content") @db.Text
  detailedContent String              @map("detailed_content") @db.Text
  academicContent String              @map("academic_content") @db.Text
  metadata        Json?
  createdAt       DateTime            @default(now()) @map("created_at") @db.Timestamptz

  analysisRun       AnalysisRun        @relation(fields: [analysisRunId], references: [id], onDelete: Cascade)
  evidenceCitations EvidenceCitation[]
  deepDiveSections  DeepDiveSection[]

  @@unique([analysisRunId, sectionType])
  @@map("analysis_sections")
}

model PaperChunk {
  id             String                       @id @default(uuid()) @db.Uuid
  paperId        String                       @map("paper_id") @db.Uuid
  paperFileId    String                       @map("paper_file_id") @db.Uuid
  section        String?                      @db.VarChar(120)
  content        String                       @db.Text
  pageNumber     Int?                         @map("page_number")
  chunkIndex     Int                          @map("chunk_index")
  embedding      Unsupported("vector(1536)")?
  embeddingModel String?                      @map("embedding_model") @db.VarChar(128)
  metadata       Json?

  paper             Paper              @relation(fields: [paperId], references: [id], onDelete: Cascade)
  paperFile         PaperFile          @relation(fields: [paperFileId, paperId], references: [id, paperId], onDelete: Cascade)
  evidenceCitations EvidenceCitation[]

  @@unique([paperFileId, chunkIndex])
  @@index([paperId, embeddingModel])
  @@map("paper_chunks")
}

model EvidenceCitation {
  id                 String             @id @default(uuid()) @db.Uuid
  analysisSectionId  String             @map("analysis_section_id") @db.Uuid
  paperId            String             @map("paper_id") @db.Uuid
  paperChunkId       String?            @map("paper_chunk_id") @db.Uuid
  pageNumber         Int?               @map("page_number")
  quote              String             @db.Text
  claim              String             @db.Text
  verificationStatus VerificationStatus @default(PENDING) @map("verification_status")
  createdAt          DateTime           @default(now()) @map("created_at") @db.Timestamptz

  analysisSection AnalysisSection @relation(fields: [analysisSectionId], references: [id], onDelete: Cascade)
  paper           Paper           @relation(fields: [paperId], references: [id], onDelete: Cascade)
  paperChunk      PaperChunk?     @relation(fields: [paperChunkId], references: [id], onDelete: SetNull)

  @@index([analysisSectionId])
  @@index([paperId])
  @@index([verificationStatus])
  @@map("evidence_citations")
}

model AnalysisQuestion {
  id                   String   @id @default(uuid()) @db.Uuid
  analysisRunId        String   @map("analysis_run_id") @db.Uuid
  paperId              String   @map("paper_id") @db.Uuid
  userId               String   @map("user_id") @db.Uuid
  question             String   @db.Text
  answer               String   @db.Text
  citations            Json
  insufficientEvidence Boolean  @default(false) @map("insufficient_evidence")
  modelProvider        String   @map("model_provider") @db.VarChar(64)
  modelName            String   @map("model_name") @db.VarChar(128)
  promptVersion        String   @map("prompt_version") @db.VarChar(32)
  createdAt            DateTime @default(now()) @map("created_at") @db.Timestamptz

  analysisRun AnalysisRun @relation(fields: [analysisRunId], references: [id], onDelete: Cascade)
  paper       Paper       @relation(fields: [paperId], references: [id], onDelete: Cascade)
  user        User        @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([analysisRunId, createdAt])
  @@index([userId, createdAt])
  @@map("analysis_questions")
}

// ==========================================
// 5. EDITORIAL PUBLISHING & AUDIT
// ==========================================

model DeepDive {
  id                  String        @id @default(uuid()) @db.Uuid
  paperId             String        @map("paper_id") @db.Uuid
  slug                String        @unique @db.VarChar(200)
  defaultLanguage     LanguageCode  @default(id) @map("default_language")
  status              ContentStatus @default(DRAFT)
  coverImage          String?       @map("cover_image") @db.Text
  isFeatured          Boolean       @default(false) @map("is_featured")
  authorId            String        @map("author_id") @db.Uuid
  reviewerId          String?       @map("reviewer_id") @db.Uuid
  sourceAnalysisRunId String?       @map("source_analysis_run_id") @db.Uuid
  publishedAt         DateTime?     @map("published_at") @db.Timestamptz
  createdAt           DateTime      @default(now()) @map("created_at") @db.Timestamptz
  updatedAt           DateTime      @updatedAt @map("updated_at") @db.Timestamptz

  paper             Paper                 @relation(fields: [paperId], references: [id], onDelete: Restrict)
  author            User                  @relation("DeepDiveAuthor", fields: [authorId], references: [id], onDelete: Restrict)
  reviewer          User?                 @relation("DeepDiveReviewer", fields: [reviewerId], references: [id], onDelete: SetNull)
  sourceAnalysisRun AnalysisRun?          @relation(fields: [sourceAnalysisRunId], references: [id], onDelete: SetNull)
  translations      DeepDiveTranslation[]
  reviews           EditorialReview[]
  notes             Note[]
  bookmarks         Bookmark[]
  readingHistory    ReadingHistory[]

  @@index([status, publishedAt])
  @@index([paperId])
  @@index([isFeatured, status])
  @@map("deep_dives")
}

model DeepDiveTranslation {
  id             String       @id @default(uuid()) @db.Uuid
  deepDiveId     String       @map("deep_dive_id") @db.Uuid
  language       LanguageCode
  title          String       @db.VarChar(300)
  subtitle       String?      @db.VarChar(500)
  summary        String?      @db.Text
  readingTime    Int?         @map("reading_time")
  seoTitle       String?      @map("seo_title") @db.VarChar(160)
  seoDescription String?      @map("seo_description") @db.VarChar(320)
  createdAt      DateTime     @default(now()) @map("created_at") @db.Timestamptz
  updatedAt      DateTime     @updatedAt @map("updated_at") @db.Timestamptz

  deepDive DeepDive          @relation(fields: [deepDiveId], references: [id], onDelete: Cascade)
  sections DeepDiveSection[]

  @@unique([deepDiveId, language])
  @@map("deep_dive_translations")
}

model DeepDiveSection {
  id                String              @id @default(uuid()) @db.Uuid
  translationId     String              @map("translation_id") @db.Uuid
  sectionType       DeepDiveSectionType @map("section_type")
  orderIndex        Int                 @map("order_index")
  title             String?             @db.VarChar(255)
  simpleContent     Json                @map("simple_content")
  detailedContent   Json                @map("detailed_content")
  academicContent   Json                @map("academic_content")
  analysisSectionId String?             @map("analysis_section_id") @db.Uuid
  createdAt         DateTime            @default(now()) @map("created_at") @db.Timestamptz
  updatedAt         DateTime            @updatedAt @map("updated_at") @db.Timestamptz

  translation     DeepDiveTranslation @relation(fields: [translationId], references: [id], onDelete: Cascade)
  analysisSection AnalysisSection?    @relation(fields: [analysisSectionId], references: [id], onDelete: SetNull)

  @@index([translationId, orderIndex])
  @@map("deep_dive_sections")
}

model EditorialReview {
  id         String        @id @default(uuid()) @db.Uuid
  deepDiveId String        @map("deep_dive_id") @db.Uuid
  reviewerId String        @map("reviewer_id") @db.Uuid
  fromStatus ContentStatus @map("from_status")
  toStatus   ContentStatus @map("to_status")
  comments   String        @db.Text
  createdAt  DateTime      @default(now()) @map("created_at") @db.Timestamptz

  deepDive DeepDive @relation(fields: [deepDiveId], references: [id], onDelete: Cascade)
  reviewer User     @relation(fields: [reviewerId], references: [id], onDelete: Restrict)

  @@index([deepDiveId, createdAt])
  @@map("editorial_reviews")
}

model AuditLog {
  id          String   @id @default(uuid()) @db.Uuid
  actorUserId String?  @map("actor_user_id") @db.Uuid
  action      String   @db.VarChar(120)
  entityType  String   @map("entity_type") @db.VarChar(80)
  entityId    String   @map("entity_id") @db.VarChar(120)
  beforeState Json?    @map("before_state")
  afterState  Json?    @map("after_state")
  requestId   String?  @map("request_id") @db.Uuid
  createdAt   DateTime @default(now()) @map("created_at") @db.Timestamptz

  actorUser User? @relation(fields: [actorUserId], references: [id], onDelete: SetNull)

  @@index([entityType, entityId, createdAt])
  @@index([actorUserId, createdAt])
  @@map("audit_logs")
}

// ==========================================
// 6. USER WORKSPACE
// ==========================================

model Collection {
  id          String               @id @default(uuid()) @db.Uuid
  userId      String               @map("user_id") @db.Uuid
  name        String               @db.VarChar(150)
  description String?              @db.Text
  visibility  CollectionVisibility @default(PRIVATE)
  createdAt   DateTime             @default(now()) @map("created_at") @db.Timestamptz
  updatedAt   DateTime             @updatedAt @map("updated_at") @db.Timestamptz

  user  User             @relation(fields: [userId], references: [id], onDelete: Cascade)
  items CollectionItem[]

  @@index([userId])
  @@map("collections")
}

model CollectionItem {
  id           String   @id @default(uuid()) @db.Uuid
  collectionId String   @map("collection_id") @db.Uuid
  paperId      String   @map("paper_id") @db.Uuid
  addedAt      DateTime @default(now()) @map("added_at") @db.Timestamptz

  collection Collection @relation(fields: [collectionId], references: [id], onDelete: Cascade)
  paper      Paper      @relation(fields: [paperId], references: [id], onDelete: Cascade)

  @@unique([collectionId, paperId])
  @@map("collection_items")
}

model Note {
  id         String   @id @default(uuid()) @db.Uuid
  userId     String   @map("user_id") @db.Uuid
  paperId    String?  @map("paper_id") @db.Uuid
  deepDiveId String?  @map("deep_dive_id") @db.Uuid
  content    String   @db.Text
  createdAt  DateTime @default(now()) @map("created_at") @db.Timestamptz
  updatedAt  DateTime @updatedAt @map("updated_at") @db.Timestamptz

  user     User      @relation(fields: [userId], references: [id], onDelete: Cascade)
  paper    Paper?    @relation(fields: [paperId], references: [id], onDelete: Cascade)
  deepDive DeepDive? @relation(fields: [deepDiveId], references: [id], onDelete: Cascade)

  @@index([userId, createdAt])
  @@index([userId, paperId])
  @@index([userId, deepDiveId])
  @@map("notes")
}

model Bookmark {
  id         String   @id @default(uuid()) @db.Uuid
  userId     String   @map("user_id") @db.Uuid
  paperId    String?  @map("paper_id") @db.Uuid
  deepDiveId String?  @map("deep_dive_id") @db.Uuid
  createdAt  DateTime @default(now()) @map("created_at") @db.Timestamptz

  user     User      @relation(fields: [userId], references: [id], onDelete: Cascade)
  paper    Paper?    @relation(fields: [paperId], references: [id], onDelete: Cascade)
  deepDive DeepDive? @relation(fields: [deepDiveId], references: [id], onDelete: Cascade)

  @@index([userId, createdAt])
  @@map("bookmarks")
}

model ReadingHistory {
  id         String   @id @default(uuid()) @db.Uuid
  userId     String   @map("user_id") @db.Uuid
  paperId    String?  @map("paper_id") @db.Uuid
  deepDiveId String?  @map("deep_dive_id") @db.Uuid
  lastReadAt DateTime @default(now()) @map("last_read_at") @db.Timestamptz

  user     User      @relation(fields: [userId], references: [id], onDelete: Cascade)
  paper    Paper?    @relation(fields: [paperId], references: [id], onDelete: Cascade)
  deepDive DeepDive? @relation(fields: [deepDiveId], references: [id], onDelete: Cascade)

  @@index([userId, lastReadAt])
  @@map("reading_history")
}
```

### 5.1 Raw SQL Constraints, Indexes & Integrity Trigger (Initial Migration)

```sql
-- 1. Ekstensi pgvector & HNSW index untuk semantic retrieval
CREATE EXTENSION IF NOT EXISTS vector;

CREATE INDEX IF NOT EXISTS paper_chunks_embedding_hnsw_idx
  ON paper_chunks
  USING hnsw (embedding vector_cosine_ops)
  WHERE embedding IS NOT NULL;

-- 2. Full-text search index untuk fallback pencarian lokal cepat
CREATE INDEX IF NOT EXISTS papers_fts_gin_idx
  ON papers
  USING gin (to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(abstract, '')));

-- 3. Pencegahan self-relation antar paper yang sama
ALTER TABLE paper_relations
  ADD CONSTRAINT chk_paper_relations_no_self
  CHECK (source_paper_id <> target_paper_id);

-- 4. Konsistensi mode COMPARISON vs single-paper pada analysis_runs & order_index 1..3
ALTER TABLE analysis_runs
  ADD CONSTRAINT chk_analysis_runs_comparison_paper
  CHECK (
    (analysis_type = 'COMPARISON' AND paper_id IS NULL)
    OR
    (analysis_type <> 'COMPARISON' AND paper_id IS NOT NULL)
  );

ALTER TABLE analysis_run_papers
  ADD CONSTRAINT chk_analysis_run_papers_order
  CHECK (order_index BETWEEN 1 AND 3);

-- 5. XOR constraints pada workspace items
ALTER TABLE notes
  ADD CONSTRAINT chk_notes_single_target
  CHECK ((paper_id IS NOT NULL AND deep_dive_id IS NULL) OR (paper_id IS NULL AND deep_dive_id IS NOT NULL));

ALTER TABLE bookmarks
  ADD CONSTRAINT chk_bookmarks_single_target
  CHECK ((paper_id IS NOT NULL AND deep_dive_id IS NULL) OR (paper_id IS NULL AND deep_dive_id IS NOT NULL));

ALTER TABLE reading_history
  ADD CONSTRAINT chk_reading_history_single_target
  CHECK ((paper_id IS NOT NULL AND deep_dive_id IS NULL) OR (paper_id IS NULL AND deep_dive_id IS NOT NULL));

-- 6. Partial unique indexes untuk mencegah duplikasi bookmark & reading history
CREATE UNIQUE INDEX IF NOT EXISTS bookmarks_user_paper_uidx
  ON bookmarks (user_id, paper_id) WHERE paper_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS bookmarks_user_deep_dive_uidx
  ON bookmarks (user_id, deep_dive_id) WHERE deep_dive_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS reading_history_user_paper_uidx
  ON reading_history (user_id, paper_id) WHERE paper_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS reading_history_user_deep_dive_uidx
  ON reading_history (user_id, deep_dive_id) WHERE deep_dive_id IS NOT NULL;

-- 7. Trigger integritas EvidenceCitation
CREATE OR REPLACE FUNCTION validate_evidence_citation_integrity()
RETURNS TRIGGER AS $$
DECLARE
  v_chunk_paper_id UUID;
  v_run_id UUID;
  v_analysis_type "AnalysisType";
  v_run_paper_id UUID;
BEGIN
  IF NEW.paper_chunk_id IS NOT NULL THEN
    SELECT paper_id INTO v_chunk_paper_id
    FROM paper_chunks
    WHERE id = NEW.paper_chunk_id;

    IF v_chunk_paper_id IS NULL OR v_chunk_paper_id <> NEW.paper_id THEN
      RAISE EXCEPTION 'EVIDENCE_CHUNK_PAPER_MISMATCH: chunk % does not belong to paper %',
        NEW.paper_chunk_id, NEW.paper_id
        USING ERRCODE = '23514';
    END IF;
  END IF;

  SELECT ar.id, ar.analysis_type, ar.paper_id
  INTO v_run_id, v_analysis_type, v_run_paper_id
  FROM analysis_sections asec
  JOIN analysis_runs ar ON ar.id = asec.analysis_run_id
  WHERE asec.id = NEW.analysis_section_id;

  IF v_run_id IS NULL THEN
    RAISE EXCEPTION 'EVIDENCE_SECTION_NOT_FOUND: analysis_section % not found',
      NEW.analysis_section_id
      USING ERRCODE = '23503';
  END IF;

  IF v_analysis_type = 'COMPARISON' THEN
    IF NOT EXISTS (
      SELECT 1
      FROM analysis_run_papers arp
      WHERE arp.analysis_run_id = v_run_id
        AND arp.paper_id = NEW.paper_id
    ) THEN
      RAISE EXCEPTION 'EVIDENCE_COMPARISON_PAPER_MISMATCH: paper % is not part of comparison run %',
        NEW.paper_id, v_run_id
        USING ERRCODE = '23514';
    END IF;
  ELSE
    IF v_run_paper_id IS NULL OR v_run_paper_id <> NEW.paper_id THEN
      RAISE EXCEPTION 'EVIDENCE_RUN_PAPER_MISMATCH: paper % does not match analysis run paper %',
        NEW.paper_id, v_run_paper_id
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_validate_evidence_citation_integrity
  BEFORE INSERT OR UPDATE OF analysis_section_id, paper_id, paper_chunk_id
  ON evidence_citations
  FOR EACH ROW
  EXECUTE FUNCTION validate_evidence_citation_integrity();
```

### 5.2 Raw SQL Queries yang Digunakan pada Transaksi Service

1. **Row Lock Level 1 (`papers` dalam urutan UUID menaik):**
   ```sql
   SELECT id
   FROM papers
   WHERE id = ANY($1::uuid[])
   ORDER BY id ASC
   FOR UPDATE;
   ```
2. **Pengecekan Exact Citation Reference di JSONB (`jsonb_path_exists()`):**
   ```sql
   SELECT EXISTS (
     SELECT 1
     FROM deep_dive_sections
     WHERE jsonb_path_exists(
       simple_content,
       '$.blocks[*] ? (@.type == "citation" && @.data.paperId == $pid)',
       jsonb_build_object('pid', $1::text)
     )
     OR jsonb_path_exists(
       detailed_content,
       '$.blocks[*] ? (@.type == "citation" && @.data.paperId == $pid)',
       jsonb_build_object('pid', $1::text)
     )
     OR jsonb_path_exists(
       academic_content,
       '$.blocks[*] ? (@.type == "citation" && @.data.paperId == $pid)',
       jsonb_build_object('pid', $1::text)
     )
   ) AS is_referenced;
   ```

---

## 6. Updated ERD (Mermaid)

### 6.1 Research Metadata, AI Analysis & Editorial Deep Dive

```mermaid
erDiagram
    USERS ||--o{ USER_ROLES : "assigned"
    ROLES ||--o{ USER_ROLES : "grants"
    USERS ||--o{ ACCOUNTS : "oauth"
    USERS ||--o{ SESSIONS : "holds"
    USERS ||--o{ AUDIT_LOGS : "triggers"

    PAPERS ||--o{ PAPER_EXTERNAL_IDS : "mapped_from"
    PAPERS ||--o{ PAPER_AUTHORS : "written_by"
    AUTHORS ||--o{ PAPER_AUTHORS : "authors"
    PAPERS ||--o{ PAPER_TOPICS : "tagged_with"
    TOPICS ||--o{ PAPER_TOPICS : "categorizes"
    TOPICS ||--o{ TOPICS : "parent_of"

    PAPERS ||--o{ PAPER_RELATIONS : "source"
    PAPERS ||--o{ PAPER_RELATIONS : "target"
    PAPERS ||--o{ PAPER_FILES : "stores"
    PAPER_FILES ||--o{ PAPER_CHUNKS : "composite_paper_fk"
    PAPERS ||--o{ PAPER_CHUNKS : "indexed_in"

    PAPERS ||--o{ ANALYSIS_RUNS : "single_target_cascade"
    USERS ||--o{ ANALYSIS_RUNS : "requests"
    ANALYSIS_RUNS ||--o{ ANALYSIS_RUN_PAPERS : "compares"
    PAPERS ||--o{ ANALYSIS_RUN_PAPERS : "included_restrict"
    ANALYSIS_RUNS ||--o{ ANALYSIS_SECTIONS : "produces"
    ANALYSIS_SECTIONS ||--o{ EVIDENCE_CITATIONS : "cites"
    PAPERS ||--o{ EVIDENCE_CITATIONS : "grounded_in"
    PAPER_CHUNKS ||--o{ EVIDENCE_CITATIONS : "links_chunk_set_null"
    ANALYSIS_RUNS ||--o{ ANALYSIS_QUESTIONS : "has_qa"

    PAPERS ||--o{ DEEP_DIVES : "subject_restrict"
    ANALYSIS_RUNS ||--o{ DEEP_DIVES : "bootstraps_set_null"
    USERS ||--o{ DEEP_DIVES : "authors"
    USERS ||--o{ DEEP_DIVES : "reviews"
    DEEP_DIVES ||--o{ DEEP_DIVE_TRANSLATIONS : "localized_in"
    DEEP_DIVE_TRANSLATIONS ||--o{ DEEP_DIVE_SECTIONS : "contains"
    ANALYSIS_SECTIONS ||--o{ DEEP_DIVE_SECTIONS : "copied_from_set_null"
    DEEP_DIVES ||--o{ EDITORIAL_REVIEWS : "reviewed_via"
```

### 6.2 Personal Workspace

```mermaid
erDiagram
    USERS ||--o{ COLLECTIONS : "owns"
    COLLECTIONS ||--o{ COLLECTION_ITEMS : "contains"
    PAPERS ||--o{ COLLECTION_ITEMS : "saved_in"

    USERS ||--o{ NOTES : "writes"
    PAPERS ||--o{ NOTES : "about_paper"
    DEEP_DIVES ||--o{ NOTES : "about_deep_dive"

    USERS ||--o{ BOOKMARKS : "saves"
    PAPERS ||--o{ BOOKMARKS : "bookmarks_paper"
    DEEP_DIVES ||--o{ BOOKMARKS : "bookmarks_deep_dive"

    USERS ||--o{ READING_HISTORY : "tracks"
    PAPERS ||--o{ READING_HISTORY : "read_paper"
    DEEP_DIVES ||--o{ READING_HISTORY : "read_deep_dive"
```

---

## 7. Alur Validasi Service, Global Lock Ordering & Penanganan Edge Cases

### 7.1 Global Lock Ordering Protocol (Anti-Deadlock)

Untuk menghilangkan race condition antara penghapusan `Paper` / `PaperFile` / `AnalysisRun` dan penulisan `citation` / `DeepDive` / `EvidenceCitation` tanpa menambah tabel baru, seluruh transaksi yang melibatkan lebih dari satu entitas inti wajib mengikuti hierarki penguncian satu arah berikut:

1. **Level 1 — `papers`:** `SELECT id FROM papers WHERE id = ANY($1::uuid[]) ORDER BY id ASC FOR UPDATE` (selalu diurutkan `id ASC` jika lebih dari 1 paper).
2. **Level 2 — `deep_dives`:** `SELECT id FROM deep_dives WHERE id = $1::uuid FOR UPDATE`.
3. **Level 3 — `deep_dive_translations`:** `SELECT id, updated_at FROM deep_dive_translations WHERE deep_dive_id = $1::uuid AND language = $2::"LanguageCode" FOR UPDATE`.

> **Jaminan Bebas Deadlock:** Karena tidak ada transaksi yang pernah mengambil lock Level 1 setelah memegang Level 2/3, dan penguncian multi-paper selalu urut `id ASC`, siklus tunggu (*lock cycle*) secara matematis tidak dapat terjadi. Under PostgreSQL `READ COMMITTED`, query pembacaan yang dijalankan setelah memperoleh lock Level 1 dijamin melihat snapshot terakhir yang sudah commit.

### 7.2 Transactional Flow: Create / Update `DeepDive` & Validasi AI Provenance

Di dalam `editorial.service.ts` (`POST /admin/deep-dives`, `PATCH /admin/deep-dives/:id`, `POST /admin/deep-dives/:id/generate`):
1. Buka `prisma.$transaction(async (tx) => { ... })`.
2. Kunci Level 1 `papers` (`[paperId]`) -> jika tidak ditemukan: `404 NOT_FOUND`.
3. Jika update, kunci Level 2 `deep_dives`.
4. Jika `sourceAnalysisRunId` diberikan:
   - Ambil `analysisRun` beserta `comparisonItems` (`analysis_run_papers`).
   - Terapkan **Rule 2A** (single-paper run: `analysisRun.paperId === deepDive.paperId`) dan **Rule 2B** (`COMPARISON` run: `deepDive.paperId` anggota `comparisonItems`) -> jika gagal: `422 PROVENANCE_INTEGRITY_ERROR`.
5. Jika update mengganti atau menghapus (`null`) `sourceAnalysisRunId`:
   - Cek apakah ada `deep_dive_sections` milik Deep Dive tersebut dengan `analysisSectionId IS NOT NULL`.
   - Jika ada dan `clearSectionProvenance !== true` -> tolak dengan `409 PROVENANCE_CONFLICT`.
   - Jika `clearSectionProvenance === true` -> set `analysisSectionId = NULL` pada section terkait di dalam transaksi yang sama.
6. Simpan perubahan dan tulis `audit_logs`.

### 7.3 Transactional Flow: Save / Reorder `DeepDiveSection` & Citations

Di dalam `editorial.service.ts` untuk `PUT /api/v1/admin/deep-dives/:id/translations/:language/sections`:
1. Validasi body dengan Zod (`expectedUpdatedAt`, `sections[]`, tiap depth divalidasi `ContentDocumentSchema` termasuk aturan `CitationBlockSchema` v1.1.2).
2. Ekstrak seluruh `paperId` dan `evidenceCitationId` dari semua blok `citation`, serta kumpulkan `deepDive.paperId` (dibaca non-locking lebih dulu atau dari parameter).
3. Di dalam `prisma.$transaction(async (tx) => { ... })`:
   - **Lock Level 1:** `SELECT id FROM papers WHERE id = ANY($allPaperIds::uuid[]) ORDER BY id ASC FOR UPDATE`. Verifikasi `returnedIds.length === uniquePaperIds.length`; jika ada paper yang tidak ditemukan (atau baru saja dihapus transaksi lain) -> `422 CITATION_INTEGRITY_ERROR`.
   - **Lock Level 2:** `SELECT id, paper_id, source_analysis_run_id FROM deep_dives WHERE id = $1::uuid FOR UPDATE`.
   - **Lock Level 3:** `SELECT id, updated_at FROM deep_dive_translations WHERE deep_dive_id = $1::uuid AND language = $2::"LanguageCode" FOR UPDATE`.
   - Cek `expectedUpdatedAt` -> jika tidak cocok: `409 CONFLICT`.
   - **Validasi Rule 2C (Provenance):** Untuk setiap section yang menyertakan `analysisSectionId`:
     - Pastikan `deepDive.sourceAnalysisRunId` **tidak `NULL`** -> jika `NULL`: `422 PROVENANCE_INTEGRITY_ERROR`.
     - Pastikan `analysisSection.analysisRunId === deepDive.sourceAnalysisRunId` -> jika berbeda: `422 PROVENANCE_INTEGRITY_ERROR`.
   - **Validasi Bukti Citation:** Untuk setiap blok `kind: "evidence"`, verifikasi `evidenceCitation` eksis dan `evidenceCitation.paperId === block.data.paperId`.
   - Verifikasi seluruh `section.id` yang diupdate milik `translationId` ini; normalisasi `orderIndex` menjadi `1..sections.length`; hitung ulang `readingTime` per bahasa (`detailedContent` / 200 WPM, min `1`); tulis `audit_logs`.

### 7.4 Transactional Flow: Safe Deletion (`Paper`, `PaperFile`, `AnalysisRun`, `PaperChunk`)

1. **Hapus `Paper` (`DELETE /api/v1/admin/papers/:id`):**
   - Di dalam `prisma.$transaction(async (tx) => { ... })`:
     - **Lock Level 1:** `SELECT id FROM papers WHERE id = $1::uuid FOR UPDATE`. Jika tidak ada -> `404`.
     - Cek relasi blocking: `deep_dives`, `analysis_run_papers`, dan query `jsonb_path_exists()` (Section 5.2) pada `deep_dive_sections`.
     - Jika ada referensi yang menghalangi -> lempar `409 PAPER_REFERENCED_IN_DEEP_DIVE` / `409 CONFLICT` dan rollback.
     - Ambil daftar `storageKey` dari `paper_files`, hapus row `papers`.
   - **Pasca-commit:** hapus object MinIO/S3 untuk setiap `storageKey`.
2. **Hapus `PaperFile`:**
   - Lock Level 1 `papers` (`WHERE id = $paperId FOR UPDATE`), ambil `storageKey`, hapus `paper_files` (`paper_chunks` cascade, `evidence_citations.paperChunkId` menjadi `NULL`), lalu hapus object MinIO/S3 pasca-commit.
3. **Hapus `AnalysisRun`:**
   - Lock Level 1 `papers` terkait (`ORDER BY id ASC FOR UPDATE`), lalu Lock Level 2 `deep_dives` yang memiliki `sourceAnalysisRunId = $runId` (`ORDER BY id ASC FOR UPDATE`), lalu hapus `analysis_runs` (`ON DELETE SET NULL` otomatis mengosongkan `sourceAnalysisRunId` dan `analysisSectionId` secara atomik).

### 7.5 Transactional Flow: Persist AI Analysis & `evidence_citations`

Di dalam `analysis.service.ts`:
1. Buka `prisma.$transaction(async (tx) => { ... })`.
2. **Lock Level 1:** Kunci seluruh `allowedPaperIds` di tabel `papers` (`ORDER BY id ASC FOR UPDATE`) sehingga tidak ada `paper` yang terhapus selama job menulis `evidence_citations`.
3. Validasi `ComparisonSectionMetadataSchema` pada mode `COMPARISON` dan verifikasi exact-match `(paperId, label)` terhadap `analysis_run_papers`.
4. Verifikasi seluruh `paperChunkId` milik `paperId` yang sah, lalu simpan `analysis_sections` dan `evidence_citations` (diperkuat trigger SQL `trg_validate_evidence_citation_integrity`).

### 7.6 Upsert `reading_history` & `bookmarks` dengan Partial Unique Index

Menggunakan parameterized `prisma.$executeRaw` dengan `ON CONFLICT (user_id, paper_id) WHERE paper_id IS NOT NULL DO UPDATE / DO NOTHING` (dan varian `deep_dive_id`).

### 7.7 Keamanan Rendering Markdown & KaTeX

- `react-markdown` **tanpa** `rehype-raw`, `allowedElements` terbatas (`p`, `strong`, `em`, `code`, `a`, `ul`, `ol`, `li`, `br`), dan validasi protokol URL (`http:`, `https:`, `mailto:`).
- KaTeX wajib memakai `{ displayMode, throwOnError: false, strict: "warn", trust: false, maxSize: 10, maxExpand: 1000 }`.

### 7.8 Konsistensi `readingTime` per Bahasa

Dihitung terpisah per `deep_dive_translations` (`id` dan `en`) dari total kata `detailedContent` seluruh section bahasa tersebut (`Math.max(1, Math.ceil(words / 200))`).

---

## 8. Updated API Design (Impacted Contracts Only)

Konvensi v1.0 (`/api/v1`, JSON envelope, error format, Auth.js session & RBAC, Redis rate limiting) **tetap tidak berubah**. Kontrak endpoint terdampak:

- **`GET /api/v1/deep-dives/:slug?lang=id|en`** -> Mengembalikan `deepDive`, `translation`, `sections[]`, `referencedPapers`, dan `referencedEvidence`.
- **`POST /api/v1/admin/deep-dives` & `PATCH /api/v1/admin/deep-dives/:id`** -> Memvalidasi provenance `sourceAnalysisRunId` (Rule 2A/2B) + opsi `clearSectionProvenance?: boolean`. Mengembalikan `422 PROVENANCE_INTEGRITY_ERROR` atau `409 PROVENANCE_CONFLICT`.
- **`PUT /api/v1/admin/deep-dives/:id/translations/:language/sections`** -> Memerlukan `expectedUpdatedAt`, mengunci `papers -> deep_dives -> deep_dive_translations`, memvalidasi Rule 2C + `CitationBlockSchema` + `evidenceCitation.paperId === paperId`. Mengembalikan `409 CONFLICT` atau `422 CITATION_INTEGRITY_ERROR` / `422 PROVENANCE_INTEGRITY_ERROR`.
- **`POST /api/v1/admin/deep-dives/:id/approve` & `/publish`** -> Menolak jika terdapat blok `kind: "evidence"` dengan status `PENDING`/`UNVERIFIED` (`422 UNVERIFIED_EVIDENCE_BLOCKED`) atau `REJECTED` (`422 REJECTED_EVIDENCE_BLOCKED`).
- **`PATCH /api/v1/admin/evidence-citations/:id/verify`** -> Mengubah `verificationStatus` (`VERIFIED` | `UNVERIFIED` | `REJECTED`) dan menulis `audit_logs` tanpa menyentuh `quote`/`claim`.
- **`DELETE /api/v1/admin/papers/:id`** -> Mengunci `papers` (`FOR UPDATE`), mengecek `deep_dives`, `analysis_run_papers`, dan `jsonb_path_exists()`. Mengembalikan `409 PAPER_REFERENCED_IN_DEEP_DIVE` jika masih terpakai.
- **`POST /api/v1/research/comparisons` & `GET /api/v1/research/comparisons/:id`** -> Dibatasi 2–3 paper unik; `GET` mengembalikan `papers` berlabel (`Paper A`/`B`/`C`), `sections[]` dengan `metadata: { perPaper, synthesis }`, dan `evidenceCitations` per `paperId`.

---

## 9. Updated Folder Structure & Future Considerations

Struktur folder v1.1 dipertahankan tanpa direktori baru tambahan (`src/lib/content/` dan `src/components/deep-dive/blocks/`). Daftar **Future Considerations** (multi-model embedding, visual Knowledge Graph, >3 paper comparison, CRDT editor, custom block plugin, Elasticsearch) tetap di luar scope MVP.

---

## 10. Mandatory Test Cases (Complete Audit Suite)

| # | Kategori | Skenario Test Wajib | Expected Result | Layer |
|---|---|---|---|---|
| 1 | **Citation Evidence** | Blok `citation` bertipe `kind: "evidence"` tanpa `evidenceCitationId` | Ditolak Zod `CitationBlockSchema` | Unit (`content-blocks`) |
| 2 | **Citation Evidence** | Blok `citation` bertipe `kind: "reference"` membawa `evidenceCitationId`, atau membawa metadata `title`/`doi` | Ditolak Zod `.strict()` / discriminated union | Unit (`content-blocks`) |
| 3 | **Citation Evidence** | Simpan section dengan blok `kind: "evidence"` yang `evidenceCitationId`-nya milik Paper B sementara `block.data.paperId` = Paper A | Ditolak transaksi (`422 CITATION_INTEGRITY_ERROR`) | Integration (`editorial.service`) |
| 4 | **Publication Policy** | `approve` / `publish` Deep Dive yang masih memuat blok `kind: "evidence"` berstatus `PENDING` atau `UNVERIFIED` | Ditolak (`422 UNVERIFIED_EVIDENCE_BLOCKED`) | Integration (`editorial.service`) |
| 5 | **Publication Policy** | `approve` / `publish` Deep Dive dengan blok `kind: "evidence"` berstatus `REJECTED` | Ditolak (`422 REJECTED_EVIDENCE_BLOCKED`); sukses bila seluruh evidence `VERIFIED` | Integration (`editorial.service`) |
| 6 | **AI Provenance** | Simpan `DeepDiveSection` dengan `analysisSectionId` yang berasal dari `AnalysisRun` berbeda dari `DeepDive.sourceAnalysisRunId` | Ditolak (`422 PROVENANCE_INTEGRITY_ERROR`) | Integration (`editorial.service`) |
| 7 | **AI Provenance** | Simpan `DeepDiveSection` dengan `analysisSectionId` terisi saat `DeepDive.sourceAnalysisRunId` = `NULL` | Ditolak (`422 PROVENANCE_INTEGRITY_ERROR`) | Integration (`editorial.service`) |
| 8 | **AI Provenance** | Buat/update `DeepDive` dengan `sourceAnalysisRunId` mode `COMPARISON` di mana `DeepDive.paperId` bukan anggota `AnalysisRunPaper` | Ditolak (`422 PROVENANCE_INTEGRITY_ERROR`) | Integration (`editorial.service`) |
| 9 | **AI Provenance** | Edit isi `DeepDiveSection` oleh editor | `analysis_sections` & `evidence_citations` asli tidak berubah | Integration (`editorial.service`) |
| 10 | **Evidence DB Integrity** | Insert `paper_chunks` dengan `paperId` != `paper_files.paperId` | Ditolak DB (composite FK) | Integration (DB) |
| 11 | **Evidence DB Integrity** | Insert `evidence_citations` dengan `paperChunkId` dari paper lain atau `paperId` di luar `AnalysisRun`/`AnalysisRunPaper` | Ditolak `evidence.service` & trigger SQL | Integration (DB & Service) |
| 12 | **Concurrency & Deletion** | Jalankan paralel `DELETE /admin/papers/:id` dan `PUT .../sections` yang menyitasi `paperId` yang sama pada 2 koneksi DB | Ter-serialisasi lewat lock `papers FOR UPDATE` tanpa deadlock: jika `PUT` menang dulu, `DELETE` gagal `409`; jika `DELETE` menang dulu, `PUT` gagal `422` (nol referensi rusak) | Integration (Concurrency DB) |
| 13 | **Concurrency & Deletion** | Hapus `Paper` yang tidak punya `DeepDive`, `AnalysisRunPaper`, maupun sitasi JSONB (termasuk yang pernah punya PDF/chunk/single `AnalysisRun` non-referenced) | Penghapusan `Paper` berhasil bersih + object S3 dihapus pasca-commit | Integration (`paper.service`) |
| 14 | **Concurrency & Deletion** | Hapus `PaperChunk` yang dirujuk `EvidenceCitation` | `paperChunkId` menjadi `NULL` tanpa error trigger, `quote` tetap utuh | Integration (DB) |
| 15 | **Compare Papers** | `POST /research/comparisons` dengan 1 paper, 4 paper, atau duplikat; atau `metadata.perPaper` tidak cocok dengan `analysis_run_papers` | Ditolak (`400 VALIDATION_ERROR` / transaksi gagal) | Unit / Integration |
| 16 | **Edge Cases** | Concurrent upsert `reading_history` & `bookmarks` untuk `(userId, paperId)` yang sama | 1 baris unik tanpa error duplicate key | Integration (DB) |
| 17 | **Edge Cases** | Reorder section dengan `expectedUpdatedAt` usang vs valid | Usang -> `409 CONFLICT`; valid -> `orderIndex` `1..n` | Integration (`editorial.service`) |
| 18 | **Edge Cases** | Render Markdown `<script>`/`javascript:` & KaTeX `\href{javascript:}` + hitung `readingTime` `id` vs `en` | XSS/KaTeX disanitasi (`trust: false`); `readingTime` per bahasa akurat (min `1`) | Unit |

---

## 11. Checklist Final Kesiapan Phase 1

- [ ] **1. Inisialisasi Proyek Knowvia (`d:/Website/knowvia`)**
  - Setup Next.js 15 App Router, React 19, TypeScript strict, Tailwind CSS v4, shadcn/ui, ESLint, Vitest, Playwright, `next-intl`, Pino.
  - Terapkan branding **Knowvia** (*A pathway to knowledge.*) pada layout, metadata, dan `messages/id.json` + `messages/en.json`.
- [ ] **2. Infrastruktur Lokal & Environment**
  - Buat `docker-compose.yml` (`pgvector/pgvector:pg16`, `redis:7-alpine`, `minio`, `minio-init`) dan `.env.example` + `src/config/env.ts` (Zod).
  - *Prasyarat operasional mesin:* Pasang/aktifkan Docker Desktop di Windows (atau isi kredensial Postgres `pgvector` / Redis / S3 eksternal di `.env`).
- [ ] **3. Database Schema v1.1.2 & Initial Migration**
  - Implementasikan `prisma/schema.prisma` (30 tabel, composite FK `PaperChunk` -> `PaperFile`, `AnalysisRun.paper Cascade`, `AnalysisRunPaper.paper Restrict`).
  - Sertakan seluruh raw SQL Section 5.1 pada `migration.sql` awal (`vector`, `HNSW`, `GIN`, `CHECK` constraints, partial unique indexes, dan trigger `validate_evidence_citation_integrity()`).
- [ ] **4. Content Engine (`src/lib/content/`) & Seed Data**
  - Implementasikan `content-blocks.schema.ts` (12 blok, `CitationBlockSchema` strict `reference` vs `evidence`, ID unik, `extractCitationRefs`), `content-blocks.mapper.ts`, `content-blocks.migrator.ts`, dan `calculateReadingTimeMinutes()`.
  - Implementasikan `prisma/seed.ts` dengan akun demo, topik bilingual, 3 sample papers, 2 published Deep Dives (`id` & `en`) memakai `ContentDocument v1` (memuat blok `citation` `reference` & `evidence` berstatus `VERIFIED`, `table`, `callout`, `math`, dan pengulangan `sectionType`).
- [ ] **5. Core Infrastructure, Locking Helpers & API Foundation**
  - Prisma singleton, `pgvector` repository, Redis + rate limiter, S3/MinIO adapter, BullMQ skeleton, `MockAIProvider`, `withApiHandler` + `GET /api/v1/health`.
  - Implementasikan helper lock global (`lockPapersInOrder`), `jsonb_path_exists()` citation check, dan upsert partial-index `reading_history` & `bookmarks`.
- [ ] **6. Auth.js v5 & RBAC**
  - Credentials (`crypto.scrypt`) + Google OAuth, `PrismaAdapter` + JWT strategy, DB RBAC re-check untuk `/api/v1/admin/*`, halaman `[locale]/login` & `[locale]/register`.
- [ ] **7. Public UI Foundation (Explore & Deep Dive Reader)**
  - Halaman `/[locale]` (Explore Knowvia) & `/[locale]/deep-dive/[slug]` dengan Depth Toggle (`Simple`/`Detailed`/`Academic`), `BlockRenderer` aman (Markdown allowlist + KaTeX `trust: false`), serta batch hydration `referencedPapers` & `referencedEvidence` (badge verified hanya untuk `VERIFIED`).
- [ ] **8. Verification Gate Phase 1**
  - `pnpm typecheck` & `pnpm lint` -> 0 errors.
  - `pnpm prisma migrate deploy` & `pnpm prisma db seed` -> sukses.
  - `GET /api/v1/health` -> `{ success: true, data: { db: "ok", redis: "ok" } }`.
  - `pnpm test` (termasuk seluruh test integritas & concurrency Section 10 yang relevan dengan Phase 1) -> 100% pass.

---

## 12. Keputusan Final Audit

### **VERDICT: READY FOR PHASE 1**

**Dasar Keputusan Teknis:**
1. Ketiga temuan integritas terakhir telah diselesaikan tanpa menambah tabel database, tanpa menambah tipe blok, dan tanpa mengubah arsitektur Modular Monolith:
   - `kind: "evidence"` kini wajib terhubung ke record `EvidenceCitation` dan hanya `VERIFIED` yang diizinkan lolos saat `approve`/`publish`.
   - Validasi AI provenance menjamin konsistensi antara `DeepDive`, `AnalysisRun` (`PAPER_ANALYSIS` maupun `COMPARISON`), `DeepDiveSection`, dan `AnalysisSection`.
   - Global Lock Ordering Protocol (`papers` -> `deep_dives` -> `deep_dive_translations`, `ORDER BY id ASC FOR UPDATE`) bersama `jsonb_path_exists()` menutup race condition antara penghapusan `Paper` dan penyimpanan `citation` tanpa deadlock.

**Batasan yang Masih Perlu Diuji Secara Empiris Saat Implementasi Berlangsung:**
1. **Prisma 6 Composite FK & Zero-Drift Check:** Memastikan `prisma migrate deploy` diikuti `prisma migrate status` terhadap `PaperFile @@unique([id, paperId])` dan composite relation `PaperChunk` tidak memunculkan schema drift pada PostgreSQL 16.
2. **Eksekusi Runtime Trigger PL/pgSQL:** Memverifikasi secara nyata di PostgreSQL 16 bahwa penamaan enum `"AnalysisType"` pada fungsi `validate_evidence_citation_integrity()` sesuai dengan identifier yang dibuat Prisma, dan `ON DELETE SET NULL` saat menghapus `PaperChunk` tidak terblokir trigger.
3. **Uji Konkurensi Nyata (2 Koneksi Paralel):** Menjalankan integration test paralel sungguhan untuk memastikan `DELETE Paper` vs `PUT .../sections` ter-serialisasi bersih tanpa deadlock, serta concurrent upsert `reading_history` dan `bookmarks` pada partial unique index berjalan bebas duplicate-key error.
4. **Kueri `jsonb_path_exists()` di PostgreSQL 16:** Menguji query `jsonb_path_exists` dengan variasi dokumen kosong (`blocks: []`), blok non-citation, dan multi-depth (`simple`/`detailed`/`academic`).
5. **Prasyarat Infrastruktur Mesin Lokal:** Karena `docker` dan `psql` belum terdeteksi di `PATH` mesin lokal Windows saat pengecekan awal, **Docker Desktop** harus diinstal/diaktifkan (atau `.env` diarahkan ke layanan Postgres `pgvector`, Redis, dan S3 eksternal) sebelum menjalankan langkah migrasi Phase 1.
