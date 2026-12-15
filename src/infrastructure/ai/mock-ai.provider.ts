import { createHash } from "node:crypto";
import { PGVECTOR_EMBEDDING_DIM } from "@/infrastructure/database/pgvector.repository";
import { AppError } from "@/lib/errors/app-error";
import type {
  AIProvider,
  EmbedInput,
  EmbedResult,
  GenerateInput,
  GenerateResult,
} from "./ai-provider.interface";

const DEFAULT_MOCK_MODEL_NAME = "mock-research-v1";

/**
 * Computes a deterministic, L2-normalized 1536-dimensional pseudo-embedding
 * vector from text tokens using SHA-256 hashing. Intended strictly for local
 * pipeline/DB testing, never production semantic search quality.
 */
export function buildDeterministicEmbedding(text: string): number[] {
  const normalized = text.trim().toLowerCase();
  const vector = new Float64Array(PGVECTOR_EMBEDDING_DIM);

  const tokens = normalized.split(/\s+/).filter((t) => t.length > 0);
  const features = tokens.length > 0 ? [normalized, ...tokens] : [normalized];

  for (let fIdx = 0; fIdx < features.length; fIdx++) {
    const feature = features[fIdx] ?? "";
    // Fill vector slots deterministically in 32-byte SHA-256 blocks
    for (let block = 0; block < 48; block++) {
      const digest = createHash("sha256")
        .update(`${feature}#${fIdx}#${block}`)
        .digest();

      for (let byteIdx = 0; byteIdx < 32; byteIdx++) {
        const dim = block * 32 + byteIdx;
        if (dim >= PGVECTOR_EMBEDDING_DIM) {
          break;
        }
        const byteVal = digest[byteIdx] ?? 0;
        const signed = (byteVal - 127.5) / 127.5;
        vector[dim] = (vector[dim] ?? 0) + signed;
      }
    }
  }

  let sumSquares = 0;
  for (let i = 0; i < PGVECTOR_EMBEDDING_DIM; i++) {
    const val = vector[i] ?? 0;
    sumSquares += val * val;
  }

  const norm = Math.sqrt(sumSquares) || 1;
  const result = new Array<number>(PGVECTOR_EMBEDDING_DIM);
  for (let i = 0; i < PGVECTOR_EMBEDDING_DIM; i++) {
    result[i] = Number(((vector[i] ?? 0) / norm).toFixed(8));
  }

  return result;
}

function estimateTokenCount(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words * 1.3));
}

export class MockAIProvider implements AIProvider {
  readonly providerName = "mock";
  private readonly modelName: string;

  constructor(modelName = DEFAULT_MOCK_MODEL_NAME) {
    this.modelName = modelName;
  }

  async embed(input: EmbedInput): Promise<EmbedResult> {
    if (!Array.isArray(input.texts) || input.texts.length === 0) {
      throw new AppError(
        "VALIDATION_ERROR",
        "embed() requires a non-empty array of texts.",
      );
    }

    const embeddings = input.texts.map((rawText, index) => {
      if (typeof rawText !== "string" || rawText.trim().length === 0) {
        throw new AppError(
          "VALIDATION_ERROR",
          `embed() text at index ${index} must be a non-empty string.`,
        );
      }
      const vec = buildDeterministicEmbedding(rawText);
      if (vec.length !== PGVECTOR_EMBEDDING_DIM) {
        throw new AppError(
          "INTERNAL_ERROR",
          `Generated embedding dimension mismatch (${vec.length}).`,
        );
      }
      return vec;
    });

    return {
      embeddings,
      modelName: this.modelName,
    };
  }

  async generate<T = string>(input: GenerateInput): Promise<GenerateResult<T>> {
    if (!input.userPrompt || input.userPrompt.trim().length === 0) {
      throw new AppError(
        "VALIDATION_ERROR",
        "generate() requires a non-empty userPrompt.",
      );
    }
    if (!input.promptVersion || input.promptVersion.trim().length === 0) {
      throw new AppError(
        "VALIDATION_ERROR",
        "generate() requires promptVersion.",
      );
    }

    const chunks = input.contextChunks ?? [];
    const hasChunks = chunks.length > 0;
    const firstChunk = chunks[0];
    const promptDigest = createHash("sha256")
      .update(`${input.task}:${input.language}:${input.promptVersion}:${input.userPrompt}`)
      .digest("hex")
      .slice(0, 8);

    let outputText: string;
    if (input.language === "id") {
      if (hasChunks && firstChunk) {
        const excerpt = firstChunk.content.trim().slice(0, 180);
        const pageTag =
          firstChunk.pageNumber !== undefined
            ? ` (hal. ${firstChunk.pageNumber})`
            : "";
        outputText = `[MockAI ${input.task} #${promptDigest}] Ringkasan berbasis konteks sumber${pageTag}: "${excerpt}". Informasi tambahan di luar potongan sumber tidak tersedia pada konteks yang diberikan.`;
      } else {
        outputText = `[MockAI ${input.task} #${promptDigest}] Informasi tidak mencukupi: tidak ada potongan bukti sumber (contextChunks) yang tersedia untuk memverifikasi klaim ini.`;
      }
    } else if (hasChunks && firstChunk) {
      const excerpt = firstChunk.content.trim().slice(0, 180);
      const pageTag =
        firstChunk.pageNumber !== undefined
          ? ` (p. ${firstChunk.pageNumber})`
          : "";
      outputText = `[MockAI ${input.task} #${promptDigest}] Source-grounded summary${pageTag}: "${excerpt}". Additional details outside the provided chunks are not available in the source context.`;
    } else {
      outputText = `[MockAI ${input.task} #${promptDigest}] Insufficient evidence: no source contextChunks were provided to verify this claim.`;
    }

    const contextText = chunks.map((c) => c.content).join(" ");
    const inputTokens = estimateTokenCount(
      `${input.systemPrompt} ${input.userPrompt} ${contextText}`,
    );
    const outputTokens = estimateTokenCount(outputText);

    return {
      output: outputText as T,
      modelProvider: this.providerName,
      modelName: this.modelName,
      promptVersion: input.promptVersion,
      usage: {
        inputTokens,
        outputTokens,
      },
      latencyMs: 1,
    };
  }
}
