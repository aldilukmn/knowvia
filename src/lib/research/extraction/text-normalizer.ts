import {
  MIN_DOCUMENT_USABLE_CHARS,
  OCR_LOW_CONFIDENCE_THRESHOLD,
  type ChunkingMetadataSummary,
  type ExtractedPage,
  type ExtractionDocumentV1,
  type ExtractionMetadataSummary,
  type ExtractionOverallMethod,
} from "./extraction-limits";

export interface RecalculatedExtractionMetrics {
  overallMethod: ExtractionOverallMethod;
  pageCount: number;
  textLayerPages: number;
  ocrPages: number;
  emptyPageCount: number;
  failedPageCount: number;
  pendingOcrPageCount: number;
  usablePageCount: number;
  lowConfidencePageCount: number;
  avgOcrConfidence: number | null;
  usableCharsTotal: number;
}

export interface TerminalExtractionOutcome {
  extractionStatus: "COMPLETED" | "PARTIAL" | "FAILED";
  extractionMethod: ExtractionOverallMethod | null;
  reasonCode: string | null;
}

/**
 * Normalizes extracted PDF page text while preserving academic paragraph breaks,
 * scientific symbols (`±`, `α`, `β`, `≥`), and original page separation.
 */
export function normalizeExtractedPageText(raw: string): string {
  return raw
    .replace(/\u0000/g, "")
    .replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .normalize("NFC")
    .trim();
}

export function countAlphanumericChars(text: string): number {
  const matches = text.match(/[\p{L}\p{N}]/gu);
  return matches ? matches.length : 0;
}

export function measureGarbledRatio(text: string): number {
  const nonWs = text.replace(/\s+/g, "");
  if (nonWs.length === 0) {
    return 0;
  }
  const garbledMatches = nonWs.match(/[\uFFFD\uE000-\uF8FF]/g);
  const count = garbledMatches ? garbledMatches.length : 0;
  return count / nonWs.length;
}

export function recalculateExtractionMetrics(
  pages: readonly ExtractedPage[],
): RecalculatedExtractionMetrics {
  let textLayerPages = 0;
  let ocrPages = 0;
  let emptyPageCount = 0;
  let failedPageCount = 0;
  let pendingOcrPageCount = 0;
  let usablePageCount = 0;
  let lowConfidencePageCount = 0;
  let usableCharsTotal = 0;
  let ocrConfidenceSum = 0;
  let ocrConfidenceCount = 0;

  for (const page of pages) {
    switch (page.method) {
      case "TEXT_LAYER":
        textLayerPages += 1;
        if (page.alnumCount > 0) {
          usablePageCount += 1;
          usableCharsTotal += page.alnumCount;
        }
        break;
      case "OCR":
        ocrPages += 1;
        if (page.alnumCount > 0) {
          usablePageCount += 1;
          usableCharsTotal += page.alnumCount;
        }
        if (page.ocrConfidence !== null) {
          ocrConfidenceSum += page.ocrConfidence;
          ocrConfidenceCount += 1;
          if (page.ocrConfidence < OCR_LOW_CONFIDENCE_THRESHOLD) {
            lowConfidencePageCount += 1;
          }
        }
        break;
      case "EMPTY":
        emptyPageCount += 1;
        break;
      case "FAILED":
        failedPageCount += 1;
        break;
      case "PENDING_OCR":
        pendingOcrPageCount += 1;
        break;
    }
  }

  let overallMethod: ExtractionOverallMethod = "EMPTY";
  if (textLayerPages > 0 && ocrPages > 0) {
    overallMethod = "HYBRID";
  } else if (ocrPages > 0) {
    overallMethod = "OCR";
  } else if (textLayerPages > 0) {
    overallMethod = "TEXT_LAYER";
  }

  const avgOcrConfidence =
    ocrConfidenceCount > 0
      ? Number((ocrConfidenceSum / ocrConfidenceCount).toFixed(2))
      : null;

  return {
    overallMethod,
    pageCount: pages.length,
    textLayerPages,
    ocrPages,
    emptyPageCount,
    failedPageCount,
    pendingOcrPageCount,
    usablePageCount,
    lowConfidencePageCount,
    avgOcrConfidence,
    usableCharsTotal,
  };
}

/**
 * Resolves the terminal `PaperFile.extractionStatus` strictly once all pending OCR batches
 * have settled (`pendingOcrPageCount === 0`). Never marks unusable or incomplete scans as `COMPLETED`.
 */
export function resolveTerminalDocumentOutcome(
  metrics: RecalculatedExtractionMetrics,
  exhaustedReason?: string,
): TerminalExtractionOutcome {
  if (metrics.pendingOcrPageCount > 0) {
    throw new Error(
      `INVARIANT_VIOLATION: Cannot resolve terminal outcome while ${metrics.pendingOcrPageCount} pages remain PENDING_OCR.`,
    );
  }

  if (
    metrics.usableCharsTotal < MIN_DOCUMENT_USABLE_CHARS ||
    metrics.usablePageCount === 0
  ) {
    return {
      extractionStatus: "FAILED",
      extractionMethod:
        metrics.overallMethod === "EMPTY" ? null : metrics.overallMethod,
      reasonCode: exhaustedReason ?? "EXTRACTION_NO_USABLE_TEXT",
    };
  }

  if (metrics.failedPageCount > 0) {
    return {
      extractionStatus: "PARTIAL",
      extractionMethod: metrics.overallMethod,
      reasonCode: exhaustedReason ?? "PARTIAL_PAGE_FAILURES",
    };
  }

  if (
    metrics.avgOcrConfidence !== null &&
    metrics.avgOcrConfidence < OCR_LOW_CONFIDENCE_THRESHOLD
  ) {
    return {
      extractionStatus: "PARTIAL",
      extractionMethod: metrics.overallMethod,
      reasonCode: "LOW_OCR_CONFIDENCE",
    };
  }

  return {
    extractionStatus: "COMPLETED",
    extractionMethod: metrics.overallMethod,
    reasonCode: null,
  };
}

/**
 * Converts all unfinished `PENDING_OCR` pages to `FAILED` (`BATCH_RETRY_EXHAUSTED`)
 * while preserving every completed page and recalculating metrics so `pendingOcrPageCount === 0`.
 */
export function finalizePendingPagesAsExhausted(
  doc: ExtractionDocumentV1,
  nowIso: string = new Date().toISOString(),
): {
  document: ExtractionDocumentV1;
  metrics: RecalculatedExtractionMetrics;
  outcome: TerminalExtractionOutcome;
} {
  const updatedPages: ExtractedPage[] = doc.pages.map((page) => {
    if (page.method !== "PENDING_OCR") {
      return page;
    }
    return {
      pageNumber: page.pageNumber,
      method: "FAILED",
      charCount: 0,
      alnumCount: 0,
      ocrConfidence: null,
      warning: "BATCH_RETRY_EXHAUSTED",
      text: "",
    };
  });

  const metrics = recalculateExtractionMetrics(updatedPages);
  const outcome = resolveTerminalDocumentOutcome(
    metrics,
    "BATCH_RETRY_EXHAUSTED",
  );

  const finalizedDoc: ExtractionDocumentV1 = {
    ...doc,
    overallMethod: metrics.overallMethod,
    pageCount: metrics.pageCount,
    usablePageCount: metrics.usablePageCount,
    emptyPageCount: metrics.emptyPageCount,
    failedPageCount: metrics.failedPageCount,
    pendingOcrPageCount: 0,
    lowConfidencePageCount: metrics.lowConfidencePageCount,
    avgOcrConfidence: metrics.avgOcrConfidence,
    usableCharsTotal: metrics.usableCharsTotal,
    extractedAt: nowIso,
    pages: updatedPages,
  };

  return { document: finalizedDoc, metrics, outcome };
}

export function buildExtractionMetadataSummary(input: {
  generationId: string;
  activeRunToken: string | null;
  batchIndex: number;
  metrics: RecalculatedExtractionMetrics;
  retryMode?: "FAILED_ONLY" | "FULL";
  terminalReason?: string | null;
  reconcileAttempts?: number;
  lastTelemetry?: ExtractionMetadataSummary["lastTelemetry"];
  chunking?: ChunkingMetadataSummary;
}): ExtractionMetadataSummary {
  return {
    schemaVersion: 1,
    generationId: input.generationId,
    activeRunToken: input.activeRunToken,
    batchIndex: input.batchIndex,
    pageCount: input.metrics.pageCount,
    textLayerPages: input.metrics.textLayerPages,
    ocrPages: input.metrics.ocrPages,
    emptyPages: input.metrics.emptyPageCount,
    failedPages: input.metrics.failedPageCount,
    pendingOcrPages: input.metrics.pendingOcrPageCount,
    lowConfidencePages: input.metrics.lowConfidencePageCount,
    avgOcrConfidence: input.metrics.avgOcrConfidence,
    usableCharsTotal: input.metrics.usableCharsTotal,
    ...(input.retryMode !== undefined ? { retryMode: input.retryMode } : {}),
    ...(input.terminalReason !== undefined
      ? { terminalReason: input.terminalReason }
      : {}),
    ...(input.reconcileAttempts !== undefined
      ? { reconcileAttempts: input.reconcileAttempts }
      : {}),
    ...(input.lastTelemetry ? { lastTelemetry: input.lastTelemetry } : {}),
    ...(input.chunking ? { chunking: input.chunking } : {}),
  };
}
