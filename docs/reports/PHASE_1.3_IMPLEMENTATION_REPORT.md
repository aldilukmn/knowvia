# Laporan Implementasi Phase 1.3 — Database Schema & Initial Migration Knowvia
## *A pathway to knowledge*

**Tanggal:** 2026-12-14  
**Direktori Proyek:** `D:\Website\knowvia`  
**Acuan Utama:** [TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md](../architecture/TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md)  
**Dokumentasi Schema:** [DATABASE_SCHEMA.md](../database/DATABASE_SCHEMA.md)

---

## 1. Ringkasan Eksekutif

Implementasi **Phase 1.3 (Database Schema & Initial Migration)** untuk proyek **Knowvia** telah diselesaikan pada lapisan skema Prisma, migrasi SQL awal yang dapat direproduksi, konfigurasi Prisma Client server-only, pengujian unit skema, dan dokumentasi database tanpa menyentuh fitur di luar scope (Auth.js, RBAC, repository bisnis, API, BullMQ worker, maupun seed data).

- **Static Implementation:** **`PASS`** — Seluruh 30 model dan 13 enum dari blueprint v1.1.2 terdefinisi di `prisma/schema.prisma`, tervalidasi dan terformat lewat `prisma format` & `prisma validate`, Prisma Client v6.19.3 berhasil di-generate, DDL awal + raw SQL (`vector`, HNSW, GIN FTS, 6 `CHECK`, 4 partial unique index, trigger `validate_evidence_citation_integrity()`) tersimpan di `prisma/migrations/20261214000000_init_knowvia_schema/migration.sql`, serta `typecheck`, `lint`, 13 unit test Vitest, dan `next build` seluruhnya lulus dengan exit code `0`.
- **Runtime Migration Verification:** **`BLOCKED`** — Karena Docker Desktop dan PostgreSQL 16 belum terpasang pada mesin lokal Windows (`DOCKER_IN_PATH=False`), eksekusi riil `prisma migrate deploy` dan verifikasi objek runtime di PostgreSQL berstatus `BLOCKED`.

---

## 2. Blueprint Database yang Digunakan

Acuan tunggal yang digunakan adalah [TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md](../architecture/TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md) (Section 4 & Section 5):
- **Arsitektur:** Modular Monolith di atas PostgreSQL 16 + ekstensi `pgvector`.
- **Standar:** 6 domain utama, **30 tabel/model**, **13 enum**, primary key `UUID`, seluruh timestamp UTC `TIMESTAMPTZ` (kecuali `papers.publication_date` `DATE`), serta strategi embedding tunggal `vector(1536)`.
- **ORM:** Prisma ORM 6 (`@prisma/client@6.19.3`, `prisma@6.19.3`).

---

## 3. Daftar 30 Model & Status Implementasinya

Seluruh 30 model terimplementasi lengkap di [schema.prisma](../../prisma/schema.prisma) dan terverifikasi lewat `prisma validate` serta unit test:

| # | Domain | Model Prisma | Nama Tabel SQL | Status |
|---:|---|---|---|---|
| 1 | Identity & Access | `User` | `users` | **`PASS`** |
| 2 | Identity & Access | `Account` | `accounts` | **`PASS`** |
| 3 | Identity & Access | `Session` | `sessions` | **`PASS`** |
| 4 | Identity & Access | `VerificationToken` | `verification_tokens` | **`PASS`** |
| 5 | Identity & Access | `Role` | `roles` | **`PASS`** |
| 6 | Identity & Access | `UserRole` | `user_roles` | **`PASS`** |
| 7 | Research Metadata & Topics | `Paper` | `papers` | **`PASS`** |
| 8 | Research Metadata & Topics | `PaperExternalId` | `paper_external_ids` | **`PASS`** |
| 9 | Research Metadata & Topics | `Author` | `authors` | **`PASS`** |
| 10 | Research Metadata & Topics | `PaperAuthor` | `paper_authors` | **`PASS`** |
| 11 | Research Metadata & Topics | `Topic` | `topics` | **`PASS`** |
| 12 | Research Metadata & Topics | `PaperTopic` | `paper_topics` | **`PASS`** |
| 13 | Research Relationships & Files | `PaperRelation` | `paper_relations` | **`PASS`** |
| 14 | Research Relationships & Files | `PaperFile` | `paper_files` | **`PASS`** |
| 15 | AI Analysis & Evidence (RAG) | `AnalysisRun` | `analysis_runs` | **`PASS`** |
| 16 | AI Analysis & Evidence (RAG) | `AnalysisRunPaper` | `analysis_run_papers` | **`PASS`** |
| 17 | AI Analysis & Evidence (RAG) | `AnalysisSection` | `analysis_sections` | **`PASS`** |
| 18 | AI Analysis & Evidence (RAG) | `PaperChunk` | `paper_chunks` | **`PASS`** |
| 19 | AI Analysis & Evidence (RAG) | `EvidenceCitation` | `evidence_citations` | **`PASS`** |
| 20 | AI Analysis & Evidence (RAG) | `AnalysisQuestion` | `analysis_questions` | **`PASS`** |
| 21 | Editorial Publishing & Audit | `DeepDive` | `deep_dives` | **`PASS`** |
| 22 | Editorial Publishing & Audit | `DeepDiveTranslation` | `deep_dive_translations` | **`PASS`** |
| 23 | Editorial Publishing & Audit | `DeepDiveSection` | `deep_dive_sections` | **`PASS`** |
| 24 | Editorial Publishing & Audit | `EditorialReview` | `editorial_reviews` | **`PASS`** |
| 25 | Editorial Publishing & Audit | `AuditLog` | `audit_logs` | **`PASS`** |
| 26 | User Workspace | `Collection` | `collections` | **`PASS`** |
| 27 | User Workspace | `CollectionItem` | `collection_items` | **`PASS`** |
| 28 | User Workspace | `Note` | `notes` | **`PASS`** |
| 29 | User Workspace | `Bookmark` | `bookmarks` | **`PASS`** |
| 30 | User Workspace | `ReadingHistory` | `reading_history` | **`PASS`** |

**13 Enum Terpasang:** `RoleName`, `LanguageCode`, `PaperProvider`, `PaperRelationType`, `FileAccessType`, `FileScanStatus`, `AnalysisType`, `AnalysisStatus`, `AnalysisSectionType`, `DeepDiveSectionType`, `VerificationStatus`, `ContentStatus`, dan `CollectionVisibility`.

---

## 4. Relasi dan Constraint

1. **Composite Foreign Key `PaperChunk` ↔ `PaperFile`:** `PaperFile` mendefinisikan `@@unique([id, paperId])` dan `PaperChunk` mendefinisikan relasi komposit `fields: [paperFileId, paperId], references: [id, paperId], onDelete: Cascade` (mencegah chunk dipasangkan ke PDF dari paper berbeda).
2. **Aturan Penghapusan Eksplisit:**
   - `onDelete: Restrict`: `DeepDive.paper`, `DeepDive.author`, `EditorialReview.reviewer`, `AnalysisRunPaper.paper`.
   - `onDelete: SetNull`: `Topic.parent`, `PaperRelation.verifiedBy`, `PaperFile.uploader`, `AnalysisRun.user`, `EvidenceCitation.paperChunk`, `DeepDive.reviewer`, `DeepDive.sourceAnalysisRun`, `DeepDiveSection.analysisSection`, `AuditLog.actorUser`.
   - `onDelete: Cascade`: relasi anak langsung milik `User`, `Paper` (`files`, `chunks`, `externalIds`, `paperAuthors`, `paperTopics`, `relations`), `AnalysisRun`, `AnalysisSection`, `DeepDive.translations`, `DeepDiveTranslation.sections`, dan `Collection.items`.
3. **6 SQL `CHECK` Constraints (di `migration.sql`):**
   - `chk_paper_relations_no_self` (`source_paper_id <> target_paper_id`).
   - `chk_analysis_runs_comparison_paper` (`COMPARISON` vs single-paper).
   - `chk_analysis_run_papers_order` (`order_index BETWEEN 1 AND 3`).
   - `chk_notes_single_target`, `chk_bookmarks_single_target`, `chk_reading_history_single_target` (XOR `paper_id` vs `deep_dive_id`).
4. **Trigger Integritas Bukti:** `validate_evidence_citation_integrity()` + `trg_validate_evidence_citation_integrity` (`BEFORE INSERT OR UPDATE OF analysis_section_id, paper_id, paper_chunk_id ON evidence_citations`).

---

## 5. Index

- **Prisma Unique & Composite Indexes:** `users.email`, `accounts(provider, provider_account_id)`, `sessions.session_token`, `verification_tokens(identifier, token)`, `roles.name`, `papers.doi`, `paper_external_ids(provider, external_id)`, `authors.orcid`, `topics.slug`, `paper_relations(source, target, type)`, `paper_files.storage_key`, `paper_files(id, paper_id)`, `analysis_run_papers(analysis_run_id, paper_id | order_index)`, `analysis_sections(analysis_run_id, section_type)`, `paper_chunks(paper_file_id, chunk_index)`, `deep_dives.slug`, `deep_dive_translations(deep_dive_id, language)`, dan `collection_items(collection_id, paper_id)`.
- **Prisma Non-Unique Query Indexes:** `papers(publication_year|citation_count|open_access)`, `authors(normalized_name)`, `paper_chunks(paper_id, embedding_model)`, `evidence_citations(analysis_section_id|paper_id|verification_status)`, `deep_dives(status, published_at | paper_id | is_featured, status)`, `deep_dive_sections(translation_id, order_index)`, `audit_logs`, `notes`, `bookmarks`, dan `reading_history`.
- **SQL Specialized & Partial Indexes (di `migration.sql`):**
  - `paper_chunks_embedding_hnsw_idx` (`USING hnsw (embedding vector_cosine_ops) WHERE embedding IS NOT NULL`).
  - `papers_fts_gin_idx` (`USING gin (to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(abstract, '')))`).
  - `bookmarks_user_paper_uidx`, `bookmarks_user_deep_dive_uidx`, `reading_history_user_paper_uidx`, `reading_history_user_deep_dive_uidx`.

---

## 6. Strategi `pgvector`

- `generator client` mengaktifkan `previewFeatures = ["postgresqlExtensions"]`, dan `datasource db` mendeklarasikan `extensions = [vector]`.
- Kolom `PaperChunk.embedding` menggunakan tipe `Unsupported("vector(1536)")?`, konsisten dengan `AI_EMBEDDING_DIM=1536` pada `src/config/env.ts` dan `.env.example`.
- Karena `Unsupported(...)` tidak diekspos sebagai field pada query builder standar Prisma Client, seluruh pembacaan/penulisan vektor dan kueri similarity pada fase berikutnya akan menggunakan `prisma.$queryRaw` / `prisma.$executeRaw` terparameterisasi.

---

## 7. File Created dan Modified

### Created
1. [prisma/schema.prisma](file:///d:/Website/knowvia/prisma/schema.prisma) — Definisi 30 model dan 13 enum v1.1.2.
2. [prisma/migrations/migration_lock.toml](file:///d:/Website/knowvia/prisma/migrations/migration_lock.toml) — Lock provider `postgresql`.
3. [prisma/migrations/20261214000000_init_knowvia_schema/migration.sql](file:///d:/Website/knowvia/prisma/migrations/20261214000000_init_knowvia_schema/migration.sql) — DDL awal 30 tabel + 13 enum + raw SQL Section 5.1.
4. [src/infrastructure/database/prisma.ts](file:///d:/Website/knowvia/src/infrastructure/database/prisma.ts) — Singleton server-only `getPrismaClient()` memakai `getServerEnv()`.
5. [tests/unit/database-schema.test.ts](file:///d:/Website/knowvia/tests/unit/database-schema.test.ts) — 3 unit test validasi model, migration SQL, dan isolasi browser.
6. [docs/database/DATABASE_SCHEMA.md](file:///d:/Website/knowvia/docs/database/DATABASE_SCHEMA.md) — Dokumentasi lengkap arsitektur database.
7. [docs/reports/PHASE_1.3_IMPLEMENTATION_REPORT.md](file:///d:/Website/knowvia/docs/reports/PHASE_1.3_IMPLEMENTATION_REPORT.md) — Laporan ini.

### Modified
1. [package.json](file:///d:/Website/knowvia/package.json) — Menambahkan `@prisma/client@^6.19.3`, `prisma@^6.19.3`, serta script `db:validate`, `db:format`, `db:generate`, `db:migrate:deploy`, `db:migrate:status`.
2. [pnpm-lock.yaml](file:///d:/Website/knowvia/pnpm-lock.yaml) & [pnpm-workspace.yaml](file:///d:/Website/knowvia/pnpm-workspace.yaml) — Update lockfile Prisma 6 dan persetujuan build `@prisma/client`, `@prisma/engines`, `prisma`.
3. [docs/README.md](file:///d:/Website/knowvia/docs/README.md) — Menambahkan `DATABASE_SCHEMA.md` dan `PHASE_1.3_IMPLEMENTATION_REPORT.md` ke peta indeks.

---

## 8. Migration Details

- **Migration Folder:** `prisma/migrations/20261214000000_init_knowvia_schema/migration.sql`
- **Metode Pembuatan:** Dihasilkan secara deterministik menggunakan `prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script` (tanpa shadow database karena PostgreSQL belum berjalan), lalu digabungkan dengan blok raw SQL Section 5.1 (`HNSW`, `GIN FTS`, 6 `CHECK`, 4 partial unique indexes, dan trigger PL/pgSQL).
- **Sifat Migrasi:** Non-destruktif; tidak ada perintah reset volume maupun drop tabel.

---

## 9. Hasil Seluruh Pengujian (Static Verification)

Seluruh perintah verifikasi dijalankan langsung di `D:\Website\knowvia`:

| Pemeriksaan | Perintah | Hasil Aktual | Status |
|---|---|---|---|
| **Prisma Format** | `pnpm db:format` | `Formatted prisma\schema.prisma in 204ms` (exit `0`) | **`PASS`** |
| **Prisma Validate** | `pnpm db:validate` | `The schema at prisma\schema.prisma is valid` (exit `0`) | **`PASS`** |
| **Prisma Migrate Diff** | `prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script` | Menghasilkan DDL valid (`0` error, exit `0`) | **`PASS`** |
| **Prisma Client Generate** | `pnpm db:generate` | `Generated Prisma Client (v6.19.3)` offline setelah binary engine ter-cache (exit `0`) | **`PASS`** |
| **TypeScript Strict** | `pnpm typecheck` | `tsc --noEmit` exit `0` (0 error) | **`PASS`** |
| **ESLint** | `pnpm lint` | `eslint .` exit `0` (0 error/warning) | **`PASS`** |
| **Vitest Unit Tests** | `pnpm test` | **3 file, 13/13 test lulus** (`env.test.ts` 5/5 + `database-schema.test.ts` 3/3 + `foundation.test.ts` 5/5), exit `0` | **`PASS`** |
| **Production Build** | `pnpm build` | `next build` exit `0` (SSG `/id` & `/en`, Middleware `51.3 kB`) | **`PASS`** |

---

## 10. Runtime Verification

| Pemeriksaan Runtime | Kondisi | Status |
|---|---|---|
| Menjalankan PostgreSQL 16 + `pgvector` via Docker | `DOCKER_IN_PATH=False` (Docker Desktop belum tersedia di host Windows) | **`BLOCKED`** |
| Verifikasi `CREATE EXTENSION vector` di instance DB aktif | Menunggu container PostgreSQL berjalan | **`BLOCKED`** |
| Eksekusi `pnpm db:migrate:deploy` & `pnpm db:migrate:status` | Menunggu container PostgreSQL berjalan | **`BLOCKED`** |
| Uji runtime trigger `validate_evidence_citation_integrity()`, composite FK, & partial unique index | Menunggu container PostgreSQL berjalan | **`BLOCKED`** |

---

## 11. Known Issues

1. **Docker Desktop Belum Tersedia di Mesin Lokal:** Memblokir pengujian migrasi runtime terhadap PostgreSQL 16 (`prisma migrate deploy` & `prisma migrate status` wajib dijalankan sebagai langkah awal saat Docker Desktop aktif).
2. **Prisma `datasourceUrl` vs `.env` Runtime:** Fungsi `getPrismaClient()` menyuplai `datasourceUrl: env.DATABASE_URL` dari `getServerEnv()`. Ketika aplikasi dijalankan nanti, `.env` wajib sudah dibuat (salin dari `.env.example`) dan bernilai valid sesuai schema Zod.
3. **Peringatan Non-Blocking Vitest & `.npmrc`:** Sama seperti Phase 1.1–1.2, advisory CommonJS `vitest.config.ts` dan izin `.npmrc` sistem muncul tanpa memengaruhi exit code `0`.

---

## 12. Deviasi dari Blueprint

1. **Pembangkitan Migration SQL via `prisma migrate diff`:** Blueprint v1.1.2 mengilustrasikan `prisma migrate dev --create-only` yang membutuhkan koneksi shadow database PostgreSQL aktif. Karena Docker/PostgreSQL belum berjalan di host lokal, DDL dasar dihasilkan menggunakan command resmi offline `prisma migrate diff --from-empty --to-schema-datamodel` dengan output SQL yang ekuivalen 100%.
2. **Tidak Ada Deviasi Struktural:** Seluruh 30 nama model, 13 enum, nama kolom, composite FK, relasi, dan raw SQL Section 5.1 identik dengan `TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md`.

---

## 13. Status Akhir

### **FINAL STATUS: STATIC IMPLEMENTATION `PASS` · RUNTIME MIGRATION VERIFICATION `BLOCKED`**

**Checklist Definition of Done Phase 1.3:**
- [x] Seluruh 30 model & 13 enum sesuai blueprint v1.1.2 terimplementasi — **`PASS`**
- [x] Relasi & constraint (`Composite FK`, `Restrict`/`SetNull`/`Cascade`, 6 `CHECK`, trigger integritas) tervalidasi statis — **`PASS`**
- [x] Index lengkap (Prisma indexes + `HNSW` + `GIN FTS` + 4 partial unique indexes) — **`PASS`**
- [x] `pgvector` (`vector(1536)`) ditangani sesuai aturan kompatibilitas Prisma 6 — **`PASS`**
- [x] `prisma validate` & `prisma format` lulus — **`PASS`**
- [x] Prisma Client v6.19.3 berhasil digenerate — **`PASS`**
- [x] Initial migration (`20261214000000_init_knowvia_schema/migration.sql`) tersedia — **`PASS`**
- [x] Dokumentasi database (`docs/database/DATABASE_SCHEMA.md`) dibuat — **`PASS`**
- [x] `typecheck`, `lint`, `test` (13/13), dan `build` lulus tanpa scope creep — **`PASS`**
- [ ] Runtime migration verification (`pnpm db:migrate:deploy` & `db:migrate:status`) — **`BLOCKED`** *(menunggu Docker Desktop / PostgreSQL 16 + `pgvector` aktif).*
