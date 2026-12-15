import { pathToFileURL } from "node:url";
import { PrismaClient } from "@prisma/client";
import {
  SEED_ANALYSIS_RUNS,
  SEED_AUTHORS,
  SEED_PAPERS,
  SEED_PAPER_RELATIONS,
  SEED_ROLES,
  SEED_TOPICS,
  buildDemoUsers,
  buildSeedDeepDives,
  getDemoSeedPassword,
} from "./seed-data";

export type SeedPrismaClient = Pick<
  PrismaClient,
  | "$transaction"
  | "role"
  | "user"
  | "userRole"
  | "topic"
  | "author"
  | "paper"
  | "paperExternalId"
  | "paperAuthor"
  | "paperTopic"
  | "paperRelation"
  | "analysisRun"
  | "analysisSection"
  | "evidenceCitation"
  | "deepDive"
  | "deepDiveTranslation"
  | "deepDiveSection"
>;

export interface SeedSummary {
  roles: number;
  users: number;
  topics: number;
  authors: number;
  papers: number;
  analysisRuns: number;
  evidenceCitations: number;
  deepDives: number;
  deepDiveSections: number;
}

/**
 * Idempotently seeds initial Knowvia MVP reference records without deleting
 * existing data or overwriting existing user accounts/passwords.
 */
export async function seedDatabase(
  prisma: SeedPrismaClient,
  env: Record<string, string | undefined> = process.env,
): Promise<SeedSummary> {
  const demoUsers = buildDemoUsers(getDemoSeedPassword(env));
  const deepDives = buildSeedDeepDives();

  return prisma.$transaction(async (tx) => {
    // 1. Roles
    for (const role of SEED_ROLES) {
      await tx.role.upsert({
        where: { name: role.name },
        update: { description: role.description },
        create: role,
      });
    }

    // 2. Demo Accounts (never overwrite existing passwords/profiles on re-seed)
    for (const user of demoUsers) {
      const upsertedUser = await tx.user.upsert({
        where: { email: user.email },
        update: {},
        create: {
          id: user.id,
          name: user.name,
          email: user.email,
          emailVerified: user.emailVerified,
          passwordHash: user.passwordHash,
          preferredLanguage: user.preferredLanguage,
        },
      });

      await tx.userRole.upsert({
        where: {
          userId_roleId: {
            userId: upsertedUser.id,
            roleId: user.roleId,
          },
        },
        update: {},
        create: {
          userId: upsertedUser.id,
          roleId: user.roleId,
        },
      });
    }

    // 3. Bilingual Topics (ordered parent-before-child)
    for (const topic of SEED_TOPICS) {
      await tx.topic.upsert({
        where: { slug: topic.slug },
        update: {
          nameId: topic.nameId,
          nameEn: topic.nameEn,
          descriptionId: topic.descriptionId,
          descriptionEn: topic.descriptionEn,
          parentId: topic.parentId,
        },
        create: topic,
      });
    }

    // 4. Authors
    for (const author of SEED_AUTHORS) {
      await tx.author.upsert({
        where: { id: author.id },
        update: {
          name: author.name,
          normalizedName: author.normalizedName,
          affiliation: author.affiliation,
        },
        create: author,
      });
    }

    // 5. Three Sample Papers + External IDs + Authors + Topics
    for (const paper of SEED_PAPERS) {
      await tx.paper.upsert({
        where: { id: paper.id },
        update: {
          doi: paper.doi,
          title: paper.title,
          abstract: paper.abstract,
          publicationYear: paper.publicationYear,
          publicationDate: paper.publicationDate,
          publisher: paper.publisher,
          journalName: paper.journalName,
          paperType: paper.paperType,
          language: paper.language,
          citationCount: paper.citationCount,
          openAccess: paper.openAccess,
          landingPageUrl: paper.landingPageUrl,
          isCurated: paper.isCurated,
        },
        create: {
          id: paper.id,
          doi: paper.doi,
          title: paper.title,
          abstract: paper.abstract,
          publicationYear: paper.publicationYear,
          publicationDate: paper.publicationDate,
          publisher: paper.publisher,
          journalName: paper.journalName,
          paperType: paper.paperType,
          language: paper.language,
          citationCount: paper.citationCount,
          openAccess: paper.openAccess,
          landingPageUrl: paper.landingPageUrl,
          isCurated: paper.isCurated,
        },
      });

      await tx.paperExternalId.upsert({
        where: {
          provider_externalId: {
            provider: paper.externalId.provider,
            externalId: paper.externalId.externalId,
          },
        },
        update: {
          sourceUrl: paper.externalId.sourceUrl,
        },
        create: {
          id: paper.externalId.id,
          paperId: paper.id,
          provider: paper.externalId.provider,
          externalId: paper.externalId.externalId,
          sourceUrl: paper.externalId.sourceUrl,
        },
      });

      for (const link of paper.authors) {
        await tx.paperAuthor.upsert({
          where: {
            paperId_authorId: {
              paperId: paper.id,
              authorId: link.authorId,
            },
          },
          update: {
            authorOrder: link.authorOrder,
            isCorresponding: link.isCorresponding,
          },
          create: {
            paperId: paper.id,
            authorId: link.authorId,
            authorOrder: link.authorOrder,
            isCorresponding: link.isCorresponding,
          },
        });
      }

      for (const topicLink of paper.topics) {
        await tx.paperTopic.upsert({
          where: {
            paperId_topicId: {
              paperId: paper.id,
              topicId: topicLink.topicId,
            },
          },
          update: {
            confidence: topicLink.confidence,
            source: topicLink.source,
          },
          create: {
            paperId: paper.id,
            topicId: topicLink.topicId,
            confidence: topicLink.confidence,
            source: topicLink.source,
          },
        });
      }
    }

    // 6. Paper Relations
    for (const relation of SEED_PAPER_RELATIONS) {
      await tx.paperRelation.upsert({
        where: {
          sourcePaperId_targetPaperId_relationType: {
            sourcePaperId: relation.sourcePaperId,
            targetPaperId: relation.targetPaperId,
            relationType: relation.relationType,
          },
        },
        update: {
          evidenceSource: relation.evidenceSource,
          confidence: relation.confidence,
        },
        create: relation,
      });
    }

    // 7. Supporting AnalysisRuns, AnalysisSections & VERIFIED EvidenceCitations
    let evidenceCitationCount = 0;
    for (const run of SEED_ANALYSIS_RUNS) {
      await tx.analysisRun.upsert({
        where: { id: run.id },
        update: {},
        create: {
          id: run.id,
          paperId: run.paperId,
          userId: run.userId,
          analysisType: run.analysisType,
          status: run.status,
          modelProvider: run.modelProvider,
          modelName: run.modelName,
          promptVersion: run.promptVersion,
          language: run.language,
          startedAt: run.startedAt,
          completedAt: run.completedAt,
        },
      });

      for (const section of run.sections) {
        await tx.analysisSection.upsert({
          where: {
            analysisRunId_sectionType: {
              analysisRunId: run.id,
              sectionType: section.sectionType,
            },
          },
          update: {},
          create: {
            id: section.id,
            analysisRunId: run.id,
            sectionType: section.sectionType,
            simpleContent: section.simpleContent,
            detailedContent: section.detailedContent,
            academicContent: section.academicContent,
          },
        });

        for (const evidence of section.evidenceCitations) {
          evidenceCitationCount += 1;
          await tx.evidenceCitation.upsert({
            where: { id: evidence.id },
            update: {
              verificationStatus: evidence.verificationStatus,
            },
            create: {
              id: evidence.id,
              analysisSectionId: section.id,
              paperId: evidence.paperId,
              pageNumber: evidence.pageNumber,
              quote: evidence.quote,
              claim: evidence.claim,
              verificationStatus: evidence.verificationStatus,
            },
          });
        }
      }
    }

    // 8. Two PUBLISHED Bilingual Deep Dives (ID & EN) + ContentDocument v1 Sections
    let sectionCount = 0;
    for (const deepDive of deepDives) {
      await tx.deepDive.upsert({
        where: { slug: deepDive.slug },
        update: {
          status: deepDive.status,
          coverImage: deepDive.coverImage,
          isFeatured: deepDive.isFeatured,
          publishedAt: deepDive.publishedAt,
        },
        create: {
          id: deepDive.id,
          paperId: deepDive.paperId,
          slug: deepDive.slug,
          defaultLanguage: deepDive.defaultLanguage,
          status: deepDive.status,
          coverImage: deepDive.coverImage,
          isFeatured: deepDive.isFeatured,
          authorId: deepDive.authorId,
          reviewerId: deepDive.reviewerId,
          sourceAnalysisRunId: deepDive.sourceAnalysisRunId,
          publishedAt: deepDive.publishedAt,
        },
      });

      for (const translation of deepDive.translations) {
        await tx.deepDiveTranslation.upsert({
          where: {
            deepDiveId_language: {
              deepDiveId: deepDive.id,
              language: translation.language,
            },
          },
          update: {
            title: translation.title,
            subtitle: translation.subtitle,
            summary: translation.summary,
            readingTime: translation.readingTime,
            seoTitle: translation.seoTitle,
            seoDescription: translation.seoDescription,
          },
          create: {
            id: translation.id,
            deepDiveId: deepDive.id,
            language: translation.language,
            title: translation.title,
            subtitle: translation.subtitle,
            summary: translation.summary,
            readingTime: translation.readingTime,
            seoTitle: translation.seoTitle,
            seoDescription: translation.seoDescription,
          },
        });

        for (const section of translation.sections) {
          sectionCount += 1;
          await tx.deepDiveSection.upsert({
            where: { id: section.id },
            update: {
              sectionType: section.sectionType,
              orderIndex: section.orderIndex,
              title: section.title,
              simpleContent: section.simpleContent,
              detailedContent: section.detailedContent,
              academicContent: section.academicContent,
              analysisSectionId: section.analysisSectionId,
            },
            create: {
              id: section.id,
              translationId: translation.id,
              sectionType: section.sectionType,
              orderIndex: section.orderIndex,
              title: section.title,
              simpleContent: section.simpleContent,
              detailedContent: section.detailedContent,
              academicContent: section.academicContent,
              analysisSectionId: section.analysisSectionId,
            },
          });
        }
      }
    }

    return {
      roles: SEED_ROLES.length,
      users: demoUsers.length,
      topics: SEED_TOPICS.length,
      authors: SEED_AUTHORS.length,
      papers: SEED_PAPERS.length,
      analysisRuns: SEED_ANALYSIS_RUNS.length,
      evidenceCitations: evidenceCitationCount,
      deepDives: deepDives.length,
      deepDiveSections: sectionCount,
    };
  });
}

async function runCli(): Promise<void> {
  const prisma = new PrismaClient();
  try {
    const summary = await seedDatabase(prisma);
    console.info("Knowvia seed completed:", summary);
  } finally {
    await prisma.$disconnect();
  }
}

const invokedPath = process.argv[1];
if (invokedPath && import.meta.url === pathToFileURL(invokedPath).href) {
  runCli().catch((error) => {
    console.error(
      "Knowvia seed failed:",
      error instanceof Error ? error.message : String(error),
    );
    process.exitCode = 1;
  });
}
