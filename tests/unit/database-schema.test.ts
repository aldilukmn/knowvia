import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getPrismaClient } from "@/infrastructure/database/prisma";

const EXPECTED_MODELS = [
  "User",
  "Account",
  "Session",
  "VerificationToken",
  "Role",
  "UserRole",
  "Paper",
  "PaperExternalId",
  "Author",
  "PaperAuthor",
  "Topic",
  "PaperTopic",
  "PaperRelation",
  "PaperFile",
  "AnalysisRun",
  "AnalysisRunPaper",
  "AnalysisSection",
  "PaperChunk",
  "EvidenceCitation",
  "AnalysisQuestion",
  "DeepDive",
  "DeepDiveTranslation",
  "DeepDiveSection",
  "EditorialReview",
  "AuditLog",
  "Collection",
  "CollectionItem",
  "Note",
  "Bookmark",
  "ReadingHistory",
] as const;

const EXPECTED_ENUMS = [
  "RoleName",
  "LanguageCode",
  "PaperProvider",
  "PaperRelationType",
  "FileAccessType",
  "FileScanStatus",
  "AnalysisType",
  "AnalysisStatus",
  "AnalysisSectionType",
  "DeepDiveSectionType",
  "VerificationStatus",
  "ContentStatus",
  "CollectionVisibility",
] as const;

describe("Knowvia Database Schema & Initial Migration (Phase 1.3)", () => {
  const schemaPath = path.resolve(process.cwd(), "prisma/schema.prisma");
  const migrationPath = path.resolve(
    process.cwd(),
    "prisma/migrations/20261214000000_init_knowvia_schema/migration.sql",
  );

  it("defines all 30 models and 13 enums from blueprint v1.1.2", () => {
    const schema = fs.readFileSync(schemaPath, "utf8");
    const modelMatches = [...schema.matchAll(/^model\s+(\w+)\s+\{/gm)].map(
      (m) => m[1],
    );
    const enumMatches = [...schema.matchAll(/^enum\s+(\w+)\s+\{/gm)].map(
      (m) => m[1],
    );

    expect(modelMatches).toHaveLength(30);
    expect(enumMatches).toHaveLength(13);
    expect(modelMatches).toEqual([...EXPECTED_MODELS]);
    expect(enumMatches).toEqual([...EXPECTED_ENUMS]);
    expect(schema).toContain('extensions = [vector]');
    expect(schema).toContain('Unsupported("vector(1536)")?');
    expect(schema).toContain("@@unique([id, paperId])");
    expect(schema).toContain(
      "@relation(fields: [paperFileId, paperId], references: [id, paperId], onDelete: Cascade)",
    );
  });

  it("includes pgvector, HNSW, GIN FTS, CHECK constraints, partial unique indexes, and integrity trigger in migration.sql", () => {
    const sql = fs.readFileSync(migrationPath, "utf8");

    expect(sql).toContain('CREATE EXTENSION IF NOT EXISTS "vector";');
    expect(sql).toContain("paper_chunks_embedding_hnsw_idx");
    expect(sql).toContain("papers_fts_gin_idx");
    expect(sql).toContain("chk_paper_relations_no_self");
    expect(sql).toContain("chk_analysis_runs_comparison_paper");
    expect(sql).toContain("chk_analysis_run_papers_order");
    expect(sql).toContain("chk_notes_single_target");
    expect(sql).toContain("chk_bookmarks_single_target");
    expect(sql).toContain("chk_reading_history_single_target");
    expect(sql).toContain("bookmarks_user_paper_uidx");
    expect(sql).toContain("bookmarks_user_deep_dive_uidx");
    expect(sql).toContain("reading_history_user_paper_uidx");
    expect(sql).toContain("reading_history_user_deep_dive_uidx");
    expect(sql).toContain("trg_validate_evidence_citation_integrity");
    expect(sql).toContain("EVIDENCE_COMPARISON_PAPER_MISMATCH");

    const createTableCount = [...sql.matchAll(/^CREATE TABLE "/gm)].length;
    expect(createTableCount).toBe(30);
  });

  it("blocks getPrismaClient() inside browser bundles via getServerEnv() isolation", () => {
    expect(typeof window).toBe("object");
    expect(() => getPrismaClient()).toThrow(/Security violation/i);
  });
});
