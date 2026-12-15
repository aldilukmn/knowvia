# PHASE 2.1 IMPLEMENTATION REPORT
## Knowvia — *A pathway to knowledge.*
### Research Provider Foundation & Architecture Audit (Phase 2.1 of 2.6)

**Tanggal:** 15 Desember 2026  
**Direktori Target:** `D:\Website\knowvia`  
**Blueprint Acuan:** [TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md](../architecture/TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md)  
**Design System Acuan:** Knowvia Design System v1.0.1  
**Status Akhir:** **`PASS WITH MINOR ISSUES`**

---

## 1. Ringkasan Eksekutif

Phase 2.1 membangun fondasi teknis yang netral terhadap provider (*provider-neutral*) untuk penemuan riset eksternal dan integrasi adapter **OpenAlex** pertama di Knowvia, sesuai keputusan arsitektur **Hybrid storage**, **Staged provider integration**, dan **Detail-triggered ingestion**.

Seluruh kontrak provider, utilitas normalisasi DOI/ORCID/penulis, shared HTTP client tangguh (timeout, `AbortSignal`, bounded retry dengan exponential backoff + jitter, `Retry-After`, host allowlist, error normalization & failure isolation), konfigurasi environment, serta adapter dan mapper **OpenAlex** telah diimplementasikan di bawah [`src/infrastructure/providers/`](../../src/infrastructure/providers/) tanpa menambah dependensi eksternal maupun mengubah skema database. Seluruh **17 unit test baru** lulus menggunakan mock deterministik, bersama **100 unit test Phase 1** (`117/117` lulus), `pnpm typecheck`, `pnpm lint`, `next build` (`10/10` halaman), dan **29/29** skenario Playwright E2E tanpa regresi.

---

## 2. Audit Arsitektur Pra-Implementasi

Pemeriksaan langsung terhadap repository aktual sebelum menulis kode menemukan fakta berikut:

1. **Kondisi Working Tree & Branch:** Direktori kerja `D:\Website\knowvia` **belum memiliki direktori `.git`** (`fatal: not a git repository`), sehingga pemeriksaan branch Git dan pembuatan branch terpisah Phase 2.1 tidak dapat dijalankan tanpa melakukan `git init`. Tidak ada file tidak terkait yang dihapus atau ditimpa selama implementasi.
2. **Struktur Direktori & Pola Arsitektur:**
   - Aplikasi menggunakan pola **Modular Monolith** dengan lapisan infrastruktur terisolasi di `src/infrastructure/` (`ai/`, `cache/`, `database/`, `queue/`, `storage/`), logger Pino terpusat di [`src/lib/logger.ts`](../../src/lib/logger.ts), error operasional di [`src/lib/errors/app-error.ts`](../../src/lib/errors/app-error.ts), wrapper API di [`src/lib/api/with-api-handler.ts`](../../src/lib/api/with-api-handler.ts), dan antrean `paper-ingestion` di [`src/infrastructure/queue/queues.ts`](../../src/infrastructure/queue/queues.ts).
   - Belum ada `src/services/`, abstraksi HTTP client eksternal, maupun adapter research provider sebelumnya. Lokasi kanonis yang selaras dengan modul infrastruktur lain adalah **`src/infrastructure/providers/`**.
3. **Konfigurasi Environment:** [`src/config/env.ts`](../../src/config/env.ts) dan [`.env.example`](../../.env.example) sudah mendefinisikan variabel opsional `OPENALEX_MAILTO`, `CROSSREF_MAILTO`, `UNPAYWALL_EMAIL`, `SEMANTIC_SCHOLAR_API_KEY`, dan `PUBMED_API_KEY`. Catatan penting dari audit: `vitest.config.ts` memakai `environment: "jsdom"`, di mana `getServerEnv()` memblokir akses karena `typeof window === "object"`. Oleh sebab itu, `resolveOpenAlexConfig()` menerima override eksplisit dan membaca `process.env.OPENALEX_MAILTO` secara aman dengan validasi Zod agar unit test tetap terisolasi tanpa melanggar guard client-bundle di `env.ts`.
4. **Schema Database:** [`prisma/schema.prisma`](../../prisma/schema.prisma) sudah memiliki enum `PaperProvider` (`OPENALEX`, `SEMANTIC_SCHOLAR`, `CROSSREF`, `PUBMED`, `UNPAYWALL`, `USER_UPLOAD`), `Paper`, `PaperExternalId`, `Author`, `PaperAuthor`, `Topic`, `PaperTopic`, dan `PaperRelation`. Seluruh kebutuhan metadata Phase 2.1 kompatibel langsung dengan schema eksisting.

---

## 3. Infrastruktur Existing yang Digunakan Ulang

| Komponen Existing | Lokasi | Pemanfaatan di Phase 2.1 |
|---|---|---|
| **Pino Logger** | [`src/lib/logger.ts`](../../src/lib/logger.ts) | Logging terstruktur pada `ProviderHttpClient` (`provider`, `operation`, `requestId`, `attempt`, `statusCode`, `durationMs`, `category`) dan peringatan item search malformed pada `openalex.mapper.ts` |
| **`AppError`** | [`src/lib/errors/app-error.ts`](../../src/lib/errors/app-error.ts) | Target konversi `ResearchProviderError.toAppError()` untuk respons API yang aman tanpa membocorkan detail upstream |
| **Env Validation Pattern** | [`src/config/env.ts`](../../src/config/env.ts), [`.env.example`](../../.env.example) | Memanfaatkan definisi variabel `OPENALEX_MAILTO` yang sudah ada (opsional) tanpa mendefinisikan variabel kunci baru yang tidak perlu |
| **Schema Enum & Model** | [`prisma/schema.prisma`](../../prisma/schema.prisma) | Menyelaraskan nilai enum `ExternalPaperProvider` dengan `PaperProvider`, panjang field `Paper.doi` (`VarChar(255)`), `Author.normalizedName` (`VarChar(255)`), `orcid` (`VarChar(64)`), `paperType` (`VarChar(100)`), dan `language` (`VarChar(16)`) |

---

## 4. Daftar File yang Dibuat dan Dimodifikasi

### File Baru (`src/infrastructure/providers/` & `tests/unit/` & `docs/reports/`)

| File | Fungsi |
|---|---|
| [`src/infrastructure/providers/doi.ts`](../../src/infrastructure/providers/doi.ts) | Utilitas kanonisasi DOI (`normalizeDoi`), ORCID (`normalizeOrcid`), nama penulis (`normalizeAuthorName`), dan sanitasi URL (`sanitizeHttpUrl`) |
| [`src/infrastructure/providers/provider.types.ts`](../../src/infrastructure/providers/provider.types.ts) | Konstanta provider, skema Zod validasi input pencarian & ID, serta kontrak metadata ternormalisasi (`NormalizedPaperMetadata`, `NormalizedAuthor`, `NormalizedOpenAccess`, `PaperMetadataProvenance`, `ProviderSearchResult`) |
| [`src/infrastructure/providers/provider.interface.ts`](../../src/infrastructure/providers/provider.interface.ts) | Kontrak antarmuka `ResearchProviderAdapter` |
| [`src/infrastructure/providers/provider.errors.ts`](../../src/infrastructure/providers/provider.errors.ts) | `ResearchProviderError`, `ProviderErrorCategory`, `toAppError()`, `isResearchProviderError()`, dan `isolateProviderCall()` untuk isolasi kegagalan provider pengayaan |
| [`src/infrastructure/providers/provider.config.ts`](../../src/infrastructure/providers/provider.config.ts) | Konfigurasi & nilai default OpenAlex (`resolveOpenAlexConfig`, batas timeout/retry/backoff, `allowedHosts`) |
| [`src/infrastructure/providers/http-client.ts`](../../src/infrastructure/providers/http-client.ts) | `ProviderHttpClient` bersama dengan validasi host allowlist, timeout per attempt, propagasi `AbortSignal`, parsing `Retry-After`, exponential backoff + jitter, dan parsing JSON aman |
| [`src/infrastructure/providers/openalex/openalex.types.ts`](../../src/infrastructure/providers/openalex/openalex.types.ts) | Tipe internal respons mentah OpenAlex Works API (tidak diekspor sebagai kontrak aplikasi utama) |
| [`src/infrastructure/providers/openalex/openalex.mapper.ts`](../../src/infrastructure/providers/openalex/openalex.mapper.ts) | Validasi ID OpenAlex (`normalizeOpenAlexWorkId`), rekonstruksi abstrak dari `abstract_inverted_index`, pemetaan work & pagination (`mapOpenAlexWorkToNormalizedPaper`, `mapOpenAlexSearchResponse`) |
| [`src/infrastructure/providers/openalex/openalex.adapter.ts`](../../src/infrastructure/providers/openalex/openalex.adapter.ts) | Implementasi `OpenAlexProvider` (`searchPapers` dan `fetchPaperByExternalId`) |
| [`src/infrastructure/providers/openalex/index.ts`](../../src/infrastructure/providers/openalex/index.ts) | Barrel ekspor modul OpenAlex |
| [`src/infrastructure/providers/index.ts`](../../src/infrastructure/providers/index.ts) | Barrel publik provider + factory `createOpenAlexProvider()` & `getPrimaryResearchProvider()` |
| [`tests/unit/research-provider-contract.test.ts`](../../tests/unit/research-provider-contract.test.ts) | 5 unit test kontrak, validasi metadata, normalisasi DOI/ORCID/penulis, konfigurasi `OPENALEX_MAILTO`, dan isolasi kegagalan |
| [`tests/unit/research-provider-http.test.ts`](../../tests/unit/research-provider-http.test.ts) | 7 unit test ketahanan HTTP (5xx jitter backoff, 429 `Retry-After`, timeout, network error, no-retry 4xx & malformed JSON, `AbortSignal`, proteksi SSRF allowlist) |
| [`tests/unit/openalex-adapter.test.ts`](../../tests/unit/openalex-adapter.test.ts) | 5 unit test adapter OpenAlex (search berpaginasi/filter/sort/`mailto`, lookup ID & `404 -> null`, field kosong tetap `null`, payload rusak, validasi batas input & traversal) |
| [`docs/reports/PHASE_2.1_IMPLEMENTATION_REPORT.md`](./PHASE_2.1_IMPLEMENTATION_REPORT.md) | Laporan implementasi Phase 2.1 ini |

### File Dimodifikasi

| File | Perubahan |
|---|---|
| [`docs/README.md`](../README.md) | Menambahkan tautan indeks ke `PHASE_2.1_IMPLEMENTATION_REPORT.md` |

*Catatan: Tidak ada perubahan pada file Phase 1, `package.json`, `pnpm-lock.yaml`, `.env.example`, `prisma/schema.prisma`, maupun `prisma/migrations/`.*

---

## 5. Arsitektur Provider dan Keputusan Interface

1. **Kontrak `ResearchProviderAdapter`:** Setiap provider eksternal (`OPENALEX`, dan di fase mendatang `CROSSREF`, `SEMANTIC_SCHOLAR`, `PUBMED`, `UNPAYWALL`) wajib mengimplementasikan `provider`, `role`, `displayName`, `searchPapers(input, options?)`, dan `fetchPaperByExternalId(externalId, options?)`.
2. **Pemisahan Kontrak Internal vs Eksternal:** Tipe mentah OpenAlex berada terisolasi di `openalex.types.ts` dan langsung dipetakan via `openalex.mapper.ts` + divalidasi lewat Zod `NormalizedPaperMetadataSchema` sebelum keluar dari adapter.
3. **Failure Isolation untuk Provider Pengayaan:** Helper `isolateProviderCall<T>()` membungkus eksekusi provider opsional/enrichment menjadi discriminated result `{ ok: true, data } | { ok: false, error: ResearchProviderError }`, sehingga pada Phase 2.2+ kegagalan Crossref/Unpaywall/Semantic Scholar tidak menggagalkan hasil penemuan utama dari OpenAlex.
4. **Factory Terpusat:** `getPrimaryResearchProvider()` menyediakan titik akses standar untuk lapisan service masa depan tanpa bergantung pada komponen UI atau objek `NextRequest`.

---

## 6. Kapabilitas Adapter OpenAlex

`OpenAlexProvider` (`provider: "OPENALEX"`, `role: "PRIMARY_DISCOVERY"`) mendukung:
1. **`searchPapers(input, options)`:** Pencarian ke `/works` dengan proyeksi `select` terbatas agar payload ringan, dukungan pagination (`page` `1..100`, `perPage` `1..50`), pengurutan (`relevance`, `cited_by_count:desc`, `publication_date:desc`), filter (`publicationYearFrom/To`, `openAccessOnly`, `language`), serta parameter opsional `mailto` (*polite pool*).
2. **`fetchPaperByExternalId(externalId, options)`:** Mengambil detail satu work lewat `/works/{W...}` dengan menerima bentuk `W...` maupun URL `https://openalex.org/W...`, mengembalikan `null` saat HTTP `404`, dan menolak ID tidak valid sebelum memanggil jaringan.
3. **Rekonstruksi Abstrak:** Mengubah `abstract_inverted_index` menjadi teks abstrak berurutan dengan batasan posisi (`0..50000`) untuk mencegah alokasi berlebihan dari data korup.
4. **Ketahanan Parsial Pencarian:** Jika satu item dalam array `results` tidak memiliki `id` atau `title` yang valid, item tersebut dilewati disertai warning terstruktur tanpa menjatuhkan keseluruhan hasil halaman yang valid.

---

## 7. Aturan Normalisasi Metadata

- **DOI Kanonis (`normalizeDoi`):** Menghapus awalan `https://doi.org/`, `http://doi.org/`, `https://dx.doi.org/`, `http://dx.doi.org/`, dan `doi:`, mengubah ke huruf kecil (*lowercase*), memvalidasi pola `^10\.\d{4,9}\/\S+$`, serta membatasi panjang maksimal `255` karakter. Nilai rusak atau kosong menjadi `null`.
- **Penulis & Urutan (`mapOpenAlexAuthors`):** Mempertahankan urutan 1-berbasis (`authorOrder: 1..N`), menyusun `normalizedName` (NFKD tanpa diakritik, huruf kecil, spasi tunggal), menormalisasi `orcid` (`0000-0000-0000-000X`) dan `externalId` penulis (`A...`), mempertahankan `isCorresponding` (`boolean | null`), serta mendeduplikasi daftar `affiliations`.
- **Ketidaktersediaan Data ≠ Nilai Negatif:**
  - `citationCount` bernilai `null` bila `cited_by_count` tidak tersedia (tidak dipaksa menjadi `0`).
  - `openAccess.isOpenAccess`, `status`, `oaUrl`, dan `license` tetap `null` jika tidak dinyatakan eksplisit oleh OpenAlex; **tidak ada asumsi/penebakan lisensi**.
  - `publicationYear`, `publicationDate` (`YYYY-MM-DD` valid), `publisher`, `journalName`, `paperType`, `language`, dan `landingPageUrl` tetap `null` apabila tidak tersedia.
- **Provenance & Source URL:** Setiap item membawa objek `provenance` berisi `provider`, `retrievedAt` (ISO datetime), `externalId`, `sourceUrl`, dan `fieldsProvided`.

---

## 8. Perilaku Timeout, Retry, dan Penanganan Error

Dikelola terpusat pada [`ProviderHttpClient`](../../src/infrastructure/providers/http-client.ts):

| Kondisi | Kategori Error | Retryable | Perilaku |
|---|---|---|---|
| Host tidak di `allowedHosts` / protokol non-HTTP(S) | `INVALID_INPUT` | Tidak | Ditolak sebelum memanggil `fetch()` |
| Query/ID tidak memenuhi batas Zod atau format OpenAlex | `INVALID_INPUT` | Tidak | Ditolak sebelum memanggil `fetch()` |
| Pembatalan `options.signal` oleh caller | `ABORTED` | Tidak | Menghentikan attempt atau backoff segera tanpa retry |
| Timeout per attempt (`AbortController`, default `8000ms`) | `TIMEOUT` | Ya | Retry hingga `maxRetries` (default `2`, maks `5`) |
| Kegagalan koneksi/jaringan | `NETWORK_ERROR` | Ya | Retry dengan exponential backoff + jitter |
| HTTP `429` | `RATE_LIMITED` | Ya (selama `Retry-After <= maxRetryAfterMs`) | Menghormati header `Retry-After` (detik atau HTTP-date); gagal cepat bila melebihi batas `maxRetryAfterMs` (`10000ms`) |
| HTTP `5xx` & `408` | `UPSTREAM_ERROR` / `TIMEOUT` | Ya | Backoff eksponensial `baseBackoffMs * 2^attempt` dengan faktor jitter `0.5..1.0` |
| HTTP `400`, `401`, `403`, `404`, `422` | `BAD_REQUEST` / `UNAUTHORIZED` / `NOT_FOUND` | Tidak | Gagal langsung tanpa retry (`404` pada `fetchPaperByExternalId` dipetakan ke `null`) |
| JSON rusak / payload bukan objek | `INVALID_RESPONSE` | Tidak | Gagal langsung tanpa retry dan tanpa menyertakan body mentah |

`ResearchProviderError.toAppError()` memetakan kategori ke kode `AppError` yang aman (`VALIDATION_ERROR` 400, `NOT_FOUND` 404, `RATE_LIMITED` 429, `SERVICE_UNAVAILABLE` 503) tanpa membocorkan URL internal, query parameter (`mailto`), maupun respons mentah provider.

---

## 9. Perubahan Konfigurasi Environment

- **Tidak ada perubahan pada `.env.example` maupun `src/config/env.ts`**, karena variabel opsional `OPENALEX_MAILTO` sudah tersedia sejak Phase 1.2.
- OpenAlex dapat dijalankan tanpa API key; `OPENALEX_MAILTO` bersifat **opsional** untuk masuk ke *polite pool* OpenAlex.

---

## 10. Dampak Database / Schema

- **Dampak Schema:** **Nol perubahan.** Tidak ada tabel baru, enum baru, perubahan kolom, maupun migrasi database.
- `pnpm db:validate` terhadap [`prisma/schema.prisma`](../../prisma/schema.prisma) selesai dengan exit code **`0`**.

---

## 11. Hasil Pengujian dengan Jumlah Eksak

Seluruh unit test dijalankan **setelah** perubahan kode terakhir menggunakan `vitest run` (`pnpm test`) tanpa ketergantungan jaringan eksternal (semua respons HTTP dan timer di-mock secara deterministik):

| Suite Pengujian | Jumlah Test | Lulus | Gagal | Dilewati | Keterangan |
|---|---:|---:|---:|---:|---|
| [`tests/unit/research-provider-contract.test.ts`](../../tests/unit/research-provider-contract.test.ts) *(Baru)* | `5` | `5` | `0` | `0` | Identitas provider, validasi metadata valid/minimal/invalid, DOI/ORCID/author/URL normalization, `OPENALEX_MAILTO` opsional, `isolateProviderCall` & sanitasi `AppError` |
| [`tests/unit/research-provider-http.test.ts`](../../tests/unit/research-provider-http.test.ts) *(Baru)* | `7` | `7` | `0` | `0` | Backoff 5xx, 429 `Retry-After` & batas cap, timeout per attempt, network error retry, no-retry 4xx & JSON rusak, propagasi `AbortSignal`, proteksi SSRF allowlist |
| [`tests/unit/openalex-adapter.test.ts`](../../tests/unit/openalex-adapter.test.ts) *(Baru)* | `5` | `5` | `0` | `0` | `searchPapers` berpaginasi/filter/sort/`mailto`, `fetchPaperByExternalId` (`W...`, URL, `404 -> null`), field kosong tetap `null`, payload rusak, validasi traversal & batas query |
| Suite Unit Test Phase 1 Eksisting (`17` file) | `100` | `100` | `0` | `0` | Seluruh unit test Phase 1.1–1.7C dipertahankan tanpa pelemahan assertion |
| **Total Vitest (`20` file test)** | **`117`** | **`117`** | **`0`** | **`0`** | Durasi total `19.14s` (exit code `0`) |

*Playwright E2E Regression (`tests/e2e/`):* **`29/29`** skenario Chromium lulus (`17.7s`, exit code `0`) terhadap build produksi terisolasi `.next-verify` (mencakup `frontend-foundation.spec.ts`, `explore-deep-dive.spec.ts`, dan `theme.spec.ts` pada viewport `390–1440px`, locale `id` & `en`, serta tema Light, Dark, dan System).

---

## 12. Hasil Typecheck, Lint, dan Build

| Pemeriksaan | Perintah | Exit Code | Hasil & Detail |
|---|---|---:|---|
| **Prisma Schema Validation** | `pnpm db:validate` | `0` | Schema valid (`prisma/schema.prisma`) |
| **TypeScript Typecheck** | `pnpm typecheck` (`tsc --noEmit`) | `0` | **PASS** (0 error) |
| **ESLint** | `pnpm lint` (`eslint .`) | `0` | **PASS** (0 error, 0 warning) |
| **Production Build** | `NEXT_DIST_DIR=.next-verify pnpm exec next build` | `0` | **PASS** (`10/10` halaman berhasil dibangun; artifak `.next-verify` & entri `tsconfig.json` telah dibersihkan kembali) |
| **Final Post-Cleanup Checks** | `pnpm db:validate`, `pnpm typecheck`, `pnpm lint`, `pnpm test` | `0` | **PASS** seluruhnya setelah `.next-verify` dihapus |

---

## 13. Keterbatasan yang Diketahui & Masalah Belum Terselesaikan

1. **Workspace Belum Diinisialisasi Git:** Direktori `D:\Website\knowvia` bukan repositori Git sehingga pekerjaan berjalan langsung di direktori kerja tanpa isolasi branch `phase-2.1`.
2. **Belum Ada Smoke Test Jaringan Langsung ke `api.openalex.org`:** Sesuai aturan Phase 2.1, seluruh suite otomatis memakai mock HTTP deterministik dan tidak memanggil OpenAlex publik secara langsung saat build/test.
3. **Modul Lain di Luar Scope Phase 2.1 Belum Ada:** Crossref, Semantic Scholar, PubMed, Unpaywall, federated search orchestrator, workflow ingesti `Paper`, endpoint `/api/v1/papers*`, dan UI Research Library sengaja belum diimplementasikan (bagian Phase 2.2–2.6).

---

## 14. Pertimbangan Keamanan dan Operasional

- **Anti-SSRF & Proteksi Parameter:** `ProviderHttpClient` mewajibkan hostname cocok terhadap `allowedHosts` dan protokol `http:`/`https:`, sementara `normalizeOpenAlexWorkId()` hanya mengizinkan pola `W\d+` atau URL `openalex.org` tanpa query/fragment/`..`.
- **Pembatasan Input:** `ProviderSearchInputSchema` membatasi panjang query maksimal `300` karakter, `page` `1..100`, `perPage` `1..50`, dan rentang tahun `1800..2100`.
- **Kebersihan Log & Error:** `ProviderHttpClient` hanya mencatat metadata operasi (`provider`, `operation`, `requestId`, `attempt`, `statusCode`, `category`, `durationMs`) dan tidak pernah mencatat full query string (`mailto`), abstrak, maupun respons mentah provider; error ke klien disanitasi lewat `ResearchProviderError.toAppError()`.
- **Polite Usage:** Menyertakan `User-Agent` teridentifikasi dan `mailto` opsional bila `OPENALEX_MAILTO` dikonfigurasi, serta mematuhi `Retry-After` hingga batas `10s`.

---

## 15. Rekomendasi untuk Phase 2.2

1. **Implementasikan Adapter Sekunder & Pengayaan Berdasarkan Kontrak Phase 2.1:**
   - Tambahkan `src/infrastructure/providers/crossref/` (`role: "DOI_ENRICHMENT"`, memakai `CROSSREF_MAILTO` opsional) untuk verifikasi DOI dan metadata bibliografi.
   - Tambahkan `src/infrastructure/providers/unpaywall/` (`role: "OPEN_ACCESS_ENRICHMENT"`, memakai `UNPAYWALL_EMAIL` opsional) dan/atau `semantic-scholar/` & `pubmed/` sesuai tahapan subfase, dengan tetap memakai `ProviderHttpClient` dan membungkus panggilan opsional dengan `isolateProviderCall()`.
2. **Orkestrasi Discovery & Deduplikasi Berbasis DOI + `(provider, externalId)`:**
   - Gunakan `normalizeDoi()` serta kunci komposit `PaperExternalId (provider, externalId)` sebagai dasar penggabungan hasil federasi sebelum nanti dipersistensikan di Phase 2.3 (*Detail-triggered ingestion*).
3. **Pertahankan Batas Scope:** Jaga agar `src/infrastructure/providers/` tetap bebas dari ketergantungan UI dan Prisma transaksi langsung agar mudah diuji dan digunakan ulang oleh API routes maupun BullMQ worker (`paper-ingestion`).

---

## 16. Verdict Akhir

> ### **`PASS WITH MINOR ISSUES`**
>
> Fondasi provider riset yang netral, aman, tangguh, dan teruji penuh beserta adapter **OpenAlex** telah selesai dibangun di `src/infrastructure/providers/` dengan nol regresi Phase 1 (`117/117` Vitest, `29/29` Playwright E2E, `typecheck`, `lint`, `next build`, dan `prisma validate` lulus penuh). Status `PASS WITH MINOR ISSUES` diberikan secara transparan karena tidak adanya repositori Git lokal untuk membuat branch terpisah Phase 2.1 serta belum dijalankannya uji jaringan opsional langsung terhadap API OpenAlex eksternal.
