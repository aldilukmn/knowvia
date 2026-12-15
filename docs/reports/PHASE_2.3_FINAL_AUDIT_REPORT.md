# Laporan Audit Final & Verifikasi Git — Knowvia Phase 2.3

**Proyek:** Knowvia — *A pathway to knowledge.*  
**Tanggal Audit:** 15 Desember 2026  
**Cabang Target:** `phase/2.3-federated-search-ingestion`  
**`HEAD` Saat Audit:** `9ab455f1bedeeb863e3aa2a5b30694e6c581a09c12a2358ab4b905ac3a39c316` (`9ab455f`)  
**Commit Implementasi & Pengujian:** `2086815898e42a9dbdf695934e1c2a79648d94bc8c3574b729a60ef12ecfe208` (`2086815`)  
**Dasar Cabang (*Base*):** `phase/2.2-metadata-normalization` (`4a8b0e9`)  
**Dokumen Acuan Audit:** `docs/reports/PHASE_2.3_IMPLEMENTATION_REPORT.md`  
**Verdict Akhir:** **PASS WITH MINOR ISSUES**

---

## 1. Executive Summary

Audit independen terhadap implementasi **Knowvia Phase 2.3 — Federated Search, Unified Research Library & Detail-Triggered Ingestion** telah dilakukan langsung terhadap kode sumber, basis data PostgreSQL 16 Docker, endpoint provider eksternal nyata (*live read-only smoke test*), histori Git, dan eksekusi ulang seluruh suite pengujian pada `HEAD` (`9ab455f`).

### Fakta Terverifikasi (Lulus Penuh)
- **Kontrak Inti Produk Terpenuhi:** Halaman `src/app/[locale]/papers/page.tsx` menyajikan satu pengalaman Research Library terpadu (PostgreSQL + OpenAlex) tanpa pemisahan rute internal/eksternal; pencarian murni *read-only* tanpa persistensi DB; persistensi hanya berjalan saat detail eksternal dibuka (`resolveAndIngestExternalPaper()`); identitas `AMBIGUOUS` tidak menghasilkan baris baru; data benih `isCurated === true` tetap utuh.
- **Pemeriksaan Statis & Build:** `prisma validate`, `git diff -- prisma/` (kosong), `tsc --noEmit`, `eslint .`, `vitest run` (`26/26` berkas, `154/154` test), `vitest run --config vitest.integration.config.ts` (`2/2` berkas, `10/10` test terhadap PostgreSQL 16 Docker), serta `next build` (`12/12` static pages + seluruh dynamic & API routes) seluruhnya lulus.
- **Live Provider API Smoke Test:** Pengujian read-only nyata ke OpenAlex (`200`), Crossref (`200`), dan Unpaywall (`200`) berhasil menggunakan konfigurasi `.env` aktual tanpa modifikasi DB.
- **Integritas Git & Secret Hygiene:** Cabang `phase/2.3-federated-search-ingestion` diturunkan sah dari `phase/2.2-metadata-normalization` (`4a8b0e9`), sudah di-push ke `origin`, dan bebas dari `.env` maupun kebocoran kredensial.

### Temuan yang Menurunkan Verdict ke `PASS WITH MINOR ISSUES`
1. **Defek Terverifikasi — *Client-Side Race Condition & Double-Fetch* pada `ResearchLibraryClient` (`src/components/papers/research-library-client.tsx`):** Pada eksekusi ulang Playwright E2E di `HEAD` (`9ab455f`), `tests/e2e/research-library.spec.ts:117` gagal (`29 passed, 1 failed` dari 30 test) akibat urutan `papers-prev-page` yang disusul `papers-sort-select` (`publication_date`) memicu *double-fetch* (`router.replace` meng-trigger RSC `initialData` + `useEffect` bersamaan dengan `fetch("/api/v1/papers/search")`) tanpa `AbortController` atau sequence guard. Respons lama (`cited_by_count`: `120 / 92 / 64 sitasi`) menimpa state UI meski `<select>` menampilkan `"Terbaru"`.
2. **Inakurasi Kecil pada Laporan Awal (`PHASE_2.3_IMPLEMENTATION_REPORT.md` Bagian 3):** Laporan implementasi menyebut parameter `openAccess` mendukung `"false"` serta ada parameter `source` (`all | internal | external`). Pada kode aktual `src/lib/research/search/search.types.ts` (L8–21), `SEARCH_OPEN_ACCESS_FILTER` hanya `["all", "true"]` dan parameter `source` tidak ada di skema Zod maupun UI.
3. **Keterbatasan Algoritmik Lintas Halaman & Skala:** `findReconciliationCandidatesForExternalItems()` (`internal-search.repository.ts` L323–351) menggabungkan `doi`, `externalIds`, dan `publicationYear` dalam satu klausa `OR` dengan `take: 50`; ukuran halaman gabungan bisa mencapai `2 * perPage`; tidak ada *global cross-source relevance ranking*; dan paper internal yang sudah tampil di halaman 1 berpotensi muncul ulang jika ditemukan kembali pada halaman OpenAlex `p >= 2`.
4. **Catatan Kebersihan Link & HTTP Semantics:** Tautan ke `/papers/external/...` di `paper-result-card.tsx` belum menyetel `prefetch={false}`, dan `GET /api/v1/papers/external/[provider]/[...externalId]` menjalankan operasi tulis DB pada metode HTTP `GET`.

---

## 2. Federated Search & Pagination Audit

Audit dilakukan pada `src/lib/research/search/federated-search.service.ts`, `src/lib/research/search/internal-search.repository.ts`, `src/lib/research/search/reconciliation.ts`, `src/lib/research/search/search.types.ts`, dan `src/components/papers/research-library-client.tsx`.

### A. Fakta Terverifikasi
1. **Penggabungan Sumber:** `searchUnifiedPapers()` (`federated-search.service.ts` L40–64) memanggil `searchInternalPapers()` (PostgreSQL) dan `provider.searchPapers()` (OpenAlex, hanya jika `query.q.trim().length > 0`) secara paralel via `Promise.all`. Jika `q === ""`, OpenAlex dilewati dengan status `sources.external.status = "SKIPPED"`.
2. **Sorting Relevance yang Jujur (Tanpa Skor Global Fiktif):**
   - `reconcileUnifiedSearchResults()` (`reconciliation.ts` L132–138) tidak menciptakan skor numerik lintas sumber. Untuk `sort === "relevance"`, seluruh hasil `IN_LIBRARY` ditempatkan di segmen atas (diurutkan di SQL melalui `isCurated DESC, citationCount DESC NULLS LAST, publicationYear DESC NULLS LAST, id ASC` — **bukan** `ts_rank` full-text search PostgreSQL), lalu diikuti segmen `EXTERNAL` mempertahankan urutan OpenAlex.
   - Untuk `cited_by_count` dan `publication_date`, pengurutan ulang (`compareUnifiedItemsBySort()`, `reconciliation.ts` L100–130) berjalan per halaman atas gabungan irisan halaman `page` dari masing-masing sumber (*per-page merge sort*).
3. **Total Count yang Jujur:** `federated-search.service.ts` L123–127 mengembalikan `internalTotalCount: internalResult.totalCount`, `externalTotalCount` langsung dari OpenAlex, dan **`combinedTotalCount: shouldCallExternal ? null : internalResult.totalCount`** sehingga tidak pernah mengarang total gabungan fiktif atau menyembunyikan potensi irisan duplikat lintas sumber.
4. **Toleransi Degradasi OpenAlex:** Kegagalan upstream OpenAlex ditangkap oleh `isolateProviderCall()` (`federated-search.service.ts` L83–96), mencatat warning terstruktur, menyetel `sources.external.status = "DEGRADED"`, menampilkan banner peringatan di `research-library-client.tsx` (L315–331), dan tetap menyajikan hasil PostgreSQL internal.

### B. Keterbatasan Teknis & Temuan
1. **Divergensi Pagination Ketika Jumlah Hasil Berbeda:** Kedua sumber di-slice secara independen dengan `(page, perPage)` masing-masing, lalu disatukan tanpa pemotongan ulang (`reconciliation.ts` L216–226), dengan `hasNextPage = internalResult.hasNextPage || externalHasNextPage` (`federated-search.service.ts` L122). Konsekuensinya:
   - Satu halaman dapat memuat hingga **`2 * perPage` item** selama kedua sumber sama-sama memiliki data pada halaman tersebut, kemudian jumlah item menyusut setelah salah satu sumber habis.
   - Pada `cited_by_count` dan `publication_date`, karena OpenAlex dan PostgreSQL mengembalikan irisan per-halaman masing-masing, hasil halaman 2 dari salah satu sumber tetap dapat memiliki tanggal lebih baru atau sitasi lebih tinggi dibanding ekor halaman 1 sumber lainnya (*per-page merge*, bukan *global k-way merge pagination*).
2. **Tampilan Counter Bar pada UI:** `research-library-client.tsx` (L361–372) merender `data.sources.internal.count` dan `data.sources.external.count` (jumlah baris pada halaman aktif), sementara `pagination.internalTotalCount` dan `pagination.externalTotalCount` hanya tersedia pada payload API dan belum ditampilkan di bar metrik UI.
3. **Defek Client Race Condition (Tereproduksi pada Audit E2E):** `executeSearch()` (`research-library-client.tsx` L78–120) memanggil `router.replace(...)` sekaligus `fetch("/api/v1/papers/search?...")` tanpa membatalkan request sebelumnya (`AbortController`) maupun melacak ID urutan request, dan `useEffect` (L61–76) menyinkronkan ulang state dari `initialData` Server Component. Saat pengguna berpindah halaman lalu segera mengganti pengurutan (`research-library.spec.ts` L115–116), respons lama menimpa hasil terbaru.
4. **Ketidakcocokan Dokumentasi Laporan Awal:** `PHASE_2.3_IMPLEMENTATION_REPORT.md` Bagian 3 menuliskan `openAccess` (`all | true | false`) dan `source` (`all | internal | external`). Kode terverifikasi pada `search.types.ts` L8–21 hanya mendefinisikan `SEARCH_OPEN_ACCESS_FILTER = ["all", "true"]` dan tidak memiliki field `source`.

---

## 3. Reconciliation Audit

Audit dilakukan pada `src/lib/research/search/internal-search.repository.ts` dan `src/lib/research/search/reconciliation.ts`.

### A. Fakta Terverifikasi
1. **Penggunaan Kembali Mesin Identitas Phase 2.2:** `toIdentityCandidateFromInternalRow()` (`internal-search.repository.ts` L136–160) memetakan baris PostgreSQL (`id`, `doi`, `title`, `publicationYear`, `isCurated`, `paperAuthors`, `externalIds`) ke `resolvePaperIdentity()`, menjaga konsistensi aturan identitas antara pencarian dan ingesti.
2. **Deduplikasi & Perlindungan Ambiguitas dalam Satu Halaman:** `reconcileUnifiedSearchResults()` (`reconciliation.ts` L184–214) memetakan hasil `MATCHED` menjadi satu entri `IN_LIBRARY` (menambah `deduplicatedCount`), dan memetakan hasil `AMBIGUOUS` sebagai `AMBIGUOUS_CANDIDATE` tanpa menggabungkan atau menimpa catatan kanonis. Terbukti pada unit test `federated-search-reconciliation.test.ts` dan PostgreSQL integration test `paper-ingestion-search.pg.test.ts`.
3. **Kandidat Silang Halaman Dasar:** `findReconciliationCandidatesForExternalItems()` (`internal-search.repository.ts` L291–352) mencari padanan kanonis di luar irisan `searchInternalPapers()` melalui DOI, `(provider, externalId)`, dan `publicationYear`.

### B. Keterbatasan Lintas Halaman
1. **Risiko Batas `take: 50` pada Single-`OR` Query:** `findReconciliationCandidatesForExternalItems()` (`internal-search.repository.ts` L323–351) menggabungkan filter eksak (`doi`, `externalIds`) dan filter lebar (`publicationYear: { in: years }`) ke dalam satu query `where: { OR: orClauses }` dengan batas **`take: 50`** tanpa `orderBy` maupun filter kueri. Pada koleksi produksi yang besar (>50 paper di tahun yang sama), 50 baris acak dari `publicationYear` dapat memenuhi limit sebelum kecocokan eksak DOI / `(provider, externalId)` ikut terbaca.
2. **Potensi Re-Injeksi Internal pada Halaman Eksternal `p >= 2`:** `includedPaperIds` (`reconciliation.ts` L175, L189–197) hanya mengetahui paper yang ada pada halaman internal `page` yang sama. Jika paper internal `X` muncul di halaman 1 dan juga muncul di halaman 2 OpenAlex, sistem dapat menampilkan `X` kembali sebagai `IN_LIBRARY` di halaman 2 karena `internalResult` halaman 2 tidak memuat `X`, sementara `reconciliationCandidates` memuat `X` dan mempromosikannya ke `unifiedMap`.

---

## 4. Provider Integration Status

Pemeriksaan dilakukan pada `src/infrastructure/providers/`, `src/lib/research/enrichment/selective-enrichment.service.ts`, konfigurasi `.env` (hanya memeriksa status konfigurasi kunci env tanpa mencetak nilai), serta eksekusi *live read-only smoke test*.

| Provider & Peran | Unit Test (Mock HTTP/Adapter) | Integration Test (PostgreSQL 16 + Mock Adapter) | Playwright E2E (`E2eMockOpenAlexAdapter`) | Live API Smoke Test (Nyata, *Read-Only*, 15 Des 2026) |
|---|---|---|---|---|
| **OpenAlex** (`PRIMARY_DISCOVERY`) | **PASS** — `openalex-adapter.test.ts` (5), `federated-search-reconciliation.test.ts` (4) | **PASS** — `paper-ingestion-search.pg.test.ts` (3 test dengan mock OpenAlex) | **29/30 PASS, 1 FAIL** di bug UI sort race `research-library.spec.ts:117` (mock adapter berfungsi) | **PASS** — `OPENALEX_MAILTO` terkonfigurasi. `searchPapers("retrieval practice", perPage: 2)` HTTP `200` (`1596ms`, `totalCount: 1056411`, `firstId: "W2160889488"`); `fetchPaperByExternalId("W2160889488")` HTTP `200` (`400ms`, `fetchMatched: true`). |
| **Crossref** (`DOI_ENRICHMENT`) | **PASS** — `paper-ingestion-enrichment.test.ts` (4 test mencakup validasi & isolasi 503) | **PASS** — `paper-ingestion-search.pg.test.ts` (mock Crossref enrichment & rollback/curated protection) | Dilewati saat `KNOWVIA_E2E_MOCK_PROVIDERS=1` (`selective-enrichment.service.ts` L123) | **PASS** — `CROSSREF_MAILTO` terkonfigurasi. `fetchPaperByExternalId("10.1038/nature12373")` HTTP `200` (`1822ms`, `found: true`, `publisher: "Springer Science and Business Media LLC"`, `year: 2013`). |
| **Unpaywall** (`OPEN_ACCESS_ENRICHMENT`) | **PASS** — `paper-ingestion-enrichment.test.ts` (validasi DOI, cek `hasConfiguredEmail`, preservasi `openAccess`) | **PASS** — `paper-ingestion-search.pg.test.ts` (mock Unpaywall mengisi `openAccess: true` untuk paper baru) | Dilewati saat `KNOWVIA_E2E_MOCK_PROVIDERS=1` (`selective-enrichment.service.ts` L123) | **PASS** — `UNPAYWALL_EMAIL` terkonfigurasi. `fetchPaperByExternalId("10.1038/nature12373")` HTTP `200` (`1685ms`, `hasEmail: true`, `found: true`, `isOpenAccess: true`, `status: "green"`). |
| **Semantic Scholar & PubMed** | Terdaftar di tipe/enum saja | Tidak diaktifkan (di luar cakupan Phase 2.3) | Tidak digunakan | **TIDAK DIUJI / BELUM DIAKTIFKAN** (`selectProviderAdapter()` mengembalikan HTTP `400 VALIDATION_ERROR`). |

**Catatan Penting:**
- *Live API smoke test* di atas dieksekusi langsung melalui `OpenAlexProvider`, `CrossrefProvider`, dan `UnpaywallProvider` secara *read-only* tanpa memanggil repository DB sehingga 0 baris ditambahkan ke PostgreSQL.
- Alur gabungan E2E terhadap API OpenAlex/Crossref/Unpaywall nyata di browser tidak dijalankan untuk menjaga determinisme CI dan melindungi database pengembangan; E2E memakai `E2eMockOpenAlexAdapter` dan mengembalikan pengayaan selektif lebih awal saat `KNOWVIA_E2E_MOCK_PROVIDERS === "1"`.

---

## 5. Ingestion Safety Audit

Audit kode dan eksekusi pengujian pada `src/lib/research/papers/paper-ingestion.service.ts`, `src/infrastructure/database/paper-identity.repository.ts`, `src/lib/research/enrichment/selective-enrichment.service.ts`, `src/app/[locale]/papers/external/[provider]/[...externalId]/page.tsx`, dan `src/app/api/v1/papers/external/[provider]/[...externalId]/route.ts`.

| Jaminan Keamanan Ingesti | Status Verifikasi | Bukti Kode & Pengujian |
|---|---|---|
| **1. Search tidak menulis ke DB** | **TERVERIFIKASI** | `searchUnifiedPapers()` hanya memanggil `searchInternalPapers()` + `findReconciliationCandidatesForExternalItems()` (keduanya `findMany`/`count`). Terbukti pada `paper-ingestion-search.pg.test.ts` (`totalPapersAfter === totalPapersBefore`) dan `federated-search-reconciliation.test.ts`. |
| **2. Membuka detail eksternal memicu ingesti** | **TERVERIFIKASI** | `[...externalId]/page.tsx` L60–71 memanggil `resolveAndIngestExternalPaper()`, lalu memanggil `redirect("/[locale]/papers/<paperId>")`. Endpoint API `GET /api/v1/papers/external/...` L32 juga memicu fungsi yang sama. |
| **3. Paper eksisting memakai canonical record** | **TERVERIFIKASI** | Fast-path `findPaperByProviderExternalId()` (`paper-ingestion.service.ts` L119–132 -> `action: "REUSED"`) serta pencocokan DOI/bibliografi di `persistNormalizedPaper()` mencegah pembuatan baris ganda. Terbukti pada `paper-ingestion-search.pg.test.ts`. |
| **4. Identitas `AMBIGUOUS` tidak membuat record baru** | **TERVERIFIKASI** | Jika `persisted.action === "AMBIGUOUS"`, `resolveAndIngestExternalPaper()` (L169–182) mengembalikan `{ status: "AMBIGUOUS", paperId: null }` dan UI merender `ExternalIngestionState kind="ambiguous"`. Diuji pada PostgreSQL 16 di `paper-ingestion-search.pg.test.ts`. |
| **5. Concurrent requests tanpa duplikasi** | **TERVERIFIKASI** | Diuji dengan pemanggilan paralel `Promise.all([resolveAndIngestExternalPaper(...), resolveAndIngestExternalPaper(...)])` pada `paper-ingestion-search.pg.test.ts` (L271–304) serta `P2002` concurrency recovery di `paper-identity-repository.pg.test.ts`; menghasilkan tepat 1 baris DB dan 1 `paperId` identik. |
| **6. Curated records tetap terlindungi** | **TERVERIFIKASI** | `shouldEnrichWithCrossref()` dan `shouldEnrichWithUnpaywall()` mengembalikan `false` jika `record.isCurated` bernilai `true`; `enrichPaperSelectively()` L145 melakukan early-return; dan `CURATED_PROTECTED_FIELDS` di `persistNormalizedPaper()` diuji pada PostgreSQL 16. |
| **7. Kegagalan provider sekunder tidak memblokir detail** | **TERVERIFIKASI** | `enrichPaperSelectively()` membungkus Crossref & Unpaywall dalam `isolateProviderCall()` + `try/catch` lokal (`selective-enrichment.service.ts` L154–234). Terbukti pada unit test `paper-ingestion-enrichment.test.ts` saat Crossref 503. |

### Catatan Keamanan & Operasional Ingesti (Minor)
1. **Belum Ada `prefetch={false}` pada Tautan Detail Eksternal:** `paper-result-card.tsx` (L128, L156) merender komponen `<Link href={targetHref}>` (Next.js App Router) tanpa `prefetch={false}`. Ketika `sourceStatus === "EXTERNAL"`, Next.js berpotensi melakukan prefetch rute `.../papers/external/[provider]/[...externalId]` saat kartu masuk viewport — dan karena halaman server tersebut memanggil `resolveAndIngestExternalPaper()`, *background prefetch* dapat memicu ingesti lebih awal sebelum klik eksplisit pengguna.
2. **Efek Samping Tulis pada Endpoint `GET` API:** `GET /api/v1/papers/external/[provider]/[...externalId]` melakukan mutasi database melalui permintaan `GET`, yang menyimpang dari idempotensi semantik REST meski hasilnya deterministik terhadap state akhir dan dibatasi rate-limiter `30 req/min` (`enforcePublicReadRateLimit(..., 30)`).
3. **Ketiadaan `loading.tsx`:** Rute server `papers/external/[provider]/[...externalId]/page.tsx` belum memiliki `loading.tsx` khusus untuk status tunggu selama fetch upstream + ingesti + pengayaan berlangsung.

---

## 6. Test Evidence (Eksekusi Ulang Aktual pada `HEAD` `9ab455f`)

Seluruh verifikasi di bawah dijalankan ulang langsung oleh auditor pada tanggal **15 Desember 2026** terhadap commit `9ab455f`, **bukan** disalin dari laporan implementasi sebelumnya.

| Pemeriksaan | Perintah Aktual | Hasil Aktual Audit (15 Des 2026) | Catatan Teknis |
|---|---|---|---|
| **Prisma Validate** | `pnpm exec prisma validate` | **PASS** (`The schema at prisma\schema.prisma is valid`) | Tanpa warning perubahan skema |
| **Zero Prisma Diff** | `git diff phase/2.2-metadata-normalization..HEAD -- prisma/` | **PASS** (0 baris diff) | Skema, migrasi, & seed identik Phase 2.2 |
| **TypeScript** | `pnpm typecheck` (`tsc --noEmit`) | **PASS** (exit `0`) | Strict mode seluruh repo |
| **ESLint** | `pnpm lint` (`eslint .`) | **PASS** (exit `0`) | 0 errors, 0 warnings |
| **Unit Tests** | `pnpm test` (`vitest run`) | **PASS** (`26 passed (26)` berkas, `154 passed (154)` test, `21.97s`) | Mencakup `federated-search-reconciliation.test.ts` (4) & `paper-ingestion-enrichment.test.ts` (4) |
| **PostgreSQL 16 Integration** | `pnpm test:integration` (`vitest run --config vitest.integration.config.ts`) | **PASS** (`2 passed (2)` berkas, `10 passed (10)` test, `5.90s`) | `paper-identity-repository.pg.test.ts` (7/7) & `paper-ingestion-search.pg.test.ts` (3/3) |
| **Production Build** | `pnpm build` (`next build`) | **PASS** (exit `0`, `12/12` static pages + seluruh dynamic & API routes) | Middleware `51.3 kB`; seluruh rute `/[locale]/papers*` & 5 API route terkompilasi |
| **Live Provider Smoke Test** | `pnpm exec tsx -e "..."` (OpenAlex, Crossref, Unpaywall) | **PASS** (`3/3` HTTP `200` read-only) | Tanpa tulis database |
| **Playwright Full E2E** | `$env:KNOWVIA_E2E_SEED_FIXTURE="1"; $env:KNOWVIA_E2E_MOCK_PROVIDERS="1"; pnpm exec playwright test --workers=1 --reporter=list` | **29 passed, 1 failed (`30 total`, `1.4m`)** | `explore-deep-dive` (7/7 PASS), `frontend-foundation` (18/18 PASS), `theme` (4/4 PASS), **`research-library.spec.ts` GAGAL di baris 117** (`paper-card-ext:OPENALEX:W990001001` tidak tampak akibat *client race condition* pada langkah sort cepat) |
| **Seed Integrity PostgreSQL** | `docker exec knowvia-postgres psql -U knowvia -d knowvia -c "SELECT id, doi, citation_count, open_access, is_curated, (metadata_provenance IS NULL) AS prov_is_null FROM papers ORDER BY citation_count DESC NULLS LAST;"` | **PASS** (`3 rows`) | Hanya 3 benih asli: `50000000-...001` (`10.5555/knowvia.sample.2026.001`, `42`, `t`, `t`, `prov_is_null=t`), `...002` (`...002`, `29`, `t`, `t`, `t`), `...003` (DOI kosong, `7`, `f`, `t`, `t`) |

**Pembuktian Inkonsistensi E2E Baris 117 dari `error-context.md`:**  
Snapshot aksesibilitas Playwright menunjukkan pada saat gagal, `<select data-testid="papers-sort-select">` bernilai `[selected] Terbaru`, namun kartu teratas yang tampil di grid adalah `120 sitasi` (`W990001006`, tahun `2023`), `92 sitasi` (`W990001002`, tahun `2026`), dan `64 sitasi` — membuktikan respons `cited_by_count` (atau RSC revalidation sebelumnya) mengalahkan pembaruan `publication_date`. Sebelumnya pada run pertama `task-3290` (1.0m) tes yang sama sempat lewat karena timing jaringan lokal berbeda, membuktikan bug ini bersifaat *flaky race condition* di klien.

---

## 7. Git Branch, Commit, Ancestry & Push Status

Seluruh pemeriksaan Git diverifikasi langsung pada `D:\Website\knowvia`:

| Item Audit Git | Hasil Terverifikasi | Status |
|---|---|---|
| **Cabang Aktif** | `phase/2.3-federated-search-ingestion` tracking `origin/phase/2.3-federated-search-ingestion` | **PASS** |
| **Commit Hash Laporan** | Implementasi: `2086815898e42a9dbdf695934e1c2a79648d94bc8c3574b729a60ef12ecfe208` (`2086815`); Docs: `9ab455f1bedeeb863e3aa2a5b30694e6c581a09c12a2358ab4b905ac3a39c316` (`9ab455f`) — identik dengan yang tercatat di `PHASE_2.3_IMPLEMENTATION_REPORT.md` | **PASS** |
| **Parent & Ancestry** | `9ab455f` -> `2086815` -> `4a8b0e9` (`phase/2.2-metadata-normalization`). `git merge-base --is-ancestor phase/2.2-metadata-normalization HEAD` keluar dengan kode `0` | **PASS** |
| **Remote & Push Status** | `refs/heads/phase/2.3-federated-search-ingestion` ada di `origin` (`9ab455f`), identik dengan `HEAD` lokal | **PASS** |
| **Cabang Lain** | `phase/1-foundation` (`17a6e54`), `phase/2.1-provider-foundation` (`edccba9`), `phase/2.2-metadata-normalization` (`4a8b0e9`) tetap sinkron dengan remote tanpa modifikasi tak sengaja | **PASS** |
| **Working Tree** | 0 berkas *tracked* termodifikasi; 2 berkas *untracked* pra-eksisting (`docs/reports/GITGUARDIAN_SECURITY_AUDIT.md`, `docs/reports/GIT_PHASE_COMMIT_REPORT.md`) + laporan audit baru `PHASE_2.3_FINAL_AUDIT_REPORT.md` | **BERSIH (tracked)** |
| **Keamanan Secret** | `.gitignore:21` mengabaikan `.env`; pemindaian diff `phase/2.2-metadata-normalization..HEAD` (47 berkas, `+6596/-30`) tidak menemukan token, private key, password, ataupun connection string berkredensial | **PASS** |

---

## 8. Known Limitations & Rekomendasi Perbaikan

Untuk kejelasan keputusan teknis sebelum memasuki Phase 2.4, temuan dan keterbatasan dipisahkan sebagai berikut:

### A. Defek & Inakurasi yang Memerlukan Tindak Lanjut
1. **[Prioritas Tinggi — Defek UI/E2E] `ResearchLibraryClient` Double-Fetch & Race Condition (`src/components/papers/research-library-client.tsx`):**  
   - **Fakta:** `executeSearch()` menembak `router.replace()` dan `fetch("/api/v1/papers/search")` bersamaan tanpa `AbortController` / request sequence counter. Terbukti menyebabkan 1 kegagalan E2E (`research-library.spec.ts:117`) pada eksekusi ulang audit.
   - **Rekomendasi:** Tambahkan `AbortController` dan monotonic `requestSeqRef` di `executeSearch()`, serta hindari double-fetch antara `router.replace` (atau gunakan `window.history.replaceState` untuk sinkronisasi URL pasca-fetch, atau serahkan pembaruan murni pada navigasi URL App Router). Tambahkan unit/Playwright regression test untuk perpindahan pagination -> sort beruntun cepat.
2. **[Prioritas Sedang — Inakurasi Dokumentasi] Perbedaan `PHASE_2.3_IMPLEMENTATION_REPORT.md` vs `search.types.ts`:**  
   - **Fakta:** Laporan implementasi menyebut dukungan `openAccess: "false"` dan parameter `source`. Kode aktual hanya mendukung `openAccess: "all" | "true"` tanpa parameter `source`.
   - **Rekomendasi:** Perbarui catatan di laporan implementasi atau jadikan laporan audit final ini sebagai rujukan kanonis perilaku API Phase 2.3.
3. **[Prioritas Sedang — Perilaku Prefetch Next.js] `prefetch={false}` pada Kartu Hasil Eksternal (`src/components/papers/paper-result-card.tsx`):**  
   - **Fakta:** `<Link href="/papers/external/...">` belum memakai `prefetch={false}`, sehingga browser berpotensi mem-prefetch halaman server ingesti saat tautan masuk viewport.
   - **Rekomendasi:** Set `prefetch={false}` pada `<Link>` ketika `item.sourceStatus === "EXTERNAL"` agar *Detail-Triggered Ingestion* murni dipicu oleh klik eksplisit pengguna.

### B. Keterbatasan Arsitektural & Algoritmik (Diterima untuk Lingkup Phase 2.3)
1. **Tanpa Global Cross-Source Relevance Score:** `sort = "relevance"` menggunakan *segmented ordering* (internal terkurasi lebih dulu, lalu eksternal OpenAlex) tanpa `ts_rank` PostgreSQL ataupun normalisasi skor BM25 lintas sumber.
2. **Ukuran Halaman Dinamis & Per-Page Sort:** Karena pagination PostgreSQL dan OpenAlex berjalan paralel pada nomor halaman yang sama tanpa pemotongan ulang, satu halaman dapat berisi hingga `2 * perPage` item dan pengurutan `cited_by_count` / `publication_date` hanya berlaku per jendela halaman aktif.
3. **Potensi Batas `take: 50` & Duplikasi Lintas Halaman pada Rekonsiliasi:** `findReconciliationCandidatesForExternalItems()` dapat tergeser oleh baris `publicationYear` saat katalog internal membesar (>50 paper per tahun), dan paper internal halaman 1 yang muncul ulang di halaman `p >= 2` OpenAlex akan ikut dirender kembali pada halaman `p`.
   - **Rekomendasi Lanjutan (Phase 2.4 / Skalabilitas):** Pisahkan lookup eksak (`doi`, `externalIds`) dari lookup heuristik tahun/judul, dan tambahkan filter `excludePaperIds` atau stabilisasi cursor sebelum katalog internal tumbuh besar.
4. **Semantik `GET` untuk Ingesti & UI Loading Route:** Endpoint API `GET /api/v1/papers/external/...` melakukan persistensi idempoten pada metode `GET`, dan halaman App Router `external/.../page.tsx` belum memiliki `loading.tsx`.
5. **UI Metric Bar vs Pagination Totals:** UI menampilkan jumlah item per halaman aktif (`sources.*.count`), belum mengekspos `internalTotalCount` dan `externalTotalCount`.

---

## 9. Final Verdict

**Verdict: `PASS WITH MINOR ISSUES`**

- **Alasan tidak `FAIL`:** Seluruh kontrak arsitektur inti Phase 2.3 berjalan andal di runtime nyata: pencarian 100% *read-only*, *detail-triggered ingestion* idempoten & aman konkurensi terhadap PostgreSQL 16 (10/10 integration test), identitas ambigu diblokir dari auto-create, `isCurated` terlindungi, unit test 154/154 hijau, `prisma validate` / `typecheck` / `eslint` / `next build` lulus, OpenAlex/Crossref/Unpaywall lulus *live read-only smoke test* (3/3 HTTP 200), data benih PostgreSQL tetap bersih (3 rows), dan status Git/ancestry/remote bersih tanpa kebocoran secret.
- **Alasan tidak `PASS` penuh:** Terdapat satu defek nyata pada klien (`ResearchLibraryClient` *double-fetch / stale-response race condition*) yang tereproduksi langsung saat audit ulang E2E (`tests/e2e/research-library.spec.ts:117` gagal -> 29/30 passed), bersama tiga catatan minor (`prefetch={false}` pada link eksternal, batas `take: 50` single-`OR` pada kandidat rekonsiliasi, dan ketidaksesuaian parameter `openAccess`/`source` pada narasi laporan awal).

**Keputusan Rekomendasi:** Disarankan menyelesaikan satu patch terarah pada `ResearchLibraryClient` (plus `prefetch={false}` pada link eksternal dan pemisahan query kandidat eksak vs heuristik) serta memverifikasi 30/30 Playwright E2E stabil sebelum melanjutkan fitur baru di Phase 2.4.
