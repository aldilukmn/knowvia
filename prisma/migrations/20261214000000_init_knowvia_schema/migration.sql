-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "vector";

-- CreateEnum
CREATE TYPE "RoleName" AS ENUM ('USER', 'EDITOR', 'ADMIN');

-- CreateEnum
CREATE TYPE "LanguageCode" AS ENUM ('id', 'en');

-- CreateEnum
CREATE TYPE "PaperProvider" AS ENUM ('OPENALEX', 'SEMANTIC_SCHOLAR', 'CROSSREF', 'PUBMED', 'UNPAYWALL', 'USER_UPLOAD');

-- CreateEnum
CREATE TYPE "PaperRelationType" AS ENUM ('CITES', 'CITED_BY', 'RELATED', 'SUPPORTS', 'CONTRADICTS', 'EXTENDS');

-- CreateEnum
CREATE TYPE "FileAccessType" AS ENUM ('OPEN_ACCESS', 'USER_UPLOAD', 'PUBLIC_DOMAIN', 'RESTRICTED_REFERENCE');

-- CreateEnum
CREATE TYPE "FileScanStatus" AS ENUM ('PENDING', 'CLEAN', 'REJECTED');

-- CreateEnum
CREATE TYPE "AnalysisType" AS ENUM ('PAPER_ANALYSIS', 'COMPARISON', 'CRITICAL_REVIEW', 'CUSTOM_QUESTION');

-- CreateEnum
CREATE TYPE "AnalysisStatus" AS ENUM ('QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AnalysisSectionType" AS ENUM ('RESEARCH_QUESTION', 'BACKGROUND', 'OBJECTIVE', 'HYPOTHESIS', 'METHODOLOGY', 'SAMPLE', 'FINDINGS', 'STATISTICS', 'INTERPRETATION', 'LIMITATIONS', 'CRITICAL_ANALYSIS', 'IMPLICATIONS');

-- CreateEnum
CREATE TYPE "DeepDiveSectionType" AS ENUM ('RESEARCH_QUESTION', 'BACKGROUND', 'OBJECTIVE', 'HYPOTHESIS', 'METHODOLOGY', 'SAMPLE', 'FINDINGS', 'STATISTICS', 'INTERPRETATION', 'LIMITATIONS', 'CRITICAL_ANALYSIS', 'IMPLICATIONS', 'RELATED_RESEARCH', 'REFERENCES');

-- CreateEnum
CREATE TYPE "VerificationStatus" AS ENUM ('PENDING', 'VERIFIED', 'UNVERIFIED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ContentStatus" AS ENUM ('DRAFT', 'PROCESSING', 'REVIEW', 'REVISION', 'APPROVED', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "CollectionVisibility" AS ENUM ('PRIVATE', 'PUBLIC');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "name" VARCHAR(150),
    "email" VARCHAR(255) NOT NULL,
    "email_verified" TIMESTAMPTZ,
    "password_hash" TEXT,
    "image" TEXT,
    "preferred_language" "LanguageCode" NOT NULL DEFAULT 'id',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounts" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" VARCHAR(50) NOT NULL,
    "provider" VARCHAR(50) NOT NULL,
    "provider_account_id" VARCHAR(255) NOT NULL,
    "refresh_token" TEXT,
    "access_token" TEXT,
    "expires_at" INTEGER,
    "token_type" VARCHAR(50),
    "scope" TEXT,
    "id_token" TEXT,
    "session_state" TEXT,

    CONSTRAINT "accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL,
    "session_token" VARCHAR(255) NOT NULL,
    "user_id" UUID NOT NULL,
    "expires" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "verification_tokens" (
    "identifier" VARCHAR(255) NOT NULL,
    "token" VARCHAR(255) NOT NULL,
    "expires" TIMESTAMPTZ NOT NULL
);

-- CreateTable
CREATE TABLE "roles" (
    "id" UUID NOT NULL,
    "name" "RoleName" NOT NULL,
    "description" VARCHAR(255),

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_roles" (
    "user_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("user_id","role_id")
);

-- CreateTable
CREATE TABLE "papers" (
    "id" UUID NOT NULL,
    "doi" VARCHAR(255),
    "title" TEXT NOT NULL,
    "abstract" TEXT,
    "publication_year" INTEGER,
    "publication_date" DATE,
    "publisher" VARCHAR(255),
    "journal_name" VARCHAR(255),
    "paper_type" VARCHAR(100),
    "language" VARCHAR(16),
    "citation_count" INTEGER NOT NULL DEFAULT 0,
    "open_access" BOOLEAN NOT NULL DEFAULT false,
    "landing_page_url" TEXT,
    "is_curated" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "papers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "paper_external_ids" (
    "id" UUID NOT NULL,
    "paper_id" UUID NOT NULL,
    "provider" "PaperProvider" NOT NULL,
    "external_id" VARCHAR(255) NOT NULL,
    "source_url" TEXT,
    "last_synced_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "paper_external_ids_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "authors" (
    "id" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "normalized_name" VARCHAR(255) NOT NULL,
    "orcid" VARCHAR(64),
    "affiliation" VARCHAR(255),

    CONSTRAINT "authors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "paper_authors" (
    "paper_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "author_order" INTEGER NOT NULL,
    "is_corresponding" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "paper_authors_pkey" PRIMARY KEY ("paper_id","author_id")
);

-- CreateTable
CREATE TABLE "topics" (
    "id" UUID NOT NULL,
    "name_id" VARCHAR(150) NOT NULL,
    "name_en" VARCHAR(150) NOT NULL,
    "slug" VARCHAR(150) NOT NULL,
    "description_id" TEXT,
    "description_en" TEXT,
    "parent_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "topics_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "paper_topics" (
    "paper_id" UUID NOT NULL,
    "topic_id" UUID NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "source" VARCHAR(64) NOT NULL,

    CONSTRAINT "paper_topics_pkey" PRIMARY KEY ("paper_id","topic_id")
);

-- CreateTable
CREATE TABLE "paper_relations" (
    "id" UUID NOT NULL,
    "source_paper_id" UUID NOT NULL,
    "target_paper_id" UUID NOT NULL,
    "relation_type" "PaperRelationType" NOT NULL,
    "evidence_source" VARCHAR(150) NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "verified_by_id" UUID,
    "verified_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "paper_relations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "paper_files" (
    "id" UUID NOT NULL,
    "paper_id" UUID NOT NULL,
    "storage_key" VARCHAR(512) NOT NULL,
    "original_filename" VARCHAR(255) NOT NULL,
    "mime_type" VARCHAR(100) NOT NULL,
    "file_size" INTEGER NOT NULL,
    "checksum_sha256" CHAR(64) NOT NULL,
    "access_type" "FileAccessType" NOT NULL,
    "license" VARCHAR(120),
    "scan_status" "FileScanStatus" NOT NULL DEFAULT 'PENDING',
    "uploaded_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "paper_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "analysis_runs" (
    "id" UUID NOT NULL,
    "paper_id" UUID,
    "user_id" UUID,
    "analysis_type" "AnalysisType" NOT NULL,
    "status" "AnalysisStatus" NOT NULL DEFAULT 'QUEUED',
    "model_provider" VARCHAR(64) NOT NULL,
    "model_name" VARCHAR(128) NOT NULL,
    "prompt_version" VARCHAR(32) NOT NULL,
    "language" "LanguageCode" NOT NULL,
    "token_usage" JSONB,
    "error_message" TEXT,
    "started_at" TIMESTAMPTZ,
    "completed_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "analysis_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "analysis_run_papers" (
    "id" UUID NOT NULL,
    "analysis_run_id" UUID NOT NULL,
    "paper_id" UUID NOT NULL,
    "order_index" INTEGER NOT NULL,
    "label" VARCHAR(32) NOT NULL,

    CONSTRAINT "analysis_run_papers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "analysis_sections" (
    "id" UUID NOT NULL,
    "analysis_run_id" UUID NOT NULL,
    "section_type" "AnalysisSectionType" NOT NULL,
    "simple_content" TEXT NOT NULL,
    "detailed_content" TEXT NOT NULL,
    "academic_content" TEXT NOT NULL,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "analysis_sections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "paper_chunks" (
    "id" UUID NOT NULL,
    "paper_id" UUID NOT NULL,
    "paper_file_id" UUID NOT NULL,
    "section" VARCHAR(120),
    "content" TEXT NOT NULL,
    "page_number" INTEGER,
    "chunk_index" INTEGER NOT NULL,
    "embedding" vector(1536),
    "embedding_model" VARCHAR(128),
    "metadata" JSONB,

    CONSTRAINT "paper_chunks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evidence_citations" (
    "id" UUID NOT NULL,
    "analysis_section_id" UUID NOT NULL,
    "paper_id" UUID NOT NULL,
    "paper_chunk_id" UUID,
    "page_number" INTEGER,
    "quote" TEXT NOT NULL,
    "claim" TEXT NOT NULL,
    "verification_status" "VerificationStatus" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "evidence_citations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "analysis_questions" (
    "id" UUID NOT NULL,
    "analysis_run_id" UUID NOT NULL,
    "paper_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "question" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "citations" JSONB NOT NULL,
    "insufficient_evidence" BOOLEAN NOT NULL DEFAULT false,
    "model_provider" VARCHAR(64) NOT NULL,
    "model_name" VARCHAR(128) NOT NULL,
    "prompt_version" VARCHAR(32) NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "analysis_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deep_dives" (
    "id" UUID NOT NULL,
    "paper_id" UUID NOT NULL,
    "slug" VARCHAR(200) NOT NULL,
    "default_language" "LanguageCode" NOT NULL DEFAULT 'id',
    "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT',
    "cover_image" TEXT,
    "is_featured" BOOLEAN NOT NULL DEFAULT false,
    "author_id" UUID NOT NULL,
    "reviewer_id" UUID,
    "source_analysis_run_id" UUID,
    "published_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "deep_dives_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deep_dive_translations" (
    "id" UUID NOT NULL,
    "deep_dive_id" UUID NOT NULL,
    "language" "LanguageCode" NOT NULL,
    "title" VARCHAR(300) NOT NULL,
    "subtitle" VARCHAR(500),
    "summary" TEXT,
    "reading_time" INTEGER,
    "seo_title" VARCHAR(160),
    "seo_description" VARCHAR(320),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "deep_dive_translations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deep_dive_sections" (
    "id" UUID NOT NULL,
    "translation_id" UUID NOT NULL,
    "section_type" "DeepDiveSectionType" NOT NULL,
    "order_index" INTEGER NOT NULL,
    "title" VARCHAR(255),
    "simple_content" JSONB NOT NULL,
    "detailed_content" JSONB NOT NULL,
    "academic_content" JSONB NOT NULL,
    "analysis_section_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "deep_dive_sections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "editorial_reviews" (
    "id" UUID NOT NULL,
    "deep_dive_id" UUID NOT NULL,
    "reviewer_id" UUID NOT NULL,
    "from_status" "ContentStatus" NOT NULL,
    "to_status" "ContentStatus" NOT NULL,
    "comments" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "editorial_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "actor_user_id" UUID,
    "action" VARCHAR(120) NOT NULL,
    "entity_type" VARCHAR(80) NOT NULL,
    "entity_id" VARCHAR(120) NOT NULL,
    "before_state" JSONB,
    "after_state" JSONB,
    "request_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collections" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "description" TEXT,
    "visibility" "CollectionVisibility" NOT NULL DEFAULT 'PRIVATE',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "collections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collection_items" (
    "id" UUID NOT NULL,
    "collection_id" UUID NOT NULL,
    "paper_id" UUID NOT NULL,
    "added_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "collection_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notes" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "paper_id" UUID,
    "deep_dive_id" UUID,
    "content" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bookmarks" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "paper_id" UUID,
    "deep_dive_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bookmarks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reading_history" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "paper_id" UUID,
    "deep_dive_id" UUID,
    "last_read_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reading_history_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "accounts_user_id_idx" ON "accounts"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "accounts_provider_provider_account_id_key" ON "accounts"("provider", "provider_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_session_token_key" ON "sessions"("session_token");

-- CreateIndex
CREATE INDEX "sessions_user_id_idx" ON "sessions"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "verification_tokens_identifier_token_key" ON "verification_tokens"("identifier", "token");

-- CreateIndex
CREATE UNIQUE INDEX "roles_name_key" ON "roles"("name");

-- CreateIndex
CREATE UNIQUE INDEX "papers_doi_key" ON "papers"("doi");

-- CreateIndex
CREATE INDEX "papers_publication_year_idx" ON "papers"("publication_year");

-- CreateIndex
CREATE INDEX "papers_citation_count_idx" ON "papers"("citation_count");

-- CreateIndex
CREATE INDEX "papers_open_access_idx" ON "papers"("open_access");

-- CreateIndex
CREATE INDEX "paper_external_ids_paper_id_idx" ON "paper_external_ids"("paper_id");

-- CreateIndex
CREATE UNIQUE INDEX "paper_external_ids_provider_external_id_key" ON "paper_external_ids"("provider", "external_id");

-- CreateIndex
CREATE UNIQUE INDEX "authors_orcid_key" ON "authors"("orcid");

-- CreateIndex
CREATE INDEX "authors_normalized_name_idx" ON "authors"("normalized_name");

-- CreateIndex
CREATE INDEX "paper_authors_author_id_idx" ON "paper_authors"("author_id");

-- CreateIndex
CREATE UNIQUE INDEX "topics_slug_key" ON "topics"("slug");

-- CreateIndex
CREATE INDEX "topics_parent_id_idx" ON "topics"("parent_id");

-- CreateIndex
CREATE INDEX "paper_topics_topic_id_idx" ON "paper_topics"("topic_id");

-- CreateIndex
CREATE INDEX "paper_relations_target_paper_id_relation_type_idx" ON "paper_relations"("target_paper_id", "relation_type");

-- CreateIndex
CREATE UNIQUE INDEX "paper_relations_source_paper_id_target_paper_id_relation_ty_key" ON "paper_relations"("source_paper_id", "target_paper_id", "relation_type");

-- CreateIndex
CREATE UNIQUE INDEX "paper_files_storage_key_key" ON "paper_files"("storage_key");

-- CreateIndex
CREATE INDEX "paper_files_paper_id_idx" ON "paper_files"("paper_id");

-- CreateIndex
CREATE INDEX "paper_files_uploaded_by_idx" ON "paper_files"("uploaded_by");

-- CreateIndex
CREATE UNIQUE INDEX "paper_files_id_paper_id_key" ON "paper_files"("id", "paper_id");

-- CreateIndex
CREATE INDEX "analysis_runs_user_id_created_at_idx" ON "analysis_runs"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "analysis_runs_paper_id_created_at_idx" ON "analysis_runs"("paper_id", "created_at");

-- CreateIndex
CREATE INDEX "analysis_runs_status_idx" ON "analysis_runs"("status");

-- CreateIndex
CREATE INDEX "analysis_run_papers_paper_id_idx" ON "analysis_run_papers"("paper_id");

-- CreateIndex
CREATE UNIQUE INDEX "analysis_run_papers_analysis_run_id_paper_id_key" ON "analysis_run_papers"("analysis_run_id", "paper_id");

-- CreateIndex
CREATE UNIQUE INDEX "analysis_run_papers_analysis_run_id_order_index_key" ON "analysis_run_papers"("analysis_run_id", "order_index");

-- CreateIndex
CREATE UNIQUE INDEX "analysis_sections_analysis_run_id_section_type_key" ON "analysis_sections"("analysis_run_id", "section_type");

-- CreateIndex
CREATE INDEX "paper_chunks_paper_id_embedding_model_idx" ON "paper_chunks"("paper_id", "embedding_model");

-- CreateIndex
CREATE UNIQUE INDEX "paper_chunks_paper_file_id_chunk_index_key" ON "paper_chunks"("paper_file_id", "chunk_index");

-- CreateIndex
CREATE INDEX "evidence_citations_analysis_section_id_idx" ON "evidence_citations"("analysis_section_id");

-- CreateIndex
CREATE INDEX "evidence_citations_paper_id_idx" ON "evidence_citations"("paper_id");

-- CreateIndex
CREATE INDEX "evidence_citations_verification_status_idx" ON "evidence_citations"("verification_status");

-- CreateIndex
CREATE INDEX "analysis_questions_analysis_run_id_created_at_idx" ON "analysis_questions"("analysis_run_id", "created_at");

-- CreateIndex
CREATE INDEX "analysis_questions_user_id_created_at_idx" ON "analysis_questions"("user_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "deep_dives_slug_key" ON "deep_dives"("slug");

-- CreateIndex
CREATE INDEX "deep_dives_status_published_at_idx" ON "deep_dives"("status", "published_at");

-- CreateIndex
CREATE INDEX "deep_dives_paper_id_idx" ON "deep_dives"("paper_id");

-- CreateIndex
CREATE INDEX "deep_dives_is_featured_status_idx" ON "deep_dives"("is_featured", "status");

-- CreateIndex
CREATE UNIQUE INDEX "deep_dive_translations_deep_dive_id_language_key" ON "deep_dive_translations"("deep_dive_id", "language");

-- CreateIndex
CREATE INDEX "deep_dive_sections_translation_id_order_index_idx" ON "deep_dive_sections"("translation_id", "order_index");

-- CreateIndex
CREATE INDEX "editorial_reviews_deep_dive_id_created_at_idx" ON "editorial_reviews"("deep_dive_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_entity_type_entity_id_created_at_idx" ON "audit_logs"("entity_type", "entity_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_actor_user_id_created_at_idx" ON "audit_logs"("actor_user_id", "created_at");

-- CreateIndex
CREATE INDEX "collections_user_id_idx" ON "collections"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "collection_items_collection_id_paper_id_key" ON "collection_items"("collection_id", "paper_id");

-- CreateIndex
CREATE INDEX "notes_user_id_created_at_idx" ON "notes"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "notes_user_id_paper_id_idx" ON "notes"("user_id", "paper_id");

-- CreateIndex
CREATE INDEX "notes_user_id_deep_dive_id_idx" ON "notes"("user_id", "deep_dive_id");

-- CreateIndex
CREATE INDEX "bookmarks_user_id_created_at_idx" ON "bookmarks"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "reading_history_user_id_last_read_at_idx" ON "reading_history"("user_id", "last_read_at");

-- AddForeignKey
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "paper_external_ids" ADD CONSTRAINT "paper_external_ids_paper_id_fkey" FOREIGN KEY ("paper_id") REFERENCES "papers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "paper_authors" ADD CONSTRAINT "paper_authors_paper_id_fkey" FOREIGN KEY ("paper_id") REFERENCES "papers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "paper_authors" ADD CONSTRAINT "paper_authors_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "authors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "topics" ADD CONSTRAINT "topics_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "topics"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "paper_topics" ADD CONSTRAINT "paper_topics_paper_id_fkey" FOREIGN KEY ("paper_id") REFERENCES "papers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "paper_topics" ADD CONSTRAINT "paper_topics_topic_id_fkey" FOREIGN KEY ("topic_id") REFERENCES "topics"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "paper_relations" ADD CONSTRAINT "paper_relations_source_paper_id_fkey" FOREIGN KEY ("source_paper_id") REFERENCES "papers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "paper_relations" ADD CONSTRAINT "paper_relations_target_paper_id_fkey" FOREIGN KEY ("target_paper_id") REFERENCES "papers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "paper_relations" ADD CONSTRAINT "paper_relations_verified_by_id_fkey" FOREIGN KEY ("verified_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "paper_files" ADD CONSTRAINT "paper_files_paper_id_fkey" FOREIGN KEY ("paper_id") REFERENCES "papers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "paper_files" ADD CONSTRAINT "paper_files_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analysis_runs" ADD CONSTRAINT "analysis_runs_paper_id_fkey" FOREIGN KEY ("paper_id") REFERENCES "papers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analysis_runs" ADD CONSTRAINT "analysis_runs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analysis_run_papers" ADD CONSTRAINT "analysis_run_papers_analysis_run_id_fkey" FOREIGN KEY ("analysis_run_id") REFERENCES "analysis_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analysis_run_papers" ADD CONSTRAINT "analysis_run_papers_paper_id_fkey" FOREIGN KEY ("paper_id") REFERENCES "papers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analysis_sections" ADD CONSTRAINT "analysis_sections_analysis_run_id_fkey" FOREIGN KEY ("analysis_run_id") REFERENCES "analysis_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "paper_chunks" ADD CONSTRAINT "paper_chunks_paper_id_fkey" FOREIGN KEY ("paper_id") REFERENCES "papers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "paper_chunks" ADD CONSTRAINT "paper_chunks_paper_file_id_paper_id_fkey" FOREIGN KEY ("paper_file_id", "paper_id") REFERENCES "paper_files"("id", "paper_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evidence_citations" ADD CONSTRAINT "evidence_citations_analysis_section_id_fkey" FOREIGN KEY ("analysis_section_id") REFERENCES "analysis_sections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evidence_citations" ADD CONSTRAINT "evidence_citations_paper_id_fkey" FOREIGN KEY ("paper_id") REFERENCES "papers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evidence_citations" ADD CONSTRAINT "evidence_citations_paper_chunk_id_fkey" FOREIGN KEY ("paper_chunk_id") REFERENCES "paper_chunks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analysis_questions" ADD CONSTRAINT "analysis_questions_analysis_run_id_fkey" FOREIGN KEY ("analysis_run_id") REFERENCES "analysis_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analysis_questions" ADD CONSTRAINT "analysis_questions_paper_id_fkey" FOREIGN KEY ("paper_id") REFERENCES "papers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analysis_questions" ADD CONSTRAINT "analysis_questions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deep_dives" ADD CONSTRAINT "deep_dives_paper_id_fkey" FOREIGN KEY ("paper_id") REFERENCES "papers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deep_dives" ADD CONSTRAINT "deep_dives_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deep_dives" ADD CONSTRAINT "deep_dives_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deep_dives" ADD CONSTRAINT "deep_dives_source_analysis_run_id_fkey" FOREIGN KEY ("source_analysis_run_id") REFERENCES "analysis_runs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deep_dive_translations" ADD CONSTRAINT "deep_dive_translations_deep_dive_id_fkey" FOREIGN KEY ("deep_dive_id") REFERENCES "deep_dives"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deep_dive_sections" ADD CONSTRAINT "deep_dive_sections_translation_id_fkey" FOREIGN KEY ("translation_id") REFERENCES "deep_dive_translations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deep_dive_sections" ADD CONSTRAINT "deep_dive_sections_analysis_section_id_fkey" FOREIGN KEY ("analysis_section_id") REFERENCES "analysis_sections"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "editorial_reviews" ADD CONSTRAINT "editorial_reviews_deep_dive_id_fkey" FOREIGN KEY ("deep_dive_id") REFERENCES "deep_dives"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "editorial_reviews" ADD CONSTRAINT "editorial_reviews_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collections" ADD CONSTRAINT "collections_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collection_items" ADD CONSTRAINT "collection_items_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "collections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collection_items" ADD CONSTRAINT "collection_items_paper_id_fkey" FOREIGN KEY ("paper_id") REFERENCES "papers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notes" ADD CONSTRAINT "notes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notes" ADD CONSTRAINT "notes_paper_id_fkey" FOREIGN KEY ("paper_id") REFERENCES "papers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notes" ADD CONSTRAINT "notes_deep_dive_id_fkey" FOREIGN KEY ("deep_dive_id") REFERENCES "deep_dives"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookmarks" ADD CONSTRAINT "bookmarks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookmarks" ADD CONSTRAINT "bookmarks_paper_id_fkey" FOREIGN KEY ("paper_id") REFERENCES "papers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookmarks" ADD CONSTRAINT "bookmarks_deep_dive_id_fkey" FOREIGN KEY ("deep_dive_id") REFERENCES "deep_dives"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reading_history" ADD CONSTRAINT "reading_history_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reading_history" ADD CONSTRAINT "reading_history_paper_id_fkey" FOREIGN KEY ("paper_id") REFERENCES "papers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reading_history" ADD CONSTRAINT "reading_history_deep_dive_id_fkey" FOREIGN KEY ("deep_dive_id") REFERENCES "deep_dives"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ==========================================
-- Knowvia Custom SQL Indexes, Constraints & Integrity Trigger
-- Aligned with Technical Implementation Plan v1.1.2 (Section 5.1)
-- ==========================================

-- 1. HNSW vector index untuk semantic retrieval (hanya baris ber-embedding)
CREATE INDEX IF NOT EXISTS paper_chunks_embedding_hnsw_idx
  ON paper_chunks
  USING hnsw (embedding vector_cosine_ops)
  WHERE embedding IS NOT NULL;

-- 2. Full-text search GIN index untuk pencarian lokal papers (title + abstract)
CREATE INDEX IF NOT EXISTS papers_fts_gin_idx
  ON papers
  USING gin (to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(abstract, '')));

-- 3. Pencegahan self-relation antar paper yang sama
ALTER TABLE paper_relations
  ADD CONSTRAINT chk_paper_relations_no_self
  CHECK (source_paper_id <> target_paper_id);

-- 4. Konsistensi mode COMPARISON vs single-paper pada analysis_runs & order_index 1..3
ALTER TABLE analysis_runs
  ADD CONSTRAINT chk_analysis_runs_comparison_paper
  CHECK (
    (analysis_type = 'COMPARISON' AND paper_id IS NULL)
    OR
    (analysis_type <> 'COMPARISON' AND paper_id IS NOT NULL)
  );

ALTER TABLE analysis_run_papers
  ADD CONSTRAINT chk_analysis_run_papers_order
  CHECK (order_index BETWEEN 1 AND 3);

-- 5. XOR constraints pada workspace items (hanya satu target: paper_id ATAU deep_dive_id)
ALTER TABLE notes
  ADD CONSTRAINT chk_notes_single_target
  CHECK ((paper_id IS NOT NULL AND deep_dive_id IS NULL) OR (paper_id IS NULL AND deep_dive_id IS NOT NULL));

ALTER TABLE bookmarks
  ADD CONSTRAINT chk_bookmarks_single_target
  CHECK ((paper_id IS NOT NULL AND deep_dive_id IS NULL) OR (paper_id IS NULL AND deep_dive_id IS NOT NULL));

ALTER TABLE reading_history
  ADD CONSTRAINT chk_reading_history_single_target
  CHECK ((paper_id IS NOT NULL AND deep_dive_id IS NULL) OR (paper_id IS NULL AND deep_dive_id IS NOT NULL));

-- 6. Partial unique indexes untuk mencegah duplikasi bookmark & reading history
CREATE UNIQUE INDEX IF NOT EXISTS bookmarks_user_paper_uidx
  ON bookmarks (user_id, paper_id) WHERE paper_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS bookmarks_user_deep_dive_uidx
  ON bookmarks (user_id, deep_dive_id) WHERE deep_dive_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS reading_history_user_paper_uidx
  ON reading_history (user_id, paper_id) WHERE paper_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS reading_history_user_deep_dive_uidx
  ON reading_history (user_id, deep_dive_id) WHERE deep_dive_id IS NOT NULL;

-- 7. Trigger integritas EvidenceCitation
CREATE OR REPLACE FUNCTION validate_evidence_citation_integrity()
RETURNS TRIGGER AS $$
DECLARE
  v_chunk_paper_id UUID;
  v_run_id UUID;
  v_analysis_type "AnalysisType";
  v_run_paper_id UUID;
BEGIN
  IF NEW.paper_chunk_id IS NOT NULL THEN
    SELECT paper_id INTO v_chunk_paper_id
    FROM paper_chunks
    WHERE id = NEW.paper_chunk_id;

    IF v_chunk_paper_id IS NULL OR v_chunk_paper_id <> NEW.paper_id THEN
      RAISE EXCEPTION 'EVIDENCE_CHUNK_PAPER_MISMATCH: chunk % does not belong to paper %',
        NEW.paper_chunk_id, NEW.paper_id
        USING ERRCODE = '23514';
    END IF;
  END IF;

  SELECT ar.id, ar.analysis_type, ar.paper_id
  INTO v_run_id, v_analysis_type, v_run_paper_id
  FROM analysis_sections asec
  JOIN analysis_runs ar ON ar.id = asec.analysis_run_id
  WHERE asec.id = NEW.analysis_section_id;

  IF v_run_id IS NULL THEN
    RAISE EXCEPTION 'EVIDENCE_SECTION_NOT_FOUND: analysis_section % not found',
      NEW.analysis_section_id
      USING ERRCODE = '23503';
  END IF;

  IF v_analysis_type = 'COMPARISON' THEN
    IF NOT EXISTS (
      SELECT 1
      FROM analysis_run_papers arp
      WHERE arp.analysis_run_id = v_run_id
        AND arp.paper_id = NEW.paper_id
    ) THEN
      RAISE EXCEPTION 'EVIDENCE_COMPARISON_PAPER_MISMATCH: paper % is not part of comparison run %',
        NEW.paper_id, v_run_id
        USING ERRCODE = '23514';
    END IF;
  ELSE
    IF v_run_paper_id IS NULL OR v_run_paper_id <> NEW.paper_id THEN
      RAISE EXCEPTION 'EVIDENCE_RUN_PAPER_MISMATCH: paper % does not match analysis run paper %',
        NEW.paper_id, v_run_paper_id
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_validate_evidence_citation_integrity
  BEFORE INSERT OR UPDATE OF analysis_section_id, paper_id, paper_chunk_id
  ON evidence_citations
  FOR EACH ROW
  EXECUTE FUNCTION validate_evidence_citation_integrity();
