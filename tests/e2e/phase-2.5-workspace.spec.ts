import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { expect, test } from "@playwright/test";

const SEEDED_PAPER_ID = "50000000-0000-4000-8000-000000000001";
const SEEDED_DEEP_DIVE_SLUG = "spaced-retrieval-long-term-retention";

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
  return process.env.DATABASE_URL
    ? normalizeLocalUrl(process.env.DATABASE_URL)
    : null;
}

test.describe("Knowvia Phase 2.5: Personal Research Workspace E2E", () => {
  test("verifies robots disallow rules, private headers, and guest auth gates", async ({
    request,
    page,
  }) => {
    const robotsRes = await request.get("/robots.txt");
    expect(robotsRes.status()).toBe(200);
    const robotsText = await robotsRes.text();
    for (const disallowed of [
      "/id/my-research",
      "/en/my-research",
      "/id/collections",
      "/en/collections",
      "/id/bookmarks",
      "/en/bookmarks",
    ]) {
      expect(robotsText).toContain(`Disallow: ${disallowed}`);
    }

    const unauthApiRes = await request.get("/api/v1/workspace/summary");
    expect(unauthApiRes.status()).toBe(401);
    expect(unauthApiRes.headers()["cache-control"]).toContain("no-store");
    expect(unauthApiRes.headers()["x-robots-tag"]).toBe("noindex, nofollow");

    // SSR guest redirect check
    const ssrRedirectRes = await request.get("/id/my-research", {
      maxRedirects: 0,
    });
    expect([302, 303, 307, 308]).toContain(ssrRedirectRes.status());
    expect(ssrRedirectRes.headers()["location"]).toContain("/id/login");
    expect(ssrRedirectRes.headers()["x-robots-tag"]).toBe("noindex, nofollow");

    // Guest visitor on Paper Detail & Deep Dive Reader sees login CTA and NO collection button
    await page.goto(`/id/papers/${SEEDED_PAPER_ID}`, {
      waitUntil: "networkidle",
    });
    await expect(page.getByTestId("workspace-guest-actions")).toBeVisible();
    await expect(
      page.getByTestId("workspace-collection-trigger"),
    ).toHaveCount(0);

    await page.goto(`/en/deep-dive/${SEEDED_DEEP_DIVE_SLUG}`, {
      waitUntil: "networkidle",
    });
    await expect(page.getByTestId("workspace-guest-actions")).toBeVisible();
    await expect(
      page.getByTestId("workspace-collection-trigger"),
    ).toHaveCount(0);
  });

  test("completes multi-user Discover -> Read -> Organize -> Revisit workflow with strict isolation & 409 conflict guard", async ({
    browser,
    page,
    request,
  }) => {
    const dbUrl = loadDatabaseUrl();
    expect(dbUrl).toBeTruthy();
    const prisma = new PrismaClient({ datasourceUrl: dbUrl! });
    await prisma.$connect();

    const suffix = randomUUID().replace(/-/g, "").slice(0, 8);
    const userAEmail = `e2e-25-a-${suffix}@knowvia.test`;
    const userBEmail = `e2e-25-b-${suffix}@knowvia.test`;
    const password = `KnowviaTest!${suffix}`;
    const createdUserIds: string[] = [];
    const createdFileIds: string[] = [];

    try {
      for (const email of [userAEmail, userBEmail]) {
        const res = await request.post("/api/v1/auth/register", {
          data: { name: `E2E ${suffix}`, email, password },
        });
        expect(res.status()).toBe(201);
        const body = (await res.json()) as {
          data?: { user?: { id?: string } };
        };
        if (body.data?.user?.id) {
          createdUserIds.push(body.data.user.id);
        }
      }

      const [userAId, userBId] = createdUserIds;
      expect(userAId).toBeTruthy();
      expect(userBId).toBeTruthy();

      // Seed one CLEAN USER_UPLOAD PDF owned by User A & one owned by User B (for inventory scoping check)
      const [fileA, fileB] = await Promise.all([
        prisma.paperFile.create({
          data: {
            paperId: SEEDED_PAPER_ID,
            storageKey: `tests/p25-e2e-${suffix}/owner-a.pdf`,
            originalFilename: `owner-a-${suffix}.pdf`,
            mimeType: "application/pdf",
            fileSize: 16_384,
            checksumSha256: randomUUID().replace(/-/g, "").repeat(2).slice(0, 64),
            accessType: "USER_UPLOAD",
            scanStatus: "CLEAN",
            extractionStatus: "COMPLETED",
            uploadedBy: userAId,
          },
        }),
        prisma.paperFile.create({
          data: {
            paperId: SEEDED_PAPER_ID,
            storageKey: `tests/p25-e2e-${suffix}/owner-b.pdf`,
            originalFilename: `owner-b-${suffix}.pdf`,
            mimeType: "application/pdf",
            fileSize: 8_192,
            checksumSha256: randomUUID().replace(/-/g, "").repeat(2).slice(0, 64),
            accessType: "USER_UPLOAD",
            scanStatus: "CLEAN",
            extractionStatus: "PENDING",
            uploadedBy: userBId,
          },
        }),
      ]);
      createdFileIds.push(fileA.id, fileB.id);

      // 1. User A signs in via login UI
      await page.goto("/id/login", { waitUntil: "networkidle" });
      await page.locator('input[type="email"]').fill(userAEmail);
      await page.locator('input[type="password"]').fill(password);
      await page.locator('button[type="submit"]').click();
      await page.waitForURL(
        (url) => url.pathname === "/id" || url.pathname === "/en",
      );

      // 2. Deep Dive Reader (EN): no Collection picker, Bookmark toggle, Markdown note, automatic Reading History
      await page.goto(`/en/deep-dive/${SEEDED_DEEP_DIVE_SLUG}`, {
        waitUntil: "networkidle",
      });
      await expect(
        page.getByTestId("workspace-bookmark-toggle"),
      ).toBeVisible();
      await expect(
        page.getByTestId("workspace-collection-trigger"),
      ).toHaveCount(0);

      await page.getByTestId("workspace-bookmark-toggle").click();
      await expect(page.getByTestId("workspace-bookmark-toggle")).toHaveAttribute(
        "aria-pressed",
        "true",
      );

      await page
        .getByTestId("workspace-note-create-input")
        .fill("**Retrieval hypothesis** verified in Deep Dive.");
      await page.getByTestId("workspace-note-create-submit").click();
      await expect(
        page.getByText("Retrieval hypothesis", { exact: false }),
      ).toBeVisible();

      // 3. Paper Detail (ID): Bookmark, Collection picker quick-create, & 409 CONFLICT edit guard
      await page.goto(`/id/papers/${SEEDED_PAPER_ID}`, {
        waitUntil: "networkidle",
      });
      await expect(page.getByTestId("workspace-bookmark-toggle")).toBeVisible();
      await page.getByTestId("workspace-bookmark-toggle").click();
      await expect(page.getByTestId("workspace-bookmark-toggle")).toHaveAttribute(
        "aria-pressed",
        "true",
      );

      await page.getByTestId("workspace-collection-trigger").click();
      await expect(
        page.getByTestId("workspace-collection-dialog"),
      ).toBeVisible();
      const collectionName = `E2E Cohort ${suffix}`;
      await page
        .getByTestId("workspace-quick-collection-input")
        .fill(collectionName);
      await page.getByTestId("workspace-quick-collection-submit").click();
      await expect(page.getByText(collectionName)).toBeVisible();
      await page.keyboard.press("Escape");

      // Create Paper note, open edit, mutate concurrently via API, trigger 409 banner
      await page
        .getByTestId("workspace-note-create-input")
        .fill("Initial paper observation.");
      await page.getByTestId("workspace-note-create-submit").click();
      await expect(
        page.getByText("Initial paper observation."),
      ).toBeVisible();

      await page.getByTestId("workspace-note-edit-trigger").first().click();

      const notesRes = await page.request.get(
        `/api/v1/workspace/notes?paperId=${SEEDED_PAPER_ID}`,
      );
      expect(notesRes.status()).toBe(200);
      const notesJson = (await notesRes.json()) as {
        data: { items: Array<{ id: string; updatedAt: string }> };
      };
      const targetNote = notesJson.data.items[0];
      expect(targetNote).toBeTruthy();

      const concurrentPatchRes = await page.request.patch(
        `/api/v1/workspace/notes/${targetNote!.id}`,
        {
          headers: { origin: "http://127.0.0.1:3000" },
          data: {
            content: "Concurrent server update!",
            expectedUpdatedAt: targetNote!.updatedAt,
          },
        },
      );
      expect(concurrentPatchRes.status()).toBe(200);

      await page
        .getByTestId("workspace-note-edit-input")
        .fill("Stale browser overwrite.");
      await page.getByTestId("workspace-note-edit-save").click();
      await expect(
        page.getByTestId("workspace-note-conflict-banner"),
      ).toBeVisible();
      await page.getByTestId("workspace-note-reload-latest").click();
      await expect(
        page.getByTestId("workspace-note-edit-input"),
      ).toHaveValue("Concurrent server update!");

      // 4. Verify Workspace pages (My Research Hub, Bookmarks, Collections, Collection Detail)
      await page.goto("/en/my-research", { waitUntil: "networkidle" });
      await expect(
        page.getByTestId("workspace-my-research-page"),
      ).toBeVisible();
      await expect(page.getByText(collectionName)).toBeVisible();

      await page.getByTestId("hub-tab-history").click();
      await expect(page.getByTestId("history-list")).toBeVisible();

      await page.getByTestId("hub-tab-files").click();
      await expect(page.getByText(`owner-a-${suffix}.pdf`)).toBeVisible();
      await expect(page.getByText(`owner-b-${suffix}.pdf`)).toHaveCount(0);

      await page.goto("/en/bookmarks", { waitUntil: "networkidle" });
      await expect(page.getByTestId("bookmarks-list")).toBeVisible();
      await expect(page.getByTestId("bookmark-card")).toHaveCount(2);

      await page.goto("/en/collections", { waitUntil: "networkidle" });
      await page.getByRole("link", { name: collectionName }).click();
      await page.waitForURL((url) => url.pathname.includes("/en/collections/"));
      await expect(
        page.getByTestId("workspace-collection-detail-page"),
      ).toBeVisible();
      const userACollectionUrl = new URL(page.url()).pathname;
      const userACollectionId = userACollectionUrl.split("/").pop()!;

      // Check Light / Dark theme & 7 responsive viewports without horizontal overflow
      for (const vp of VIEWPORTS) {
        await page.setViewportSize(vp);
        const overflow = await page.evaluate(
          () =>
            document.documentElement.scrollWidth >
            document.documentElement.clientWidth,
        );
        expect(overflow).toBe(false);
      }
      await page.evaluate(() => {
        localStorage.setItem("knowvia-theme", "dark");
      });
      await page.reload({ waitUntil: "networkidle" });
      await expect(page.locator("html")).toHaveClass(/dark/);

      // 5. User B isolated browser context: cannot access User A's collection or files
      const userBContext = await browser.newContext();
      const userBPage = await userBContext.newPage();
      try {
        await userBPage.goto("/id/login", { waitUntil: "networkidle" });
        await userBPage.locator('input[type="email"]').fill(userBEmail);
        await userBPage.locator('input[type="password"]').fill(password);
        await userBPage.locator('button[type="submit"]').click();
        await userBPage.waitForURL(
          (url) => url.pathname === "/id" || url.pathname === "/en",
        );

        const colApiAttempt = await userBPage.request.get(
          `/api/v1/workspace/collections/${userACollectionId}`,
        );
        expect(colApiAttempt.status()).toBe(404);

        const colPageAttempt = await userBPage.goto(
          `/id/collections/${userACollectionId}`,
        );
        expect(colPageAttempt?.status()).toBe(404);

        await userBPage.goto("/id/my-research?tab=files", {
          waitUntil: "networkidle",
        });
        await expect(userBPage.getByText(`owner-b-${suffix}.pdf`)).toBeVisible();
        await expect(userBPage.getByText(`owner-a-${suffix}.pdf`)).toHaveCount(
          0,
        );
      } finally {
        await userBContext.close();
      }
    } finally {
      await prisma.auditLog.deleteMany({
        where: { actorUserId: { in: createdUserIds } },
      });
      if (createdFileIds.length > 0) {
        await prisma.paperFile.deleteMany({
          where: { id: { in: createdFileIds } },
        });
      }
      if (createdUserIds.length > 0) {
        await prisma.user.deleteMany({
          where: { id: { in: createdUserIds } },
        });
      }
      await prisma.$disconnect();
    }
  });
});
