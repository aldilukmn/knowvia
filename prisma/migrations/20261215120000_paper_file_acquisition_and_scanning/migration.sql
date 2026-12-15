-- Phase 2.4A: Document Acquisition & Storage (Schema Option A)
-- Additive columns and partial unique indexes on paper_files.

-- AlterTable
ALTER TABLE "paper_files"
  ADD COLUMN "source_provider" "PaperProvider",
  ADD COLUMN "source_url" TEXT,
  ADD COLUMN "scanned_at" TIMESTAMPTZ,
  ADD COLUMN "scan_error" TEXT;

-- CreateIndex
CREATE INDEX "paper_files_paper_id_checksum_sha256_idx"
  ON "paper_files"("paper_id", "checksum_sha256");

-- Partial unique index for shared OA/Public Domain files (prevents concurrent duplicate PENDING/CLEAN)
CREATE UNIQUE INDEX IF NOT EXISTS paper_files_shared_checksum_uidx
  ON paper_files (paper_id, checksum_sha256)
  WHERE access_type IN ('OPEN_ACCESS', 'PUBLIC_DOMAIN')
  AND scan_status <> 'REJECTED';

-- Partial unique index for personal USER_UPLOAD files per user
CREATE UNIQUE INDEX IF NOT EXISTS paper_files_user_checksum_uidx
  ON paper_files (paper_id, uploaded_by, checksum_sha256)
  WHERE access_type = 'USER_UPLOAD'
  AND uploaded_by IS NOT NULL
  AND scan_status <> 'REJECTED';
