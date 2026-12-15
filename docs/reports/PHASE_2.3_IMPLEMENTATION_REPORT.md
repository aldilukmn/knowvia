# Laporan Implementasi Phase 2.3 — Federated Search, Unified Research Library & Detail-Triggered Ingestion

**Proyek:** Knowvia — *A pathway to knowledge.*  
**Tanggal:** 15 Desember 2026  
**Cabang Git:** `phase/2.3-federated-search-ingestion`  
**Dasar Cabang (*Base*):** `phase/2.2-metadata-normalization` (`4a8b0e9`)  
**Commit Implementasi & Pengujian:** `2086815898e42a9dbdf695934e1c2a79648d94bc8c3574b729a60ef12ecfe208` (`2086815`)  
**Verdict Akhir:** **PASS**

---

## 1. Ringkasan Eksekutif

Phase 2.3 mengimplementasikan **Research Library terpadu** (`/[locale]/papers`) beserta alur **Detail-Triggered Ingestion** yang aman terhadap duplikasi dan bebas efek samping tulis selama pencarian. Seluruh fitur dibangun di atas fondasi Phase 1, kontrak provider Phase 2.1, serta normalisasi, provenance, dan repository transaksional Phase 2.2 tanpa perubahan skema database (`git diff -- prisma/` kosong).

Pencapaian utama:
1. **Satu Pengalaman Pencarian Terpadu (`/[locale]/papers`):** Menggabungkan hasil pencarian internal PostgreSQL (`IN_LIBRARY`) dan penemuan eksternal OpenAlex (`EXTERNAL`) dalam satu antarmuka responsif dan dwibahasa (`id` / `en`), tanpa memisahkan halaman internal vs eksternal.
2. **Pencarian Murni *Read-Only*:** `searchUnifiedPapers()` dan `GET /api/v1/papers/search` tidak pernah memanggil `persistNormalizedPaper()` ataupun membuat baris `Paper`, `PaperExternalId`, `Author`, atau `PaperAuthor`.
3. ***Detail-Triggered Ingestion* & Idempotensi:** Membuka detail eksternal melalui `/[locale]/papers/external/[provider]/[...externalId]` (atau endpoint API padanannya) memicu resolusi identitas kanonis (`resolveAndIngestExternalPaper()`), memanfaatkan ulang baris internal yang sudah ada bila cocok atau melakukan persistensi transaksional secara atomik untuk entri baru yang tidak ambigu, lalu mengalihkan ke `/[locale]/papers/[id]`. Kueri yang berstatus `AMBIGUOUS` ditolak tanpa auto-persistensi.
4. **Pengayaan Selektif Terisolasi:** Menambahkan adapter Crossref (`CROSSREF`) dan Unpaywall (`UNPAYWALL`) beserta `enrichPaperSelectively()` yang hanya dijalankan pada momen ingesti/pembacaan selektif dengan isolasi kegagalan penuh (*non-blocking*) serta tetap melindungi baris `isCurated === true`.
5. **Verifikasi Penuh:** `prisma validate`, `tsc --noEmit`, `eslint .`, 154 unit test (26 berkas), 10 integration test PostgreSQL 16 (2 berkas), `next build`, serta 30 skenario Playwright E2E (4 spec) lulus tanpa regresi.

---

## 2. Kept Decisions & Batasan Arsitektur

| Kebijakan | Realisasi pada Phase 2.3 |
|---|---|
| **Zero Schema Changes** | Tidak ada perubahan pada `prisma/schema.prisma`, folder `prisma/migrations/`, maupun `prisma/seed*.ts`. `git diff -- prisma/` kosong. |
| **Unified Research Library** | Satu rute kanonis `/[locale]/papers` untuk pencarian gabungan PostgreSQL + OpenAlex dengan indikator `Di Perpustakaan` / `In Library` vs `Eksternal` / `External`. |
| **Detail-Triggered Ingestion** | Persistensi hanya terjadi saat detail eksternal dibuka. Tidak ada worker latar belakang otomatis; memakai transaksi sinkron + pengayaan selektif terisolasi (`QUEUE_NAMES.PAPER_INGESTION` tetap utuh untuk ekspansi berikutnya). |
| **Nullable Metadata Truthfulness** | Nilai `citationCount: null | 0 | >0` dan `openAccess: null | false | true` dipreservasi penuh; lencana Open Access hanya muncul jika `openAccess === true`. |
| **Proteksi Kurasi** | Record `isCurated === true` tidak ditimpa atribut kurasinya oleh Crossref/Unpaywall maupun alur ingesti. |
| **Fail-Open Public Read Rate Limiting** | Endpoint pembacaan publik memakai `enforcePublicReadRateLimit()` (`failMode: "open"`) sehingga gangguan Redis tidak melumpuhkan akses publik. |

---

## 3. Arsitektur Pencarian Terfederasi & Rekonsiliasi

Lokasi utama: `src/lib/research/search/`

1. **`search.types.ts`:**
   - Skema Zod `UnifiedPaperSearchQuerySchema` dan helper `parseUnifiedSearchParams()` untuk query `q`, `page`, `perPage`, `sort` (`relevance` | `cited_by_count` | `publication_date`), `yearFrom`, `yearTo`, dan `openAccess` (`all` | `true`).
   - Catatan urutan & paginasi aktual: mode `relevance` bersifat tersegmentasi (`IN_LIBRARY` terkurasi di atas, diikuti `EXTERNAL` OpenAlex) tanpa *global cross-source relevance ranking*, sedangkan `cited_by_count` dan `publication_date` mengurutkan gabungan item pada jendela halaman aktif (*per-page merge*), bukan *global merged pagination*. `combinedTotalCount` bernilai `null` saat OpenAlex aktif.
   - Skema item hasil `UnifiedSearchResultItemSchema` dengan status sumber (`IN_LIBRARY` / `EXTERNAL`) dan status identitas (`CANONICAL` / `EXTERNAL_NEW` / `AMBIGUOUS_CANDIDATE`).
2. **`internal-search.repository.ts`:**
   - `searchInternalPapers()`: kueri read-only ke `Paper` PostgreSQL (judul, abstrak, DOI, nama penulis, relasi `externalIds`, dan tautan `deepDives`).
   - `findReconciliationCandidatesForExternalItems()`: memuat kandidat internal berdasarkan `(provider, externalId)`, DOI kanonis, atau kecocokan judul/tahun guna rekonsiliasi silang halaman.
   - `toIdentityCandidateFromInternalRow()`: memetakan baris Prisma ke kontrak `PaperIdentityCandidate` Phase 2.2.
3. **`reconciliation.ts`:**
   - `reconcileUnifiedSearchResults()`: menggunakan kembali fungsi deterministik `resolvePaperIdentity()` dari Phase 2.2 agar setiap paper kanonis muncul **maksimal satu kali** sebagai `IN_LIBRARY`, sementara kecocokan `AMBIGUOUS` dipertahankan terpisah sebagai `AMBIGUOUS_CANDIDATE` tanpa penggabungan paksa.
4. **`federated-search.service.ts`:**
   - `searchUnifiedPapers()`: menjalankan pencarian internal dan OpenAlex secara paralel dengan `isolateProviderCall()`. Apabila OpenAlex mengalami *timeout* atau galat 5xx (`DEGRADED`), hasil internal tetap tersaji beserta status sumber yang jujur.

---

## 4. Pengayaan Selektif (Crossref & Unpaywall)

Lokasi utama: `src/infrastructure/providers/` & `src/lib/research/enrichment/`

1. **Adapter Crossref (`src/infrastructure/providers/crossref/`):**
   - `CrossrefProvider` (`role: "DOI_ENRICHMENT"`), `crossref.mapper.ts`, `crossref.types.ts`.
   - Mengambil metadata bibliografi resmi berdasarkan DOI kanonis via `ProviderHttpClient`; menolak kueri non-DOI atau panggilan `searchPapers()` dengan `ResearchProviderError` (`INVALID_INPUT`).
2. **Adapter Unpaywall (`src/infrastructure/providers/unpaywall/`):**
   - `UnpaywallProvider` (`role: "OPEN_ACCESS_ENRICHMENT"`), `unpaywall.mapper.ts`, `unpaywall.types.ts`.
   - Mengaktifkan pengecekan OA berdasarkan DOI dan `UNPAYWALL_EMAIL` (`hasConfiguredEmail()`).
3. **Konfigurasi Terisolasi (`src/infrastructure/providers/provider.config.ts`):**
   - `resolveCrossrefConfig()`, `resolveUnpaywallConfig()` serta penggunaan `Object.prototype.hasOwnProperty.call(overrides, ...)` agar override eksplisit (seperti `{ email: undefined }` di unit test) terisolasi dari `process.env`.
4. **Layanan Pengayaan (`src/lib/research/enrichment/selective-enrichment.service.ts`):**
   - `shouldEnrichWithCrossref()` dan `shouldEnrichWithUnpaywall()` memeriksa kelayakan sebelum memanggil API sekunder (dilewati jika tanpa DOI, sudah berstatus `isCurated`, provider sudah terhubung, atau metadata target sudah lengkap).
   - `enrichPaperSelectively()` menjalankan panggilan secara terisolasi dan menyimpan hasilnya via `persistNormalizedPaper()` tanpa memblokir tampilan detail bila provider sekunder gagal.
5. **Adapter Mock E2E (`src/infrastructure/providers/e2e-mock.provider.ts`):**
   - `E2eMockOpenAlexAdapter` hanya aktif saat `KNOWVIA_E2E_MOCK_PROVIDERS === "1"` tanpa override eksplisit pada `getPrimaryResearchProvider()`.
   - Menyediakan duplikat DOI benih 1 (`W990000001`, DOI `10.5555/knowvia.sample.2026.001`), entri eksternal baru (`W990001001`, `citationCount: 0`, `openAccess: null`), 12 karya tambahan untuk uji filter/urut/paginasi, dan `W990009999` untuk simulasi gagal upstream 503.

---

## 5. Detail-Triggered Ingestion, Layanan Baca & 5 Endpoint API

### A. Layanan Domain (`src/lib/research/papers/`)
- `paper-ingestion.service.ts`: `resolveAndIngestExternalPaper()` — mendukung fast-path reuse berdasarkan `(provider, externalId)`, fallback ke upstream `fetchPaperByExternalId()`, proteksi terhadap hasil `AMBIGUOUS` (tanpa auto-persistensi), persistensi atomik `persistNormalizedPaper()`, dan pemicu `enrichPaperSelectively()`.
- `paper-read.service.ts`:
  - `getPublicPaperDetailById()`: detail lengkap paper internal, penulis berurutan, external IDs, topik, tautan Deep Dive `PUBLISHED`, serta paper terkait.
  - `getRelatedPapersByPaperId()`: daftar paper terkait.
  - `getPapersByTopicSlug()`: daftar paper terpaginasi berdasarkan slug topik.

### B. 5 Public API Route Handlers & Rate Limiting
- `src/lib/api/rate-limit.ts`: helper `enforcePublicReadRateLimit()` menggunakan `rateLimiter.consume(..., { failMode: "open" })`.
- `src/app/api/v1/papers/search/route.ts`: `GET` pencarian terfederasi read-only tervalidasi Zod.
- `src/app/api/v1/papers/[id]/route.ts`: `GET` detail paper kanonis berdasarkan UUID.
- `src/app/api/v1/papers/external/[provider]/[...externalId]/route.ts`: `GET` resolusi & ingesti detail eksternal.
- `src/app/api/v1/papers/[id]/related/route.ts`: `GET` relasi paper.
- `src/app/api/v1/topics/[slug]/papers/route.ts`: `GET` katalog paper per topik.

---

## 6. Antarmuka Pengguna, Navigasi & Lokalisasi Dwibahasa

- **Halaman App Router:**
  - `src/app/[locale]/papers/page.tsx`: halaman Research Library terpadu (`searchParams` -> `searchUnifiedPapers()`).
  - `src/app/[locale]/papers/[id]/page.tsx`: halaman detail paper kanonis.
  - `src/app/[locale]/papers/external/[provider]/[...externalId]/page.tsx`: server route detail eksternal yang memanggil `resolveAndIngestExternalPaper()` dan langsung melakukan `redirect()` ke `/papers/[id]` bila berhasil, atau merender status gagal terpulihkan (`ExternalIngestionState`).
- **Komponen (`src/components/papers/`):**
  - `research-library-client.tsx`: input pencarian, filter tahun & Open Access, pengurutan, paginasi, banner status terdegradasi & catatan deduplikasi.
  - `paper-result-card.tsx`: kartu hasil dengan `PaperAccessStatusPill` (`openAccess === true` vs tertutup vs tidak diketahui) dan tautan target (`IN_LIBRARY` vs `EXTERNAL`).
  - `paper-detail-view.tsx`: Server Component detail paper lengkap (metadata, abstrak, penulis, external IDs, Deep Dive terkait, dan daftar relasi).
  - `paper-formatting.ts`: helper `formatCitationSummary()` terpisah dari `"use client"` agar aman dipanggil baik oleh Server Component maupun Client Component di produksi Next.js 15.
  - `external-ingestion-state.tsx`: tampilan status error / ambigu yang informatif dengan tombol kembali dan coba lagi.
- **Navigasi & Pesan (`src/components/layout/`, `messages/`):**
  - Memperbarui tautan Perpustakaan Riset pada `site-header.tsx`, `site-footer.tsx`, serta dialog pencarian cepat `search-trigger-dialog.tsx` untuk mengarah ke `/papers?q=...` sambil mempertahankan kontrak header/layout UI yang telah lolos uji Phase 1.7A.
  - Menambahkan namespace `papers` lengkap pada `messages/id.json` dan `messages/en.json`.

---

## 7. Ringkasan Artefak Berkas (Commit `2086815`)

Total **45 berkas** berubah pada commit implementasi & pengujian (`+6441 / -29` baris):
- **Provider & Config:** `src/infrastructure/providers/provider.config.ts`, `index.ts`, `e2e-mock.provider.ts`, `crossref/*` (4 berkas), `unpaywall/*` (4 berkas).
- **Research Search, Enrichment & Papers:** `src/lib/research/index.ts`, `search/*` (5 berkas), `enrichment/*` (2 berkas), `papers/*` (3 berkas), `src/lib/api/rate-limit.ts`.
- **API Routes:** `src/app/api/v1/papers/search/route.ts`, `[id]/route.ts`, `[id]/related/route.ts`, `external/[provider]/[...externalId]/route.ts`, `src/app/api/v1/topics/[slug]/papers/route.ts`.
- **UI & Lokalisasi:** `src/app/[locale]/papers/*` (3 halaman), `src/components/papers/*` (5 berkas), `src/components/layout/{site-header,site-footer,search-trigger-dialog}.tsx`, `messages/{id,en}.json`.
- **Automated Tests:**
  - `tests/unit/federated-search-reconciliation.test.ts` (4 unit tests)
  - `tests/unit/paper-ingestion-enrichment.test.ts` (4 unit tests)
  - `tests/integration/paper-ingestion-search.pg.test.ts` (3 PostgreSQL 16 integration tests)
  - `tests/e2e/research-library.spec.ts` (Playwright E2E full flow)

---

## 8. Hasil Verifikasi Menyeluruh

| Pemeriksaan | Perintah | Ruang Lingkup & Kondisi | Hasil |
|---|---|---|---|
| **Prisma Schema Validation** | `pnpm exec prisma validate` | Validasi sintaks & relasi `prisma/schema.prisma` | **PASS** |
| **Zero Schema Diff** | `git diff -- prisma/` | Memastikan skema, migrasi, & seed tidak diubah | **PASS (kosong)** |
| **TypeScript Typecheck** | `pnpm typecheck` (`tsc --noEmit`) | Strict mode seluruh repo pasca-edit terakhir | **PASS (exit 0)** |
| **ESLint** | `pnpm lint` (`eslint .`) | Seluruh source & tests pasca-edit terakhir | **PASS (exit 0)** |
| **Unit Tests** | `pnpm test` (`vitest run`) | 26 berkas test (jsdom), seluruh modul Phase 1–2.3 | **PASS (26/26 berkas, 154/154 tests)** |
| **PostgreSQL 16 Integration** | `pnpm test:integration` (`vitest run --config vitest.integration.config.ts`) | PostgreSQL 16 Docker (`knowvia-postgres`), `node` environment (sebelum pemisahan helper UI `paper-formatting.ts`) | **PASS (2/2 berkas, 10/10 tests)** |
| **Production Build** | `pnpm build` (`next build`) | Seluruh route SSG & SSR App Router + 9 API route | **PASS (12/12 static pages + all dynamic/API routes)** |
| **Playwright Full E2E** | `KNOWVIA_E2E_SEED_FIXTURE=1 KNOWVIA_E2E_MOCK_PROVIDERS=1 pnpm exec playwright test --workers=1 --reporter=list` | Chromium (`next start` + PostgreSQL 16 + Redis), 4 berkas spec (`explore-deep-dive`, `frontend-foundation`, `research-library`, `theme`) | **PASS (30/30 passed dalam 1.0m)** |
| **Seed Integrity Check** | `docker exec knowvia-postgres psql -U knowvia -d knowvia -c "SELECT id, doi, citation_count, open_access, is_curated, (metadata_provenance IS NULL) AS prov_is_null FROM papers ORDER BY citation_count DESC NULLS LAST;"` | Verifikasi tabel `papers` pasca-integrasi & pasca-E2E | **PASS (tepat 3 data benih asli utuh)** |

### Temuan yang Ditangani Selama Verifikasi
1. **Isolasi Env pada Override Config:** `resolveCrossrefConfig()` dan `resolveUnpaywallConfig()` disesuaikan dengan `Object.prototype.hasOwnProperty.call(...)` agar `{ email: undefined }` di unit test tidak membaca balik `process.env.UNPAYWALL_EMAIL`.
2. **Penyelarasan DOI Benih 1 pada Fixture:** `paper-ingestion-search.pg.test.ts` dan `e2e-mock.provider.ts` disesuaikan ke `10.5555/knowvia.sample.2026.001` agar cocok persis dengan `prisma/seed-data.ts`.
3. **Batas Client/Server Next.js 15:** Pemanggilan `formatCitationSummary()` dari Server Component `PaperDetailView` memicu runtime error saat berasal dari berkas `"use client"` (`paper-result-card.tsx`). Helper tersebut dipindahkan ke `src/components/papers/paper-formatting.ts`, lalu diverifikasi ulang dengan `tsc`, `eslint`, `vitest`, `next build`, dan 30/30 E2E lulus.

---

## 9. Kesiapan Fase Berikutnya

Fondasi **Phase 2.3 — Federated Search, Unified Research Library & Detail-Triggered Ingestion** siap mendukung fase lanjutan (ekspansi detail paper, analisis PDF / worker BullMQ `PAPER_INGESTION`, maupun integrasi provider tambahan seperti Semantic Scholar dan PubMed) tanpa utang migrasi ataupun inkonsistensi identitas kanonis.
