import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { normalizeLocalDatabaseUrl } from "@/infrastructure/database/prisma";
import {
  WorkspaceRepository,
  WorkspaceService,
} from "@/lib/research/workspace";

function loadLocalEnv(): void {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!process.env.DATABASE_URL && fs.existsSync(envPath)) {
    process.loadEnvFile(envPath);
  }
}

loadLocalEnv();

const RUN_ID = randomUUID().replace(/-/g, "").slice(0, 8);
const RUN_TAG = `p25_pg_${RUN_ID}`;

describe("Phase 2.5 Gate 1: Live PostgreSQL Workspace Integration", () => {
  let prisma: PrismaClient;
  let repository: WorkspaceRepository;
  let service: WorkspaceService;

  let connected = false;
  let userAId = "";
  let userBId = "";
  let paperId = "";
  let publishedDeepDiveId = "";
  let draftDeepDiveId = "";
  const createdFileIds: string[] = [];

  beforeAll(async () => {
    const dbUrl = normalizeLocalDatabaseUrl(process.env.DATABASE_URL!);
    prisma = new PrismaClient({ datasourceUrl: dbUrl });
    await prisma.$connect();
    connected = true;

    repository = new WorkspaceRepository(prisma);
    service = new WorkspaceService(repository, prisma);

    const [userA, userB, paper] = await Promise.all([
      prisma.user.create({
        data: {
          email: `${RUN_TAG}_a@example.test`,
          name: `Test User A ${RUN_TAG}`,
        },
      }),
      prisma.user.create({
        data: {
          email: `${RUN_TAG}_b@example.test`,
          name: `Test User B ${RUN_TAG}`,
        },
      }),
      prisma.paper.create({
        data: {
          title: `Phase 2.5 Integration Paper ${RUN_TAG}`,
          doi: `10.9999/knowvia-p25-${RUN_ID}`,
          publicationYear: 2026,
          journalName: "Knowvia Test Journal",
          openAccess: true,
        },
      }),
    ]);

    userAId = userA.id;
    userBId = userB.id;
    paperId = paper.id;

    const [pubDD, draftDD] = await Promise.all([
      prisma.deepDive.create({
        data: {
          slug: `${RUN_TAG}-published`,
          paperId,
          authorId: userAId,
          status: "PUBLISHED",
          defaultLanguage: "en",
          translations: {
            create: {
              language: "en",
              title: `Published DeepDive ${RUN_TAG}`,
              summary: "Integration summary",
            },
          },
        },
      }),
      prisma.deepDive.create({
        data: {
          slug: `${RUN_TAG}-draft`,
          paperId,
          authorId: userAId,
          status: "DRAFT",
          defaultLanguage: "en",
          translations: {
            create: {
              language: "en",
              title: `Draft DeepDive ${RUN_TAG}`,
              summary: "Draft summary",
            },
          },
        },
      }),
    ]);

    publishedDeepDiveId = pubDD.id;
    draftDeepDiveId = draftDD.id;

    const files = await Promise.all([
      prisma.paperFile.create({
        data: {
          paperId,
          storageKey: `tests/${RUN_TAG}/a-clean.pdf`,
          originalFilename: "user-a-clean.pdf",
          mimeType: "application/pdf",
          fileSize: 1024,
          checksumSha256: randomUUID().replace(/-/g, "").repeat(2).slice(0, 64),
          accessType: "USER_UPLOAD",
          scanStatus: "CLEAN",
          extractionStatus: "COMPLETED",
          uploadedBy: userAId,
        },
      }),
      prisma.paperFile.create({
        data: {
          paperId,
          storageKey: `tests/${RUN_TAG}/a-pending.pdf`,
          originalFilename: "user-a-pending.pdf",
          mimeType: "application/pdf",
          fileSize: 2048,
          checksumSha256: randomUUID().replace(/-/g, "").repeat(2).slice(0, 64),
          accessType: "USER_UPLOAD",
          scanStatus: "PENDING",
          extractionStatus: "PENDING",
          uploadedBy: userAId,
        },
      }),
      prisma.paperFile.create({
        data: {
          paperId,
          storageKey: `tests/${RUN_TAG}/a-rejected.pdf`,
          originalFilename: "user-a-rejected.pdf",
          mimeType: "application/pdf",
          fileSize: 4096,
          checksumSha256: randomUUID().replace(/-/g, "").repeat(2).slice(0, 64),
          accessType: "USER_UPLOAD",
          scanStatus: "REJECTED",
          extractionStatus: "PENDING",
          uploadedBy: userAId,
        },
      }),
      prisma.paperFile.create({
        data: {
          paperId,
          storageKey: `tests/${RUN_TAG}/a-oa.pdf`,
          originalFilename: "user-a-oa.pdf",
          mimeType: "application/pdf",
          fileSize: 512,
          checksumSha256: randomUUID().replace(/-/g, "").repeat(2).slice(0, 64),
          accessType: "OPEN_ACCESS",
          scanStatus: "CLEAN",
          extractionStatus: "PENDING",
          uploadedBy: userAId,
        },
      }),
      prisma.paperFile.create({
        data: {
          paperId,
          storageKey: `tests/${RUN_TAG}/b-clean.pdf`,
          originalFilename: "user-b-clean.pdf",
          mimeType: "application/pdf",
          fileSize: 777,
          checksumSha256: randomUUID().replace(/-/g, "").repeat(2).slice(0, 64),
          accessType: "USER_UPLOAD",
          scanStatus: "CLEAN",
          extractionStatus: "PENDING",
          uploadedBy: userBId,
        },
      }),
    ]);

    for (const f of files) {
      createdFileIds.push(f.id);
    }
  });

  afterAll(async () => {
    if (!prisma || !connected) return;
    if (userAId || userBId) {
      await prisma.auditLog.deleteMany({
        where: {
          actorUserId: { in: [userAId, userBId].filter(Boolean) },
        },
      });
    }
    if (createdFileIds.length > 0) {
      await prisma.paperFile.deleteMany({
        where: { id: { in: createdFileIds } },
      });
    }
    const deepDiveIds = [publishedDeepDiveId, draftDeepDiveId].filter(Boolean);
    if (deepDiveIds.length > 0) {
      await prisma.deepDive.deleteMany({
        where: { id: { in: deepDiveIds } },
      });
    }
    if (paperId) {
      await prisma.paper.deleteMany({ where: { id: paperId } });
    }
    if (userAId || userBId) {
      await prisma.user.deleteMany({
        where: { id: { in: [userAId, userBId].filter(Boolean) } },
      });
    }
    await prisma.$disconnect();
  });

  it("handles concurrent bookmarks idempotently and rejects DRAFT DeepDive targets", async () => {
    const results = await Promise.all([
      service.addBookmark(userAId, { paperId }),
      service.addBookmark(userAId, { paperId }),
      service.addBookmark(userAId, { paperId }),
    ]);
    expect(results.every((r) => r.bookmark.paperId === paperId)).toBe(true);

    const bookmarks = await service.listBookmarks(userAId, { type: "PAPER" });
    expect(bookmarks.items).toHaveLength(1);

    await service.addBookmark(userAId, { deepDiveId: publishedDeepDiveId });
    await expect(
      service.addBookmark(userAId, { deepDiveId: draftDeepDiveId }),
    ).rejects.toMatchObject({ statusCode: 404 });

    await expect(
      prisma.$executeRaw`
        INSERT INTO "bookmarks" ("id", "user_id", "paper_id", "deep_dive_id")
        VALUES (${randomUUID()}::uuid, ${userAId}::uuid, ${paperId}::uuid, ${publishedDeepDiveId}::uuid)
      `,
    ).rejects.toThrow();
  });

  it("enforces owner isolation, PRIVATE-only collections, concurrent item inserts, and AuditLog events", async () => {
    const pubReqId = randomUUID();
    const createReqId = randomUUID();
    const deleteReqId = randomUUID();

    await expect(
      service.createCollection(
        userAId,
        { name: "Public Attempt", visibility: "PUBLIC" },
        { requestId: pubReqId },
      ),
    ).rejects.toMatchObject({ statusCode: 400 });

    const created = await service.createCollection(
      userAId,
      {
        name: "My Cohort Collection",
        description: "Private description not audited",
      },
      { requestId: createReqId },
    );
    expect(created.visibility).toBe("PRIVATE");

    await expect(
      service.getCollectionDetail(userBId, created.id, {}),
    ).rejects.toMatchObject({ statusCode: 404 });

    const itemResults = await Promise.all([
      service.addPaperToCollection(userAId, created.id, { paperId }),
      service.addPaperToCollection(userAId, created.id, { paperId }),
    ]);
    expect(itemResults.every((res) => res.item.paperId === paperId)).toBe(true);

    const detail = await service.getCollectionDetail(userAId, created.id, {});
    expect(detail.collection.itemCount).toBe(1);
    expect(detail.items[0]?.paperId).toBe(paperId);

    await service.deleteCollection(userAId, created.id, {
      requestId: deleteReqId,
    });

    const auditRows = await prisma.auditLog.findMany({
      where: { actorUserId: userAId },
      select: { action: true, afterState: true, requestId: true },
    });
    const actions = auditRows.map((a) => a.action);
    expect(actions).toContain("WORKSPACE_COLLECTION_VISIBILITY_REJECTED");
    expect(actions).toContain("WORKSPACE_COLLECTION_CREATED");
    expect(actions).toContain("WORKSPACE_COLLECTION_DELETED");
    expect(auditRows.map((a) => a.requestId)).toEqual(
      expect.arrayContaining([pubReqId, createReqId, deleteReqId]),
    );
    expect(JSON.stringify(auditRows)).not.toContain(
      "Private description not audited",
    );
  });

  it("enforces Notes optimistic concurrency (409 CONFLICT), owner isolation, and SQL XOR", async () => {
    const note = await service.createNote(userAId, {
      deepDiveId: publishedDeepDiveId,
      content: "Initial analysis note",
    });

    const updated = await service.updateNote(userAId, note.id, {
      content: "Second revision",
      expectedUpdatedAt: note.updatedAt,
    });
    expect(updated.content).toBe("Second revision");

    // Replay stale timestamp -> must throw 409 CONFLICT
    await expect(
      service.updateNote(userAId, note.id, {
        content: "Stale overwrite attempt",
        expectedUpdatedAt: note.updatedAt,
      }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      statusCode: 409,
      details: [{ currentUpdatedAt: updated.updatedAt }],
    });

    // User B cannot update or delete User A's note (opaque 404)
    await expect(
      service.updateNote(userBId, note.id, {
        content: "Hijack",
        expectedUpdatedAt: updated.updatedAt,
      }),
    ).rejects.toMatchObject({ statusCode: 404 });

    await expect(
      prisma.$executeRaw`
        INSERT INTO "notes" ("id", "user_id", "paper_id", "deep_dive_id", "content")
        VALUES (${randomUUID()}::uuid, ${userAId}::uuid, ${paperId}::uuid, ${publishedDeepDiveId}::uuid, 'bad')
      `,
    ).rejects.toThrow();
  });

  it("isolates Reading History clear-all per user and scopes My Uploaded PDFs safely", async () => {
    await Promise.all([
      service.recordReadingHistory(userAId, { paperId }),
      service.recordReadingHistory(userAId, { paperId }),
      service.recordReadingHistory(userBId, { paperId }),
    ]);

    const cleared = await service.clearAllReadingHistory(userAId, {
      requestId: randomUUID(),
    });
    expect(cleared.clearedCount).toBe(1);

    const userBHistory = await service.listReadingHistory(userBId, {});
    expect(userBHistory.items).toHaveLength(1);

    const files = await service.listUserUploadedFiles(userAId, {});
    expect(files.items).toHaveLength(2);
    expect(files.items.map((f) => f.originalFilename).sort()).toEqual([
      "user-a-clean.pdf",
      "user-a-pending.pdf",
    ]);
    expect(files.quota.fileCount).toBe(2);
    expect(files.quota.totalBytes).toBe(3072);
    expect(JSON.stringify(files)).not.toContain("storageKey");
    expect(JSON.stringify(files)).not.toContain(`tests/${RUN_TAG}`);
  });
});
