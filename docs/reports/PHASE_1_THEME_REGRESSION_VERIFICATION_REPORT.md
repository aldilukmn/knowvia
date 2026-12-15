# PHASE 1 THEME REGRESSION VERIFICATION REPORT
## Independent Verification of Knowvia Phase 1.1–1.7C

**Tanggal Verifikasi:** 15 Desember 2026  
**Direktori Proyek:** `D:\Website\knowvia`  
**Cakupan Verifikasi:** Phase 1.1 – Phase 1.7C (Post-Theme System & Dark Mode Regression Gate)  
**Blueprint & Design System Acuan:** [TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md](../architecture/TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md) & Knowvia Design System v1.0.1  
**Keputusan Akhir:** **`PASS WITH BLOCKERS — READY FOR PHASE 2 WITH DOCUMENTED LIMITATIONS`**

---

## 1. Executive Summary

Verifikasi regresi independen terhadap seluruh fondasi **Knowvia Phase 1 (Phase 1.1–1.7C)** setelah implementasi **Phase 1.7C — Theme System & Dark Mode** menyatakan bahwa seluruh sistem inti bekerja stabil tanpa regresi kritis maupun mayor:

1. **Seluruh fondasi Phase 1 tetap berjalan:** Docker Compose (`knowvia-postgres`, `knowvia-redis`, `knowvia-minio`, `knowvia-minio-init`), PostgreSQL `16.16` + `pgvector` `1.0.0` (`vector(1536)`), 30 model & integritas relasi Prisma, Redis `7` + `RedisRateLimiter`, MinIO bucket policies (`private` vs `public-read`), BullMQ 5-queue worker lifecycle, Auth.js v5 + RBAC live-DB, Content Engine (`ContentDocument v1`), Explore, dan Deep Dive Reader semuanya lolos pengujian runtime nyata tanpa fixture UI.
2. **Light, Dark, dan System bekerja konsisten:** Mode default `"system"` mengikuti preferensi perangkat secara real-time, pilihan manual `"light"` / `"dark"` tersimpan di `localStorage["knowvia-theme"]`, bertahan setelah reload, navigasi lintas halaman, dan pembukaan ulang konteks browser baru, tersinkron lintas tab via `StorageEvent`, serta bebas FOUC berkat `THEME_INIT_SCRIPT` di `<head>`.
3. **Nol regresi fitur & layout:** Penambahan `ThemeSwitcher` tidak menyebabkan horizontal overflow maupun wrapping navigasi di viewport `390–1440px` (`id` & `en`), `0` warna hex Light-only tersisa di `src/components/` maupun `src/app/`.
4. **Cakupan uji diperluas tanpa melemahkan baseline:** Unit test meningkat dari `92/92` (`16` file) pada Verification Gate awal (dan `96/96` pada laporan Phase 1.7C) menjadi **`100/100` (`17` file)**, sedangkan Playwright E2E meningkat dari `25/25` menjadi **`29/29`** skenario Chromium.
5. **Satu-satunya blocker berstatus `BLOCKED` tetap pre-existing:** Live **Google OAuth** masih berstatus `BLOCKED / EXTERNAL DEPENDENCY` karena `AUTH_GOOGLE_ID` dan `AUTH_GOOGLE_SECRET` kosong di `.env` lokal (sama dengan Verification Gate sebelum Phase 1.7C; bukan regresi tema).

---

## 2. Verification Scope

Verifikasi ini mencakup pemeriksaan independen atas kode sumber aktual, konfigurasi lingkungan, layanan container hidup, dan antarmuka browser pada:
- **Phase 1.1:** Project initialization, stack Next.js `15.5.29` / React `19.3.1` / TypeScript strict / pnpm `12.18.0` / Fontsource & `next-intl`.
- **Phase 1.2:** Docker Compose (`docker-compose.yml`), `.env` key validation (`src/config/env.ts`).
- **Phase 1.3:** Schema Prisma 6 (`30` model, `13` enum), migrasi SQL (`20261214000000_init_knowvia_schema`), `pgvector(1536)`, HNSW/GIN/partial unique indexes, `CHECK` constraints, dan trigger.
- **Phase 1.4:** Content Engine `ContentDocument v1` (`12` block types, Zod schema, citation integrity, reading time) dan data seed.
- **Phase 1.5:** Core infrastructure (`Prisma` singleton, `Redis` & Lua `RedisRateLimiter`, `S3StorageAdapter`, `BullMQ` queues & workers, `withApiHandler`, `/api/v1/health`).
- **Phase 1.6:** Auth.js v5 (`Credentials` + conditional `Google`), `crypto.scrypt` unique salt, `PrismaAdapter`, JWT session, RBAC database-backed (`USER`, `EDITOR`, `ADMIN`), `/id/login`, `/id/register`.
- **Phase 1.7A:** Frontend Foundation (`PublicShell`, `SiteHeader`, mobile drawer, `SiteFooter`, `SearchTriggerDialog`, UI primitives, `/[locale]/explore` `308` redirect).
- **Phase 1.7B:** Explore (`/[locale]`) & Deep Dive Reader (`/[locale]/deep-dive/[slug]`), `DepthToggle`, `ReadingTocSidebar`, `EvidencePopover`, `ChartBlock`, `Table`, `MathBlock` (KaTeX), `SafeMarkdown`.
- **Phase 1.7C:** Theme System (`src/lib/theme/theme.ts`, `ThemeProvider`, `THEME_INIT_SCRIPT`, `ThemeSwitcher`, token Light *Warm Paper* & Dark *Deep Charcoal* di `src/app/globals.css`).

**Batasan Non-Regresi yang Ditaati:** Tidak ada perubahan business logic, skema database, migrasi, konfigurasi Auth/RBAC, API contract, maupun dependensi; tidak ada reset database atau operasi destruktif; hanya penambahan test gap tema ([`tests/unit/theme.test.tsx`](../../tests/unit/theme.test.tsx) dan [`tests/e2e/theme.spec.ts`](../../tests/e2e/theme.spec.ts)), aset screenshot regresi, serta laporan ini.

---

## 3. Previous Baseline Comparison

Perbandingan langsung terhadap laporan baseline [`PHASE_1_VERIFICATION_REPORT.md`](./PHASE_1_VERIFICATION_REPORT.md) (15 Desember 2026, pra-1.7C) dan [`PHASE_1.7C_IMPLEMENTATION_REPORT.md`](./PHASE_1.7C_IMPLEMENTATION_REPORT.md):

| Aspek Pemeriksaan | Baseline Gate (`1.1–1.7B`) | Baseline Implementasi `1.7C` | Hasil Verifikasi Saat Ini (`1.1–1.7C`) | Delta / Status Regresi |
|---|---|---|---|---|
| **Hardcoded Colors (`src/components`, `src/app`)** | *Belum diaudit dark mode* | `0` match | **`0` match** | **Sama (`PASS`, bersih)** |
| **TypeScript (`pnpm typecheck`)** | `PASS` (exit `0`) | `PASS` (exit `0`) | **`PASS` (exit `0`)** | **Tidak ada regresi** |
| **ESLint (`pnpm lint`)** | `PASS` (exit `0`) | `PASS` (exit `0`) | **`PASS` (exit `0`)** | **Tidak ada regresi** |
| **Vitest (`pnpm test`)** | `16` file, `92/92` | `17` file, `96/96` | **`17` file, `100/100` (`23.31s`)** | **`+4` unit test tema baru (`PASS`)** |
| **Production Build (`next build`)** | `PASS` (`10/10` pages) | `PASS` (`10/10` pages) | **`PASS` (`10/10` pages, exit `0`)** | **Tidak ada regresi** |
| **Playwright E2E** | `25/25` | `25/25` (+ skrip ad-hoc) | **`29/29` (`18.0s`)** | **`+4` E2E test tema permanen (`PASS`)** |
| **Docker/PG/Redis/MinIO/BullMQ/RBAC** | `PASS` (Google OAuth `BLOCKED`) | *Fokus ke UI/theme* | **`PASS`** (Google OAuth tetap `BLOCKED`) | **Tidak ada regresi** |

---

## 4. Theme Functional Verification

Verifikasi fungsional dilakukan melalui 8 unit test di [`tests/unit/theme.test.tsx`](../../tests/unit/theme.test.tsx), 4 E2E spec permanen di [`tests/e2e/theme.spec.ts`](../../tests/e2e/theme.spec.ts), dan pengujian browser produksi nyata tanpa fixture:

| Skenario Uji | Ekspektasi | Hasil Aktual | Status |
|---|---|---|---|
| **Light Mode** | Tema terang konsisten, semua token semantic ter-resolve (`--bg-canvas: #F6F2EB`, `--bg-surface: #FFFDF9`, `--fg-primary: #181715`, `--muted: #EEE8DE`), elemen terbaca jelas | Terverifikasi di Explore, Deep Dive, Auth, Dialog, Popover, Drawer, Footer (`0` hardcoded light colors) | **`PASS`** |
| **Dark Mode** | Tema gelap konsisten (`--bg-canvas: #0E0E0D` / `rgb(14, 14, 13)`, `--fg-primary: #F6F2EB` / `rgb(246, 242, 235)`, `--muted: #1F1F1C`), tidak ada warna Light-only tertinggal | Terverifikasi di seluruh halaman/komponen; `.katex` mewarisi `rgb(246, 242, 235)`; chart memakai `--chart-1..5` | **`PASS`** |
| **System Mode (Default)** | Pengguna baru default ke `"system"`, mendeteksi `prefers-color-scheme`, dan berubah real-time saat preferensi perangkat berubah | Saat `localStorage` kosong, `ThemeSwitcher` menandai `Sistem`/`System`; `emulateMedia` Light ↔ Dark memperbarui DOM & CSS secara seketika | **`PASS`** |
| **Manual Override vs OS Change** | Memilih `"light"` atau `"dark"` tidak tertimpa perubahan preferensi OS; kembali ke `"system"` langsung mengikuti OS | Terverifikasi di Vitest (`mm.triggerChange`) dan Playwright (`emulateMedia` berlawanan dengan pilihan manual) | **`PASS`** |
| **Persistence (Reload & Navigation)** | Pilihan bertahan setelah `reload` dan navigasi `/id` → Deep Dive → `/id/login` | Terverifikasi di Playwright (`theme.spec.ts`) & runtime produksi | **`PASS`** |
| **Browser Context Reopen** | Pembukaan ulang konteks browser dengan `storageState` tetap mempertahankan pilihan | Konteks baru dibuka pada `colorScheme: "light"` dengan `storageState` berisi `"dark"` → langsung aktif `.dark` di `domcontentloaded` | **`PASS`** |
| **Cross-Tab Synchronization** | Perubahan tema di tab A menyinkronkan tab B via `StorageEvent` dan mengabaikan key lain | Terverifikasi pada Vitest (`StorageEvent`) dan multi-tab `BrowserContext` di `theme.spec.ts` | **`PASS`** |
| **Anti-FOUC Initial Load** | Tidak ada flash tema salah saat muat awal ketika Dark atau System+Dark aktif | Pada `waitUntil: "domcontentloaded"`, `document.documentElement.classList.contains("dark")` sudah `true` dan `data-theme="dark"` | **`PASS`** |
| **`localStorage` kosong / valid / tidak valid** | Kosong atau nilai invalid (`"sepia"`, `""`, `"corrupted-theme-value"`) jatuh kembali ke `"system"` | Terverifikasi di Vitest & `theme.spec.ts`: `readStoredThemePreference()` dan `ThemeProvider` kembali ke `"system"` | **`PASS`** |
| **`localStorage` tidak dapat diakses** | Melempar `SecurityError` pada `getItem`/`setItem` atau akses `window.localStorage` tidak menyebabkan crash | Terverifikasi `0` exception & `0` `pageerror`; `ThemeProvider` tetap merespons tema OS setelah mount. *(Lihat Temuan #1 pada Bagian 12 untuk catatan pra-hidrasi `THEME_INIT_SCRIPT`)* | **`PASS`** *(temuan minor terdokumentasi)* |

---

## 5. Theme Visual Regression

Pemeriksaan visual dilakukan pada Chromium `1280×900` (desktop) dan `390×844` (mobile) melawan server produksi nyata tanpa fixture, diuji pada mode **Light**, **Dark**, **System (Light)**, dan **System (Dark)**. Seluruh screenshot disimpan di [`docs/reports/assets/phase-1-theme-regression/`](./assets/phase-1-theme-regression/):

| # | Area UI | Aspek Visual Diperiksa | Light Evidence | Dark Evidence | Status |
|---|---|---|---|---|---|
| 1 | **Explore (`/[locale]`)** | Canvas/surface hierarchy, tipografi, topic chips aktif/non-aktif, kartu Deep Dive, badge `Terbit Editorial` & `Open Access` terpisah, tombol & tautan | [`01-explore-light.png`](./assets/phase-1-theme-regression/01-explore-light.png) | [`01-explore-dark.png`](./assets/phase-1-theme-regression/01-explore-dark.png) | **`PASS`** |
| 2 | **Deep Dive Reader** | Reading column, `DepthToggle`, metadata sumber, blockquote, callout hijau terverifikasi, `ReadingTocSidebar` (`bg-sidebar`), hirarki permukaan & reading comfort | [`02-deep-dive-light.png`](./assets/phase-1-theme-regression/02-deep-dive-light.png) | [`02-deep-dive-dark.png`](./assets/phase-1-theme-regression/02-deep-dive-dark.png) | **`PASS`** |
| 3 | **Header, Navigation & Dropdown** | Navbar single-line, search trigger `Ctrl+K`, `ThemeSwitcher` dropdown elevated (`#262622` di Dark), active item highlight, focus indicator terlihat | [`03-header-dropdown-light.png`](./assets/phase-1-theme-regression/03-header-dropdown-light.png) | [`03-header-dropdown-dark.png`](./assets/phase-1-theme-regression/03-header-dropdown-dark.png) | **`PASS`** |
| 4 | **Mobile Navigation Drawer** | Drawer `Sheet` di `390×844`, `ThemeSwitcher` segmented (`Terang/Gelap/Sistem`), badge `Segera`, tombol `Masuk`/`Daftar`, `scrollWidth === 390` | [`04-mobile-drawer-light.png`](./assets/phase-1-theme-regression/04-mobile-drawer-light.png) | [`04-mobile-drawer-dark.png`](./assets/phase-1-theme-regression/04-mobile-drawer-dark.png) | **`PASS`** |
| 5 | **Footer (`SiteFooter`)** | Permukaan `bg-surface`, link navigasi & akun, `LocaleSwitcher`, `ThemeSwitcher` segmented, border pemisah | [`05-footer-light.png`](./assets/phase-1-theme-regression/05-footer-light.png) | [`05-footer-dark.png`](./assets/phase-1-theme-regression/05-footer-dark.png) | **`PASS`** |
| 6 | **Login & Auth Error State** | Kartu form `AuthShell`, input border `#787368` (Dark), primary button `#7BA4FF` dengan teks `#0E1320`, alert error destruktif (`"Email atau kata sandi tidak valid."` terlihat jelas di Dark; lihat catatan timing capture Light pada Bagian 12) | [`06-login-error-light.png`](./assets/phase-1-theme-regression/06-login-error-light.png) | [`06-login-error-dark.png`](./assets/phase-1-theme-regression/06-login-error-dark.png) | **`PASS`** |
| 7 | **Register & Validation State** | Validasi per field (`Nama`, `Email`, `Kata Sandi`, `Konfirmasi`), label & placeholder terbaca kontras | [`07-register-error-light.png`](./assets/phase-1-theme-regression/07-register-error-light.png) | [`07-register-error-dark.png`](./assets/phase-1-theme-regression/07-register-error-dark.png) | **`PASS`** |
| 8 | **Search Dialog (`Ctrl+K`)** | Overlay `--bg-overlay`, permukaan dialog elevated, focus ring input search, kotak info `--info-soft`, tombol tutup | [`08-search-dialog-light.png`](./assets/phase-1-theme-regression/08-search-dialog-light.png) | [`08-search-dialog-dark.png`](./assets/phase-1-theme-regression/08-search-dialog-dark.png) | **`PASS`** |
| 9 | **Evidence Popover** | Badge `Bukti Terverifikasi` hijau (`#6FCF77` di Dark), popover elevated `#262622`, kotak kutipan `--bg-surface-muted`, metadata paper & DOI monospace | [`09-evidence-popover-light.png`](./assets/phase-1-theme-regression/09-evidence-popover-light.png) | [`09-evidence-popover-dark.png`](./assets/phase-1-theme-regression/09-evidence-popover-dark.png) | **`PASS`** |
| 10 | **Charts (Recharts)** | Warna bar (`--chart-1` `#2C4CC7`/`#7BA4FF`, `--chart-2` `#246326`/`#6FCF77`), gridlines `--border`, tick & legend terbaca tanpa hardcoded hex | [`10a-chart-light.png`](./assets/phase-1-theme-regression/10a-chart-light.png) | [`10a-chart-dark.png`](./assets/phase-1-theme-regression/10a-chart-dark.png) | **`PASS`** |
| 11 | **Tables** | Header row `bg-muted`, border pemisah sel `--border` (`#2C2B27`), teks kontras tinggi, caption terbaca | [`10b-table-math-light.png`](./assets/phase-1-theme-regression/10b-table-math-light.png) | [`10b-table-math-dark.png`](./assets/phase-1-theme-regression/10b-table-math-dark.png) | **`PASS`** |
| 12 | **Code & Mathematical Blocks (KaTeX)** | KaTeX `.katex` mewarisi `color: inherit` (`rgb(246, 242, 235)` di Dark) di atas box `bg-muted`; inline `<code>` DOI/statistik memakai `bg-muted text-foreground` | [`02-deep-dive-light.png`](./assets/phase-1-theme-regression/02-deep-dive-light.png) | [`10b-table-math-dark.png`](./assets/phase-1-theme-regression/10b-table-math-dark.png) | **`PASS`** |
| 13 | **Empty States** | Explore pencarian kosong (`?q=xyznonexistentquery99999`) & halaman 404 `/id/deep-dive/non-existent-slug` konsisten dengan token permukaan | [`11-explore-empty-light.png`](./assets/phase-1-theme-regression/11-explore-empty-light.png) | [`11-explore-empty-dark.png`](./assets/phase-1-theme-regression/11-explore-empty-dark.png) / [`11-notfound-dark.png`](./assets/phase-1-theme-regression/11-notfound-dark.png) | **`PASS`** |
| 14 | **Loading States** | Komponen [`Skeleton`](../../src/components/ui/skeleton.tsx) memakai `bg-muted` (`--muted` terverifikasi `#eee8de` Light / `#1f1f1c` Dark) untuk fallback `ChartBlock`; tombol submit form menampilkan spinner `Memverifikasi...` (terlihat di `06-login-error-light.png`). *Route-level `loading.tsx` belum tersedia di Phase 1 (`NOT APPLICABLE` untuk route file, `PASS` untuk komponen UI loading)* | [`06-login-error-light.png`](./assets/phase-1-theme-regression/06-login-error-light.png) | *Token `--muted: #1f1f1c` terverifikasi* | **`PASS`** *(komponen UI)* |
| 15 | **Error States** | Alert error login (`--destructive*`), validasi form register (`text-destructive`), halaman Deep Dive 404 (`not-found.tsx`), serta fallback gambar/evidence pada reader | [`11-notfound-light.png`](./assets/phase-1-theme-regression/11-notfound-light.png) | [`06-login-error-dark.png`](./assets/phase-1-theme-regression/06-login-error-dark.png) / [`11-notfound-dark.png`](./assets/phase-1-theme-regression/11-notfound-dark.png) | **`PASS`** |

---

## 6. Infrastructure Verification

Seluruh verifikasi dijalankan non-destruktif terhadap container dan konfigurasi aktual:

| Komponen | Observasi Aktual | Status |
|---|---|---|
| **Docker Compose (`docker-compose.yml`)** | `docker compose config --quiet` exit `0`; network bridge `knowvia_local` & volumes `knowvia_postgres_data`, `knowvia_redis_data`, `knowvia_minio_data` aktif | **`PASS`** |
| **PostgreSQL 16 (`knowvia-postgres`)** | Image `pgvector/pgvector:pg16`, status `Up (healthy)` pada `127.0.0.1:5432` | **`PASS`** |
| **Redis 7 (`knowvia-redis`)** | Image `redis:7-alpine`, status `Up (healthy)` pada `127.0.0.1:6379`; `PING` → `PONG`; `appendonly = yes`; `maxmemory-policy = noeviction` | **`PASS`** |
| **Redis Rate Limiter (`RedisRateLimiter`)** | Pengujian langsung Lua `INCR`/`PEXPIRE`/`PTTL` (`limit: 2, windowMs: 5000`): panggilan 1 (`remaining: 1`) & 2 (`remaining: 0`) diizinkan; panggilan 3 ditolak (`allowed: false`, `retryAfterSeconds: 5`, `degraded: false`); key uji dibersihkan | **`PASS`** |
| **MinIO (`knowvia-minio`, `knowvia-minio-init`)** | `knowvia-minio` `Up (healthy)` pada `9000–9001`, `knowvia-minio-init` `Exited (0)`; bucket `knowvia-uploads` (`private`: `403` anonim, `200` signed URL) dan `knowvia-media` (`public-read`: `200` anonim & signed URL) lolos upload/exists/fetch/delete | **`PASS`** |
| **BullMQ 5-Queue Worker Lifecycle** | `createKnowviaWorkers()` menyelesaikan 1 job uji per queue (`paper-ingestion`, `document-extraction`, `embedding-generation`, `paper-analysis`, `editorial-processing`) dengan `{ status: "SKELETON_ACKNOWLEDGED" }`, menguji failure event (`failJobState: "failed"`), membersihkan job uji, dan `shutdownWorkers()` + `closeAllQueues()` bersih | **`PASS`** |
| **API Health (`GET /api/v1/health`)** | HTTP `200`, `{"db": "ok", "redis": "ok"}` terhadap server produksi live | **`PASS`** |

---

## 7. Database Verification

Diperiksa langsung terhadap PostgreSQL `16.16` tanpa reset maupun perubahan schema:

| Pemeriksaan | Hasil Observasi Aktual | Status |
|---|---|---|
| **Prisma CLI (`db:validate` & `db:migrate:status`)** | `The schema at prisma\schema.prisma is valid`; `1 migration found in prisma/migrations`; `Database schema is up to date!` | **`PASS`** |
| **`pgvector` & Dimensi Embedding** | Extension `vector` versi `1.0.0` aktif; kolom `paper_chunks.embedding` bertipe `vector(1536)` | **`PASS`** |
| **Schema, Index, Constraint & Trigger** | `30` tabel user, `13` enum, HNSW index (`paper_chunks_embedding_hnsw_idx`), GIN index (`papers_fts_gin_idx`), `4` partial unique indexes, `6` `CHECK` constraints (`chk_*`), dan trigger `trg_validate_evidence_citation_integrity` terverifikasi | **`PASS`** |
| **Konsistensi Data Seed** | `roles = 3`, `demoUsers = 3` (memiliki **3 salt `scrypt` unik** yang diverifikasi tidak identik), `topics = 4`, `authors = 4`, `papers = 3`, `analysisRuns = 2`, `VERIFIED evidenceCitations = 3`, `PUBLISHED deepDives = 2`, `translations = 4`, `sections = 16` | **`PASS`** |

---

## 8. Authentication & RBAC Verification

| Area Uji | Hasil Observasi Aktual | Status |
|---|---|---|
| **Live Login (`USER`, `EDITOR`, `ADMIN`)** | Login `reader@knowvia.local`, `editor@knowvia.local`, dan `admin@knowvia.local` via `/id/login` redirect ke `/id`; `GET /api/auth/session` mengembalikan `{ id, email, roles }` tanpa `passwordHash` | **`PASS`** |
| **Penolakan Kredensial Salah** | Sandi salah menampilkan pesan error lokal (`Email atau kata sandi tidak valid.`) di UI `/id/login` | **`PASS`** |
| **Session Persistence, Guard & Logout** | `page.reload()` mempertahankan sesi; kunjungan `/id/login` saat sudah login redirect ke `/id`; tombol `Keluar` memulihkan navbar tamu (`Masuk` / `Daftar`) | **`PASS`** |
| **Register Public Security Check** | `POST /api/v1/auth/register` dengan payload `{ email: "reader@knowvia.local", role: "ADMIN", roles: ["ADMIN"] }` ditolak dengan HTTP `400` tanpa duplikasi maupun privilege escalation | **`PASS`** |
| **Live DB-Backed RBAC Matrix** | Eksekusi langsung `withApiHandler(withAdminGuard(...))` ke PostgreSQL 16: tamu → `401`; `USER` + klaim JWT palsu `["ADMIN"]` → `403` (editorial & admin); `EDITOR` → `200` (editorial), `403` (admin); `ADMIN` → `200` (editorial & admin); simulasi kegagalan DB → fail-closed `503` | **`PASS`** |
| **Google OAuth** | `AUTH_GOOGLE_ID` & `AUTH_GOOGLE_SECRET` kosong pada `.env` (sama seperti sebelum Phase 1.7C) | **`BLOCKED`** *(Pre-existing External Dependency)* |

---

## 9. Content Engine Verification

| Pemeriksaan | Hasil Observasi Aktual | Status |
|---|---|---|
| **Validasi Zod `ContentDocument v1`** | Seluruh **48 dokumen JSONB** (`16` sections × `3` kedalaman `simple`/`detailed`/`academic`) dari PostgreSQL 16 ter-parse sukses via `ContentDocumentV1Schema.safeParse()` (`contentParseErrors = 0`) | **`PASS`** |
| **Integritas Referensi Paper & Evidence** | Seluruh **16 referensi sitasi** yang diekstrak via `extractCitationRefs()` valid: setiap `paperId` ada di tabel `papers` dan setiap `evidenceCitationId` terikat pada `paperId` yang sama (`brokenCitationRefs = 0`) | **`PASS`** |
| **Deep Dive Public API** | `GET /api/v1/deep-dives/spaced-retrieval-long-term-retention?lang=id` (`200`, `5` sections), `?lang=en` (`200`), slug fiktif (`404`), `?lang=fr` (`400`) | **`PASS`** |

---

## 10. Explore & Deep Dive Verification

| Pemeriksaan | Hasil Observasi Aktual | Status |
|---|---|---|
| **Explore (`/id`, `/en`)** | Memuat 2 `PUBLISHED` Deep Dives & 4 topik dari PostgreSQL 16 tanpa fixture; filter `?topic=climate-sustainability` menyaring ke 1 kartu; `?q=xyznonexistentquery99999` merender empty state bersih | **`PASS`** |
| **Deep Dive Reader** | Menampilkan ulang urutan `sectionType` berulang (`[1, 2, 3, 4, 5]`), sticky `ReadingTocSidebar`, `DepthToggle` (`Simple`/`Detailed`/`Academic`), `EvidencePopover`, `ChartBlock` SVG Recharts, `Table`, `MathBlock` (KaTeX), inline code, dan fallback aman untuk placeholder gambar yang belum diunggah | **`PASS`** |
| **Console & Page Errors (Live Browser)** | `0` uncaught `pageerror` dan `0` console error aplikasi (1 pesan konsol resource yang diharapkan tercatat terpisah untuk uji halaman 404/placeholder gambar) | **`PASS`** |

---

## 11. Automated Testing Results

Seluruh rangkaian pengujian dijalankan pada kondisi akhir repository setelah pembersihan `.next-verify` dan `test-results`:

| Pengujian | Baseline Gate (`1.1–1.7B`) | Hasil Aktual (`1.1–1.7C`) | Detail | Status |
|---|---|---|---|---|
| **Hardcoded Light Color Scan** | *N/A* | `0` match | `Select-String` di `src/components` & `src/app` | **`PASS`** |
| **TypeScript (`pnpm typecheck`)** | Exit `0` | **Exit `0`** | `tsc --noEmit` | **`PASS`** |
| **ESLint (`pnpm lint`)** | Exit `0` | **Exit `0`** | `eslint .` | **`PASS`** |
| **Vitest (`pnpm test`)** | `16` file, `92/92` | **`17` file, `100/100`** | `0` failed, `0` skipped (`23.31s`) | **`PASS`** |
| **Production Build (`next build`)** | Exit `0` (`10/10`) | **Exit `0` (`10/10`)** | `NEXT_DIST_DIR=.next-verify` (`59s`, `.next-verify` & `tsconfig.json` dibersihkan kembali) | **`PASS`** |
| **Playwright E2E (`playwright test`)** | `25/25` | **`29/29`** | `29` passed, `0` failed, `0` skipped (`18.0s`): `frontend-foundation.spec.ts` (`19`), `explore-deep-dive.spec.ts` (`6`), `theme.spec.ts` (`4`) | **`PASS`** |

---

## 12. Regression Findings

Tidak ditemukan regresi **kritis**, **tinggi**, maupun **sedang** yang disebabkan oleh Phase 1.7C. Ditemukan **2 catatan ringan** (non-blocking) selama audit independen:

1. **[BARU — Severity: Low] Fallback Pra-Hidrasi `THEME_INIT_SCRIPT` saat `localStorage` Memblokir Akses (`SecurityError`)**  
   - **Lokasi:** [`src/lib/theme/theme.ts`](../../src/lib/theme/theme.ts) (`THEME_INIT_SCRIPT`)  
   - **Observasi:** Dalam blok `try { var s = window.localStorage.getItem(k); ... } catch(e) {}`, apabila `window.localStorage.getItem` melempar `SecurityError` (mis. cookie/storage sepenuhnya diblokir browser), eksekusi langsung meloncat ke `catch` sebelum membaca `window.matchMedia("(prefers-color-scheme: dark)")`. Akibatnya, saat OS disetel gelap dengan storage diblokir, halaman tidak crash (`0` error) dan `ThemeProvider` tetap mengaktifkan Dark Mode tepat saat mount (`useEffect`), namun elemen `<html>` belum memiliki `.dark` sebelum hidrasi React.  
   - **Dampak & Klasifikasi:** Sangat rendah (hanya terjadi pada browser yang memblokir total API `localStorage`). Sesuai aturan non-regresi, tidak dilakukan perubahan kode di fase verifikasi ini; perbaikan minimal nantinya cukup memisahkan `try/catch` khusus pemanggilan `localStorage.getItem(k)` saja.
2. **[CATATAN UJI — Non-Product Issue] Timing Screenshot `06-login-error-light.png`**  
   - **Observasi:** Pada skrip verifikasi screenshot, selector `[role="alert"]` menangkap status tepat ketika tombol masih menampilkan spinner loading `"Memverifikasi..."`, sedangkan pesan `"Email atau kata sandi tidak valid."` terlihat penuh pada [`06-login-error-dark.png`](./assets/phase-1-theme-regression/06-login-error-dark.png). Fungsionalitas penolakan login di Light & Dark telah terverifikasi bekerja identik.

---

## 13. Known Blockers

Semua blocker yang tercatat merupakan kondisi **pre-existing** dari sebelum Phase 1.7C (bukan regresi baru):

| # | Blocker / Keterbatasan | Klasifikasi | Dampak ke Phase 2 |
|---|---|---|---|
| 1 | **Google OAuth Credentials Kosong (`AUTH_GOOGLE_ID` & `AUTH_GOOGLE_SECRET`)** | `BLOCKED / EXTERNAL DEPENDENCY` (Pre-existing) | **Tidak menghalangi Phase 2** (Research Library & External Paper Providers); `Credentials` login & RBAC live-DB sudah berjalan penuh, dan Google OAuth dapat diaktifkan kapan saja tanpa perubahan kode/arsitektur. |
| 2 | **Objek Biner Seed Gambar `knowvia-media/deep-dives/spaced-retrieval-design.png` Belum Diunggah ke MinIO** | Pre-existing Minor Operational Note | Tidak menghalangi Phase 2; signed URL MinIO valid dan komponen `ImageBlock` menanganinya aman dengan fallback editorial di Light & Dark. |
| 3 | **Windows DLL Lock saat `pnpm db:generate` Ketika `next dev` Aktif** | Pre-existing OS Operational Note | Pastikan proses `next dev` dihentikan sementara bila mengubah `prisma/schema.prisma` di Phase 2+. |
| 4 | **Rute & Endpoint Phase 2–6 (Research Library, Workspace, Editorial Studio, Admin API, `loading.tsx`)** | `NOT APPLICABLE` untuk Phase 1 (Roadmap Phase 2–6) | Merupakan cakupan kerja Phase berikutnya sesuai blueprint. |

---

## 14. Recommendations

1. **Lanjutkan ke Phase 2 (Research Library & External Paper Providers):** Seluruh prasyarat infrastruktur, database, auth/RBAC, content engine, Explore, Deep Dive Reader, dan Theme System telah siap.
2. **Perbaikan Kecil Opsional (`THEME_INIT_SCRIPT`):** Saat menyentuh [`src/lib/theme/theme.ts`](../../src/lib/theme/theme.ts) di fase mendatang, bungkus hanya pembacaan `localStorage.getItem` dengan `try/catch` terpisah agar fallback ke `matchMedia` tetap berjalan bahkan sebelum hidrasi React ketika `localStorage` diblokir.
3. **Standar Phase 2+:** Pertahankan pemakaian token CSS semantic di [`src/app/globals.css`](../../src/app/globals.css) untuk seluruh komponen baru Research Library agar dukungan Light, Dark, dan System tetap terjaga sejak awal, serta pertahankan [`tests/unit/theme.test.tsx`](../../tests/unit/theme.test.tsx) dan [`tests/e2e/theme.spec.ts`](../../tests/e2e/theme.spec.ts) di setiap regression gate.

---

## 15. Final Acceptance Decision

### Matriks Klasifikasi Verifikasi (PASS / FAIL / BLOCKED / NOT APPLICABLE)

| Kategori Verifikasi | Hasil | Keterangan Singkat |
|---|---|---|
| **Theme Functional (Light, Dark, System, Persistence, FOUC, Cross-Tab, Storage Edges)** | **`PASS`** | 8/8 unit test (`theme.test.tsx`), 4/4 E2E (`theme.spec.ts`), + browser context reopen check |
| **Theme Visual Regression (15 Area UI, Light/Dark/System)** | **`PASS`** | Seluruh area terbaca kontras, `0` hardcoded light colors, `0` horizontal overflow |
| **Infrastructure (Docker, PG 16, pgvector, Redis 7, Rate Limiter, MinIO, BullMQ)** | **`PASS`** | Semua service healthy, 5/5 queues, S3 bucket policies, Lua rate limiter terverifikasi |
| **Database (Prisma, 30 Model, 13 Enum, Constraints, Trigger, Seed Salts)** | **`PASS`** | Schema up-to-date, `vector(1536)`, 3 salt unik akun demo, relasi utuh |
| **Authentication (Credentials, Session, Logout, Guard, Register Validation)** | **`PASS`** | Live Chromium untuk `USER`, `EDITOR`, `ADMIN`; registrasi role-tamper ditolak `400` |
| **Google OAuth Live Flow** | **`BLOCKED`** | Pre-existing external dependency (`AUTH_GOOGLE_ID` & `AUTH_GOOGLE_SECRET` kosong) |
| **RBAC Enforcement (Live PostgreSQL 16 + Fail-Closed 503)** | **`PASS`** | `401`, `403`, `200`, penolakan forged JWT, dan `503` DB failure |
| **Content Engine (`ContentDocument v1`, Zod, Citation & Evidence Integrity)** | **`PASS`** | 48/48 dokumen section valid, 16/16 sitasi cocok dengan `paperId` |
| **Explore & Deep Dive Reader (Live PostgreSQL 16, Tanpa Fixture)** | **`PASS`** | Filter topik, empty state, 404, `DepthToggle`, TOC, `EvidencePopover`, Chart, Table, KaTeX |
| **Automated Quality Gates (`typecheck`, `lint`, `vitest`, `next build`, `playwright`)** | **`PASS`** | `typecheck` `0`, `lint` `0`, Vitest `100/100`, `next build` `10/10`, Playwright `29/29` |
| **Route-Level `loading.tsx` & Endpoint Bisnis Phase 2–6** | **`NOT APPLICABLE`** | Belum termasuk cakupan Phase 1 sesuai roadmap blueprint v1.1.2 |

> ### FINAL DECISION: **`PASS WITH BLOCKERS — READY FOR PHASE 2 WITH DOCUMENTED LIMITATIONS`**
>
> **Alasan Teknis:** Penambahan **Phase 1.7C — Theme System & Dark Mode** tidak menimbulkan regresi apa pun pada fondasi Phase 1.1–1.7B. Seluruh pengujian infrastruktur, database `pgvector`, Content Engine, Auth/RBAC live-DB, Explore, Deep Dive Reader, `typecheck`, `lint`, `100/100` unit test, production build, dan `29/29` skenario Playwright E2E lulus penuh. Satu-satunya item berstatus `BLOCKED` (live Google OAuth) merupakan ketergantungan kredensial eksternal yang sudah ada sebelum Phase 1.7C dan tidak menghalangi dimulainya **Phase 2 — Research Library & External Paper Providers**.
