# Laporan Implementasi Phase 1.4 — Content Engine & Seed Data Knowvia
## *A pathway to knowledge*

**Tanggal:** 2026-12-14  
**Direktori Proyek:** `D:\Website\knowvia` *(sebelumnya `research-platform`, diseragamkan pada audit identitas proyek)*  
**Acuan Teknis:** [TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md](../architecture/TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md)

---

## 1. Ringkasan Eksekutif

Implementasi **Phase 1.4 (Content Engine & Seed Data)** pada proyek **Knowvia** telah selesai dibangun di `src/lib/content/` dan `prisma/` tanpa menyentuh fitur di luar scope maupun menambah dependency baru.

- **Capaian Utama:**
  1. **Content Engine (`ContentDocument v1`):** Skema Zod penuh untuk seluruh **12 tipe blok resmi**, validasi keunikan ID blok dalam dokumen, kontrak ketat `CitationBlockSchema` (`reference` vs `evidence` dengan `.strict()`), `extractCitationRefs()`, `Content Mapper` satu arah, `Content Migrator` berbasis versi, dan kalkulator waktu baca `calculateReadingTimeMinutes()` independen untuk `id` dan `en`.
  2. **Prisma Seed Idempoten (`prisma/seed-data.ts` & `prisma/seed.ts`):** Mencakup 3 role (`USER`, `EDITOR`, `ADMIN`), 3 akun demo dengan password ter-hash `crypto.scryptSync` + salt acak, 4 topik bilingual, 3 paper sampel (termasuk DOI nullable), record `AnalysisRun`/`AnalysisSection`/`EvidenceCitation` berstatus `VERIFIED`, serta **2 artikel Deep Dive `PUBLISHED`** bilingual (`id` & `en`) yang memamerkan seluruh 12 tipe blok dan pengulangan `sectionType` (`FINDINGS`).
  3. **Verifikasi Otomatis:** `db:validate`, `db:generate`, `typecheck`, `lint`, **5 suite / 26 unit test Vitest**, serta `next build` semuanya lulus (`PASS`).
- **Status Penyelesaian:** **Implementasi & Pengujian Statis/Unit `PASS`**, sedangkan **eksekusi seed langsung terhadap PostgreSQL runtime berstatus `BLOCKED`** karena Docker Desktop dan layanan PostgreSQL belum tersedia pada mesin lokal.

---

## 2. Audit Pra-Implementasi

Sebelum menulis kode, seluruh fondasi Phase 1.1–1.3 diperiksa:
- **Direktori Proyek Aktual:** Proyek berada di `D:\Website\knowvia` (direktori `research-platform` sudah tidak ada setelah penyeragaman identitas proyek, dengan dokumen tersusun di `docs/`).
- **Schema & Migrasi Tersedia:** [prisma/schema.prisma](../../prisma/schema.prisma) sudah lengkap memiliki **30 model** dan **13 enum** (termasuk `PaperChunk.embedding Unsupported("vector(1536)")?`, composite FK `PaperChunk` -> `PaperFile`, `DeepDiveSection` non-unik, serta `EvidenceCitation`), disertai migrasi awal di `prisma/migrations/20261214000000_init_knowvia_schema/migration.sql`. Tidak ditemukan inkompatibilitas yang membutuhkan perubahan skema atau migrasi.
- **Paket Tersedia & Digunakan Kembali:** `zod@3.25.76`, `@prisma/client@6.19.3`, `prisma@6.19.3`, `vitest@5.1.2`, dan modul bawaan Node `node:crypto` (`scryptSync`, `randomBytes`, `createHash`). Tidak ada dependency baru yang ditambahkan.
- **Status PostgreSQL Runtime:** `DOCKER_IN_PATH=False`, `.env` belum dibuat, dan port `5432` tidak sedang *listening* — sehingga eksekusi seed runtime diprediksi `BLOCKED`.

---

## 3. Daftar File Dibuat dan Diubah

### File Baru (`Created`)

| File | Deskripsi |
|---|---|
| [src/lib/content/content-blocks.schema.ts](../../src/lib/content/content-blocks.schema.ts) | Skema Zod `ContentDocumentV1Schema`, 12 tipe blok `.strict()`, `CitationBlockSchema`, validasi ID unik, dan `extractCitationRefs()` |
| [src/lib/content/content-blocks.mapper.ts](../../src/lib/content/content-blocks.mapper.ts) | Konverter satu arah AI Analysis → editorial `ContentDocumentV1` dengan ID blok deterministik & klasifikasi sitasi aman |
| [src/lib/content/content-blocks.migrator.ts](../../src/lib/content/content-blocks.migrator.ts) | `migrateContentDocument()` dengan validasi versi 1 serta penolakan eksplisit versi masa depan dan dokumen rusak |
| [src/lib/content/reading-time.ts](../../src/lib/content/reading-time.ts) | `extractReadableTextFromDocument()`, `countReadableWords()`, dan `calculateReadingTimeMinutes()` (baseline 200 WPM, min 1 menit) |
| [src/lib/content/index.ts](../../src/lib/content/index.ts) | Barrel export resmi modul `src/lib/content` |
| [prisma/seed-data.ts](../../prisma/seed-data.ts) | Data seed deterministik (roles, demo accounts, topik bilingual, 3 papers, analysis runs + `VERIFIED` evidence, 2 Deep Dives bilingual) & `hashPasswordScrypt()` |
| [prisma/seed.ts](../../prisma/seed.ts) | Runner idempoten `seedDatabase()` berbasis `$transaction` + `upsert` (tanpa `deleteMany()`) dengan guard entrypoint CLI |
| [tests/unit/content-blocks.test.ts](../../tests/unit/content-blocks.test.ts) | 10 unit test mencakup schema 12 blok, discriminated union sitasi, `extractCitationRefs`, mapper, migrator, dan reading time |
| [tests/unit/seed.test.ts](../../tests/unit/seed.test.ts) | 3 unit test mencakup integritas seed data, validasi `ContentDocumentV1Schema`, kecocokan `VERIFIED` evidence, repeated `sectionType`, & idempotensi `upsert` |
| [docs/reports/PHASE_1.4_IMPLEMENTATION_REPORT.md](./PHASE_1.4_IMPLEMENTATION_REPORT.md) | Laporan implementasi Phase 1.4 ini |

### File Diubah (`Modified`)

| File | Perubahan |
|---|---|
| [docs/README.md](../README.md) | Menambahkan entri `PHASE_1.4_IMPLEMENTATION_REPORT.md` ke peta indeks dokumentasi |

*(Tidak ada perubahan pada `package.json`, `pnpm-lock.yaml`, `prisma/schema.prisma`, `prisma/migrations/`, maupun file aplikasi Phase 1.1–1.3.)*

---

## 4. Implementasi Content Engine (`src/lib/content/`)

1. **Arsitektur Schema (`content-blocks.schema.ts`):**
   - Root object wajib `{ version: 1, blocks: Block[] }` dengan `.strict()`.
   - Seluruh **12 tipe blok resmi** diimplementasikan memakai `z.discriminatedUnion("type", [...])`: `heading` (`level: 2|3|4`, `1..300`), `paragraph` (`1..10000`), `image` (`storageKey` menolak `data:` URI, `alt`, `width?`, `height?`), `image_caption`, `table` (`headers` `1..12`, `rows` `1..100` dengan jumlah sel setiap baris sama dengan `headers.length`), `chart` (`bar|line|scatter|pie`, `yKeys` `1..5`, `data` `1..200`), `blockquote`, `citation`, `callout` (`info|warning|limitation|finding`), `math` (`latex` `1..1000`, `displayMode`), `list` (`unordered|ordered`, `items` `1..50`), dan `divider` (`{}`).
   - **Validasi ID Blok Unik:** Setiap blok wajib lolos `^[a-zA-Z0-9_-]{4,64}$`, dan `superRefine` menolak duplikasi `id` dalam satu dokumen.
2. **Kontrak Sitasi (`CitationBlockSchema`):**
   - Menggunakan nested `z.discriminatedUnion("kind", [ReferenceCitationDataSchema, EvidenceCitationDataSchema])` dengan `.strict()` pada kedua varian.
   - `kind: "reference"` mewajibkan `paperId` UUID dan melarang `evidenceCitationId` maupun field metadata jurnal (`title`, `doi`).
   - `kind: "evidence"` mewajibkan `paperId` UUID **dan** `evidenceCitationId` UUID.
3. **`extractCitationRefs()`:** Menerima satu `ContentDocumentV1`, array dokumen, atau array section 3-kedalaman (`simpleContent`, `detailedContent`, `academicContent`); mengekstrak daftar unik `paperIds`, `evidenceCitationIds`, dan `evidenceLinks` dalam urutan kemunculan stabil tanpa tabel join baru.
4. **Content Mapper (`content-blocks.mapper.ts`):**
   - Konversi satu arah (`AI Analysis -> Editorial ContentDocumentV1`) tanpa memutasi input asli.
   - Menghasilkan ID blok deterministik memakai SHA-256 (`generateStableBlockId`).
   - Mengubah sitasi dengan record `EvidenceCitation` ber-UUID valid menjadi `kind: "evidence"`, menurunkan otomatis menjadi `kind: "reference"` apabila `evidenceCitationId` kosong, serta melewatkan entri tanpa `paperId` valid tanpa mengarang UUID maupun status verifikasi.
5. **Content Migrator (`content-blocks.migrator.ts`):** Memvalidasi versi `1`, melempar `ContentDocumentMigrationError` berkode `MALFORMED_DOCUMENT` untuk payload non-objek/tanpa versi integer, `UNSUPPORTED_VERSION` untuk versi selain `1` (misalnya `2`), dan `INVALID_DOCUMENT` untuk isi blok tidak valid tanpa membuang blok rusak diam-diam.
6. **Reading Time Calculator (`reading-time.ts`):** Menggunakan baseline `200 WPM` (`READING_WPM = 200`), membaca `detailedContent` saat diberikan array section, mengekstrak hanya teks baca (mengabaikan ID blok, UUID, URL Markdown, syntax LaTeX `math`, dan `divider`), mendukung perhitungan terpisah `id` dan `en`, serta menjamin nilai minimum `1` menit.

---

## 5. Implementasi Seed Data (`prisma/seed-data.ts` & `prisma/seed.ts`)

1. **Roles (3):** `USER`, `EDITOR`, dan `ADMIN` (via `role.upsert`).
2. **Demo Accounts (3):** `reader@knowvia.local` (`USER`), `editor@knowvia.local` (`EDITOR`), dan `admin@knowvia.local` (`ADMIN`). Password diambil dari `SEED_DEMO_PASSWORD` atau fallback development-only `KnowviaDev!2026`, di-hash memakai `crypto.scryptSync` + 16-byte random salt (`scrypt$<salt>$<hash>`), tidak pernah plaintext, tidak dicetak ke log, dan memakai `update: {}` pada `user.upsert` agar akun/password yang sudah ada tidak tertimpa saat seed diulang.
3. **Bilingual Topics (4):** `cognitive-science-learning`, `public-health-epidemiology`, `ai-education` (child dari `cognitive-science-learning`), dan `climate-sustainability` dengan `nameId`, `nameEn`, `descriptionId`, `descriptionEn`, serta `slug` unik.
4. **Three Sample Papers:**
   - Paper 1 (`10.5555/knowvia.sample.2026.001` — prefix uji sintetis Crossref `10.5555`, `openAccess: true`, `isCurated: true`) tentang *distributed retrieval practice*.
   - Paper 2 (`10.5555/knowvia.sample.2026.002` — prefix uji sintetis, `openAccess: true`, `isCurated: true`) tentang kanopi pohon kota dan risiko panas ekstrem.
   - Paper 3 (`doi: null`, `language: "id"`, `openAccess: false`, `isCurated: true`) tentang umpan balik formatif mahasiswa untuk menguji aturan DOI nullable.
   - Lengkap dengan `Author` (4 penulis), `PaperAuthor`, `PaperTopic`, `PaperExternalId`, dan 1 `PaperRelation` (`RELATED`).
5. **Supporting Analysis & `VERIFIED` EvidenceCitations:** 2 `AnalysisRun` (`mock-research-v1`, `COMPLETED`), 3 `AnalysisSection`, dan 3 record `EvidenceCitation` berstatus **`VERIFIED`** yang cocok `paperId`-nya dengan paper sumber dan run terkait.
6. **Two Published Bilingual Deep Dives:**
   - `spaced-retrieval-long-term-retention` (`id` & `en`, masing-masing 5 section, dengan **`sectionType: "FINDINGS"` berulang dua kali** pada `orderIndex: 3` dan `4`).
   - `urban-tree-canopy-heat-mortality` (`id` & `en`, masing-masing 3 section).
   - Total **16 `DeepDiveSection` × 3 kedalaman = 48 `ContentDocumentV1`**, seluruhnya tervalidasi lewat `ContentDocumentV1Schema.parse()`, mencakup seluruh **12 tipe blok resmi**, baik `citation (kind: "reference")` maupun `citation (kind: "evidence")` yang menunjuk ke record `VERIFIED` `EvidenceCitation`, serta `readingTime` terhitung per bahasa.
7. **Strategi Idempotensi:** Seluruh proses berjalan dalam satu `prisma.$transaction`, memakai UUID deterministik/slug unik dengan `upsert`, **tanpa `deleteMany()`** dan tanpa reset database.

---

## 6. Hasil Pengujian

Seluruh gate kualitas dijalankan berurutan pada `D:\Website\knowvia`:

| Pemeriksaan | Perintah | Hasil Aktual | Status |
|---|---|---|---|
| **Prisma Validate** | `pnpm --dir "D:\Website\knowvia" db:validate` | `The schema at prisma\schema.prisma is valid` (exit `0`) | **`PASS`** |
| **Prisma Client Generate** | `pnpm --dir "D:\Website\knowvia" db:generate` | `Generated Prisma Client (v6.19.3) in 320ms` (exit `0`) | **`PASS`** |
| **TypeScript Strict** | `pnpm --dir "D:\Website\knowvia" typecheck` | `tsc --noEmit` exit `0` (`0` error) | **`PASS`** |
| **ESLint** | `pnpm --dir "D:\Website\knowvia" lint` | `eslint .` exit `0` (`0` error/warning) | **`PASS`** |
| **Vitest Unit Tests** | `pnpm --dir "D:\Website\knowvia" test` | **5 file, 26/26 test lulus** (`content-blocks.test.ts` 10/10, `seed.test.ts` 3/3, `env.test.ts` 5/5, `database-schema.test.ts` 3/3, `foundation.test.ts` 5/5), exit `0` | **`PASS`** |
| **Next.js Production Build** | `pnpm --dir "D:\Website\knowvia" build` | `next build` exit `0` (SSG `/id` & `/en`, Middleware `51.3 kB`) | **`PASS`** |
| **Live Seed Execution** | `prisma db seed` / eksekusi ke PostgreSQL aktif | PostgreSQL 16 & Docker Desktop tidak tersedia | **`BLOCKED`** |
| **Playwright E2E** | `pnpm test:e2e` | Bukan cakupan Phase 1.4 (belum ada halaman produk) | **`NOT RUN`** |

---

## 7. Verifikasi Database Runtime

- **Ketersediaan PostgreSQL:** **Tidak tersedia** (`DOCKER_IN_PATH=False`, port `5432` tidak listening, dan belum ada instance PostgreSQL lokal).
- **Eksekusi Seed Riil:** **Belum dijalankan (`BLOCKED`)** — tidak ada eksekusi penulisan langsung ke database PostgreSQL yang diklaim berhasil. Validasi logika `seedDatabase()` pada Phase 1.4 telah diverifikasi secara deterministik via mocked transactional Prisma client (`tests/unit/seed.test.ts`) serta validasi ketat `ContentDocumentV1Schema`, aturan provenance AI, dan kecocokan `EvidenceCitation`.

---

## 8. Deviasi dan Asumsi

1. **Penyesuaian Lokasi Direktori & Laporan:** Prompt menyebutkan jalur lama `d:/Website/research-platform` dan nama file `PHASE_1.4_IMPLEMENTATION_REPORT.md`; implementasi mengikuti nama direktori proyek aktual `D:\Website\knowvia` dan menaruh laporan ini di `docs/reports/PHASE_1.4_IMPLEMENTATION_REPORT.md` agar seragam dengan laporan Phase 1.1–1.3 di `docs/README.md`.
2. **Prefix DOI Uji Sintetis (`10.5555/*`):** Untuk memenuhi larangan mengarang DOI jurnal nyata, Paper 1 dan Paper 2 memakai prefix uji standar industri (`10.5555/knowvia.sample.2026.*`), sedangkan Paper 3 memakai `doi: null`.
3. **Asumsi Konversi `Content Mapper`:** Karena blueprint v1.1.2 tidak mendefinisikan sintaks JSON khusus pada output teks `AnalysisSection`, `mapMarkdownTextToContentDocument()` memetakan elemen Markdown terstruktur utama (`##`–`####` heading, `>` blockquote, `-`/`1.` list, `---` divider, dan paragraf) serta menyematkan blok `citation` secara aman dari array sitasi terstruktur.

---

## 9. Remaining Issues (Sebelum Phase Selanjutnya)

1. **Aktivasi Docker Desktop & Migrasi + Seed Runtime:** Ketika Docker Desktop siap di mesin pengembang, jalankan secara berurutan:
   - `Copy-Item .env.example .env`
   - `pnpm infra:up`
   - `pnpm db:migrate:deploy` & `pnpm db:migrate:status`
   - Eksekusi `prisma/seed.ts` (catatan: karena `package.json` tidak mengaktifkan `"type": "module"` dan Node menjalankan ESM/CJS strip-types, di Phase berikutnya bila ingin memakai `pnpm prisma db seed`, cukup tambahkan `tsx` atau konfigurasi loader yang disetujui saat menjalankan seed CLI).
2. **Uji Runtime Trigger PL/pgSQL & Idempotensi di PostgreSQL 16:** Verifikasi bahwa ke-16 `DeepDiveSection` dan ke-3 `EvidenceCitation` (`VERIFIED`) tersimpan bersih melewati `trg_validate_evidence_citation_integrity` saat seed dijalankan dua kali berturut-turut.

---

## 10. Final Verdict

### **VERDICT: `PASS WITH BLOCKERS`**

Seluruh implementasi **Content Engine (`src/lib/content/`)**, **Seed Data idempoten (`prisma/seed-data.ts`, `prisma/seed.ts`)**, dan **unit tests (26/26 lulus)** beserta `db:validate`, `db:generate`, `typecheck`, `lint`, dan `build` telah selesai dan lulus penuh tanpa scope creep; verifikasi eksekusi runtime ke PostgreSQL tetap ditandai `BLOCKED` karena Docker Desktop / PostgreSQL belum tersedia pada environment lokal saat ini.
