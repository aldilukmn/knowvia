# Laporan Hardening Phase 2.3.1 — Search Reliability & Ingestion Safety Hardening

**Proyek:** Knowvia — *A pathway to knowledge.*  
**Tanggal:** 15 Desember 2026  
**Cabang Git:** `phase/2.3-federated-search-ingestion`  
**Dasar Hardening:** `9ab455f` (pasca-audit `PHASE_2.3_FINAL_AUDIT_REPORT.md`)  
**Commit Kode & Regression Tests:** `cd67270ba126dba04e968bbe38547aa5ebd0114d0ede1e9cdcc53ab47e0c14c0` (`cd67270`)  
**Verdict Akhir:** **PASS**

---

## 1. Temuan Audit Awal (`PHASE_2.3_FINAL_AUDIT_REPORT.md`)

Audit independen pada `9ab455f` menghasilkan verdict **`PASS WITH MINOR ISSUES`** dengan empat temuan tindak lanjut:
1. **Race Condition & Double-Fetch pada `ResearchLibraryClient` (`src/components/papers/research-library-client.tsx`):** `executeSearch()` memicu `router.replace()` (revalidasi RSC `initialData` + `useEffect`) bersamaan dengan `fetch("/api/v1/papers/search")` tanpa pembatalan maupun *sequence guard*, sehingga respons usang (`cited_by_count`) menimpa state UI terbaru (`publication_date`) dan menggagalkan `tests/e2e/research-library.spec.ts:117` (`29/30 passed`).
2. **Potensi Prefetch Triggering Ingestion pada Tautan Eksternal (`src/components/papers/paper-result-card.tsx`):** `<Link>` menuju `/papers/external/[provider]/[...externalId]` belum menyetel `prefetch={false}`, sehingga Next.js App Router berpotensi melakukan prefetch rute server ingesti sebelum klik eksplisit pengguna.
3. **Risiko `take: 50` Single-`OR` pada Candidate Lookup (`src/lib/research/search/internal-search.repository.ts`):** `findReconciliationCandidatesForExternalItems()` menggabungkan pencocokan eksak (`doi`, `externalIds`) dan heuristik `publicationYear` dalam satu klausa `OR` dengan batas `take: 50`, berisiko menggeser kecocokan eksak ketika banyak paper berbagi tahun terbit yang sama.
4. **Akurasi Dokumentasi (`docs/reports/PHASE_2.3_IMPLEMENTATION_REPORT.md`):** Bagian 3 masih menyebut dukungan `openAccess: "false"` serta parameter `source`, dan belum menegaskan sifat tersegmentasi / *per-page* pada sorting & pagination.

---

## 2. Perubahan Kode & Berkas (`cd67270` + Docs)

Seluruh perubahan dilakukan langsung pada `phase/2.3-federated-search-ingestion` tanpa mengubah skema database, migrasi, atau seed:

| Berkas | Perubahan |
|---|---|
| `src/components/papers/research-library-client.tsx` | Menghapus `router.replace()` dari `executeSearch()`; mengganti sinkronisasi URL dengan `window.history.replaceState()`; menambahkan `AbortController` + monotonic `requestSeqRef` serta sinkronisasi bersih saat `initialData` berubah akibat navigasi penuh. |
| `src/components/papers/paper-result-card.tsx` | Menyetel `prefetch={isExternal ? false : undefined}` pada kedua elemen `<Link>` (judul kartu dan tautan CTA footer) untuk item berstatus `EXTERNAL`. |
| `src/lib/research/search/internal-search.repository.ts` | Memisahkan `findReconciliationCandidatesForExternalItems()` menjadi 2 kueri terisolasi: Stage 1 *exact lookup* (`doi`, `externalIds`) dan Stage 2 *heuristic lookup* (`title`, `publicationYear`, dengan pengecualian `id: { notIn: exactIds }`). |
| `tests/unit/research-library-client.test.tsx` | Berkas unit test baru (2 test): verifikasi *out-of-order stale response guard* + `AbortController`, serta verifikasi `prefetch={false}` eksklusif pada kartu `EXTERNAL`. |
| `tests/unit/federated-search-reconciliation.test.ts` | Menambah 1 unit test yang membuktikan eksekusi 2 kueri (`exact` lalu `heuristic`) dan ketahanan exact match ketika Stage 2 mengembalikan 50 baris heuristik bertahun sama. |
| `tests/integration/paper-ingestion-search.pg.test.ts` | Menambah 1 PostgreSQL 16 integration test dengan >50 baris sintetis bertahun sama (2024) + 1 exact DOI + 1 exact `(provider, externalId)`, memastikan kedua exact match selalu ditemukan. |
| `tests/e2e/research-library.spec.ts` | Menambah bukti *no-prefetch ingestion* (pemantauan request jaringan + cek Prisma `null` sebelum klik) dan simulasi respons tertunda `cited_by_count` (~450ms) melalui `page.route` untuk menguji ketahanan race condition. |
| `docs/reports/PHASE_2.3_IMPLEMENTATION_REPORT.md` | Menyelaraskan dokumentasi `search.types.ts`: `openAccess` hanya `all` | `true`, menghapus parameter `source`, serta mencatat urutan tersegmentasi & *per-page merge*. |
| `docs/README.md` | Mengindeks `PHASE_2.3_FINAL_AUDIT_REPORT.md` dan `PHASE_2.3.1_HARDENING_REPORT.md`. |

---

## 3. Strategi Perbaikan Race Condition (`ResearchLibraryClient`)

Strategi tunggal yang diterapkan memisahkan secara tegas antara **navigasi rute penuh** dan **interaksi pencarian di klien**:
1. **Satu Jalur Pencarian Interaktif (Tanpa Competing RSC Fetch):** Interaksi di dalam `ResearchLibraryClient` (submit kueri, ubah tahun/OA filter, ganti pengurutan, prev/next page, reset, retry) hanya memanggil `fetch("/api/v1/papers/search?...", { signal })` dan memperbarui URL browser via `window.history.replaceState(window.history.state, "", nextHref)` menggunakan `window.location.pathname`. Dengan tidak memanggil `router.replace()`, App Router tidak memicu revalidasi Server Component `page.tsx` yang sebelumnya berlomba dengan `fetch()` klien.
2. **Navigasi Penuh Tetap Didukung:** Navigasi lintas rute atau dari `SearchTriggerDialog` di navbar tetap memuat Server Component `page.tsx` dengan `initialData` baru; `useEffect([initialData])` membatalkan request klien aktif (`abortControllerRef.current?.abort()`), menaikkan `requestSeqRef.current`, lalu menyinkronkan form dan daftar hasil.
3. **Pembatalan + Penjaga Urutan Monotonik (`AbortController` + `requestSeqRef`):** Setiap `executeSearch()` membatalkan controller sebelumnya, membuat `AbortController` baru, dan mencatat `const requestId = ++requestSeqRef.current`. Respons ditolak jika `requestId !== requestSeqRef.current || controller.signal.aborted` sebelum dan sesudah parsing `await response.json()`, sehingga respons lama yang datang terlambat tidak pernah menimpa UI, nilai `<select>`, maupun parameter URL terbaru.

---

## 4. Bukti Ingestion Tidak Terpicu oleh Prefetch

1. **Verifikasi Unit (`tests/unit/research-library-client.test.tsx`):** Memeriksa atribut `data-prefetch` pada hasil render `PaperResultCard`: kartu `EXTERNAL` (`ext:OPENALEX:W990001001`) menyetel `prefetch="false"` baik pada `<Link>` judul maupun tombol footer `open-paper-...`, sementara kartu `IN_LIBRARY` mempertahankan perilaku prefetch default (`prefetch` tidak disetel ke `false`).
2. **Verifikasi E2E Nyata (`tests/e2e/research-library.spec.ts`):** Listener `page.on("request")` mencatat seluruh permintaan yang mengandung `/papers/external/` atau `/api/v1/papers/external/` selama halaman `/id/papers?q=retrieval` dimuat, dipaginasi, di-sort, di-scroll (`scrollIntoViewIfNeeded()`), dan di-hover (`hover()`) selama 250ms pada `open-paper-ext:OPENALEX:W990001001`.
   - Hasil: `preClickExternalRequests` kosong (`[]`) dan pemeriksaan langsung ke PostgreSQL melalui `PrismaClient` memastikan DOI `10.9999/knowvia-e2e-external-001` bernilai **`null`** sebelum klik eksplisit. Baru setelah `.click()` dijalankan, browser berpindah ke `/id/papers/<uuid>` dan record tersimpan di PostgreSQL.

---

## 5. Hasil Pemisahan Lookup Rekonsiliasi (Exact vs Heuristic)

`findReconciliationCandidatesForExternalItems()` (`src/lib/research/search/internal-search.repository.ts`) kini menjalankan dua tahap baca:
- **Stage 1 (Exact):** Mencocokkan hanya `{ doi: { in: dois } }` dan `{ externalIds: { some: { OR: externalPairs } } }` dengan batas `take: Math.max(50, externalItems.length * 4)`.
- **Stage 2 (Heuristic):** Mencocokkan judul (`equals`, `mode: "insensitive"`, maksimal 25 judul unik) dan `publicationYear: { in: years }` dengan `{ id: { notIn: exactIds } }`, `orderBy: [{ isCurated: "desc" }, { id: "asc" }]`, dan `take: 50`.
- **Penggabungan:** Hasil `exactRows` selalu diletakkan terlebih dahulu lalu dilengkapi oleh `heuristicRows` tanpa duplikasi `id`, sementara aturan `resolvePaperIdentity()` dan perlindungan `AMBIGUOUS` Phase 2.2 tetap utuh.
- **Pembuktian PostgreSQL 16 Nyata (`tests/integration/paper-ingestion-search.pg.test.ts`):** Saat 55 baris sintetis bertahun `2024` dimasukkan bersama 1 target exact DOI dan 1 target exact `(OPENALEX, externalId)` di tahun `2024`, `findReconciliationCandidatesForExternalItems()` selalu mengembalikan kedua target exact tersebut.

---

## 6. Hasil Regression Test & Pengujian 3x Berturut-turut Playwright E2E

Menjalankan ulang suite lengkap Playwright secara berurutan (`$env:KNOWVIA_E2E_SEED_FIXTURE="1"; $env:KNOWVIA_E2E_MOCK_PROVIDERS="1"; pnpm exec playwright test --workers=1 --reporter=list`) terhadap build produksi aktual (`pnpm build`) setelah seluruh perbaikan:

| Putaran E2E | Cakupan Spec (4 Berkas) | Hasil | Durasi | Status Race & No-Prefetch Regression |
|---|---|---|---|---|
| **Run 1/3** | `explore-deep-dive` (7), `frontend-foundation` (18), `research-library` (1), `theme` (4) | **30 passed, 0 failed** | `1.4m` | `research-library.spec.ts:84` **PASS** |
| **Run 2/3** | `explore-deep-dive` (7), `frontend-foundation` (18), `research-library` (1), `theme` (4) | **30 passed, 0 failed** | `1.2m` | `research-library.spec.ts:84` **PASS** |
| **Run 3/3** | `explore-deep-dive` (7), `frontend-foundation` (18), `research-library` (1), `theme` (4) | **30 passed, 0 failed** | `1.3m` | `research-library.spec.ts:84` **PASS** |

---

## 7. Ringkasan Seluruh Hasil Pemeriksaan

| Pemeriksaan | Perintah | Hasil Aktual |
|---|---|---|
| **Prisma Validation** | `pnpm exec prisma validate` | **PASS** |
| **Schema / Seed Diff Check** | `git diff -- prisma/` | **PASS** (0 baris diff) |
| **TypeScript Typecheck** | `pnpm typecheck` (`tsc --noEmit`) | **PASS** (exit `0`) |
| **ESLint** | `pnpm lint` (`eslint .`) | **PASS** (exit `0`) |
| **Unit Tests** | `pnpm test` (`vitest run`) | **PASS** (`27 passed (27)` berkas, `157 passed (157)` tests, `47.43s`) |
| **PostgreSQL 16 Integration** | `pnpm test:integration` (`vitest run --config vitest.integration.config.ts`) | **PASS** (`2 passed (2)` berkas, `11 passed (11)` tests, `6.21s`) |
| **Production Build** | `pnpm build` (`next build`) | **PASS** (`12/12` static pages + seluruh dynamic & API routes) |
| **Playwright 3x E2E Suite** | 3x `pnpm exec playwright test --workers=1 --reporter=list` | **PASS** (`30/30` x 3 = `90/90` skenario lulus berturut-turut) |
| **Seed Integrity PostgreSQL** | `docker exec knowvia-postgres psql -U knowvia -d knowvia -c "SELECT id, doi, citation_count, open_access, is_curated, (metadata_provenance IS NULL) AS prov_is_null FROM papers ORDER BY citation_count DESC NULLS LAST;"` | **PASS** (tepat 3 baris benih asli utuh: `...001`, `...002`, `...003`) |

---

## 8. Database & Schema Diff

- `git diff -- prisma/` bernilai **kosong**. Tidak ada perubahan pada `prisma/schema.prisma`, `prisma/migrations/`, `prisma/seed.ts`, maupun `prisma/seed-data.ts`.
- Kebijakan `CURATED_PROTECTED_FIELDS` dan `resolvePaperIdentity()` pada Phase 2.2 tetap utuh tanpa modifikasi.

---

## 9. Status Git, Commit & Push

- **Format Repository:** SHA-256 dipertahankan (tidak melakukan `git init`, rebase, amend, maupun rewrite history).
- **Cabang Aktif:** `phase/2.3-federated-search-ingestion`
- **Urutan Commit Terbaru:**
  - `9ab455f` (basis audit Phase 2.3)
  - `cd67270` (`cd67270ba126dba04e968bbe38547aa5ebd0114d0ede1e9cdcc53ab47e0c14c0`): `fix(phase-2.3.1): harden federated search client race guard, disable external prefetch, and split reconciliation lookup` (`7 files changed, 612 insertions(+), 31 deletions(-)`)
  - Commit dokumentasi hardening & audit akan ditambahkan tepat setelah laporan ini tanpa mengubah commit lama.
- **Berkas Untracked Pra-Eksisting:** `docs/reports/GITGUARDIAN_SECURITY_AUDIT.md` dan `docs/reports/GIT_PHASE_COMMIT_REPORT.md` tetap dipertahankan tidak terhapus/tidak di-stage, dan `.env` tetap diabaikan oleh `.gitignore`.

---

## 10. Known Limitations (Batasan Arsitektur yang Masih Tersisa)

Batasan berikut merupakan cakupan arsitektural Phase 2.3 yang sengaja tidak di-redesign pada tahap hardening ini:
1. **Tanpa Global Cross-Source Relevance Score & Global Pagination:** `sort = "relevance"` tetap menggunakan *segmented ordering* (`IN_LIBRARY` terkurasi lebih dulu, lalu `EXTERNAL` OpenAlex), dan `cited_by_count` / `publication_date` mengurutkan irisan halaman `page` dari masing-masing sumber (*per-page merge*, hingga `2 * perPage` item per halaman).
2. **Potensi Kemunculan Ulang Paper Internal Halaman 1 di Halaman OpenAlex `p >= 2`:** Karena `includedPaperIds` hanya melacak item pada halaman internal `page` aktif, paper internal halaman 1 yang juga terdeteksi pada halaman `p >= 2` OpenAlex dapat ikut tampil sebagai `IN_LIBRARY` di halaman `p` tanpa penomoran cursor global lintas sumber.
3. **Batas `take: 50` pada Tahap Heuristik Lintas Tahun:** Meski exact match (`doi`, `externalIds`) kini aman di kueri Stage 1 terpisah, kueri heuristik Stage 2 masih dibatasi `take: 50` (mengurutkan `isCurated DESC, id ASC`) untuk menjaga performa tanpa index FTS/trigram tambahan.
4. **Semantik HTTP `GET` & Status UI Metrik:** Endpoint `GET /api/v1/papers/external/[provider]/[...externalId]` melakukan persistensi idempoten pada metode `GET`, rute server detail eksternal belum memiliki `loading.tsx`, dan bar metrik UI menampilkan jumlah item pada halaman aktif (`sources.*.count`) daripada `pagination.*TotalCount`.

---

## 11. Final Verdict

**Verdict: `PASS`**

Seluruh temuan defek, celah prefetch, risiko *candidate crowding*, serta ketidakakuratan dokumentasi dari `PHASE_2.3_FINAL_AUDIT_REPORT.md` telah diperbaiki, dilindungi regression test unit + integrasi PostgreSQL 16 + E2E, dan terverifikasi stabil pada **3 kali eksekusi penuh Playwright E2E berturut-turut (`30/30` x 3)** tanpa regresi Phase 1, 2.1, maupun 2.2. Phase 2.3 kini siap dinyatakan selesai.
