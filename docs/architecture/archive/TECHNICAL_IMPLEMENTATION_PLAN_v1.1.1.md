# TECHNICAL IMPLEMENTATION PLAN (v1.1.1 — Final Pre-Phase 1 Audit)
## Knowvia — A pathway to knowledge.

**Versi:** 1.1.1 (Final Pre-Phase 1 Technical Audit dari v1.1)  
**Tanggal:** 2026-12-14  
**Produk:** Knowvia — Research Discovery & Exploration Platform  
**Tagline:** *A pathway to knowledge.*  
**Status:** Audited — Final Pre-Phase 1 Blueprint  
**Target Direktori Proyek:** `d:/Website/research-platform`  
**Bahasa Produk:** Indonesian (`id`, default) & English (`en`)

---

## 1. Ringkasan Perubahan Audit & Change Log (`v1.1 → v1.1.1`)

Dokumen v1.1.1 ini merupakan hasil audit teknis final terhadap [TECHNICAL_IMPLEMENTATION_PLAN_v1.1.md](file:///d:/Website/research-platform/TECHNICAL_IMPLEMENTATION_PLAN_v1.1.md) sebelum eksekusi Phase 1 dan pembuatan migrasi database pertama. Seluruh keputusan arsitektur utama v1.1 (Modular Monolith, Next.js 15 App Router, PostgreSQL 16 + `pgvector`, Prisma 6, Redis 7 + BullMQ worker terpisah, MinIO, Auth.js v5, `next-intl`, Content Engine JSONB 12 blok, 30 tabel tanpa tabel tambahan) **dipertahankan penuh**.

Audit menemukan **7 celah integritas dan edge case implementasi** yang apabila tidak dikunci sebelum migrasi pertama akan memicu inkonsistensi relasi bukti ilmiah, bug runtime pada Prisma partial index, atau race condition pada reordering editorial. Seluruhnya telah diselesaikan pada dokumen ini tanpa menambah database, microservice, maupun tabel baru.

### Change Log (v1.1 → v1.1.1)

| Area | v1.1 | v1.1.1 | Reason |
|---|---|---|---|
| **Evidence Referential Integrity (`PaperChunk` ↔ `PaperFile`)** | `paper_chunks` memiliki FK terpisah ke `papers` dan `paper_files`, sehingga secara SQL masih memungkinkan `chunk.paperId != file.paperId` | Menambahkan `@@unique([id, paperId])` pada `PaperFile` dan composite FK `(paperFileId, paperId)` pada `PaperChunk` (`onDelete: Cascade`) | Menjamin secara keras di level database bahwa setiap chunk selalu milik paper yang sama dengan file PDF asalnya |
| **Evidence Integrity (`EvidenceCitation` ↔ `AnalysisRun`)** | Validasi silang antara `evidence_citations.paperId`, `paperChunkId`, dan `analysis_runs` / `analysis_run_papers` belum dikunci di SQL maupun alur transaksi spesifik | Mengubah `AnalysisRun.paper` menjadi `onDelete: Cascade`, `AnalysisRunPaper.paper` menjadi `onDelete: Restrict`, menambah `CHECK` constraint `chk_analysis_runs_comparison_paper` + `chk_analysis_run_papers_order`, serta menambah dual-layer check (`evidence.service.ts` + trigger `validate_evidence_citation_integrity()`) | Mencegah bukti berasal dari chunk paper lain, paper di luar daftar COMPARISON, atau run tunggal dengan `paperId = NULL` akibat penghapusan paper |
| **Citation Block pada `ContentDocument v1`** | Blok `citation` menyimpan `{ paperId, evidenceCitationId?, pageNumber?, quote?, label? }` tanpa pembeda eksplisit antara referensi bibliografi vs bukti klaim | Menambah field `kind: "reference" \| "evidence"` + `.strict()` pada blok `citation` (tetap 12 tipe blok), validasi write-time `evidenceCitation.paperId === paperId`, blokir publish jika status bukti `REJECTED`, serta batch hydration `referencedPapers` + `referencedEvidence` dengan fallback aman | Membedakan referensi paper umum dengan bukti klaim spesifik, menolak duplikasi metadata paper di JSONB, dan mencegah link bukti antar-paper yang salah |
| **AI Provenance & Deletion Matrix** | Menyebut `onDelete: SetNull` untuk `analysisSectionId` & `sourceAnalysisRunId`, tetapi belum mendefinisikan perilaku hapus `Paper`, `PaperFile`, `PaperChunk`, `EvidenceCitation`, & cleanup MinIO | Menambahkan **Deletion Behavior Matrix** lengkap, guard penghapusan paper jika masih disitasi di JSONB `deep_dive_sections`, cleanup file MinIO pasca-commit transaksi, dan endpoint khusus verifikasi bukti (`PATCH /admin/evidence-citations/:id/verify`) | Menjamin editor tidak dapat mengubah teks AI/bukti asli namun tetap aman saat sumber dihapus atau diverifikasi |
| **Compare Papers Attribution** | `ComparisonSectionMetadataSchema` baru memiliki `perPaper[].summary` + `synthesisPoints[]` | Memperjelas `perPaper[]` (`findings[]`, `keyMetrics[]`, `missingInfo[]`) terpisah dari `synthesis` (`agreements[]`, `differences[]`, `nonComparableFactors[]`) + validasi exact-match `(paperId, label)` terhadap `analysis_run_papers` dalam transaksi | Memastikan sintesis komparatif dan temuan masing-masing dari 2–3 paper tidak pernah tercampur |
| **Workspace Partial Index Upsert** | Mengandalkan partial unique index SQL pada `bookmarks` dan `reading_history`, sementara Prisma `.upsert()` tidak mendukung target partial index | Menetapkan implementasi `recordReadingHistory()` & `createBookmark()` menggunakan parameterized `prisma.$executeRaw` dengan `INSERT ... ON CONFLICT (...) WHERE ... DO UPDATE / DO NOTHING` | Menghindari runtime error Prisma/PostgreSQL dan mencegah race condition saat concurrent reads |
| **Editorial Reorder, Safe Render & `readingTime`** | Menyebut reorder transaksional dan render ringan secara umum | Mengunci mekanisme `SELECT ... FOR UPDATE` + `expectedUpdatedAt` (`409 CONFLICT`) + normalisasi `orderIndex` 1-based, allowlist `react-markdown` (tanpa `rehype-raw`) + KaTeX `trust: false`, serta formula `readingTime` deterministik per bahasa (200 WPM dari `detailedContent`) | Mencegah lost update saat dua editor menyunting bersamaan, menutup celah XSS/LaTeX injection, dan menjamin konsistensi `readingTime` `id` vs `en` |

---

## 2. Keputusan Teknis Final, Anti-Over-Engineering Guardrails & Matriks Format

### 2.1 Ringkasan Keputusan Teknis Final & Kesiapan Environment

| Aspek | Keputusan Final v1.1.1 |
|---|---|
| **Produk & Direktori** | **Knowvia** (*A pathway to knowledge.*) — `d:/Website/research-platform` |
| **Arsitektur** | Modular Monolith (1 codebase, batas domain ketat di `src/modules/*`) |
| **Frontend & UI** | Next.js 15 App Router, React 19, TypeScript strict, Tailwind CSS v4, shadcn/ui, Recharts, KaTeX |
| **Backend & Validasi** | Next.js Route Handlers (`/api/v1/*`) + Zod |
| **Database & Vector Search** | PostgreSQL 16 + ekstensi `pgvector` (dimensi tunggal `1536`), Prisma 6 (30 tabel tetap) |
| **Cache, Queue & Rate Limit** | Redis 7 + BullMQ (`ioredis`), worker dijalankan pada proses terpisah `src/jobs/worker.ts` |
| **Object Storage** | S3-compatible storage (lokal via MinIO; produksi via AWS S3 / Cloudflare R2) |
| **Autentikasi & Otorisasi** | Auth.js v5 (`PrismaAdapter`, JWT session + re-check RBAC DB untuk `/api/v1/admin/*`), Credentials (`crypto.scrypt`) + Google OAuth |
| **AI Provider Awal** | `AIProvider` interface + `MockAIProvider` deterministik untuk Phase 1–2 & automated test; provider LLM real diintegrasikan pada Phase 3 |
| **Content Engine** | PostgreSQL `JSONB` block-based (`ContentDocument v1`, 12 tipe blok) khusus untuk Deep Dive editorial |
| **i18n, Testing & Logging** | `next-intl` (`id` default, `en`), Vitest, Playwright, Pino structured JSON logging |

> **Status Environment Lokal:** Pada mesin development saat ini terdeteksi `Node v24.16.0`, `npm 11.17.0`, dan `pnpm` siap digunakan. Binary `docker` dan `psql` belum terdeteksi pada `PATH`, sehingga pemasangan/aktivasi **Docker Desktop** (atau penyediaan kredensial Postgres `pgvector` / Redis / S3 eksternal di `.env`) tetap menjadi prasyarat operasional sebelum menjalankan `docker compose up -d` dan `prisma migrate deploy`.

### 2.2 Batasan Anti-Over-Engineering (Non-Negotiable)

1. **No Microservices:** Seluruh domain dan BullMQ worker berada dalam satu repository `research-platform`.
2. **No Separate CMS:** Editorial workflow dan block editor ringan berjalan di Next.js + PostgreSQL `JSONB`.
3. **No Table-per-Block-Type:** Tidak ada tabel SQL terpisah untuk masing-masing tipe blok.
4. **No Second Search Database:** Pencarian lokal menggunakan PostgreSQL FTS (`GIN to_tsvector`); tidak menambah Elasticsearch/OpenSearch/Algolia.
5. **No Multi-Model Embedding Registry:** MVP hanya memakai satu kolom `vector(1536)` aktif.
6. **No Complex Editor Plugin System:** Render dan validasi hanya 12 tipe blok resmi pada `ContentDocument v1`.
7. **No Complex Comparison Engine:** Compare Papers MVP dibatasi **2–3 paper** dengan struktur section seragam + atribusi `perPaper[]`.
8. **No Layered AI Agent Orchestration:** Pipeline analisis berjalan deterministik per tahap BullMQ job.
9. **No Advanced Knowledge Graph in MVP:** Relasi `paper_relations` disiapkan di DB & API dasar; visualisasi graph interaktif masuk post-MVP.
10. **No Extra Tables:** Audit v1.1.1 diselesaikan dengan **30 tabel yang sama**, memakai composite FK, `CHECK` constraints, partial unique indexes, 1 trigger integritas SQL, dan validasi transaksi di service layer.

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
      "type": "paragraph",
      "data": {
        "text": "Penelitian sebelumnya menunjukkan bahwa keterpaparan dini meningkatkan literasi sains."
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
| 7 | `blockquote` | `{ text: string (1..2000), attribution?: string (1..300) }` | `<blockquote>` | Kutipan naratif umum; klaim terverifikasi paper memakai blok `citation` |
| 8 | `citation` | `{ kind: "reference" \| "evidence", paperId: uuid, evidenceCitationId?: uuid, pageNumber?: int >= 1, quote?: string (..1500), label?: string (..200) }` (`.strict()`) | Badge sitasi + popover sumber | Membedakan referensi paper umum (`reference`) vs bukti pendukung klaim (`evidence`); **dilarang** menyisipkan `title`, `authors`, `doi`, atau `journalName` ke JSONB (ditolak `.strict()`) |
| 9 | `callout` | `{ variant: "info" \| "warning" \| "limitation" \| "finding", title?: string, text: string (1..3000) }` | Alert card per `variant` | Konten `text` memakai `react-markdown` safe allowlist |
| 10 | `math` | `{ latex: string (1..1000), displayMode: boolean }` | **KaTeX** (`trust: false`) | Persamaan inline/block untuk metodologi & statistik |
| 11 | `list` | `{ style: "unordered" \| "ordered", items: string[] (1..50) }` | `<ul>` / `<ol>` | Tiap item dirender dengan safe inline Markdown |
| 12 | `divider` | `{}` | `<Separator />` | Pemisah visual antar gagasan dalam satu section |

### 3.3 Aturan Integritas Citation pada Content Engine

1. **Pembedaan Jelas `reference` vs `evidence` (`superRefine` di Zod):**
   - Jika `kind === "reference"`: `evidenceCitationId` harus tidak diisi (`undefined`); blok merujuk paper secara bibliografis (mis. penelitian terkait atau latar belakang).
   - Jika `kind === "evidence"`: blok berfungsi sebagai bukti pendukung klaim; wajib memiliki `evidenceCitationId` **atau** kombinasi `quote` + `pageNumber` bila editor menambahkan kutipan manual yang merujuk langsung ke `paperId`.
   - Karena objek `data` memakai `.strict()`, setiap upaya menyimpan metadata paper (`title`, `doi`, `authors`, `year`) ke dalam JSONB otomatis ditolak pada validasi Zod.
2. **Validasi Write-Time (`editorial.service.ts` dalam transaksi):**
   - Mengekstrak seluruh blok `citation` dari `simpleContent`, `detailedContent`, dan `academicContent`.
   - Memverifikasi seluruh `paperId` eksis di tabel `papers`. Jika ada yang tidak ditemukan -> `422 CITATION_INTEGRITY_ERROR`.
   - Untuk setiap blok yang menyertakan `evidenceCitationId`:
     - Memverifikasi row `evidence_citations` ada di database.
     - Memverifikasi **`evidenceCitation.paperId === block.data.paperId`**. Jika berbeda -> `422 CITATION_INTEGRITY_ERROR`.
     - Jika Deep Dive memiliki `sourceAnalysisRunId`, memastikan `evidenceCitation` tersebut sah (berasal dari `analysisRun` terkait atau dari paper yang dirujuk).
3. **Validasi Publish-Time (`POST /admin/deep-dives/:id/approve` & `/publish`):**
   - Menolak publikasi apabila artikel masih mereferensikan `evidenceCitationId` yang berstatus **`REJECTED`**, atau apabila terjemahan yang akan dipublikasikan tidak memiliki section minimal.
4. **Read-Time Batch Hydration & Fallback (`GET /api/v1/deep-dives/:slug`):**
   - Helper `extractCitationRefs(sections)` mengumpulkan semua `paperId` unik dan `evidenceCitationId` unik.
   - Service mengambil keduanya dalam **2 batch query** (`papers.findMany` + `evidenceCitations.findMany`) dan mengembalikan `referencedPapers` serta `referencedEvidence`.
   - Jika suatu `evidenceCitationId` sebelumnya dihapus oleh pemilik AI run sehingga tidak ditemukan di `referencedEvidence`, UI tetap merender badge referensi paper memakai `referencedPapers[paperId]` dan menampilkan keterangan fallback (`"Bukti sumber telah dihapus"` / `"Source evidence unavailable"`) dari `quote`/`pageNumber` yang ada, tanpa crash.
5. **ID Blok Stabil & Evolusi Versi:**
   - Setiap blok wajib memiliki `id` unik (`^[a-zA-Z0-9_-]{4,64}$`) di dalam satu `ContentDocument`.
   - `version: 1` wajib ada; `migrateContentDocument()` menangani upgrade format di masa depan secara deterministik.

---

## 4. Updated Database Design & Integrity Architecture

Desain database mempertahankan **6 domain utama** dan **30 tabel** (nol tabel tambahan dibanding v1.1).

### 4.1 Desain Deep Dive (3 Tabel Inti)

```text
deep_dives (metadata artikel utama, slug, status editorial, paperId subjek, sourceAnalysisRunId?)
   └── 1:N ──> deep_dive_translations (per bahasa: 'id' | 'en', title, subtitle, summary, readingTime, SEO)
                  └── 1:N ──> deep_dive_sections (sectionType, orderIndex, title?, simpleContent JSONB, detailedContent JSONB, academicContent JSONB, analysisSectionId?)
```

- `deep_dive_sections` mereferensikan `deep_dive_translations.id` (`onDelete: Cascade`), sehingga bahasa `id` dan `en` dikelola terpisah penuh.
- `sectionType` **tidak unik** per translation sehingga tipe section yang sama dapat muncul berulang (mis. 2 section `FINDINGS`).
- Index `[translationId, orderIndex]` bersifat non-unik agar reordering transaksional berjalan aman.
- `readingTime` berada pada `deep_dive_translations` karena panjang kata Bahasa Indonesia dan Bahasa Inggris berbeda.

### 4.2 Evidence Referential Integrity (`papers` ↔ `paper_files` ↔ `paper_chunks` ↔ `analysis_runs` ↔ `evidence_citations`)

Untuk menutup seluruh celah hubungan bukti yang salah tanpa menambah tabel baru, diterapkan penguncian berlapis (Database Constraints + Trigger + Service Transaction):

1. **Penguncian `PaperChunk` ↔ `PaperFile` ↔ `Paper`:**
   - Pada `PaperFile`, ditambahkan `@@unique([id, paperId])`.
   - Pada `PaperChunk`, relasi ke `PaperFile` menggunakan **composite foreign key**: `(paperFileId, paperId) -> paper_files(id, paperId)` (`onDelete: Cascade`).
   - **Hasil:** Database secara fisik menolak `INSERT`/`UPDATE` pada `paper_chunks` apabila `paperId` chunk berbeda dengan `paperId` file PDF-nya.
2. **Penguncian `AnalysisRun` ↔ `Paper` & `AnalysisRunPaper`:**
   - Relasi tunggal `AnalysisRun.paper` diubah dari `SetNull` menjadi **`onDelete: Cascade`** agar penghapusan paper tidak meninggalkan `PAPER_ANALYSIS` yatim dengan `paperId = NULL`.
   - Relasi `AnalysisRunPaper.paper` diubah dari `Cascade` menjadi **`onDelete: Restrict`** agar paper yang sedang menjadi bagian `COMPARISON` tidak bisa dihapus secara diam-diam dan menurunkan jumlah paper comparison menjadi `< 2`.
   - Ditambahkan raw SQL `CHECK` constraint `chk_analysis_runs_comparison_paper`:
     - Jika `analysis_type = 'COMPARISON'` -> `paper_id IS NULL`
     - Jika `analysis_type <> 'COMPARISON'` -> `paper_id IS NOT NULL`
   - Ditambahkan raw SQL `CHECK` constraint `chk_analysis_run_papers_order`: `order_index BETWEEN 1 AND 3`.
3. **Penguncian `EvidenceCitation` (Dual-Layer: Service + SQL Trigger):**
   - `evidence_citations` memiliki `analysisSectionId`, `paperId`, dan opsional `paperChunkId`.
   - **Layer 1 (Service/Worker Transaction):** `evidence.service.ts` memvalidasi sebelum `createMany`:
     - Jika `paperChunkId` terisi -> `chunk.paperId === citation.paperId`.
     - Jika `analysisRun.analysisType === 'COMPARISON'` -> `citation.paperId` harus ada dalam `analysis_run_papers` milik `analysisRunId` tersebut.
     - Jika bukan `COMPARISON` -> `citation.paperId === analysisRun.paperId`.
   - **Layer 2 (Database Trigger `validate_evidence_citation_integrity()`):** Trigger `BEFORE INSERT OR UPDATE` di PostgreSQL memverifikasi dua aturan di atas pada level SQL sehingga bug di script/worker/seed sekali pun tidak pernah bisa menulis bukti silang-paper ke database. Jika `NEW.paper_chunk_id IS NULL` (termasuk akibat `ON DELETE SET NULL` saat chunk dihapus), pengecekan chunk dilewati sehingga penghapusan chunk tetap berjalan aman.

### 4.3 Compare Papers Validation (2–3 Paper MVP)

1. **Aturan Jumlah & Keunikan:** `POST /api/v1/research/comparisons` memvalidasi via Zod: `paperIds` adalah array `UUID` berjumlah **2 atau 3**, seluruhnya unik (tidak ada duplikat), dan seluruh `paperId` eksis di tabel `papers`.
2. **Pemisahan Atribusi di `analysis_sections.metadata`:**
   Pada mode `COMPARISON`, worker AI wajib mengisi `metadata` dengan struktur tervalidasi Zod berikut sebelum disimpan ke `analysis_sections`:
   ```typescript
   export const ComparisonSectionMetadataSchema = z.object({
     perPaper: z.array(z.object({
       paperId: z.string().uuid(),
       label: z.enum(["Paper A", "Paper B", "Paper C"]),
       findings: z.array(z.string().min(1)).min(1),
       keyMetrics: z.array(z.string()).default([]),
       missingInfo: z.array(z.string()).default([]),
     })).min(2).max(3),
     synthesis: z.object({
       agreements: z.array(z.string()).default([]),
       differences: z.array(z.string()).default([]),
       nonComparableFactors: z.array(z.string()).default([]),
     }),
   });
   ```
   `analysis.service.ts` memverifikasi di dalam transaksi bahwa setiap entri `(paperId, label)` pada `metadata.perPaper` cocok persis 1-ke-1 dengan daftar `analysis_run_papers` milik run tersebut. Dengan demikian, temuan individual tiap paper dan sintesis gabungan selalu terpisah secara struktural.

### 4.4 AI Provenance, Editorial Immutability & Deletion Behavior Matrix

- **Prinsip Imutabilitas AI:** Endpoint editorial (`/api/v1/admin/deep-dives/*`) hanya boleh menulis ke `deep_dives`, `deep_dive_translations`, `deep_dive_sections`, `editorial_reviews`, dan `audit_logs`. Editor **tidak dapat** mengubah teks `analysis_sections` maupun `quote`/`claim` milik `evidence_citations`. Editor hanya boleh mengubah `verificationStatus` (`PENDING` -> `VERIFIED` / `UNVERIFIED` / `REJECTED`) melalui endpoint khusus `PATCH /api/v1/admin/evidence-citations/:id/verify` yang tercatat di `audit_logs`.
- **Perilaku Penghapusan Resource:**

| Entitas Dihapus | Aturan Database & Service Guard | Efek ke AI Provenance & Editorial Deep Dive |
|---|---|---|
| **`Paper`** | **Diblokir (`409 CONFLICT`)** bila menjadi subjek `DeepDive` (`onDelete: Restrict`), bila termasuk dalam `AnalysisRunPaper` (`onDelete: Restrict`), atau bila masih disitasi di JSONB `deep_dive_sections` (cek via `paper.service.ts` sebelum hapus). Jika bebas dari ketiganya, hapus di DB lalu hapus file S3 terkait pasca-commit. | Tidak ada Deep Dive atau perbandingan aktif yang kehilangan paper rujukannya. |
| **`PaperFile` (PDF)** | `PaperChunk` cascade terhapus (`onDelete: Cascade`); `EvidenceCitation.paperChunkId` berubah menjadi `NULL` (`onDelete: SetNull`), sementara `quote`, `claim`, `pageNumber`, dan `paperId` bukti tetap utuh. Object S3/MinIO dihapus **pasca-commit transaksi**. | Catatan sitasi & Deep Dive tetap utuh dan tidak rusak. |
| **`PaperChunk`** | Terhapus dari `paper_chunks`; `EvidenceCitation.paperChunkId` menjadi `NULL` (`onDelete: SetNull`), trigger integritas mengizinkan `NULL`. | Klaim bukti tetap mempertahankan `quote` & `pageNumber` historis. |
| **`AnalysisRun`** | `AnalysisSection`, `AnalysisRunPaper`, `AnalysisQuestion`, dan `EvidenceCitation` ikut terhapus (`onDelete: Cascade`). Pada `DeepDive`: `sourceAnalysisRunId` menjadi `NULL` (`onDelete: SetNull`). Pada `DeepDiveSection`: `analysisSectionId` menjadi `NULL` (`onDelete: SetNull`). | Konten artikel Deep Dive (`JSONB`) dan blok `citation` (`paperId`, `quote`, `pageNumber`) **tetap utuh**. |
| **`AnalysisSection`** | `EvidenceCitation` milik section tersebut ikut terhapus (`onDelete: Cascade`); `DeepDiveSection.analysisSectionId` menjadi `NULL` (`onDelete: SetNull`). | Konten JSONB Deep Dive tetap utuh. |
| **`EvidenceCitation`** | Hanya dapat dihapus saat parent `AnalysisRun`/`AnalysisSection` dihapus oleh pemiliknya (`userId === session.user.id`). Blok `citation` di `DeepDiveSection` yang sempat menyimpan `evidenceCitationId` tersebut ditangani gracefully pada saat read (fallback ke `referencedPapers[paperId]` + `quote`/`pageNumber` yang tersimpan di blok). | Halaman Deep Dive tetap dapat dibuka tanpa error 500. |

### 4.5 Kebijakan Konfigurasi Embedding (`pgvector`)

1. **Dimensi Tunggal Aktif:** `paper_chunks.embedding` menggunakan `Unsupported("vector(1536)")?` dengan index `HNSW (embedding vector_cosine_ops)` (`WHERE embedding IS NOT NULL`).
2. **Tracking Model Aktif:** Kolom `embeddingModel String?` memastikan query `<=>` hanya membandingkan vektor dari model yang sama (`WHERE embedding_model = $activeModel`).
3. **Kebijakan Perubahan Dimensi:** Perubahan dimensi selain `1536` pasca-MVP wajib melalui migrasi SQL (drop HNSW index -> ubah tipe kolom `vector(<NEW_DIM>)` atau gunakan shadow column) dan menjalankan ulang job `embedding-generation`.
4. **Disclaimer `MockAIProvider.embed()`:** Hanya untuk verifikasi pipeline DB/`pgvector` & automated test, **bukan** semantic search produksi.

### 4.6 Bilingual Topics, Canonical DOI & Workspace Integrity

- `topics` menggunakan kolom simetris `nameId`, `nameEn`, `descriptionId?`, `descriptionEn?`.
- `notes`, `bookmarks`, dan `reading_history` menerapkan aturan **XOR** (`paperId` atau `deepDiveId`, tidak boleh keduanya atau kosong) + partial unique index untuk `bookmarks` dan `reading_history`.
- `papers.doi` dinormalisasi ke lowercase canonical; `papers.isCurated = true` melindungi metadata editorial dari overwrite sinkronisasi provider.

---

## 5. Updated Prisma Schema Blueprint

Berikut blueprint `prisma/schema.prisma` lengkap untuk **Knowvia v1.1.1** (30 model, Prisma 6 + PostgreSQL 16 + `pgvector`):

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

  // Composite unique untuk menegakkan kesamaan paper_id pada PaperChunk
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

  // Cascade saat paper dihapus agar run tunggal tidak menjadi yatim dengan paperId = NULL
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
  // Restrict agar perbandingan 2-3 paper tidak terdegradasi menjadi 1 paper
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
  // Composite FK menjamin paperChunk.paperId === paperFile.paperId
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

Seluruh SQL di bawah ini disertakan pada file migrasi awal Prisma (`prisma/migrations/0001_init/migration.sql`):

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

-- 5. XOR constraints pada workspace items (tepat satu target: paper_id ATAU deep_dive_id)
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

-- 7. Trigger integritas EvidenceCitation:
--    (a) Jika paper_chunk_id terisi, chunk harus milik paper_id yang sama
--    (b) paper_id bukti harus cocok dengan paper tunggal analysis_runs atau daftar analysis_run_papers (COMPARISON)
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

## 7. Alur Validasi Service & Penanganan Edge Cases

### 7.1 Transactional Flow: Menyimpan Hasil AI & `evidence_citations`

Di dalam `analysis.service.ts` (dipanggil oleh `paper-analysis.job.ts` di worker BullMQ):
1. Buka `prisma.$transaction(async (tx) => { ... })`.
2. Ambil `analysisRun` beserta `comparisonItems` (`analysis_run_papers`) dan bangun `allowedPaperIds: Set<string>` (`new Set([run.paperId])` atau `new Set(run.comparisonItems.map(i => i.paperId))`).
3. Jika mode `COMPARISON`, validasi setiap `section.metadata` dengan `ComparisonSectionMetadataSchema` dan pastikan setiap `perPaper` memiliki `(paperId, label)` yang tepat sama dengan `analysis_run_papers`.
4. Kumpulkan seluruh `paperChunkId` yang direferensikan oleh AI citations, lakukan 1 query `tx.paperChunk.findMany({ where: { id: { in: chunkIds } }, select: { id: true, paperId: true } })`.
5. Untuk setiap kandidat citation:
   - Verifikasi `allowedPaperIds.has(citation.paperId)`. Jika tidak -> lempar `AppError("EVIDENCE_INTEGRITY_ERROR", 422)`.
   - Jika `citation.paperChunkId` ada, verifikasi `chunkMap.get(citation.paperChunkId) === citation.paperId`. Jika tidak cocok -> tolak `citation.paperChunkId` (atau gagalkan run jika tidak valid, sesuai strictness QA).
6. Simpan `analysis_sections` dan `evidence_citations` (yang juga dilindungi trigger SQL `trg_validate_evidence_citation_integrity`).

### 7.2 Transactional Flow: Save & Reorder Section Editorial + `readingTime`

Di dalam `editorial.service.ts` untuk `PUT /api/v1/admin/deep-dives/:id/translations/:language/sections`:
1. Validasi body dengan Zod (`expectedUpdatedAt`, `sections[]`, tiap depth divalidasi `ContentDocumentSchema`).
2. Di dalam `prisma.$transaction(async (tx) => { ... })`:
   - Kunci baris translation: `SELECT id, updated_at FROM deep_dive_translations WHERE deep_dive_id = $1::uuid AND language = $2::"LanguageCode" FOR UPDATE`.
   - Bandingkan `expectedUpdatedAt`: jika berbeda -> lempar `409 CONFLICT` (mencegah dua editor menimpa susunan section satu sama lain).
   - Verifikasi seluruh `section.id` yang dikirim untuk update memang milik `translationId` ini (anti-IDOR / anti-cross-article tampering).
   - Verifikasi seluruh `paperId` & `evidenceCitationId` dari blok `citation` (lihat Section 3.3).
   - Normalisasi `orderIndex` secara berurutan `1..sections.length`, hapus section yang tidak ada dalam daftar baru (atau sesuai kontrak `PUT`), update/insert section baru.
   - Hitung ulang `readingTime` **per bahasa** dari seluruh blok pada `detailedContent` di terjemahan tersebut (`calculateReadingTimeMinutes(sections)` = `Math.max(1, Math.ceil(wordCount / 200))`) dan simpan ke `deep_dive_translations.readingTime` (kecuali editor secara eksplisit menyetel override manual).
   - Catat `audit_logs` (`UPDATE_DEEP_DIVE_SECTIONS`).

### 7.3 Safe Deletion Flow: Paper / PDF / Chunk / Evidence

1. **Hapus `PaperFile`:**
   - Ambil `storageKey` di dalam transaksi, hapus row `paper_files` (cascade menghapus `paper_chunks`, `ON DELETE SET NULL` di `evidence_citations.paperChunkId`).
   - **Setelah transaksi PostgreSQL berhasil commit**, panggil `storage.deleteObject(storageKey)`. Jika penghapusan S3 gagal sementara, log warning untuk cleanup berkala tanpa me-rollback database yang sudah konsisten.
2. **Hapus `Paper`:**
   - Cek di transaksi: apakah masih menjadi subjek `DeepDive`, anggota `AnalysisRunPaper`, atau direferensikan oleh blok `citation` di `deep_dive_sections` (`SELECT 1 FROM deep_dive_sections WHERE simple_content::text LIKE '%' || $paperId || '%' OR detailed_content::text LIKE '%' || $paperId || '%' OR academic_content::text LIKE '%' || $paperId || '%' LIMIT 1`, lalu verifikasi exact via helper).
   - Jika masih dirujuk -> tolak dengan `409 CONFLICT`. Jika aman -> ambil daftar `storageKey` dari `paper_files`, hapus `papers`, dan hapus object MinIO/S3 pasca-commit.

### 7.4 Upsert `reading_history` & `bookmarks` dengan Partial Unique Index

Karena Prisma `.upsert()` tidak mendukung `WHERE` pada partial unique index PostgreSQL, `reading-history.repository.ts` dan `bookmark.repository.ts` wajib menggunakan parameterized `$executeRaw`:

```typescript
// Contoh upsert reading_history untuk paperId (atau deepDiveId)
await prisma.$executeRaw`
  INSERT INTO reading_history (id, user_id, paper_id, deep_dive_id, last_read_at)
  VALUES (gen_random_uuid(), ${userId}::uuid, ${paperId}::uuid, NULL, NOW())
  ON CONFLICT (user_id, paper_id) WHERE paper_id IS NOT NULL
  DO UPDATE SET last_read_at = EXCLUDED.last_read_at
`;
```
Untuk `bookmarks`, gunakan `ON CONFLICT (user_id, paper_id) WHERE paper_id IS NOT NULL DO NOTHING` (dan varian `deep_dive_id` terpisah).

### 7.5 Keamanan Rendering Markdown & KaTeX

1. **Markdown (`paragraph`, `list`, `callout`, `notes`):**
   - Gunakan `react-markdown` **tanpa** `rehype-raw` (HTML mentah diabaikan sebagai teks biasa).
   - Batasi elemen yang diizinkan (`allowedElements`: `p`, `strong`, `em`, `code`, `a`, `ul`, `ol`, `li`, `br`) dan validasi protokol link hanya `http:`, `https:`, `mailto:` (tolak `javascript:` dan `data:`).
2. **KaTeX (`math`):**
   - Konfigurasi wajib: `{ displayMode: block.data.displayMode, throwOnError: false, strict: "warn", trust: false, maxSize: 10, maxExpand: 1000 }` untuk mencegah XSS lewat `\href{javascript:...}` maupun ReDoS/macro-expansion DoS.

### 7.6 Konsistensi `readingTime` per Bahasa

- `readingTime` selalu dihitung independen per baris `deep_dive_translations` (`id` dan `en` punya nilai masing-masing).
- Sumber perhitungan: gabungan teks terukur dari `detailedContent` seluruh section pada bahasa tersebut (blok `heading`, `paragraph`, `blockquote`, `callout`, `list`, `table`), dibagi **200 kata/menit**, dibulatkan ke atas dengan minimum `1` menit (`Math.max(1, Math.ceil(words / 200))`).

---

## 8. Updated API Design (Hanya Endpoint Terdampak)

Konvensi v1.0 (`/api/v1`, JSON envelope `success` / `data` / `meta.requestId`, error mapping, Auth.js session & RBAC, Redis rate limiting) **tetap tidak berubah**. Penyesuaian kontrak endpoint pada v1.1.1:

- **`GET /api/v1/deep-dives/:slug?lang=id|en`**
  - Mengembalikan `deepDive`, `translation` (termasuk `readingTime` bahasa aktif), `sections[]`, `referencedPapers`, dan **`referencedEvidence`** (`{ [evidenceCitationId]: { id, paperId, pageNumber, quote, verificationStatus } }`).
- **`PUT /api/v1/admin/deep-dives/:id/translations/:language/sections`**
  - Body wajib menyertakan `expectedUpdatedAt` (ISO timestamp) + `sections[]`. Mengembalikan `409 CONFLICT` bila data sudah diubah editor lain, dan `422 CITATION_INTEGRITY_ERROR` bila ada referensi `paperId`/`evidenceCitationId` tidak valid atau silang paper.
- **`PATCH /api/v1/admin/evidence-citations/:id/verify`** *(EDITOR / ADMIN)*
  - Body: `{ verificationStatus: "VERIFIED" | "UNVERIFIED" | "REJECTED" }`. Hanya memutasi status verifikasi (teks `quote` dan `claim` asli AI bersifat read-only) dan menulis `audit_logs`.
- **`POST /api/v1/research/comparisons` & `GET /api/v1/research/comparisons/:id`**
  - Enforces 2–3 distinct `paperIds`; respons `GET` mengembalikan `papers` berlabel (`Paper A`/`B`/`C`), `sections[]` dengan `metadata: { perPaper, synthesis }`, dan `evidenceCitations` terikat `paperId`.

---

## 9. Updated Folder Structure & Future Considerations

Struktur folder v1.1 dipertahankan tanpa penambahan direktori baru lagi (`src/lib/content/` dan `src/components/deep-dive/blocks/`).

Daftar **Future Considerations** (multi-model embedding dimensions, visual Knowledge Graph, >3 paper comparison, CRDT real-time editor, custom block plugin, Elasticsearch) tetap berada di luar scope MVP.

---

## 10. Test Cases Penting (Mandatory Coverage)

| Kategori | Skenario Test Wajib | Target Layer |
|---|---|---|
| **Evidence Integrity** | Insert `paper_chunks` dengan `paperId` berbeda dari `paper_files.paperId` -> ditolak DB (composite FK) | Integration (DB) |
| **Evidence Integrity** | Insert `evidence_citations` dengan `paperChunkId` milik Paper B sementara `paperId` = Paper A -> ditolak `evidence.service.ts` dan trigger SQL | Integration (DB & Service) |
| **Evidence Integrity** | Insert `evidence_citations` pada mode `COMPARISON` dengan `paperId` di luar `analysis_run_papers` -> ditolak | Integration (DB & Service) |
| **Citation Integrity** | Blok `citation` dengan `kind: "reference"` membawa `evidenceCitationId`, atau membawa field metadata `title`/`doi` -> ditolak Zod `.strict()`/`.superRefine()` | Unit (`content-blocks.schema`) |
| **Citation Integrity** | Simpan `DeepDiveSection` berisi blok `citation` dengan `evidenceCitationId` milik paper berbeda dari `block.data.paperId` -> `422 CITATION_INTEGRITY_ERROR` | Integration (`editorial.service`) |
| **Citation Integrity** | Publish `DeepDive` yang masih mereferensikan `evidenceCitation` berstatus `REJECTED` -> ditolak | Integration (`editorial.service`) |
| **AI Provenance & Deletion** | Hapus `PaperChunk` yang dirujuk `EvidenceCitation` -> `paperChunkId` menjadi `NULL` tanpa error trigger, `quote` tetap ada | Integration (DB) |
| **AI Provenance & Deletion** | Hapus `Paper` yang termasuk dalam `AnalysisRunPaper` atau dirujuk di blok `citation` JSONB -> ditolak `409 CONFLICT` | Integration (`paper.service`) |
| **AI Provenance & Deletion** | Edit isi `DeepDiveSection` oleh editor -> `analysis_sections` dan `evidence_citations` asli tidak berubah | Integration (`editorial.service`) |
| **Compare Papers** | Submit `POST /research/comparisons` dengan 1 paper, 4 paper, atau paper duplikat -> `400 VALIDATION_ERROR` | Unit / API |
| **Compare Papers** | Simpan `COMPARISON` section dengan `metadata.perPaper` tidak cocok dengan label `analysis_run_papers` -> ditolak transaksi | Unit / Integration |
| **Edge Cases** | Concurrent upsert `reading_history` dan `bookmarks` untuk `(userId, paperId)` yang sama -> 1 baris unik tanpa error duplicate key | Integration (DB) |
| **Edge Cases** | Reorder section dengan `expectedUpdatedAt` usang -> `409 CONFLICT`; reorder valid -> `orderIndex` menjadi `1..n` berurutan | Integration (`editorial.service`) |
| **Edge Cases** | Render Markdown berisi `<script>` / `javascript:alert(1)` & KaTeX berisi `\href{javascript:alert(1)}{x}` -> disanitasi/diblokir (`trust: false`) | Unit (UI Component) |
| **Edge Cases** | Hitung `readingTime` terpisah untuk `id` dan `en` dari `detailedContent` -> independen per bahasa, minimal `1` | Unit (`content-blocks`) |

---

## 11. Checklist Final Kesiapan Phase 1

- [ ] **1. Inisialisasi Proyek Knowvia (`d:/Website/research-platform`)**
  - Setup Next.js 15 App Router, React 19, TypeScript strict, Tailwind CSS v4, shadcn/ui, ESLint, Vitest, Playwright, `next-intl`, Pino.
  - Terapkan branding **Knowvia** (*A pathway to knowledge.*) pada layout, metadata, dan `messages/id.json` + `messages/en.json`.
- [ ] **2. Infrastruktur Lokal & Environment**
  - Buat `docker-compose.yml` (`pgvector/pgvector:pg16`, `redis:7-alpine`, `minio`, `minio-init`) dan `.env.example` + `src/config/env.ts` (Zod).
  - *Prasyarat operasional mesin:* Pasang/aktifkan Docker Desktop di Windows (atau konfigurasi instance Postgres `pgvector` / Redis / S3 eksternal di `.env`).
- [ ] **3. Database Schema v1.1.1 & Initial Migration**
  - Implementasikan `prisma/schema.prisma` v1.1.1 lengkap (30 tabel, composite FK `PaperChunk` -> `PaperFile`, `AnalysisRun.paper Cascade`, `AnalysisRunPaper.paper Restrict`).
  - Sertakan seluruh SQL tambahan pada `migration.sql` awal (`vector`, `HNSW`, `GIN`, `CHECK` constraints, partial unique indexes, dan trigger `validate_evidence_citation_integrity()`).
- [ ] **4. Content Engine (`src/lib/content/`) & Seed Data**
  - Implementasikan `content-blocks.schema.ts` (12 blok, `citation.kind` + `.strict()`, ID unik, `extractCitationRefs`), `content-blocks.mapper.ts`, `content-blocks.migrator.ts`, dan `calculateReadingTimeMinutes()`.
  - Implementasikan `prisma/seed.ts` dengan akun demo, topik bilingual, 3 sample papers, 2 published Deep Dives (`id` & `en`) memakai `ContentDocument v1` (termasuk blok `citation` `reference` & `evidence`, `table`, `callout`, `math`, dan pengulangan `sectionType`).
- [ ] **5. Core Infrastructure, Upsert Raw SQL & API Foundation**
  - Prisma singleton, `pgvector` repository, Redis + rate limiter, S3/MinIO adapter, BullMQ skeleton, `MockAIProvider`, `withApiHandler` + `GET /api/v1/health`, serta helper upsert partial-index `reading_history` & `bookmarks`.
- [ ] **6. Auth.js v5 & RBAC**
  - Credentials (`crypto.scrypt`) + Google OAuth, `PrismaAdapter` + JWT strategy, DB RBAC re-check untuk `/api/v1/admin/*`, halaman `[locale]/login` & `[locale]/register`.
- [ ] **7. Public UI Foundation (Explore & Deep Dive Reader)**
  - Halaman `/[locale]` (Explore Knowvia) & `/[locale]/deep-dive/[slug]` dengan Depth Toggle (`Simple`/`Detailed`/`Academic`), `BlockRenderer` aman (Markdown allowlist + KaTeX `trust: false`), serta batch hydration `referencedPapers` & `referencedEvidence`.
- [ ] **8. Verification Gate Phase 1**
  - `pnpm typecheck` & `pnpm lint` -> 0 errors.
  - `pnpm prisma migrate deploy` & `pnpm prisma db seed` -> sukses (termasuk verifikasi trigger SQL terpasang).
  - `GET /api/v1/health` -> `{ success: true, data: { db: "ok", redis: "ok" } }`.
  - `pnpm test` (mencakup seluruh unit & DB/service test pada Section 10) -> 100% pass.

---

## 12. Keputusan Final Audit

### **VERDICT: READY FOR PHASE 1**

**Dasar Keputusan Teknis:**
1. Seluruh celah integritas data pada hubungan `papers` -> `paper_files` -> `paper_chunks` -> `analysis_runs` -> `analysis_run_papers` -> `analysis_sections` -> `evidence_citations` telah ditutup di level skema database (composite FK, `CHECK` constraint, `onDelete` behavior, dan trigger `validate_evidence_citation_integrity()`) maupun transaksi service.
2. Kontrak `citation` pada `ContentDocument v1` telah memisahkan referensi bibliografis (`reference`) dari bukti klaim (`evidence`), memblokir duplikasi metadata jurnal ke JSONB, dan menangani penghapusan sumber secara aman.
3. Seluruh edge case implementasi kritis (partial unique index upsert pada PostgreSQL, concurrency lock reordering section, sanitasi Markdown/KaTeX, dan `readingTime` per bahasa) sudah memiliki desain konkret tanpa menambah tabel, database, maupun abstraksi berlebihan.

**Catatan Prasyarat Operasional (Non-Arsitektural):**
Sebelum menjalankan perintah migrasi pertama di mesin lokal Windows ini, pastikan **Docker Desktop** sudah terinstal dan aktif (karena `docker` dan `psql` belum tersedia di `PATH`), atau arahkan `.env` ke layanan PostgreSQL (`pgvector`), Redis, dan S3-compatible yang sudah berjalan.
