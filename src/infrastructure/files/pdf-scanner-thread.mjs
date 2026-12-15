import { createRequire } from "node:module";
import { parentPort, workerData } from "node:worker_threads";
import { inflateSync } from "node:zlib";

const require = createRequire(import.meta.url);
const {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFRef,
} = require("pdf-lib/dist/pdf-lib.js");

const FORBIDDEN_ACTION_KEYS = new Set([
  "JS",
  "JavaScript",
  "Launch",
  "AA",
  "RichMedia",
  "Movie",
  "Sound",
  "EmbeddedFile",
  "EmbeddedFiles",
  "XFA",
  "SubmitForm",
  "ImportData",
  "GoToE",
  "GoToR",
]);

const FORBIDDEN_OPEN_ACTION_SUBTYPES = new Set([
  "JavaScript",
  "Launch",
  "URI",
  "SubmitForm",
  "ImportData",
  "GoToE",
  "GoToR",
  "RichMediaExecute",
  "Sound",
  "Movie",
  "Named",
]);

const RAW_STREAM_DANGEROUS_PATTERN =
  /\/(JavaScript|JS|Launch|AA|RichMedia|EmbeddedFile|EmbeddedFiles|XFA|SubmitForm|ImportData|GoToE|GoToR)\b/;

function normalizePdfName(nameObj) {
  if (!(nameObj instanceof PDFName)) {
    return "";
  }
  const encoded = nameObj.asString();
  return encoded.startsWith("/") ? encoded.slice(1) : encoded;
}

function isEncryptedError(error) {
  const msg = String(error?.message ?? error ?? "").toLowerCase();
  return msg.includes("encrypt") || msg.includes("password");
}

function checkOpenActionDict(context, rawValue, visitedRefs) {
  const resolved = rawValue instanceof PDFRef ? context.lookup(rawValue) : rawValue;
  if (!resolved) {
    return null;
  }

  // Legitimate navigation destination array: [pageRef /XYZ ...]
  if (resolved instanceof PDFArray) {
    return null;
  }

  if (resolved instanceof PDFDict) {
    const subtypeName = normalizePdfName(resolved.get(PDFName.of("S")));
    if (subtypeName === "URI") {
      return "ACTIVE_CONTENT_DETECTED:OpenAction_URI";
    }
    if (FORBIDDEN_OPEN_ACTION_SUBTYPES.has(subtypeName) || subtypeName !== "GoTo") {
      return subtypeName
        ? `ACTIVE_CONTENT_DETECTED:OpenAction_${subtypeName}`
        : "ACTIVE_CONTENT_DETECTED:OpenAction";
    }

    const uriField = resolved.get(PDFName.of("URI"));
    if (uriField) {
      return "ACTIVE_CONTENT_DETECTED:OpenAction_URI";
    }

    const nextAction = resolved.get(PDFName.of("Next"));
    if (nextAction && (!visitedRefs.has(nextAction))) {
      visitedRefs.add(nextAction);
      return checkOpenActionDict(context, nextAction, visitedRefs);
    }
  }

  return "ACTIVE_CONTENT_DETECTED:OpenAction";
}

function inspectObjectGraph(context, rootObj, maxDepth, activeVisited) {
  const stack = [{ obj: rootObj, depth: 0 }];

  while (stack.length > 0) {
    const current = stack.pop();
    if (!current || !current.obj) {
      continue;
    }

    if (current.depth > maxDepth) {
      return {
        verdict: "REJECTED",
        reasonCode: "PDF_COMPLEXITY_LIMIT",
        details: { depth: current.depth, maxDepth },
      };
    }

    let resolved = current.obj;
    if (resolved instanceof PDFRef) {
      const key = resolved.toString();
      if (activeVisited.has(key)) {
        continue;
      }
      activeVisited.add(key);
      resolved = context.lookup(resolved);
      if (!resolved) {
        continue;
      }
    }

    if (resolved instanceof PDFDict) {
      for (const [keyName, value] of resolved.entries()) {
        const keyStr = normalizePdfName(keyName);

        if (FORBIDDEN_ACTION_KEYS.has(keyStr)) {
          return {
            verdict: "REJECTED",
            reasonCode: `ACTIVE_CONTENT_DETECTED:${keyStr}`,
            details: { key: keyStr },
          };
        }

        if (keyStr === "OpenAction") {
          const openActionVerdict = checkOpenActionDict(
            context,
            value,
            new Set(),
          );
          if (openActionVerdict) {
            return {
              verdict: "REJECTED",
              reasonCode: openActionVerdict,
              details: { key: "OpenAction" },
            };
          }
        }

        if (value instanceof PDFDict || value instanceof PDFArray || value instanceof PDFRef) {
          stack.push({ obj: value, depth: current.depth + 1 });
        }
      }
    } else if (resolved instanceof PDFArray) {
      const size = resolved.size();
      for (let i = 0; i < size; i += 1) {
        const item = resolved.get(i);
        if (item instanceof PDFDict || item instanceof PDFArray || item instanceof PDFRef) {
          stack.push({ obj: item, depth: current.depth + 1 });
        }
      }
    }
  }

  return null;
}

function hasFlateFilter(dict) {
  const filter = dict.get(PDFName.of("Filter"));
  if (filter instanceof PDFName) {
    const name = normalizePdfName(filter);
    return name === "FlateDecode" || name === "Fl";
  }
  if (filter instanceof PDFArray) {
    for (let i = 0; i < filter.size(); i += 1) {
      const item = filter.get(i);
      if (item instanceof PDFName) {
        const name = normalizePdfName(item);
        if (name === "FlateDecode" || name === "Fl") {
          return true;
        }
      }
    }
  }
  return false;
}

function inspectCompressedStreams(
  indirectObjects,
  maxDecompressedBytes,
) {
  let cumulativeDecompressedBytes = 0;

  for (const [, obj] of indirectObjects) {
    if (!(obj instanceof PDFRawStream)) {
      continue;
    }

    const typeName = normalizePdfName(obj.dict.get(PDFName.of("Type")));
    const subtypeName = normalizePdfName(obj.dict.get(PDFName.of("Subtype")));
    const isFlate = hasFlateFilter(obj.dict);

    if (!isFlate) {
      const rawBytes = obj.contents?.byteLength ?? 0;
      cumulativeDecompressedBytes += rawBytes;
      if (cumulativeDecompressedBytes > maxDecompressedBytes) {
        return {
          verdict: "REJECTED",
          reasonCode: "PDF_DECOMPRESSION_BOMB",
          details: { cumulativeDecompressedBytes, maxDecompressedBytes },
        };
      }
      if (typeName === "ObjStm" && obj.contents) {
        const rawText = Buffer.from(obj.contents).toString("latin1");
        const tokenMatch = RAW_STREAM_DANGEROUS_PATTERN.exec(rawText);
        if (tokenMatch) {
          return {
            verdict: "REJECTED",
            reasonCode: `ACTIVE_CONTENT_DETECTED:${tokenMatch[1]}`,
            details: { location: "ObjStm", token: tokenMatch[1] },
          };
        }
      }
      continue;
    }

    const remainingBudget = maxDecompressedBytes - cumulativeDecompressedBytes;
    if (remainingBudget <= 0) {
      return {
        verdict: "REJECTED",
        reasonCode: "PDF_DECOMPRESSION_BOMB",
        details: { cumulativeDecompressedBytes, maxDecompressedBytes },
      };
    }

    try {
      const inflated = inflateSync(obj.contents, {
        maxOutputLength: remainingBudget,
      });
      cumulativeDecompressedBytes += inflated.byteLength;

      if (typeName === "ObjStm" || subtypeName === "XML") {
        const text = inflated.toString("latin1");
        const tokenMatch = RAW_STREAM_DANGEROUS_PATTERN.exec(text);
        if (tokenMatch) {
          return {
            verdict: "REJECTED",
            reasonCode: `ACTIVE_CONTENT_DETECTED:${tokenMatch[1]}`,
            details: { location: typeName || subtypeName, token: tokenMatch[1] },
          };
        }
      }
    } catch (error) {
      const errMsg = String(error?.message ?? "");
      const errCode = String(error?.code ?? "");
      if (
        errCode === "ERR_BUFFER_TOO_LARGE" ||
        errMsg.toLowerCase().includes("output length") ||
        errMsg.toLowerCase().includes("maxoutputlength")
      ) {
        return {
          verdict: "REJECTED",
          reasonCode: "PDF_DECOMPRESSION_BOMB",
          details: { cumulativeDecompressedBytes, maxDecompressedBytes },
        };
      }
      // Malformed/non-standard compressed filters handled structurally by pdf-lib load;
      // still inspect ObjStm explicitly if inflate failed for non-size reasons.
      if (typeName === "ObjStm") {
        return {
          verdict: "REJECTED",
          reasonCode: "PDF_MALFORMED",
          details: { reason: "INVALID_OBJSTM_STREAM" },
        };
      }
    }
  }

  return null;
}

async function runScanner() {
  const {
    pdfBytes,
    maxPages,
    maxIndirectObjects,
    maxNestingDepth,
    maxDecompressedBytes,
  } = workerData;

  const bytes =
    pdfBytes instanceof Uint8Array
      ? pdfBytes
      : new Uint8Array(pdfBytes);

  let pdfDoc;
  let pageCount;
  let indirectObjects;
  let catalogObj;
  try {
    pdfDoc = await PDFDocument.load(bytes, {
      ignoreEncryption: false,
      throwOnInvalidObject: true,
      updateMetadata: false,
    });
    if (pdfDoc.isEncrypted || pdfDoc.context.trailerInfo.Encrypt) {
      return {
        verdict: "REJECTED",
        reasonCode: "PDF_ENCRYPTED",
        details: { message: "Encrypted or password-protected PDF is not allowed." },
      };
    }
    pageCount = pdfDoc.getPageCount();
    indirectObjects = pdfDoc.context.enumerateIndirectObjects();
    catalogObj = pdfDoc.catalog;
  } catch (error) {
    if (isEncryptedError(error)) {
      return {
        verdict: "REJECTED",
        reasonCode: "PDF_ENCRYPTED",
        details: { message: "Encrypted or password-protected PDF is not allowed." },
      };
    }
    return {
      verdict: "REJECTED",
      reasonCode: "PDF_MALFORMED",
      details: { message: "PDF structural parsing failed." },
    };
  }

  if (pageCount < 1) {
    return {
      verdict: "REJECTED",
      reasonCode: "PDF_EMPTY",
      details: { pageCount },
    };
  }

  if (pageCount > maxPages) {
    return {
      verdict: "REJECTED",
      reasonCode: "PDF_COMPLEXITY_LIMIT",
      details: { pageCount, maxPages },
    };
  }

  if (indirectObjects.length > maxIndirectObjects) {
    return {
      verdict: "REJECTED",
      reasonCode: "PDF_COMPLEXITY_LIMIT",
      details: {
        indirectObjectCount: indirectObjects.length,
        maxIndirectObjects,
      },
    };
  }

  const streamVerdict = inspectCompressedStreams(
    indirectObjects,
    maxDecompressedBytes,
  );
  if (streamVerdict) {
    return streamVerdict;
  }

  const visitedRefs = new Set();
  const catalogVerdict = inspectObjectGraph(
    pdfDoc.context,
    catalogObj,
    maxNestingDepth,
    visitedRefs,
  );
  if (catalogVerdict) {
    return catalogVerdict;
  }

  for (const [ref, obj] of indirectObjects) {
    if (obj instanceof PDFDict || obj instanceof PDFArray) {
      const objVerdict = inspectObjectGraph(
        pdfDoc.context,
        obj,
        maxNestingDepth,
        new Set([ref.toString()]),
      );
      if (objVerdict) {
        return objVerdict;
      }
    }
  }

  return {
    verdict: "CLEAN",
    details: {
      pageCount,
      indirectObjectCount: indirectObjects.length,
      engine: "pdf-lib-structural-worker",
    },
  };
}

runScanner()
  .then((outcome) => {
    parentPort?.postMessage(outcome);
  })
  .catch((error) => {
    parentPort?.postMessage({
      verdict: "INDETERMINATE",
      reasonCode: "SCANNER_CRASHED",
      details: {
        errorName: error instanceof Error ? error.name : "UnknownError",
      },
    });
  });
