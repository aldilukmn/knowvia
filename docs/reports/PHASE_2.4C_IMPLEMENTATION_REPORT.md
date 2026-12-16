# Laporan Implementasi — Knowvia Phase 2.4C (Chunking & Evidence Integration)

**Tanggal Implementasi:** 16 Desember 2026  
**Proyek:** Knowvia — *A pathway to knowledge.*  
**Direktori Repositori:** `D:\Website\knowvia`  
**Branch Aktif:** `phase/2.4c-chunking-evidence-integration`  
**Baseline Phase 2.4B (Tidak Diubah):** `phase/2.4b-full-text-extraction-ocr` (`df94f9e19d817f7e79f5d99d0b38c70afff66ac8f360929f793328bd430b3640`)  
**Desain Rujukan:** [`PHASE_2.4C_FINAL_TECHNICAL_DESIGN_v1.1.md`](file:///D:/Website/knowvia/docs/reports/PHASE_2.4C_FINAL_TECHNICAL_DESIGN_v1.1.md), [`PHASE_2.4C_REPOSITORY_AUDIT.md`](file:///D:/Website/knowvia/docs/reports/PHASE_2.4C_REPOSITORY_AUDIT.md), [`TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md`](file:///D:/Website/knowvia/docs/architecture/TECHNICAL_IMPLEMENTATION_PLAN_v1.1.2.md)  
**Verdict Implementasi:** **`PASS`**

---

## 1. Ringkasan Eksekutif

Implementasi **Phase 2.4C — Chunking & Evidence Integration** telah diselesaikan dalam dua milestone terstruktur pada branch `phase/2.4c-chunking-evidence-integration` tanpa menambah tabel/kolom/enum Prisma, tanpa migrasi SQL baru, tanpa menambah antrean BullMQ baru, dan tanpa menyentuh riwayat Phase 2.4A/2.4B.

Pipeline transformasi `Paper → PaperFile → ExtractionDocumentV1 → PaperChunk → EvidenceCitation` kini beroperasi utuh di atas Modular Monolith Knowvia: validasi ketat artefak ekstraksi, chunker akademis deterministik bilingual (`id` + `en`, `CHUNKER_VERSION = "2.4c-v1"`), pelacakan offset sumber UTF-16 `MappedAtom[]` (`EXACT`, `APPROXIMATE`, `UNAVAILABLE`), swap atomik chunk menggunakan indeks negatif sementara, integrasi `EvidenceCitationService` dengan *quote re-anchoring* & *lifecycle downgrade* ke `PENDING` bila kutipan gagal di-*reanchor* atau file dihapus, serta kontrol akses API & DTO publik aman.

---

## 2. Daftar File yang Dibuat dan Dimodifikasi

### A. Commit 1 (`99d49c42ed2daee995f38ac8daf6ff14a7d5c60f972d2dc07600eb5219de7b53`) — Core Chunking

| Jenis | File | Ringkasan Peran |
|---|---|---|
| **Baru** | [`src/lib/research/chunking/chunking-limits.ts`](file:///D:/Website/knowvia/src/lib/research/chunking/chunking-limits.ts) | Konstanta `2.4c-v1` (`1200`/`1800`/`250`/`200`), `PaperChunkMetadataV1Schema`, `PaperChunkSourcePageSpanSchema`, `PaperChunkSourceSegmentSchema`, `truncateSectionName()`, `clampUtf16Boundary()`, format/parse error chunking. |
| **Baru** | [`src/lib/research/chunking/academic-chunker.ts`](file:///D:/Website/knowvia/src/lib/research/chunking/academic-chunker.ts) | Chunker deterministik `chunkExtractionDocument()` dengan pelacakan `MappedAtom[]`, deteksi header/footer berulang & nomor halaman, heading `id`/`en`, klasifikasi blok (`PROSE`, `REFERENCES`, `APPENDIX`, `TABLE_LIKE`, `EQUATION_HEAVY`, `FOOTNOTE_LIKE`), penggabungan lintas halaman tanpa menyeberangi gap `EMPTY`/`FAILED`, `Intl.Segmenter` dengan guard singkatan akademis, overlap intra-seksi non-`REFERENCES`. |
| **Baru** | [`src/lib/research/chunking/paper-chunk.repository.ts`](file:///D:/Website/knowvia/src/lib/research/chunking/paper-chunk.repository.ts) | Query baca/tulis `PaperChunk`, `replaceFileChunksAtomically()` berbasis *negative temporary `chunkIndex` swap*, `hasCurrentGenerationChunks()`, query paginasi tanpa kolom `embedding`, dan `fetchPendingChunkReconcileBatch()` ber-keyset. |
| **Baru** | [`src/lib/research/chunking/paper-chunking.service.ts`](file:///D:/Website/knowvia/src/lib/research/chunking/paper-chunking.service.ts) | Orkestrasi `scheduleAutomaticChunkingAfterExtraction()`, `requestManualChunking()`, `executePaperChunkingJob()` (idempotency, stale generation/token guard, retryable vs terminal failure), `finalizeExhaustedChunkingJob()`, dan `listPaperChunksForViewer()`. |
| **Baru** | [`src/lib/research/chunking/index.ts`](file:///D:/Website/knowvia/src/lib/research/chunking/index.ts) | Barrel export modul chunking. |
| **Baru** | [`src/jobs/handlers/reconcile-pending-chunks.ts`](file:///D:/Website/knowvia/src/jobs/handlers/reconcile-pending-chunks.ts) | Reconciler berkala (`pg_try_advisory_lock('knowvia:reconcile_pending_chunks')`, in-flight guard, keyset cursor, batas 3 auto-attempt). |
| **Baru** | [`src/app/api/v1/papers/[id]/files/[fileId]/chunk/route.ts`](file:///D:/Website/knowvia/src/app/api/v1/papers/[id]/files/[fileId]/chunk/route.ts) | Endpoint `POST /api/v1/papers/[id]/files/[fileId]/chunk` (auth, rate limit fail-closed `10/jam`, DB role verification, `forceRechunk`). |
| **Baru** | [`src/app/api/v1/papers/[id]/chunks/route.ts`](file:///D:/Website/knowvia/src/app/api/v1/papers/[id]/chunks/route.ts) | Endpoint `GET /api/v1/papers/[id]/chunks` (paginasi, filter `fileId`/`section`/`pageNumber`, RBAC/ownership private file, tanpa S3 key/vektor). |
| **Diubah** | [`src/lib/research/extraction/extraction-limits.ts`](file:///D:/Website/knowvia/src/lib/research/extraction/extraction-limits.ts), [`text-normalizer.ts`](file:///D:/Website/knowvia/src/lib/research/extraction/text-normalizer.ts), [`paper-extraction.service.ts`](file:///D:/Website/knowvia/src/lib/research/extraction/paper-extraction.service.ts) | Penambahan `ChunkingMetadataSummarySchema` pada JSONB `extractionMetadata`; penguatan validator ketat `loadStrictlyValidatedExtractionArtifact()` dan accessor worker `readValidatedExtractionArtifactForChunking()`. |
| **Diubah** | [`src/infrastructure/queue/queues.ts`](file:///D:/Website/knowvia/src/infrastructure/queue/queues.ts), [`src/jobs/handlers/document-extraction.handler.ts`](file:///D:/Website/knowvia/src/jobs/handlers/document-extraction.handler.ts), [`src/jobs/worker.ts`](file:///D:/Website/knowvia/src/jobs/worker.ts) | Perluasan `DocumentExtractionJobData` (`CHUNK_PAPER_FILE`, `RECONCILE_PENDING_CHUNKS`), pemicu otomatis pasca-ekstraksi `COMPLETED`/`PARTIAL`, terminal failure handler chunk, dan pendaftaran scheduler `reconcile-pending-chunks`. |
| **Diubah** | [`src/lib/research/files/audit-log.service.ts`](file:///D:/Website/knowvia/src/lib/research/files/audit-log.service.ts), [`paper-file.service.ts`](file:///D:/Website/knowvia/src/lib/research/files/paper-file.service.ts), [`src/lib/research/index.ts`](file:///D:/Website/knowvia/src/lib/research/index.ts) | Perluasan action/entityType `AuditLog`, perluasan aman `chunkSummary` pada `PublicPaperFileDto`. |
| **Test Baru** | [`tests/unit/academic-chunker.test.ts`](file:///D:/Website/knowvia/tests/unit/academic-chunker.test.ts), [`paper-chunking-service.test.ts`](file:///D:/Website/knowvia/tests/unit/paper-chunking-service.test.ts), [`paper-chunk-routes.test.ts`](file:///D:/Website/knowvia/tests/unit/paper-chunk-routes.test.ts), [`tests/integration/paper-chunking-e2e.test.ts`](file:///D:/Website/knowvia/tests/integration/paper-chunking-e2e.test.ts) | Unit, property invariant offset UTF-16, route HTTP, dan integrasi live PostgreSQL/Redis/MinIO Milestone 1. |

### B. Commit 2 (`03ee0b4f4e4bb7d450a97835ed3a6ef83869604b51fdccdf0d8bd591c3241825`) — Evidence Integration

| Jenis | File | Ringkasan Peran |
|---|---|---|
| **Baru** | [`src/lib/research/evidence/evidence-citation.service.ts`](file:///D:/Website/knowvia/src/lib/research/evidence/evidence-citation.service.ts) & [`index.ts`](file:///D:/Website/knowvia/src/lib/research/evidence/index.ts) | `createChunkEvidenceCitation()`, `normalizeEvidenceTextForMatch()`, `reconcileCitationsOnChunkSwap()` (re-anchoring + downgrade `VERIFIED`/`UNVERIFIED` → `PENDING`), dan `detachCitationsBeforePaperFileDeletion()`. |
| **Diubah** | [`src/lib/research/chunking/paper-chunking.service.ts`](file:///D:/Website/knowvia/src/lib/research/chunking/paper-chunking.service.ts), [`src/lib/research/files/paper-file.service.ts`](file:///D:/Website/knowvia/src/lib/research/files/paper-file.service.ts), [`src/lib/research/index.ts`](file:///D:/Website/knowvia/src/lib/research/index.ts) | Integrasi default `reconcileCitationsOnChunkSwap` pada swap chunk serta hook transaksional `detachCitationsBeforePaperFileDeletion()` sebelum penghapusan `PaperFile`. |
| **Diubah / Test Baru** | [`tests/unit/paper-file-service.test.ts`](file:///D:/Website/knowvia/tests/unit/paper-file-service.test.ts), [`tests/unit/evidence-citation-service.test.ts`](file:///D:/Website/knowvia/tests/unit/evidence-citation-service.test.ts), [`tests/unit/evidence-popover.test.tsx`](file:///D:/Website/knowvia/tests/unit/evidence-popover.test.tsx), [`tests/integration/evidence-integration.test.ts`](file:///D:/Website/knowvia/tests/integration/evidence-integration.test.ts) | Pengujian lengkap pembuatan `EvidenceCitation`, re-anchoring, downgrade status, penghapusan file, trigger DB SQL, UI `EvidencePopover`, serta `AuditLog`. |

---

## 3. Verifikasi Detail Desain v1.1 pada Implementasi

1. **Verifikasi Database & Skema:** **`NO SCHEMA CHANGE REQUIRED`** — [`prisma/schema.prisma`](file:///D:/Website/knowvia/prisma/schema.prisma) tetap 30 model dan 14 enum, `prisma migrate status` melaporkan `4 migrations found` (`Database schema is up to date!`), `PaperChunk.embedding` dan `embeddingModel` diverifikasi `NULL` secara langsung pada PostgreSQL 16.
2. **Validasi Artefak Ketat (`paper-extraction.service.ts`):** Menolak status `PENDING`/`PROCESSING`/`FAILED`, `scanStatus !== "CLEAN"`, `RESTRICTED_REFERENCE`, `pendingOcrPageCount !== 0`, ketidakcocokan `paperId`/`paperFileId`/`checksumSha256`/`generationId`.
3. **Pemetaan Offset Sumber (`MappedAtom[]`):**
   - `chunkCharStart`/`chunkCharEnd` selalu mengindeks `PaperChunk.content`, sedangkan `sourceCharStart`/`sourceCharEnd` selalu mengindeks `ExtractionDocumentV1.pages[p].text` dalam UTF-16 code units.
   - Setiap segmen `EXACT` terjamin memenuhi `chunk.content.slice(...) === page.text.slice(...)`.
   - De-hipenasi (`-\n`) dan pemampatan spasi berulang ditandai `APPROXIMATE`; separator sintetis ditandai `UNAVAILABLE`; nol koordinat PDF `(x, y)` ditambahkan.
4. **Antrean & Swap Atomik:** Menggunakan kembali `QUEUE_NAMES.DOCUMENT_EXTRACTION` (`concurrency: 2`, `attempts: 3`, `backoff: 5000ms`), deduplikasi `chunk:<fileId>:<extractGenId>:2.4c-v1` (atau `chunk:<fileId>:manual:<chunkGenId>` untuk `forceRechunk`), serta swap negatif-indeks `-(i + 1) → DELETE old → UPDATE (-chunk_index) - 1`.
5. **Siklus Hidup Evidence & UI Konsisten:**
   - `createChunkEvidenceCitation()` selalu menetapkan `verificationStatus = "PENDING"` dan memverifikasi quote normalisasi NFC di dalam chunk.
   - Re-anchoring sukses (full normalized quote match, prioritas *non-overlap body* + irisan halaman) mempertahankan `verificationStatus`; re-anchoring gagal maupun `deletePaperFile()` melepaskan `paperChunkId = NULL`, menurunkan non-`REJECTED` ke `PENDING` (`REJECTED` tetap `REJECTED`), menjaga `quote`/`claim`/`pageNumber`, dan menulis `AuditLog` (`beforeState`/`afterState`).
   - [`EvidencePopover`](file:///D:/Website/knowvia/src/components/deep-dive/evidence-popover.tsx) terverifikasi langsung menyembunyikan badge `"Bukti Terverifikasi"` ketika status diturunkan ke `PENDING`.

---

## 4. Keterbatasan Diketahui & Batas Scope

- **Koordinat Spasial PDF:** Karena artefak Phase 2.4B hanya menyediakan teks per halaman ternormalisasi, offset menunjuk pada indeks karakter UTF-16 `ExtractionDocumentV1.pages[p].text` (bukan bounding box PDF `(x, y)`).
- **Di Luar Scope Phase 2.4C:** Endpoint HTTP admin untuk mutasi manual `EvidenceCitation` (`POST /api/v1/admin/evidence-citations`), generasi embedding produksi (`EMBEDDING_GENERATION`), semantic search, analisis LLM `AnalysisRun`, dan UI PDF Reader/Editorial Studio tetap berada di fase berikutnya sesuai blueprint.

---

## 5. Jejak Commit Git (SHA-256)

- **Branch Phase 2.4C:** `phase/2.4c-chunking-evidence-integration`
- **Baseline Phase 2.4B (Utuh):** `df94f9e19d817f7e79f5d99d0b38c70afff66ac8f360929f793328bd430b3640`
- **Commit 1 (Core Chunking):** `99d49c42ed2daee995f38ac8daf6ff14a7d5c60f972d2dc07600eb5219de7b53`
- **Commit 2 (Evidence Integration):** `03ee0b4f4e4bb7d450a97835ed3a6ef83869604b51fdccdf0d8bd591c3241825`
- **Commit 3 (Laporan Implementasi & Verifikasi):** Menyertakan dokumen ini dan [`PHASE_2.4C_FINAL_VERIFICATION_REPORT.md`](file:///D:/Website/knowvia/docs/reports/PHASE_2.4C_FINAL_VERIFICATION_REPORT.md).
