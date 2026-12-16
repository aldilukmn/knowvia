import {
  ContentDocumentV1Schema,
  calculateReadingTimeMinutes,
  extractCitationRefs,
} from "@/lib/content";
import {
  SEED_ANALYSIS_RUNS,
  SEED_AUTHORS,
  SEED_IDS,
  SEED_PAPERS,
  SEED_TOPICS,
  buildSeedDeepDives,
} from "../../../prisma/seed-data";
import type {
  PublicDeepDiveDetail,
  PublicDeepDiveSection,
  PublicExploreData,
  PublicLocale,
  PublicReferencedEvidence,
  PublicReferencedPaper,
  PublicTopicSummary,
} from "./types";

const AUTHOR_NAME_MAP = new Map<string, string>(
  SEED_AUTHORS.map((author) => [author.id, author.name]),
);

const TOPIC_MAP = new Map<string, (typeof SEED_TOPICS)[number]>(
  SEED_TOPICS.map((topic) => [topic.id, topic]),
);

function buildReferencedPaperRecord(
  paper: (typeof SEED_PAPERS)[number],
): PublicReferencedPaper {
  const orderedAuthors = [...paper.authors]
    .sort((a, b) => a.authorOrder - b.authorOrder)
    .map((entry) => AUTHOR_NAME_MAP.get(entry.authorId))
    .filter((name): name is string => Boolean(name));

  return {
    id: paper.id,
    title: paper.title,
    doi: paper.doi,
    publicationYear: paper.publicationYear,
    publisher: paper.publisher,
    journalName: paper.journalName,
    openAccess: paper.openAccess,
    landingPageUrl: paper.landingPageUrl,
    authors: orderedAuthors,
  };
}

function buildPaperLookup(): Record<string, PublicReferencedPaper> {
  const record: Record<string, PublicReferencedPaper> = {};
  for (const paper of SEED_PAPERS) {
    record[paper.id] = buildReferencedPaperRecord(paper);
  }
  return record;
}

function buildEvidenceLookup(): Record<string, PublicReferencedEvidence> {
  const record: Record<string, PublicReferencedEvidence> = {};
  for (const run of SEED_ANALYSIS_RUNS) {
    for (const section of run.sections) {
      for (const citation of section.evidenceCitations) {
        record[citation.id] = {
          id: citation.id,
          paperId: citation.paperId,
          pageNumber: citation.pageNumber,
          quote: citation.quote,
          claim: citation.claim,
          verificationStatus: citation.verificationStatus,
        };
      }
    }
  }
  return record;
}

export function getFixtureExploreData(options: {
  locale: PublicLocale;
  topicSlug?: string | null;
  query?: string;
  limit?: number;
}): PublicExploreData {
  const deepDives = buildSeedDeepDives();
  const paperMap = new Map<string, (typeof SEED_PAPERS)[number]>(
    SEED_PAPERS.map((paper) => [paper.id, paper]),
  );

  const topicCounts = new Map<string, number>();
  for (const dd of deepDives) {
    if (!dd.translations.some((tr) => tr.language === options.locale)) {
      continue;
    }
    const paper = paperMap.get(dd.paperId);
    if (!paper) {
      continue;
    }
    for (const pt of paper.topics) {
      topicCounts.set(pt.topicId, (topicCounts.get(pt.topicId) ?? 0) + 1);
    }
  }

  const topics: PublicTopicSummary[] = SEED_TOPICS.map((topic) => ({
    id: topic.id,
    slug: topic.slug,
    nameId: topic.nameId,
    nameEn: topic.nameEn,
    descriptionId: topic.descriptionId,
    descriptionEn: topic.descriptionEn,
    publishedDeepDiveCount: topicCounts.get(topic.id) ?? 0,
  }));

  const normalizedQuery = options.query?.trim().toLowerCase() ?? "";
  const cards = deepDives
    .map((dd) => {
      const tr = dd.translations.find((t) => t.language === options.locale);
      const paper = paperMap.get(dd.paperId);
      if (!tr || !paper) {
        return null;
      }

      const cardTopics = paper.topics
        .map((pt) => TOPIC_MAP.get(pt.topicId))
        .filter((t): t is NonNullable<typeof t> => Boolean(t))
        .map((t) => ({
          id: t.id,
          slug: t.slug,
          nameId: t.nameId,
          nameEn: t.nameEn,
        }));

      if (
        options.topicSlug &&
        !cardTopics.some((t) => t.slug === options.topicSlug)
      ) {
        return null;
      }

      if (normalizedQuery.length > 0) {
        const haystack = [
          tr.title,
          tr.subtitle,
          tr.summary,
          paper.title,
          paper.doi ?? "",
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(normalizedQuery)) {
          return null;
        }
      }

      return {
        id: dd.id,
        slug: dd.slug,
        title: tr.title,
        subtitle: tr.subtitle,
        summary: tr.summary,
        readingTime: tr.readingTime,
        isFeatured: dd.isFeatured,
        publishedAt: dd.publishedAt.toISOString(),
        coverImageUrl: null,
        paper: buildReferencedPaperRecord(paper),
        topics: cardTopics,
      };
    })
    .filter((card): card is NonNullable<typeof card> => card !== null)
    .slice(0, options.limit ?? 12);

  return {
    locale: options.locale,
    topics,
    deepDives: cards,
    activeTopicSlug: options.topicSlug ?? null,
    query: options.query?.trim() ?? "",
  };
}

export function getFixtureDeepDiveBySlug(
  slug: string,
  locale: PublicLocale,
): PublicDeepDiveDetail | null {
  if (slug === "e2e-missing-evidence-fixture") {
    return buildMissingEvidenceFixture(locale);
  }

  const dd = buildSeedDeepDives().find((item) => item.slug === slug);
  if (!dd) {
    return null;
  }

  const tr = dd.translations.find((item) => item.language === locale);
  if (!tr) {
    return null;
  }

  const sections: PublicDeepDiveSection[] = [...tr.sections]
    .sort((a, b) => a.orderIndex - b.orderIndex)
    .map((section) => ({
      id: section.id,
      sectionType: section.sectionType,
      orderIndex: section.orderIndex,
      title: section.title,
      simpleContent: section.simpleContent,
      detailedContent: section.detailedContent,
      academicContent: section.academicContent,
    }));

  const refs = extractCitationRefs(sections);
  const allPapers = buildPaperLookup();
  const allEvidence = buildEvidenceLookup();

  const referencedPapers: Record<string, PublicReferencedPaper> = {};
  for (const paperId of new Set([dd.paperId, ...refs.paperIds])) {
    const found = allPapers[paperId];
    if (found) {
      referencedPapers[paperId] = found;
    }
  }

  const referencedEvidence: Record<string, PublicReferencedEvidence> = {};
  for (const evidenceId of refs.evidenceCitationIds) {
    const found = allEvidence[evidenceId];
    if (found) {
      referencedEvidence[evidenceId] = found;
    }
  }

  return {
    deepDive: {
      id: dd.id,
      slug: dd.slug,
      defaultLanguage: dd.defaultLanguage,
      availableLanguages: dd.translations.map((item) => item.language),
      status: "PUBLISHED",
      isFeatured: dd.isFeatured,
      publishedAt: dd.publishedAt.toISOString(),
      coverImage: dd.coverImage,
      coverImageUrl: null,
      paperId: dd.paperId,
    },
    translation: {
      id: tr.id,
      language: tr.language,
      title: tr.title,
      subtitle: tr.subtitle,
      summary: tr.summary,
      readingTime: tr.readingTime,
      seoTitle: tr.seoTitle,
      seoDescription: tr.seoDescription,
    },
    sections,
    referencedPapers,
    referencedEvidence,
    resolvedImages: {},
  };
}

function buildMissingEvidenceFixture(
  locale: PublicLocale,
): PublicDeepDiveDetail {
  const missingEvidenceId = "99999999-0000-4000-8000-000000000999";
  const allPapers = buildPaperLookup();
  const sourcePaper = allPapers[SEED_IDS.papers.retrievalPractice];

  const doc = ContentDocumentV1Schema.parse({
    version: 1,
    blocks: [
      {
        id: "fix-hd-1",
        type: "heading",
        data: {
          level: 2,
          text:
            locale === "id"
              ? "Pengujian Fallback Bukti Hilang"
              : "Missing Evidence Fallback Verification",
        },
      },
      {
        id: "fix-p-1",
        type: "paragraph",
        data: {
          text:
            locale === "id"
              ? "Artikel uji ini memverifikasi bahwa sitasi bukti yang record sumbernya terhapus tidak menampilkan lencana terverifikasi."
              : "This fixture article verifies that an evidence citation whose source record is deleted never renders a verified badge.",
        },
      },
      {
        id: "fix-cit-missing",
        type: "citation",
        data: {
          kind: "evidence",
          paperId: SEED_IDS.papers.retrievalPractice,
          evidenceCitationId: missingEvidenceId,
          pageNumber: 7,
          label:
            locale === "id"
              ? "Kutipan Sumber Terhapus"
              : "Deleted Source Citation",
        },
      },
    ],
  });

  const sections: PublicDeepDiveSection[] = [
    {
      id: "88888888-0000-4000-8000-000000000001",
      sectionType: "FINDINGS",
      orderIndex: 1,
      title: locale === "id" ? "Temuan Uji" : "Test Findings",
      simpleContent: doc,
      detailedContent: doc,
      academicContent: doc,
    },
  ];

  return {
    deepDive: {
      id: "88888888-0000-4000-8000-000000000000",
      slug: "e2e-missing-evidence-fixture",
      defaultLanguage: "id",
      availableLanguages: ["id", "en"],
      status: "PUBLISHED",
      isFeatured: false,
      publishedAt: "2026-12-10T00:00:00.000Z",
      coverImage: null,
      coverImageUrl: null,
      paperId: SEED_IDS.papers.retrievalPractice,
    },
    translation: {
      id: `88888888-0000-4000-8000-0000000000${locale === "id" ? "11" : "12"}`,
      language: locale,
      title:
        locale === "id"
          ? "Fixture Uji Bukti Tidak Tersedia"
          : "Missing Evidence Verification Fixture",
      subtitle:
        locale === "id"
          ? "Memastikan integritas sitasi publik saat bukti dihapus"
          : "Ensuring public citation honesty when source evidence is absent",
      summary:
        locale === "id"
          ? "Menampilkan fallback netral untuk bukti sumber yang tidak lagi tersedia."
          : "Displays a neutral fallback when original source evidence is no longer available.",
      readingTime: calculateReadingTimeMinutes(sections, { locale }),
      seoTitle: null,
      seoDescription: null,
    },
    sections,
    referencedPapers: sourcePaper
      ? { [sourcePaper.id]: sourcePaper }
      : {},
    referencedEvidence: {},
    resolvedImages: {},
  };
}
