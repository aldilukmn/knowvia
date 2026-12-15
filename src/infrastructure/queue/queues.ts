import { Queue, type ConnectionOptions, type JobsOptions } from "bullmq";
import { getServerEnv } from "@/config/env";
import { parseRedisConnectionOptions } from "@/infrastructure/cache/redis";

export const QUEUE_NAMES = {
  PAPER_INGESTION: "paper-ingestion",
  DOCUMENT_EXTRACTION: "document-extraction",
  EMBEDDING_GENERATION: "embedding-generation",
  PAPER_ANALYSIS: "paper-analysis",
  EDITORIAL_PROCESSING: "editorial-processing",
} as const;

export type KnowviaQueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];

export interface KnowviaJobDataMap {
  [QUEUE_NAMES.PAPER_INGESTION]: {
    paperId?: string;
    doi?: string;
    provider?: string;
    requestedByUserId?: string;
  };
  [QUEUE_NAMES.DOCUMENT_EXTRACTION]: {
    paperId: string;
    paperFileId: string;
    storageKey: string;
  };
  [QUEUE_NAMES.EMBEDDING_GENERATION]: {
    paperId: string;
    paperFileId: string;
    chunkIds?: string[];
  };
  [QUEUE_NAMES.PAPER_ANALYSIS]: {
    analysisRunId: string;
    paperId?: string;
    language: "id" | "en";
  };
  [QUEUE_NAMES.EDITORIAL_PROCESSING]: {
    deepDiveId: string;
    language: "id" | "en";
    triggeredByUserId: string;
  };
}

export interface QueuePolicyConfig {
  concurrency: number;
  attempts: number;
  backoffDelayMs: number;
}

/**
 * Concurrency & exponential retry defaults aligned with blueprint Section 8.
 */
export const QUEUE_CONFIGS: Record<KnowviaQueueName, QueuePolicyConfig> = {
  [QUEUE_NAMES.PAPER_INGESTION]: {
    concurrency: 5,
    attempts: 3,
    backoffDelayMs: 2000,
  },
  [QUEUE_NAMES.DOCUMENT_EXTRACTION]: {
    concurrency: 3,
    attempts: 2,
    backoffDelayMs: 5000,
  },
  [QUEUE_NAMES.EMBEDDING_GENERATION]: {
    concurrency: 3,
    attempts: 3,
    backoffDelayMs: 5000,
  },
  [QUEUE_NAMES.PAPER_ANALYSIS]: {
    concurrency: 2,
    attempts: 2,
    backoffDelayMs: 10000,
  },
  [QUEUE_NAMES.EDITORIAL_PROCESSING]: {
    concurrency: 2,
    attempts: 2,
    backoffDelayMs: 10000,
  },
};

export function getBullMqConnectionOptions(): ConnectionOptions {
  const env = getServerEnv();
  return parseRedisConnectionOptions(env.REDIS_URL, {
    maxRetriesPerRequest: null,
  }) as ConnectionOptions;
}

export function buildDefaultJobOptions(queueName: KnowviaQueueName): JobsOptions {
  const cfg = QUEUE_CONFIGS[queueName];
  return {
    attempts: cfg.attempts,
    backoff: {
      type: "exponential",
      delay: cfg.backoffDelayMs,
    },
    removeOnComplete: {
      count: 100,
    },
    removeOnFail: {
      count: 500,
    },
  };
}

const globalForQueues = globalThis as unknown as {
  __knowviaQueues?: Map<KnowviaQueueName, Queue>;
};

function getQueueCache(): Map<KnowviaQueueName, Queue> {
  if (!globalForQueues.__knowviaQueues) {
    globalForQueues.__knowviaQueues = new Map();
  }
  return globalForQueues.__knowviaQueues;
}

/**
 * Lazily returns a cached BullMQ producer Queue instance without spawning any worker.
 */
export function getQueue<K extends KnowviaQueueName>(
  queueName: K,
  connection: ConnectionOptions = getBullMqConnectionOptions(),
): Queue<KnowviaJobDataMap[K]> {
  const cache = getQueueCache();
  const existing = cache.get(queueName);
  if (existing) {
    return existing as Queue<KnowviaJobDataMap[K]>;
  }

  const queue = new Queue<KnowviaJobDataMap[K]>(queueName, {
    connection,
    defaultJobOptions: buildDefaultJobOptions(queueName),
  });

  cache.set(queueName, queue as unknown as Queue);
  return queue;
}

export async function enqueueJob<K extends KnowviaQueueName>(
  queueName: K,
  data: KnowviaJobDataMap[K],
  options?: {
    jobId?: string;
    queue?: Pick<Queue<KnowviaJobDataMap[K]>, "add">;
  },
): Promise<{ id?: string; queueName: K }> {
  const queue = options?.queue ?? getQueue(queueName);
  const jobName = `${queueName}:job`;
  const job = await (
    queue as unknown as {
      add: (
        name: string,
        payload: KnowviaJobDataMap[K],
        opts?: JobsOptions,
      ) => Promise<{ id?: string }>;
    }
  ).add(jobName, data, options?.jobId ? { jobId: options.jobId } : undefined);

  return {
    id: job.id,
    queueName,
  };
}

export async function closeAllQueues(): Promise<void> {
  const cache = globalForQueues.__knowviaQueues;
  if (!cache) {
    return;
  }
  await Promise.all(Array.from(cache.values()).map((queue) => queue.close()));
  cache.clear();
}
