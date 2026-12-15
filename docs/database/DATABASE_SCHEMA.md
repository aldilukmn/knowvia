# Dokumentasi Database Knowvia
## *A pathway to knowledge*

**Acuan Blueprint:** [TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md](../architecture/TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md)  
**ORM & Mesin Database:** Prisma ORM 6 (`prisma@6.19.3`) + PostgreSQL 16 + `pgvector`  
**Lokasi Schema:** [`prisma/schema.prisma`](../../prisma/schema.prisma)

---

## 1. Gambaran Umum Database

Lapisan database Knowvia menggunakan pendekatan **Modular Monolith** di atas satu instance **PostgreSQL 16** dengan ekstensi **`pgvector`** yang mencakup **6 domain utama**, **30 tabel/model**, dan **13 enum**:

- Seluruh primary key bertipe `UUID` (`@db.Uuid`).
- Seluruh kolom waktu memakai `TIMESTAMPTZ` (UTC) kecuali `papers.publication_date` (`DATE`).
- Bahasa menggunakan `LanguageCode` (`id` default, `en`).
- Konfigurasi runtime koneksi berada pada singleton server-only [`src/infrastructure/database/prisma.ts`](../../src/infrastructure/database/prisma.ts) yang mengambil `DATABASE_URL` dari [`src/config/env.ts`](../../src/config/env.ts) (`getServerEnv()`).

---

## 2. Daftar Seluruh 30 Model & Fungsinya

### Domain 1 — Identity & Access (6 Model)
1. `User` (`users`): Akun pengguna, preferensi bahasa (`id`/`en`), kredensial opsional, dan relasi kepemilikan data.
2. `Account` (`accounts`): Penyimpanan koneksi OAuth provider eksternal (Auth.js v5).
3. `Session` (`sessions`): Sesi autentikasi (disediakan untuk kompatibilitas adapter Auth.js).
4. `VerificationToken` (`verification_tokens`): Token verifikasi email/auth sekali pakai.
5. `Role` (`roles`): Daftar peran sistem (`USER`, `EDITOR`, `ADMIN`).
6. `UserRole` (`user_roles`): Tabel penghubung many-to-many antara `User` dan `Role`.

### Domain 2 — Research Metadata & Topics (6 Model)
7. `Paper` (`papers`): Entitas kanonis independen penelitian (DOI kanonis, judul, abstrak, tahun, jurnal, metrik sitasi, status open access, flag kurasi `isCurated`).
8. `PaperExternalId` (`paper_external_ids`): Pemetaan ID eksternal multi-provider (`OPENALEX`, `SEMANTIC_SCHOLAR`, `CROSSREF`, `PUBMED`, `UNPAYWALL`, `USER_UPLOAD`) ke satu `Paper`.
9. `Author` (`authors`): Entitas penulis dengan `normalizedName` dan ORCID unik opsional.
10. `PaperAuthor` (`paper_authors`): Relasi urutan penulis (`authorOrder`) dan penanda penulis korespondensi.
11. `Topic` (`topics`): Topik riset bilingual (`nameId`, `nameEn`, `slug`, `descriptionId`, `descriptionEn`) dengan hierarki `parentId` bertingkat.
12. `PaperTopic` (`paper_topics`): Relasi paper terhadap topik beserta tingkat keyakinan (`confidence`) dan sumber klasifikasi.

### Domain 3 — Research Relationships & Paper Files (2 Model)
13. `PaperRelation` (`paper_relations`): Relasi antarpaper (`CITES`, `CITED_BY`, `RELATED`, `SUPPORTS`, `CONTRADICTS`, `EXTENDS`) dengan sumber bukti dan verifikator opsional.
14. `PaperFile` (`paper_files`): Metadata berkas PDF di S3/MinIO (SHA-256 checksum, jenis akses, lisensi, status scan).

### Domain 4 — AI Analysis & Evidence / RAG (6 Model)
15. `AnalysisRun` (`analysis_runs`): Eksekusi analisis AI (`PAPER_ANALYSIS`, `COMPARISON`, `CRITICAL_REVIEW`, `CUSTOM_QUESTION`) dengan tracking model, provider, dan versi prompt.
16. `AnalysisRunPaper` (`analysis_run_papers`): Daftar 2–3 paper anggota mode `COMPARISON` beserta `orderIndex` (1..3) dan label (`Paper A`/`B`/`C`).
17. `AnalysisSection` (`analysis_sections`): Output terstruktur per bagian analisis (12 `AnalysisSectionType`) dalam 3 kedalaman teks + metadata komparasi JSON.
18. `PaperChunk` (`paper_chunks`): Potongan teks paper per file untuk RAG beserta kolom vektor `embedding` (`vector(1536)`).
19. `EvidenceCitation` (`evidence_citations`): Kutipan bukti terstruktur yang mengikat klaim section ke `paperId` dan `paperChunkId` beserta `verificationStatus` (`PENDING`, `VERIFIED`, `UNVERIFIED`, `REJECTED`).
20. `AnalysisQuestion` (`analysis_questions`): Riwayat tanya-jawab *Ask the Paper* beserta daftar sitasi JSON dan flag `insufficientEvidence`.

### Domain 5 — Editorial Publishing & Audit (5 Model)
21. `DeepDive` (`deep_dives`): Entitas artikel editorial utama yang terikat ke `Paper` subjek, slug unik, status alur kerja (`DRAFT`..`ARCHIVED`), serta pointer provenance opsional `sourceAnalysisRunId`.
22. `DeepDiveTranslation` (`deep_dive_translations`): Metadata, ringkasan, `readingTime`, dan SEO terpisah per bahasa (`id` dan `en`).
23. `DeepDiveSection` (`deep_dive_sections`): Bagian terurut artikel Deep Dive (14 `DeepDiveSectionType`, boleh berulang) menyimpan blok JSONB `ContentDocument v1` untuk tiga kedalaman (`simpleContent`, `detailedContent`, `academicContent`).
24. `EditorialReview` (`editorial_reviews`): Log transisi review editorial (`fromStatus` -> `toStatus`) dan komentar reviewer.
25. `AuditLog` (`audit_logs`): Jejak audit aksi sensitif (editorial, verifikasi bukti, penghapusan paper) beserta snapshot `beforeState` / `afterState`.

### Domain 6 — User Workspace (5 Model)
26. `Collection` (`collections`): Koleksi personal pengguna (`PRIVATE` / `PUBLIC`).
27. `CollectionItem` (`collection_items`): Item paper di dalam suatu koleksi.
28. `Note` (`notes`): Catatan pribadi pada salah satu target (`paperId` XOR `deepDiveId`).
29. `Bookmark` (`bookmarks`): Penanda simpan paper atau Deep Dive (`paperId` XOR `deepDiveId`).
30. `ReadingHistory` (`reading_history`): Riwayat baca pengguna per paper atau Deep Dive (`paperId` XOR `deepDiveId`).

---

## 3. Relasi Kunci & Integritas Referensial

- **Composite FK `PaperChunk` -> `PaperFile`:** `PaperFile` memiliki `@@unique([id, paperId])`, dan `PaperChunk` mereferensikan `(paperFileId, paperId) -> paper_files(id, paperId)` (`onDelete: Cascade`). Ini menjamin secara level database bahwa chunk selalu terikat ke file dari paper yang sama.
- **Proteksi Penghapusan (`onDelete: Restrict`):**
  - `DeepDive.paper` (`Restrict`), `DeepDive.author` (`Restrict`), `EditorialReview.reviewer` (`Restrict`), dan `AnalysisRunPaper.paper` (`Restrict`) mencegah paper subjek editorial atau anggota comparison terhapus secara diam-diam.
- **Pelestarian Konten Editorial (`onDelete: SetNull`):**
  - `DeepDive.sourceAnalysisRun`, `DeepDiveSection.analysisSection`, dan `EvidenceCitation.paperChunk` memakai `SetNull` agar artikel editorial atau kutipan bukti historis tidak hilang ketika chunk/analisis dihapus.

---

## 4. Index & Constraint Penting

### Index Bawaan Prisma
- Unique & lookup indexes pada `users.email`, `accounts(provider, providerAccountId)`, `sessions.session_token`, `papers.doi`, `paper_external_ids(provider, external_id)`, `authors.orcid`, `topics.slug`, `paper_relations(source, target, type)`, `paper_files.storage_key`, `paper_files(id, paper_id)`, `paper_chunks(paper_file_id, chunk_index)`, `analysis_run_papers(analysis_run_id, paper_id | order_index)`, `analysis_sections(analysis_run_id, section_type)`, `deep_dives.slug`, `deep_dive_translations(deep_dive_id, language)`, serta index query filter/sorting (`papers(publication_year|citation_count|open_access)`, `deep_dives(status, published_at)`, `audit_logs`, dll.).

### Raw SQL Objects pada Initial Migration (`migration.sql`)
Karena Prisma Schema Language tidak mengekspresikan HNSW, GIN FTS, `CHECK`, partial unique index, dan trigger PL/pgSQL secara native, seluruh objek berikut disertakan eksplisit dalam [migration.sql](../../prisma/migrations/20261214000000_init_knowvia_schema/migration.sql):
1. **Extension:** `CREATE EXTENSION IF NOT EXISTS "vector";`
2. **Vector HNSW Index:** `paper_chunks_embedding_hnsw_idx` (`USING hnsw (embedding vector_cosine_ops) WHERE embedding IS NOT NULL`).
3. **Full-Text Search Index:** `papers_fts_gin_idx` (`USING gin (to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(abstract, '')))`).
4. **Check Constraints (6 buah):**
   - `chk_paper_relations_no_self`: melarang `source_paper_id = target_paper_id`.
   - `chk_analysis_runs_comparison_paper`: `COMPARISON` wajib `paper_id IS NULL`; selain itu wajib `paper_id IS NOT NULL`.
   - `chk_analysis_run_papers_order`: `order_index BETWEEN 1 AND 3`.
   - `chk_notes_single_target`, `chk_bookmarks_single_target`, `chk_reading_history_single_target`: aturan XOR (`paper_id` vs `deep_dive_id`).
5. **Partial Unique Indexes (4 buah):**
   - `bookmarks_user_paper_uidx`, `bookmarks_user_deep_dive_uidx`
   - `reading_history_user_paper_uidx`, `reading_history_user_deep_dive_uidx`
6. **Trigger Integritas Bukti:** `validate_evidence_citation_integrity()` + `trg_validate_evidence_citation_integrity` (`BEFORE INSERT OR UPDATE`) memastikan `paper_chunk_id` berasal dari `paper_id` yang sama serta `paper_id` cocok dengan `analysis_runs` atau `analysis_run_papers`.

---

## 5. Strategi Penyimpanan Embedding (`pgvector`)

- Kolom `PaperChunk.embedding` didefinisikan sebagai `Unsupported("vector(1536)")?`, konsisten dengan `AI_EMBEDDING_DIM=1536` pada `src/config/env.ts` dan `.env.example`.
- **Keterbatasan Prisma Client 6:** Kolom bertipe `Unsupported(...)` **tidak muncul** pada method query standar Prisma (`create`, `update`, `findMany`, `select`). Operasi baca/tulis dan pencarian similarity cosine (`<=>`) pada fase berikutnya wajib dilakukan melalui `prisma.$executeRaw` dan `prisma.$queryRaw` yang terparameterisasi.
- Pengubahan dimensi selain `1536` pasca-MVP memerlukan migrasi kolom baru dan re-embedding seluruh `paper_chunks`.

---

## 6. Prosedur Migration & Generate Prisma Client

Pastikan layanan `postgres` (`pgvector/pgvector:pg16`) aktif dan `.env` sudah terkonfigurasi:

```powershell
# 1. Validasi & generate Prisma Client
pnpm db:validate
pnpm db:generate

# 2. Terapkan initial migration ke PostgreSQL aktif (non-destruktif)
pnpm db:migrate:deploy

# 3. Verifikasi status migrasi (pastikan zero drift)
pnpm db:migrate:status
```

---

## 7. Catatan Teknis yang Belum Dapat Diverifikasi (Runtime)

Karena **Docker Desktop** dan PostgreSQL belum tersedia pada mesin lokal saat Phase 1.3 selesai, item berikut berstatus **`BLOCKED`** untuk verifikasi runtime dan wajib diuji segera setelah PostgreSQL `pgvector` menyala:
1. Eksekusi riil `pnpm db:migrate:deploy` + `pnpm db:migrate:status` (zero-drift check untuk composite FK `PaperChunk` -> `PaperFile`).
2. Eksekusi runtime trigger `validate_evidence_citation_integrity()` (khususnya kecocokan identifier tipe enum `"AnalysisType"` yang dibuat Prisma dengan deklarasi di PL/pgSQL saat `INSERT`, `UPDATE`, dan `ON DELETE SET NULL` dari `paper_chunks`).
3. Uji HNSW index (`paper_chunks_embedding_hnsw_idx`), GIN index (`papers_fts_gin_idx`), dan partial unique index upsert.
