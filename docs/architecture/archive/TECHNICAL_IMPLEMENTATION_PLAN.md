# TECHNICAL IMPLEMENTATION PLAN (v1.0)
## Research Discovery & Exploration Platform

**Versi:** 1.0  
**Tanggal:** 2026-12-14  
**Status:** Siap untuk Review & Eksekusi Phase 1  
**Target Direktori Proyek:** `d:/Website/research-platform`  
**Bahasa Produk:** Indonesian (`id`, default) & English (`en`)

---

## 1. Ringkasan Keputusan Teknis & Kesiapan Environment

Dokumen ini merupakan cetak biru teknis (*Technical Implementation Plan*) untuk membangun **Research Discovery, Scientific Knowledge & AI Analysis Platform** berdasarkan **PRD v1.0**.

| Aspek | Keputusan Teknis |
|---|---|
| **Direktori Proyek** | `d:/Website/research-platform` (Modular Monolith) |
| **Stack Utama** | Next.js 15 (App Router, React 19, TypeScript strict), Tailwind CSS v4, shadcn/ui, Prisma 6, Zod, Recharts |
| **Database & Vector Search** | PostgreSQL 16 + ekstensi `pgvector` |
| **Cache, Queue & Rate Limit** | Redis 7 + BullMQ + `ioredis` (worker berjalan pada proses terpisah `src/jobs/worker.ts`) |
| **Object Storage** | S3-compatible storage (lokal via MinIO; produksi via AWS S3 / Cloudflare R2) |
| **Infrastruktur Lokal** | Docker Compose (`postgres`, `redis`, `minio`, `minio-init`) |
| **Package Manager** | `pnpm` (terdeteksi aktif pada mesin lokal dengan Node `v24.16.0` & npm `11.17.0`) |
| **Autentikasi** | Auth.js v5 (`PrismaAdapter`, JWT session + re-check RBAC di database untuk mutasi privileged), **Credentials (Email + Password)** & **Google OAuth** |
| **AI Provider Awal** | Abstraksi `AIProvider` penuh dengan `MockAIProvider` deterministik untuk Phase 1–2 & testing; provider LLM real dipasang pada Phase 3 tanpa mengubah business logic |
| **Internationalization** | `next-intl` dengan routing `[locale]` (`id` sebagai default, `en`) |
| **Testing & Observability** | Vitest (unit & integration), Playwright (E2E), Pino structured JSON logging + `requestId` |

> **Catatan Kesiapan Environment Lokal:** Hasil pengecekan awal pada mesin ini menunjukkan `Node v24.16.0`, `npm 11.17.0`, dan `pnpm` sudah terpasang, sedangkan perintah `docker` dan `psql` belum terdeteksi pada `PATH`. Sebelum menjalankan `docker compose up -d` pada eksekusi Phase 1, pastikan **Docker Desktop** sudah terpasang dan berjalan (atau siapkan connection string instance eksternal pada `.env`).

---

## 2. Audit PRD v1.0 & Resolusi Celah Teknis

Sebelum memasuki tahap implementasi schema dan API, berikut delapan celah/ambiguitas dari PRD v1.0 yang telah diidentifikasi dan diselesaikan pada desain teknis ini:

| # | Temuan di PRD v1.0 | Resolusi di Technical Plan |
|---|---|---|
| 1 | Tabel `users` (PRD Sec 7.1) belum memiliki kolom password, padahal Auth.js menggunakan Credentials (Email + Password). | Tambahkan `passwordHash String?` (nullable untuk pengguna Google OAuth) serta tabel `verification_tokens`. Hashing menggunakan `crypto.scrypt` bawaan Node.js agar aman dan bebas kendala kompilasi native di Windows. |
| 2 | Auth.js v5 dengan provider `Credentials` tidak mendukung strategi database session murni secara default. | Gunakan `session: { strategy: "jwt" }` dikombinasikan dengan `PrismaAdapter` untuk user/OAuth, simpan `userId` & `roles` pada token, lalu lakukan verifikasi ulang role ke database pada seluruh endpoint `/api/v1/admin/*` agar pencabutan hak akses Editor/Admin langsung berlaku. |
| 3 | `analysis_runs` hanya memiliki satu `paperId`, padahal PRD memiliki fitur `Compare Papers` (multi-paper) dan `Ask the Paper` (`POST /research/analyses/:id/questions`). | Jadikan `analysis_runs.paperId` nullable untuk mode perbandingan, tambahkan tabel pivot `analysis_run_papers` (2–5 paper per comparison), dan tambahkan tabel `analysis_questions` untuk menyimpan riwayat tanya-jawab beserta sitasi chunk yang dapat diaudit. |
| 4 | Modul Deep Dive (PRD Sec 2.3) memiliki 14 bagian, sedangkan enum `analysis_sections.sectionType` (PRD Sec 7.5) hanya 12 tipe. | Pertahankan 12 enum untuk AI `analysis_sections`; tambahkan 2 tipe editorial (`RELATED_RESEARCH`, `REFERENCES`) pada enum `DeepDiveSectionType` yang dirangkai otomatis dari `paper_relations` & `evidence_citations` lalu dapat disunting editor. |
| 5 | `deep_dive_translations` hanya memiliki satu field `content`, berisiko menghilangkan struktur 3 tingkat kedalaman (`Simple`/`Detailed`/`Academic`) pada bahasa kedua. | Tambahkan kolom `language` (`'id' \| 'en'`) pada `deep_dive_sections` dengan unique key `(deepDiveId, language, sectionType)`. Tabel `deep_dive_translations` menyimpan metadata & SEO per bahasa (`title`, `subtitle`, `summary`, `seoTitle`, `seoDescription`). |
| 6 | PRD mewajibkan audit log editorial dan system logs (PRD Sec 4, 8.11, 15), namun definisi tabelnya belum tercantum di Sec 7. | Tambahkan tabel `audit_logs` (`actorUserId`, `action`, `entityType`, `entityId`, `beforeState`, `afterState`, `requestId`, `createdAt`) yang wajib ditulis pada setiap transisi status editorial dan aksi admin. |
| 7 | `paper_chunks.embedding` memakai `pgvector`, yang belum didukung penuh oleh query builder standar Prisma. | Definisikan kolom `Unsupported("vector(1536)")?` di `prisma/schema.prisma`, aktifkan ekstensi `vector` serta index `HNSW` melalui raw SQL migration, dan enkapsulasi query cosine similarity (`<=>`) via parameterized `$queryRaw` di `chunk.repository.ts`. |
| 8 | PRD (Sec 6 & 11) mensyaratkan job panjang tidak bergantung pada HTTP request, sementara Next.js Route Handlers tidak cocok menjalankan worker loop BullMQ. | Pisahkan runtime: **Next.js App** bertindak sebagai BullMQ producer (`queue.add`), sedangkan **`src/jobs/worker.ts`** dijalankan sebagai proses worker terpisah yang mengimpor domain service yang sama (`pnpm dev:all` menjalankan keduanya saat development). |

---

## 3. Arsitektur Sistem & Alur Runtime

```mermaid
flowchart TD
    Client["Browser Client (ID / EN)"] --> NextWeb["Next.js 15 App Router (SSR & UI)"]
    Client --> NextAPI["Next.js Route Handlers (/api/v1/*)"]

    NextWeb --> Modules["Domain Services (src/modules/*)"]
    NextAPI --> AuthGuard["Auth.js v5 + RBAC + Zod + Rate Limiter"]
    AuthGuard --> Modules

    Modules --> Prisma["Prisma ORM + Raw pgvector Repository"]
    Modules --> S3["S3 Storage Adapter (MinIO / R2 / AWS)"]
    Modules --> QueueProd["BullMQ Queue Producer"]
    Modules --> Providers["Research Provider Adapters"]

    QueueProd --> Redis["Redis 7 (Queue + Rate Limit + Cache)"]
    Redis --> Worker["Dedicated BullMQ Worker (src/jobs/worker.ts)"]

    Worker --> Modules
    Worker --> AIAdapter["AIProvider Interface (MockAIProvider -> Real LLM)"]
    Worker --> PDFExt["PDF Extractor (unpdf) + Chunker"]
    Worker --> S3

    Prisma --> PG["PostgreSQL 16 + pgvector"]
    S3 --> MinIO["MinIO Object Storage"]

    Providers --> OpenAlex["OpenAlex"]
    Providers --> S2["Semantic Scholar"]
    Providers --> Crossref["Crossref"]
    Providers --> PubMed["PubMed"]
    Providers --> Unpaywall["Unpaywall"]
```

### Aturan Batas Modular Monolith
1. **Route Handlers / Pages (`src/app/`)** tidak boleh mengimpor atau memanggil `prisma` secara langsung; seluruh akses data melewati `controller` / `service` di `src/modules/<domain>/`.
2. **Repository (`*.repository.ts`)** hanya bertanggung jawab atas query database; tidak boleh memuat aturan bisnis, pengecekan otorisasi, atau pemanggilan provider eksternal.
3. **Service (`*.service.ts`)** memegang business logic, validasi kepemilikan resource (anti-IDOR), validasi state machine, serta pencatatan `audit_logs`.
4. **Infrastructure (`src/infrastructure/`)** bersifat swappable melalui interface (`AIProvider`, `StorageProvider`, `PaperProviderAdapter`, `MalwareScanner`).

---

## 4. Infrastruktur Lokal (`docker-compose.yml` & `.env.example`)

### Layanan Docker Compose
| Service | Image | Port Lokal | Fungsi |
|---|---|---|---|
| `postgres` | `pgvector/pgvector:pg16` | `5432` | Database utama PostgreSQL + ekstensi `vector` untuk semantic search |
| `redis` | `redis:7-alpine` | `6379` | Broker BullMQ, sliding-window rate limiter, & cache hasil pencarian |
| `minio` | `minio/minio:latest` | `9000` (S3 API), `9001` (Console) | Object storage lokal kompatibel S3 |
| `minio-init` | `minio/mc:latest` | — | Inisialisasi otomatis bucket privat `research-uploads` & bucket publik `research-media` |

### Konfigurasi `.env.example`
- **App & Locale:** `NEXT_PUBLIC_APP_URL`, `DEFAULT_LOCALE=id`, `NODE_ENV`
- **Database:** `DATABASE_URL=postgresql://research:research@localhost:5432/research_platform`
- **Auth.js:** `AUTH_SECRET`, `AUTH_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
- **Redis:** `REDIS_URL=redis://localhost:6379`
- **S3 / MinIO:** `S3_ENDPOINT=http://localhost:9000`, `S3_REGION=us-east-1`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET_UPLOADS=research-uploads`, `S3_BUCKET_MEDIA=research-media`, `S3_FORCE_PATH_STYLE=true`
- **AI Abstraction:** `AI_PROVIDER=mock` (siap diganti di Phase 3), `AI_MODEL_DEFAULT=mock-research-v1`, `AI_EMBEDDING_DIM=1536`, `AI_PROMPT_VERSION=v1.0.0`
- **Research Providers:** `OPENALEX_MAILTO`, `CROSSREF_MAILTO`, `UNPAYWALL_EMAIL`, `SEMANTIC_SCHOLAR_API_KEY` (opsional), `PUBMED_API_KEY` (opsional)

---

## 5. Desain Database & Prisma Schema Blueprint

Seluruh primary key menggunakan `UUID` (`@default(uuid())`), seluruh timestamp disimpan dalam UTC (`Timestamptz`), dan bahasa menggunakan kode ISO `'id'` / `'en'`.

### 5.1 Tujuh Domain & Struktur Tabel

1. **Identity & Access**
   - `users`: `id`, `name`, `email` (unique), `emailVerified`, `passwordHash?`, `image?`, `preferredLanguage` (`"id"` default), `createdAt`, `updatedAt`
   - `accounts`: standar Auth.js, unique `(provider, providerAccountId)`
   - `sessions`, `verification_tokens`: standar Auth.js
   - `roles`: `id`, `name` (unique enum: `USER`, `EDITOR`, `ADMIN`), `description`
   - `user_roles`: composite PK `(userId, roleId)`

2. **Research Metadata & Topics**
   - `papers`: `id`, `doi` (nullable, unique — disimpan dalam bentuk canonical lowercase tanpa prefix URL), `title`, `abstract?`, `publicationYear?`, `publicationDate?`, `publisher?`, `journalName?`, `paperType?`, `language?`, `citationCount` (default `0`), `openAccess` (default `false`), `landingPageUrl?`, `isCurated` (default `false`), `createdAt`, `updatedAt`
   - `paper_external_ids`: `id`, `paperId`, `provider` (enum: `OPENALEX`, `SEMANTIC_SCHOLAR`, `CROSSREF`, `PUBMED`, `UNPAYWALL`, `USER_UPLOAD`), `externalId`, `sourceUrl?`, `lastSyncedAt` — unique `(provider, externalId)`
   - `authors`: `id`, `name`, `normalizedName`, `orcid?` (unique nullable), `affiliation?`
   - `paper_authors`: `(paperId, authorId)` unique, `authorOrder`, `isCorresponding`
   - `topics`: `id`, `name`, `nameEn?`, `slug` (unique), `description?`, `descriptionEn?`, `parentId?` (self-relation), `createdAt`
   - `paper_topics`: `(paperId, topicId)` unique, `confidence`, `source`

3. **Research Relationships & Paper Files**
   - `paper_relations`: `id`, `sourcePaperId`, `targetPaperId`, `relationType` (`CITES`, `CITED_BY`, `RELATED`, `SUPPORTS`, `CONTRADICTS`, `EXTENDS`), `evidenceSource`, `confidence`, `verifiedById?`, `verifiedAt?`, `createdAt` — unique `(sourcePaperId, targetPaperId, relationType)` *(catatan: relasi `SUPPORTS` dan `CONTRADICTS` wajib memiliki bukti terverifikasi)*
   - `paper_files`: `id`, `paperId`, `storageKey` (unique), `originalFilename`, `mimeType`, `fileSize`, `checksumSha256`, `accessType` (`OPEN_ACCESS`, `USER_UPLOAD`, `PUBLIC_DOMAIN`, `RESTRICTED_REFERENCE`), `license?`, `scanStatus` (`PENDING`, `CLEAN`, `REJECTED`), `uploadedBy?`, `createdAt`

4. **AI Analysis & Evidence (RAG)**
   - `analysis_runs`: `id`, `paperId?`, `userId?`, `analysisType` (`PAPER_ANALYSIS`, `COMPARISON`, `CRITICAL_REVIEW`, `CUSTOM_QUESTION`), `status` (`QUEUED`, `PROCESSING`, `COMPLETED`, `FAILED`, `CANCELLED`), `modelProvider`, `modelName`, `promptVersion`, `language`, `tokenUsage Json?`, `errorMessage?`, `startedAt?`, `completedAt?`, `createdAt`
   - `analysis_run_papers`: `id`, `analysisRunId`, `paperId`, `orderIndex` — unique `(analysisRunId, paperId)`
   - `analysis_sections`: `id`, `analysisRunId`, `sectionType` (12 enum PRD: `RESEARCH_QUESTION`, `BACKGROUND`, `OBJECTIVE`, `HYPOTHESIS`, `METHODOLOGY`, `SAMPLE`, `FINDINGS`, `STATISTICS`, `INTERPRETATION`, `LIMITATIONS`, `CRITICAL_ANALYSIS`, `IMPLICATIONS`), `simpleContent`, `detailedContent`, `academicContent`, `metadata Json?`, `createdAt` — unique `(analysisRunId, sectionType)`
   - `paper_chunks`: `id`, `paperId`, `paperFileId`, `section?`, `content`, `pageNumber?`, `chunkIndex`, `embedding Unsupported("vector(1536)")?`, `metadata Json?`
   - `evidence_citations`: `id`, `analysisSectionId`, `paperId`, `paperChunkId?`, `pageNumber?`, `quote`, `claim`, `verificationStatus` (`PENDING`, `VERIFIED`, `UNVERIFIED`, `REJECTED`), `createdAt`
   - `analysis_questions`: `id`, `analysisRunId`, `paperId`, `userId`, `question`, `answer`, `citations Json`, `insufficientEvidence Boolean`, `modelProvider`, `modelName`, `promptVersion`, `createdAt`

5. **Editorial Publishing & Audit**
   - `deep_dives`: `id`, `paperId`, `slug` (unique), `defaultLanguage`, `status` (`DRAFT`, `PROCESSING`, `REVIEW`, `REVISION`, `APPROVED`, `PUBLISHED`, `ARCHIVED`), `coverImage?`, `readingTime?`, `isFeatured Boolean`, `authorId`, `reviewerId?`, `publishedAt?`, `createdAt`, `updatedAt`
   - `deep_dive_translations`: `id`, `deepDiveId`, `language`, `title`, `subtitle?`, `summary?`, `seoTitle?`, `seoDescription?` — unique `(deepDiveId, language)`
   - `deep_dive_sections`: `id`, `deepDiveId`, `language`, `sectionType` (14 enum: 12 tipe analisis + `RELATED_RESEARCH` + `REFERENCES`), `orderIndex`, `simpleContent`, `detailedContent`, `academicContent`, `analysisSectionId?` — unique `(deepDiveId, language, sectionType)`
   - `editorial_reviews`: `id`, `deepDiveId`, `reviewerId`, `fromStatus`, `toStatus`, `comments`, `createdAt`
   - `audit_logs`: `id`, `actorUserId?`, `action`, `entityType`, `entityId`, `beforeState Json?`, `afterState Json?`, `requestId?`, `createdAt`

6. **User Workspace**
   - `collections`: `id`, `userId`, `name`, `description?`, `visibility` (`PRIVATE`, `PUBLIC`), `createdAt`, `updatedAt`
   - `collection_items`: `id`, `collectionId`, `paperId`, `addedAt` — unique `(collectionId, paperId)`
   - `notes`: `id`, `userId`, `paperId?`, `deepDiveId?`, `content`, `createdAt`, `updatedAt`
   - `bookmarks`: `id`, `userId`, `paperId?`, `deepDiveId?`, `createdAt` *(ditambah partial unique index via migration agar tidak duplikat)*
   - `reading_history`: `id`, `userId`, `paperId?`, `deepDiveId?`, `lastReadAt`

### 5.2 Strategi Index & Integritas Data
- **B-tree Indexes:** `papers(doi)`, `papers(publicationYear)`, `papers(citationCount)`, `authors(normalizedName)`, `topics(slug)`, `deep_dives(slug)`, `deep_dives(status, publishedAt)`, `analysis_runs(userId, createdAt)`, `analysis_runs(status)`, `audit_logs(entityType, entityId, createdAt)`.
- **Full-Text Search Index:** PostgreSQL GIN `to_tsvector` pada `papers(title, abstract)` sebagai fallback pencarian lokal yang cepat.
- **Vector Index:** `HNSW` (`vector_cosine_ops`) pada `paper_chunks(embedding)` untuk retrieval RAG yang efisien.
- **Aturan Immutability & Proteksi Data:** Sinkronisasi provider tidak boleh menimpa field editorial jika `papers.isCurated = true`, dan setiap analisis AI baru wajib membuat row `analysis_runs` baru tanpa menimpa versi sebelumnya.

---

## 6. Struktur Folder Proyek & Konvensi Module

Struktur direktori `d:/Website/research-platform` disusun mengikuti PRD Section 14:

```text
research-platform/
├── docker-compose.yml
├── .env.example
├── package.json
├── tsconfig.json
├── next.config.ts
├── vitest.config.ts
├── playwright.config.ts
├── messages/
│   ├── id.json
│   └── en.json
├── prisma/
│   ├── schema.prisma
│   ├── migrations/
│   └── seed.ts
├── src/
│   ├── app/
│   │   ├── [locale]/
│   │   │   ├── layout.tsx
│   │   │   ├── (public)/        # page.tsx (Explore), explore/, papers/[id]/, topics/[slug]/, deep-dive/[slug]/
│   │   │   ├── (auth)/          # login/, register/
│   │   │   ├── (workspace)/     # research-lab/, collections/, bookmarks/, settings/
│   │   │   └── admin/           # papers/, deep-dives/, reviews/, jobs/
│   │   └── api/
│   │       ├── auth/[...nextauth]/route.ts
│   │       └── v1/              # health/, explore/, topics/, papers/, deep-dives/, me/, research/, admin/
│   ├── components/
│   │   ├── ui/                  # shadcn/ui primitives
│   │   ├── layout/              # Navbar, LocaleSwitcher, Footer
│   │   ├── explore/             # QuestionSearchBar, TopicGrid, FeaturedDeepDives
│   │   ├── papers/              # PaperCard, CitationBadge, MetadataPanel
│   │   ├── deep-dive/           # DepthToggle (Simple/Detailed/Academic), EvidencePopover, SectionNav
│   │   ├── research/            # PdfDropzone, AnalysisProgress, AskThePaperChat, PaperCompareView
│   │   └── charts/              # Recharts statistical & citation visualizations
│   ├── modules/                 # auth, users, papers, authors, topics, discovery, analysis, evidence, editorial, collections, audit
│   ├── infrastructure/
│   │   ├── database/            # prisma.ts (singleton), pgvector helpers
│   │   ├── cache/               # redis.ts, rate-limiter.ts
│   │   ├── storage/             # storage.interface.ts, s3-storage.ts
│   │   ├── queue/               # queues.ts, connection.ts
│   │   ├── ai/                  # ai-provider.interface.ts, mock-ai.provider.ts, ai.factory.ts, prompts/
│   │   └── providers/           # provider.interface.ts, openalex/, semantic-scholar/, crossref/, pubmed/, unpaywall/
│   ├── jobs/
│   │   ├── worker.ts
│   │   ├── paper-ingestion.job.ts
│   │   ├── document-extraction.job.ts
│   │   ├── embedding.job.ts
│   │   ├── paper-analysis.job.ts
│   │   └── editorial-processing.job.ts
│   ├── lib/
│   │   ├── auth/                # auth.config.ts, auth.ts, rbac.ts, password.ts
│   │   ├── api/                 # response.ts, error-handler.ts, request-id.ts
│   │   ├── validation/          # doi.ts, file-upload.ts, pagination.ts
│   │   ├── errors/              # app-error.ts
│   │   ├── i18n/                # routing.ts, request.ts
│   │   └── logger.ts
│   ├── config/
│   │   └── env.ts
│   └── types/
└── tests/
    ├── unit/
    ├── integration/
    └── e2e/
```

### Konvensi Standar Setiap Module (`src/modules/<domain>/`)
- `<name>.types.ts`: Definisi interface & DTO internal TypeScript.
- `<name>.schema.ts`: Schema validasi Zod untuk input/query API.
- `<name>.repository.ts`: Query database Prisma / raw SQL `pgvector`.
- `<name>.service.ts`: Business logic, otorisasi kepemilikan, state transitions, dan audit logging.
- `<name>.controller.ts`: Orkestrasi request/response untuk Route Handlers.
- `<name>.mapper.ts`: Transformasi entity database ke response DTO aman (tanpa field sensitif).

---

## 7. Kontrak API v1, Keamanan, RBAC & Editorial State Machine

### 7.1 Standard API Envelope & Error Mapping
Seluruh handler di `src/app/api/v1/**` dibungkus wrapper `withApiHandler` yang menyuntikkan `requestId` (`crypto.randomUUID()`), memvalidasi payload dengan Zod, mencatat log terstruktur, dan mengembalikan format respons sesuai PRD Section 9:

- **Sukses:** `{ "success": true, "data": ..., "meta": { "requestId": "uuid", "pagination": ... } }`
- **Error:** `{ "success": false, "error": { "code": "...", "message": "...", "details": [] }, "meta": { "requestId": "uuid" } }`
- **Mapping HTTP Status & Error Code:** `VALIDATION_ERROR` (400), `UNAUTHORIZED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404), `CONFLICT` (409), `PAYLOAD_TOO_LARGE` (413), `UNSUPPORTED_MEDIA_TYPE` (415), `RATE_LIMITED` (429), `INVALID_STATE_TRANSITION` (422), `INTERNAL_ERROR` (500).

### 7.2 Matriks Endpoint Utama (`/api/v1`)
- **System:** `GET /health` (cek koneksi PostgreSQL & Redis)
- **Public Explore & Topics:** `GET /explore`, `GET /topics`, `GET /topics/:slug`, `GET /trending`, `GET /featured`
- **Public Papers:** `GET /papers` (search lokal + federasi provider + filter year/topic/author/openAccess), `GET /papers/:id`, `GET /papers/doi/:doi`, `GET /papers/:id/related`, `GET /papers/:id/citations`
- **Public Deep Dives:** `GET /deep-dives`, `GET /deep-dives/:slug`, `GET /deep-dives/:slug/related` *(hanya mengembalikan status `PUBLISHED`)*
- **Authenticated Workspace:** `GET/PATCH /me`, `GET/POST /me/collections`, `PATCH/DELETE /me/collections/:id`, `POST/DELETE /me/collections/:id/items`, `GET/POST/DELETE /me/bookmarks`, `GET/POST/PATCH/DELETE /me/notes`, `GET /me/history`
- **Authenticated Research Lab:**
  - `POST /research/uploads` (validasi MIME + magic bytes `%PDF-` + limit 25 MB + deklarasi `accessType`/`license`, upload ke MinIO, enqueue extraction + embedding)
  - `POST /research/analyses` (return `202 Accepted` + `{ analysisId, status: "QUEUED" }`)
  - `GET /research/analyses`, `GET /research/analyses/:id`, `GET /research/analyses/:id/status`, `GET /research/analyses/:id/stream` (SSE opsional)
  - `POST /research/analyses/:id/questions` (Ask the Paper berbasis RAG `paper_chunks`)
  - `POST /research/comparisons`, `GET /research/comparisons/:id`
- **Editorial & Admin (`/admin/*`):**
  - `GET/POST /admin/deep-dives`, `PATCH /admin/deep-dives/:id`, `POST /admin/deep-dives/:id/generate` (trigger AI draft -> status `PROCESSING`), `POST /admin/deep-dives/:id/review`, `POST /admin/deep-dives/:id/approve`, `POST /admin/deep-dives/:id/publish`, `POST /admin/deep-dives/:id/archive`
  - `GET /admin/jobs`, `GET /admin/audit-logs`, `GET/PATCH /admin/users/:id/roles`

### 7.3 Editorial Workflow State Machine
AI-generated content tidak pernah diizinkan langsung berstatus `PUBLISHED`.

```mermaid
stateDiagram-v2
    [*] --> DRAFT
    DRAFT --> PROCESSING : Trigger AI Draft
    DRAFT --> REVIEW : Submit Manual
    PROCESSING --> REVIEW : AI Draft Selesai
    PROCESSING --> DRAFT : AI Gagal
    REVIEW --> REVISION : Minta Revisi (Editor)
    REVIEW --> APPROVED : Setujui (Editor/Admin)
    REVISION --> REVIEW : Kirim Ulang
    REVISION --> PROCESSING : Re-run AI
    APPROVED --> PUBLISHED : Publikasi (Role Berwenang)
    APPROVED --> REVISION : Tarik untuk Revisi
    PUBLISHED --> ARCHIVED : Arsipkan
    PUBLISHED --> REVISION : Unpublish / Edit
    ARCHIVED --> DRAFT : Pulihkan Draft
```

### 7.4 Kontrol Keamanan Inti
- **Anti-IDOR:** Seluruh akses `collections`, `notes`, `bookmarks`, `paper_files (USER_UPLOAD)`, `analysis_runs`, dan `analysis_questions` wajib memfilter `userId === session.user.id`.
- **PDF Upload Security:** Validasi ukuran ≤ 25 MB, verifikasi magic bytes `%PDF-`, hitung SHA-256, lewati adapter `MalwareScanner`, simpan pada bucket privat, dan hanya terbitkan signed URL berumur singkat (TTL 5 menit) setelah pemeriksaan otorisasi.
- **Rate Limiting (Redis):** Batas ketat untuk auth (`10 req/menit/IP`), AI analysis (`5 job/jam/user`), dan Ask the Paper (`30 req/jam/user`).

---

## 8. Abstraksi AI Engine & Strategi `MockAIProvider`

### Interface `AIProvider` (`src/infrastructure/ai/ai-provider.interface.ts`)
```typescript
export interface GenerateInput<T = string> {
  task: "PAPER_ANALYSIS" | "ASK_PAPER" | "COMPARISON" | "EDITORIAL_DRAFT";
  language: "id" | "en";
  promptVersion: string;
  systemPrompt: string;
  userPrompt: string;
  contextChunks?: Array<{ id: string; pageNumber?: number; content: string }>;
  outputSchema?: unknown;
}

export interface GenerateResult<T = string> {
  output: T;
  modelProvider: string;
  modelName: string;
  promptVersion: string;
  usage: { inputTokens: number; outputTokens: number };
  latencyMs: number;
}

export interface AIProvider {
  readonly providerName: string;
  generate<T = string>(input: GenerateInput<T>): Promise<GenerateResult<T>>;
  embed(input: { texts: string[] }): Promise<{ embeddings: number[][]; modelName: string }>;
}
```

### Desain `MockAIProvider` (Phase 1–3 Dev & Testing)
1. **`generate()`**: Mendeteksi tipe task dan bahasa (`id`/`en`), lalu menghasilkan output terstruktur valid untuk 12 section × 3 kedalaman (`Simple`, `Detailed`, `Academic`) yang **mengambil kutipan aktual dari `contextChunks`** serta secara eksplisit menandai informasi yang tidak ditemukan pada sumber.
2. **`embed()`**: Menghasilkan vektor deterministik 1536-dimensi ternormalisasi (berbasis hash token/n-gram) sehingga query cosine similarity `pgvector` pada **Ask the Paper** berfungsi nyata secara lokal tanpa API key LLM eksternal.
3. **Transisi Phase 3**: Penambahan provider real (misalnya Gemini, OpenAI, atau OpenRouter) hanya memerlukan satu adapter baru dan perubahan `AI_PROVIDER` di `.env` tanpa menyentuh `analysis.service.ts` maupun BullMQ worker.

### Desain Queue BullMQ
| Queue | Concurrency | Retry & Backoff | Timeout |
|---|---|---|---|
| `paper-ingestion` | 5 | 3x exponential (`2s`) | 60s |
| `document-extraction` | 3 | 2x exponential (`5s`) | 120s |
| `embedding-generation` | 3 | 3x exponential (`5s`) | 120s |
| `paper-analysis` | 2 | 2x exponential (`10s`) | 300s |
| `editorial-processing` | 2 | 2x exponential (`10s`) | 300s |

---

## 9. Roadmap Eksekusi Bertahap (Phase 1 – Phase 6)

### Phase 1 — Foundation *(Target Eksekusi Pertama)*
**Deliverables:**
1. Inisialisasi proyek `d:/Website/research-platform` (Next.js 15 App Router, TypeScript strict, Tailwind CSS v4, shadcn/ui, ESLint, Vitest, Playwright).
2. Konfigurasi `docker-compose.yml` (`postgres+pgvector`, `redis`, `minio`, `minio-init`), `.env.example`, dan `src/config/env.ts` (Zod).
3. `prisma/schema.prisma` lengkap seluruh 7 domain + migrasi awal (aktivasi ekstensi `vector` & index `HNSW`) + `prisma/seed.ts` (roles, topik bilingual, akun demo Admin/Editor/User, 3 sample papers, 2 published Deep Dives bilingual 3 kedalaman).
4. Auth.js v5 (Credentials + Google OAuth), halaman `[locale]/login` & `[locale]/register`, middleware proteksi `(workspace)` & `admin`, serta helper RBAC.
5. i18n `next-intl` (`id` & `en`) lengkap dengan Locale Switcher serta `messages/id.json` dan `messages/en.json`.
6. Infrastruktur inti: Prisma singleton, Redis client + rate limiter, S3/MinIO adapter, BullMQ queue skeleton, `MockAIProvider`, Pino logger, dan `withApiHandler` + `GET /api/v1/health`.
7. UI Dasar & Explore Landing Page (`/[locale]` dan `/[locale]/explore`) + halaman detail Deep Dive dengan **Depth Toggle (`Simple` / `Detailed` / `Academic`)**.

**Verification Gate Phase 1:**
- `pnpm typecheck` & `pnpm lint` -> 0 errors.
- `docker compose up -d` -> seluruh container healthy.
- `pnpm prisma migrate deploy` & `pnpm prisma db seed` -> sukses.
- `GET /api/v1/health` -> `{ success: true, data: { db: "ok", redis: "ok" } }`.
- `pnpm test` (unit test canonical DOI, password hashing, RBAC, API envelope, `MockAIProvider`) -> 100% pass.
- Smoke test UI: toggle `ID <-> EN`, Explore, switch 3 kedalaman Deep Dive, register/login Credentials, dan akses `/admin` ditolak untuk role `USER`.

### Phase 2 — Research Discovery & Library
- Adapter provider eksternal (`OpenAlex`, `Crossref`, `Semantic Scholar`, `PubMed`, `Unpaywall`) dengan timeout, retry, dan normalisasi metadata.
- Deduplikasi paper & canonical DOI (`paper.service.ts`) dengan proteksi metadata terkurasi (`isCurated`).
- UI & API **Research Library** (`/[locale]/papers`, `/[locale]/papers/[id]`, `/[locale]/topics/[slug]`): search federasi, filter lengkap, lookup DOI, sitasi, dan related papers.
- Job `paper-ingestion.job.ts`.
- **Gate:** Integration test normalisasi/deduplikasi multi-provider & E2E search -> filter -> paper detail.

### Phase 3 — Research Lab & AI Analysis Pipeline
- Upload PDF berizin (`POST /api/v1/research/uploads`) ke MinIO privat dengan validasi magic bytes, size limit, checksum, deklarasi lisensi, dan signed URL.
- Worker pipeline (`src/jobs/worker.ts`): `document-extraction.job.ts` (`unpdf`) -> `embedding.job.ts` (`paper_chunks` + `pgvector`) -> `paper-analysis.job.ts` (12 section × 3 kedalaman + `evidence_citations`).
- Integrasi **Real AI Provider** berdampingan dengan `MockAIProvider`.
- UI **Research Lab** (`/[locale]/research-lab`): upload PDF, progres job real-time, tampilan 3 kedalaman, panel sitasi bukti, riwayat versi analisis, dan export catatan (Markdown/JSON).
- **Gate:** Integration test pipeline penuh, pengujian anti-IDOR antar user, dan verifikasi immutability versi analisis.

### Phase 4 — Editorial & Deep Dive Publishing
- Editorial API (`/api/v1/admin/deep-dives/*`) dengan state machine ketat, guard role `EDITOR`/`ADMIN`, dan audit log.
- Job `editorial-processing.job.ts` (draft AI selalu berhenti pada status `REVIEW`).
- Admin & Editor UI (`/[locale]/admin/deep-dives`, `/[locale]/admin/reviews`): editor 14 section × 3 kedalaman × 2 bahasa (`ID`/`EN`), verifikasi `evidence_citations`, panel komentar review, dan transisi status.
- SEO dinamis (`generateMetadata`, `sitemap.ts`, `robots.ts`, JSON-LD `ScholarlyArticle`).
- **Gate:** Unit test seluruh transisi state machine (termasuk penolakan transisi ilegal) & E2E alur editorial sampai tampil di Explore publik.

### Phase 5 — Personal Workspace & Ask the Paper
- Workspace API & UI (`/[locale]/collections`, `/[locale]/bookmarks`, `/[locale]/settings`): koleksi, bookmark, catatan penelitian, reading history, dan preferensi bahasa.
- **Ask the Paper** (`POST /api/v1/research/analyses/:id/questions`): RAG retrieval `pgvector` dengan guard anti-halusinasi (`insufficientEvidence: true` bila skor di bawah threshold) + sitasi halaman/kutipan.
- **Compare Papers** (MVP: membandingkan 2–3 paper secara terstruktur).
- **Gate:** Test RAG Ask the Paper (terjawab dengan sitasi vs bukti tidak cukup) & E2E journey user workspace.

### Phase 6 — Stabilization, Security & Observability
- Hardening keamanan: HTTP security headers, audit IDOR seluruh endpoint privat, validasi rate limit, dan uji beban BullMQ.
- Dashboard observability ringan di `/admin/jobs` (queue backlog, failed jobs, retry trigger, AI token usage, citation verification rate, audit logs).
- Full test suite (Vitest + Playwright) & dokumentasi deployment produksi.
- *Iterasi Lanjutan (Post-MVP):* Visualisasi interaktif **Knowledge Graph** berbasis tabel `paper_relations` dan advanced multi-paper evidence matrix.

---

## 10. Checklist Pra-Eksekusi Phase 1

Sebelum memulai penulisan kode Phase 1, pastikan dua hal berikut telah dikonfirmasi:
1. **Nama brand/platform sementara di UI** (misalnya `Telisik`, `RisetLab`, atau `Research Platform`).
2. **Kesiapan Docker Desktop lokal** pada Windows untuk menjalankan `postgres` (`pgvector`), `redis`, dan `minio` (atau menggunakan kredensial database/Redis/S3 eksternal di `.env`).
