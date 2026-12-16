import type { ContentDocumentV1 } from "@/lib/content/content-blocks.schema";

export type PublicLocale = "id" | "en";
export type ReadingDepth = "simple" | "detailed" | "academic";

export interface PublicTopicSummary {
  id: string;
  slug: string;
  nameId: string;
  nameEn: string;
  descriptionId: string | null;
  descriptionEn: string | null;
  publishedDeepDiveCount: number;
}

export interface PublicReferencedPaper {
  id: string;
  title: string;
  doi: string | null;
  publicationYear: number | null;
  publisher: string | null;
  journalName: string | null;
  openAccess: boolean | null;
  landingPageUrl: string | null;
  authors: string[];
}

export interface PublicReferencedEvidence {
  id: string;
  paperId: string;
  pageNumber: number | null;
  quote: string;
  claim: string;
  verificationStatus: "VERIFIED" | "PENDING" | "UNVERIFIED" | "REJECTED";
}

export interface PublicDeepDiveSection {
  id: string;
  sectionType: string;
  orderIndex: number;
  title: string | null;
  simpleContent: ContentDocumentV1 | null;
  detailedContent: ContentDocumentV1 | null;
  academicContent: ContentDocumentV1 | null;
  contentErrors?: Partial<Record<ReadingDepth, string>>;
}

export interface PublicExploreDeepDiveCard {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  summary: string | null;
  readingTime: number;
  isFeatured: boolean;
  publishedAt: string | null;
  coverImageUrl: string | null;
  paper: {
    id: string;
    title: string;
    doi: string | null;
    publicationYear: number | null;
    journalName: string | null;
    openAccess: boolean | null;
    authors: string[];
  };
  topics: Array<{
    id: string;
    slug: string;
    nameId: string;
    nameEn: string;
  }>;
}

export interface PublicExploreData {
  locale: PublicLocale;
  topics: PublicTopicSummary[];
  deepDives: PublicExploreDeepDiveCard[];
  activeTopicSlug: string | null;
  query: string;
}

export interface PublicDeepDiveDetail {
  deepDive: {
    id: string;
    slug: string;
    defaultLanguage: PublicLocale;
    availableLanguages?: PublicLocale[];
    status: "PUBLISHED";
    isFeatured: boolean;
    publishedAt: string | null;
    coverImage: string | null;
    coverImageUrl: string | null;
    paperId: string;
  };
  translation: {
    id: string;
    language: PublicLocale;
    title: string;
    subtitle: string | null;
    summary: string | null;
    readingTime: number;
    seoTitle: string | null;
    seoDescription: string | null;
  };
  sections: PublicDeepDiveSection[];
  referencedPapers: Record<string, PublicReferencedPaper>;
  referencedEvidence: Record<string, PublicReferencedEvidence>;
  resolvedImages: Record<string, string | null>;
}
