# PHASE 2.2 SCHEMA DECISION — UNKNOWN VS ZERO/FALSE & PROVENANCE PERSISTENCE

**Proyek:** Knowvia — *A pathway to knowledge.*  
**Branch:** `phase/2.2-metadata-normalization`  
**Status:** **PENDING USER APPROVAL (Schema Approval Gate)**  
**Tanggal:** 15 Desember 2026

---

## 1. Ringkasan Masalah

Pada `prisma/schema.prisma` saat ini, model `Paper` mendefinisikan:

```prisma
model Paper {
  ...
  citationCount   Int          @default(0)
  openAccess      Boolean      @default(false)
  ...
  isCurated       Boolean      @default(false)
  ...
  @@index([citationCount])
  @@index([openAccess])
}
```

Sedangkan kontrak domain normalisasi metadata (`NormalizedPaperMetadataSchema` pada `src/infrastructure/providers/provider.types.ts`) merepresentasikan:

- `citationCount: number | null` (`null` = provider tidak melaporkan jumlah sitasi; `0` = provider secara eksplisit melaporkan `0` sitasi).
- `openAccess.isOpenAccess: boolean | null` (`null` = status open access tidak diketahui; `false` = tertutup/paywalled; `true` = open access).

Jika nilai `null` langsung dikonversi ke `@default(0)` / `false` saat persistensi (Phase 2.2.6 / Phase 2.3):

1. **False Zero / False Closed Claim:** Paper yang belum memiliki data sitasi atau status OA dari OpenAlex/Crossref akan tampil seolah-olah *verified closed access* (`false`) atau *zero citations* (`0`).
2. **Kerusakan Merge Policy (Fill-Blanks):** Kebijakan merge tidak lagi dapat membedakan apakah `0` / `false` di database merupakan *factual measurement* dari provider sebelumnya atau sekadar *placeholder unknown*, sehingga pengayaan dari Unpaywall / Semantic Scholar / Crossref bisa tertahan atau sebaliknya menimpa fakta `0`/`false` yang sah.
3. **Kehilangan Provenance per Field:** Model `Paper` saat ini belum memiliki kolom `Json?` untuk menyimpan atribut asal sumber per field (`fieldAttribution`) dan catatan konflik metadata secara ringkas di tingkat `Paper`.

---

## 2. Audit Dampak Codebase Saat Ini

Audit langsung pada seluruh repository menunjukkan titik-titik berikut:

| Area | Lokasi | Temuan Aktual |
|---|---|---|
| Schema Prisma | `prisma/schema.prisma` L239–240, L264–265 | `citationCount Int @default(0)` dan `openAccess Boolean @default(false)` masing-masing diindeks oleh `@@index([citationCount])` dan `@@index([openAccess])`. |
| Seed Data | `prisma/seed-data.ts` | Ketiga paper seed memiliki nilai eksplisit yang diketahui (`citationCount`: `42`, `29`, `7`; `openAccess`: `true`, `true`, `false`; `isCurated`: `true`). |
| Konsumen `citationCount` | Seluruh `src/` | **0 konsumen UI atau API** saat ini. |
| Konsumen `openAccess` (Types) | `src/lib/deep-dive/types.ts` L23, L64 | `PublicReferencedPaper.openAccess: boolean` dan `PublicExploreDeepDiveCard.paper.openAccess: boolean`. |
| Konsumen `openAccess` (Service) | `src/lib/deep-dive/public-read.service.ts` L63, L120, L364, L424, L573, L613 | Membaca `openAccess: boolean` dari query Prisma dan meneruskannya ke DTO publik. |
| Konsumen `openAccess` (Fixture) | `src/lib/deep-dive/seed-fixture.ts` L47 | Meneruskan `paper.openAccess`. |
| Konsumen `openAccess` (UI) | `src/components/deep-dive/deep-dive-reader.tsx` L207; `src/components/explore/featured-deep-dive-grid.tsx` L41 | Menggunakan kondisi truthy `{sourcePaper.openAccess ? <Badge variant="openAccess">... : null}` dan `{item.paper.openAccess ? <Badge variant="openAccess">... : null}`. Badge hanya ditampilkan saat bernilai `true`. |

**Catatan Penting UI:** Kedua komponen UI hanya merender lencana Open Access ketika `openAccess === true` (`Boolean(openAccess)`). Tidak ada komponen yang salah menganggap `null` sebagai `true`, tetapi tipe DTO (`boolean` vs `boolean | null`) perlu diselaraskan agar komponen tetap jujur (*unknown* ≠ *closed*).

---

## 3. Evaluasi Opsi Arsitektur

### Opsi A (Direkomendasikan): Kolom Nullable Tanpa Default + `metadataProvenance Json?` + Enum/Tri-State Minimal

Perubahan pada `model Paper` di `prisma/schema.prisma`:

```prisma
  citationCount      Int?
  openAccess         Boolean?
  ...
  metadataProvenance Json?
```

**Kelebihan:**
- Paling sederhana, idiomatik untuk PostgreSQL & Prisma 6, serta selaras langsung 1:1 dengan `NormalizedPaperMetadataSchema` (`citationCount: number | null`, `openAccess.isOpenAccess: boolean | null`).
- Tidak menambah tabel relasional baru maupun kolom status boolean/enum duplikat.
- PostgreSQL B-tree index pada `citationCount` dan `openAccess` tetap valid dan dapat langsung membedakan `IS NULL` (unknown) vs `0` / `false` (known) vs `> 0` / `true`.
- `metadataProvenance Json?` menyimpan ringkasan provenance per field (provider, timestamp, conflicts) langsung di level `Paper` tanpa mengubah `PaperExternalId` yang sudah menyimpan relasi per `(provider, externalId)`.
- Migrasi non-destruktif 100% aman untuk data seed yang sudah ada karena seluruh record seed memiliki nilai non-null (`42/29/7`, `true/true/false`).
- Backward compatibility pada DTO publik sangat mudah: cukup memperbarui tipe `openAccess: boolean | null` pada `PublicReferencedPaper`, `PublicExploreDeepDiveCard`, dan `DeepDiveReadPrismaLike`, atau menggunakan `openAccess === true` di badge UI (yang saat ini sudah truthy-safe).

**Kekurangan:**
- Memerlukan 1 migrasi Prisma forward-only (`ALTER TABLE "papers" ALTER COLUMN "citation_count" DROP NOT NULL, ALTER COLUMN "citation_count" DROP DEFAULT, ALTER COLUMN "open_access" DROP NOT NULL, ALTER COLUMN "open_access" DROP DEFAULT, ADD COLUMN "metadata_provenance" JSONB;`).
- Konsumen masa depan harus menyadari bahwa `citationCount === null` dan `openAccess === null` berarti *unknown*.

---

### Opsi B: Mempertahankan Non-Null `@default(0)` / `@default(false)` + Menambah Kolom Status/Provenance Terpisah

Membiarkan `citationCount Int @default(0)` dan `openAccess Boolean @default(false)`, lalu menambah kolom atau JSON flag seperti `citationCountKnown Boolean @default(false)` dan `openAccessKnown Boolean @default(false)`.

**Kelebihan:**
- Tidak mengubah nullability kolom existing di Prisma maupun tipe `boolean`/`number` existing.

**Kekurangan:**
- Menciptakan *split brain* antara nilai placeholder (`0`/`false`) dan flag `Known`: query filter/sort seperti `ORDER BY citationCount ASC` atau `WHERE openAccess = false` akan tercemari data unknown kecuali seluruh query selalu mengingat `AND citationCountKnown = true`.
- Menambah jumlah kolom redundan yang harus selalu disinkronkan di setiap mutasi.

---

### Opsi C: Menunda Perubahan Schema ke Phase 2.3 (Workaround via JSONB / In-Memory Only)

Tidak mengubah `prisma/schema.prisma` di Phase 2.2 dan menyimpan nilai unknown hanya di memori atau di dalam blob JSONB sambil tetap menulis `0`/`false` ke kolom SQL `citation_count` dan `open_access`.

**Kelebihan:**
- Nol migrasi di Phase 2.2.

**Kekurangan:**
- Melanggar prinsip integritas data sebelum ingestion dimulai: Phase 2.3 akan langsung menulis `0` / `false` palsu ke kolom SQL terindeks pada jutaan potensi record paper, sehingga membutuhkan migrasi pembersihan data (backfill yang rawan salah tebak mana `0` asli vs unknown) di kemudian hari.

---

## 4. Rekomendasi Resmi

**Pilih Opsi A:**

1. Ubah `Paper.citationCount` menjadi `Int?` (hapus `@default(0)`).
2. Ubah `Paper.openAccess` menjadi `Boolean?` (hapus `@default(false)`).
3. Tambahkan `Paper.metadataProvenance Json?` (opsional tervalidasi Zod untuk `fieldAttribution` + `conflicts`).
4. Pertahankan `@@index([citationCount])` dan `@@index([openAccess])`.
5. Perbarui tipe DTO `openAccess: boolean | null` di `src/lib/deep-dive/types.ts` dan `src/lib/deep-dive/public-read.service.ts` dengan check eksplisit `=== true` di komponen UI (`deep-dive-reader.tsx`, `featured-deep-dive-grid.tsx`).

---

## 5. Rencana Migrasi & Kompatibilitas (Dieksekusi Setelah Persetujuan)

Jika **Opsi A** disetujui pada **Schema Approval Gate**, langkah Stage 2 yang akan dilakukan:

1. Edit `prisma/schema.prisma` untuk menerapkan `citationCount Int?`, `openAccess Boolean?`, dan `metadataProvenance Json?`.
2. Buat migrasi SQL Prisma forward-only yang menjaga seluruh baris `seed-data.ts` tetap bernilai valid (tidak ada `DROP TABLE` atau reset data).
3. Update `src/lib/deep-dive/types.ts`, `src/lib/deep-dive/public-read.service.ts`, dan pengecekan `=== true` di komponen UI jika diperlukan.
4. Implementasikan layer persistensi database Phase 2.2 (`prismaPaperIdentityRepository` / transactional upsert + `lockPapersInOrder(tx, paperIds)` + protected `isCurated` merge persistence).
5. Jalankan verifikasi penuh (`pnpm db:validate`, `pnpm db:migrate:deploy` terhadap PostgreSQL runtime jika tersedia, `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, dan regression Playwright).

---

## 6. Pertanyaan Persetujuan untuk Pemilik Proyek

Apakah Anda menyetujui **Opsi A** (`citationCount Int?`, `openAccess Boolean?`, dan `metadataProvenance Json?` pada model `Paper`) untuk diterapkan pada Stage 2 Phase 2.2?
