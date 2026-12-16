import type { PublicPaperDetail } from "@/lib/research/papers/paper-read.service";
import { normalizeSeoText } from "./indexability";

/**
 * Builds optional Highwire Press (`citation_*`) metadata strictly from verified
 * non-null public scholarly fields. Never fabricates fields and never exposes
 * private `knowvia-uploads` PDFs or short-lived signed S3 URLs.
 */
export function buildHighwireCitationMeta(input: {
  paper: PublicPaperDetail;
  canonicalAbsoluteUrl: string;
}): Record<string, string | string[]> {
  const { paper, canonicalAbsoluteUrl } = input;
  const meta: Record<string, string | string[]> = {};

  const title = normalizeSeoText(paper.title);
  if (title.length > 0) {
    meta.citation_title = title;
  }

  const authorNames = paper.authors
    .map((author) => normalizeSeoText(author.name))
    .filter((name) => name.length > 0);
  if (authorNames.length > 0) {
    meta.citation_author = authorNames;
  }

  const pubDate = paper.publicationDate?.trim();
  if (pubDate) {
    meta.citation_publication_date = pubDate;
  } else if (
    typeof paper.publicationYear === "number" &&
    Number.isInteger(paper.publicationYear) &&
    paper.publicationYear > 0
  ) {
    meta.citation_publication_date = String(paper.publicationYear);
  }

  const doi = normalizeSeoText(paper.doi);
  if (doi.length > 0) {
    meta.citation_doi = doi;
  }

  const journalName = normalizeSeoText(paper.journalName);
  if (journalName.length > 0) {
    meta.citation_journal_title = journalName;
  }

  const publisher = normalizeSeoText(paper.publisher);
  if (publisher.length > 0) {
    meta.citation_publisher = publisher;
  }

  const language = normalizeSeoText(paper.language);
  if (language.length > 0) {
    meta.citation_language = language;
  }

  meta.citation_public_url = canonicalAbsoluteUrl;

  return meta;
}
