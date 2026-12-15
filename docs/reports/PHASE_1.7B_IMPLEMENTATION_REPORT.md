# LAPORAN IMPLEMENTASI PHASE 1.7B — EXPLORE & DEEP DIVE READER
## Knowvia — *A pathway to knowledge.*

**Tanggal:** 2026-12-14  
**Direktori Proyek:** `D:\Website\knowvia`  
**Blueprint Teknis Acuan:** `docs/architecture/TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md`  
**Acuan Design System:** `docs/design-system/` (Versi `1.0.1`)  
**Status Keseluruhan:**
- **Implementasi Statis, Unit Tests (`77/77`), API Unit Tests (`4/4`), & Production Build (`next build`):** **PASS**
- **Playwright Browser Tests (`26/26`, memakai `KNOWVIA_E2E_SEED_FIXTURE=1` pada build produksi):** **PASS (Controlled Fixture)**
- **Runtime Integration Terhadap PostgreSQL 16 & MinIO S3 Live:** **BLOCKED** *(Docker Desktop / PostgreSQL / MinIO belum aktif di mesin lokal)*

---

## 1. Ringkasan Eksekutif

Phase 1.7B mengimplementasikan pengalaman penemuan publik (**Explore Page** pada `/id` dan `/en`) serta antarmuka baca artikel ilmiah berlapis (**Deep Dive Reader** pada `/[locale]/deep-dive/[slug]` beserta endpoint kontrak **`GET /api/v1/deep-dives/:slug?lang=id|en`**).

Seluruh implementasi dibangun di atas fondasi Design System v1.0.1 (Phase 1.7A), Content Engine `ContentDocument v1` (Phase 1.4), serta infrastruktur database, storage, dan error envelope (Phase 1.5), tanpa mengubah `prisma/schema.prisma`, riwayat migrasi, seed data, maupun sistem Auth.js/RBAC.

---

## 2. Audit Pra-Implementasi

Audit sebelum pengkodean menghasilkan enam temuan utama:
1. **Komponen & Utility Siap Pakai:** `PublicShell`, `PageContainer`, 17 primitif `src/components/ui/*`, `ContentDocumentV1Schema`, `migrateContentDocument()`, `extractCitationRefs()`, `calculateReadingTimeMinutes()`, `withApiHandler`, `apiSuccess`/`apiError`, `getPrismaClient()`, dan paket `react-markdown@10.1.0`, `katex@0.19.1`, `recharts@3.11.3` telah tersedia.
2. **Komponen yang Belum Ada:** Primitif `Popover` (`@radix-ui/react-popover`) dan `Table`, read service publik Explore/Deep Dive, endpoint `GET /api/v1/deep-dives/:slug`, komponen UI Explore, komponen `BlockRenderer` 12 blok, `DepthToggle`, `ReadingTocSidebar`, `ReadingProgressBar`, serta `EvidencePopover`.
3. **Kontrak API Eksisting:** Hanya `/api/v1/health`, `/api/v1/auth/register`, dan `/api/auth/[...nextauth]` yang ada; blueprint v1.1.2 menetapkan `GET /api/v1/deep-dives/:slug?lang=id|en` dengan hidrasi 2 batch (`referencedPapers` & `referencedEvidence`).
4. **Jalur Data Explore Publik:** Belum tersedia sebelumnya; diimplementasikan melalui server-side read service langsung ([`getPublicExploreData()`](../../src/lib/deep-dive/public-read.service.ts)) tanpa menambah endpoint Explore baru yang tidak diperlukan.
5. **Kemampuan URL Gambar S3/MinIO:** [`S3StorageAdapter.getSignedDownloadUrl()`](../../src/infrastructure/storage/s3-storage.adapter.ts) sudah mendukung bucket `"media"` dengan TTL `<= 3600` detik; `storageKey` pada `seed-data.ts` diawali `"knowvia-media/..."`, sehingga helper read service menormalkan prefiks bucket `"knowvia-media/"` secara aman dan menangkap kegagalan storage menjadi `null` tanpa membocorkan kredensial.
6. **Kesiapan Uji Integrasi DB:** Karena Docker/PostgreSQL belum berjalan, pengujian API & komponen menggunakan mock Prisma, sementara Playwright E2E memakai flag uji terkontrol `KNOWVIA_E2E_SEED_FIXTURE=1` yang memproyeksikan data asli `prisma/seed-data.ts` (serta tidak pernah aktif pada mode produksi/normal).

---

## 3. Modul dan Komponen Eksisting yang Digunakan Kembali

- **Phase 1.7A UI:** `PublicShell`, `PageContainer`, `PageSection`, `Button`, `Input`, `Badge`, `Card`, `Separator`, `Skeleton`, `Tabs`, `Link` (`@/i18n/navigation`), `useRouter` (`next/navigation`).
- **Phase 1.4 Content Engine:** `ContentDocumentV1Schema`, `migrateContentDocument()`, `extractCitationRefs()`, `calculateReadingTimeMinutes()` — dipakai langsung tanpa menduplikasi skema 12 blok.
- **Phase 1.5 Infrastructure:** `getPrismaClient()`, `storageAdapter`, `validateStorageKey()`, `withApiHandler`, `apiSuccess`, `AppError`, dan `logger`.

---

## 4. File Baru yang Dibuat

| Kategori | File | Peran |
|---|---|---|
| **UI Primitives** | `src/components/ui/popover.tsx` | Popover elevated berbasis `@radix-ui/react-popover` |
| **UI Primitives** | `src/components/ui/table.tsx` | Tabel HTML semantik responsif (`overflow-x-auto`, `tabular-nums`) |
| **Read Layer & API** | `src/lib/deep-dive/types.ts` | Tipe DTO publik (`PublicExploreData`, `PublicDeepDiveDetail`, dll.) |
| **Read Layer & API** | `src/lib/deep-dive/seed-fixture.ts` | Proyeksi fixture uji terkontrol dari `prisma/seed-data.ts` (hanya aktif saat `KNOWVIA_E2E_SEED_FIXTURE=1`) |
| **Read Layer & API** | `src/lib/deep-dive/public-read.service.ts` | Query Explore & Deep Dive `PUBLISHED`, validasi dokumen per depth, hidrasi 2 batch, & signed URL gambar |
| **Read Layer & API** | `src/app/api/v1/deep-dives/[slug]/route.ts` | Endpoint publik `GET /api/v1/deep-dives/:slug?lang=id\|en` |
| **Block Renderers** | `src/components/deep-dive/blocks/safe-markdown.tsx` | `react-markdown` aman (allowlist elemen & protokol URL, tanpa `rehype-raw`) |
| **Block Renderers** | `src/components/deep-dive/blocks/math-block.tsx` | Perender KaTeX dengan opsi keamanan ketat & fallback non-crash |
| **Block Renderers** | `src/components/deep-dive/blocks/chart-block-inner.tsx` | Implementasi Recharts (`bar`, `line`, `scatter`, `pie`) dengan validasi & palet Knowvia |
| **Block Renderers** | `src/components/deep-dive/blocks/chart-block.tsx` | Loader dinamis (`next/dynamic`, `ssr: false`) agar bundle Recharts hanya dimuat jika blok `chart` ada |
| **Block Renderers** | `src/components/deep-dive/blocks/image-block.tsx` | Gambar S3/MinIO dengan fallback aman saat objek/storage tidak tersedia |
| **Block Renderers** | `src/components/deep-dive/blocks/block-renderer.tsx` | Switcher 12 tipe blok resmi `ContentDocument v1` + penanganan aman blok tak dikenal/invalid |
| **Deep Dive Reader** | `src/components/deep-dive/evidence-popover.tsx` | Lencana & popover pembeda `reference`, `evidence VERIFIED`, `PENDING`/`UNVERIFIED`/`REJECTED`, mismatch, & missing |
| **Deep Dive Reader** | `src/components/deep-dive/depth-toggle.tsx` | Segmented control `Simple` \| `Detailed` \| `Academic` aksesibel |
| **Deep Dive Reader** | `src/components/deep-dive/reading-progress-bar.tsx` | Indikator progres baca `2px` di header sticky reader |
| **Deep Dive Reader** | `src/components/deep-dive/reading-toc-sidebar.tsx` | Daftar isi berbasis `section.id` unik (`< 1200px` collapsible, `>= 1200px` sticky sidebar) |
| **Deep Dive Reader** | `src/components/deep-dive/deep-dive-reader.tsx` | Tata letak pembaca 2 kolom (`>= 1200px`), preservasi scroll saat ganti depth, & metadata paper |
| **App Routes** | `src/app/[locale]/deep-dive/[slug]/page.tsx` | Server page `/[locale]/deep-dive/[slug]` dengan `generateMetadata` kanonis |
| **App Routes** | `src/app/[locale]/deep-dive/[slug]/not-found.tsx` | Halaman 404 bilingual saat Deep Dive / terjemahan tidak ditemukan |
| **Explore UI** | `src/components/explore/question-search-bar.tsx` | Pencarian katalog Deep Dive terpublikasi dengan transparansi kemampuan saat ini |
| **Explore UI** | `src/components/explore/topic-chips.tsx` | Filter topik bilingual (`nameId` / `nameEn`) berdasarkan record topik & hitungan artikel |
| **Explore UI** | `src/components/explore/featured-deep-dive-grid.tsx` | Grid kartu Deep Dive `PUBLISHED` lengkap dengan metadata paper & DOI monospace |
| **Tests** | `tests/unit/block-renderer.test.tsx` | 6 unit test Section 14A (12 blok, XSS, KaTeX, status bukti, repeated sections, `DepthToggle`) |
| **Tests** | `tests/unit/deep-dive-api.test.ts` | 4 unit/API test Section 14B (`GET /api/v1/deep-dives/[slug]`, batch queries, mismatch, 404/400) |
| **Tests** | `tests/e2e/explore-deep-dive.spec.ts` | 7 skenario Playwright Explore & Reader di `390/768/1024/1200/1440px` |
| **Dokumentasi** | `docs/reports/PHASE_1.7B_IMPLEMENTATION_REPORT.md` | Laporan implementasi Phase 1.7B ini |

---

## 5. File Eksisting yang Dimodifikasi

| File | Perubahan |
|---|---|
| `package.json`, `pnpm-lock.yaml` | Penambahan `@radix-ui/react-popover@1.3.4` |
| `src/lib/deep-dive/types.ts` *(internal)*, `block-renderer.tsx`, `evidence-popover.tsx`, `deep-dive-reader.tsx` | Import schema/types langsung dari `@/lib/content/content-blocks.schema` agar webpack client tidak membundle `node:crypto` dari `content-blocks.mapper.ts` |
| `messages/id.json`, `messages/en.json` | Penambahan namespace `explore` dan `deepDive` simetris tanpa menghapus key eksisting |
| `src/app/[locale]/page.tsx` | Mengubah halaman fondasi menjadi Explore Homepage nyata (`/id`, `/en`) memakai `getPublicExploreData()`, Empty State, & Error State jujur |
| `src/components/layout/site-header.tsx` | Mengarahkan tautan `Deep Dives` ke `/#featured-deep-dives` |
| `tests/e2e/frontend-foundation.spec.ts` | Menyesuaikan selector input mobile ke `#explore-search-input` dan assertion judul `H1` ke halaman Explore |
| `docs/README.md` | Menambahkan tautan & entri direktori untuk `PHASE_1.7B_IMPLEMENTATION_REPORT.md` |

---

## 6. Implementasi Explore Page (`/id` dan `/en`)

- **Rute Kanonis:** Tetap `/id` dan `/en` (`/[locale]/explore` tetap menghasilkan `308 Permanent Redirect`).
- **Bagian Halaman:**
  1. **Explore Hero & [`QuestionSearchBar`](../../src/components/explore/question-search-bar.tsx):** Menyaring Deep Dive `PUBLISHED` berdasarkan kata kunci/judul/ringkasan/DOI dan menyertakan catatan jujur bahwa pencarian semantik & multi-provider hadir di Phase 2.
  2. **[`TopicChips`](../../src/components/explore/topic-chips.tsx):** Menampilkan topik dari database (`nameId`/`nameEn`) beserta jumlah artikel terpublikasi per topik.
  3. **[`FeaturedDeepDiveGrid`](../../src/components/explore/featured-deep-dive-grid.tsx):** Menampilkan hanya artikel `PUBLISHED` dalam bahasa aktif dengan badge `Terbit Editorial`/`Published`, badge `Open Access` terpisah (`--status-open-access`), estimasi waktu baca, topik, info paper sumber, DOI monospace, dan tautan navigasi ke `/[locale]/deep-dive/[slug]`.
  4. **Empty State & Error State:** Jika filter tidak cocok, tampil pesan kosong + tombol reset filter. Jika koneksi DB gagal, tampil kartu error destruktif dengan tombol coba ulang — tanpa pernah mengganti kegagalan DB dengan data palsu.

---

## 7. Arsitektur Pengambilan Data

- Explore menggunakan server-side read service [`getPublicExploreData()`](../../src/lib/deep-dive/public-read.service.ts) langsung dari Server Component `src/app/[locale]/page.tsx` dengan batasan hasil (`limit <= 24`, default `12`) agar bebas N+1 query dan tidak menambah endpoint duplikat.
- Deep Dive Detail tersedia baik sebagai server-side service [`getPublicDeepDiveBySlug()`](../../src/lib/deep-dive/public-read.service.ts) maupun API publik `GET /api/v1/deep-dives/:slug?lang=id|en`.
- Field internal editorial (`authorId`, `reviewerId`, `sourceAnalysisRunId`, `analysisSectionId`, `reviews`, data akun) tidak diseleksi dan tidak diekspos ke publik.

---

## 8. Implementasi Deep Dive Reader (`/[locale]/deep-dive/[slug]`)

- Server Component [`page.tsx`](../../src/app/%5Blocale%5D/deep-dive/%5Bslug%5D/page.tsx) memanggil `getPublicDeepDiveBySlug(slug, locale)`. Jika artikel tidak ada, tidak `PUBLISHED`, atau terjemahan bahasa diminta tidak tersedia, `notFound()` dipanggil (merender [`not-found.tsx`](../../src/app/%5Blocale%5D/deep-dive/%5Bslug%5D/not-found.tsx)) tanpa fallback diam-diam ke bahasa lain.
- `generateMetadata()` menyetel `<link rel="canonical">` ke `/${locale}/deep-dive/${slug}` (tanpa parameter `?depth=`).
- Komponen [`DeepDiveReader`](../../src/components/deep-dive/deep-dive-reader.tsx) menyediakan: tombol kembali ke Explore, metadata penerbitan & waktu baca berbahasa aktif (`calculateReadingTimeMinutes()`), ringkasan, kotak paper sumber, [`DepthToggle`](../../src/components/deep-dive/depth-toggle.tsx), [`ReadingProgressBar`](../../src/components/deep-dive/reading-progress-bar.tsx), dan [`ReadingTocSidebar`](../../src/components/deep-dive/reading-toc-sidebar.tsx).

---

## 9. Implementasi Depth Toggle (`Simple`, `Detailed`, `Academic`)

- [`DepthToggle`](../../src/components/deep-dive/depth-toggle.tsx) menggunakan `Tabs` berbasis `@radix-ui/react-tabs` dengan navigasi keyboard penuh dan nilai awal `detailed`.
- Beralih antara `Simple` (`simpleContent`), `Detailed` (`detailedContent`), dan `Academic` (`academicContent`) memperbarui seluruh section di tempat sambil menjaga urutan `orderIndex` dan menyelaraskan offset gulir terhadap section aktif (`handleDepthChange`).
- Jika salah satu kedalaman memiliki dokumen rusak/invalid menurut `migrateContentDocument()`, bagian terkait menampilkan peringatan terkendali (`invalidDepthContent`) tanpa menyembunyikan atau menukar isi dari kedalaman lain.

---

## 10. Implementasi Seluruh 12 Tipe Blok (`BlockRenderer`)

Diimplementasikan di [`src/components/deep-dive/blocks/block-renderer.tsx`](../../src/components/deep-dive/blocks/block-renderer.tsx) menggunakan `ContentDocumentV1Schema`:
1. `heading` → `<h2>`–`<h4>` dengan `id={block.id}` (tidak pernah merender `<h1>`).
2. `paragraph` → `<SafeMarkdown />`.
3. `image` → `<ImageBlock />` dengan signed URL S3/MinIO atau fallback editorial aman.
4. `image_caption` → Caption gambar + kredit opsional.
5. `table` → Primitif `Table` HTML semantik dengan wrapper `overflow-x-auto` dan `tabular-nums`.
6. `chart` → `<ChartBlock />` berbasis Recharts (`bar`, `line`, `scatter`, `pie`) dimuat dinamis (`next/dynamic`).
7. `blockquote` → `<blockquote>` semantik beserta atribusi.
8. `citation` → `<EvidencePopover />` yang memisahkan `reference` vs `evidence`.
9. `callout` → 4 varian (`info`, `warning`, `limitation`, `finding`) lengkap dengan ikon + label non-warna + `SafeMarkdown`.
10. `math` → `<MathBlock />` berbasis KaTeX dalam kontainer `overflow-x-auto`.
11. `list` → `<ul>` / `<ol>` dengan `SafeMarkdown` inline.
12. `divider` → Komponen `Separator` eksisting.

---

## 11. Verifikasi Keamanan Markdown & KaTeX

- **Markdown ([`safe-markdown.tsx`](../../src/components/deep-dive/blocks/safe-markdown.tsx)):** Tidak memakai `rehype-raw`; membatasi `allowedElements` tepat pada `p`, `strong`, `em`, `code`, `a`, `ul`, `ol`, `li`, `br` dengan `unwrapDisallowed: true`; serta memfilter URL agar hanya protokol `http:`, `https:`, dan `mailto:` yang dapat menjadi `<a href>` (menolak `javascript:`, `data:`, `vbscript:` menjadi `<span>`).
- **KaTeX ([`math-block.tsx`](../../src/components/deep-dive/blocks/math-block.tsx)):** Menggunakan konfigurasi tepat `{ throwOnError: false, strict: "warn", trust: false, maxSize: 10, maxExpand: 1000 }` di dalam `try/catch` dengan fallback teks monospace aman.

---

## 12. Integrasi Penyimpanan Gambar (`S3StorageAdapter`)

- [`resolveMediaImageUrls()`](../../src/lib/deep-dive/public-read.service.ts) mengekstrak `storageKey` unik dari blok `image` lintas kedalaman dan `coverImage`, menormalkan prefiks bucket media melalui `normalizeMediaStorageKey()`, lalu memanggil `storageAdapter.getSignedDownloadUrl({ bucket: "media", storageKey, expiresInSeconds: 900 })`.
- Kegagalan MinIO/S3 ditangani dengan `resolvedImages[key] = null`, dan [`ImageBlock`](../../src/components/deep-dive/blocks/image-block.tsx) juga menangani event `onError` sehingga tidak ada broken image maupun kebocoran kredensial.

---

## 13. Arsitektur Hidrasi Batch Citation & Evidence

1. `getPublicDeepDiveBySlug()` memanggil `extractCitationRefs(sections)` (dari `src/lib/content/`) untuk mengumpulkan seluruh `paperId` dan `evidenceCitationId` unik dari `simpleContent`, `detailedContent`, dan `academicContent`.
2. Seluruh paper rujukan diambil dalam **1 query batch** (`paper.findMany({ where: { id: { in: uniquePaperIds } } })`) → `referencedPapers`.
3. Seluruh bukti rujukan diambil dalam **1 query batch** (`evidenceCitation.findMany({ where: { id: { in: uniqueEvidenceIds } } })`) → `referencedEvidence`.
4. Terverifikasi bebas N+1 query di unit test (`paperFindMany` = 1x, `evidenceFindMany` = 1x).

---

## 14. Perilaku Rendering Status Bukti

Diimplementasikan dan diuji pada [`EvidencePopover`](../../src/components/deep-dive/evidence-popover.tsx):
- `kind: "reference"`: Lencana biru `--info` (`Referensi Paper` / `Paper Reference`); tidak pernah menampilkan lencana bukti terverifikasi.
- `kind: "evidence"` dengan `referencedEvidence[id]?.verificationStatus === "VERIFIED"` **dan** `evidence.paperId === block.data.paperId`: Lencana hijau `--success` (`Bukti Terverifikasi` / `Verified Evidence`) + popover menampilkan klaim, kutipan, halaman, metadata paper, dan DOI.
- `PENDING` / `UNVERIFIED` / `REJECTED` atau `evidence.paperId !== block.data.paperId`: Tidak pernah menampilkan lencana terverifikasi maupun detail review editorial internal.
- Bukti tidak ditemukan (`!evidence`): Menampilkan lencana netral + pesan tepat `"Bukti sumber asli tidak lagi tersedia."` / `"The original source evidence is no longer available."`.

---

## 15. Kontrak API & Contoh Respons (`GET /api/v1/deep-dives/:slug?lang=id|en`)

- **Handler:** [`src/app/api/v1/deep-dives/[slug]/route.ts`](../../src/app/api/v1/deep-dives/%5Bslug%5D/route.ts) (`withApiHandler`, validasi Zod `slug` dan `lang` default `"id"`, cache publik `s-maxage=60`).
- **Sukses (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "deepDive": { "id": "...", "slug": "spaced-retrieval-long-term-retention", "status": "PUBLISHED", "paperId": "..." },
    "translation": { "id": "...", "language": "id", "title": "...", "readingTime": 4 },
    "sections": [ { "id": "...", "sectionType": "FINDINGS", "orderIndex": 3, "simpleContent": {}, "detailedContent": {}, "academicContent": {} } ],
    "referencedPapers": { "50000000-...": { "id": "...", "title": "...", "doi": "10.5555/knowvia.sample.2026.001", "openAccess": true } },
    "referencedEvidence": { "62000000-...": { "id": "...", "paperId": "50000000-...", "verificationStatus": "VERIFIED" } },
    "resolvedImages": {}
  },
  "meta": { "requestId": "..." }
}
```
- **Error (`404 NOT_FOUND` / `400 VALIDATION_ERROR`):** Menggunakan `apiError` standar `{ success: false, error: { code, message, details }, meta: { requestId } }`.

---

## 16. Internasionalisasi (`id` & `en`)

- [`messages/id.json`](../../messages/id.json) dan [`messages/en.json`](../../messages/en.json) memiliki struktur key identik (`foundation.test.ts` PASS).
- Navigasi dari `/id` ke `/id/deep-dive/[slug]` dan `/en` ke `/en/deep-dive/[slug]` mempertahankan locale aktif serta memperbarui `<html lang>`.

---

## 17. Perilaku Responsif

Teruji langsung di Chromium Playwright pada `390px`, `768px`, `1024px`, `1200px`, dan `1440px`:
- `< 1200px` (`390`, `768`, `1024`): Artikel tampil 1 kolom penuh (`max-width: 744px` container / `680px` reading measure), sidebar TOC kanan disembunyikan (`display: none`), panel TOC collapsible tersedia di atas artikel.
- `>= 1200px` (`1200`, `1440`): Tata letak 2 kolom (`744px` artikel + `40px` gap + `240px` sticky TOC sidebar).
- Nol horizontal overflow (`scrollWidth <= innerWidth`) di seluruh viewport uji.

---

## 18. Hasil Unit Test (`Vitest`)

- **`pnpm --dir "D:\Website\knowvia" test`: PASS (`15` file, `77/77` tes lulus)**.
- [`tests/unit/block-renderer.test.tsx`](../../tests/unit/block-renderer.test.tsx) (`6/6` tes lulus): Mencakup seluruh 18 poin Section 14A (12 blok, blok tak dikenal, dokumen invalid, pencegahan HTML/XSS Markdown, penolakan `javascript:`/`data:`/`vbscript:`, link HTTPS aman, opsi & fallback KaTeX, seluruh 6 kondisi status bukti + `reference`, urutan section berulang, `DepthToggle`, & `calculateReadingTimeMinutes`).

---

## 19. Hasil API Test (`Vitest` dengan Mock Prisma)

- [`tests/unit/deep-dive-api.test.ts`](../../tests/unit/deep-dive-api.test.ts) (`4/4` tes lulus): Mencakup seluruh 11 poin Section 14B (200 OK, 404 slug hilang, 404 artikel `DRAFT`, 404 terjemahan hilang, pengurutan `orderIndex ASC`, deduplikasi sitasi, 1 query batch paper, 1 query batch evidence, fallback bukti hilang tanpa crash, proteksi mismatch lintas paper, amplop error `400`/`404`, dan filter `PUBLISHED` Explore).

---

## 20. Hasil Pengujian Playwright

- **`pnpm --dir "D:\Website\knowvia" exec playwright test`: PASS (`26/26` tes Chromium lulus dalam `11.0s`, `BypassSandbox: true`, dengan `KNOWVIA_E2E_SEED_FIXTURE=1`)**.
- Mencakup `19` skenario `frontend-foundation.spec.ts` (7 viewport × `id`/`en`, drawer `390px` + `input >= 16px` + font Google Sans Flex/Code, switcher `ID`/`EN`, keyboard, redirect `308`, Follow-up Auth) serta `7` skenario [`explore-deep-dive.spec.ts`](../../tests/e2e/explore-deep-dive.spec.ts) (`Explore` ID/EN + filter topik, 5 viewport Reader `390/768/1024/1200/1440px`, `DepthToggle` Simple/Detailed/Academic + KaTeX + Table, urutan 5 section dengan `FINDINGS` berulang, `EvidencePopover` terverifikasi, fixture fallback bukti hilang di ID & EN, & `0` console error).
- **Catatan Kejujuran:** Pengujian browser ini menggunakan fixture terkontrol (`KNOWVIA_E2E_SEED_FIXTURE=1`) dari `prisma/seed-data.ts`, bukan koneksi live PostgreSQL.

---

## 21. Hasil `typecheck`, `lint`, dan `build`

Dijalankan setelah edit kode terakhir:
- `pnpm --dir "D:\Website\knowvia" typecheck`: **PASS** (`0` error)
- `pnpm --dir "D:\Website\knowvia" lint`: **PASS** (`0` error, `0` warning)
- `pnpm --dir "D:\Website\knowvia" build`: **PASS** (`Next.js 15.5.29`, `/[locale]/deep-dive/[slug]` `124 kB` + dynamic route `/api/v1/deep-dives/[slug]`)

---

## 22. Pertimbangan Performa

- **Zero N+1:** Hidrasi sitasi dijalankan tepat dalam 2 batch query (`paper.findMany` + `evidenceCitation.findMany`).
- **Pemisahan Bundle Client:** `ChartBlock` memakai `next/dynamic(..., { ssr: false })` sehingga Recharts hanya diunduh bila artikel memiliki blok `chart`; `block-renderer` mengimpor langsung dari `content-blocks.schema` agar kode server `node:crypto` tidak masuk client bundle.
- **Caching Aman:** Header `Cache-Control: public, s-maxage=60, stale-while-revalidate=300` hanya diterapkan pada konten publik `PUBLISHED` per `lang`, dan `locale`/`slug` dipisahkan penuh.

---

## 23. Keterbatasan yang Diketahui

1. Gambar `storageKey` pada artikel `seed-data.ts` menampilkan fallback editorial aman (`ImageBlock` placeholder dengan `alt` dan keterangan ketersediaan storage) saat MinIO belum berjalan di lingkungan lokal.
2. Pencarian di Explore saat ini melakukan pencocokan teks pada katalog `PUBLISHED` Deep Dive (pencarian penuh multi-provider & `pgvector` RAG baru masuk pada fase berikutnya).

---

## 24. Deviasi dari Blueprint dan Design System

**Tidak ada deviasi dari blueprint teknis v1.1.2 maupun Design System v1.0.1.** Satu mekanisme lingkungan uji (`KNOWVIA_E2E_SEED_FIXTURE=1`) ditambahkan secara terisolasi pada `seed-fixture.ts` agar pengujian Playwright atas konten seed `prisma/seed-data.ts` dapat dijalankan saat Docker/PostgreSQL belum aktif; pada kondisi normal (`KNOWVIA_E2E_SEED_FIXTURE` tidak disetel), sistem selalu membaca langsung ke PostgreSQL dan menampilkan Error State bila DB mati.

---

## 25. Konfirmasi Schema, Migrasi, dan Seed Data

Dikonfirmasi bahwa pada Phase 1.7B:
- **`prisma/schema.prisma` TIDAK diubah.**
- **`prisma/migrations/` TIDAK ditambah atau diubah.**
- **`prisma/seed.ts` dan `prisma/seed-data.ts` TIDAK diubah.**

---

## 26. Keterbatasan Verifikasi Runtime

| Aspek Runtime | Status | Keterangan |
|---|---|---|
| Query Explore & `GET /api/v1/deep-dives/:slug` terhadap PostgreSQL 16 nyata | **BLOCKED** | Docker Desktop & instance PostgreSQL lokal belum berjalan |
| `prisma migrate deploy` & `prisma db seed` | **BLOCKED** | Membutuhkan PostgreSQL 16 + pgvector aktif |
| Pengambilan gambar nyata melalui MinIO S3 Signed URL | **BLOCKED** | Membutuhkan container MinIO lokal aktif |

---

## 27. Rekomendasi Langkah Selanjutnya

Lanjutkan ke **Phase 1 Verification Gate** segera setelah Docker Desktop (`PostgreSQL 16 + pgvector`, `Redis 7`, `MinIO`) dinyalakan:
1. Salin `.env.example` ke `.env`, jalankan `pnpm infra:up`, `pnpm db:migrate:deploy`, dan `pnpm prisma db seed`.
2. Verifikasi `GET /api/v1/health` mengembalikan `200 OK` (`db: "ok", redis: "ok"`).
3. Verifikasi `GET /api/v1/deep-dives/spaced-retrieval-long-term-retention?lang=id` & `?lang=en`, halaman `/id`, `/en`, serta login akun seeded terhadap PostgreSQL & Redis nyata (tanpa `KNOWVIA_E2E_SEED_FIXTURE=1`).
4. Setelah Phase 1 Verification Gate lulus, lanjutkan ke **Phase 2 — Research Library & External Paper Providers**.
