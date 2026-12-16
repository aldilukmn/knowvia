import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { PDFDocument } from "pdf-lib";
import { expect, test } from "@playwright/test";

const SEEDED_PAPER_ID = "50000000-0000-4000-8000-000000000001";

const VIEWPORTS = [
  { width: 375, height: 812 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
] as const;

function normalizeLocalUrl(rawUrl: string): string {
  if (process.platform !== "win32") return rawUrl;
  try {
    const u = new URL(rawUrl);
    if (u.hostname.toLowerCase() === "localhost") {
      u.hostname = "127.0.0.1";
      return u.toString();
    }
  } catch {
    return rawUrl;
  }
  return rawUrl;
}

function loadDatabaseUrl(): string | null {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!process.env.DATABASE_URL && fs.existsSync(envPath)) {
    process.loadEnvFile(envPath);
  }
  return process.env.DATABASE_URL ? normalizeLocalUrl(process.env.DATABASE_URL) : null;
}

async function createSamplePdfBytes(text: string): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  page.drawText(text, { x: 48, y: 760, size: 16 });
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

test.describe("Knowvia Phase 2.4D: Public Discovery, SEO Foundation & Document Workspace", () => {
  test("verifies raw SSR SEO, robots.txt, partitioned sitemaps, media 404, and real 404 responses", async ({
    request,
  }) => {
    // 1. robots.txt
    const robotsRes = await request.get("/robots.txt");
    expect(robotsRes.status()).toBe(200);
    const robotsBody = await robotsRes.text();
    expect(robotsBody).toContain("Disallow: /api/");
    expect(robotsBody).toContain("Sitemap:");

    // 2. Sitemap index & first partition
    const sitemapIndexRes = await request.get("/sitemap.xml");
    expect(sitemapIndexRes.status()).toBe(200);
    expect(sitemapIndexRes.headers()["content-type"]).toContain("application/xml");
    const indexXml = await sitemapIndexRes.text();
    expect(indexXml).toContain("/sitemaps/0.xml");

    const partitionRes = await request.get("/sitemaps/0.xml");
    expect(partitionRes.status()).toBe(200);
    const partitionXml = await partitionRes.text();
    expect(partitionXml).toContain("/id/topics/climate-sustainability");
    expect(partitionXml).toContain("/id/deep-dive/spaced-retrieval-long-term-retention");
    expect(partitionXml).toContain(`/en/papers/${SEEDED_PAPER_ID}`);
    expect(partitionXml).toContain("/id/papers/50000000-0000-4000-8000-000000000003");

    // 3. Raw SSR HTML tags on Explore, Deep Dive, Topic, and Paper Detail
    const exploreHtml = await (await request.get("/id")).text();
    expect(exploreHtml).toMatch(/<link[^>]+rel="canonical"[^>]+href="http:\/\/(127\.0\.0\.1|localhost):3000\/id"/i);
    expect(exploreHtml).toMatch(/hreflang="id"/i);
    expect(exploreHtml).toMatch(/hreflang="en"/i);
    expect(exploreHtml).toMatch(/hreflang="x-default"/i);

    const paperHtml = await (await request.get(`/id/papers/${SEEDED_PAPER_ID}`)).text();
    expect(paperHtml).toMatch(/application\/ld\+json/i);
    expect(paperHtml).toContain("ScholarlyArticle");
    expect(paperHtml).toContain("citation_title");
    // Privacy invariant: NEVER embed PaperFile or presigned S3 signatures in SSR HTML
    expect(paperHtml).not.toContain("X-Amz-Signature");

    // 4. Non-indexable pages strictly output noindex, nofollow
    const loginHtml = await (await request.get("/id/login")).text();
    expect(loginHtml).toMatch(/<meta[^>]+name="robots"[^>]+content="[^"]*noindex[^"]*nofollow/i);

    const externalHtml = await (
      await request.get("/id/papers/external/OPENALEX/W990001001")
    ).text();
    expect(externalHtml).toMatch(/<meta[^>]+name="robots"[^>]+content="[^"]*noindex[^"]*nofollow/i);

    // 5. Real HTTP 404 (never soft-200) + media unauthorized 404
    const notFoundRes = await request.get("/id/route-that-does-not-exist-24d");
    expect(notFoundRes.status()).toBe(404);

    const media404 = await request.get("/media/deep-dives/does-not-exist-24d.png");
    expect(media404.status()).toBe(404);
  });

  test("renders canonical Topic & Deep Dive Catalog across 7 viewports, ID/EN, and Light/Dark themes", async ({
    page,
  }) => {
    for (const vp of VIEWPORTS) {
      await page.setViewportSize(vp);
      await page.goto("/id/topics/climate-sustainability", {
        waitUntil: "networkidle",
      });

      const hasOverflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth,
      );
      expect(hasOverflow, `Horizontal overflow at ${vp.width}x${vp.height}`).toBe(
        false,
      );
    }

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/id/deep-dive", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      /Deep Dive/i,
    );
    await expect(
      page.getByTestId("deep-dive-card-spaced-retrieval-long-term-retention"),
    ).toBeVisible();

    // Switch to English & Dark theme
    await page.locator("header").getByRole("link", { name: "EN" }).click();
    await page.waitForURL("**/en/deep-dive");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");

    await page.evaluate(() => {
      localStorage.setItem("knowvia-theme", "dark");
    });
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.locator("html")).toHaveClass(/dark/);
  });

  test("enforces upload scan gate, renders PDF via PdfReaderPanel canvas + chunks jump, and isolates private files across users", async ({
    browser,
    page,
    request,
  }) => {
    const dbUrl = loadDatabaseUrl();
    expect(dbUrl).toBeTruthy();
    const prisma = new PrismaClient({ datasourceUrl: dbUrl! });
    await prisma.$connect();

    const suffix = randomUUID().replace(/-/g, "").slice(0, 8);
    const ownerEmail = `e2e-24d-owner-${suffix}@knowvia.test`;
    const otherEmail = `e2e-24d-other-${suffix}@knowvia.test`;
    const testPassword = `KnowviaTest!${suffix}`;
    const createdUserIds: string[] = [];
    const createdFileIds: string[] = [];

    try {
      // Register Owner & Other user via real registration endpoint
      for (const email of [ownerEmail, otherEmail]) {
        const regRes = await request.post("/api/v1/auth/register", {
          data: { name: "E2E Tester", email, password: testPassword },
        });
        expect(regRes.status()).toBe(201);
        const regBody = (await regRes.json()) as { data?: { user?: { id?: string } } };
        if (regBody.data?.user?.id) {
          createdUserIds.push(regBody.data.user.id);
        }
      }

      // Sign in as Owner via UI login form
      await page.goto("/id/login", { waitUntil: "networkidle" });
      await page.locator('input[type="email"]').fill(ownerEmail);
      await page.locator('input[type="password"]').fill(testPassword);
      await page.locator('button[type="submit"]').click();
      await page.waitForURL((url) => url.pathname === "/id" || url.pathname === "/en");

      // Navigate to Paper Detail
      await page.goto(`/id/papers/${SEEDED_PAPER_ID}`, { waitUntil: "networkidle" });
      await expect(page.getByTestId("paper-document-workspace")).toBeVisible();
      await expect(page.getByTestId("workspace-upload-form")).toBeVisible();

      // Upload synthetic PDF as Owner with rightsAttested checked
      const tmpPdfPath = path.resolve(
        process.cwd(),
        `tmp-e2e-upload-${suffix}.pdf`,
      );
      const pdfBytes = await createSamplePdfBytes(`Knowvia E2E PDF ${suffix}`);
      fs.writeFileSync(tmpPdfPath, pdfBytes);

      try {
        await page
          .getByTestId("workspace-upload-file-input")
          .setInputFiles(tmpPdfPath);
        await page.getByTestId("workspace-upload-rights-checkbox").click();
        await page.getByTestId("workspace-upload-submit").click();

        await expect(
          page.getByTestId("workspace-feedback-banner"),
        ).toBeVisible();
      } finally {
        if (fs.existsSync(tmpPdfPath)) {
          fs.unlinkSync(tmpPdfPath);
        }
      }

      // Inspect newly created PaperFile row owned by ownerEmail
      const ownerRecord = await prisma.user.findUnique({
        where: { email: ownerEmail },
        select: { id: true },
      });
      expect(ownerRecord).toBeTruthy();

      const uploadedFile = await prisma.paperFile.findFirst({
        where: {
          paperId: SEEDED_PAPER_ID,
          uploadedBy: ownerRecord!.id,
        },
        orderBy: { createdAt: "desc" },
      });
      expect(uploadedFile).toBeTruthy();
      createdFileIds.push(uploadedFile!.id);
      expect(uploadedFile!.scanStatus).toBe("PENDING");

      // PENDING badge visible and access URL strictly denied (409)
      await expect(
        page.getByTestId(`paper-file-scan-badge-${uploadedFile!.id}`),
      ).toBeVisible();
      const pendingAccessRes = await page.request.get(
        `/api/v1/papers/${SEEDED_PAPER_ID}/files/${uploadedFile!.id}/access?disposition=inline`,
      );
      expect(pendingAccessRes.status()).toBe(409);

      // Promote uploaded file to CLEAN + COMPLETED with a source-anchored PaperChunk for reader & chunks E2E verification
      await prisma.paperFile.update({
        where: { id: uploadedFile!.id },
        data: {
          scanStatus: "CLEAN",
          scannedAt: new Date(),
          extractionStatus: "COMPLETED",
          extractionMethod: "TEXT_LAYER",
          extractedAt: new Date(),
          extractionMetadata: {
            version: 1,
            pageCount: 1,
            textLayerPages: 1,
            ocrPages: 0,
            emptyPages: 0,
            failedPages: 0,
            pendingOcrPages: 0,
            lowConfidencePages: 0,
            avgOcrConfidence: null,
            usableCharsTotal: 32,
            chunking: {
              status: "COMPLETED",
              chunkCount: 1,
              totalChunkChars: 32,
              chunkerVersion: "v1",
              partialCoverage: false,
              chunkedAt: new Date().toISOString(),
              chunkError: null,
            },
          },
        },
      });

      await prisma.paperChunk.create({
        data: {
          paperId: SEEDED_PAPER_ID,
          paperFileId: uploadedFile!.id,
          chunkIndex: 0,
          content: `Knowvia E2E verified chunk text ${suffix}`,
          pageNumber: 1,
          section: "Results",
          metadata: {
            chunkerVersion: "v1",
            tokenCount: 8,
            startPage: 1,
            endPage: 1,
            headingFull: "Results",
            blockType: "paragraph",
            charStart: 0,
            charEnd: 38,
            partialExtractionCoverage: false,
            sourcePagesSummary: [
              { pageNumber: 1, method: "TEXT_LAYER", ocrConfidence: null },
            ],
          },
        },
      });

      // Refresh workspace -> PdfReaderPanel loads presigned MinIO URL & renders <canvas>
      await page.getByTestId("workspace-refresh-files").click();
      await expect(
        page.getByTestId(`paper-file-scan-badge-${uploadedFile!.id}`),
      ).toBeVisible();
      await expect(
        page.getByTestId(`paper-file-open-reader-${uploadedFile!.id}`),
      ).toBeVisible();
      await expect(page.getByTestId("pdf-reader-canvas")).toBeVisible({
        timeout: 15_000,
      });

      // Switch to Chunks tab -> jump back to Page 1 in Reader
      await page.getByTestId("workspace-tab-chunks").click();
      await expect(page.getByTestId("paper-chunk-card-0")).toContainText(
        `Knowvia E2E verified chunk text ${suffix}`,
      );
      await page
        .getByTestId("paper-chunk-card-0")
        .getByRole("button")
        .click();
      await expect(page.getByTestId("pdf-reader-canvas")).toBeVisible();

      // Verify non-owner isolation in a second browser context
      const otherContext = await browser.newContext();
      const otherPage = await otherContext.newPage();
      try {
        await otherPage.goto("/id/login", { waitUntil: "networkidle" });
        await otherPage.locator('input[type="email"]').fill(otherEmail);
        await otherPage.locator('input[type="password"]').fill(testPassword);
        await otherPage.locator('button[type="submit"]').click();
        await otherPage.waitForURL((url) => url.pathname === "/id" || url.pathname === "/en");

        await otherPage.goto(`/id/papers/${SEEDED_PAPER_ID}`, {
          waitUntil: "networkidle",
        });
        await expect(
          otherPage.getByTestId(`paper-file-row-${uploadedFile!.id}`),
        ).toHaveCount(0);

        const crossAccess = await otherPage.request.get(
          `/api/v1/papers/${SEEDED_PAPER_ID}/files/${uploadedFile!.id}/access?disposition=inline`,
        );
        expect([403, 404]).toContain(crossAccess.status());

        const crossDelete = await otherPage.request.delete(
          `/api/v1/papers/${SEEDED_PAPER_ID}/files/${uploadedFile!.id}`,
        );
        expect([403, 404]).toContain(crossDelete.status());
      } finally {
        await otherContext.close();
      }

      // Owner deletes file via UI -> removed cleanly
      await page.getByTestId(`paper-file-delete-${uploadedFile!.id}`).click();
      await expect(
        page.getByTestId(`paper-file-row-${uploadedFile!.id}`),
      ).toHaveCount(0);
    } finally {
      for (const fileId of createdFileIds) {
        await prisma.paperChunk
          .deleteMany({ where: { paperFileId: fileId } })
          .catch(() => undefined);
        await prisma.paperFile
          .deleteMany({ where: { id: fileId } })
          .catch(() => undefined);
      }
      if (createdUserIds.length > 0) {
        await prisma.userRole
          .deleteMany({ where: { userId: { in: createdUserIds } } })
          .catch(() => undefined);
        await prisma.user
          .deleteMany({ where: { id: { in: createdUserIds } } })
          .catch(() => undefined);
      }
      await prisma.$disconnect();
    }
  });
});
