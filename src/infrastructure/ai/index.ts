import { getServerEnv } from "@/config/env";
import { AppError } from "@/lib/errors/app-error";
import type { AIProvider } from "./ai-provider.interface";
import { MockAIProvider } from "./mock-ai.provider";

export type {
  AIContextChunk,
  AIProvider,
  AITaskType,
  EmbedInput,
  EmbedResult,
  GenerateInput,
  GenerateResult,
} from "./ai-provider.interface";
export {
  MockAIProvider,
  buildDeterministicEmbedding,
} from "./mock-ai.provider";

export function getAIProvider(
  overrideProvider?: "mock" | "openai" | "anthropic" | "gemini",
): AIProvider {
  const env = getServerEnv();
  const provider = overrideProvider ?? env.AI_PROVIDER;

  if (provider === "mock") {
    return new MockAIProvider(env.AI_MODEL_DEFAULT);
  }

  throw new AppError(
    "SERVICE_UNAVAILABLE",
    `AI provider '${provider}' is not enabled yet (Phase 3 integration). Use AI_PROVIDER=mock.`,
  );
}
