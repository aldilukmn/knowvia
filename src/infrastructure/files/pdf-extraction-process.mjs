import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const { createCanvas } = require("@napi-rs/canvas");
const { createWorker, OEM } = require("tesseract.js");

// Hard guard against runtime CDN/network downloads inside isolated OCR worker.
const originalFetch = globalThis.fetch;
let networkFetchCount = 0;
globalThis.fetch = async (input, init) => {
  const urlStr =
    typeof input === "string"
      ? input
      : input && typeof input === "object" && "url" in input
        ? String(input.url)
        : String(input);
  if (urlStr.startsWith("http://") || urlStr.startsWith("https://")) {
    networkFetchCount += 1;
    throw new Error(`BLOCKED_RUNTIME_NETWORK_FETCH: ${urlStr}`);
  }
  return originalFetch(input, init);
};

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (key && key.startsWith("--")) {
      args[key.slice(2)] = argv[i + 1];
      i += 1;
    }
  }
  return args;
}

function normalizeText(raw) {
  return String(raw ?? "")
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

function countAlnum(str) {
  const matches = str.match(/[\p{L}\p{N}]/gu);
  return matches ? matches.length : 0;
}

function measureGarbledRatio(str) {
  const nonWs = str.replace(/\s+/g, "");
  if (nonWs.length === 0) {
    return 0;
  }
  const matches = nonWs.match(/[\uFFFD\uE000-\uF8FF]/g);
  return (matches ? matches.length : 0) / nonWs.length;
}

function extractTextFromItems(items) {
  const parts = [];
  let lastY = null;
  for (const item of items) {
    if (!item || typeof item.str !== "string") {
      continue;
    }
    const y = Array.isArray(item.transform) ? item.transform[5] : null;
    if (
      lastY !== null &&
      y !== null &&
      Math.abs(y - lastY) > 4 &&
      parts.length > 0 &&
      !parts[parts.length - 1].endsWith("\n")
    ) {
      parts.push("\n");
    }
    parts.push(item.str);
    if (item.hasEOL) {
      parts.push("\n");
    } else {
      parts.push(" ");
    }
    if (y !== null) {
      lastY = y;
    }
  }
  return normalizeText(parts.join(""));
}

function isUnsupportedOrEncryptedError(error) {
  const msg = String(error?.message ?? error ?? "").toLowerCase();
  const name = String(error?.name ?? "").toLowerCase();
  return (
    name.includes("password") ||
    msg.includes("password") ||
    msg.includes("encrypted") ||
    msg.includes("xfa")
  );
}

function writeOutput(outputPath, payload) {
  fs.writeFileSync(outputPath, JSON.stringify(payload));
}

function prepareLocalTessdataDir(baseTempDir) {
  const tessdataDir = path.join(baseTempDir, "tessdata");
  fs.mkdirSync(tessdataDir, { recursive: true });

  const engDir = path.dirname(
    require.resolve("@tesseract.js-data/eng/package.json"),
  );
  const indDir = path.dirname(
    require.resolve("@tesseract.js-data/ind/package.json"),
  );

  fs.copyFileSync(
    path.join(engDir, "4.0.0", "eng.traineddata.gz"),
    path.join(tessdataDir, "eng.traineddata.gz"),
  );
  fs.copyFileSync(
    path.join(indDir, "4.0.0", "ind.traineddata.gz"),
    path.join(tessdataDir, "ind.traineddata.gz"),
  );

  return tessdataDir;
}

async function runWithTimeout(promise, timeoutMs) {
  let timer = null;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          const err = new Error("PAGE_OCR_TIMEOUT");
          err.name = "PageOcrTimeoutError";
          reject(err);
        }, timeoutMs);
        timer.unref?.();
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const inputPath = args.input;
  const outputPath = args.output;
  if (!inputPath || !outputPath) {
    throw new Error("Missing --input or --output argument.");
  }

  const config = JSON.parse(fs.readFileSync(inputPath, "utf8"));
  if (config.simulateHangMs && Number(config.simulateHangMs) > 0) {
    setTimeout(() => process.exit(0), Number(config.simulateHangMs));
    return;
  }

  const startMs = Date.now();
  const pdfjsLib = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdfjsPkgDir = path.dirname(require.resolve("pdfjs-dist/package.json"));
  const pdfBytes = new Uint8Array(fs.readFileSync(config.pdfPath));

  let loadingTask;
  let pdfDoc;
  try {
    loadingTask = pdfjsLib.getDocument({
      data: pdfBytes,
      cMapUrl: pathToFileURL(path.join(pdfjsPkgDir, "cmaps")).href + "/",
      cMapPacked: true,
      standardFontDataUrl:
        pathToFileURL(path.join(pdfjsPkgDir, "standard_fonts")).href + "/",
      wasmUrl: pathToFileURL(path.join(pdfjsPkgDir, "wasm")).href + "/",
      iccUrl: pathToFileURL(path.join(pdfjsPkgDir, "iccs")).href + "/",
      verbosity: 0,
    });
    pdfDoc = await loadingTask.promise;
  } catch (error) {
    const mem = process.memoryUsage();
    const rusage = process.resourceUsage();
    writeOutput(outputPath, {
      outcome: "FAILED_TERMINAL",
      reasonCode: isUnsupportedOrEncryptedError(error)
        ? "UNSUPPORTED_PDF_FEATURE"
        : "PDF_CONTENT_UNREADABLE",
      pages: [],
      telemetry: {
        durationMs: Date.now() - startMs,
        osMaxRssMb: Number((rusage.maxRSS / 1024).toFixed(2)),
        heapUsedMb: Number((mem.heapUsed / (1024 * 1024)).toFixed(2)),
        batchOcrProcessed: 0,
        networkFetchCount,
      },
    });
    return;
  }

  const pageCount = pdfDoc.numPages;
  if (pageCount < 1 || pageCount > config.maxPages) {
    await pdfDoc.cleanup?.().catch(() => undefined);
    await loadingTask.destroy().catch(() => undefined);
    const mem = process.memoryUsage();
    const rusage = process.resourceUsage();
    writeOutput(outputPath, {
      outcome: "FAILED_TERMINAL",
      reasonCode:
        pageCount < 1 ? "PDF_CONTENT_UNREADABLE" : "PDF_PAGE_LIMIT_EXCEEDED",
      pages: [],
      telemetry: {
        durationMs: Date.now() - startMs,
        osMaxRssMb: Number((rusage.maxRSS / 1024).toFixed(2)),
        heapUsedMb: Number((mem.heapUsed / (1024 * 1024)).toFixed(2)),
        batchOcrProcessed: 0,
        networkFetchCount,
      },
    });
    return;
  }

  const existingByPage = new Map();
  if (
    config.checkpointJsonPath &&
    fs.existsSync(config.checkpointJsonPath)
  ) {
    const checkpoint = JSON.parse(
      fs.readFileSync(config.checkpointJsonPath, "utf8"),
    );
    if (Array.isArray(checkpoint?.pages)) {
      for (const p of checkpoint.pages) {
        if (p && typeof p.pageNumber === "number") {
          existingByPage.set(p.pageNumber, p);
        }
      }
    }
  }

  const IMAGE_OPS = new Set([
    pdfjsLib.OPS.paintImageXObject,
    pdfjsLib.OPS.paintInlineImageXObject,
    pdfjsLib.OPS.paintImageMaskXObject,
  ]);

  const pages = [];
  let ocrWorker = null;
  let tessdataDir = null;
  let batchOcrProcessed = 0;

  const ensureOcrWorker = async () => {
    if (ocrWorker) {
      return ocrWorker;
    }
    if (!tessdataDir) {
      tessdataDir = prepareLocalTessdataDir(path.dirname(outputPath));
    }
    ocrWorker = await createWorker("eng+ind", OEM.LSTM_ONLY, {
      cacheMethod: "none",
      gzip: true,
      langPath: tessdataDir,
    });
    return ocrWorker;
  };

  try {
    // Phase 1: Preserve existing completed pages or classify/extract text layers for every page
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      const prior = existingByPage.get(pageNumber);
      if (
        prior &&
        (prior.method === "TEXT_LAYER" ||
          prior.method === "EMPTY" ||
          prior.method === "OCR" ||
          prior.method === "FAILED")
      ) {
        pages.push(prior);
        continue;
      }

      if (prior && prior.method === "PENDING_OCR") {
        pages.push(prior);
        continue;
      }

      const page = await pdfDoc.getPage(pageNumber);
      try {
        const textContent = await page.getTextContent();
        const textLayer = extractTextFromItems(textContent.items);
        const textLayerAlnum = countAlnum(textLayer);
        const garbledRatio = measureGarbledRatio(textLayer);

        const opList = await page.getOperatorList();
        let hasRasterImages = false;
        for (const fn of opList.fnArray) {
          if (IMAGE_OPS.has(fn)) {
            hasRasterImages = true;
            break;
          }
        }

        if (
          textLayerAlnum >= config.minTextCharsForTextLayer &&
          garbledRatio <= config.maxGarbledRatio
        ) {
          pages.push({
            pageNumber,
            method: "TEXT_LAYER",
            charCount: textLayer.length,
            alnumCount: textLayerAlnum,
            ocrConfidence: null,
            warning: null,
            text: textLayer,
          });
        } else if (!hasRasterImages && textLayerAlnum === 0) {
          pages.push({
            pageNumber,
            method: "EMPTY",
            charCount: 0,
            alnumCount: 0,
            ocrConfidence: null,
            warning: null,
            text: "",
          });
        } else {
          pages.push({
            pageNumber,
            method: "PENDING_OCR",
            charCount: 0,
            alnumCount: 0,
            ocrConfidence: null,
            warning:
              garbledRatio > config.maxGarbledRatio
                ? "GARBLED_TEXT_FALLBACK"
                : null,
            text: "",
          });
        }
      } finally {
        page.cleanup();
      }
    }

    // Phase 2: Process up to `ocrPageLimit` PENDING_OCR pages in this batch
    for (let i = 0; i < pages.length; i += 1) {
      const entry = pages[i];
      if (!entry || entry.method !== "PENDING_OCR") {
        continue;
      }
      if (batchOcrProcessed >= config.ocrPageLimit) {
        break;
      }

      batchOcrProcessed += 1;
      const page = await pdfDoc.getPage(entry.pageNumber);
      try {
        const baseScale = config.renderDpi / 72;
        const baseViewport = page.getViewport({ scale: baseScale });
        const pixelCount =
          Math.ceil(baseViewport.width) * Math.ceil(baseViewport.height);

        let effectiveViewport = baseViewport;
        if (pixelCount > config.maxCanvasPixels && pixelCount > 0) {
          const clampFactor = Math.sqrt(config.maxCanvasPixels / pixelCount);
          effectiveViewport = page.getViewport({
            scale: Math.max(0.25, baseScale * clampFactor),
          });
        }

        const width = Math.max(1, Math.ceil(effectiveViewport.width));
        const height = Math.max(1, Math.ceil(effectiveViewport.height));
        const canvas = createCanvas(width, height);
        const ctx = canvas.getContext("2d");

        await page.render({
          canvas,
          canvasContext: ctx,
          viewport: effectiveViewport,
        }).promise;

        const pngBuffer = canvas.toBuffer("image/png");
        const worker = await ensureOcrWorker();
        const ocrResult = await runWithTimeout(
          worker.recognize(pngBuffer),
          config.perPageOcrTimeoutMs,
        );

        const ocrText = normalizeText(ocrResult?.data?.text ?? "");
        const alnumCount = countAlnum(ocrText);
        const confidence =
          typeof ocrResult?.data?.confidence === "number"
            ? Number(ocrResult.data.confidence.toFixed(2))
            : null;

        let warning = null;
        if (alnumCount === 0) {
          warning = "TOO_FEW_CHARS";
        } else if (
          confidence !== null &&
          confidence < config.lowConfidenceThreshold
        ) {
          warning = "LOW_CONFIDENCE";
        }

        pages[i] = {
          pageNumber: entry.pageNumber,
          method: "OCR",
          charCount: ocrText.length,
          alnumCount,
          ocrConfidence: confidence,
          warning,
          text: ocrText,
        };
      } catch (error) {
        const isTimeout =
          error instanceof Error && error.name === "PageOcrTimeoutError";
        if (ocrWorker) {
          await ocrWorker.terminate().catch(() => undefined);
          ocrWorker = null;
        }
        pages[i] = {
          pageNumber: entry.pageNumber,
          method: "FAILED",
          charCount: 0,
          alnumCount: 0,
          ocrConfidence: null,
          warning: isTimeout ? "OCR_TIMEOUT" : "OCR_ERROR",
          text: "",
        };
      } finally {
        page.cleanup();
      }
    }
  } finally {
    if (ocrWorker) {
      await ocrWorker.terminate().catch(() => undefined);
    }
    await pdfDoc.cleanup?.().catch(() => undefined);
    await loadingTask.destroy().catch(() => undefined);
  }

  const mem = process.memoryUsage();
  const rusage = process.resourceUsage();

  writeOutput(outputPath, {
    outcome: "BATCH_OK",
    pages,
    telemetry: {
      durationMs: Date.now() - startMs,
      osMaxRssMb: Number((rusage.maxRSS / 1024).toFixed(2)),
      heapUsedMb: Number((mem.heapUsed / (1024 * 1024)).toFixed(2)),
      batchOcrProcessed,
      networkFetchCount,
    },
  });
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
