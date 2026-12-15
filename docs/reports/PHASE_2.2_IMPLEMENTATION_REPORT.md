# LAPORAN IMPLEMENTASI PHASE 2.2 — METADATA NORMALIZATION, PROVENANCE & DEDUPLICATION

**Proyek:** Knowvia — *A pathway to knowledge.*  
**Branch:** `phase/2.2-metadata-normalization` (bercabang dari `phase/2.1-provider-foundation`)  
**Blueprint Acuan:** `docs/architecture/TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md`  
**Tanggal:** 15 Desember 2026  
**Verdict Akhir:** **PASS**

---

## 1. Referensi Persetujuan Skema

Implementasi Stage 2 berlandaskan persetujuan eksplisit pemilik proyek terhadap **Opsi A** dalam dokumen keputusan skema [PHASE_2.2_SCHEMA_DECISION.md](./PHASE_2.2_SCHEMA_DECISION.md) (**Schema Approval Gate — EXPLICITLY APPROVED BY PROJECT OWNER**):

1. Mengubah `Paper.citationCount` dari `Int @default(0)` menjadi `Int?`.
2. Mengubah `Paper.openAccess` dari `Boolean @default(false)` menjadi `Boolean?`.
3. Menambahkan `Paper.metadataProvenance Json?`.
4. Mempertahankan indeks `@@index([citationCount])` dan `@@index([openAccess])`.
5. Tidak menambahkan tabel, enum, atau kolom lain di luar cakupan yang disetujui.

---

## 2. Detail Perubahan Skema & Migrasi

### 2.1 Perubahan `prisma/schema.prisma`

Pada model `Paper` (`prisma/schema.prisma`):
- `citationCount Int? @map("citation_count")` (tanpa `@default(0)`)
- `openAccess Boolean? @map("open_access")` (tanpa `@default(false)`)
- `metadataProvenance Json? @map("metadata_provenance")`
- Indeks tetap dipertahankan: `@@index([publicationYear])`, `@@index([citationCount])`, dan `@@index([openAccess])`.
- Jumlah model dan enum tetap utuh: **30 model dan 13 enum**.

### 2.2 Migrasi Forward-Only

File migrasi baru:
`prisma/migrations/20261215000000_nullable_paper_metadata_and_provenance/migration.sql`

```sql
-- AlterTable
ALTER TABLE "papers"
  ALTER COLUMN "citation_count" DROP NOT NULL,
  ALTER COLUMN "citation_count" DROP DEFAULT,
  ALTER COLUMN "open_access" DROP NOT NULL,
  ALTER COLUMN "open_access" DROP DEFAULT,
  ADD COLUMN "metadata_provenance" JSONB;
```

Karakteristik keamanan migrasi:
- Non-destruktif (`0` `DROP TABLE`, `0` `DROP COLUMN`, `0` `DELETE`, `0` penulisan ulang baris lama).
- Tidak memodifikasi migrasi awal `20261214000000_init_knowvia_schema/migration.sql`.
- Telah dijalankan langsung ke PostgreSQL 16 (`knowvia-postgres`) via `pnpm db:migrate:deploy` (`Database schema is up to date!`).
- Pemeriksaan `information_schema.columns`, `pg_indexes`, dan tabel `papers` pada PostgreSQL mengonfirmasi ketiga kolom nullable (`is_nullable = YES`, `column_default` kosong), 6 indeks `papers` utuh, serta seluruh 3 data seed tetap mempertahankan nilai aslinya (`42 / true`, `29 / true`, `7 / false`, `is_curated = true`, `metadata_provenance IS NULL`).

---

## 3. Semantik Nullable (Before / After)

| Field | Nilai Sebelum (v1.0) | Nilai Sesudah (Phase 2.2) | Makna Domain |
|---|---|---|---|
| `citationCount` | `0` untuk data kosong maupun nol nyata | `null` | **Unknown** (provider tidak melaporkan jumlah sitasi) |
| `citationCount` | `0` | `0` | **Known zero** (provider melaporkan secara eksplisit 0 sitasi) |
| `citationCount` | integer positif | integer positif | **Known count** (jumlah sitasi terukur) |
| `openAccess` | `false` untuk tidak diketahui maupun tertutup | `null` | **Unknown OA status** |
| `openAccess` | `false` | `false` | **Known closed access** |
| `openAccess` | `true` | `true` | **Known open access** |

Seluruh penggabungan nilai (`decideScalarMerge`, `mergeCanonicalPaperMetadata`) menggunakan pemeriksaan eksplisit `=== null || === undefined` tanpa JavaScript truthiness (`||` / `&&`), sehingga `0` dan `false` selalu diperlakukan sebagai nilai fakta yang sah.

---

## 4. Struktur & Validasi `metadataProvenance`

Diimplementasikan di [provider.types.ts](../../src/infrastructure/providers/provider.types.ts), [normalization.ts](../../src/lib/research/metadata/normalization.ts), dan [provenance.ts](../../src/lib/research/metadata/provenance.ts):

- **Versi skema:** `PROVENANCE_SCHEMA_VERSION = 1` (`PaperProvenanceSnapshotSchema` dengan `.strict()`).
- **Empat origin per field (`MetadataValueOriginSchema`):** `PROVIDER`, `NORMALIZED`, `DERIVED`, `CURATED`.
  - `publicationYear` yang diturunkan secara lokal dari `publicationDate` ketika provider tidak mengirim `publication_year` ditandai eksplisit sebagai `origin: "DERIVED"` (`normalizationMethod: "derived_from_publication_date"`), bukan diklaim sebagai data langsung provider.
  - Field yang mengalami kanonisasi teks/DOI/halaman/bahasa ditandai `NORMALIZED` beserta `normalizationMethod`.
- **Keamanan URL:** `sanitizeHttpUrl` dan `SafeHttpUrlSchema` hanya mengizinkan `http:`/`https:` serta menolak kredensial tertanam (`user:pass@`), karakter kontrol, atau URL non-HTTP.
- **Pembatasan ukuran & privasi:**
  - `MAX_PROVENANCE_CONFLICTS = 50` konflik terbaru per paper.
  - `MAX_CONFLICT_VALUE_LENGTH = 240` karakter via `sanitizeConflictPreviewValue()` (meringkas array author dan menyamarkan URL berkredensial, tidak pernah menyimpan payload mentah respons API provider atau kredensial).
  - `MAX_PROVENANCE_JSON_BYTES = 16_384` byte dengan pemangkasan konflik terlama dan validasi `AppError("PROVENANCE_INTEGRITY_ERROR")` via `serializePaperProvenance()` dan `parsePaperProvenance()`.

---

## 5. Pembaruan Kompatibilitas DTO, API & UI

Audit penuh terhadap seluruh konsumen `citationCount`, `openAccess`, dan `metadataProvenance`:
- [src/lib/deep-dive/types.ts](../../src/lib/deep-dive/types.ts): Memperbarui `PublicReferencedPaper.openAccess` dan `PublicExploreDeepDiveCard.paper.openAccess` menjadi `boolean | null`.
- [src/lib/deep-dive/public-read.service.ts](../../src/lib/deep-dive/public-read.service.ts): Memperbarui kontrak `ExploreReadPrismaLike` dan `DeepDiveReadPrismaLike` menjadi `openAccess: boolean | null` dan meneruskannya apa adanya tanpa koersi `?? false`.
- [src/components/deep-dive/deep-dive-reader.tsx](../../src/components/deep-dive/deep-dive-reader.tsx) dan [src/components/explore/featured-deep-dive-grid.tsx](../../src/components/explore/featured-deep-dive-grid.tsx): Menggunakan perbandingan eksplisit `openAccess === true` sehingga lencana Open Access hanya muncul saat status diketahui terbuka (`true`), tanpa klaim palsu saat `null` maupun `false`.
- `prisma/seed.ts` & `prisma/seed-data.ts`: Kompatibel penuh dengan kolom nullable; nilai seed (`42/29/7`, `true/true/false`, `isCurated: true`) tetap dipertahankan tanpa fabrikasi provenance historis.

---

## 6. Resolusi Identitas Deterministik

Diimplementasikan secara terpisah dari persistensi di [identity-resolution.ts](../../src/lib/research/metadata/identity-resolution.ts):

1. **Prioritas 1 — Canonical DOI Match:** Menggunakan `normalizeDoi()` (case-insensitive, pengikisan prefix `doi:`/`https://doi.org/` dan tanda baca ekor). Jika satu DOI cocok ke banyak kandidat atau DOI cocok ke paper A sementara `(provider, externalId)` dimiliki paper B (`CROSS_CANDIDATE_ID_CONFLICT`), dikembalikan `AMBIGUOUS`.
2. **Prioritas 2 — Exact `(provider, externalId)` Match:** Mencocokkan pasangan penyedia dan ID eksternal secara terpisah per provider (ID identik di provider berbeda tidak disatukan). Jika kedua record memiliki DOI non-null yang berbeda (`CONFLICTING_DOI`), dikembalikan `AMBIGUOUS`.
3. **Prioritas 3 — Konservatif Bibliografi:** Hanya cocok jika judul ternormalisasi identik, `publicationYear` sama persis (tahun kosong tidak pernah di-auto-merge → `TITLE_ONLY_WITHOUT_YEAR`), tidak ada konflik DOI, dan ada koroborasi ORCID atau author ternormalisasi. Kemiripan judul tinggi (`Jaccard >= 0.85`) di tahun yang sama atau author berbeda ditandai `AMBIGUOUS` (`SIMILAR_TITLE_INSUFFICIENT_CORROBORATION`).
4. **Lainnya:** Dikembalikan `NEW` (`NO_MATCHING_PAPER`). Resolusi `AMBIGUOUS` di repository tidak melakukan operasi tulis apa pun ke database.

---

## 7. Kebijakan Merge, Konflik, Prioritas Provider & Proteksi Kurasi

Diimplementasikan di [merge-policy.ts](../../src/lib/research/metadata/merge-policy.ts):

- **Prioritas Provider per Field (`PROVIDER_PRIORITY_BY_FIELD`):**
  - `CROSSREF` diutamakan untuk metrik bibliografi formal (`doi`, `title`, `publisher`, `journalName`, `publicationDate`, `authors`, `landingPageUrl`).
  - `OPENALEX` tetap menjadi discovery provider utama dan diutamakan untuk `abstract`, `citationCount`, `language`, `sourceUrl`.
  - `UNPAYWALL` diutamakan untuk status & tautan `openAccess`, `oaStatus`, `oaUrl`, `license`, `pdfUrl`.
- **Freshness Penyedia yang Sama:** Pembaruan dari provider yang sama hanya diterima apabila `retrievedAt` lebih baru; replay data lama tidak menimpa nilai terbaru (`UPDATED_FROM_NEWER`).
- **Idempotensi:** Penggabungan ulang payload identik menghasilkan `changed: false`, `updatedFields: []`, dan tanpa konflik duplikat.
- **Proteksi Data Terkurasi (`paper.isCurated === true`):**
  - Seluruh kolom metadata dan editorial (`CURATED_PROTECTED_FIELDS`: `title`, `abstract`, `doi`, `publicationYear`, `publicationDate`, `publisher`, `journalName`, `paperType`, `language`, `citationCount`, `openAccess`, `landingPageUrl`, serta relasi `paperAuthors` dan `paperTopics`) dilarang ditimpa atau diisi ulang secara otomatis oleh penyedia eksternal.
  - Repository hanya mengizinkan penautan `PaperExternalId` yang aman dan pencatatan konflik berstatus `PROTECTED_CURATED` pada `metadataProvenance`.

---

## 8. Strategi Transaksi & Konkurensi

Diimplementasikan di [paper-identity.repository.ts](../../src/infrastructure/database/paper-identity.repository.ts):

- Seluruh siklus resolve → merge/create → tautan `PaperExternalId` → sinkronisasi `PaperAuthor` berjalan dalam satu transaksi Prisma (`db.$transaction`).
- Untuk path `MATCHED`, baris `papers` dikunci terlebih dahulu menggunakan `lockPapersInOrder(tx, [matchedPaperId])` (`SELECT id FROM papers ... ORDER BY id ASC FOR UPDATE`) sesuai protokol penguncian global Knowvia.
- Penautan `PaperExternalId` memverifikasi kepemilikan unik `(provider, externalId)` dan menolak pengambilalihan antar-paper (`AppError("CONFLICT")`).
- Sinkronisasi penulis (`syncPaperAuthors`) menyelesaikan `Author` berdasarkan `orcid` terlebih dahulu lalu `normalizedName`, melakukan deduplikasi ID penulis, menjaga urutan `authorOrder` 1-based via upsert `(paperId, authorId)`, dan membersihkan penulis lama hanya pada penggantian non-curated berprioritas lebih tinggi.
- Pemulihan race condition konkurensi (`P2002` unique constraint): `persistNormalizedPaper()` menangani error `P2002` di luar transaksi yang gagal dan mengulang transaksi hingga `maxConflictRetries = 1` sehingga pekerja yang kalah race langsung menggabungkan datanya ke pemenang. Error non-`P2002` di tengah transaksi langsung membatalkan seluruh penulisan (*rollback*).

---

## 9. Hasil Verifikasi & Pengujian

| Pemeriksaan | Cakupan | Hasil Aktual |
|---|---|---|
| `pnpm exec prisma validate` | Validasi skema Prisma (30 model, 13 enum) | **PASS** (exit 0) |
| `pnpm db:generate` | Regenerasi Prisma Client v6.19.3 dengan tipe nullable | **PASS** (exit 0) |
| `pnpm typecheck` (`tsc --noEmit`) | TypeScript strict + `noUncheckedIndexedAccess` | **PASS** (exit 0) |
| `pnpm lint` (`eslint .`) | Seluruh source & test files | **PASS** (0 error, 0 warning) |
| `pnpm exec vitest run` | **24 file unit test, 146 pengujian** (termasuk skema, migrasi, normalisasi, provenance versi 1, matriks `null`/`0`/`false`, resolusi identitas, repository transaksional, DTO nullable, UI reader/explore, serta regresi Phase 1 & 2.1) | **PASS** (`24/24` file, `146/146` test) |
| `pnpm test:integration` (`vitest.integration.config.ts`) | **7 skenario integrasi PostgreSQL 16 nyata** (`tests/integration/paper-identity-repository.pg.test.ts`: DOI/`(provider, externalId)`/konservatif bibliografi/`AMBIGUOUS`, constraint unik `P2002`, race condition konkurensi dengan & tanpa DOI, rollback atomik transaksi nyata, sinkronisasi & penggantian `PaperAuthor`, proteksi `isCurated`, pelestarian SQL `NULL`/`0`/`false`, serta provenance JSONB v1) | **PASS** (`7/7` test, 0 baris uji tersisa, 3 seed utuh) |
| `pnpm build` (`next build`) | Kompilasi & build produksi Next.js 15 App Router | **PASS** (exit 0) |
| `pnpm db:migrate:deploy` (live PostgreSQL 16) | Penerapan `20261215000000_nullable_paper_metadata_and_provenance` + verifikasi `information_schema` & `pg_indexes` | **PASS** (`Database schema is up to date!`) |
| `pnpm exec prisma db seed` (2x berurutan) | Uji idempotensi seed + pelestarian `papers` (`42/29/7`, `true/true/false`, `is_curated = true`, `prov_is_null = true`) | **PASS** (2/2 exit 0) |
| Live HTTP Smoke (`next start` + PostgreSQL + Redis) | `/api/v1/health`, `/id`, `/en`, `/id/deep-dive/spaced-retrieval-long-term-retention`, `/api/v1/deep-dives/spaced-retrieval-long-term-retention?lang=id` | **PASS** (semua `200`, `db: ok`, `redis: ok`, `openAccess: true`) |
| `pnpm exec playwright test --workers=1` (`KNOWVIA_E2E_SEED_FIXTURE=1`) | Regresi E2E Chromium: `explore-deep-dive.spec.ts` (7), `frontend-foundation.spec.ts` (18), `theme.spec.ts` (4) | **PASS** (`29/29` passed, 1.8m) |

---

## 10. Review Kebijakan Proteksi Metadata Terkurasi (`CURATED_PROTECTED_FIELDS`)

Hasil audit kebijakan pada `CURATED_PROTECTED_FIELDS` di [merge-policy.ts](../../src/lib/research/metadata/merge-policy.ts):

- **Status Saat Ini (Disengaja / Intentional Fail-Safe):** Saat ini seluruh 22 field pelacakan termasuk `citationCount` dan `openAccess` tercantum di dalam `CURATED_PROTECTED_FIELDS`. Apabila `paper.isCurated === true`, pembaruan atau pengisian otomatis dari penyedia eksternal ditolak pada seluruh kolom metadata paper dan dicatat sebagai konflik berstatus `PROTECTED_CURATED`. Keputusan ini dipertahankan tanpa perubahan otomatis pada Phase 2.2 agar tidak ada klaim editorial terkurasi (misalnya status keterbukaan akses atau metrik yang sengaja dikunci oleh editor) yang tertimpa secara diam-diam oleh sinkronisasi penyedia.
- **Rekomendasi Pembedaan Masa Depan (Phase 2.3+, Tanpa Perubahan Skema Saat Ini):**
  1. Pisahkan `CURATED_EDITORIAL_FIELDS` (konten & identitas bibliografi inti: `title`, `subtitle`, `abstract`, `doi`, `publicationYear`, `publicationDate`, `publisher`, `journalName`, `volume`, `issue`, `pageRange`, `paperType`, `language`, `authors`, `landingPageUrl`, serta `paperTopics`) dari `PROVIDER_REFRESHABLE_METRICS` (`citationCount`, `openAccess`, `oaStatus`, `oaUrl`, `license`, `pdfUrl`).
  2. Pada paper terkurasi, izinkan pembaruan metrik faktual (`citationCount`, `openAccess`) secara opsional **hanya jika** field tersebut belum memiliki atribusi `origin === "CURATED"` pada `metadataProvenance.fieldAttribution` dan dipanggil melalui mode sinkronisasi metrik yang eksplisit (*opt-in*), dengan tetap mempertahankan pencatatan riwayat perubahan pada `metadataProvenance`.

---

## 11. Verifikasi Git & Riwayat Commit

- **Branch Aktif:** `phase/2.2-metadata-normalization`
- **Garis Keturunan (Ancestry):**
  - `phase/1-foundation` (`17a6e54`) → `phase/2.1-provider-foundation` (`edccba9`) → `phase/2.2-metadata-normalization` (terverifikasi via `git merge-base --is-ancestor`, tidak ada penulisan ulang riwayat Phase 1 maupun Phase 2.1).
- **Commit Phase 2.2 pada `phase/2.2-metadata-normalization`:**
  1. `8dc097c` — `feat: add nullable paper metadata and provenance persistence` (skema, migrasi SQL, provenance v1, normalisasi, resolusi identitas, merge policy, DTO/UI nullable, repository, 24 suite unit test, & indeks `docs/README.md`).
  2. `d28fad2` — `test: add PostgreSQL 16 integration tests for paper identity repository` (konfigurasi Node `vitest.integration.config.ts`, skrip `test:integration`, penguatan `tx.paperExternalId.create` pada path `NEW`, & 7 skenario integrasi PostgreSQL 16 nyata).
  3. Commit pembaruan laporan akhir ini (`docs: update Phase 2.2 report with PostgreSQL integration and policy review`).
- **Kebersihan Working Tree & Keamanan:**
  - Tidak ada secret atau `.env` yang di-stage/commit.
  - Dua file laporan audit terdahulu (`docs/reports/GITGUARDIAN_SECURITY_AUDIT.md` dan `docs/reports/GIT_PHASE_COMMIT_REPORT.md`) tetap dibiarkan untracked dan tidak diikutsertakan.
  - Migrasi SQL (`20261215000000_nullable_paper_metadata_and_provenance/migration.sql`) dan seluruh laporan Phase 2.2 tersimpan di commit branch dan di-push tanpa `--force` ke `origin/phase/2.2-metadata-normalization`.

---

## 12. Keterbatasan yang Tersisa

1. **Kolom Bibliografi Lanjutan:** Field normalisasi kanonis seperti `subtitle`, `volume`, `issue`, `pageRange`, dan `pdfUrl` sudah didukung penuh pada `NormalizedPaperMetadataSchema`, `normalizeCanonicalPaper`, dan `mergeCanonicalPaperMetadata`, namun belum dipetakan ke kolom SQL tersendiri di tabel `papers` karena pembatasan skema Phase 2.2 hanya mencakup `citationCount`, `openAccess`, dan `metadataProvenance`.
2. **Kontensi Worker Paralel Playwright pada Server Single-Instance Windows:** Menjalankan 6 worker Playwright secara bersamaan terhadap satu instance `next start` lokal di Windows sempat menimbulkan timeout/hydration glitch transien pada `explore-deep-dive.spec.ts:6`; pada eksekusi deterministik `--workers=1` dengan `KNOWVIA_E2E_SEED_FIXTURE=1`, seluruh 29 skenario lulus tanpa error.

---

## 13. Sisa Pekerjaan untuk Phase 2.3

1. Orkestrasi pencarian terfederasi menggunakan OpenAlex sebagai primary discovery provider (hasil pencarian tetap sementara di memori/API).
2. Endpoint & alur **Detail-Triggered Ingestion**: memanggil `persistNormalizedPaper()` ketika pengguna membuka detail paper yang belum tersimpan atau perlu sinkronisasi.
3. Halaman Research Library & detail paper publik yang menampilkan `citationCount` (`null` sebagai unavailable, `0` sebagai nol) dan `openAccess` (`null` / `false` / `true`) sesuai Design System v1.0.1 + lokalisasi `id`/`en`.
4. Integrasi bertahap penyedia pengaya sekunder (Crossref untuk DOI/bibliografi dan Unpaywall untuk OA selektif) pada modul khusus berikutnya.
