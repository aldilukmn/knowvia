import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { normalizeLocalDatabaseUrl } from "@/infrastructure/database/prisma";
import { S3StorageAdapter } from "@/infrastructure/storage/s3-storage.adapter";
import { GET as mediaGet, HEAD as mediaHead } from "@/app/media/[...key]/route";
import { GET as sitemapIndexGet } from "@/app/sitemap.xml/route";
import { GET as sitemapPartitionGet } from "@/app/sitemaps/[id]/route";
import {
  GET as externalPreviewGet,
  POST as externalIngestPost,
} from "@/app/api/v1/papers/external/[provider]/[...externalId]/route";

function loadLocalEnv(): void {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!process.env.DATABASE_URL && fs.existsSync(envPath)) {
    process.loadEnvFile(envPath);
  }
}

loadLocalEnv();

const RUN_ID = randomUUID().replace(/-/g, "").slice(0, 8);
const VALID_PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

describe("Phase 2.4D Integration: Public Media Auth, Sitemap, & External Preview", () => {
  let prisma: PrismaClient;
  const storage = new S3StorageAdapter();
  const createdMediaKeys: string[] = [];
  const createdDeepDiveIds: string[] = [];
  const createdPaperIds: string[] = [];

  beforeAll(async () => {
    prisma = new PrismaClient({
      datasourceUrl: normalizeLocalDatabaseUrl(process.env.DATABASE_URL!),
    });
    await prisma.$connect();
  });

  afterAll(async () => {
    for (const ddId of createdDeepDiveIds) {
      await prisma.deepDive.deleteMany({ where: { id: ddId } }).catch(() => undefined);
    }
    for (const paperId of createdPaperIds) {
      await prisma.paper.deleteMany({ where: { id: paperId } }).catch(() => undefined);
    }
    for (const key of createdMediaKeys) {
      await storage.deleteObject({ bucket: "media", storageKey: key }).catch(() => undefined);
    }
    await prisma.$disconnect();
  });

  it("enforces fail-closed /media/[...key] authorization strictly on PUBLISHED Deep Dive assets with real MinIO + PostgreSQL", async () => {
    const coverKey = `deep-dives/phase-24d-cover-${RUN_ID}.png`;
    const orphanKey = `deep-dives/phase-24d-orphan-${RUN_ID}.png`;
    createdMediaKeys.push(coverKey, orphanKey);

    await storage.uploadObject({
      bucket: "media",
      storageKey: coverKey,
      body: VALID_PNG_BYTES,
      contentType: "image/png",
    });
    await storage.uploadObject({
      bucket: "media",
      storageKey: orphanKey,
      body: VALID_PNG_BYTES,
      contentType: "image/png",
    });

    // 1. Orphan object in knowvia-media MUST return 404
    const orphanRes = await mediaGet(
      new NextRequest(`http://127.0.0.1:3000/media/${orphanKey}`),
      { params: Promise.resolve({ key: orphanKey.split("/") }) },
    );
    expect(orphanRes.status).toBe(404);

    // 2. Attach coverKey to a DRAFT DeepDive -> STILL 404
    const draftSlug = `phase-24d-media-auth-${RUN_ID}`;
    const dd = await prisma.deepDive.create({
      data: {
        slug: draftSlug,
        status: "DRAFT",
        coverImage: coverKey,
        paperId: "50000000-0000-4000-8000-000000000001",
        authorId: "20000000-0000-4000-8000-000000000002",
      },
    });
    createdDeepDiveIds.push(dd.id);

    const draftRes = await mediaGet(
      new NextRequest(`http://127.0.0.1:3000/media/${coverKey}`),
      { params: Promise.resolve({ key: coverKey.split("/") }) },
    );
    expect(draftRes.status).toBe(404);

    // 3. Publish DeepDive -> GET and HEAD return 200 with hardening headers and short public cache
    await prisma.deepDive.update({
      where: { id: dd.id },
      data: {
        status: "PUBLISHED",
        publishedAt: new Date(),
      },
    });

    const publishedRes = await mediaGet(
      new NextRequest(`http://127.0.0.1:3000/media/${coverKey}`),
      { params: Promise.resolve({ key: coverKey.split("/") }) },
    );
    expect(publishedRes.status).toBe(200);
    expect(publishedRes.headers.get("content-type")).toBe("image/png");
    expect(publishedRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(publishedRes.headers.get("content-security-policy")).toBe("default-src 'none'");
    expect(publishedRes.headers.get("cache-control")).toBe(
      "public, max-age=60, s-maxage=300, stale-while-revalidate=60",
    );
    const bytes = Buffer.from(await publishedRes.arrayBuffer());
    expect(bytes.equals(VALID_PNG_BYTES)).toBe(true);

    const headRes = await mediaHead(
      new NextRequest(`http://127.0.0.1:3000/media/${coverKey}`, { method: "HEAD" }),
      { params: Promise.resolve({ key: coverKey.split("/") }) },
    );
    expect(headRes.status).toBe(200);
    expect(headRes.headers.get("content-type")).toBe("image/png");
    expect((await headRes.arrayBuffer()).byteLength).toBe(0);

    // 4. Archive / unpublish -> immediately returns 404 on subsequent request
    await prisma.deepDive.update({
      where: { id: dd.id },
      data: { status: "ARCHIVED" },
    });

    const archivedRes = await mediaGet(
      new NextRequest(`http://127.0.0.1:3000/media/${coverKey}`),
      { params: Promise.resolve({ key: coverKey.split("/") }) },
    );
    expect(archivedRes.status).toBe(404);
  });

  it("generates live PostgreSQL sitemap index and URL partitions without missing seeded entities", async () => {
    const indexRes = await sitemapIndexGet(
      new NextRequest("http://127.0.0.1:3000/sitemap.xml"),
    );
    expect(indexRes.status).toBe(200);
    expect(indexRes.headers.get("content-type")).toContain("application/xml");
    const indexXml = await indexRes.text();
    expect(indexXml).toContain("<sitemapindex");
    expect(indexXml).toContain("/sitemaps/0.xml");

    const partRes = await sitemapPartitionGet(
      new NextRequest("http://127.0.0.1:3000/sitemaps/0.xml"),
      { params: Promise.resolve({ id: "0.xml" }) },
    );
    expect(partRes.status).toBe(200);
    const partXml = await partRes.text();
    const expectedBase = (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
    expect(partXml).toContain("<urlset");
    expect(partXml).toContain(`${expectedBase}/id`);
    expect(partXml).toContain("/id/topics/climate-sustainability");
    expect(partXml).toContain("/id/deep-dive/spaced-retrieval-long-term-retention");
    expect(partXml).toContain("/en/papers/50000000-0000-4000-8000-000000000001");
    expect(partXml).toContain("/id/papers/50000000-0000-4000-8000-000000000003");
    expect(partXml).toContain('hreflang="x-default"');

    // Invalid partition returns 404
    const missingPartRes = await sitemapPartitionGet(
      new NextRequest("http://127.0.0.1:3000/sitemaps/999.xml"),
      { params: Promise.resolve({ id: "999.xml" }) },
    );
    expect(missingPartRes.status).toBe(404);
  });

  it("keeps external preview GET strictly read-only and blocks cross-origin POST persistence", async () => {
    const prevMockFlag = process.env.KNOWVIA_E2E_MOCK_PROVIDERS;
    process.env.KNOWVIA_E2E_MOCK_PROVIDERS = "1";

    try {
      const beforeCount = await prisma.paper.count();

      const previewRes = await externalPreviewGet(
        new NextRequest("http://127.0.0.1:3000/api/v1/papers/external/OPENALEX/W990001001"),
        { params: Promise.resolve({ provider: "OPENALEX", externalId: ["W990001001"] }) },
      );
      expect(previewRes.status).toBe(200);

      const afterGetCount = await prisma.paper.count();
      expect(afterGetCount).toBe(beforeCount);

      const crossOriginPost = await externalIngestPost(
        new NextRequest("http://127.0.0.1:3000/api/v1/papers/external/OPENALEX/W990001001", {
          method: "POST",
          headers: { Origin: "https://attacker.example" },
          body: "{}",
        }),
        { params: Promise.resolve({ provider: "OPENALEX", externalId: ["W990001001"] }) },
      );
      expect(crossOriginPost.status).toBe(403);
      expect(await prisma.paper.count()).toBe(beforeCount);
    } finally {
      if (prevMockFlag === undefined) {
        delete process.env.KNOWVIA_E2E_MOCK_PROVIDERS;
      } else {
        process.env.KNOWVIA_E2E_MOCK_PROVIDERS = prevMockFlag;
      }
    }
  });
});
