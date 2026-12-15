# Knowvia Design Decisions & Reference Audit
## *A pathway to knowledge.*

**Versi Dokumen:** 1.0.1 (Targeted Refinement dari v1.0)  
**Tanggal:** 2026-12-14  
**Status:** Architectural Decision Record (Pre-Phase 1)  
**Sumber Referensi Dianalisis:** `D:\Website\design-md-extractor\reports\design-bundle\`

---

## 1. Audit Faktual Lima File Referensi Desain

Seluruh lima file pada `D:\Website\design-md-extractor\reports\design-bundle\` berhasil dibaca dan diaudit secara menyeluruh:
1. `DESIGN.md` (1.004 baris)
2. `design-tokens.json` (691 baris)
3. `ai-prompt.txt` (800 baris)
4. `style-variables.css` (49 baris)
5. `tailwind-theme.css` (39 baris)

### 1.1 Fakta Hasil Ekstraksi (Observed Facts)
- Kelima file merupakan format output yang berbeda dari **satu sesi ekstraksi yang sama** (`runId: "henrrygarcia.com-20261204134037"`, sumber `https://henrrygarcia.com/`, ditangkap 2026-12-04 pada 5 halaman: `/`, `/herramientas/`, `/herramientas/calculadora-fechas/`, `/herramientas/pdf/`, `/herramientas/pdf/editar/`).
- `style-variables.css` dan `tailwind-theme.css` mengandung duplikasi nama variabel hasil extractor otomatis (mis. `--color-off-white` didefinisikan 2x dengan nilai `#fffdf9` dan `#f6f1ea`, `--color-blue` 3x, dan `--color-orange` berisi `#f3efe7`).
- Situs sumber menggabungkan **dua rezim visual yang sangat berbeda**:
  - **Rezim A (Halaman Tools `/herramientas/*`):** Latar kertas hangat (`#fffdf9`, `#f3efe7`, `#f6f1ea`), tinta gelap `#2a2230` & sekunder `#5f566a`, border tipis `rgba(42, 34, 48, 0.16)`, card datar (`box-shadow: none`), top bar `54px` dengan search pill `Ctrl+K`, sidebar rail kiri `260px`, tombol segmen (`8px`), dropzone PDF lebar (`1102px`, `20px` radius), badge pastel lembut (`#e1def5`, `#d7e4c9`, `#d7eef1`), aksen primer `#6c4fd2` & biru `#3a5bd9`.
  - **Rezim B (Halaman Portofolio `/`):** Latar hitam pekat (`#0e0e0d`, `#171715`), aksen lime neon (`#d4ff3a`) & merah `#e8452c`, tipografi display raksasa `Anton 72px`, section padding `170px 48px`, shadow gelap besar `rgba(0,0,0,0.6) 0px 30px 60px -20px`, marquee `17s`, animasi rotasi ikon `360deg`, serta gradient tekstur berulang.
- Font yang terekam pada referensi adalah `Instrument Sans`, `Urbanist`, `DM Mono`, `JetBrains Mono`, dan `Anton`.

### 1.2 Interpretasi Desain (Design Interpretation)
- **Rezim A** terasa bersih, fungsional, hangat untuk membaca dan bekerja dengan dokumen PDF tanpa kelelahan visual — selaras dengan karakter ruang kerja riset dan pembacaan panjang Knowvia.
- **Rezim B** bersifat ekspresif/portofolio kreatif (kontras agresif, neon, display poster, gerak terus-menerus) yang **bertentangan** dengan kredibilitas ilmiah dan ketenangan baca yang dibutuhkan oleh peneliti, dosen, mahasiswa, dan pembaca umum di Knowvia.

---

## 2. Elemen Referensi yang Diadaptasi vs Sengaja Ditolak

### 2.1 Elemen yang Diadaptasi & Disempurnakan untuk Knowvia

| Elemen Referensi (Rezim A) | Adaptasi di Knowvia | Alasan Adaptasi |
|---|---|---|
| Permukaan kertas hangat (`#fffdf9`, `#f6f1ea`, `#f3efe7`) | Disempurnakan menjadi `--bg-surface` (`#FFFDF9`), `--bg-canvas` (`#F6F2EB`), `--bg-surface-muted` (`#EEE8DE`) | Memberi rasa halaman buku/jurnal yang hangat namun lebih terstandar kontrasnya |
| Hairline border `rgba(42, 34, 48, 0.16)` & card tanpa shadow berat | Disempurnakan menjadi `--border` (`#E4DDD2`) & `--border-strong` (`#CBC2B4`) dengan `--shadow-none` default | Menjaga UI tetap ringan dan mengurangi tampilan penuh kotak |
| Top bar kompak + Pill search trigger (`Ctrl+K`) | Diadaptasi ke Global Top Bar Knowvia (`56–64px`) + Command Search Pill (`Ctrl+K`) | Mempercepat penemuan pertanyaan, topik, maupun DOI dari halaman mana pun |
| Collapsible left rail (`260px`, tombol collapse) | Diadaptasi khusus untuk halaman Workspace (`My Research` / `Research Lab`) dan `Admin` | Memberi ruang baca penuh di halaman publik tanpa menjejalkan sidebar di seluruh situs |
| Segmented control (`8px` radius) & PDF dropzone (`20px` radius) | Diadaptasi ke `DepthToggle` (`Simple \| Detailed \| Academic`) dan `PdfUploadDropzone` | Pola interaksi instan yang jelas untuk beralih kedalaman baca dan unggah dokumen |
| Badge pastel lembut (`#e1def5`, `#d7e4c9`) | Dipetakan secara semantik ke status riset yang dipisah per makna (`#E7F2E4` Verified, `#EEE8DE` Open Access, `#E4F2F0` Editorial Published, `#EAF0FC` Reference, `#EFEBF9` AI Lab, `#FEF6E6` Pending) | Menjaga kelembutan visual sekaligus mencegah status dokumen/terbit tertukar dengan bukti terverifikasi |
| Pasangan biru `#3a5bd9` & ungu `#6c4fd2` | Ditingkatkan kontrasnya ke `--primary` (`#2C4CC7`, kontras 7.08:1) dan `--accent` (`#5B44B8`, 7.07:1) | Memenuhi WCAG AA/AAA dan memisahkan aksi navigasi umum (Cobalt) dari aksi AI (Violet) |

### 2.2 Elemen Referensi yang Sengaja Tidak Digunakan (Rejected)

| Elemen Ditolak | Asal Referensi | Alasan Penolakan |
|---|---|---|
| Tema gelap brutalist (`#0e0e0d`, `#171715`) & section padding `170px` | Rezim B (`/`) | Tidak cocok untuk membaca dokumen ilmiah panjang di ruang kelas/riset dan memboroskan ruang vertikal |
| Neon lime (`#d4ff3a`) & merah coral (`#e8452c`) sebagai aksen utama | Rezim B (`/`) | Kontras teks putih di atas lime buruk; memberi kesan game/agensi kreatif alih-alih platform ilmiah |
| Font `Instrument Sans`, `Urbanist`, `DM Mono`, `JetBrains Mono`, `Anton` | Semua file referensi | Diganti sepenuhnya oleh standar resmi Knowvia (**Google Sans Flex Variable** + **Google Sans Code**) |
| Marquee `17s`, `rotate(360deg)` icon hover, `translate(14px)` text slide, `scale(1.06)` image zoom | `DESIGN.md` Interaction States | Melanggar kebijakan minimal motion dan mengganggu konsentrasi pembaca |
| Ukuran teks `11px` (`--font-size-text-5`, `text-6`) | `design-tokens.json` | Terlalu kecil untuk aksesibilitas dan keterbacaan metadata akademik; Knowvia menetapkan floor `12px` |
| Gradient berulang (`repeating-linear-gradient`, `repeating-radial-gradient`) & shadow `0px 30px 60px` | `DESIGN.md` Gradients/Shadows | Menambah noise visual tanpa nilai fungsional bagi pemahaman penelitian |

---

## 3. Keputusan Desain Final & Trade-offs

| # | Keputusan | Trade-Off yang Diterima |
|---|---|---|
| 1 | **Light-First Warm Paper Theme untuk MVP (tanpa Dark Mode di Phase 1)** | Pengguna malam hari belum mendapat dark toggle pada MVP; keuntungannya, kualitas keterbacaan, kontras Recharts, KaTeX, dan 4 status bukti dapat dijamin 100% di satu tema sebelum menambah beban QA dual-theme pasca-MVP. |
| 2 | **Self-Hosted Fontsource (`wght.css` + `400/500.css`) dibanding Google Fonts CDN / `next/font/google`** | Ukuran bundle aset statis bertambah sedikit (~100–250KB slice latin yang di-cache immutable), tetapi aplikasi bebas dari warning fallback metric Next.js 15 pada `Google Sans Flex`, 100% privat, dan tetap berjalan di jaringan institusi/CI offline. |
| 3 | **Hairline List Rows untuk Katalog Paper (bukan Grid Card Penuh)** | Tampilan daftar library lebih sederhana secara dekoratif, tetapi kepadatan informasi ilmiah (judul, penulis, jurnal, tahun, DOI, Open Access) jauh lebih mudah dipindai cepat oleh peneliti. |
| 4 | **Pemisahan Visual Tegas antara `reference` (Biru) vs `evidence VERIFIED` (Hijau)** | Membutuhkan komponen `CitationBadge` dan `EvidencePopover` custom, tetapi mutlak diperlukan untuk menegakkan prinsip *"Every AI claim should be traceable to scientific evidence"* dan aturan v1.1.2. |
| 5 | **Single Reading Typography Scale untuk Simple / Detailed / Academic** | Mode `Academic` tidak memakai font lebih kecil untuk terlihat "padat jurnal"; konsistensi `17px / 1.75` memastikan perpindahan kedalaman terasa mulus tanpa membuat pengguna harus menyesuaikan fokus mata. |

### 3.1 Keputusan Revisi Terarah `v1.0.1`

| # | Keputusan Revisi v1.0.1 | Alasan Teknis & UX |
|---|---|---|
| 1 | **Pemisahan Status Semantik:** `--success` (`VERIFIED`), `--status-open-access` (`#3F3C36`, netral hangat), `--editorial-published` (`#0F5C58`, teal editorial), `--info` (`Reference`/`REVIEW`/`Analysis Complete`), `--accent` (`PROCESSING`) | Menghindari kesalahan persepsi pengguna bahwa paper *Open Access* atau artikel *Published* berarti seluruh klaimnya identik dengan bukti terverifikasi; menjaga WCAG AA/AAA (`>= 5.36:1` hingga `9.02:1`). |
| 2 | **Penguncian Axis Fontsource & Properti CSS Standar:** `wght.css` hanya mengaktifkan `wght` (`1–1000`); `standard.css` dievaluasi di Phase 1 (`<= 150 KB`); gunakan `font-weight` standar dan hindari `font-variation-settings` | Kejujuran teknis terhadap mekanisme CSS Fontsource v5, mencegah unduhan `full.css`, dan mencegah reset axis pada komponen Tailwind. |
| 3 | **Breakpoint Deep Dive Reader 2-Kolom di `>= 1200px`:** (`744px` surface + `40px` gap + `240px` TOC + `64px` margin + `20px` scrollbar = `1108px` min) | Mencegah penyempitan kolom baca atau horizontal overflow pada viewport `1024px` (termasuk layar Windows `1280px @ 125%` scaling). |
| 4 | **Canonical Route Explore `/id` & `/en` (`/[locale]/explore` -> `308` redirect)** | Menghindari duplikasi halaman, split SEO, dan kebingungan navigasi sambil mempertahankan API `GET /api/v1/explore`. |
| 5 | **Navigasi 3-Tier Berbasis Hitungan 6 Viewport:** Tablet Compact `768–899px` (`663px <= 720px`) & Expanded `900–1023px` (`739px <= 852px`); Desktop Compact `1024–1199px` (`899px <= 943px`); Desktop Full `>= 1200px` (`1067px <= 1119px`) | Desktop Full (`1067px`) terbukti overflow di `1024px` (`-124px`) dan `1100px` (`-48px`); penyelarasan threshold `>= 1200px` dengan Reader menjaga konsistensi sistem. |
| 6 | **Koreksi WCAG Minimal (`--fg-tertiary` `#6C675E` & `--border-control` `#8C8375`):** Menjaga estetika kertas hangat sambil memastikan teks tertiary di `#EEE8DE` (`4.61:1 >= 4.5:1`) dan batas input interaktif (`>= 3.07:1 >= 3.0:1`) lulus WCAG 2.1 | Memperbaiki dua kegagalan kontras tersembunyi tanpa mengubah palet utama Knowvia. |

---

## 4. Hal yang Masih Belum Dapat Dipastikan (Open Items untuk Verifikasi Phase 1)

1. **Subpath Exact File CSS & Ukuran `standard.css` di `@fontsource-variable/google-sans-flex`:** Saat `pnpm add @fontsource-variable/google-sans-flex` dijalankan di Phase 1, developer harus memeriksa isi folder paket di `node_modules` untuk memverifikasi keberadaan `standard.css`, `wght-italic.css`, dan ukuran file WOFF2 slice `latin` (`<= 150 KB` threshold) sebelum memutuskan antara `wght.css` atau `standard.css`.
2. **Nama Brand Wordmark Visual (Logo SVG):** Dokumen ini menetapkan nama **Knowvia** (*A pathway to knowledge.*), tipografi **Google Sans Flex**, dan warna Cobalt `#2C4CC7`, namun pembuatan aset logo SVG final (ikon simbol jalur/pathway + wordmark) masih terbuka untuk konfirmasi visual akhir sebelum rilis publik.
3. **Kurasi Pertanyaan Awal Explore (`Suggested Questions`):** Daftar 3–4 pertanyaan pembuka di hero Explore pada Phase 1 perlu disesuaikan dengan 3 sample papers dan 2 Deep Dives yang disiapkan di `prisma/seed.ts`.
4. **Kesiapan Operasional Mesin Lokal (v1.1.2):** Docker Desktop belum terdeteksi di `PATH` pada pengecekan awal, sehingga perlu diaktifkan sebelum menjalankan migrasi database dan verifikasi runtime Phase 1.

### 4.1 Rekomendasi Tambahan Terpisah (Di Luar 5 Temuan Utama — Belum Diterapkan)

| Rekomendasi | Prioritas | Alasan Tidak Langsung Diubah di v1.0.1 |
|---|---|---|
| Uji *print stylesheet* (`@media print`) untuk halaman Deep Dive Reader agar akademisi dapat mencetak / *Save as PDF* tanpa sidebar & navbar | **Rendah** (Post-Phase 1) | Tidak termasuk 5 temuan revisi v1.0.1 dan mudah ditambahkan lewat CSS print terisolasi nanti |
| Tambahkan tombol cepat *"Laporkan Masalah Kutipan"* pada `EvidencePopover` publik untuk masukan komunitas | **Rendah** (Post-MVP) | Membutuhkan endpoint/tabel laporan baru di backend sehingga melanggar batasan anti-over-engineering MVP |

---

## 5. Change Log (`v1.0 → v1.0.1`)

| Versi | Perubahan | Alasan |
|---|---|---|
| `1.0` | Rilis awal Design Decisions & Reference Audit | Mencatat fakta 5 file referensi, elemen diadaptasi/ditolak, dan trade-offs awal |
| `1.0.1` | Memperbarui baris pemetaan warna badge semantik agar selaras dengan pemisahan status baru; menambahkan Section 3.1 (5 keputusan revisi v1.0.1); memperjelas item verifikasi `standard.css` di Phase 1; menambahkan rekomendasi tambahan terpisah berprioritas | Menjaga seluruh riwayat keputusan v1.0 sekaligus mendokumentasikan alasan revisi v1.0.1 secara transparan |
| `1.0.1` *(2026-12-14 Micro-Refinement)* | Mencatat 2 perbaikan kontras WCAG (`--fg-tertiary` `#6C675E` & `--border-control` `#8C8375`), kebijakan `font-weight` standar vs `font-variation-settings`, serta pembagian `Desktop Compact` (`1024–1199px`) vs `Desktop Full` (`>= 1200px`) berdasar hitungan 6 viewport | Mengunci akurasi angka kontras, perilaku font CSS, dan bukti matematis navigasi responsif |
