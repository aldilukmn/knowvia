export type AITaskType =
  | "PAPER_ANALYSIS"
  | "ASK_PAPER"
  | "COMPARISON"
  | "EDITORIAL_DRAFT";

export interface AIContextChunk {
  id: string;
  pageNumber?: number;
  content: string;
}

export interface GenerateInput {
  task: AITaskType;
  language: "id" | "en";
  promptVersion: string;
  systemPrompt: string;
  userPrompt: string;
  contextChunks?: readonly AIContextChunk[];
  outputSchema?: unknown;
}

export interface GenerateResult<T = string> {
  output: T;
  modelProvider: string;
  modelName: string;
  promptVersion: string;
  usage: {
    inputTokens: number;
    outputTokens: number;
  };
  latencyMs: number;
}

export interface EmbedInput {
  texts: readonly string[];
}

export interface EmbedResult {
  embeddings: number[][];
  modelName: string;
}

export interface AIProvider {
  readonly providerName: string;
  generate<T = string>(input: GenerateInput): Promise<GenerateResult<T>>;
  embed(input: EmbedInput): Promise<EmbedResult>;
}
