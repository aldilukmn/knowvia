-- AlterTable
ALTER TABLE "papers"
  ALTER COLUMN "citation_count" DROP NOT NULL,
  ALTER COLUMN "citation_count" DROP DEFAULT,
  ALTER COLUMN "open_access" DROP NOT NULL,
  ALTER COLUMN "open_access" DROP DEFAULT,
  ADD COLUMN "metadata_provenance" JSONB;
