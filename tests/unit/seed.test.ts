import { describe, expect, it, vi } from "vitest";
import { seedDatabase, type SeedPrismaClient } from "../../prisma/seed";
import {
  SEED_ANALYSIS_RUNS,
  SEED_AUTHORS,
  SEED_IDS,
  SEED_PAPERS,
  SEED_ROLES,
  SEED_TOPICS,
  buildDemoUsers,
  buildSeedDeepDives,
  getDemoSeedPassword,
  hashPasswordScrypt,
} from "../../prisma/seed-data";
import { verifyPassword } from "@/lib/auth/password";
import {
  ContentDocumentV1Schema,
  extractCitationRefs,
} from "@/lib/content";

describe("Knowvia Prisma Seed Data & Idempotency (Phase 1.4)", () => {
  it("defines 3 roles, 3 unique-salted scrypt demo accounts, bilingual topics, and 3 coherent papers", async () => {
    expect(SEED_ROLES.map((r) => r.name)).toEqual(["USER", "EDITOR", "ADMIN"]);

    const demoPass = getDemoSeedPassword({});
    const users = buildDemoUsers(demoPass);
    expect(users).toHaveLength(3);

    const salts = new Set<string>();
    const hashes = new Set<string>();
    for (const user of users) {
      expect(user.passwordHash).toMatch(/^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
      expect(user.passwordHash).not.toContain(demoPass);
      const [, saltHex] = user.passwordHash.split("$");
      expect(saltHex).toHaveLength(32);
      salts.add(saltHex!);
      hashes.add(user.passwordHash);

      expect(await verifyPassword(demoPass, user.passwordHash)).toBe(true);
      expect(await verifyPassword("WrongPassword!2026", user.passwordHash)).toBe(
        false,
      );
    }
    expect(salts.size).toBe(3);
    expect(hashes.size).toBe(3);

    expect(SEED_TOPICS.length).toBeGreaterThanOrEqual(4);
    for (const topic of SEED_TOPICS) {
      expect(topic.nameId.length).toBeGreaterThan(0);
      expect(topic.nameEn.length).toBeGreaterThan(0);
      expect(topic.slug.length).toBeGreaterThan(0);
    }

    expect(SEED_PAPERS).toHaveLength(3);
    expect(SEED_AUTHORS.length).toBeGreaterThanOrEqual(3);
    // Paper 1 & 2 use synthetic 10.5555 test prefix; Paper 3 demonstrates nullable DOI
    expect(SEED_PAPERS[0].doi).toBe("10.5555/knowvia.sample.2026.001");
    expect(SEED_PAPERS[1].doi).toBe("10.5555/knowvia.sample.2026.002");
    expect(SEED_PAPERS[2].doi).toBeNull();
  });

  it("ensures every seeded ContentDocument validates, demonstrates all 12 blocks, includes repeated sectionTypes, and links real VERIFIED evidence", () => {
    const deepDives = buildSeedDeepDives();
    expect(deepDives).toHaveLength(2);

    const evidenceById = new Map<
      string,
      { paperId: string; verificationStatus: string; runId: string; sectionId: string }
    >();
    const sectionToRun = new Map<string, string>();
    const runToPaper = new Map<string, string>();

    for (const run of SEED_ANALYSIS_RUNS) {
      runToPaper.set(run.id, run.paperId);
      for (const sec of run.sections) {
        sectionToRun.set(sec.id, run.id);
        for (const ev of sec.evidenceCitations) {
          evidenceById.set(ev.id, {
            paperId: ev.paperId,
            verificationStatus: ev.verificationStatus,
            runId: run.id,
            sectionId: sec.id,
          });
        }
      }
    }

    const observedBlockTypes = new Set<string>();
    let referenceCitationCount = 0;
    let evidenceCitationCount = 0;
    let hasRepeatedSectionType = false;

    for (const dd of deepDives) {
      expect(dd.status).toBe("PUBLISHED");
      expect(runToPaper.get(dd.sourceAnalysisRunId)).toBe(dd.paperId);
      expect(dd.translations.map((t) => t.language).sort()).toEqual(["en", "id"]);

      for (const translation of dd.translations) {
        expect(translation.readingTime).toBeGreaterThanOrEqual(1);
        expect(translation.seoTitle.length).toBeGreaterThan(0);
        expect(translation.seoDescription.length).toBeGreaterThan(0);

        const seenSectionTypes = new Set<string>();
        for (const section of translation.sections) {
          if (seenSectionTypes.has(section.sectionType)) {
            hasRepeatedSectionType = true;
          }
          seenSectionTypes.add(section.sectionType);

          if (section.analysisSectionId) {
            expect(sectionToRun.get(section.analysisSectionId)).toBe(
              dd.sourceAnalysisRunId,
            );
          }

          for (const doc of [
            section.simpleContent,
            section.detailedContent,
            section.academicContent,
          ]) {
            const parsed = ContentDocumentV1Schema.safeParse(doc);
            expect(parsed.success).toBe(true);

            for (const block of doc.blocks) {
              observedBlockTypes.add(block.type);
              if (block.type === "citation") {
                if (block.data.kind === "reference") {
                  referenceCitationCount += 1;
                } else {
                  evidenceCitationCount += 1;
                  const evRecord = evidenceById.get(block.data.evidenceCitationId);
                  expect(evRecord).toBeDefined();
                  expect(evRecord?.verificationStatus).toBe("VERIFIED");
                  expect(evRecord?.paperId).toBe(block.data.paperId);
                }
              }
            }
          }
        }

        const refs = extractCitationRefs(translation.sections);
        expect(refs.paperIds.length).toBeGreaterThanOrEqual(1);
      }
    }

    expect(observedBlockTypes.size).toBe(12);
    expect(referenceCitationCount).toBeGreaterThanOrEqual(1);
    expect(evidenceCitationCount).toBeGreaterThanOrEqual(1);
    expect(hasRepeatedSectionType).toBe(true);
    expect(hashPasswordScrypt("Test1234!")).not.toBe(hashPasswordScrypt("Test1234!"));
  });

  it("executes seedDatabase idempotently via upsert without deleteMany or overwriting existing user data", async () => {
    const upsertSpy = vi.fn().mockResolvedValue({ id: SEED_IDS.users.reader });
    const userUpsertCalls: Array<{ update: unknown }> = [];

    const mockTx = {
      role: { upsert: upsertSpy },
      user: {
        upsert: vi.fn((args: { update: unknown }) => {
          userUpsertCalls.push(args);
          return Promise.resolve({ id: SEED_IDS.users.reader });
        }),
      },
      userRole: { upsert: upsertSpy },
      topic: { upsert: upsertSpy },
      author: { upsert: upsertSpy },
      paper: { upsert: upsertSpy },
      paperExternalId: { upsert: upsertSpy },
      paperAuthor: { upsert: upsertSpy },
      paperTopic: { upsert: upsertSpy },
      paperRelation: { upsert: upsertSpy },
      analysisRun: { upsert: upsertSpy },
      analysisSection: { upsert: upsertSpy },
      evidenceCitation: { upsert: upsertSpy },
      deepDive: { upsert: upsertSpy },
      deepDiveTranslation: { upsert: upsertSpy },
      deepDiveSection: { upsert: upsertSpy },
    };

    const mockPrisma = {
      ...mockTx,
      $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn(mockTx),
      ),
    } as unknown as SeedPrismaClient;

    const summary = await seedDatabase(mockPrisma, {});

    expect(summary).toEqual({
      roles: 3,
      users: 3,
      topics: 4,
      authors: 4,
      papers: 3,
      analysisRuns: 2,
      evidenceCitations: 3,
      deepDives: 2,
      deepDiveSections: 16,
    });

    // Repeated seeding must preserve existing user passwords and data (`update: {}`)
    expect(userUpsertCalls).toHaveLength(3);
    for (const call of userUpsertCalls) {
      expect(call.update).toEqual({});
    }
  });
});
