-- Phase 2.4B: Full-Text Extraction & OCR (Additive PaperFile state and provenance)

-- CreateEnum
CREATE TYPE "FileExtractionStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'PARTIAL', 'FAILED');

-- AlterTable
ALTER TABLE "paper_files"
  ADD COLUMN "extraction_status" "FileExtractionStatus" NOT NULL DEFAULT 'PENDING',
  ADD COLUMN "extraction_method" VARCHAR(32),
  ADD COLUMN "extraction_artifact_key" VARCHAR(512),
  ADD COLUMN "extraction_metadata" JSONB,
  ADD COLUMN "extraction_error" TEXT,
  ADD COLUMN "extraction_started_at" TIMESTAMPTZ,
  ADD COLUMN "extracted_at" TIMESTAMPTZ;

-- CreateIndex
CREATE INDEX "paper_files_scan_status_extraction_status_created_at_idx"
  ON "paper_files"("scan_status", "extraction_status", "created_at");
