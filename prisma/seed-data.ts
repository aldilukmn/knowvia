import { randomBytes, scryptSync } from "node:crypto";
import {
  ContentDocumentV1Schema,
  calculateReadingTimeMinutes,
  type ContentDocumentV1,
} from "../src/lib/content";

export const SEED_IDS = {
  roles: {
    user: "10000000-0000-4000-8000-000000000001",
    editor: "10000000-0000-4000-8000-000000000002",
    admin: "10000000-0000-4000-8000-000000000003",
  },
  users: {
    reader: "20000000-0000-4000-8000-000000000001",
    editor: "20000000-0000-4000-8000-000000000002",
    admin: "20000000-0000-4000-8000-000000000003",
  },
  topics: {
    cognitiveLearning: "30000000-0000-4000-8000-000000000001",
    publicHealth: "30000000-0000-4000-8000-000000000002",
    aiEducation: "30000000-0000-4000-8000-000000000003",
    climateSustainability: "30000000-0000-4000-8000-000000000004",
  },
  authors: {
    sari: "40000000-0000-4000-8000-000000000001",
    miller: "40000000-0000-4000-8000-000000000002",
    rahma: "40000000-0000-4000-8000-000000000003",
    tanaka: "40000000-0000-4000-8000-000000000004",
  },
  papers: {
    retrievalPractice: "50000000-0000-4000-8000-000000000001",
    urbanHeatCanopy: "50000000-0000-4000-8000-000000000002",
    adaptiveFeedbackId: "50000000-0000-4000-8000-000000000003",
  },
  paperExternalIds: {
    paper1OpenAlex: "51000000-0000-4000-8000-000000000001",
    paper2Crossref: "51000000-0000-4000-8000-000000000002",
    paper3Semantic: "51000000-0000-4000-8000-000000000003",
  },
  paperRelations: {
    paper1RelatedPaper3: "52000000-0000-4000-8000-000000000001",
  },
  analysisRuns: {
    paper1Run: "60000000-0000-4000-8000-000000000001",
    paper2Run: "60000000-0000-4000-8000-000000000002",
  },
  analysisSections: {
    paper1Findings: "61000000-0000-4000-8000-000000000001",
    paper1Statistics: "61000000-0000-4000-8000-000000000002",
    paper2Findings: "61000000-0000-4000-8000-000000000003",
  },
  evidenceCitations: {
    paper1Retention: "62000000-0000-4000-8000-000000000001",
    paper1EffectSize: "62000000-0000-4000-8000-000000000002",
    paper2HeatReduction: "62000000-0000-4000-8000-000000000003",
  },
  deepDives: {
    spacedRetrieval: "70000000-0000-4000-8000-000000000001",
    urbanHeatCanopy: "70000000-0000-4000-8000-000000000002",
  },
  deepDiveTranslations: {
    dd1Id: "71000000-0000-4000-8000-000000000001",
    dd1En: "71000000-0000-4000-8000-000000000002",
    dd2Id: "71000000-0000-4000-8000-000000000003",
    dd2En: "71000000-0000-4000-8000-000000000004",
  },
  deepDiveSections: {
    dd1IdQuestion: "72000000-0000-4000-8000-000000000001",
    dd1IdMethod: "72000000-0000-4000-8000-000000000002",
    dd1IdFindingsPrimary: "72000000-0000-4000-8000-000000000003",
    dd1IdFindingsSubgroup: "72000000-0000-4000-8000-000000000004",
    dd1IdImplications: "72000000-0000-4000-8000-000000000005",
    dd1EnQuestion: "72000000-0000-4000-8000-000000000006",
    dd1EnMethod: "72000000-0000-4000-8000-000000000007",
    dd1EnFindingsPrimary: "72000000-0000-4000-8000-000000000008",
    dd1EnFindingsSubgroup: "72000000-0000-4000-8000-000000000009",
    dd1EnImplications: "72000000-0000-4000-8000-000000000010",
    dd2IdQuestion: "72000000-0000-4000-8000-000000000011",
    dd2IdMethod: "72000000-0000-4000-8000-000000000012",
    dd2IdFindings: "72000000-0000-4000-8000-000000000013",
    dd2EnQuestion: "72000000-0000-4000-8000-000000000014",
    dd2EnMethod: "72000000-0000-4000-8000-000000000015",
    dd2EnFindings: "72000000-0000-4000-8000-000000000016",
  },
} as const;

/**
 * Hashes a password with Node's native `crypto.scryptSync` and a 16-byte random salt,
 * matching the blueprint's Auth.js v5 Credentials hashing standard.
 */
export function hashPasswordScrypt(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derivedKey = scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derivedKey}`;
}

/**
 * Reads the demo account seed password from `SEED_DEMO_PASSWORD` or uses an
 * explicit development-only placeholder. Never invoked or logged in production.
 */
export function getDemoSeedPassword(
  env: Record<string, string | undefined> = process.env,
): string {
  const configured = env.SEED_DEMO_PASSWORD?.trim();
  if (configured && configured.length >= 8) {
    return configured;
  }
  return "KnowviaDev!2026";
}

function doc(blocks: ContentDocumentV1["blocks"]): ContentDocumentV1 {
  return ContentDocumentV1Schema.parse({
    version: 1,
    blocks,
  });
}

export const SEED_ROLES = [
  {
    id: SEED_IDS.roles.user,
    name: "USER" as const,
    description: "Authenticated reader with personal workspace and Research Lab access",
  },
  {
    id: SEED_IDS.roles.editor,
    name: "EDITOR" as const,
    description: "Editorial curator able to draft Deep Dives and verify evidence",
  },
  {
    id: SEED_IDS.roles.admin,
    name: "ADMIN" as const,
    description: "Platform administrator managing papers, topics, users, and publication",
  },
] as const;

export function buildDemoUsers(password: string) {
  const now = new Date("2026-12-01T00:00:00.000Z");

  return [
    {
      id: SEED_IDS.users.reader,
      name: "Nadia Pratama",
      email: "reader@knowvia.local",
      emailVerified: now,
      passwordHash: hashPasswordScrypt(password),
      preferredLanguage: "id" as const,
      roleId: SEED_IDS.roles.user,
    },
    {
      id: SEED_IDS.users.editor,
      name: "Dr. Bima Kusuma",
      email: "editor@knowvia.local",
      emailVerified: now,
      passwordHash: hashPasswordScrypt(password),
      preferredLanguage: "id" as const,
      roleId: SEED_IDS.roles.editor,
    },
    {
      id: SEED_IDS.users.admin,
      name: "Raka Wijaya",
      email: "admin@knowvia.local",
      emailVerified: now,
      passwordHash: hashPasswordScrypt(password),
      preferredLanguage: "en" as const,
      roleId: SEED_IDS.roles.admin,
    },
  ];
}

export const SEED_TOPICS = [
  {
    id: SEED_IDS.topics.cognitiveLearning,
    nameId: "Ilmu Kognitif & Pembelajaran",
    nameEn: "Cognitive Science & Learning",
    slug: "cognitive-science-learning",
    descriptionId:
      "Penelitian mengenai memori kerja, strategi retensi jangka panjang, dan desain pembelajaran berbasis bukti.",
    descriptionEn:
      "Research on working memory, long-term retention strategies, and evidence-based instructional design.",
    parentId: null,
  },
  {
    id: SEED_IDS.topics.publicHealth,
    nameId: "Kesehatan Masyarakat & Epidemiologi",
    nameEn: "Public Health & Epidemiology",
    slug: "public-health-epidemiology",
    descriptionId:
      "Studi faktor lingkungan, beban penyakit populasi, dan intervensi kesehatan preventif.",
    descriptionEn:
      "Studies of environmental determinants, population disease burden, and preventive health interventions.",
    parentId: null,
  },
  {
    id: SEED_IDS.topics.aiEducation,
    nameId: "Kecerdasan Buatan & Pendidikan",
    nameEn: "Artificial Intelligence & Education",
    slug: "ai-education",
    descriptionId:
      "Evaluasi sistem umpan balik adaptif dan literasi ilmiah di ruang kelas.",
    descriptionEn:
      "Evaluation of adaptive feedback systems and scientific literacy in classroom settings.",
    parentId: SEED_IDS.topics.cognitiveLearning,
  },
  {
    id: SEED_IDS.topics.climateSustainability,
    nameId: "Iklim & Keberlanjutan Perkotaan",
    nameEn: "Climate & Urban Sustainability",
    slug: "climate-sustainability",
    descriptionId:
      "Adaptasi infrastruktur hijau dan mitigasi pulau bahang perkotaan.",
    descriptionEn:
      "Green infrastructure adaptation and urban heat island mitigation.",
    parentId: null,
  },
] as const;

export const SEED_AUTHORS = [
  {
    id: SEED_IDS.authors.sari,
    name: "Dian Puspita Sari",
    normalizedName: "dian puspita sari",
    orcid: null,
    affiliation: "Knowvia Cognitive Research Lab (Sample)",
  },
  {
    id: SEED_IDS.authors.miller,
    name: "Thomas H. Miller",
    normalizedName: "thomas h miller",
    orcid: null,
    affiliation: "Northbridge Learning Institute (Sample)",
  },
  {
    id: SEED_IDS.authors.rahma,
    name: "Aulia Rahmawati",
    normalizedName: "aulia rahmawati",
    orcid: null,
    affiliation: "Center for Urban Epidemiology (Sample)",
  },
  {
    id: SEED_IDS.authors.tanaka,
    name: "Kenji Tanaka",
    normalizedName: "kenji tanaka",
    orcid: null,
    affiliation: "Pacific Environmental Health Group (Sample)",
  },
] as const;

export const SEED_PAPERS = [
  {
    id: SEED_IDS.papers.retrievalPractice,
    // Synthetic Crossref test prefix (10.5555) — never clashes with production DOIs.
    doi: "10.5555/knowvia.sample.2026.001",
    title:
      "Distributed Retrieval Practice vs. Re-Reading in Conceptual STEM Comprehension: A 12-Week Classroom Randomized Trial",
    abstract:
      "A longitudinal classroom randomized trial (n = 312 university students) comparing spaced retrieval quizzes with structured re-reading across 12 weeks. Delayed transfer scores at week 12 favored distributed retrieval (d = 0.62, 95% CI [0.41, 0.83]).",
    publicationYear: 2025,
    publicationDate: new Date("2025-09-15T00:00:00.000Z"),
    publisher: "Knowvia Sample Academic Press",
    journalName: "Journal of Applied Learning Evidence (Sample)",
    paperType: "journal-article",
    language: "en",
    citationCount: 42,
    openAccess: true,
    landingPageUrl: "https://example.org/knowvia-samples/retrieval-practice",
    isCurated: true,
    externalId: {
      id: SEED_IDS.paperExternalIds.paper1OpenAlex,
      provider: "OPENALEX" as const,
      externalId: "W-KNOWVIA-SAMPLE-001",
      sourceUrl: "https://example.org/openalex/W-KNOWVIA-SAMPLE-001",
    },
    authors: [
      { authorId: SEED_IDS.authors.sari, authorOrder: 1, isCorresponding: true },
      { authorId: SEED_IDS.authors.miller, authorOrder: 2, isCorresponding: false },
    ],
    topics: [
      { topicId: SEED_IDS.topics.cognitiveLearning, confidence: 0.96, source: "EDITORIAL" },
      { topicId: SEED_IDS.topics.aiEducation, confidence: 0.82, source: "EDITORIAL" },
    ],
  },
  {
    id: SEED_IDS.papers.urbanHeatCanopy,
    doi: "10.5555/knowvia.sample.2026.002",
    title:
      "Neighborhood Tree Canopy Density and Heat-Related Emergency Visits in Tropical Metropolitan Districts",
    abstract:
      "An ecological time-series analysis across 48 urban sub-districts evaluating how street-level canopy coverage modifies daily ambient heat exposure and heat-stress emergency visits during peak dry seasons.",
    publicationYear: 2025,
    publicationDate: new Date("2025-11-04T00:00:00.000Z"),
    publisher: "Knowvia Sample Health Consortium",
    journalName: "Tropical Environmental Epidemiology Review (Sample)",
    paperType: "journal-article",
    language: "en",
    citationCount: 29,
    openAccess: true,
    landingPageUrl: "https://example.org/knowvia-samples/urban-heat-canopy",
    isCurated: true,
    externalId: {
      id: SEED_IDS.paperExternalIds.paper2Crossref,
      provider: "CROSSREF" as const,
      externalId: "CR-KNOWVIA-SAMPLE-002",
      sourceUrl: "https://example.org/crossref/CR-KNOWVIA-SAMPLE-002",
    },
    authors: [
      { authorId: SEED_IDS.authors.rahma, authorOrder: 1, isCorresponding: true },
      { authorId: SEED_IDS.authors.tanaka, authorOrder: 2, isCorresponding: false },
    ],
    topics: [
      { topicId: SEED_IDS.topics.publicHealth, confidence: 0.95, source: "EDITORIAL" },
      { topicId: SEED_IDS.topics.climateSustainability, confidence: 0.91, source: "EDITORIAL" },
    ],
  },
  {
    id: SEED_IDS.papers.adaptiveFeedbackId,
    // Demonstrates nullable DOI per blueprint uniqueness rule.
    doi: null,
    title:
      "Umpan Balik Formatif Berjenjang dalam Penilaian Pemahaman Ilmiah Mahasiswa Tahun Pertama",
    abstract:
      "Kajian kuasi-eksperimental terhadap 140 mahasiswa tahun pertama yang mengevaluasi efektivitas umpan balik berjenjang berbasis petunjuk dibandingkan koreksi jawaban langsung pada mata kuliah metodologi riset.",
    publicationYear: 2026,
    publicationDate: new Date("2026-02-10T00:00:00.000Z"),
    publisher: "Knowvia Working Paper Series (Sample)",
    journalName: "Buletin Riset Pendidikan Tinggi (Sample)",
    paperType: "preprint",
    language: "id",
    citationCount: 7,
    openAccess: false,
    landingPageUrl: "https://example.org/knowvia-samples/adaptive-feedback-id",
    isCurated: true,
    externalId: {
      id: SEED_IDS.paperExternalIds.paper3Semantic,
      provider: "SEMANTIC_SCHOLAR" as const,
      externalId: "S2-KNOWVIA-SAMPLE-003",
      sourceUrl: "https://example.org/s2/S2-KNOWVIA-SAMPLE-003",
    },
    authors: [
      { authorId: SEED_IDS.authors.sari, authorOrder: 1, isCorresponding: true },
    ],
    topics: [
      { topicId: SEED_IDS.topics.aiEducation, confidence: 0.9, source: "EDITORIAL" },
      { topicId: SEED_IDS.topics.cognitiveLearning, confidence: 0.88, source: "EDITORIAL" },
    ],
  },
] as const;

export const SEED_PAPER_RELATIONS = [
  {
    id: SEED_IDS.paperRelations.paper1RelatedPaper3,
    sourcePaperId: SEED_IDS.papers.retrievalPractice,
    targetPaperId: SEED_IDS.papers.adaptiveFeedbackId,
    relationType: "RELATED" as const,
    evidenceSource: "Editorial topic & formative retrieval alignment",
    confidence: 0.89,
    verifiedById: SEED_IDS.users.editor,
    verifiedAt: new Date("2026-12-05T10:00:00.000Z"),
  },
] as const;

export const SEED_ANALYSIS_RUNS = [
  {
    id: SEED_IDS.analysisRuns.paper1Run,
    paperId: SEED_IDS.papers.retrievalPractice,
    userId: SEED_IDS.users.editor,
    analysisType: "PAPER_ANALYSIS" as const,
    status: "COMPLETED" as const,
    modelProvider: "mock",
    modelName: "mock-research-v1",
    promptVersion: "v1.0.0",
    language: "id" as const,
    startedAt: new Date("2026-12-02T08:00:00.000Z"),
    completedAt: new Date("2026-12-02T08:01:00.000Z"),
    sections: [
      {
        id: SEED_IDS.analysisSections.paper1Findings,
        sectionType: "FINDINGS" as const,
        simpleContent: "Kelompok kuis terdistribusi mengingat lebih banyak konsep pada minggu ke-12.",
        detailedContent:
          "Pada uji transfer tunda minggu ke-12, peserta kuis terdistribusi meraih skor rata-rata 79,4% dibandingkan 66,8% pada kelompok membaca ulang.",
        academicContent:
          "Linear mixed-effects model menunjukkan keunggulan signifikan kelompok retrieval practice pada delayed transfer (beta = 12.6 poin persentase, p < 0.001).",
        evidenceCitations: [
          {
            id: SEED_IDS.evidenceCitations.paper1Retention,
            paperId: SEED_IDS.papers.retrievalPractice,
            pageNumber: 6,
            quote:
              "At week-12 delayed transfer assessment, the distributed retrieval cohort scored 79.4% (SD = 9.2) compared with 66.8% (SD = 10.5) in the re-reading cohort.",
            claim:
              "Kuis retrieval terdistribusi menghasilkan skor transfer tunda minggu ke-12 sebesar 79,4% vs 66,8% pada membaca ulang.",
            verificationStatus: "VERIFIED" as const,
          },
        ],
      },
      {
        id: SEED_IDS.analysisSections.paper1Statistics,
        sectionType: "STATISTICS" as const,
        simpleContent: "Ukuran efek perbedaan antar kelompok tergolong menengah hingga kuat.",
        detailedContent:
          "Ukuran efek standar menunjukkan Cohen's d = 0.62 dengan interval kepercayaan 95% antara 0.41 dan 0.83.",
        academicContent:
          "Hedges' g dan Cohen's d konsisten menunjukkan d = 0.62 (95% CI [0.41, 0.83], n = 312, attrition = 4.5%).",
        evidenceCitations: [
          {
            id: SEED_IDS.evidenceCitations.paper1EffectSize,
            paperId: SEED_IDS.papers.retrievalPractice,
            pageNumber: 9,
            quote:
              "Standardized mean difference on conceptual transfer favored retrieval practice (Cohen's d = 0.62, 95% CI [0.41, 0.83], p < 0.001).",
            claim:
              "Ukuran efek terstandar pada transfer konseptual adalah Cohen's d = 0.62 (95% CI [0.41, 0.83]).",
            verificationStatus: "VERIFIED" as const,
          },
        ],
      },
    ],
  },
  {
    id: SEED_IDS.analysisRuns.paper2Run,
    paperId: SEED_IDS.papers.urbanHeatCanopy,
    userId: SEED_IDS.users.editor,
    analysisType: "PAPER_ANALYSIS" as const,
    status: "COMPLETED" as const,
    modelProvider: "mock",
    modelName: "mock-research-v1",
    promptVersion: "v1.0.0",
    language: "id" as const,
    startedAt: new Date("2026-12-03T08:00:00.000Z"),
    completedAt: new Date("2026-12-03T08:01:00.000Z"),
    sections: [
      {
        id: SEED_IDS.analysisSections.paper2Findings,
        sectionType: "FINDINGS" as const,
        simpleContent:
          "Wilayah dengan tutupan kanopi pohon lebih rapat mencatat kunjungan gawat darurat akibat panas yang lebih rendah.",
        detailedContent:
          "Kenaikan 10% cakupan kanopi berkorelasi dengan penurunan 14% rasio insidensi kunjungan terkait panas saat gelombang panas puncak.",
        academicContent:
          "Distributed lag non-linear Poisson regression memperkirakan IRR = 0.86 (95% CI [0.79, 0.94]) per kenaikan 10 poin persentase kanopi.",
        evidenceCitations: [
          {
            id: SEED_IDS.evidenceCitations.paper2HeatReduction,
            paperId: SEED_IDS.papers.urbanHeatCanopy,
            pageNumber: 4,
            quote:
              "Each 10-percentage-point increase in district tree canopy cover was associated with a 14% reduction in heat-stress emergency visits (IRR = 0.86, 95% CI [0.79, 0.94]).",
            claim:
              "Setiap peningkatan 10 poin persentase kanopi pohon berkaitan dengan penurunan 14% kunjungan IGD akibat stres panas (IRR = 0.86).",
            verificationStatus: "VERIFIED" as const,
          },
        ],
      },
    ],
  },
] as const;

export interface SeedDeepDiveSectionDef {
  readonly id: string;
  readonly sectionType:
    | "RESEARCH_QUESTION"
    | "METHODOLOGY"
    | "FINDINGS"
    | "IMPLICATIONS";
  readonly orderIndex: number;
  readonly title: string;
  readonly analysisSectionId: string | null;
  readonly simpleContent: ContentDocumentV1;
  readonly detailedContent: ContentDocumentV1;
  readonly academicContent: ContentDocumentV1;
}

export interface SeedDeepDiveTranslationDef {
  readonly id: string;
  readonly language: "id" | "en";
  readonly title: string;
  readonly subtitle: string;
  readonly summary: string;
  readonly readingTime: number;
  readonly seoTitle: string;
  readonly seoDescription: string;
  readonly sections: readonly SeedDeepDiveSectionDef[];
}

export interface SeedDeepDiveDef {
  readonly id: string;
  readonly paperId: string;
  readonly slug: string;
  readonly defaultLanguage: "id" | "en";
  readonly status: "PUBLISHED";
  readonly coverImage: string;
  readonly isFeatured: boolean;
  readonly authorId: string;
  readonly reviewerId: string;
  readonly sourceAnalysisRunId: string;
  readonly publishedAt: Date;
  readonly translations: readonly SeedDeepDiveTranslationDef[];
}

function buildDeepDive1IdSections(): readonly SeedDeepDiveSectionDef[] {
  return [
    {
      id: SEED_IDS.deepDiveSections.dd1IdQuestion,
      sectionType: "RESEARCH_QUESTION",
      orderIndex: 1,
      title: "Pertanyaan Penelitian Utama",
      analysisSectionId: null,
      simpleContent: doc([
        {
          id: "dd1id-rq-s1",
          type: "heading",
          data: { level: 2, text: "Mengapa cara mengulang materi menentukan daya ingat?" },
        },
        {
          id: "dd1id-rq-s2",
          type: "paragraph",
          data: {
            text: "Penelitian ini menanyakan apakah latihan mengingat aktif (*retrieval practice*) secara berkala membantu mahasiswa memahami konsep sains jauh lebih baik dibandingkan membaca ulang catatan.",
          },
        },
        {
          id: "dd1id-rq-s3",
          type: "callout",
          data: {
            variant: "info",
            title: "Konteks Studi",
            text: "Uji coba dilakukan di kelas nyata selama 12 minggu dengan 312 peserta.",
          },
        },
      ]),
      detailedContent: doc([
        {
          id: "dd1id-rq-d1",
          type: "heading",
          data: { level: 2, text: "Pertanyaan Penelitian & Konteks Eksperimen" },
        },
        {
          id: "dd1id-rq-d2",
          type: "paragraph",
          data: {
            text: "Sebagian besar mahasiswa terbiasa membaca ulang materi menjelang ujian, padahal rasa akrab (*fluency illusion*) kerap menipu ingatan jangka panjang. Studi ini menguji perbedaan efek kuis terdistribusi versus membaca ulang terstruktur.",
          },
        },
        {
          id: "dd1id-rq-d3",
          type: "citation",
          data: {
            kind: "reference",
            paperId: SEED_IDS.papers.adaptiveFeedbackId,
            pageNumber: 2,
            label: "Konteks studi pelengkap mengenai umpan balik formatif",
          },
        },
      ]),
      academicContent: doc([
        {
          id: "dd1id-rq-a1",
          type: "heading",
          data: { level: 2, text: "Rumusan Masalah & Hipotesis Uji Transfer Tunda" },
        },
        {
          id: "dd1id-rq-a2",
          type: "paragraph",
          data: {
            text: "Peneliti menguji hipotesis bahwa *distributed retrieval practice* memperkuat jalur konsolidasi memori sehingga menghasilkan performa transfer konseptual lebih tinggi pada minggu ke-12 dibanding *restudy* berdurasi setara.",
          },
        },
        {
          id: "dd1id-rq-a3",
          type: "blockquote",
          data: {
            text: "Active retrieval forces semantic reconstruction rather than passive surface familiarity.",
            attribution: "Sari & Miller (Sample Study, 2025)",
          },
        },
      ]),
    },
    {
      id: SEED_IDS.deepDiveSections.dd1IdMethod,
      sectionType: "METHODOLOGY",
      orderIndex: 2,
      title: "Desain Acak Terkontrol 12 Minggu",
      analysisSectionId: null,
      simpleContent: doc([
        {
          id: "dd1id-mt-s1",
          type: "paragraph",
          data: {
            text: "Peserta dibagi secara acak ke dua kelompok: kelompok kuis singkat tanpa melihat buku dan kelompok yang membaca ulang ringkasan terpandu dalam durasi waktu yang sama.",
          },
        },
        {
          id: "dd1id-mt-s2",
          type: "list",
          data: {
            style: "ordered",
            items: [
              "Pembagian acak 312 mahasiswa tahun kedua STEM.",
              "Intervensi 20 menit per minggu selama minggu ke-1 hingga ke-8.",
              "Ujian transfer konseptual tunda pada minggu ke-12.",
            ],
          },
        },
      ]),
      detailedContent: doc([
        {
          id: "dd1id-mt-d1",
          type: "paragraph",
          data: {
            text: "Desain acak berstrata menjaga kesetaraan kemampuan awal sebelum intervensi. Kedua kelompok mengalokasikan waktu belajar identik sehingga perbedaan skor berasal dari strategi belajar, bukan lama waktu belajar.",
          },
        },
        {
          id: "dd1id-mt-d2",
          type: "image",
          data: {
            storageKey: "knowvia-media/deep-dives/spaced-retrieval-design.png",
            alt: "Diagram perbandingan alur kelompok kuis terdistribusi dan kelompok membaca ulang selama 12 minggu",
            width: 1200,
            height: 675,
          },
        },
        {
          id: "dd1id-mt-d3",
          type: "image_caption",
          data: {
            text: "Ilustrasi protokol acak 12 minggu dengan kontrol durasi belajar setara.",
            credit: "Visualisasi Editorial Knowvia",
            targetBlockId: "dd1id-mt-d2",
          },
        },
        {
          id: "dd1id-mt-d4",
          type: "divider",
          data: {},
        },
      ]),
      academicContent: doc([
        {
          id: "dd1id-mt-a1",
          type: "paragraph",
          data: {
            text: "Ukuran efek perbedaan rerata antar kelompok dihitung memakai formula *Cohen's d* terstandar pada skor transfer konseptual minggu ke-12.",
          },
        },
        {
          id: "dd1id-mt-a2",
          type: "math",
          data: {
            latex: "d = \\frac{\\bar{x}_{1} - \\bar{x}_{2}}{s_{\\text{pooled}}}",
            displayMode: true,
          },
        },
      ]),
    },
    {
      id: SEED_IDS.deepDiveSections.dd1IdFindingsPrimary,
      sectionType: "FINDINGS",
      orderIndex: 3,
      title: "Temuan Utama: Retensi Minggu ke-12",
      analysisSectionId: SEED_IDS.analysisSections.paper1Findings,
      simpleContent: doc([
        {
          id: "dd1id-f1-s1",
          type: "paragraph",
          data: {
            text: "Kelompok kuis terdistribusi memperoleh nilai rata-rata lebih tinggi secara konsisten saat diuji kembali setelah jeda empat minggu tanpa latihan tambahan.",
          },
        },
      ]),
      detailedContent: doc([
        {
          id: "dd1id-f1-d1",
          type: "paragraph",
          data: {
            text: "Pada penilaian transfer tunda minggu ke-12, peserta kelompok *distributed retrieval* mencapai skor **79,4%** dibandingkan **66,8%** pada kelompok membaca ulang.",
          },
        },
        {
          id: "dd1id-f1-d2",
          type: "citation",
          data: {
            kind: "evidence",
            paperId: SEED_IDS.papers.retrievalPractice,
            evidenceCitationId: SEED_IDS.evidenceCitations.paper1Retention,
            pageNumber: 6,
            quote:
              "At week-12 delayed transfer assessment, the distributed retrieval cohort scored 79.4% (SD = 9.2) compared with 66.8% (SD = 10.5) in the re-reading cohort.",
            label: "Skor transfer minggu ke-12 terverifikasi",
          },
        },
        {
          id: "dd1id-f1-d3",
          type: "chart",
          data: {
            chartType: "bar",
            title: "Perbandingan Skor Rata-Rata Antar Kelompok (%)",
            xKey: "stage",
            yKeys: ["retrieval", "reread"],
            data: [
              { stage: "Minggu 2", retrieval: 82, reread: 80 },
              { stage: "Minggu 8", retrieval: 84, reread: 75 },
              { stage: "Minggu 12 (Tunda)", retrieval: 79.4, reread: 66.8 },
            ],
            sourceNote: "Diadaptasi dari data hasil sampel Paper 1 (n = 312).",
          },
        },
      ]),
      academicContent: doc([
        {
          id: "dd1id-f1-a1",
          type: "table",
          data: {
            caption: "Ringkasan Skor Kohort pada Evaluasi Minggu ke-12",
            headers: ["Kohort", "N", "Rerata (%)", "SD"],
            rows: [
              ["Distributed Retrieval", "157", "79.4", "9.2"],
              ["Structured Re-Reading", "155", "66.8", "10.5"],
            ],
          },
        },
        {
          id: "dd1id-f1-a2",
          type: "citation",
          data: {
            kind: "evidence",
            paperId: SEED_IDS.papers.retrievalPractice,
            evidenceCitationId: SEED_IDS.evidenceCitations.paper1Retention,
            pageNumber: 6,
            label: "Tabel statistik transfer tunda",
          },
        },
      ]),
    },
    {
      // Repeated sectionType ("FINDINGS") verifying non-unique section design.
      id: SEED_IDS.deepDiveSections.dd1IdFindingsSubgroup,
      sectionType: "FINDINGS",
      orderIndex: 4,
      title: "Temuan Lanjutan: Ukuran Efek & Ketahanan Hasil",
      analysisSectionId: SEED_IDS.analysisSections.paper1Statistics,
      simpleContent: doc([
        {
          id: "dd1id-f2-s1",
          type: "paragraph",
          data: {
            text: "Selisih skor tersebut cukup besar untuk berdampak nyata pada pemahaman materi kuliah lanjutan.",
          },
        },
      ]),
      detailedContent: doc([
        {
          id: "dd1id-f2-d1",
          type: "paragraph",
          data: {
            text: "Secara statistik, perbedaan kedua kelompok menunjukkan ukuran efek menengah hingga besar (`Cohen's d = 0.62`).",
          },
        },
        {
          id: "dd1id-f2-d2",
          type: "citation",
          data: {
            kind: "evidence",
            paperId: SEED_IDS.papers.retrievalPractice,
            evidenceCitationId: SEED_IDS.evidenceCitations.paper1EffectSize,
            pageNumber: 9,
            quote:
              "Standardized mean difference on conceptual transfer favored retrieval practice (Cohen's d = 0.62, 95% CI [0.41, 0.83], p < 0.001).",
            label: "Ukuran efek terverifikasi",
          },
        },
      ]),
      academicContent: doc([
        {
          id: "dd1id-f2-a1",
          type: "callout",
          data: {
            variant: "finding",
            title: "Validitas Statistik",
            text: "Dengan *attrition* hanya 4,5% dan p < 0.001, interval kepercayaan 95% [0.41, 0.83] tetap konsisten di atas batas signifikansi praktis pendidikan.",
          },
        },
      ]),
    },
    {
      id: SEED_IDS.deepDiveSections.dd1IdImplications,
      sectionType: "IMPLICATIONS",
      orderIndex: 5,
      title: "Implikasi Praktis di Ruang Kelas",
      analysisSectionId: null,
      simpleContent: doc([
        {
          id: "dd1id-im-s1",
          type: "paragraph",
          data: {
            text: "Dosen dan mahasiswa dapat mengganti sebagian sesi baca ulang pasif dengan latihan kuis singkat berjarak tiap pekan.",
          },
        },
      ]),
      detailedContent: doc([
        {
          id: "dd1id-im-d1",
          type: "callout",
          data: {
            variant: "limitation",
            title: "Batasan Konteks",
            text: "Studi ini dilakukan pada mata kuliah STEM pengantar; generalisasi pada pembelajaran berbasis keterampilan klinis tetap memerlukan uji terpisah.",
          },
        },
      ]),
      academicContent: doc([
        {
          id: "dd1id-im-a1",
          type: "paragraph",
          data: {
            text: "Integrasi *low-stakes spaced quizzes* ke dalam silabus semester memberikan rasio manfaat-biaya tinggi tanpa menambah jam tatap muka.",
          },
        },
      ]),
    },
  ];
}

function buildDeepDive1EnSections(): readonly SeedDeepDiveSectionDef[] {
  return [
    {
      id: SEED_IDS.deepDiveSections.dd1EnQuestion,
      sectionType: "RESEARCH_QUESTION",
      orderIndex: 1,
      title: "Core Research Question",
      analysisSectionId: null,
      simpleContent: doc([
        {
          id: "dd1en-rq-s1",
          type: "heading",
          data: { level: 2, text: "Why study methods matter for long-term memory" },
        },
        {
          id: "dd1en-rq-s2",
          type: "paragraph",
          data: {
            text: "This trial asks whether short, spaced self-testing helps university students apply science concepts months later better than re-reading notes.",
          },
        },
      ]),
      detailedContent: doc([
        {
          id: "dd1en-rq-d1",
          type: "heading",
          data: { level: 2, text: "Research Question & Experimental Context" },
        },
        {
          id: "dd1en-rq-d2",
          type: "paragraph",
          data: {
            text: "Students frequently rely on re-reading before exams because text familiarity feels productive, yet passive fluency often decays rapidly after the exam week. The investigators evaluated spaced retrieval quizzes against structured re-reading across 12 weeks.",
          },
        },
        {
          id: "dd1en-rq-d3",
          type: "citation",
          data: {
            kind: "reference",
            paperId: SEED_IDS.papers.adaptiveFeedbackId,
            pageNumber: 2,
            label: "Complementary formative feedback classroom context",
          },
        },
      ]),
      academicContent: doc([
        {
          id: "dd1en-rq-a1",
          type: "paragraph",
          data: {
            text: "The trial tests the hypothesis that spaced retrieval cues consolidate relational memory representations more effectively than equal-time restudy.",
          },
        },
        {
          id: "dd1en-rq-a2",
          type: "blockquote",
          data: {
            text: "Active retrieval forces semantic reconstruction rather than passive surface familiarity.",
            attribution: "Sari & Miller (Sample Study, 2025)",
          },
        },
      ]),
    },
    {
      id: SEED_IDS.deepDiveSections.dd1EnMethod,
      sectionType: "METHODOLOGY",
      orderIndex: 2,
      title: "12-Week Classroom Trial Design",
      analysisSectionId: null,
      simpleContent: doc([
        {
          id: "dd1en-mt-s1",
          type: "list",
          data: {
            style: "unordered",
            items: [
              "312 sophomore STEM students randomly assigned.",
              "Equal 20-minute weekly study blocks across weeks 1–8.",
              "Unannounced delayed transfer test at week 12.",
            ],
          },
        },
      ]),
      detailedContent: doc([
        {
          id: "dd1en-mt-d1",
          type: "paragraph",
          data: {
            text: "Stratified randomization balanced baseline GPA across cohorts, while identical weekly time budgets isolated study strategy from total time on task.",
          },
        },
        {
          id: "dd1en-mt-d2",
          type: "divider",
          data: {},
        },
      ]),
      academicContent: doc([
        {
          id: "dd1en-mt-a1",
          type: "math",
          data: {
            latex: "d = \\frac{\\bar{x}_{1} - \\bar{x}_{2}}{s_{\\text{pooled}}}",
            displayMode: true,
          },
        },
      ]),
    },
    {
      id: SEED_IDS.deepDiveSections.dd1EnFindingsPrimary,
      sectionType: "FINDINGS",
      orderIndex: 3,
      title: "Primary Findings: Week-12 Retention",
      analysisSectionId: SEED_IDS.analysisSections.paper1Findings,
      simpleContent: doc([
        {
          id: "dd1en-f1-s1",
          type: "paragraph",
          data: {
            text: "Students practicing active recall scored noticeably higher when tested four weeks after lessons ended.",
          },
        },
      ]),
      detailedContent: doc([
        {
          id: "dd1en-f1-d1",
          type: "paragraph",
          data: {
            text: "On the week-12 delayed conceptual transfer exam, the distributed retrieval cohort achieved **79.4%** versus **66.8%** in the structured re-reading cohort.",
          },
        },
        {
          id: "dd1en-f1-d2",
          type: "citation",
          data: {
            kind: "evidence",
            paperId: SEED_IDS.papers.retrievalPractice,
            evidenceCitationId: SEED_IDS.evidenceCitations.paper1Retention,
            pageNumber: 6,
            quote:
              "At week-12 delayed transfer assessment, the distributed retrieval cohort scored 79.4% (SD = 9.2) compared with 66.8% (SD = 10.5) in the re-reading cohort.",
            label: "Verified week-12 transfer score",
          },
        },
      ]),
      academicContent: doc([
        {
          id: "dd1en-f1-a1",
          type: "table",
          data: {
            caption: "Cohort Summary on Delayed Transfer Assessment",
            headers: ["Cohort", "N", "Mean (%)", "SD"],
            rows: [
              ["Distributed Retrieval", "157", "79.4", "9.2"],
              ["Structured Re-Reading", "155", "66.8", "10.5"],
            ],
          },
        },
      ]),
    },
    {
      id: SEED_IDS.deepDiveSections.dd1EnFindingsSubgroup,
      sectionType: "FINDINGS",
      orderIndex: 4,
      title: "Secondary Findings: Effect Size & Precision",
      analysisSectionId: SEED_IDS.analysisSections.paper1Statistics,
      simpleContent: doc([
        {
          id: "dd1en-f2-s1",
          type: "paragraph",
          data: {
            text: "The advantage was statistically robust and large enough to matter in real courses.",
          },
        },
      ]),
      detailedContent: doc([
        {
          id: "dd1en-f2-d1",
          type: "paragraph",
          data: {
            text: "Effect size calculations showed a meaningful standardized difference (`Cohen's d = 0.62`, 95% CI `[0.41, 0.83]`).",
          },
        },
        {
          id: "dd1en-f2-d2",
          type: "citation",
          data: {
            kind: "evidence",
            paperId: SEED_IDS.papers.retrievalPractice,
            evidenceCitationId: SEED_IDS.evidenceCitations.paper1EffectSize,
            pageNumber: 9,
            label: "Verified standardized effect size",
          },
        },
      ]),
      academicContent: doc([
        {
          id: "dd1en-f2-a1",
          type: "callout",
          data: {
            variant: "finding",
            title: "Precision & Attrition",
            text: "Low 4.5% attrition and tight confidence bounds confirm practical classroom utility.",
          },
        },
      ]),
    },
    {
      id: SEED_IDS.deepDiveSections.dd1EnImplications,
      sectionType: "IMPLICATIONS",
      orderIndex: 5,
      title: "Practical Implications for Instruction",
      analysisSectionId: null,
      simpleContent: doc([
        {
          id: "dd1en-im-s1",
          type: "paragraph",
          data: {
            text: "Replacing a fraction of passive review with low-stakes weekly recall prompts yields stronger durable understanding.",
          },
        },
      ]),
      detailedContent: doc([
        {
          id: "dd1en-im-d1",
          type: "callout",
          data: {
            variant: "warning",
            title: "Scope Caveat",
            text: "Findings stem from introductory STEM lectures and should not be extrapolated uncritically to psychomotor clinical training.",
          },
        },
      ]),
      academicContent: doc([
        {
          id: "dd1en-im-a1",
          type: "paragraph",
          data: {
            text: "Low-stakes spaced retrieval offers high instructional leverage without extending contact hours.",
          },
        },
      ]),
    },
  ];
}

function buildDeepDive2IdSections(): readonly SeedDeepDiveSectionDef[] {
  return [
    {
      id: SEED_IDS.deepDiveSections.dd2IdQuestion,
      sectionType: "RESEARCH_QUESTION",
      orderIndex: 1,
      title: "Mengukur Dampak Kanopi Pohon Terhadap Stres Panas",
      analysisSectionId: null,
      simpleContent: doc([
        {
          id: "dd2id-rq-s1",
          type: "heading",
          data: { level: 2, text: "Apakah peneduh pohon kota mengurangi kasus IGD akibat panas?" },
        },
        {
          id: "dd2id-rq-s2",
          type: "paragraph",
          data: {
            text: "Penelitian ini menganalisis apakah kecamatan dengan lebih banyak pepohonan mengalami kunjungan gawat darurat akibat gelombang panas yang lebih rendah.",
          },
        },
      ]),
      detailedContent: doc([
        {
          id: "dd2id-rq-d1",
          type: "paragraph",
          data: {
            text: "Kenaikan suhu malam hari di wilayah perkotaan tropis memperbesar beban stres panas pada kelompok rentan. Peneliti mengevaluasi 48 kecamatan selama musim kemarau puncak untuk mengukur hubungan tutupan kanopi terhadap kunjungan gawat darurat.",
          },
        },
      ]),
      academicContent: doc([
        {
          id: "dd2id-rq-a1",
          type: "paragraph",
          data: {
            text: "Analisis deret waktu ekologis mengevaluasi modifikasi efek suhu harian oleh densitas kanopi tingkat jalan (*street-level canopy coverage*) setelah mengontrol kepadatan penduduk dan indeks kerentanan sosial.",
          },
        },
      ]),
    },
    {
      id: SEED_IDS.deepDiveSections.dd2IdMethod,
      sectionType: "METHODOLOGY",
      orderIndex: 2,
      title: "Metodologi Spasial & Model Risiko",
      analysisSectionId: null,
      simpleContent: doc([
        {
          id: "dd2id-mt-s1",
          type: "paragraph",
          data: {
            text: "Tim menggabungkan peta satelit tutupan pohon dengan catatan kunjungan harian rumah sakit pada jam panas ekstrem.",
          },
        },
      ]),
      detailedContent: doc([
        {
          id: "dd2id-mt-d1",
          type: "list",
          data: {
            style: "unordered",
            items: [
              "Citra resolusi tinggi untuk persentase kanopi di 48 wilayah administratif.",
              "Data harian suhu maksimum dan indeks panas (*heat index*).",
              "Penyesuaian faktor sosioekonomi dan akses fasilitas kesehatan.",
            ],
          },
        },
      ]),
      academicContent: doc([
        {
          id: "dd2id-mt-a1",
          type: "math",
          data: {
            latex: "\\log(\\mathbb{E}[Y_{it}]) = \\alpha_i + \\beta_1 \\text{Canopy}_i + f(\\text{Temp}_{it}) + \\varepsilon_{it}",
            displayMode: true,
          },
        },
      ]),
    },
    {
      id: SEED_IDS.deepDiveSections.dd2IdFindings,
      sectionType: "FINDINGS",
      orderIndex: 3,
      title: "Temuan Penurunan Kunjungan Darurat",
      analysisSectionId: SEED_IDS.analysisSections.paper2Findings,
      simpleContent: doc([
        {
          id: "dd2id-fn-s1",
          type: "paragraph",
          data: {
            text: "Setiap tambahan 10% tutupan pohon berkaitan dengan penurunan kasus darurat akibat panas sebesar sekitar 14%.",
          },
        },
      ]),
      detailedContent: doc([
        {
          id: "dd2id-fn-d1",
          type: "paragraph",
          data: {
            text: "Model menunjukkan bahwa peningkatan 10 poin persentase kanopi pohon berkaitan dengan penurunan 14% kunjungan IGD akibat stres panas (`IRR = 0.86`, 95% CI `[0.79, 0.94]`).",
          },
        },
        {
          id: "dd2id-fn-d2",
          type: "citation",
          data: {
            kind: "evidence",
            paperId: SEED_IDS.papers.urbanHeatCanopy,
            evidenceCitationId: SEED_IDS.evidenceCitations.paper2HeatReduction,
            pageNumber: 4,
            quote:
              "Each 10-percentage-point increase in district tree canopy cover was associated with a 14% reduction in heat-stress emergency visits (IRR = 0.86, 95% CI [0.79, 0.94]).",
            label: "Penurunan insidensi stres panas terverifikasi",
          },
        },
      ]),
      academicContent: doc([
        {
          id: "dd2id-fn-a1",
          type: "callout",
          data: {
            variant: "warning",
            title: "Keterbatasan Observasional",
            text: "Sebagai studi ekologis observasional, hasil menunjukkan asosiasi tingkat wilayah dan bukan pembuktian kausal eksperimental pada level individu.",
          },
        },
      ]),
    },
  ];
}

function buildDeepDive2EnSections(): readonly SeedDeepDiveSectionDef[] {
  return [
    {
      id: SEED_IDS.deepDiveSections.dd2EnQuestion,
      sectionType: "RESEARCH_QUESTION",
      orderIndex: 1,
      title: "Measuring Urban Tree Canopy & Heat Risk",
      analysisSectionId: null,
      simpleContent: doc([
        {
          id: "dd2en-rq-s1",
          type: "heading",
          data: { level: 2, text: "Can neighborhood trees protect cities from heat waves?" },
        },
        {
          id: "dd2en-rq-s2",
          type: "paragraph",
          data: {
            text: "Researchers examined whether greener tropical city districts experience fewer emergency hospital visits during extreme heat.",
          },
        },
      ]),
      detailedContent: doc([
        {
          id: "dd2en-rq-d1",
          type: "paragraph",
          data: {
            text: "Across 48 tropical metropolitan sub-districts, the study tracked how street canopy density modifies heat-related emergency hospital admissions during dry-season heat peaks.",
          },
        },
      ]),
      academicContent: doc([
        {
          id: "dd2en-rq-a1",
          type: "paragraph",
          data: {
            text: "Using ecological time-series modeling across 48 administrative units, the study evaluates effect modification of ambient heat stress by neighborhood canopy coverage.",
          },
        },
      ]),
    },
    {
      id: SEED_IDS.deepDiveSections.dd2EnMethod,
      sectionType: "METHODOLOGY",
      orderIndex: 2,
      title: "Spatial Exposure & Risk Modeling",
      analysisSectionId: null,
      simpleContent: doc([
        {
          id: "dd2en-mt-s1",
          type: "paragraph",
          data: {
            text: "Satellite tree maps were matched with daily clinic records while accounting for population density.",
          },
        },
      ]),
      detailedContent: doc([
        {
          id: "dd2en-mt-d1",
          type: "list",
          data: {
            style: "unordered",
            items: [
              "High-resolution canopy classification across 48 districts.",
              "Daily heat-index exposure and lag structure.",
              "Adjustment for socioeconomic vulnerability indicators.",
            ],
          },
        },
      ]),
      academicContent: doc([
        {
          id: "dd2en-mt-a1",
          type: "math",
          data: {
            latex: "\\log(\\mathbb{E}[Y_{it}]) = \\alpha_i + \\beta_1 \\text{Canopy}_i + f(\\text{Temp}_{it}) + \\varepsilon_{it}",
            displayMode: true,
          },
        },
      ]),
    },
    {
      id: SEED_IDS.deepDiveSections.dd2EnFindings,
      sectionType: "FINDINGS",
      orderIndex: 3,
      title: "Findings: Lower Heat-Stress Visits",
      analysisSectionId: SEED_IDS.analysisSections.paper2Findings,
      simpleContent: doc([
        {
          id: "dd2en-fn-s1",
          type: "paragraph",
          data: {
            text: "Districts with 10% more tree canopy saw roughly 14% fewer heat emergency visits.",
          },
        },
      ]),
      detailedContent: doc([
        {
          id: "dd2en-fn-d1",
          type: "paragraph",
          data: {
            text: "Each 10-percentage-point gain in tree canopy corresponded to a 14% lower incidence rate of heat-stress emergency visits (`IRR = 0.86`, 95% CI `[0.79, 0.94]`).",
          },
        },
        {
          id: "dd2en-fn-d2",
          type: "citation",
          data: {
            kind: "evidence",
            paperId: SEED_IDS.papers.urbanHeatCanopy,
            evidenceCitationId: SEED_IDS.evidenceCitations.paper2HeatReduction,
            pageNumber: 4,
            label: "Verified incidence rate ratio",
          },
        },
      ]),
      academicContent: doc([
        {
          id: "dd2en-fn-a1",
          type: "callout",
          data: {
            variant: "limitation",
            title: "Ecological Inference Caution",
            text: "District-level associations remain susceptible to unmeasured micro-climate confounders and do not prove individual-level causality.",
          },
        },
      ]),
    },
  ];
}

export function buildSeedDeepDives(): readonly SeedDeepDiveDef[] {
  const dd1IdSections = buildDeepDive1IdSections();
  const dd1EnSections = buildDeepDive1EnSections();
  const dd2IdSections = buildDeepDive2IdSections();
  const dd2EnSections = buildDeepDive2EnSections();

  return [
    {
      id: SEED_IDS.deepDives.spacedRetrieval,
      paperId: SEED_IDS.papers.retrievalPractice,
      slug: "spaced-retrieval-long-term-retention",
      defaultLanguage: "id",
      status: "PUBLISHED",
      coverImage: "knowvia-media/deep-dives/spaced-retrieval-cover.webp",
      isFeatured: true,
      authorId: SEED_IDS.users.editor,
      reviewerId: SEED_IDS.users.admin,
      sourceAnalysisRunId: SEED_IDS.analysisRuns.paper1Run,
      publishedAt: new Date("2026-12-06T09:00:00.000Z"),
      translations: [
        {
          id: SEED_IDS.deepDiveTranslations.dd1Id,
          language: "id",
          title: "Mengapa Kuis Terdistribusi Mengungguli Membaca Ulang pada Retensi Sains",
          subtitle: "Bedah uji acak 12 minggu dengan 312 mahasiswa STEM",
          summary:
            "Latihan mengingat aktif secara berjarak meningkatkan skor transfer konseptual minggu ke-12 dari 66,8% menjadi 79,4% (Cohen's d = 0.62).",
          readingTime: calculateReadingTimeMinutes(dd1IdSections, { locale: "id" }),
          seoTitle: "Kuis Terdistribusi vs Membaca Ulang | Knowvia Deep Dive",
          seoDescription:
            "Analisis berlapis uji coba acak 12 minggu mengenai retrieval practice dan daya ingat konseptual.",
          sections: dd1IdSections,
        },
        {
          id: SEED_IDS.deepDiveTranslations.dd1En,
          language: "en",
          title: "Why Spaced Retrieval Practice Outperforms Re-Reading in STEM Retention",
          subtitle: "Inside a 12-week classroom randomized trial with 312 students",
          summary:
            "Distributed self-testing raised week-12 conceptual transfer scores to 79.4% compared with 66.8% for equal-time re-reading (Cohen's d = 0.62).",
          readingTime: calculateReadingTimeMinutes(dd1EnSections, { locale: "en" }),
          seoTitle: "Spaced Retrieval vs Re-Reading | Knowvia Deep Dive",
          seoDescription:
            "Layered research breakdown of a 12-week randomized classroom trial on durable STEM learning.",
          sections: dd1EnSections,
        },
      ],
    },
    {
      id: SEED_IDS.deepDives.urbanHeatCanopy,
      paperId: SEED_IDS.papers.urbanHeatCanopy,
      slug: "urban-tree-canopy-heat-mortality",
      defaultLanguage: "id",
      status: "PUBLISHED",
      coverImage: "knowvia-media/deep-dives/urban-heat-canopy-cover.webp",
      isFeatured: false,
      authorId: SEED_IDS.users.editor,
      reviewerId: SEED_IDS.users.admin,
      sourceAnalysisRunId: SEED_IDS.analysisRuns.paper2Run,
      publishedAt: new Date("2026-12-08T09:00:00.000Z"),
      translations: [
        {
          id: SEED_IDS.deepDiveTranslations.dd2Id,
          language: "id",
          title: "Tutupan Kanopi Pohon Perkotaan dan Penurunan Kunjungan Darurat Akibat Panas",
          subtitle: "Studi ekologis 48 kecamatan metropolitan tropis",
          summary:
            "Kenaikan 10% kanopi pohon berkaitan dengan penurunan 14% kunjungan IGD akibat stres panas (IRR = 0.86).",
          readingTime: calculateReadingTimeMinutes(dd2IdSections, { locale: "id" }),
          seoTitle: "Kanopi Pohon & Risiko Stres Panas | Knowvia Deep Dive",
          seoDescription:
            "Eksplorasi bukti epidemiologi lingkungan tentang peran kanopi pohon perkotaan selama gelombang panas.",
          sections: dd2IdSections,
        },
        {
          id: SEED_IDS.deepDiveTranslations.dd2En,
          language: "en",
          title: "Urban Tree Canopy Coverage and Fewer Heat-Stress Emergency Visits",
          subtitle: "Ecological evidence across 48 tropical metropolitan districts",
          summary:
            "A 10-percentage-point gain in tree canopy coverage was associated with a 14% reduction in heat-related emergency visits (IRR = 0.86).",
          readingTime: calculateReadingTimeMinutes(dd2EnSections, { locale: "en" }),
          seoTitle: "Urban Tree Canopy & Heat Visits | Knowvia Deep Dive",
          seoDescription:
            "Three-depth summary of neighborhood canopy density and tropical heat-stress hospital visits.",
          sections: dd2EnSections,
        },
      ],
    },
  ];
}
