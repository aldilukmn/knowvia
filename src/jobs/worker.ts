import { pathToFileURL } from "node:url";
import { Worker, type ConnectionOptions, type Job } from "bullmq";
import { sanitizeRedisErrorMessage } from "@/infrastructure/cache/redis";
import {
  QUEUE_CONFIGS,
  QUEUE_NAMES,
  getBullMqConnectionOptions,
  getQueue,
  type KnowviaQueueName,
} from "@/infrastructure/queue/queues";
import { terminateAllActiveExtractionChildren } from "@/infrastructure/files/pdf-extraction-runner";
import { logger } from "@/lib/logger";
import { EXTRACTION_RECONCILE_INTERVAL_MS } from "@/lib/research/extraction/extraction-limits";
import { RECONCILE_INTERVAL_MS } from "@/lib/research/files/file-limits";
import {
  createDocumentExtractionHandler,
  handleTerminalExtractionFailure,
} from "./handlers/document-extraction.handler";
import {
  createPaperIngestionHandler,
  recordTerminalScanFailureAudit,
} from "./handlers/paper-ingestion.handler";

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

export async function registerReconcileJobScheduler(
  connection: ConnectionOptions = getBullMqConnectionOptions(),
): Promise<void> {
  const queue = getQueue(QUEUE_NAMES.PAPER_INGESTION, connection);
  await queue.upsertJobScheduler(
    "reconcile-pending-scans",
    { every: RECONCILE_INTERVAL_MS },
    {
      name: "RECONCILE_PENDING_SCANS",
      data: { kind: "RECONCILE_PENDING_SCANS" },
      opts: {
        attempts: 1,
        removeOnComplete: { count: 20 },
        removeOnFail: { count: 50 },
      },
    },
  );

  const extractionQueue = getQueue(QUEUE_NAMES.DOCUMENT_EXTRACTION, connection);
  await extractionQueue.upsertJobScheduler(
    "reconcile-pending-extractions",
    { every: EXTRACTION_RECONCILE_INTERVAL_MS },
    {
      name: "RECONCILE_PENDING_EXTRACTIONS",
      data: { kind: "RECONCILE_PENDING_EXTRACTIONS" },
      opts: {
        attempts: 1,
        removeOnComplete: { count: 20 },
        removeOnFail: { count: 50 },
      },
    },
  );

  await extractionQueue.upsertJobScheduler(
    "reconcile-pending-chunks",
    { every: EXTRACTION_RECONCILE_INTERVAL_MS },
    {
      name: "RECONCILE_PENDING_CHUNKS",
      data: { kind: "RECONCILE_PENDING_CHUNKS" },
      opts: {
        attempts: 1,
        removeOnComplete: { count: 20 },
        removeOnFail: { count: 50 },
      },
    },
  );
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

  const defaultHandlers: KnowviaWorkerHandlers = {
    [QUEUE_NAMES.PAPER_INGESTION]: createPaperIngestionHandler(),
    [QUEUE_NAMES.DOCUMENT_EXTRACTION]: createDocumentExtractionHandler(),
  };

  return queueNames.map((queueName) => {
    const policy = QUEUE_CONFIGS[queueName];
    const processor =
      options.handlers?.[queueName] ??
      defaultHandlers[queueName] ??
      createSkeletonProcessor(queueName);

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

      if (queueName === QUEUE_NAMES.PAPER_INGESTION) {
        void recordTerminalScanFailureAudit(job, err);
      } else if (queueName === QUEUE_NAMES.DOCUMENT_EXTRACTION) {
        void handleTerminalExtractionFailure(job, err);
      }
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
  await terminateAllActiveExtractionChildren();
  await Promise.allSettled(workers.map((worker) => worker.close()));
}

async function startReconcileSchedulerWithRetry(
  maxAttempts: number = 5,
): Promise<void> {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await registerReconcileJobScheduler();
      logger.info(
        { intervalMs: RECONCILE_INTERVAL_MS },
        "Registered single BullMQ reconciler Job Scheduler",
      );
      return;
    } catch (error) {
      logger.warn(
        {
          attempt,
          maxAttempts,
          error: sanitizeRedisErrorMessage(error),
        },
        "Failed to register BullMQ reconciler Job Scheduler at startup",
      );
      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
      }
    }
  }
}

function startWorkerRuntime(): void {
  const workers = createKnowviaWorkers();
  void startReconcileSchedulerWithRetry();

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
