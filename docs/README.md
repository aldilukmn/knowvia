# Knowvia Documentation Hub
## *A pathway to knowledge*

Indeks pusat dokumentasi arsitektur, sistem desain, dan laporan implementasi proyek **Knowvia** (`D:\Website\knowvia`).

---

## Dokumen Aktif (Acuan Utama)

| Kategori | Dokumen | Fungsi |
|---|---|---|
| **Arsitektur & Blueprint** | [`TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md`](./architecture/TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md) | Blueprint teknis final (Modular Monolith, 30 tabel Prisma, JSONB 12 blok, AI provenance, locking, roadmap Phase 1–6) |
| **Design System** | [`DESIGN_SYSTEM.md`](./design-system/DESIGN_SYSTEM.md) | Token warna Warm Paper v1.0.1, status semantik terpisah, WCAG 2.1, permukaan, spacing, motion policy |
| **Tipografi** | [`TYPOGRAPHY_SYSTEM.md`](./design-system/TYPOGRAPHY_SYSTEM.md) | Standar Google Sans Flex & Google Sans Code, strategi Fontsource `wght.css`, skala tipografi & reading column |
| **UI/UX & IA** | [`UI_UX_ARCHITECTURE.md`](./design-system/UI_UX_ARCHITECTURE.md) | Peta route (`id`/`en`), navigasi 3-tier (Mobile, Tablet, Desktop Compact/Full), Deep Dive Reader |
| **Komponen UI** | [`COMPONENT_GUIDELINES.md`](./design-system/COMPONENT_GUIDELINES.md) | Inventori komponen, pemetaan shadcn/ui vs custom domain riset, aturan status & aksesibilitas |
| **Handoff Frontend** | [`DESIGN_HANDOFF.md`](./design-system/DESIGN_HANDOFF.md) | Penyelarasan UI dengan blueprint v1.1.2, mapping Tailwind CSS v4, dan developer checklist |
| **Keputusan Desain** | [`DESIGN_DECISIONS.md`](./design-system/DESIGN_DECISIONS.md) | Rasional keputusan desain, audit referensi, dan trade-off arsitektur UI |
| **Audit Desain** | [`DESIGN_REFINEMENT_REPORT_v1.0.1.md`](./design-system/DESIGN_REFINEMENT_REPORT_v1.0.1.md) | Laporan audit WCAG 2.1, verifikasi font, dan perhitungan lebar navigasi 6 viewport |
| **Infrastruktur Lokal** | [`LOCAL_DEVELOPMENT.md`](./infrastructure/LOCAL_DEVELOPMENT.md) | Panduan Docker Compose (PostgreSQL 16 + pgvector, Redis 7, MinIO), `.env`, dan troubleshooting lokal |
| **Database & Schema** | [`DATABASE_SCHEMA.md`](./database/DATABASE_SCHEMA.md) | Dokumentasi 30 model Prisma 6, 13 enum, pgvector(1536), constraint SQL, trigger, dan prosedur migrasi |
| **Laporan Phase 1.1** | [`PHASE_1.1_IMPLEMENTATION_REPORT.md`](./reports/PHASE_1.1_IMPLEMENTATION_REPORT.md) | Laporan hasil inisialisasi proyek, dependency, Fontsource, i18n, dan verifikasi Phase 1.1 |
| **Laporan Phase 1.2** | [`PHASE_1.2_IMPLEMENTATION_REPORT.md`](./reports/PHASE_1.2_IMPLEMENTATION_REPORT.md) | Laporan implementasi Docker Compose, PostgreSQL/Redis/MinIO, `.env.example`, `src/config/env.ts`, dan status verifikasi |
| **Laporan Phase 1.3** | [`PHASE_1.3_IMPLEMENTATION_REPORT.md`](./reports/PHASE_1.3_IMPLEMENTATION_REPORT.md) | Laporan implementasi Prisma schema (30 model), initial migration SQL, `pgvector`, dan verifikasi statis |
| **Laporan Phase 1.4** | [`PHASE_1.4_IMPLEMENTATION_REPORT.md`](./reports/PHASE_1.4_IMPLEMENTATION_REPORT.md) | Laporan implementasi Content Engine (`ContentDocument v1`, 12 blok, mapper, migrator, reading time) & Seed Data idempoten |
| **Laporan Phase 1.5** | [`PHASE_1.5_IMPLEMENTATION_REPORT.md`](./reports/PHASE_1.5_IMPLEMENTATION_REPORT.md) | Laporan implementasi Core Infrastructure (`pgvector`, Redis/Rate Limiter, S3, BullMQ, `MockAIProvider`, `withApiHandler`, `/api/v1/health`, locking & upserts) |
| **Laporan Phase 1.6** | [`PHASE_1.6_IMPLEMENTATION_REPORT.md`](./reports/PHASE_1.6_IMPLEMENTATION_REPORT.md) | Laporan implementasi Auth.js v5 (`Credentials` + kondisional `Google`), `crypto.scrypt`, RBAC live-DB, registrasi, dan UI login/register bilingual |
| **Laporan Phase 1.7A** | [`PHASE_1.7A_IMPLEMENTATION_REPORT.md`](./reports/PHASE_1.7A_IMPLEMENTATION_REPORT.md) | Laporan implementasi Frontend Foundation & Design System v1.0.1 (tokens, tipografi, 17 komponen `ui/`, shell 3-mode, redirect `308`, & uji Playwright 7 viewport) |
| **Laporan Phase 1.7B** | [`PHASE_1.7B_IMPLEMENTATION_REPORT.md`](./reports/PHASE_1.7B_IMPLEMENTATION_REPORT.md) | Laporan implementasi Explore (`/id`, `/en`), Deep Dive Reader (`/[locale]/deep-dive/[slug]`), 12 blok `BlockRenderer`, `DepthToggle`, hidrasi sitasi batch, & API publik |
| **Verification Gate Phase 1** | [`PHASE_1_VERIFICATION_REPORT.md`](./reports/PHASE_1_VERIFICATION_REPORT.md) | Verifikasi runtime penuh Docker/PostgreSQL/Redis/MinIO/BullMQ/Auth-RBAC/Explore-Deep Dive, regresi Phase I, Acceptance Matrix (31 item), & keputusan `B. PASS WITH BLOCKERS` |
| **Perbaikan Runtime Registrasi** | [`REGISTRATION_RUNTIME_FIX_REPORT.md`](./reports/REGISTRATION_RUNTIME_FIX_REPORT.md) | Investigasi & perbaikan `P2028` pada `POST /api/v1/auth/register` (Windows IPv6 failover `localhost` vs `127.0.0.1`, scrypt di luar transaksi, & verifikasi DB live) |
| **Perbaikan Autentikasi Login** | [`LOGIN_AUTHENTICATION_FIX_REPORT.md`](./reports/LOGIN_AUTHENTICATION_FIX_REPORT.md) | Investigasi & perbaikan penolakan `loginSchema.strict()` terhadap metadata Auth.js v5 (`csrfToken`/`callbackUrl`) pada `authorizeCredentials()` beserta verifikasi E2E |
| **Sinkronisasi UI & Sesi Auth** | [`AUTHENTICATION_UI_SYNC_REPORT.md`](./reports/AUTHENTICATION_UI_SYNC_REPORT.md) | Penyaluran sesi Auth.js server-side ke `PublicShell`/`SiteHeader`/`SiteFooter`, tombol Logout UI, redirect `/login` & `/register` saat login, serta uji browser E2E |
| **Penyempurnaan UI Pencarian** | [`SEARCH_UI_REFINEMENT_REPORT.md`](./reports/SEARCH_UI_REFINEMENT_REPORT.md) | Konsolidasi 5 tombol `SearchTriggerDialog` menjadi 1 tombol responsif, analisis cascade Tailwind v4, serta uji browser 390–1440px |
| **Feedback Auth & Siklus Toast** | [`AUTH_FEEDBACK_UX_REPORT.md`](./reports/AUTH_FEEDBACK_UX_REPORT.md) | Implementasi `ToastProvider`, perbaikan notifikasi `?registered=1` permanen, feedback login/registrasi/logout ID/EN, & uji Chromium 8 skenario |
| **Verifikasi RBAC Phase 1** | [`PHASE_1_RBAC_VERIFICATION_REPORT.md`](./reports/PHASE_1_RBAC_VERIFICATION_REPORT.md) | Audit & pengujian RBAC (`USER`, `EDITOR`, `ADMIN`) via unit test, integrasi PostgreSQL 16 langsung, live HTTP, & browser Chromium 3 akun demo |
| **Refinement Final Phase 1.6** | [`PHASE_1.6_FINAL_REFINEMENT_REPORT.md`](./reports/PHASE_1.6_FINAL_REFINEMENT_REPORT.md) | Dokumentasi bukti RBAC Phase 1.6, perbaikan salt unik per akun demo (`prisma/seed-data.ts`), uji idempotensi seed 2x, & regresi login Chromium |
| **Laporan Phase 1.7C** | [`PHASE_1.7C_IMPLEMENTATION_REPORT.md`](./reports/PHASE_1.7C_IMPLEMENTATION_REPORT.md) | Implementasi Theme System (Light/Dark/System, default System), skrip anti-FOUC, token Deep Charcoal WCAG AA, `ThemeSwitcher`, & uji browser |
| **Regresi Tema Phase 1** | [`PHASE_1_THEME_REGRESSION_VERIFICATION_REPORT.md`](./reports/PHASE_1_THEME_REGRESSION_VERIFICATION_REPORT.md) | Verifikasi regresi independen Phase 1.1–1.7C pasca-Dark Mode (Light/Dark/System, Docker/DB/Redis/MinIO/BullMQ, Auth/RBAC, 100 unit test, 29 E2E, & screenshot visual) |
| **Laporan Phase 2.1** | [`PHASE_2.1_IMPLEMENTATION_REPORT.md`](./reports/PHASE_2.1_IMPLEMENTATION_REPORT.md) | Fondasi provider riset netral, `ProviderHttpClient`, normalisasi metadata/DOI/ORCID, adapter OpenAlex, isolasi kegagalan, & 17 unit test baru |
| **Keputusan Skema Phase 2.2** | [`PHASE_2.2_SCHEMA_DECISION.md`](./reports/PHASE_2.2_SCHEMA_DECISION.md) | Audit dan keputusan arsitektur **Opsi A** (disetujui) untuk `citationCount Int?`, `openAccess Boolean?`, dan `metadataProvenance Json?` |
| **Laporan Phase 2.2** | [`PHASE_2.2_IMPLEMENTATION_REPORT.md`](./reports/PHASE_2.2_IMPLEMENTATION_REPORT.md) | Normalisasi kanonis, provenance versi 1 tervalidasi Zod, migrasi nullable PostgreSQL, resolusi identitas, kebijakan merge/proteksi `isCurated`, & repository transaksional |
| **Laporan Phase 2.3** | [`PHASE_2.3_IMPLEMENTATION_REPORT.md`](./reports/PHASE_2.3_IMPLEMENTATION_REPORT.md) | Pencarian terfederasi terpadu (`/[locale]/papers`), rekonsiliasi non-persisten, *detail-triggered ingestion* idempoten, pengayaan selektif Crossref/Unpaywall, 5 API publik, & uji E2E lengkap |
| **Audit Final Phase 2.3** | [`PHASE_2.3_FINAL_AUDIT_REPORT.md`](./reports/PHASE_2.3_FINAL_AUDIT_REPORT.md) | Audit independen pencarian terfederasi, *live API smoke test* OpenAlex/Crossref/Unpaywall, keamanan ingesti, verifikasi Git, & temuan *race condition* UI (`PASS WITH MINOR ISSUES`) |
| **Hardening Phase 2.3.1** | [`PHASE_2.3.1_HARDENING_REPORT.md`](./reports/PHASE_2.3.1_HARDENING_REPORT.md) | Penyelesaian temuan audit Phase 2.3: *race guard* `ResearchLibraryClient`, `prefetch={false}` tautan eksternal, pemisahan lookup rekonsiliasi eksak vs heuristik, koreksi dokumen, & uji E2E 3x berturut-turut |

---

## Struktur Folder `docs/`

```text
docs/
├── README.md                                  # Indeks dokumentasi ini
├── architecture/                              # Blueprint teknis & arsitektur sistem
│   ├── TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md  # Blueprint kanonis aktif
│   └── archive/                               # Riwayat blueprint terdahulu (hanya referensi historis)
│       ├── TECHNICAL_IMPLEMENTATION_PLAN.md
│       ├── TECHNICAL_IMPLEMENTATION_PLAN_v1.1.md
│       └── TECHNICAL_IMPLEMENTATION_PLAN_v1.1.1.md
├── design-system/                             # Spesifikasi UI/UX, token, & tipografi (v1.0.1)
│   ├── DESIGN_SYSTEM.md
│   ├── TYPOGRAPHY_SYSTEM.md
│   ├── UI_UX_ARCHITECTURE.md
│   ├── COMPONENT_GUIDELINES.md
│   ├── DESIGN_HANDOFF.md
│   ├── DESIGN_DECISIONS.md
│   └── DESIGN_REFINEMENT_REPORT_v1.0.1.md
├── infrastructure/                            # Panduan & operasional infrastruktur lokal
│   └── LOCAL_DEVELOPMENT.md
├── database/                                  # Dokumentasi schema PostgreSQL, Prisma 6 & pgvector
│   └── DATABASE_SCHEMA.md
└── reports/                                   # Laporan pelaksanaan per phase
    ├── PHASE_1.1_IMPLEMENTATION_REPORT.md
    ├── PHASE_1.2_IMPLEMENTATION_REPORT.md
    ├── PHASE_1.3_IMPLEMENTATION_REPORT.md
    ├── PHASE_1.4_IMPLEMENTATION_REPORT.md
    ├── PHASE_1.5_IMPLEMENTATION_REPORT.md
    ├── PHASE_1.6_IMPLEMENTATION_REPORT.md
    ├── PHASE_1.7A_IMPLEMENTATION_REPORT.md
    ├── PHASE_1.7B_IMPLEMENTATION_REPORT.md
    ├── PHASE_1_VERIFICATION_REPORT.md
    ├── REGISTRATION_RUNTIME_FIX_REPORT.md
    ├── LOGIN_AUTHENTICATION_FIX_REPORT.md
    ├── AUTHENTICATION_UI_SYNC_REPORT.md
    ├── SEARCH_UI_REFINEMENT_REPORT.md
    ├── AUTH_FEEDBACK_UX_REPORT.md
    ├── PHASE_1_RBAC_VERIFICATION_REPORT.md
    ├── PHASE_1.6_FINAL_REFINEMENT_REPORT.md
    ├── PHASE_1.7C_IMPLEMENTATION_REPORT.md
    ├── PHASE_1_THEME_REGRESSION_VERIFICATION_REPORT.md
    ├── PHASE_2.1_IMPLEMENTATION_REPORT.md
    ├── PHASE_2.2_SCHEMA_DECISION.md
    ├── PHASE_2.2_IMPLEMENTATION_REPORT.md
    ├── PHASE_2.3_IMPLEMENTATION_REPORT.md
    ├── PHASE_2.3_FINAL_AUDIT_REPORT.md
    └── PHASE_2.3.1_HARDENING_REPORT.md
```

---

## Konvensi Penambahan Dokumen Baru

- **Laporan implementasi phase berikutnya** (`PHASE_1.2_IMPLEMENTATION_REPORT.md`, dst.) disimpan di `docs/reports/`.
- **Blueprint teknis, ADR (*Architecture Decision Records*), atau revisi skema/API** disimpan di `docs/architecture/`, sementara versi lama yang tergantikan dipindahkan ke `docs/architecture/archive/`.
- **Pembaruan spesifikasi UI/UX & komponen** disimpan di `docs/design-system/`.
