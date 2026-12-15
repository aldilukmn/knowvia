# Knowvia Design System
## *A pathway to knowledge.*

**Versi Dokumen:** 1.0.1 (Targeted Refinement dari v1.0)  
**Tanggal:** 2026-12-14  
**Status:** Canonical Design Specification (Pre-Phase 1)  
**Acuan Teknis:** [TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md](file:///d:/Website/knowvia/docs/architecture/TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md)  
**Target Stack:** Next.js 15 App Router, React 19, TypeScript strict, Tailwind CSS v4, shadcn/ui

---

## 1. Design Philosophy

Knowvia adalah platform **Research Discovery & Exploration** yang menjembatani publik umum dan komunitas akademis untuk menelusuri pertanyaan ilmiah, membaca temuan melalui tiga tingkat kedalaman (*Simple*, *Detailed*, *Academic*), memeriksa bukti yang dapat ditelusuri (*traceable evidence*), dan membandingkan penelitian.

Perjalanan inti produk:

`Question → Discover → Read → Analyze → Challenge → Connect → Understand`

Prinsip non-negotiable:

> **Every AI claim should be traceable to scientific evidence.**

Filosofi desain Knowvia menerjemahkan prinsip tersebut ke dalam tiga pilar visual:
1. **Calm Academic Authority:** Tampilan hangat, tenang, dan terstruktur seperti ruang baca editorial ilmiah — bukan landing page pemasaran beranimasi atau dashboard SaaS yang penuh noise.
2. **Reading Comfort Over Decoration:** Membaca artikel penelitian panjang (Deep Dive dengan 14 bagian dan 12 tipe blok JSONB) adalah pengalaman utama. Tipografi, lebar kolom (`680px`), dan kontras permukaan dioptimalkan untuk fokus membaca bebas lelah.
3. **Visual Honesty for Evidence:** Desain harus membedakan secara instan antara *referensi bibliografis*, *bukti ilmiah terverifikasi*, dan *catatan editorial/status belum terverifikasi*. Tidak ada gaya visual yang boleh membuat pengguna mengira semua kutipan adalah bukti terverifikasi.

---

## 2. Visual Direction: *Calm Academic Editorial*

Berdasarkan analisis terhadap bundel referensi desain (`D:\Website\design-md-extractor\reports\design-bundle` dari `https://henrrygarcia.com/`), Knowvia **mengadaptasi** karakter **Warm Editorial Paper Workspace** yang tenang (permukaan kertas hangat, border hairline tipis, struktur datar bebas bayangan berat, pill search, dan sidebar rail yang bersih) serta **menolak** elemen brutalist/showcase portofolio gelap dan aksen neon dari halaman portofolio sumber.

Karakter visual Knowvia:
- **Kanvas kertas hangat (Warm Paper Neutral):** Mengurangi silau layar putih murni (`#FFFFFF`) saat membaca riset panjang, memberi rasa publikasi ilmiah modern.
- **Tinta kontras tinggi (Deep Warm Charcoal Ink):** Menjaga rasio kontras WCAG AAA pada teks baca utama.
- **Aksen akademis terkendali:** Biru kobalt ilmiah (`#2C4CC7`) sebagai warna aksi primer, dipadukan dengan ungu terukur (`#5B44B8`) khusus untuk fitur **AI Research Lab** dan penanda kedalaman analisis.
- **Struktur berbasis garis tipis & spasi (*Whitespace & Hairlines*):** Mengandalkan ruang kosong dan batas tipis (`1px solid #E4DDD2`), menghindari tumpukan card berbayang (*anti-card-soup*).

---

## 3. Core Design Principles

1. **Evidence First, Confidence Second:** Elemen status bukti (`VERIFIED`, `PENDING`, `UNVERIFIED`, `REJECTED`) dan pembeda `reference` vs `evidence` selalu jelas secara warna, ikon, dan label teks.
2. **Progressive Disclosure Across Depths:** Peralihan `Simple` / `Detailed` / `Academic` hanya mengubah kedalaman bahasa dan kompleksitas blok — bukan tata letak atau skala tipografi dasar.
3. **Flat Hierarchy Before Cards:** Tidak semua daftar perlu dibungkus kotak card. Daftar hasil pencarian, topik, atau daftar referensi menggunakan tipografi, pemisah hairline, dan hover state halus sebelum memilih bentuk card.
4. **Bilingual Parity (`id` & `en`):** Ruang komponen dirancang toleran terhadap variasi panjang kata Bahasa Indonesia (cenderung 10–20% lebih panjang) dan Bahasa Inggris tanpa teks terpotong.
5. **Instant Interaction (`Minimal Motion`):** Respons antarmuka harus terasa instan. Animasi dibatasi pada umpan balik fungsional berdurasi 100–200ms dan tunduk pada `prefers-reduced-motion`.

---

## 4. Color System & Semantic Tokens

Knowvia mengadopsi **Light-First Warm Paper Palette** untuk MVP. Struktur token semantik di `:root` disiapkan untuk ekspansi `.dark` pasca-MVP tanpa menambah kompleksitas QA tema ganda pada Phase 1.

### 4.1 Surface & Canvas Tokens

| Token CSS | Nilai Hex / RGBA | Peran Semantik |
|---|---|---|
| `--bg-canvas` | `#F6F2EB` | Latar luar aplikasi (*app shell*), area di balik panel workspace, halaman Explore outer frame |
| `--bg-surface` | `#FFFDF9` | Permukaan baca utama (artikel Deep Dive, kartu riset utama, panel editor & hasil analisis) |
| `--bg-surface-muted` | `#EEE8DE` | Track segmented control (`DepthToggle`), well filter, header tabel, inline code chip |
| `--bg-surface-elevated` | `#FFFFFF` | Popover sitasi/bukti (`EvidencePopover`), dropdown menu, dialog, command palette (`Ctrl+K`) |
| `--bg-overlay` | `rgba(24, 23, 21, 0.45)` | Backdrop modal dan drawer mobile |

### 4.2 Foreground (Text & Icon) Tokens

| Token CSS | Nilai Hex | Peran Semantik | Rasio Kontras (vs `#FFFDF9`) | Level WCAG |
|---|---|---|---|---|
| `--foreground` (`--fg-primary`) | `#181715` | Judul, teks baca utama Deep Dive, label aktif, input value | **17.63 : 1** (vs `#F6F2EB`: **16.05 : 1**) | **AAA** |
| `--muted-foreground` (`--fg-secondary`) | `#57534C` | Abstrak, ringkasan, sub-judul, label tabel, navigasi pasif | **7.52 : 1** (vs `#F6F2EB`: **6.85 : 1**) | **AAA / AA** |
| `--fg-tertiary` | `#6C675E` | Placeholder input, timestamp sekunder, metadata minor (`>= 13px`) *(dikoreksi dari `#6E6960` agar lulus AA pada `#EEE8DE`)* | **5.53 : 1** (vs `#F6F2EB`: **5.03 : 1** · vs `#EEE8DE`: **4.61 : 1**) | **AA** |

### 4.3 Border & Focus Tokens

| Token CSS | Nilai Hex | Peran Semantik | Kontras UI (SC 1.4.11) |
|---|---|---|---|
| `--border` | `#E4DDD2` | Garis pemisah dekoratif (*hairline divider*), batas card informasional, aturan antarbaris | `1.33 : 1` (dekoratif, bukan batas kontrol wajib) |
| `--border-strong` | `#CBC2B4` | Garis tabel ilmiah, pemisah panel sidebar, border blockquote | `1.73 : 1` (struktural non-interaktif) |
| `--border-control` | `#8C8375` | **Wajib untuk batas kontrol interaktif** (`Input`, `Textarea`, `Select`, `Checkbox`, `Switch`, tombol `Outline`) | **3.68 : 1** on `#FFFDF9` · **3.35 : 1** on `#F6F2EB` · **3.07 : 1** on `#EEE8DE` (**PASS >= 3.0 : 1**) |
| `--ring` | `#2C4CC7` | Ring fokus aksesibilitas (`2px solid #2C4CC7`, `outline-offset: 2px`) | **6.97 : 1** on `#FFFDF9` · **6.35 : 1** on `#F6F2EB` · **5.81 : 1** on `#EEE8DE` (**PASS >= 3.0 : 1**) |

### 4.4 Brand, Interactive & Accent Tokens

| Token CSS | Nilai Hex | Peran Semantik | Rasio Kontras |
|---|---|---|---|
| `--primary` | `#2C4CC7` | Aksi primer (CTA Submit, Publish, Search CTA), link teks, indikator tab/nav aktif | **7.08 : 1** (vs `#FFFFFF`) · **6.97 : 1** (vs `#FFFDF9`) · **6.35 : 1** (vs `#F6F2EB`) |
| `--primary-hover` | `#223DA6` | Hover state tombol primer dan link | **9.19 : 1** (vs `#FFFFFF`) · **9.04 : 1** (vs `#FFFDF9`) |
| `--primary-foreground` | `#FFFFFF` | Teks dan ikon di atas latar `--primary` | **7.08 : 1** |
| `--primary-soft` | `#EAF0FC` | Latar item navigasi terpilih, pill filter aktif, highlight pencarian | `#2C4CC7` on `#EAF0FC`: **6.19 : 1** (AA) |
| `--accent` | `#5B44B8` | Penanda fitur **AI Research Lab** (*Ask the Paper*, *Analyze*, *Compare*), indikator AI draft | **7.09 : 1** (vs `#FFFFFF`) · `#5B44B8` on `#EFEBF9`: **6.05 : 1** (AA) |
| `--accent-soft` | `#EFEBF9` | Latar badge AI non-verifikasi & banner status pemrosesan AI | — |
| `--secondary` | `#EEE8DE` | Latar tombol sekunder netral | — |
| `--secondary-foreground` | `#181715` | Teks pada tombol sekunder | **14.70 : 1** (AAA) |

### 4.5 Semantic Status Tokens (Diikat ke Domain Riset & v1.1.2)

Setiap kategori status memakai warna, ikon, dan label tekstual terpisah sesuai maknanya. Warna **tidak pernah** digunakan sebagai penanda tunggal, dan token `--success` dikhususkan untuk **bukti ilmiah terverifikasi** (`VERIFIED`) serta umpan balik sukses transien — bukan status dokumen terbuka maupun penerbitan editorial.

| Kategori Status | Token | Nilai Hex | Soft Bg (`*-soft`) | Border (`*-border`) | Rasio Kontras (Teks vs Soft Bg) | Pemetaan Domain Knowvia |
|---|---|---|---|---|---|---|
| **Verified Evidence / Success** | `--success` | `#246326` | `#E7F2E4` | `#BDD7B7` | **6.31 : 1** (AA / AAA pada `#FFFDF9`: **7.16 : 1**) | `EvidenceCitation.verificationStatus = VERIFIED`, blok `citation (kind: "evidence")` terverifikasi |
| **Open Access (Document Availability)** | `--status-open-access` | `#3F3C36` | `#EEE8DE` | `#CBC2B4` | **9.02 : 1** (AAA / pada `#FFFDF9`: **10.82 : 1**) | `papers.openAccess = true` (ketersediaan dokumen terbuka; netral hangat agar tidak mengesankan klaim telah diverifikasi) |
| **Editorial Published** | `--editorial-published` | `#0F5C58` | `#E4F2F0` | `#B2D6D1` | **6.78 : 1** (AA / AAA pada `#FFFDF9`: **7.68 : 1**) | `DeepDive.status = PUBLISHED` (status siklus terbit editorial yang berdiri sendiri) |
| **Warning / Pending / Unverified** | `--warning` | `#8F5109` | `#FEF6E6` | `#EBD2A0` | **5.83 : 1** (AA / pada `#FFFDF9`: **6.17 : 1**) | `PENDING` / `UNVERIFIED` (hanya di UI editorial/review), `REVISION`, `callout (limitation/warning)`, banner `409 CONFLICT` / `429 RATE_LIMITED` |
| **Destructive / Rejected / Error** | `--destructive` | `#B92B1C` | `#FDECE9` | `#F2BEB7` | **5.36 : 1** (AA / tombol `#FFF` on `#B92B1C`: **6.13 : 1**) | `REJECTED` evidence, error validasi `422`, aksi hapus (`DELETE Paper`), job `FAILED` |
| **Information / Reference / Review** | `--info` | `#24489E` | `#EAF0FC` | `#C1D2F5` | **7.36 : 1** (AAA / pada `#FFFDF9`: **8.28 : 1**) | Blok `citation (kind: "reference")`, catatan bibliografis non-verified, `callout (info)`, status `REVIEW` / `APPROVED` |
| **AI Processing / Lab** | `--accent` | `#5B44B8` | `#EFEBF9` | `#D2C7EE` | **6.05 : 1** (AA / solid `#FFF` on `#5B44B8`: **7.09 : 1**) | Status `QUEUED` / `PROCESSING` (analisis AI & `editorial-processing`), penanda AI non-verifikasi |
| **Draft / Archived (Muted Neutral)** | `--fg-secondary` | `#57534C` | `#EEE8DE` | `#E4DDD2` | **6.27 : 1** (AA) | Status editorial `DRAFT` / `ARCHIVED`, fallback historis bila `evidenceCitationId` tidak lagi tersedia |

### 4.6 Data Visualization Palette (Recharts)

Untuk blok `chart` pada `ContentDocument v1` dan grafik statistik hasil analisis (maksimal 5–6 seri warna):

| Urutan Seri | Nama | Hex | Kontras vs `#FFFDF9` | Tujuan Aksesibilitas |
|---|---|---|---|---|
| Series 1 | Scholarly Cobalt | `#2C4CC7` | `6.97 : 1` | Kontras tinggi terhadap `#FFFDF9`, aman untuk deuteranopia/protanopia |
| Series 2 | Botanical Green | `#246326` | `7.16 : 1` | Membedakan kelompok intervensi / kontrol secara jelas |
| Series 3 | Warm Ochre | `#B45309` | `4.94 : 1` | Menggantikan kuning neon agar tetap terbaca pada latar terang |
| Series 4 | Muted Violet | `#5B44B8` | `6.97 : 1` | Seri komparatif keempat (mis. Paper B/C) |
| Series 5 | Deep Teal | `#0F766E` | `5.39 : 1` | Seri kelima untuk grafik multi-variabel |
| Grid / Axis | Warm Stone | `#D8D0C3` / `#6C675E` | Axis text `5.53 : 1` | Garis grid halus dan label sumbu lulus WCAG AA |

### 4.7 Audit Kontras Lengkap WCAG 2.1 (Seluruh Pasangan Interaktif & Informasi)

Seluruh rasio dihitung dengan rumus relative luminance WCAG 2.1 (`sRGB <= 0.04045 ? s/12.92 : ((s+0.055)/1.055)^2.4`):

| Element | Foreground | Background | Contrast Ratio | WCAG Requirement | Result |
|---|---|---|---:|---|---|
| Primary body & heading text (Surface) | `#181715` | `#FFFDF9` | 17.63:1 | 4.5:1 (AA normal) / 7.0:1 (AAA) | **PASS (AAA)** |
| Primary text (Canvas / Muted / Elevated) | `#181715` | `#F6F2EB` / `#EEE8DE` / `#FFFFFF` | 16.05:1 / 14.70:1 / 17.91:1 | 4.5:1 (AA normal) | **PASS (AAA)** |
| Secondary text & form labels (Surface / Canvas / Muted) | `#57534C` | `#FFFDF9` / `#F6F2EB` / `#EEE8DE` | 7.52:1 / 6.85:1 / 6.27:1 | 4.5:1 (AA normal) | **PASS (AA/AAA)** |
| Tertiary metadata & placeholders *(corrected `#6C675E`)* | `#6C675E` | `#FFFDF9` / `#F6F2EB` / `#EEE8DE` | 5.53:1 / 5.03:1 / 4.61:1 | 4.5:1 (AA normal) | **PASS (AA)** |
| Primary button & hover | `#FFFFFF` | `#2C4CC7` / `#223DA6` | 7.08:1 / 9.19:1 | 4.5:1 (AA normal) | **PASS (AAA)** |
| Primary link & hover on Surface | `#2C4CC7` / `#223DA6` | `#FFFDF9` | 6.97:1 / 9.04:1 | 4.5:1 (AA normal) | **PASS (AA/AAA)** |
| Primary link on Canvas / Active nav pill | `#2C4CC7` | `#F6F2EB` / `#EAF0FC` | 6.35:1 / 6.19:1 | 4.5:1 (AA normal) | **PASS (AA)** |
| Secondary button | `#181715` | `#EEE8DE` | 14.70:1 | 4.5:1 (AA normal) | **PASS (AAA)** |
| Destructive button & hover | `#FFFFFF` | `#B92B1C` / `#9B2316` | 6.13:1 / 7.94:1 | 4.5:1 (AA normal) | **PASS (AA/AAA)** |
| AI Accent solid & soft badge | `#FFFFFF` / `#5B44B8` | `#5B44B8` / `#EFEBF9` | 7.09:1 / 6.05:1 | 4.5:1 (AA normal) | **PASS (AA/AAA)** |
| `VERIFIED` evidence badge | `#246326` | `#E7F2E4` | 6.31:1 | 4.5:1 (AA normal) | **PASS (AA)** |
| `Open Access` badge | `#3F3C36` | `#EEE8DE` | 9.02:1 | 4.5:1 (AA normal) | **PASS (AAA)** |
| `PUBLISHED` editorial badge | `#0F5C58` | `#E4F2F0` | 6.78:1 | 4.5:1 (AA normal) | **PASS (AA)** |
| `PENDING` / `UNVERIFIED` / Warning badge | `#8F5109` | `#FEF6E6` | 5.83:1 | 4.5:1 (AA normal) | **PASS (AA)** |
| `REJECTED` / Error badge | `#B92B1C` | `#FDECE9` | 5.36:1 | 4.5:1 (AA normal) | **PASS (AA)** |
| `Reference` / `REVIEW` / Info badge | `#24489E` | `#EAF0FC` | 7.36:1 | 4.5:1 (AA normal) | **PASS (AAA)** |
| Focus ring (`--ring`) on Surface / Canvas / Muted | `#2C4CC7` | `#FFFDF9` / `#F6F2EB` / `#EEE8DE` | 6.97:1 / 6.35:1 / 5.81:1 | 3.0:1 (SC 1.4.11 UI) | **PASS** |
| Interactive control border (`--border-control`) *(new `#8C8375`)* | `#8C8375` | `#FFFDF9` / `#F6F2EB` / `#EEE8DE` | 3.68:1 / 3.35:1 / 3.07:1 | 3.0:1 (SC 1.4.11 UI) | **PASS** |
| Disabled text (`50%` `#181715` on `#FFFDF9`) | `#8C8A87` | `#FFFDF9` | 3.39:1 | Exempt (WCAG 1.4.3) | **EXEMPT** |

---

## 5. Surface Hierarchy & Anti-Card-Soup Rules

Knowvia menggunakan **5 tingkat permukaan (*surface levels*)** yang tegas agar hierarki visual tercipta lewat perubahan nada kertas dan garis tipis, bukan penumpukan kotak berbayang:

| Level | Nama | Token | Contoh Penggunaan | Border & Shadow |
|---|---|---|---|---|
| **Level 0** | App Canvas | `--bg-canvas` (`#F6F2EB`) | Latar halaman Explore, shell Workspace, background belakang panel | Tanpa border/shadow |
| **Level 1** | Primary Surface | `--bg-surface` (`#FFFDF9`) | Halaman baca Deep Dive, daftar paper terstruktur, workspace panel utama | `1px solid var(--border)` hanya jika bersebelahan dengan Level 0; `shadow: none` |
| **Level 2** | Muted Well | `--bg-surface-muted` (`#EEE8DE`) | Track `DepthToggle`, well kode/persamaan matematika, header tabel, chip metadata | Tanpa shadow; `1px solid transparent` atau `var(--border)` |
| **Level 3** | Sticky & Elevated | `--bg-surface-elevated` (`#FFFFFF`) | Sticky header bar (saat scroll), `EvidencePopover`, dropdown, tooltip | `1px solid var(--border)` + `--shadow-md` |
| **Level 4** | Modal & Backdrop | `--bg-overlay` + `--bg-surface-elevated` | Dialog konfirmasi hapus, Search Command Palette (`Ctrl+K`), Mobile drawer | `1px solid var(--border-strong)` + `--shadow-lg` |

**Aturan Anti-Card-Soup:**
- Daftar hasil pencarian paper di **Research Library** disusun sebagai **list rows dengan garis pemisah horizontal (`border-b border-border`)**, bukan grid kotak card dengan border penuh.
- Pada **Deep Dive Reader**, seluruh artikel berada di atas satu bidang permukaan kertas Level 1 (`#FFFDF9`) yang tenang; hanya elemen khusus (`callout`, `table`, `chart`, `evidence block`) yang mendapat kontainer Level 2 atau border tipis.
- Maksimal **2 tingkat container bersarang** yang memiliki border pada satu tampilan layar.

---

## 6. Spacing, Containers & Layout Rhythm

Sistem spasi memakai kelipatan dasar **4px** (`4px` / `0.25rem`):

| Token | Nilai | Penggunaan Utama |
|---|---|---|
| `--space-1` | `4px` | Jarak ikon ke label badge, jarak antar baris kompak |
| `--space-2` | `8px` | Jarak antar chip topik, gap internal segmented button |
| `--space-3` | `12px` | Gap item daftar vertikal, padding input vertikal |
| `--space-4` | `16px` | Padding horizontal mobile, jarak antar paragraf artikel (`16px–20px`), gap default komponen |
| `--space-5` | `20px` | Padding card/panel kompak |
| `--space-6` | `24px` | Padding panel standar, gap grid card, margin horizontal tablet |
| `--space-8` | `32px` | Margin horizontal desktop, jarak antar sub-bagian |
| `--space-10` | `40px` | Jarak antar section dalam satu halaman baca Deep Dive |
| `--space-12` | `48px` | Jarak antar modul di Explore |
| `--space-16` | `64px` | Padding vertikal hero Explore & pemisah blok halaman utama |

### Container Width Tokens

| Token | Lebar Maksimum | Halaman Pengguna |
|---|---|---|
| `--container-reading` | `680px` | Lebar ukuran teks baca optimal Deep Dive (`~65–70ch` per baris); permukaan baca (`+ 32px` padding kiri/kanan) = `744px` |
| `--container-reading-shell` | `1024px` | Surface baca `744px` (`680px` teks + `64px` padding) + gap `40px` + sticky TOC sidebar `240px` (aktif di `>= 1200px`) |
| `--container-main` | `1160px` | Explore, Research Library, Paper Detail, Topic Detail |
| `--container-wide` | `1280px` | Research Lab (split view PDF / Compare / Ask the Paper), Admin & Editorial Studio |

---

## 7. Border Radius, Border Width & Shadow Tokens

### Border Radius

| Token | Nilai | Penggunaan |
|---|---|---|
| `--radius-sm` | `6px` | Tag topik kecil, `kbd` shortcut chip, inline code span |
| `--radius-md` | `8px` | Tombol standar, input teks, segmen di `DepthToggle`, item menu sidebar |
| `--radius-lg` | `12px` | Card Deep Dive, panel workspace, `callout`, `table` container, `EvidencePopover` |
| `--radius-xl` | `16px` | Search command dialog, modal konfirmasi, PDF upload dropzone |
| `--radius-pill` | `9999px` | Pill search trigger di navbar, filter chip, badge status evidence, avatar |

### Shadow Tokens

| Token | Nilai CSS | Penggunaan |
|---|---|---|
| `--shadow-none` | `none` | Default seluruh card, list, well, dan section konten |
| `--shadow-sm` | `0 1px 2px rgba(24, 23, 21, 0.05)` | Active pill di dalam `DepthToggle`, sticky bar halus |
| `--shadow-md` | `0 8px 24px -4px rgba(24, 23, 21, 0.08), 0 0 0 1px rgba(24, 23, 21, 0.06)` | `EvidencePopover`, dropdown menu, floating toolbar |
| `--shadow-lg` | `0 20px 40px -12px rgba(24, 23, 21, 0.14)` | Dialog modal, Command Palette (`Ctrl+K`), mobile sheet |

---

## 8. Responsive Strategy & Breakpoints

| Breakpoint | Rentang Lebar | Margin Halaman | Pola Layout |
|---|---|---|---|
| **Mobile** | `< 768px` | `16px` | 1 kolom penuh; Top bar ringkas (Logo + Search + Drawer `☰`); `DepthToggle` sticky kompak; TOC Deep Dive collapsible accordion; filter Library di dalam Sheet |
| **Tablet** | `768px – 1023px` | `24px` | 2 kolom grid Explore; Navbar mode Tablet (`768–899px` compact search `88px` = `663px <= 720px`; `900–1023px` pill `148px` = `739px <= 852px`) + Drawer `☰`; TOC Deep Dive accordion; Workspace rail di dalam Drawer |
| **Desktop Kecil (Compact Nav)** | `1024px – 1199px` | `32px` | Navbar Desktop Compact (`899px <= 943px` di `1024px`: 4 link dgn label `Library` + search pill `156px` + `ID\|EN` + `Masuk`+`Daftar`); Deep Dive Reader 1 kolom terpusat (`744px` surface) + TOC drawer; Library 2 kolom (`240px` filter + list) |
| **Desktop Lebar (Full Nav + Reader 2-Col)** | `>= 1200px` | `32px` (centered) | Navbar Desktop Full (`1067px <= 1119px` di `1200px`: 4 link penuh incl. `Research Library` + search pill `240px`); Deep Dive Reader **2 kolom** (`744px` + `40px` + `240px` = `1024px` shell; total kebutuhan minimal `1108px`) |
| **Wide Workspace** | `>= 1280px` | `32px` (centered) | Compare Papers 3-kolom berdampingan (`Paper A \| Paper B \| Paper C`); Admin Editorial split editor & evidence panel |

---

## 9. Motion & Animation Policy (Minimal Animation)

Knowvia menetapkan prinsip **Zero Decorative Motion**. Setiap transisi harus memiliki fungsi orientasi atau umpan balik klik.

### Token Motion

| Token | Nilai | Fungsi |
|---|---|---|
| `--duration-fast` | `100ms` | Perubahan warna hover tombol, link, row daftar, dan focus ring |
| `--duration-normal` | `150ms` | Muncul/hilang `EvidencePopover`, dropdown, dialog fade, perpindahan segmen `DepthToggle` |
| `--duration-moderate` | `200ms` | Buka/tutup collapsible sidebar rail & accordion filter |
| `--ease-standard` | `cubic-bezier(0.2, 0, 0, 1)` | Kurva standar yang terasa cepat di awal dan berhenti halus |

### Daftar Diizinkan vs Dilarang

| Diizinkan | Dilarang Keras |
|---|---|
| Transisi warna & border hover (`100ms`) | Parallax scrolling atau scroll-linked transform |
| Fade/scale mikro (`0.98 → 1`, `150ms`) pada popover & modal | Scroll-triggered reveal animation pada paragraf/card |
| Transisi lebar sidebar rail (`200ms`) | Marquee / teks berjalan terus-menerus |
| Skeleton pulse halus **hanya** saat memuat data async nyata (search/AI job polling) | Animasi ikon berputar 360°, bounce, atau efek dekoratif berulang |
| Progress bar deterministik saat upload PDF / polling BullMQ | Memasang `framer-motion` atau `gsap` di MVP |

**Aturan Aksesibilitas Wajib (`globals.css`):**
```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}
```

---

## 10. Change Log (`v1.0 → v1.0.1`)

| Versi | Perubahan | Alasan |
|---|---|---|
| `1.0` | Rilis awal kanonis Knowvia Design System | Menetapkan fondasi *Calm Academic Editorial*, palet kertas hangat, 5 level surface, dan minimal motion |
| `1.0.1` | Memisahkan `--success` (`VERIFIED`), `--status-open-access` (`#3F3C36`), `--editorial-published` (`#0F5C58`), `--accent` (`PROCESSING`), dan muted neutral (`DRAFT`/`ARCHIVED`); memperbarui breakpoint Deep Dive Reader 2-kolom menjadi `>= 1200px` (`744 + 40 + 240` + margin + scrollbar = `1108px`); memperjelas perilaku navigasi Tablet `768–1023px` | Menghilangkan tumpang tindih makna semantik status dan menjamin kolom baca Deep Dive tidak menyempit/overflow di viewport `1024px` |
| `1.0.1` *(2026-12-14 Micro-Refinement)* | Mengaudit & mengoreksi seluruh rasio kontras dengan rumus eksak WCAG 2.1; mengoreksi `--fg-tertiary` (`#6E6960` -> `#6C675E` agar `>= 4.5:1` di `#EEE8DE`) dan menambah `--border-control` (`#8C8375`, `>= 3.07:1` untuk batas kontrol interaktif SC 1.4.11); menyelaraskan `Desktop Compact` (`1024–1199px`) dan `Desktop Full` (`>= 1200px`) sesuai audit lebar 6 viewport | Memastikan nol angka perkiraan dan seluruh teks/kontrol interaktif lulus WCAG 2.1 AA serta navigasi bebas overflow di `1024px` |
