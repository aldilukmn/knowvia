# TECHNICAL IMPLEMENTATION PLAN (v1.1)
## Knowvia — A pathway to knowledge.

**Versi:** 1.1 (Revisi Terarah dari v1.0)  
**Tanggal:** 2026-12-14  
**Produk:** Knowvia — Research Discovery & Exploration Platform  
**Tagline:** *A pathway to knowledge.*  
**Status:** Ready for Phase 1 Implementation  
**Target Direktori Proyek:** `d:/Website/research-platform`  
**Bahasa Produk:** Indonesian (`id`, default) & English (`en`)

---

## 1. Ringkasan Perubahan dari v1.0 & Change Log

Dokumen v1.1 ini menyempurnakan [TECHNICAL_IMPLEMENTATION_PLAN.md](file:///d:/Website/research-platform/TECHNICAL_IMPLEMENTATION_PLAN.md) (v1.0) secara terarah sebelum penulisan kode Phase 1 dimulai. Arsitektur inti v1.0 (Modular Monolith, Next.js 15 App Router, PostgreSQL 16 + pgvector, Prisma 6, Redis 7 + BullMQ worker terpisah, MinIO, Auth.js v5, next-intl, Vitest, Playwright, Pino, `MockAIProvider`) **dipertahankan penuh**.

Fokus revisi v1.1 ada pada lima area krusial:
1. Spesifikasi **Content Engine** berbasis JSONB (`ContentDocument v1`) untuk artikel Deep Dive dengan 12 tipe blok yang tervalidasi Zod.
2. Penyempurnaan relasi **Deep Dive** (`deep_dives` -> `deep_dive_translations` -> `deep_dive_sections`) agar section dapat berulang, bilingual terpisah penuh, dan bebas disunting editor tanpa menyentuh hasil AI asli.
3. Kebijakan **Embedding `pgvector(1536)`** yang konsisten, terdokumentasi untuk migrasi dimensi, serta batas penggunaan `MockAIProvider.embed()`.
4. Penguatan desain **Compare Papers** (batas MVP 2–3 paper, pelabelan per paper, dan atribusi temuan/sitasi yang terpisah).
5. Pemisahan tegas **format penyimpanan konten** antara Personal Notes, Editorial Deep Dive, AI Analysis, dan Research Citations.

### Change Log (v1.0 → v1.1)

| Area | v1.0 | v1.1 | Reason |
|---|---|---|---|
| **Identitas Produk** | Placeholder `Research Platform` | Resmi menggunakan nama **Knowvia** dan tagline *"A pathway to knowledge."* | Menyelaraskan branding di UI, i18n, metadata SEO, dan dokumentasi teknis |
| **Content Engine** | Kolom konten `deep_dive_sections` belum memiliki skema blok terstruktur | Menggunakan PostgreSQL `JSONB` `ContentDocument` (`version: 1`, `blocks[]`) dengan 12 tipe blok tervalidasi Zod & ID blok stabil | Mendukung artikel ilmiah kaya (tabel, grafik, persamaan matematika, sitasi, callout) tanpa tabel per jenis blok |
| **Deep Dive Schema & Bilingual** | `deep_dive_sections` memakai `(deepDiveId, language, sectionType)` dengan unique constraint pada `sectionType` & `readingTime` pada `deep_dives` | `deep_dive_sections` berelasi ke `deep_dive_translations.id` (`translationId`), menghapus unique constraint `sectionType` agar section sejenis dapat muncul lebih dari sekali, menambah `title?`, index non-unik `[translationId, orderIndex]`, `sourceAnalysisRunId` pada `deep_dives`, dan memindahkan `readingTime` ke `deep_dive_translations` | Memungkinkan pengelolaan `id`/`en` terpisah penuh, fleksibilitas editorial multi-section, reordering aman tanpa bentrok unique index, dan estimasi waktu baca akurat per bahasa |
| **Embedding Configuration** | `Unsupported("vector(1536)")?` tanpa tracking model maupun kebijakan perubahan dimensi | Tetap satu kolom `vector(1536)` untuk MVP, ditambah kolom skalar `embeddingModel String?` pada `paper_chunks`, dokumentasi runbook migrasi dimensi, serta penegasan `MockAIProvider.embed()` hanya untuk uji pipeline | Menjaga konsistensi dimensi `pgvector`, menghindari over-engineering multi-model embedding, dan mencegah asumsi keliru soal kualitas mock vector |
| **Compare Papers** | `analysis_run_papers` (2–5 paper) tanpa label identitas atau skema atribusi temuan per paper | Dibatasi 2–3 paper untuk MVP, ditambah `label` (`Paper A`/`B`/`C`), unique `(analysisRunId, orderIndex)`, skema JSON `metadata.perPaper[]` tervalidasi Zod, dan kewajiban `evidence_citations.paperId` | Mencegah temuan dan angka statistik antar-paper tercampur dalam satu hasil perbandingan |
| **Content Storage Formats** | Belum membedakan format penyimpanan antar fitur | Ditetapkan matriks eksplisit: Notes (`TEXT` Markdown ringan), Deep Dive (`JSONB` blok), AI Analysis (`TEXT` Markdown terstruktur + `metadata JSONB`), Citations (relasional murni via FK) | Memilih format paling sederhana sesuai karakter data tanpa memaksakan JSONB untuk semua hal |
| **Bilingual Topics & Workspace Integrity** | `topics` memakai `name/nameEn` asimetris; `reading_history` belum punya constraint duplikasi | `topics` diseragamkan menjadi `nameId`/`nameEn` & `descriptionId`/`descriptionEn`; `notes`, `bookmarks`, `reading_history` menegaskan aturan XOR (`paperId` vs `deepDiveId`) + partial unique indexes | Konsistensi bilingual, integritas relasi workspace, dan pencegahan baris duplikat di database |
| **Arsitektur Inti v1.0** | Modular Monolith, Docker Compose, Auth.js v5, Provider Adapters, BullMQ worker, API Envelope, Editorial State Machine, Security, Roadmap | **Dipertahankan tanpa perubahan struktural** | Keputusan v1.0 sudah solid dan terverifikasi |

---

## 2. Updated Technical Decisions & Anti-Over-Engineering Guardrails

### 2.1 Ringkasan Keputusan Teknis & Kesiapan Environment

| Aspek | Keputusan Final v1.1 |
|---|---|
| **Produk & Direktori** | **Knowvia** (*A pathway to knowledge.*) — `d:/Website/research-platform` |
| **Arsitektur** | Modular Monolith (1 codebase, domain boundary ketat di `src/modules/*`) |
| **Frontend & UI** | Next.js 15 App Router, React 19, TypeScript strict, Tailwind CSS v4, shadcn/ui, Recharts, KaTeX (untuk blok `math`) |
| **Backend & Validasi** | Next.js Route Handlers (`/api/v1/*`) + Zod |
| **Database & Vector Search** | PostgreSQL 16 + ekstensi `pgvector` (dimensi tunggal `1536`), Prisma 6 |
| **Cache, Queue & Rate Limit** | Redis 7 + BullMQ (`ioredis`), worker dijalankan pada proses terpisah `src/jobs/worker.ts` |
| **Object Storage** | S3-compatible storage (lokal via MinIO; produksi via AWS S3 / Cloudflare R2) |
| **Autentikasi & Otorisasi** | Auth.js v5 (`PrismaAdapter`, JWT session + re-check RBAC DB untuk `/api/v1/admin/*`), Credentials (`crypto.scrypt`) + Google OAuth |
| **AI Provider Awal** | `AIProvider` interface + `MockAIProvider` deterministik untuk Phase 1–2 & automated test; provider LLM real diintegrasikan pada Phase 3 |
| **Content Engine** | PostgreSQL `JSONB` block-based (`ContentDocument v1`) khusus untuk Deep Dive editorial |
| **i18n, Testing & Logging** | `next-intl` (`id` default, `en`), Vitest, Playwright, Pino structured JSON logging |

> **Status Environment Lokal:** Pada mesin development saat ini terdeteksi `Node v24.16.0`, `npm 11.17.0`, dan `pnpm` siap digunakan. Binary `docker` dan `psql` belum terdeteksi pada `PATH`, sehingga pemasangan/aktivasi Docker Desktop (atau penyediaan kredensial Postgres/Redis/S3 eksternal via `.env`) tetap menjadi prasyarat sebelum menjalankan migrasi Phase 1.

### 2.2 Batasan Anti-Over-Engineering (Non-Negotiable)

Selama implementasi Phase 1–6, seluruh kontributor dan coding agent wajib mematuhi batasan berikut:
1. **No Microservices:** Seluruh domain dan worker berada di satu repository `research-platform`.
2. **No Separate CMS:** Editorial workflow dan block editor ringan langsung memakai modul `editorial` + PostgreSQL `JSONB` di Next.js.
3. **No Table-per-Block-Type:** Tidak membuat tabel SQL terpisah untuk `heading`, `paragraph`, `table`, `chart`, dan seterusnya.
4. **No Second Search Database:** Pencarian teks menggunakan PostgreSQL FTS (`GIN to_tsvector`) dan adapter provider; tidak menambah Elasticsearch/OpenSearch/Algolia.
5. **No Multi-Model Embedding Registry:** MVP hanya memakai satu kolom `vector(1536)` aktif.
6. **No Complex Editor Plugin System:** Render dan validasi hanya 12 tipe blok resmi pada `ContentDocument v1`.
7. **No Complex Comparison Engine:** Compare Papers MVP dibatasi **2–3 paper** dengan struktur section seragam + atribusi `perPaper[]`.
8. **No Layered AI Agent Orchestration:** Pipeline analisis berjalan deterministik per step BullMQ job, bukan multi-agent graph.
9. **No Advanced Knowledge Graph in MVP:** Relasi `paper_relations` disiapkan di database dan API dasar, sementara visualisasi graph interaktif masuk post-MVP.
10. **No Premature Event Bus:** Tidak memakai Kafka/RabbitMQ; BullMQ + Redis sudah cukup untuk seluruh job asinkron.

### 2.3 Matriks Pemilihan Format Penyimpanan Konten (Data Format Strategy)

Karakter data yang berbeda menggunakan format paling sederhana yang paling tepat:

| Jenis Konten | Tabel / Kolom | Format Penyimpanan | Alasan Teknis |
|---|---|---|---|
| **Personal Notes** | `notes.content` | `TEXT` (Plain text / Markdown ringan) | Catatan pribadi pengguna bersifat linear, ringan, mudah diindeks/dicari, dan tidak membutuhkan struktur blok visual atau relasi sitasi per blok |
| **Editorial Deep Dive** | `deep_dive_sections.simpleContent`, `detailedContent`, `academicContent` | `JSONB` (`ContentDocument v1`) | Membutuhkan blok kaya yang dapat disusun ulang (tabel, grafik Recharts, KaTeX math, gambar, callout, sitasi terhubung ID paper) dengan evolusi skema berversi (`version: 1`) |
| **AI-Generated Analysis** | `analysis_sections.simpleContent`, `detailedContent`, `academicContent` + `metadata` | `TEXT` (Markdown terstruktur) + `JSONB` ringan (`metadata`) | Output LLM paling stabil, ringkas, dan dapat diaudit jika disimpan sebagai teks terstruktur; `metadata` menyimpan data terstruktur seperti ringkasan statistik atau breakdown `perPaper[]` pada mode comparison |
| **Research Citations & Evidence** | `evidence_citations`, `paper_relations`, `analysis_questions.citations` | Relasional (`UUID` foreign keys + kolom skalar `quote`, `claim`, `pageNumber`, `verificationStatus`) | Referensi ilmiah harus menjaga integritas referensial (`papers.id`, `paper_chunks.id`), dapat diverifikasi editor, dan tidak boleh menduplikasi metadata jurnal ke dalam JSONB |

> **Batas Satu Arah (One-Way Boundary):** Ketika editor menekan *"Generate Draft"* dari sebuah `analysis_runs`, service menyalin dan mengonversi `analysis_sections` (Markdown) + `evidence_citations` menjadi blok `ContentDocument v1` di `deep_dive_sections`. Penyuntingan oleh editor hanya mengubah JSONB di `deep_dive_sections` dan **tidak pernah mengubah** `analysis_sections` maupun `evidence_citations` asli milik AI run.

---

## 3. Content Engine Specification (`JSONB ContentDocument v1`)

### 3.1 Struktur Dokumen Root

Setiap kolom kedalaman (`simpleContent`, `detailedContent`, `academicContent`) pada `deep_dive_sections` menyimpan satu objek JSONB bertipe `ContentDocument`:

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
| 2 | `paragraph` | `{ text: string (1..10000) }` | Teks paragraf + inline Markdown ringan (`**bold**`, `*italic*`, `` `code` ``) | Tidak memakai AST rich-text kompleks |
| 3 | `image` | `{ storageKey: string, alt: string (1..300), width?: number, height?: number }` | `<Image>` via signed/media URL | Mengacu pada `storageKey` di MinIO/S3, bukan base64 inline |
| 4 | `image_caption` | `{ text: string (1..500), credit?: string (1..200), targetBlockId?: string }` | `<figcaption>` | Opsional merujuk `id` blok `image` |
| 5 | `table` | `{ caption?: string, headers: string[] (1..12), rows: string[][] (1..100) }` | Komponen `<table>` shadcn/ui | Jumlah kolom tiap `row` divalidasi sama dengan `headers.length` via Zod `.refine()` |
| 6 | `chart` | `{ chartType: "bar" \| "line" \| "scatter" \| "pie", title: string, xKey: string, yKeys: string[] (1..5), data: Array<Record<string, string \| number>>, sourceNote?: string }` | Wrapper **Recharts** | Hanya untuk visualisasi data ringkas; maks 200 titik data |
| 7 | `blockquote` | `{ text: string (1..2000), attribution?: string (1..300) }` | `<blockquote>` | Untuk kutipan konseptual/naratif; kutipan klaim berbasis halaman tetap memakai `citation` |
| 8 | `citation` | `{ paperId: uuid, evidenceCitationId?: uuid, pageNumber?: int >= 1, quote?: string (..1500), label?: string (..200) }` | Badge sitasi interaktif + popover metadata paper | **Hanya menyimpan ID relasi** (`paperId`, `evidenceCitationId?`); judul/penulis/DOI diambil saat read dari tabel `papers` |
| 9 | `callout` | `{ variant: "info" \| "warning" \| "limitation" \| "finding", title?: string, text: string (1..3000) }` | Alert card berwarna per `variant` | Menonjolkan keterbatasan sampel, temuan kunci, atau catatan metodologi |
| 10 | `math` | `{ latex: string (1..1000), displayMode: boolean }` | **KaTeX** (`renderToString` safe mode) | Mendukung persamaan inline/block untuk section statistik & metodologi |
| 11 | `list` | `{ style: "unordered" \| "ordered", items: string[] (1..50) }` | `<ul>` / `<ol>` | Tiap item mendukung inline Markdown ringan |
| 12 | `divider` | `{}` | `<Separator />` | Pemisah visual antar gagasan dalam satu section |

### 3.3 Aturan Integritas Content Engine

1. **ID Blok Stabil & Unik:** Setiap blok wajib memiliki `id` string non-kosong (`^[a-zA-Z0-9_-]{4,64}$`), misalnya `blk-001` atau ULID/UUID pendek. `ContentDocumentSchema.superRefine()` memastikan tidak ada duplikasi `block.id` di dalam satu `ContentDocument`.
2. **Integritas Referensi Citation (Write-Time & Read-Time):**
   - **Saat Simpan/Update (`editorial.service.ts`):** Sistem mengekstrak seluruh `paperId` dan `evidenceCitationId` dari semua blok bertipe `citation`, lalu memverifikasi keberadaannya di tabel `papers` dan `evidence_citations`. Jika ada ID yang tidak valid, API mengembalikan `400 VALIDATION_ERROR` atau `422`.
   - **Saat Baca (`GET /api/v1/deep-dives/:slug`):** Controller/service mengumpulkan seluruh `paperId` unik dari semua section bahasa terkait lewat helper `extractCitedPaperIds()`, lalu mengambil ringkasan metadata (`id`, `doi`, `title`, `publicationYear`, `journalName`, `authors`) dalam **1 batch query** dan mengembalikannya sebagai map `referencedPapers`.
   - **Saat Hapus Paper:** Jika sebuah `papers` menjadi subjek utama `deep_dives` (`onDelete: Restrict`) atau masih dirujuk pada blok `citation` di `deep_dive_sections`, penghapusan ditolak oleh database/service.
3. **Pemisahan Bilingual:** Terjemahan `id` dan `en` masing-masing memiliki baris `deep_dive_sections` sendiri di bawah `deep_dive_translations.id`. Struktur dan jumlah blok di `id` boleh berbeda dari `en` sesuai kebutuhan editorial.
4. **Evolusi Format (`version`):** Field `version: 1` diwajibkan pada setiap objek JSONB. Ketika di masa depan diperkenalkan versi `2`, helper `migrateContentDocument(doc)` akan menaikkan struktur saat read/write secara deterministik tanpa perlu migrasi masal seluruh row secara mendadak.

---

## 4. Updated Database Design

Desain database mempertahankan **6 domain utama** dan **30 tabel** (tidak menambah tabel baru dibanding v1.0), dengan penyempurnaan pada struktur Deep Dive, Compare Papers, embedding tracking, dan workspace integrity.

### 4.1 Desain Deep Dive (3 Tabel Inti)

```text
deep_dives (metadata artikel utama, slug, status editorial, paperId subjek, sourceAnalysisRunId?)
   └── 1:N ──> deep_dive_translations (per bahasa: 'id' | 'en', title, subtitle, summary, readingTime, SEO)
                  └── 1:N ──> deep_dive_sections (sectionType, orderIndex, title?, simpleContent JSONB, detailedContent JSONB, academicContent JSONB, analysisSectionId?)
```

Keputusan desain kunci:
- **Relasi `translationId`:** `deep_dive_sections` mereferensikan `deep_dive_translations.id` (`onDelete: Cascade`), bukan `(deepDiveId, language)` yang duplikat. Ini menghilangkan redundansi kolom dan menjamin konsistensi bahasa.
- **Section Sejenis Dapat Berulang:** Unique constraint `(deepDiveId, language, sectionType)` dari v1.0 **dihapus**. Satu terjemahan dapat memiliki beberapa section dengan `sectionType` yang sama (misalnya dua section `FINDINGS` untuk eksperimen 1 dan eksperimen 2), dibedakan oleh `orderIndex` dan field opsional `title`.
- **Reordering Aman:** Index pada `deep_dive_sections` menggunakan `@@index([translationId, orderIndex])` (non-unique), sehingga proses drag-and-drop/reorder section di dalam transaksi tidak terhalang error transient unique key di PostgreSQL.
- **Tiga Kedalaman per Section:** Setiap baris `deep_dive_sections` menyimpan `simpleContent Json`, `detailedContent Json`, dan `academicContent Json`, masing-masing berbentuk `ContentDocument v1`. (Untuk efisiensi UX editorial, blok yang belum diisi untuk kedalaman tertentu boleh bernilai `{ "version": 1, "blocks": [] }`, namun sebelum transisi ke `APPROVED`/`PUBLISHED`, service memvalidasi kelengkapan konten sesuai aturan publikasi).
- **Provenance Non-Destructive:** `deep_dives.sourceAnalysisRunId` (`onDelete: SetNull`) dan `deep_dive_sections.analysisSectionId` (`onDelete: SetNull`) mencatat asal draft AI tanpa mengunci atau mengubah tabel analisis AI ketika editor menyunting artikel.

### 4.2 Desain Compare Papers (2–3 Paper MVP)

Alur perbandingan memakai 3 tabel analisis yang sudah ada (`analysis_runs`, `analysis_run_papers`, `analysis_sections`) + `evidence_citations`:

1. **Invariansi `analysis_runs`:**
   - Untuk mode tunggal (`PAPER_ANALYSIS`, `CRITICAL_REVIEW`, `CUSTOM_QUESTION`): `analysis_runs.paperId` wajib terisi, dan `analysis_run_papers` boleh kosong atau 1 baris.
   - Untuk mode perbandingan (`COMPARISON`): `analysis_runs.paperId` bernilai `NULL`, dan `analysis_run_papers` wajib berisi **2 atau 3 baris** (dibatasi pada Zod schema MVP: `.min(2).max(3)` dengan paperId unik).
2. **Pelabelan Konsisten:** Setiap baris `analysis_run_papers` menyimpan `orderIndex` (`1`, `2`, `3`) dengan `@@unique([analysisRunId, orderIndex])` dan `label` (`"Paper A"`, `"Paper B"`, `"Paper C"`).
3. **Pemisahan Atribusi Temuan di `analysis_sections`:**
   - Pada mode `COMPARISON`, kolom teks (`simpleContent`, `detailedContent`, `academicContent`) menyajikan sintesis komparatif terstruktur dengan sub-judul eksplisit per label (`### Paper A`, `### Paper B`, `### Sintesis Perbedaan`).
   - Kolom `analysis_sections.metadata` (`Json?`) menyimpan breakdown per-paper tervalidasi Zod agar UI dapat merender tabel perbandingan berdampingan tanpa risiko temuan tercampur:
     ```typescript
     const ComparisonSectionMetadataSchema = z.object({
       perPaper: z.array(z.object({
         paperId: z.string().uuid(),
         label: z.enum(["Paper A", "Paper B", "Paper C"]),
         summary: z.string(),
         keyMetrics: z.array(z.string()).optional(),
       })).min(2).max(3),
       synthesisPoints: z.array(z.string()).optional(),
     });
     ```
   - Setiap klaim faktual pada `evidence_citations` tetap memiliki foreign key wajib `paperId` (`papers.id`) dan opsional `paperChunkId`, sehingga sitasi selalu terikat ke paper asalnya.

### 4.3 Kebijakan Konfigurasi Embedding (`pgvector`)

1. **Dimensi Tunggal Aktif:** Kolom `paper_chunks.embedding` tetap menggunakan `Unsupported("vector(1536)")?` dengan index `HNSW (embedding vector_cosine_ops)`.
2. **Tracking Model Aktif:** Ditambahkan kolom skalar `embeddingModel String?` (misalnya `"mock-embed-1536"` atau `"text-embedding-3-small"`). Saat melakukan similarity search di `chunk.repository.ts`, query memfilter `embedding_model = <active_model>` agar vektor dari model berbeda tidak pernah dibandingkan dalam satu cosine search.
3. **Kebijakan Perubahan Dimensi Model:** Jika di masa depan (post-MVP) model embedding berganti ke dimensi selain `1536` (misalnya `768` atau `3072`), **tidak boleh** mencampur dimensi di kolom yang sama. Perubahan dimensi wajib melalui:
   - Migrasi SQL untuk drop HNSW index + `ALTER TABLE paper_chunks ALTER COLUMN embedding TYPE vector(<NEW_DIM>)` (setelah set `NULL`), lalu jalankan ulang worker `embedding-generation` untuk seluruh dokumen; **atau**
   - Strategi shadow column (`embedding_v2`) untuk zero-downtime re-indexing sebelum swap kolom.
4. **Batasan `MockAIProvider.embed()`:** Vektor 1536-dimensi deterministik dari `MockAIProvider` hanya berfungsi untuk memverifikasi alur pipeline ingestion, penyimpanan `pgvector`, query SQL `<=>`, dan automated test. **Hasilnya bukan semantic search berkualitas produksi**; retrieval semantik nyata baru aktif setelah provider embedding real dihubungkan di Phase 3.

### 4.4 Aturan Integritas Workspace, Topik & DOI

- **Bilingual Topics:** Tabel `topics` menggunakan kolom simetris `nameId`, `nameEn`, `descriptionId?`, `descriptionEn?` (lebih konsisten daripada `name`/`nameEn` di v1.0).
- **Aturan XOR pada Workspace:** Setiap baris `notes`, `bookmarks`, dan `reading_history` wajib mereferensikan tepat satu target: `paperId` **atau** `deepDiveId` (keduanya tidak boleh sama-sama terisi maupun sama-sama `NULL`). Validasi dilakukan di Zod/service layer dan diperkuat `CHECK` constraint di SQL migration.
- **Anti-Duplikasi Bookmark & History:** Karena PostgreSQL menganggap `NULL != NULL` pada `UNIQUE` constraint standar, pencegahan duplikasi `(userId, paperId)` dan `(userId, deepDiveId)` diterapkan melalui **partial unique indexes** di raw SQL migration (`WHERE paper_id IS NOT NULL` dan `WHERE deep_dive_id IS NOT NULL`).
- **Canonical DOI & Curated Guard:** DOI dinormalisasi ke lowercase tanpa prefix `https://doi.org/`. Sinkronisasi provider dilarang menimpa metadata utama paper bila `papers.isCurated = true`.

---

## 5. Updated Prisma Schema Blueprint

Berikut blueprint `prisma/schema.prisma` lengkap untuk **Knowvia v1.1** (kompatibel Prisma 6 + PostgreSQL 16 + `pgvector`):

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

  externalIds        PaperExternalId[]
  paperAuthors       PaperAuthor[]
  paperTopics        PaperTopic[]
  outgoingRelations  PaperRelation[]    @relation("SourcePaper")
  incomingRelations  PaperRelation[]    @relation("TargetPaper")
  files              PaperFile[]
  chunks             PaperChunk[]
  analysisRuns       AnalysisRun[]      @relation("SinglePaperRun")
  comparisonRuns     AnalysisRunPaper[]
  evidenceCitations  EvidenceCitation[]
  analysisQuestions  AnalysisQuestion[]
  deepDives          DeepDive[]
  collectionItems    CollectionItem[]
  notes              Note[]
  bookmarks          Bookmark[]
  readingHistory     ReadingHistory[]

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
  paperId    String  @map("paper_id") @db.Uuid
  topicId    String  @map("topic_id") @db.Uuid
  confidence Float   @default(1.0)
  source     String  @db.VarChar(64)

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

  paper           Paper?             @relation("SinglePaperRun", fields: [paperId], references: [id], onDelete: SetNull)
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
  paper       Paper       @relation(fields: [paperId], references: [id], onDelete: Cascade)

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
  paperFile         PaperFile          @relation(fields: [paperFileId], references: [id], onDelete: Cascade)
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

### 5.1 Raw SQL Tambahan dalam Initial Migration

Prisma belum mendukung partial unique index, GIN full-text index, HNSW `pgvector` index, dan `CHECK` constraint secara deklaratif. Oleh karena itu, file migrasi awal akan menyertakan SQL tambahan berikut:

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

-- 4. XOR constraints pada workspace items (tepat satu target: paper_id ATAU deep_dive_id)
ALTER TABLE notes
  ADD CONSTRAINT chk_notes_single_target
  CHECK ((paper_id IS NOT NULL AND deep_dive_id IS NULL) OR (paper_id IS NULL AND deep_dive_id IS NOT NULL));

ALTER TABLE bookmarks
  ADD CONSTRAINT chk_bookmarks_single_target
  CHECK ((paper_id IS NOT NULL AND deep_dive_id IS NULL) OR (paper_id IS NULL AND deep_dive_id IS NOT NULL));

ALTER TABLE reading_history
  ADD CONSTRAINT chk_reading_history_single_target
  CHECK ((paper_id IS NOT NULL AND deep_dive_id IS NULL) OR (paper_id IS NULL AND deep_dive_id IS NOT NULL));

-- 5. Partial unique indexes untuk mencegah duplikasi bookmark dan history per target
CREATE UNIQUE INDEX IF NOT EXISTS bookmarks_user_paper_uidx
  ON bookmarks (user_id, paper_id) WHERE paper_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS bookmarks_user_deep_dive_uidx
  ON bookmarks (user_id, deep_dive_id) WHERE deep_dive_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS reading_history_user_paper_uidx
  ON reading_history (user_id, paper_id) WHERE paper_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS reading_history_user_deep_dive_uidx
  ON reading_history (user_id, deep_dive_id) WHERE deep_dive_id IS NOT NULL;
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
    PAPER_FILES ||--o{ PAPER_CHUNKS : "split_into"
    PAPERS ||--o{ PAPER_CHUNKS : "indexed_in"

    PAPERS ||--o{ ANALYSIS_RUNS : "single_target"
    USERS ||--o{ ANALYSIS_RUNS : "requests"
    ANALYSIS_RUNS ||--o{ ANALYSIS_RUN_PAPERS : "compares"
    PAPERS ||--o{ ANALYSIS_RUN_PAPERS : "included_in"
    ANALYSIS_RUNS ||--o{ ANALYSIS_SECTIONS : "produces"
    ANALYSIS_SECTIONS ||--o{ EVIDENCE_CITATIONS : "cites"
    PAPERS ||--o{ EVIDENCE_CITATIONS : "grounded_in"
    PAPER_CHUNKS ||--o{ EVIDENCE_CITATIONS : "links_chunk"
    ANALYSIS_RUNS ||--o{ ANALYSIS_QUESTIONS : "has_qa"

    PAPERS ||--o{ DEEP_DIVES : "subject_of"
    ANALYSIS_RUNS ||--o{ DEEP_DIVES : "bootstraps"
    USERS ||--o{ DEEP_DIVES : "authors"
    USERS ||--o{ DEEP_DIVES : "reviews"
    DEEP_DIVES ||--o{ DEEP_DIVE_TRANSLATIONS : "localized_in"
    DEEP_DIVE_TRANSLATIONS ||--o{ DEEP_DIVE_SECTIONS : "contains"
    ANALYSIS_SECTIONS ||--o{ DEEP_DIVE_SECTIONS : "copied_from"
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

## 7. Updated API Design (Hanya Endpoint Terdampak)

Konvensi dasar v1.0 (`/api/v1`, standard JSON envelope `success` / `data` / `meta.requestId`, error mapping, Auth.js session & RBAC guard, Redis rate limiting) **tetap tidak berubah**. Berikut kontrak endpoint yang disesuaikan dengan revisi v1.1:

### 7.1 Public Deep Dive Read
- **`GET /api/v1/deep-dives/:slug?lang=id|en`**
  - Mengembalikan hanya Deep Dive berstatus `PUBLISHED`.
  - Jika `lang` diminta belum tersedia pada `deep_dive_translations`, fallback ke `defaultLanguage` dengan indikator `fallbackLanguage: true`.
  - Respons menyertakan:
    - `deepDive`: metadata utama + `paper` subjek + `readingTime` dari translation aktif.
    - `translation`: `{ language, title, subtitle, summary, seoTitle, seoDescription }`.
    - `sections`: array terurut berdasarkan `orderIndex`, masing-masing berisi `{ id, sectionType, orderIndex, title, simpleContent, detailedContent, academicContent }` berbentuk `ContentDocument v1`.
    - `referencedPapers`: dictionary `{ [paperId]: { id, doi, title, publicationYear, journalName, authors } }` hasil batch hydration seluruh blok `citation` pada artikel tersebut.

### 7.2 Editorial Deep Dive Management (`EDITOR` / `ADMIN`)
- **`PATCH /api/v1/admin/deep-dives/:id/translations/:language`**
  - Upsert/update metadata per bahasa (`title`, `subtitle`, `summary`, `readingTime`, `seoTitle`, `seoDescription`).
- **`PUT /api/v1/admin/deep-dives/:id/translations/:language/sections`**
  - Menyimpan/mengurutkan ulang daftar section milik suatu `translation` secara transaksional (mendukung penambahan section dengan `sectionType` berulang dan reordering).
  - Payload memvalidasi setiap `simpleContent`, `detailedContent`, dan `academicContent` memakai `ContentDocumentSchema`.
  - `editorial.service.ts` memverifikasi seluruh `paperId` & `evidenceCitationId` di dalam blok `citation` ada di database dan mencatat perubahan ke `audit_logs`.
- **`POST /api/v1/admin/deep-dives/:id/generate`**
  - Body: `{ sourceAnalysisRunId: uuid, languages: ["id", "en"] }`.
  - Memicu `editorial-processing.job.ts` untuk memetakan `analysis_sections` + `evidence_citations` menjadi blok `ContentDocument v1`, lalu mengakhiri proses pada status **`REVIEW`** (tidak pernah `PUBLISHED`).

### 7.3 Compare Papers (`Authenticated`)
- **`POST /api/v1/research/comparisons`**
  - Body Zod: `{ paperIds: z.array(z.string().uuid()).min(2).max(3), language: z.enum(["id", "en"]) }` dengan validasi tidak ada `paperId` duplikat.
  - Membuat `analysis_runs` (`analysisType: "COMPARISON"`, `paperId: null`) dan 2–3 baris `analysis_run_papers` (`Paper A`, `Paper B`, opsional `Paper C`). Mengembalikan `202 Accepted` + `{ analysisId, status: "QUEUED" }`.
- **`GET /api/v1/research/comparisons/:id`**
  - Memverifikasi `analysisRun.userId === session.user.id` (anti-IDOR).
  - Mengembalikan daftar `papers` dengan `label` (`Paper A`/`B`/`C`), daftar `sections` lengkap dengan `metadata.perPaper[]`, serta `evidenceCitations` yang masing-masing terikat ke `paperId` sumbernya.

### 7.4 Personal Notes (`Authenticated`)
- **`POST /api/v1/me/notes` & `PATCH /api/v1/me/notes/:id`**
  - Body: `{ paperId?: uuid, deepDiveId?: uuid, content: string (1..20000) }` dengan aturan Zod XOR (`paperId` atau `deepDiveId` saat create). `content` disimpan sebagai Markdown ringan `TEXT`.

---

## 8. Updated Folder Structure (Delta Minimal dari v1.0)

Seluruh struktur `d:/Website/research-platform` pada v1.0 dipertahankan, dengan penambahan **2 sub-folder ringan** untuk Content Engine:

```text
src/
├── components/
│   └── deep-dive/
│       ├── DepthToggle.tsx
│       ├── EvidencePopover.tsx
│       ├── SectionNav.tsx
│       └── blocks/                     # [NEW v1.1] Renderer 12 tipe blok JSONB
│           ├── BlockRenderer.tsx
│           ├── CitationBlock.tsx
│           ├── ChartBlock.tsx
│           ├── MathBlock.tsx
│           └── TableBlock.tsx
└── lib/
    └── content/                        # [NEW v1.1] Content Engine schemas & pure helpers
        ├── content-blocks.schema.ts    # Zod discriminated union + extractCitedPaperIds()
        ├── content-blocks.mapper.ts    # Konversi Markdown AI -> ContentDocument v1
        └── content-blocks.migrator.ts  # Evolusi versi dokumen (v1 -> future v2)
```

---

## 9. Implementation Considerations & Future Considerations

### 9.1 Implementation Considerations
1. **Transactional Section Reordering:** Saat editor mengubah urutan section pada `PUT .../sections`, `editorial.repository.ts` menjalankan update `orderIndex` dalam satu transaksi Prisma `prisma.$transaction`. Karena `[translationId, orderIndex]` tidak memakai unique constraint, tidak terjadi error kolisi sementara saat menukar dua urutan.
2. **Batch Hydration untuk Blok Sitasi:** Jangan melakukan query database di dalam loop blok saat merender Deep Dive. Gunakan `extractCitedPaperIds(sections)` untuk mengambil daftar unik `paperId`, lakukan 1 query `papers.findMany({ where: { id: { in: ids } }, include: ... })`, lalu teruskan map hasilnya ke `BlockRenderer`.
3. **Sanitasi Render Markdown & Math:** Blok `paragraph`, `list`, dan `callout` hanya mendukung inline Markdown ringan tanpa HTML mentah (hindari `dangerouslySetInnerHTML` tanpa sanitasi). Blok `math` dirender menggunakan KaTeX dengan `throwOnError: false` dan `strict: "warn"`.
4. **Cutover Embedding di Phase 3:** Ketika mengganti `AI_PROVIDER=mock` ke provider embedding real (tetap berdimensi `1536`), jalankan job backfill untuk mengganti baris `paper_chunks` yang masih memiliki `embeddingModel = "mock-embed-1536"`.
5. **Kompatibilitas Windows Development:**
   - Gunakan `crypto.scrypt` bawaan Node.js untuk hashing password (menghindari masalah native addon `bcrypt`).
   - Gunakan `unpdf` untuk ekstraksi teks PDF pure-JS pada worker BullMQ.
   - Pastikan **Docker Desktop** terpasang dan running sebelum mengeksekusi `docker compose up -d` di Phase 1 (atau arahkan `.env` ke layanan managed).

### 9.2 Future Considerations (Eksplisit di Luar Scope MVP)
Fitur berikut dicatat untuk iterasi pasca-MVP dan **tidak dibangun** pada Phase 1–6:
- Dukungan multi-model embedding dengan tabel/kolom vector terpisah per dimensi.
- Visualisasi interaktif **Knowledge Graph** berbasis `paper_relations`.
- Perbandingan lebih dari 3 paper dengan evidence matrix interaktif.
- Collaborative real-time editing (CRDT/Yjs) pada editor Deep Dive.
- Sistem plugin custom block di luar 12 blok standar.
- Search engine eksternal terpisah (Elasticsearch/Typesense).

---

## 10. Updated Phase 1 Checklist

Checklist berikut siap dieksekusi setelah konfirmasi persetujuan dokumen v1.1:

- [ ] **1. Inisialisasi Proyek Knowvia (`d:/Website/research-platform`)**
  - Setup Next.js 15 App Router, React 19, TypeScript strict, Tailwind CSS v4, shadcn/ui, ESLint, Vitest, Playwright, `next-intl`, Pino.
  - Terapkan identitas **Knowvia** (*A pathway to knowledge.*) pada layout, metadata, dan `messages/id.json` + `messages/en.json`.
- [ ] **2. Infrastruktur Lokal & Environment**
  - Buat `docker-compose.yml` (`pgvector/pgvector:pg16`, `redis:7-alpine`, `minio`, `minio-init`) dan `.env.example` + `src/config/env.ts` (Zod).
  - *Prasyarat mesin:* Pastikan Docker Desktop aktif atau isi `.env` dengan instance eksternal.
- [ ] **3. Database Schema v1.1 & Initial Migration**
  - Implementasikan `prisma/schema.prisma` v1.1 lengkap (30 tabel, `deep_dive_sections` terhubung ke `translationId`, `embeddingModel`, `analysis_run_papers.label`, `topics.nameId/nameEn`, `audit_logs`).
  - Tambahkan raw SQL migration (`CREATE EXTENSION vector`, index `HNSW`, index `GIN`, `CHECK` constraints XOR & no-self-relation, partial unique indexes).
- [ ] **4. Content Engine (`src/lib/content/`) & Seed Data**
  - Implementasikan `content-blocks.schema.ts` (12 tipe blok + validasi ID unik + `extractCitedPaperIds`), `content-blocks.mapper.ts`, dan `content-blocks.migrator.ts`.
  - Implementasikan `prisma/seed.ts`: roles (`USER`, `EDITOR`, `ADMIN`), akun demo, topik bilingual, 3 sample papers, 2 Deep Dives berstatus `PUBLISHED` lengkap dalam bahasa `id` & `en` menggunakan `ContentDocument v1` JSONB (termasuk contoh pengulangan `sectionType`, blok `table`, `callout`, `math`, dan `citation`).
- [ ] **5. Core Infrastructure & API Foundation**
  - Prisma singleton + `pgvector` parameterized repository helper, Redis + rate limiter, S3/MinIO adapter, BullMQ queue skeleton, `MockAIProvider`, `withApiHandler` + `GET /api/v1/health`.
- [ ] **6. Auth.js v5 & RBAC**
  - Credentials (`crypto.scrypt`) + Google OAuth, `PrismaAdapter` + JWT strategy, re-check RBAC DB untuk `/api/v1/admin/*`, halaman `[locale]/login` & `[locale]/register`.
- [ ] **7. Public UI Foundation (Explore & Deep Dive Reader)**
  - Halaman `/[locale]` (Explore Knowvia: search by question/keyword, topik, trending, featured Deep Dives) dan `/[locale]/deep-dive/[slug]` dengan **Depth Toggle (`Simple` / `Detailed` / `Academic`)** + `BlockRenderer` + batch hydration `referencedPapers`.
- [ ] **8. Verification Gate Phase 1**
  - `pnpm typecheck` & `pnpm lint` -> 0 errors.
  - `pnpm prisma migrate deploy` & `pnpm prisma db seed` -> sukses.
  - `GET /api/v1/health` -> `{ success: true, data: { db: "ok", redis: "ok" } }`.
  - `pnpm test` (unit tests: `ContentDocumentSchema` 12 blok & duplikat ID, canonical DOI, `scrypt` password hashing, RBAC, API envelope, `MockAIProvider`) -> 100% pass.
  - Smoke check UI: ganti `ID <-> EN`, baca Deep Dive dengan 3 kedalaman & blok JSONB, login Credentials, dan verifikasi akses `/admin` ditolak untuk role `USER`.
