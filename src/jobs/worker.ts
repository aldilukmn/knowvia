import { pathToFileURL } from "node:url";
import { Worker, type ConnectionOptions, type Job } from "bullmq";
import { sanitizeRedisErrorMessage } from "@/infrastructure/cache/redis";
import {
  QUEUE_CONFIGS,
  QUEUE_NAMES,
  getBullMqConnectionOptions,
  type KnowviaQueueName,
} from "@/infrastructure/queue/queues";
import { logger } from "@/lib/logger";

export type KnowviaWorkerHandler = (job: Job) => Promise<unknown>;

export type KnowviaWorkerHandlers = Partial<
  Record<KnowviaQueueName, KnowviaWorkerHandler>
>;

export interface CreateWorkersOptions {
  connection?: ConnectionOptions;
  handlers?: KnowviaWorkerHandlers;
  autorun?: boolean;
}

function createSkeletonProcessor(queueName: KnowviaQueueName): KnowviaWorkerHandler {
  return async (job: Job) => {
    logger.info(
      {
        queueName,
        jobId: job.id,
        attempt: job.attemptsMade + 1,
      },
      "Skeleton worker received job (pipeline handler deferred to Phase 2-4)",
    );
    return { status: "SKELETON_ACKNOWLEDGED", queueName, jobId: job.id };
  };
}

/**
 * Instantiates isolated BullMQ workers for background processing.
 * Intended exclusively for the standalone worker process (`src/jobs/worker.ts`),
 * never imported into Next.js web routes.
 */
export function createKnowviaWorkers(
  options: CreateWorkersOptions = {},
): Worker[] {
  const connection = options.connection ?? getBullMqConnectionOptions();
  const queueNames = Object.values(QUEUE_NAMES) as KnowviaQueueName[];

  return queueNames.map((queueName) => {
    const policy = QUEUE_CONFIGS[queueName];
    const processor =
      options.handlers?.[queueName] ?? createSkeletonProcessor(queueName);

    const worker = new Worker(queueName, processor, {
      connection,
      concurrency: policy.concurrency,
      ...(options.autorun !== undefined ? { autorun: options.autorun } : {}),
    });

    worker.on("failed", (job, err) => {
      logger.error(
        {
          queueName,
          jobId: job?.id,
          attemptsMade: job?.attemptsMade,
          error: sanitizeRedisErrorMessage(err),
        },
        "BullMQ job failed",
      );
    });

    worker.on("error", (err) => {
      logger.error(
        {
          queueName,
          error: sanitizeRedisErrorMessage(err),
        },
        "BullMQ worker error",
      );
    });

    return worker;
  });
}

export async function shutdownWorkers(workers: readonly Worker[]): Promise<void> {
  logger.info({ count: workers.length }, "Shutting down Knowvia BullMQ workers");
  await Promise.allSettled(workers.map((worker) => worker.close()));
}

function startWorkerRuntime(): void {
  const workers = createKnowviaWorkers();
  logger.info(
    { queues: Object.values(QUEUE_NAMES) },
    "Knowvia BullMQ workers started",
  );

  let shuttingDown = false;
  const handleSignal = async (signal: string) => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    logger.info({ signal }, "Received shutdown signal");
    await shutdownWorkers(workers);
    process.exit(0);
  };

  process.on("SIGINT", () => {
    void handleSignal("SIGINT");
  });
  process.on("SIGTERM", () => {
    void handleSignal("SIGTERM");
  });
}

const invokedPath = process.argv[1];
if (invokedPath && import.meta.url === pathToFileURL(invokedPath).href) {
  startWorkerRuntime();
}
