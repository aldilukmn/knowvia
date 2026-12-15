import type { S3Client } from "@aws-sdk/client-s3";
import { describe, expect, it, vi } from "vitest";
import { MockAIProvider } from "@/infrastructure/ai/mock-ai.provider";
import { PGVECTOR_EMBEDDING_DIM } from "@/infrastructure/database/pgvector.repository";
import {
  QUEUE_CONFIGS,
  QUEUE_NAMES,
  buildDefaultJobOptions,
  enqueueJob,
} from "@/infrastructure/queue/queues";
import {
  S3StorageAdapter,
  validateStorageKey,
} from "@/infrastructure/storage/s3-storage.adapter";
import { AppError } from "@/lib/errors/app-error";
import { createKnowviaWorkers, shutdownWorkers } from "@/jobs/worker";

describe("Storage Adapter, BullMQ Skeleton & MockAIProvider (Phase 1.5)", () => {
  it("handles S3 upload, delete, exists, signed URLs, and safe error wrapping", async () => {
    expect(() => validateStorageKey("data:application/pdf;base64,AAA")).toThrow(
      AppError,
    );
    expect(() => validateStorageKey("../etc/passwd")).toThrow(AppError);

    const sendMock = vi
      .fn()
      .mockResolvedValueOnce({ ETag: '"etag-123"' }) // uploadObject
      .mockResolvedValueOnce({}) // objectExists true
      .mockRejectedValueOnce({ $metadata: { httpStatusCode: 404 }, name: "NotFound" }) // objectExists false
      .mockResolvedValueOnce({}) // deleteObject
      .mockRejectedValueOnce(new Error("MinIO unreachable")); // upload failure

    const signUrlMock = vi
      .fn()
      .mockResolvedValue("http://127.0.0.1:9000/knowvia-uploads/sample.pdf?X-Amz-Signature=abc");

    const adapter = new S3StorageAdapter({
      config: {
        endpoint: "http://localhost:9000",
        region: "us-east-1",
        accessKeyId: "minio_key",
        secretAccessKey: "minio_secret_dev",
        forcePathStyle: true,
        uploadsBucket: "knowvia-uploads",
        mediaBucket: "knowvia-media",
      },
      client: { send: sendMock } as unknown as S3Client,
      signUrl: signUrlMock,
    });

    const uploadRes = await adapter.uploadObject({
      bucket: "uploads",
      storageKey: "papers/2026/sample.pdf",
      body: Buffer.from("%PDF-1.7"),
      contentType: "application/pdf",
    });
    expect(uploadRes).toEqual({
      bucketName: "knowvia-uploads",
      storageKey: "papers/2026/sample.pdf",
      etag: '"etag-123"',
    });

    expect(
      await adapter.objectExists({
        bucket: "uploads",
        storageKey: "papers/2026/sample.pdf",
      }),
    ).toBe(true);

    expect(
      await adapter.objectExists({
        bucket: "uploads",
        storageKey: "papers/2026/missing.pdf",
      }),
    ).toBe(false);

    await adapter.deleteObject({
      bucket: "uploads",
      storageKey: "papers/2026/sample.pdf",
    });
    expect(sendMock).toHaveBeenCalledTimes(4);

    const signed = await adapter.getSignedDownloadUrl({
      bucket: "uploads",
      storageKey: "papers/2026/sample.pdf",
      expiresInSeconds: 300,
    });
    expect(signed).toContain("knowvia-uploads/sample.pdf");
    expect(signUrlMock).toHaveBeenCalledTimes(1);

    await expect(
      adapter.uploadObject({
        bucket: "media",
        storageKey: "covers/fail.png",
        body: Buffer.from("x"),
        contentType: "image/png",
      }),
    ).rejects.toThrow(AppError);
  });

  it("configures all 5 BullMQ queues, producer enqueue, and isolated worker lifecycle", async () => {
    expect(Object.values(QUEUE_NAMES)).toEqual([
      "paper-ingestion",
      "document-extraction",
      "embedding-generation",
      "paper-analysis",
      "editorial-processing",
    ]);

    expect(QUEUE_CONFIGS[QUEUE_NAMES.PAPER_ANALYSIS]).toEqual({
      concurrency: 2,
      attempts: 2,
      backoffDelayMs: 10000,
    });

    expect(buildDefaultJobOptions(QUEUE_NAMES.PAPER_INGESTION)).toMatchObject({
      attempts: 3,
      backoff: { type: "exponential", delay: 2000 },
    });

    const addMock = vi.fn().mockResolvedValue({ id: "job-001" });
    const queued = await enqueueJob(
      QUEUE_NAMES.PAPER_ANALYSIS,
      { analysisRunId: "run-1", paperId: "paper-1", language: "id" },
      { queue: { add: addMock } },
    );
    expect(queued).toEqual({
      id: "job-001",
      queueName: "paper-analysis",
    });
    expect(addMock).toHaveBeenCalledWith(
      "paper-analysis:job",
      { analysisRunId: "run-1", paperId: "paper-1", language: "id" },
      undefined,
    );

    // Instantiate non-autorun workers using inert connection options and close cleanly
    const workers = createKnowviaWorkers({
      autorun: false,
      connection: { host: "127.0.0.1", port: 6379, lazyConnect: true } as never,
    });
    expect(workers).toHaveLength(5);
    await shutdownWorkers(workers);
  });

  it("generates deterministic 1536-dim MockAIProvider embeddings and grounded responses", async () => {
    const provider = new MockAIProvider("mock-research-v1");

    const emb1 = await provider.embed({
      texts: ["Distributed retrieval practice in STEM education"],
    });
    const emb2 = await provider.embed({
      texts: ["Distributed retrieval practice in STEM education"],
    });
    const embDiff = await provider.embed({
      texts: ["Urban tree canopy heat stress mitigation"],
    });

    expect(emb1.modelName).toBe("mock-research-v1");
    expect(emb1.embeddings[0]).toHaveLength(PGVECTOR_EMBEDDING_DIM);
    expect(emb1.embeddings[0]).toEqual(emb2.embeddings[0]);
    expect(emb1.embeddings[0]).not.toEqual(embDiff.embeddings[0]);

    const norm = Math.sqrt(
      (emb1.embeddings[0] ?? []).reduce((sum, v) => sum + v * v, 0),
    );
    expect(norm).toBeCloseTo(1, 3);

    await expect(provider.embed({ texts: [] })).rejects.toThrow(AppError);
    await expect(provider.embed({ texts: ["   "] })).rejects.toThrow(AppError);

    const grounded = await provider.generate({
      task: "ASK_PAPER",
      language: "id",
      promptVersion: "v1.0.0",
      systemPrompt: "Cite source chunks only.",
      userPrompt: "Berapa skor minggu ke-12?",
      contextChunks: [
        {
          id: "chunk-1",
          pageNumber: 6,
          content: "The retrieval cohort scored 79.4% at week 12.",
        },
      ],
    });
    expect(grounded.modelProvider).toBe("mock");
    expect(grounded.output).toContain("hal. 6");
    expect(grounded.output).toContain("79.4%");

    const missing = await provider.generate({
      task: "ASK_PAPER",
      language: "en",
      promptVersion: "v1.0.0",
      systemPrompt: "Cite source chunks only.",
      userPrompt: "What was the salary impact?",
      contextChunks: [],
    });
    expect(missing.output).toMatch(/Insufficient evidence/i);
  });
});
