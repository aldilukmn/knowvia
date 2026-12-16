import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { expect, test } from "@playwright/test";

const E2E_INGESTED_DOI = "10.9999/knowvia-e2e-external-001";
const E2E_INGESTED_EXT_ID = "W990001001";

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

async function cleanupE2eIngestedPaper() {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!process.env.DATABASE_URL && fs.existsSync(envPath)) {
    process.loadEnvFile(envPath);
  }
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) return;

  const prisma = new PrismaClient({
    datasourceUrl: normalizeLocalUrl(dbUrl),
  });
  try {
    await prisma.$connect();
    await prisma.paper.deleteMany({
      where: {
        OR: [
          { doi: E2E_INGESTED_DOI },
          { externalIds: { some: { externalId: E2E_INGESTED_EXT_ID } } },
        ],
      },
    });
    await prisma.author.deleteMany({
      where: { normalizedName: "nadia putri pratama" },
    });
  } finally {
    await prisma.$disconnect();
  }
}

async function findE2eIngestedPaperByDoi(): Promise<string | null> {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!process.env.DATABASE_URL && fs.existsSync(envPath)) {
    process.loadEnvFile(envPath);
  }
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) return null;

  const prisma = new PrismaClient({
    datasourceUrl: normalizeLocalUrl(dbUrl),
  });
  try {
    await prisma.$connect();
    const found = await prisma.paper.findUnique({
      where: { doi: E2E_INGESTED_DOI },
      select: { id: true },
    });
    return found?.id ?? null;
  } finally {
    await prisma.$disconnect();
  }
}

test.describe("Knowvia Phase 2.3: Unified Research Library & Detail-Triggered Ingestion", () => {
  test.beforeAll(async () => {
    await cleanupE2eIngestedPaper();
  });

  test.afterAll(async () => {
    await cleanupE2eIngestedPaper();
  });

  test("unifies internal + external search, deduplicates canonical papers, ingests on detail open, reuses on reopen, handles errors, and supports EN + themes", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on("pageerror", (err) => consoleErrors.push(err.message));

    const preClickExternalRequests: string[] = [];
    let capturePrefetchRequests = true;
    page.on("request", (req) => {
      if (!capturePrefetchRequests) return;
      const reqUrl = req.url();
      if (
        reqUrl.includes("/papers/external/") ||
        reqUrl.includes("/api/v1/papers/external/")
      ) {
        preClickExternalRequests.push(reqUrl);
      }
    });

    // 1. Open /id/papers
    await page.setViewportSize({ width: 1280, height: 844 });
    await page.goto("/id/papers", { waitUntil: "networkidle" });

    // 2. Search "retrieval" -> combines internal + mock OpenAlex in one list
    await page.getByTestId("papers-search-input").fill("retrieval");
    await page.getByTestId("papers-search-submit").click();
    await page.waitForSelector('[data-testid="papers-results-grid"]');

    // 3. Verify IN_LIBRARY and EXTERNAL indicators in same list
    const inLibCard = page.getByTestId(
      "paper-card-paper:50000000-0000-4000-8000-000000000001",
    );
    await expect(inLibCard).toBeVisible();
    await expect(inLibCard.getByTestId("paper-source-badge")).toHaveText(
      "Di Perpustakaan",
    );

    const extCard = page.getByTestId("paper-card-ext:OPENALEX:W990001001");
    await expect(extCard).toBeVisible();
    await expect(extCard.getByTestId("paper-source-badge")).toHaveText(
      "Eksternal",
    );
    // Nullable semantics on external card: citationCount: 0, openAccess: null
    await expect(extCard).toContainText("0 sitasi");
    await expect(extCard.getByTestId("paper-unknown-oa-badge")).toBeVisible();

    // 4. Canonical duplicate (W990000001 shares seed DOI) is NOT shown as duplicate external card
    await expect(
      page.getByTestId("paper-card-ext:OPENALEX:W990000001"),
    ).toHaveCount(0);
    await expect(page.getByTestId("papers-dedup-note")).toBeVisible();

    // 5. Filters & sorting & pagination
    await page.getByTestId("papers-filter-open-access").selectOption("true");
    await page.waitForTimeout(300);
    await page.getByTestId("papers-sort-select").selectOption("cited_by_count");
    await page.waitForTimeout(300);

    // Reset OA filter & sort by newest to verify pagination works cleanly
    await page.getByTestId("papers-filter-open-access").selectOption("all");
    await page.waitForTimeout(300);
    const nextBtn = page.getByTestId("papers-next-page");
    await expect(nextBtn).toBeEnabled();
    await nextBtn.click();
    await expect(page).toHaveURL(/page=2/);

    // Go back to page 1 while testing out-of-order delayed response race condition:
    // Delay cited_by_count response (~450ms) so sort=publication_date finishes first.
    await page.route("**/api/v1/papers/search*", async (route) => {
      const reqUrl = new URL(route.request().url());
      if (reqUrl.searchParams.get("sort") === "cited_by_count") {
        await new Promise((r) => setTimeout(r, 450));
      }
      await route.continue();
    });

    await page.getByTestId("papers-prev-page").click();
    await page.getByTestId("papers-sort-select").selectOption("publication_date");
    await expect(extCard).toBeVisible();
    // Wait past the delayed stale cited_by_count window to prove stale responses never overwrite newest UI
    await page.waitForTimeout(550);
    await expect(extCard).toBeVisible();
    await expect(page.getByTestId("papers-sort-select")).toHaveValue("publication_date");
    await expect(page).toHaveURL(/sort=publication_date/);
    await page.unroute("**/api/v1/papers/search*");

    // Hover & scroll external card in viewport and prove prefetch={false} prevented ingestion
    await extCard.scrollIntoViewIfNeeded();
    await extCard.getByTestId("open-paper-ext:OPENALEX:W990001001").hover();
    await page.waitForTimeout(250);
    expect(preClickExternalRequests).toEqual([]);
    expect(await findE2eIngestedPaperByDoi()).toBeNull();
    capturePrefetchRequests = false;

    // 6. Open external paper preview (read-only GET -> 0 DB writes), then explicit POST -> canonical /id/papers/<uuid>
    await extCard.getByTestId("open-paper-ext:OPENALEX:W990001001").click();
    await page.waitForURL("**/id/papers/external/OPENALEX/W990001001");
    await expect(
      page.getByTestId("external-paper-preview-card"),
    ).toBeVisible();
    expect(await findE2eIngestedPaperByDoi()).toBeNull();

    await page.getByTestId("external-paper-ingest-submit").click();
    await page.waitForURL(
      /\/id\/papers\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
    );
    const ingestedUrl = page.url();
    await expect(
      page.getByTestId("paper-detail-in-library-badge"),
    ).toHaveText("Di Perpustakaan");
    await expect(page.getByTestId("paper-detail-citations")).toContainText(
      "0 sitasi",
    );
    await expect(page.getByTestId("paper-unknown-oa-badge")).toBeVisible();

    // 7. Reopening external URL reuses the exact same canonical UUID without duplicating
    await page.goto("/id/papers/external/OPENALEX/W990001001", {
      waitUntil: "networkidle",
    });
    expect(page.url()).toBe(ingestedUrl);

    // 8. Re-searching "retrieval" now shows the newly ingested paper as IN_LIBRARY (never duplicate)
    await page.goto("/id/papers?q=retrieval&sort=publication_date", {
      waitUntil: "networkidle",
    });
    await expect(
      page.getByTestId("paper-card-ext:OPENALEX:W990001001"),
    ).toHaveCount(0);

    // 9. Recoverable ingestion failure view (W990009999 simulates upstream 503)
    await page.goto("/id/papers/external/OPENALEX/W990009999", {
      waitUntil: "networkidle",
    });
    await expect(page.getByTestId("external-ingestion-error")).toBeVisible();

    // 10. English /en/papers localization + Dark theme consistency
    await page.goto("/en/papers?q=retrieval", { waitUntil: "networkidle" });
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      "Explore scientific literature",
    );
    await expect(
      page
        .getByTestId("paper-card-paper:50000000-0000-4000-8000-000000000001")
        .getByTestId("paper-source-badge"),
    ).toHaveText("In Library");

    // Toggle Dark theme from theme menu / storage and confirm dark class persists
    await page.evaluate(() => {
      localStorage.setItem("knowvia-theme", "dark");
    });
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.locator("html")).toHaveClass(/dark/);

    expect(consoleErrors).toEqual([]);
  });
});
