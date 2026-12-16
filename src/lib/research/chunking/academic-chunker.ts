import { createHash } from "node:crypto";
import type {
  ExtractedPage,
  ExtractionDocumentV1,
} from "@/lib/research/extraction/extraction-limits";
import {
  CHUNK_HARD_MAX_CHARS,
  CHUNK_MIN_CHARS,
  CHUNK_OVERLAP_CHARS,
  CHUNK_TARGET_CHARS,
  CHUNKER_VERSION,
  PaperChunkMetadataV1Schema,
  clampUtf16Boundary,
  truncateSectionName,
  type OffsetPrecision,
  type PaperChunkBlockType,
  type PaperChunkMetadataV1,
  type PaperChunkSourcePageSpan,
  type PaperChunkSourceSegment,
  type SourceSegmentOrigin,
} from "./chunking-limits";

export interface MappedAtom {
  text: string;
  pageNumber: number | null;
  method: "TEXT_LAYER" | "OCR" | null;
  ocrConfidence: number | null;
  sourceCharStart: number | null;
  sourceCharEnd: number | null;
  precision: OffsetPrecision;
  origin: SourceSegmentOrigin;
  isOverlap: boolean;
}

export interface ChunkingDraftChunk {
  chunkIndex: number;
  section: string;
  headingFull: string | null;
  pageNumber: number;
  content: string;
  blockType: PaperChunkBlockType;
  metadata: PaperChunkMetadataV1;
}

export interface ChunkExtractionResult {
  chunks: ChunkingDraftChunk[];
  usablePageCount: number;
  missingPages: number[];
  strippedHeaderFooterCount: number;
  totalChunkChars: number;
}

interface RawPageLine {
  rawStart: number;
  rawEnd: number;
  rawText: string;
  trimmedStart: number;
  trimmedEnd: number;
  trimmedText: string;
}

interface TaggedPageLine {
  pageNumber: number;
  method: "TEXT_LAYER" | "OCR";
  ocrConfidence: number | null;
  start: number;
  end: number;
  text: string;
  isBreak: boolean;
}

interface StructuralBlock {
  sectionKey: string;
  headingFull: string | null;
  blockType: PaperChunkBlockType;
  atoms: MappedAtom[];
  startPage: number;
  endPage: number;
  startsWithHeading: boolean;
}

interface SentenceUnit {
  sectionKey: string;
  headingFull: string | null;
  blockType: PaperChunkBlockType;
  firstPage: number;
  lastPage: number;
  atoms: MappedAtom[];
  length: number;
}

interface PreOverlapChunk {
  sectionKey: string;
  headingFull: string | null;
  blockType: PaperChunkBlockType;
  firstPage: number;
  lastPage: number;
  bodyAtoms: MappedAtom[];
  bodySentences: MappedAtom[][];
}

const STANDALONE_PAGE_NUM_RE =
  /^(?:\d{1,4}|(?:page|hal\.?|halaman|p\.)\s*\d{1,4}(?:\s*(?:of|dari|\/)\s*\d{1,4})?)$/i;

const NUMBERED_SECTION_RE =
  /^(?:(?:\d+(?:\.\d+){0,3}\.?|[IVXLCDM]+\.)\s+\p{L}.{1,105}|BAB\s+[IVX0-9]+(?:\s*[:.-]\s*.+)?)$/u;

const CANONICAL_HEADING_RE =
  /^(?:abstract|abstrak|ringkasan|summary|keywords|kata kunci|introduction|pendahuluan|latar belakang|background|literature review|related work|tinjauan pustaka|kajian pustaka|landasan teori|methodology|methods|materials and methods|research methodology|research method|metodologi|metode penelitian|bahan dan metode|results|findings|results and discussion|hasil|temuan|hasil dan pembahasan|discussion|pembahasan|diskusi|conclusion|conclusions|kesimpulan|simpulan|kesimpulan dan saran|limitations|keterbatasan|keterbatasan penelitian|acknowledg(?:e)?ments|ucapan terima kasih|references|bibliography|works cited|daftar pustaka|referensi|kepustakaan|appendix|appendices|lampiran|suplemen)(?:\s*[:])?$/i;

const REFERENCES_HEADING_RE =
  /^(?:(?:\d+(?:\.\d+)*\.?\s+|[IVXLCDM]+\.\s+)?(?:references|bibliography|works cited|daftar pustaka|referensi|kepustakaan))(?:\s*[:])?$/i;

const APPENDIX_HEADING_RE =
  /^(?:(?:\d+(?:\.\d+)*\.?\s+|[IVXLCDM]+\.\s+)?(?:appendix|appendices|lampiran|suplemen)(?:\s+[A-Z0-9]+)?)(?:\s*[:.-].*)?$/i;

const FOOTNOTE_LINE_RE =
  /^(?:\[\d+\]\s+\S|\d{1,2}\s+(?:Lihat|See|Sumber|Source|Note|Catatan)\b)/i;

const REFERENCE_ENTRY_START_RE = /^(?:\[\d+\]\s+|\d{1,3}\.\s+\p{L})/u;

const TITLE_OR_LABEL_ABBREV_END_RE =
  /\b(?:dr|prof|mr|mrs|ms|no|vol|fig|figs|tab|eq|hlm|hal|pp|p|sec|ch|ref|approx|dept|univ|inc|ltd)\.$/i;

const LOWER_CONTINUATION_ABBREV_END_RE =
  /\b(?:et\s+al|dkk|vs|e\.g|i\.e|etc|cf)\.$/i;

const PERSON_INITIAL_END_RE = /(?:^|\s)[A-Z]\.$/;

function makeSyntheticSeparator(
  text: string,
  isOverlap: boolean = false,
): MappedAtom {
  return {
    text,
    pageNumber: null,
    method: null,
    ocrConfidence: null,
    sourceCharStart: null,
    sourceCharEnd: null,
    precision: "UNAVAILABLE",
    origin: "SYNTHETIC_SEPARATOR",
    isOverlap,
  };
}

function indexRawLines(pageText: string): RawPageLine[] {
  const lines: RawPageLine[] = [];
  let lineStart = 0;

  for (let i = 0; i <= pageText.length; i += 1) {
    if (i === pageText.length || pageText.charCodeAt(i) === 10 /* \n */) {
      let rawEnd = i;
      if (rawEnd > lineStart && pageText.charCodeAt(rawEnd - 1) === 13 /* \r */) {
        rawEnd -= 1;
      }
      const rawText = pageText.slice(lineStart, rawEnd);
      const leadingMatch = /^[ \t]*/.exec(rawText);
      const trailingMatch = /[ \t]*$/.exec(rawText);
      const leadingLen = leadingMatch ? leadingMatch[0].length : 0;
      const trailingLen = trailingMatch ? trailingMatch[0].length : 0;
      const trimmedStart = Math.min(rawEnd, lineStart + leadingLen);
      const trimmedEnd = Math.max(trimmedStart, rawEnd - trailingLen);
      const trimmedText = pageText.slice(trimmedStart, trimmedEnd);

      lines.push({
        rawStart: lineStart,
        rawEnd,
        rawText,
        trimmedStart,
        trimmedEnd,
        trimmedText,
      });

      lineStart = i + 1;
    }
  }

  return lines;
}

function normalizeHeaderFooterFingerprint(line: string): string {
  return line
    .trim()
    .toLowerCase()
    .replace(/\d+/g, "#")
    .replace(/[ \t]+/g, " ");
}

function detectRepeatingHeaderFooterLines(
  pages: Array<{ pageNumber: number; lines: RawPageLine[] }>,
): { topFingerprints: Set<string>; bottomFingerprints: Set<string> } {
  const topCounts = new Map<string, number>();
  const bottomCounts = new Map<string, number>();

  for (const page of pages) {
    const nonEmpty = page.lines.filter((l) => l.trimmedText.length > 0);
    if (nonEmpty.length === 0) {
      continue;
    }
    const first = nonEmpty[0]!;
    if (first.trimmedText.length <= 120 && !STANDALONE_PAGE_NUM_RE.test(first.trimmedText)) {
      const fp = normalizeHeaderFooterFingerprint(first.trimmedText);
      topCounts.set(fp, (topCounts.get(fp) ?? 0) + 1);
    }

    if (nonEmpty.length > 1) {
      const last = nonEmpty[nonEmpty.length - 1]!;
      if (
        last.trimmedText.length <= 120 &&
        !STANDALONE_PAGE_NUM_RE.test(last.trimmedText)
      ) {
        const fp = normalizeHeaderFooterFingerprint(last.trimmedText);
        bottomCounts.set(fp, (bottomCounts.get(fp) ?? 0) + 1);
      }
    }
  }

  const threshold = Math.max(3, Math.ceil(pages.length * 0.35));
  const topFingerprints = new Set<string>();
  const bottomFingerprints = new Set<string>();

  if (pages.length >= 3) {
    for (const [fp, count] of topCounts.entries()) {
      if (count >= threshold) {
        topFingerprints.add(fp);
      }
    }
    for (const [fp, count] of bottomCounts.entries()) {
      if (count >= threshold) {
        bottomFingerprints.add(fp);
      }
    }
  }

  return { topFingerprints, bottomFingerprints };
}

function tokenizeLineWithExactSpaces(
  pageNumber: number,
  method: "TEXT_LAYER" | "OCR",
  ocrConfidence: number | null,
  lineStart: number,
  lineEnd: number,
  lineText: string,
): MappedAtom[] {
  const atoms: MappedAtom[] = [];
  const multiWsRe = /[ \t]{2,}/g;
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = multiWsRe.exec(lineText)) !== null) {
    if (match.index > cursor) {
      atoms.push({
        text: lineText.slice(cursor, match.index),
        pageNumber,
        method,
        ocrConfidence,
        sourceCharStart: lineStart + cursor,
        sourceCharEnd: lineStart + match.index,
        precision: "EXACT",
        origin: "VERBATIM",
        isOverlap: false,
      });
    }
    const wsEnd = match.index + match[0].length;
    atoms.push({
      text: " ",
      pageNumber,
      method,
      ocrConfidence,
      sourceCharStart: lineStart + match.index,
      sourceCharEnd: lineStart + wsEnd,
      precision: "APPROXIMATE",
      origin: "NORMALIZED",
      isOverlap: false,
    });
    cursor = wsEnd;
  }

  if (cursor < lineText.length) {
    atoms.push({
      text: lineText.slice(cursor),
      pageNumber,
      method,
      ocrConfidence,
      sourceCharStart: lineStart + cursor,
      sourceCharEnd: lineEnd,
      precision: "EXACT",
      origin: "VERBATIM",
      isOverlap: false,
    });
  }

  return atoms;
}

function isHeadingCandidate(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 2 || trimmed.length > 120) {
    return false;
  }
  if (STANDALONE_PAGE_NUM_RE.test(trimmed)) {
    return false;
  }
  if (CANONICAL_HEADING_RE.test(trimmed)) {
    return true;
  }
  if (NUMBERED_SECTION_RE.test(trimmed)) {
    return !/[;!?]$/.test(trimmed);
  }
  // All-caps short academic section header (e.g., "METODE PENELITIAN", "HASIL DAN PEMBAHASAN")
  if (
    trimmed.length >= 4 &&
    trimmed.length <= 70 &&
    /^[\p{Lu}\s0-9:.\-&/]+$/u.test(trimmed) &&
    /[\p{Lu}]{3,}/u.test(trimmed) &&
    !/[.;!?]$/.test(trimmed)
  ) {
    return true;
  }
  return false;
}

function classifyLinesBlockType(
  lines: readonly TaggedPageLine[],
  inReferences: boolean,
  inAppendix: boolean,
): PaperChunkBlockType {
  if (inReferences) {
    return "REFERENCES";
  }
  if (inAppendix) {
    return "APPENDIX";
  }
  if (lines.length === 1 && FOOTNOTE_LINE_RE.test(lines[0]!.text)) {
    return "FOOTNOTE_LIKE";
  }
  if (lines.every((l) => FOOTNOTE_LINE_RE.test(l.text))) {
    return "FOOTNOTE_LIKE";
  }

  const combined = lines.map((l) => l.text).join("\n");
  const equationSymbols = (combined.match(/[=∑∫±≤≥≠≈√αβγδμσλπ^_]/g) ?? [])
    .length;
  const nonWsLen = combined.replace(/\s+/g, "").length;
  if (
    nonWsLen > 0 &&
    nonWsLen <= 450 &&
    equationSymbols >= 3 &&
    equationSymbols / nonWsLen >= 0.06
  ) {
    return "EQUATION_HEAVY";
  }

  // Table-like block heuristic: >=2 lines with pipe/tab delimiters or high numeric cell ratio
  if (lines.length >= 2) {
    const delimitedLines = lines.filter(
      (l) => /\|/.test(l.text) || /\t/.test(l.text),
    ).length;
    if (delimitedLines >= 2) {
      return "TABLE_LIKE";
    }
  }

  return "PROSE";
}

function canDehyphenateLines(prevText: string, nextText: string): {
  wordA: string;
  prefixLenInPrev: number;
  wordB: string;
  remainderInNextIndex: number;
} | null {
  const prevMatch = /([\p{Ll}]{2,})-$/u.exec(prevText);
  if (!prevMatch) {
    return null;
  }
  const nextMatch = /^([\p{Ll}]{2,})/u.exec(nextText);
  if (!nextMatch) {
    return null;
  }
  const wordA = prevMatch[1]!;
  const wordB = nextMatch[1]!;
  return {
    wordA,
    prefixLenInPrev: prevText.length - prevMatch[0].length,
    wordB,
    remainderInNextIndex: wordB.length,
  };
}

function joinWrappedLinesIntoAtoms(
  lines: readonly TaggedPageLine[],
  preserveNewlines: boolean,
): MappedAtom[] {
  const atoms: MappedAtom[] = [];
  if (lines.length === 0) {
    return atoms;
  }

  const pendingLine = lines.map((l) => ({ ...l }));

  for (let i = 0; i < pendingLine.length; i += 1) {
    const cur = pendingLine[i]!;
    const next = i + 1 < pendingLine.length ? pendingLine[i + 1]! : null;

    if (!preserveNewlines && next && cur.pageNumber === next.pageNumber) {
      const dehyph = canDehyphenateLines(cur.text, next.text);
      if (dehyph) {
        if (dehyph.prefixLenInPrev > 0) {
          atoms.push(
            ...tokenizeLineWithExactSpaces(
              cur.pageNumber,
              cur.method,
              cur.ocrConfidence,
              cur.start,
              cur.start + dehyph.prefixLenInPrev,
              cur.text.slice(0, dehyph.prefixLenInPrev),
            ),
          );
        }

        const mergedWordStart = cur.start + dehyph.prefixLenInPrev;
        const mergedWordEnd = next.start + dehyph.remainderInNextIndex;

        atoms.push({
          text: dehyph.wordA + dehyph.wordB,
          pageNumber: cur.pageNumber,
          method: cur.method,
          ocrConfidence: cur.ocrConfidence,
          sourceCharStart: mergedWordStart,
          sourceCharEnd: mergedWordEnd,
          precision: "APPROXIMATE",
          origin: "DEHYPHENATED",
          isOverlap: false,
        });

        // Advance next line past consumed `wordB`
        const rest = next.text.slice(dehyph.remainderInNextIndex);
        const leadingSpace = /^[ \t]*/.exec(rest)?.[0].length ?? 0;
        const trimmedRest = rest.slice(leadingSpace);
        if (trimmedRest.length > 0) {
          atoms.push(makeSyntheticSeparator(" "));
          next.start =
            next.start + dehyph.remainderInNextIndex + leadingSpace;
          next.text = trimmedRest;
        } else {
          // Next line completely consumed; skip it and add separator before i+2 if needed
          i += 1;
          if (i + 1 < pendingLine.length) {
            atoms.push(makeSyntheticSeparator(" "));
          }
        }
        continue;
      }
    }

    if (cur.text.length > 0) {
      atoms.push(
        ...tokenizeLineWithExactSpaces(
          cur.pageNumber,
          cur.method,
          cur.ocrConfidence,
          cur.start,
          cur.end,
          cur.text,
        ),
      );
    }

    if (next) {
      atoms.push(makeSyntheticSeparator(preserveNewlines ? "\n" : " "));
    }
  }

  return atoms;
}

function getAtomsTextLength(atoms: readonly MappedAtom[]): number {
  let len = 0;
  for (const atom of atoms) {
    len += atom.text.length;
  }
  return len;
}

function trimSyntheticSeparators(atoms: readonly MappedAtom[]): MappedAtom[] {
  let start = 0;
  let end = atoms.length;
  while (
    start < end &&
    atoms[start]!.origin === "SYNTHETIC_SEPARATOR" &&
    atoms[start]!.text.trim().length === 0
  ) {
    start += 1;
  }
  while (
    end > start &&
    atoms[end - 1]!.origin === "SYNTHETIC_SEPARATOR" &&
    atoms[end - 1]!.text.trim().length === 0
  ) {
    end -= 1;
  }
  return atoms.slice(start, end);
}

/**
 * Slices an array of `MappedAtom` cleanly across UTF-16 code unit boundaries
 * `[sliceStart, sliceEnd)` while preserving exact source offsets on `VERBATIM` slices
 * and conservatively retaining `APPROXIMATE` / `UNAVAILABLE` flags on modified spans.
 */
export function sliceAtoms(
  atoms: readonly MappedAtom[],
  rawSliceStart: number,
  rawSliceEnd: number,
): MappedAtom[] {
  const fullText = atoms.map((a) => a.text).join("");
  const sliceStart = clampUtf16Boundary(fullText, Math.max(0, rawSliceStart));
  const sliceEnd = clampUtf16Boundary(
    fullText,
    Math.min(fullText.length, rawSliceEnd),
  );
  if (sliceEnd <= sliceStart) {
    return [];
  }

  const out: MappedAtom[] = [];
  let cursor = 0;

  for (const atom of atoms) {
    const atomStart = cursor;
    const atomEnd = cursor + atom.text.length;
    cursor = atomEnd;

    if (atomEnd <= sliceStart || atomStart >= sliceEnd) {
      continue;
    }

    const lo = Math.max(0, sliceStart - atomStart);
    const hi = Math.min(atom.text.length, sliceEnd - atomStart);
    const subText = atom.text.slice(lo, hi);
    if (subText.length === 0) {
      continue;
    }

    if (lo === 0 && hi === atom.text.length) {
      out.push({ ...atom });
      continue;
    }

    if (
      atom.precision === "EXACT" &&
      atom.sourceCharStart !== null &&
      atom.sourceCharEnd !== null
    ) {
      out.push({
        ...atom,
        text: subText,
        sourceCharStart: atom.sourceCharStart + lo,
        sourceCharEnd: atom.sourceCharStart + hi,
        precision: "EXACT",
      });
    } else if (atom.precision === "APPROXIMATE") {
      out.push({
        ...atom,
        text: subText,
        precision: "APPROXIMATE",
      });
    } else {
      out.push({
        ...atom,
        text: subText,
        sourceCharStart: null,
        sourceCharEnd: null,
        precision: "UNAVAILABLE",
      });
    }
  }

  return trimSyntheticSeparators(out);
}

function splitParagraphIntoSentenceRanges(
  text: string,
  languageHint: "id" | "en",
): Array<{ start: number; end: number }> {
  if (text.length === 0) {
    return [];
  }

  const segmenter = new Intl.Segmenter(languageHint, { granularity: "sentence" });
  const rawSegments: Array<{ start: number; end: number; segment: string }> = [];

  for (const part of segmenter.segment(text)) {
    const start = part.index;
    const end = part.index + part.segment.length;
    rawSegments.push({ start, end, segment: part.segment });
  }

  if (rawSegments.length === 0) {
    return [{ start: 0, end: text.length }];
  }

  // Merge segments split falsely on academic abbreviations or decimals (e.g. "et al.", "dkk.", "Fig. 2")
  const merged: Array<{ start: number; end: number }> = [];
  for (let i = 0; i < rawSegments.length; i += 1) {
    const seg = rawSegments[i]!;
    if (merged.length === 0) {
      merged.push({ start: seg.start, end: seg.end });
      continue;
    }

    const prev = merged[merged.length - 1]!;
    const prevTrimmed = text.slice(prev.start, prev.end).trimEnd();
    const curTrimmedStart = text.slice(seg.start, seg.end).trimStart();

    const endsWithTitleOrLabel = TITLE_OR_LABEL_ABBREV_END_RE.test(prevTrimmed);
    const endsWithLowerContAbbrev =
      LOWER_CONTINUATION_ABBREV_END_RE.test(prevTrimmed) &&
      /^[\p{Ll}0-9(,;:\[\])]/u.test(curTrimmedStart);
    const endsWithPersonInitial =
      PERSON_INITIAL_END_RE.test(prevTrimmed) &&
      !/\b(?:Appendix|Table|Figure|Section|BAB|Lampiran)\s+[A-Z]\.$/i.test(
        prevTrimmed,
      ) &&
      /^(?:\p{Lu}\p{Ll}+|[A-Z]\.)/u.test(curTrimmedStart);
    const endsWithDecimalDot =
      /\d\.$/.test(prevTrimmed) && /^\d/.test(curTrimmedStart);

    if (
      endsWithTitleOrLabel ||
      endsWithLowerContAbbrev ||
      endsWithPersonInitial ||
      endsWithDecimalDot
    ) {
      prev.end = seg.end;
    } else {
      merged.push({ start: seg.start, end: seg.end });
    }
  }

  return merged
    .map((r) => {
      const sub = text.slice(r.start, r.end);
      const lead = /^\s*/.exec(sub)?.[0].length ?? 0;
      const trail = /\s*$/.exec(sub)?.[0].length ?? 0;
      const start = Math.min(r.end, r.start + lead);
      const end = Math.max(start, r.end - trail);
      return { start, end };
    })
    .filter((r) => r.end > r.start);
}

function splitOversizedSentenceAtoms(
  atoms: readonly MappedAtom[],
  maxChars: number,
): MappedAtom[][] {
  const fullText = atoms.map((a) => a.text).join("");
  if (fullText.length <= maxChars) {
    return [trimSyntheticSeparators(atoms)];
  }

  const pieces: MappedAtom[][] = [];
  let cursor = 0;

  while (cursor < fullText.length) {
    while (cursor < fullText.length && /\s/.test(fullText[cursor]!)) {
      cursor += 1;
    }
    if (cursor >= fullText.length) {
      break;
    }

    if (fullText.length - cursor <= maxChars) {
      const tail = sliceAtoms(atoms, cursor, fullText.length);
      if (tail.length > 0) {
        pieces.push(tail);
      }
      break;
    }

    const windowEnd = clampUtf16Boundary(fullText, cursor + maxChars);
    const windowText = fullText.slice(cursor, windowEnd);

    // Prefer semicolon, comma, then whitespace break inside latter half of window
    let cutOffset = -1;
    for (const sep of ["; ", ", ", " "]) {
      const idx = windowText.lastIndexOf(sep);
      if (idx >= Math.floor(maxChars * 0.45)) {
        cutOffset = idx + (sep === " " ? 0 : 1);
        break;
      }
    }

    if (cutOffset <= 0) {
      cutOffset = windowEnd - cursor;
    }

    const sliceEnd = clampUtf16Boundary(fullText, cursor + cutOffset);
    const sub = sliceAtoms(atoms, cursor, sliceEnd);
    if (sub.length > 0) {
      pieces.push(sub);
    }
    cursor = sliceEnd;
  }

  return pieces;
}

function extractOverlapPrefixAtoms(
  prevBodySentences: readonly MappedAtom[][],
  maxOverlapChars: number,
): MappedAtom[] {
  if (prevBodySentences.length === 0 || maxOverlapChars <= 0) {
    return [];
  }

  const chosen: MappedAtom[][] = [];
  let totalLen = 0;

  for (let i = prevBodySentences.length - 1; i >= 0; i -= 1) {
    const sent = prevBodySentences[i]!;
    const sentLen = getAtomsTextLength(sent);
    const addedSep = chosen.length > 0 ? 1 : 0;
    if (totalLen + addedSep + sentLen <= maxOverlapChars) {
      chosen.unshift(sent);
      totalLen += addedSep + sentLen;
    } else if (chosen.length === 0) {
      // Single sentence exceeds maxOverlapChars: take trailing word-aligned slice <= maxOverlapChars
      const sentText = sent.map((a) => a.text).join("");
      let startIdx = Math.max(0, sentText.length - maxOverlapChars);
      const nextSpace = sentText.indexOf(" ", startIdx);
      if (nextSpace !== -1 && sentText.length - (nextSpace + 1) >= 40) {
        startIdx = nextSpace + 1;
      }
      startIdx = clampUtf16Boundary(sentText, startIdx);
      const slicedTail = sliceAtoms(sent, startIdx, sentText.length);
      if (slicedTail.length > 0) {
        chosen.unshift(slicedTail);
      }
      break;
    } else {
      break;
    }
  }

  const flattened: MappedAtom[] = [];
  for (let i = 0; i < chosen.length; i += 1) {
    if (i > 0) {
      flattened.push(makeSyntheticSeparator(" ", true));
    }
    for (const atom of chosen[i]!) {
      flattened.push({ ...atom, isOverlap: true });
    }
  }
  return trimSyntheticSeparators(flattened);
}

function serializeChunkAtoms(chunkAtoms: readonly MappedAtom[]): {
  content: string;
  sourceSegments: PaperChunkSourceSegment[];
  sourcePages: PaperChunkSourcePageSpan[];
  startPage: number;
  endPage: number;
  overlapCharCount: number;
  bodyCharStart: number;
} {
  // Coalesce ONLY strictly adjacent EXACT atoms on the same page with identical origin/overlap & contiguous offsets
  const coalesced: MappedAtom[] = [];
  for (const atom of chunkAtoms) {
    if (atom.text.length === 0) {
      continue;
    }
    const prev = coalesced[coalesced.length - 1];
    if (
      prev &&
      prev.precision === "EXACT" &&
      atom.precision === "EXACT" &&
      prev.pageNumber !== null &&
      prev.pageNumber === atom.pageNumber &&
      prev.isOverlap === atom.isOverlap &&
      prev.origin === atom.origin &&
      prev.sourceCharEnd !== null &&
      atom.sourceCharStart !== null &&
      prev.sourceCharEnd === atom.sourceCharStart
    ) {
      prev.text += atom.text;
      prev.sourceCharEnd = atom.sourceCharEnd;
    } else {
      coalesced.push({ ...atom });
    }
  }

  let content = "";
  const sourceSegments: PaperChunkSourceSegment[] = [];
  const pageBuckets = new Map<
    number,
    {
      pageNumber: number;
      method: "TEXT_LAYER" | "OCR";
      ocrConfidence: number | null;
      chunkCharStart: number;
      chunkCharEnd: number;
      sourceCharStart: number | null;
      sourceCharEnd: number | null;
      allExact: boolean;
      hasAnySourceOffset: boolean;
      includesOverlap: boolean;
      prevSourceEnd: number | null;
      contiguousExact: boolean;
    }
  >();

  let bodyCharStart: number | null = null;

  for (const atom of coalesced) {
    const start = content.length;
    content += atom.text;
    const end = content.length;

    if (!atom.isOverlap && bodyCharStart === null) {
      bodyCharStart = start;
    }

    sourceSegments.push({
      chunkCharStart: start,
      chunkCharEnd: end,
      pageNumber: atom.pageNumber,
      sourceCharStart: atom.sourceCharStart,
      sourceCharEnd: atom.sourceCharEnd,
      precision: atom.precision,
      origin: atom.origin,
      isOverlap: atom.isOverlap,
    });

    if (atom.pageNumber !== null && atom.method !== null) {
      const existing = pageBuckets.get(atom.pageNumber);
      if (!existing) {
        pageBuckets.set(atom.pageNumber, {
          pageNumber: atom.pageNumber,
          method: atom.method,
          ocrConfidence: atom.ocrConfidence,
          chunkCharStart: start,
          chunkCharEnd: end,
          sourceCharStart: atom.sourceCharStart,
          sourceCharEnd: atom.sourceCharEnd,
          allExact: atom.precision === "EXACT",
          hasAnySourceOffset:
            atom.sourceCharStart !== null && atom.sourceCharEnd !== null,
          includesOverlap: atom.isOverlap,
          prevSourceEnd: atom.sourceCharEnd,
          contiguousExact: atom.precision === "EXACT",
        });
      } else {
        existing.chunkCharEnd = end;
        existing.includesOverlap = existing.includesOverlap || atom.isOverlap;
        if (atom.sourceCharStart !== null && atom.sourceCharEnd !== null) {
          existing.hasAnySourceOffset = true;
          existing.sourceCharStart =
            existing.sourceCharStart === null
              ? atom.sourceCharStart
              : Math.min(existing.sourceCharStart, atom.sourceCharStart);
          existing.sourceCharEnd =
            existing.sourceCharEnd === null
              ? atom.sourceCharEnd
              : Math.max(existing.sourceCharEnd, atom.sourceCharEnd);
        }
        if (atom.precision !== "EXACT") {
          existing.allExact = false;
          existing.contiguousExact = false;
        } else if (
          existing.prevSourceEnd !== null &&
          atom.sourceCharStart !== existing.prevSourceEnd
        ) {
          existing.contiguousExact = false;
        }
        existing.prevSourceEnd = atom.sourceCharEnd;
      }
    }
  }

  const orderedPages = Array.from(pageBuckets.values()).sort(
    (a, b) => a.pageNumber - b.pageNumber,
  );
  const sourcePages: PaperChunkSourcePageSpan[] = orderedPages.map((b) => ({
    pageNumber: b.pageNumber,
    method: b.method,
    ocrConfidence: b.ocrConfidence,
    chunkCharStart: b.chunkCharStart,
    chunkCharEnd: b.chunkCharEnd,
    sourceCharStart: b.sourceCharStart,
    sourceCharEnd: b.sourceCharEnd,
    precision: b.contiguousExact && b.allExact
      ? "EXACT"
      : b.hasAnySourceOffset
        ? "APPROXIMATE"
        : "UNAVAILABLE",
    includesOverlap: b.includesOverlap,
  }));

  const startPage = sourcePages[0]!.pageNumber;
  const endPage = sourcePages[sourcePages.length - 1]!.pageNumber;
  const resolvedBodyStart = bodyCharStart ?? content.length;

  return {
    content,
    sourceSegments,
    sourcePages,
    startPage,
    endPage,
    overlapCharCount: resolvedBodyStart,
    bodyCharStart: resolvedBodyStart,
  };
}

function estimateTokens(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(Math.max(words * 1.3, text.length / 4)));
}

function detectLanguageHint(pages: readonly ExtractedPage[]): "id" | "en" {
  const sample = pages
    .slice(0, 3)
    .map((p) => p.text.slice(0, 600).toLowerCase())
    .join(" ");
  const idHits = (
    sample.match(/\b(?:yang|dan|penelitian|dengan|untuk|pada|dari|metode|hasil|kesimpulan)\b/g) ??
    []
  ).length;
  const enHits = (
    sample.match(/\b(?:the|and|research|with|for|from|methods|results|conclusion|study)\b/g) ??
    []
  ).length;
  return idHits > enHits ? "id" : "en";
}

export function chunkExtractionDocument(
  doc: ExtractionDocumentV1,
  options: {
    chunkGenerationId: string;
    extractionArtifactKey: string;
    extractionStatusAtChunking: "COMPLETED" | "PARTIAL";
    createdAt?: string;
  },
): ChunkExtractionResult {
  const createdAtIso = options.createdAt ?? new Date().toISOString();
  const sortedPages = [...doc.pages].sort((a, b) => a.pageNumber - b.pageNumber);

  const missingPages: number[] = [];
  const usablePages: ExtractedPage[] = [];
  for (const page of sortedPages) {
    if (
      (page.method === "TEXT_LAYER" || page.method === "OCR") &&
      page.alnumCount > 0 &&
      page.text.trim().length > 0
    ) {
      usablePages.push(page);
    } else {
      missingPages.push(page.pageNumber);
    }
  }

  if (usablePages.length === 0) {
    return {
      chunks: [],
      usablePageCount: 0,
      missingPages,
      strippedHeaderFooterCount: 0,
      totalChunkChars: 0,
    };
  }

  const languageHint = detectLanguageHint(usablePages);
  const indexedPages = usablePages.map((p) => ({
    page: p,
    lines: indexRawLines(p.text),
  }));

  const { topFingerprints, bottomFingerprints } = detectRepeatingHeaderFooterLines(
    indexedPages.map((item) => ({
      pageNumber: item.page.pageNumber,
      lines: item.lines,
    })),
  );

  // Build tagged line stream per usable page while keeping exact original UTF-16 offsets
  let strippedHeaderFooterCount = 0;
  const pageBlocksList: Array<{ pageNumber: number; blocks: StructuralBlock[] }> = [];

  let currentHeading: string | null = null;
  let currentSectionKey = "SECTION:Document";
  let inReferences = false;
  let inAppendix = false;

  for (const { page, lines } of indexedPages) {
    const nonEmptyIndices: number[] = [];
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i]!.trimmedText.length > 0) {
        nonEmptyIndices.push(i);
      }
    }

    const firstNonEmptyIdx = nonEmptyIndices[0] ?? -1;
    const lastNonEmptyIdx =
      nonEmptyIndices.length > 1 ? nonEmptyIndices[nonEmptyIndices.length - 1]! : -1;

    const taggedLines: TaggedPageLine[] = [];
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]!;
      if (line.trimmedText.length === 0) {
        taggedLines.push({
          pageNumber: page.pageNumber,
          method: page.method as "TEXT_LAYER" | "OCR",
          ocrConfidence: page.ocrConfidence,
          start: line.trimmedStart,
          end: line.trimmedEnd,
          text: "",
          isBreak: true,
        });
        continue;
      }

      if (STANDALONE_PAGE_NUM_RE.test(line.trimmedText)) {
        strippedHeaderFooterCount += 1;
        continue;
      }

      const fp = normalizeHeaderFooterFingerprint(line.trimmedText);
      if (
        (i === firstNonEmptyIdx && topFingerprints.has(fp)) ||
        (i === lastNonEmptyIdx && bottomFingerprints.has(fp))
      ) {
        strippedHeaderFooterCount += 1;
        continue;
      }

      taggedLines.push({
        pageNumber: page.pageNumber,
        method: page.method as "TEXT_LAYER" | "OCR",
        ocrConfidence: page.ocrConfidence,
        start: line.trimmedStart,
        end: line.trimmedEnd,
        text: line.trimmedText,
        isBreak: false,
      });
    }

    // Group taggedLines into structural blocks within the page
    const rawLineGroups: Array<{
      lines: TaggedPageLine[];
      startsWithHeading: boolean;
      headingFull: string | null;
      sectionKey: string;
      blockType: PaperChunkBlockType;
    }> = [];

    let buffer: TaggedPageLine[] = [];
    let bufferStartsWithHeading = false;

    const flushBuffer = () => {
      if (buffer.length === 0) {
        return;
      }
      const blockType = classifyLinesBlockType(buffer, inReferences, inAppendix);
      rawLineGroups.push({
        lines: buffer,
        startsWithHeading: bufferStartsWithHeading,
        headingFull: currentHeading,
        sectionKey: currentSectionKey,
        blockType,
      });
      buffer = [];
      bufferStartsWithHeading = false;
    };

    for (const tl of taggedLines) {
      if (tl.isBreak) {
        flushBuffer();
        continue;
      }

      // Check reference item boundary inside REFERENCES
      if (inReferences && buffer.length > 0 && REFERENCE_ENTRY_START_RE.test(tl.text)) {
        flushBuffer();
      }

      if (!inReferences && isHeadingCandidate(tl.text)) {
        flushBuffer();
        if (REFERENCES_HEADING_RE.test(tl.text)) {
          inReferences = true;
          inAppendix = false;
        } else if (APPENDIX_HEADING_RE.test(tl.text)) {
          inAppendix = true;
          inReferences = false;
        } else {
          inReferences = false;
        }
        currentHeading = tl.text.trim().slice(0, 300);
        currentSectionKey = `SECTION:${truncateSectionName(currentHeading)}`;
        buffer = [tl];
        bufferStartsWithHeading = true;
        flushBuffer();
        continue;
      }

      // Check if an appendix/other major heading ends references mode
      if (inReferences && APPENDIX_HEADING_RE.test(tl.text)) {
        flushBuffer();
        inReferences = false;
        inAppendix = true;
        currentHeading = tl.text.trim().slice(0, 300);
        currentSectionKey = `SECTION:${truncateSectionName(currentHeading)}`;
        buffer = [tl];
        bufferStartsWithHeading = true;
        flushBuffer();
        continue;
      }

      buffer.push(tl);
    }
    flushBuffer();

    // Check cross-page hyphenation / paragraph merging cleanly before line->atom conversion
    const blocks: StructuralBlock[] = rawLineGroups.map((g) => {
      const preserveNewlines =
        g.blockType === "TABLE_LIKE" ||
        g.blockType === "EQUATION_HEAVY" ||
        g.blockType === "REFERENCES";
      const atoms = joinWrappedLinesIntoAtoms(g.lines, preserveNewlines);
      return {
        sectionKey: g.sectionKey,
        headingFull: g.headingFull,
        blockType: g.blockType,
        atoms,
        startPage: page.pageNumber,
        endPage: page.pageNumber,
        startsWithHeading: g.startsWithHeading,
      };
    });

    pageBlocksList.push({
      pageNumber: page.pageNumber,
      blocks: blocks.filter((b) => b.atoms.length > 0),
    });
  }

  // Merge cross-page paragraphs ONLY across strictly consecutive usable pages (P and P+1)
  const flatBlocks: StructuralBlock[] = [];
  for (let pIdx = 0; pIdx < pageBlocksList.length; pIdx += 1) {
    const pageGroup = pageBlocksList[pIdx]!;
    for (const block of pageGroup.blocks) {
      const prev = flatBlocks[flatBlocks.length - 1];
      if (
        prev &&
        !block.startsWithHeading &&
        block.startPage === prev.endPage + 1 &&
        prev.blockType === "PROSE" &&
        block.blockType === "PROSE" &&
        prev.sectionKey === block.sectionKey
      ) {
        const prevText = prev.atoms.map((a) => a.text).join("").trimEnd();
        const nextText = block.atoms.map((a) => a.text).join("").trimStart();
        const prevEndsTerminal = /[.!?:"”)\]]$/.test(prevText);

        if (!prevEndsTerminal && nextText.length > 0) {
          // Handle cross-page word hyphenation without inventing fake source offset across pages
          const lastPrevAtom = prev.atoms[prev.atoms.length - 1];
          const firstNextAtom = block.atoms[0];
          const crossDehyphen =
            lastPrevAtom &&
            firstNextAtom &&
            lastPrevAtom.origin === "VERBATIM" &&
            firstNextAtom.origin === "VERBATIM"
              ? canDehyphenateLines(lastPrevAtom.text, firstNextAtom.text)
              : null;

          if (crossDehyphen && lastPrevAtom && firstNextAtom) {
            const leftAtoms = prev.atoms.slice(0, -1);
            if (crossDehyphen.prefixLenInPrev > 0 && lastPrevAtom.sourceCharStart !== null) {
              leftAtoms.push({
                ...lastPrevAtom,
                text: lastPrevAtom.text.slice(0, crossDehyphen.prefixLenInPrev),
                sourceCharEnd:
                  lastPrevAtom.sourceCharStart + crossDehyphen.prefixLenInPrev,
              });
            }

            leftAtoms.push({
              text: crossDehyphen.wordA + crossDehyphen.wordB,
              pageNumber: lastPrevAtom.pageNumber,
              method: lastPrevAtom.method,
              ocrConfidence: lastPrevAtom.ocrConfidence,
              sourceCharStart:
                lastPrevAtom.sourceCharStart !== null
                  ? lastPrevAtom.sourceCharStart + crossDehyphen.prefixLenInPrev
                  : null,
              sourceCharEnd: lastPrevAtom.sourceCharEnd,
              precision: "APPROXIMATE",
              origin: "DEHYPHENATED",
              isOverlap: false,
            });

            const rightAtoms = [...block.atoms];
            const firstRest = firstNextAtom.text.slice(
              crossDehyphen.remainderInNextIndex,
            );
            const firstRestLead = /^[ \t]*/.exec(firstRest)?.[0].length ?? 0;
            const trimmedFirstRest = firstRest.slice(firstRestLead);
            if (trimmedFirstRest.length > 0 && firstNextAtom.sourceCharStart !== null) {
              rightAtoms[0] = {
                ...firstNextAtom,
                text: trimmedFirstRest,
                sourceCharStart:
                  firstNextAtom.sourceCharStart +
                  crossDehyphen.remainderInNextIndex +
                  firstRestLead,
              };
              prev.atoms = [...leftAtoms, makeSyntheticSeparator(" "), ...rightAtoms];
            } else {
              rightAtoms.shift();
              prev.atoms =
                rightAtoms.length > 0
                  ? [...leftAtoms, makeSyntheticSeparator(" "), ...rightAtoms]
                  : leftAtoms;
            }
          } else {
            prev.atoms = [
              ...prev.atoms,
              makeSyntheticSeparator(" "),
              ...block.atoms,
            ];
          }

          prev.endPage = block.endPage;
          continue;
        }
      }
      flatBlocks.push(block);
    }
  }

  // Convert structural blocks into atomic sentence units
  const getAtomsPageBounds = (
    atoms: readonly MappedAtom[],
    fallbackStart: number,
    fallbackEnd: number,
  ): { firstPage: number; lastPage: number } => {
    let firstPage = Number.POSITIVE_INFINITY;
    let lastPage = 0;
    for (const a of atoms) {
      if (a.pageNumber !== null) {
        if (a.pageNumber < firstPage) firstPage = a.pageNumber;
        if (a.pageNumber > lastPage) lastPage = a.pageNumber;
      }
    }
    return {
      firstPage: Number.isFinite(firstPage) ? firstPage : fallbackStart,
      lastPage: lastPage > 0 ? lastPage : fallbackEnd,
    };
  };

  const sentenceUnits: SentenceUnit[] = [];
  for (const block of flatBlocks) {
    const blockText = block.atoms.map((a) => a.text).join("");
    if (block.startsWithHeading && blockText.trim().length <= 120) {
      const bounds = getAtomsPageBounds(block.atoms, block.startPage, block.endPage);
      sentenceUnits.push({
        sectionKey: block.sectionKey,
        headingFull: block.headingFull,
        blockType: block.blockType,
        firstPage: bounds.firstPage,
        lastPage: bounds.lastPage,
        atoms: trimSyntheticSeparators(block.atoms),
        length: getAtomsTextLength(block.atoms),
      });
      continue;
    }

    if (
      block.blockType === "TABLE_LIKE" ||
      block.blockType === "EQUATION_HEAVY" ||
      block.blockType === "REFERENCES"
    ) {
      const pieces = splitOversizedSentenceAtoms(
        block.atoms,
        CHUNK_HARD_MAX_CHARS,
      );
      for (const piece of pieces) {
        const bounds = getAtomsPageBounds(piece, block.startPage, block.endPage);
        sentenceUnits.push({
          sectionKey: block.sectionKey,
          headingFull: block.headingFull,
          blockType: block.blockType,
          firstPage: bounds.firstPage,
          lastPage: bounds.lastPage,
          atoms: piece,
          length: getAtomsTextLength(piece),
        });
      }
      continue;
    }

    const sentenceRanges = splitParagraphIntoSentenceRanges(
      blockText,
      languageHint,
    );
    for (const range of sentenceRanges) {
      const sentAtoms = sliceAtoms(block.atoms, range.start, range.end);
      const subPieces = splitOversizedSentenceAtoms(
        sentAtoms,
        CHUNK_HARD_MAX_CHARS,
      );
      for (const sub of subPieces) {
        const len = getAtomsTextLength(sub);
        if (len > 0) {
          const bounds = getAtomsPageBounds(sub, block.startPage, block.endPage);
          sentenceUnits.push({
            sectionKey: block.sectionKey,
            headingFull: block.headingFull,
            blockType: block.blockType,
            firstPage: bounds.firstPage,
            lastPage: bounds.lastPage,
            atoms: sub,
            length: len,
          });
        }
      }
    }
  }

  // Assemble pre-overlap chunks up to target/max respecting section, blockType, and contiguous-page boundaries
  const preChunks: PreOverlapChunk[] = [];
  let curGroup: PreOverlapChunk | null = null;
  let curLen = 0;

  const flushCurGroup = () => {
    if (curGroup && curGroup.bodySentences.length > 0) {
      preChunks.push(curGroup);
    }
    curGroup = null;
    curLen = 0;
  };

  for (const unit of sentenceUnits) {
    const contiguousPage =
      curGroup !== null && unit.firstPage <= curGroup.lastPage + 1;

    const canAppend =
      curGroup !== null &&
      contiguousPage &&
      curGroup.sectionKey === unit.sectionKey &&
      curGroup.blockType === unit.blockType &&
      curLen + 1 + unit.length <= CHUNK_TARGET_CHARS;

    const canFitMinorOverTarget =
      curGroup !== null &&
      contiguousPage &&
      curGroup.sectionKey === unit.sectionKey &&
      curGroup.blockType === unit.blockType &&
      curLen < CHUNK_MIN_CHARS &&
      curLen + 1 + unit.length <= CHUNK_HARD_MAX_CHARS;

    if (canAppend || canFitMinorOverTarget) {
      const sepText = unit.blockType === "REFERENCES" || unit.blockType === "TABLE_LIKE"
        ? "\n"
        : " ";
      curGroup!.bodyAtoms.push(makeSyntheticSeparator(sepText), ...unit.atoms);
      curGroup!.bodySentences.push(unit.atoms);
      curGroup!.lastPage = Math.max(curGroup!.lastPage, unit.lastPage);
      curLen += 1 + unit.length;
    } else {
      flushCurGroup();
      curGroup = {
        sectionKey: unit.sectionKey,
        headingFull: unit.headingFull,
        blockType: unit.blockType,
        firstPage: unit.firstPage,
        lastPage: unit.lastPage,
        bodyAtoms: [...unit.atoms],
        bodySentences: [unit.atoms],
      };
      curLen = unit.length;
    }
  }
  flushCurGroup();

  // Coalesce trailing short chunk (< CHUNK_MIN_CHARS) inside the SAME section & contiguous pages when <= CHUNK_HARD_MAX_CHARS
  for (let i = preChunks.length - 1; i >= 1; i -= 1) {
    const tail = preChunks[i]!;
    const prev = preChunks[i - 1]!;
    const tailLen = getAtomsTextLength(tail.bodyAtoms);
    const prevLen = getAtomsTextLength(prev.bodyAtoms);

    if (
      tailLen < CHUNK_MIN_CHARS &&
      tail.firstPage <= prev.lastPage + 1 &&
      prev.sectionKey === tail.sectionKey &&
      prev.blockType === tail.blockType &&
      prevLen + 1 + tailLen <= CHUNK_HARD_MAX_CHARS
    ) {
      const sepText = tail.blockType === "REFERENCES" || tail.blockType === "TABLE_LIKE"
        ? "\n"
        : " ";
      prev.bodyAtoms = [
        ...prev.bodyAtoms,
        makeSyntheticSeparator(sepText),
        ...tail.bodyAtoms,
      ];
      prev.bodySentences = [...prev.bodySentences, ...tail.bodySentences];
      prev.lastPage = Math.max(prev.lastPage, tail.lastPage);
      preChunks.splice(i, 1);
    }
  }

  // Build final DraftChunks with intra-section sentence overlap + complete provenance
  const partialExtractionCoverage =
    options.extractionStatusAtChunking === "PARTIAL" ||
    missingPages.length > 0;

  const chunks: ChunkingDraftChunk[] = [];
  let totalChunkChars = 0;

  for (let i = 0; i < preChunks.length; i += 1) {
    const current = preChunks[i]!;
    const prev = i > 0 ? preChunks[i - 1]! : null;

    let overlapAtoms: MappedAtom[] = [];
    let sourceChunkIndex: number | null = null;

    const allowOverlap =
      prev !== null &&
      prev.sectionKey === current.sectionKey &&
      prev.blockType !== "REFERENCES" &&
      current.blockType !== "REFERENCES";

    if (allowOverlap && prev) {
      const bodyLen = getAtomsTextLength(current.bodyAtoms);
      const maxAllowedOverlap = Math.min(
        CHUNK_OVERLAP_CHARS,
        Math.max(0, CHUNK_HARD_MAX_CHARS - bodyLen - 1),
      );
      if (maxAllowedOverlap >= 24) {
        overlapAtoms = extractOverlapPrefixAtoms(
          prev.bodySentences,
          maxAllowedOverlap,
        );
        if (overlapAtoms.length > 0) {
          sourceChunkIndex = i - 1;
        }
      }
    }

    const combinedAtoms: MappedAtom[] =
      overlapAtoms.length > 0
        ? [
            ...overlapAtoms,
            makeSyntheticSeparator(" ", false),
            ...current.bodyAtoms,
          ]
        : [...current.bodyAtoms];

    const serialized = serializeChunkAtoms(combinedAtoms);
    if (serialized.content.trim().length === 0 || serialized.sourcePages.length === 0) {
      continue;
    }

    const contentSha256 = createHash("sha256")
      .update(serialized.content, "utf8")
      .digest("hex");
    const section = truncateSectionName(current.headingFull);

    const metadata = PaperChunkMetadataV1Schema.parse({
      schemaVersion: 1,
      chunkerVersion: CHUNKER_VERSION,
      chunkGenerationId: options.chunkGenerationId,
      extractionGenerationId: doc.generationId,
      extractionArtifactKey: options.extractionArtifactKey,
      fileChecksumSha256: doc.checksumSha256,
      extractionStatusAtChunking: options.extractionStatusAtChunking,
      startPage: serialized.startPage,
      endPage: serialized.endPage,
      sourcePages: serialized.sourcePages,
      sourceSegments: serialized.sourceSegments,
      overlap: {
        hasOverlapPrefix: serialized.overlapCharCount > 0,
        overlapCharCount: serialized.overlapCharCount,
        bodyCharStart: serialized.bodyCharStart,
        sourceChunkIndex,
      },
      headingFull: current.headingFull,
      blockType: current.blockType,
      charCount: serialized.content.length,
      tokenEstimate: estimateTokens(serialized.content),
      contentSha256,
      partialExtractionCoverage,
      createdAt: createdAtIso,
    });

    totalChunkChars += serialized.content.length;

    chunks.push({
      chunkIndex: chunks.length,
      section,
      headingFull: current.headingFull,
      pageNumber: serialized.startPage,
      content: serialized.content,
      blockType: current.blockType,
      metadata,
    });
  }

  return {
    chunks,
    usablePageCount: usablePages.length,
    missingPages,
    strippedHeaderFooterCount,
    totalChunkChars,
  };
}
