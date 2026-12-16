import { expect, test } from "@playwright/test";

const READER_VIEWPORTS = [390, 768, 1024, 1200, 1440] as const;

test.describe("Knowvia Phase 1.7B: Explore & Deep Dive Reader (Seed Fixture)", () => {
  test("Explore loads in Indonesian and English, filters topics, and navigates to published Deep Dives without console errors", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on("pageerror", (err) => consoleErrors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text());
      }
    });

    await page.setViewportSize({ width: 1280, height: 844 });
    await page.goto("/id", { waitUntil: "networkidle" });

    // Published cards visible
    const card = page.getByTestId(
      "deep-dive-card-spaced-retrieval-long-term-retention",
    );
    await expect(card).toBeVisible();
    await expect(card).toContainText(
      "Mengapa Kuis Terdistribusi Mengungguli Membaca Ulang pada Retensi Sains",
    );

    // Filter by topic via canonical public topic page
    await page
      .getByRole("navigation", { name: /Filter topik|Topic filter/i })
      .getByRole("link", { name: /Iklim & Keberlanjutan Perkotaan/i })
      .click();
    await page.waitForURL("**/id/topics/climate-sustainability");
    await expect(
      page.getByTestId("deep-dive-card-urban-tree-canopy-heat-mortality"),
    ).toBeVisible();
    await expect(card).toBeHidden();

    // Return to Explore via Explore navigation link and switch to English
    await page.locator("header").getByRole("link", { name: "Eksplorasi" }).click();
    await page.waitForURL("**/id");
    await page.locator("header").getByRole("link", { name: "EN" }).click();
    await page.waitForURL("**/en");

    const enCard = page.getByTestId(
      "deep-dive-card-spaced-retrieval-long-term-retention",
    );
    await expect(enCard).toContainText(
      "Why Spaced Retrieval Practice Outperforms Re-Reading in STEM Retention",
    );

    // Navigate into English Deep Dive Reader
    await enCard.getByRole("link", { name: /Read Deep Dive/i }).click();
    await page.waitForURL(
      "**/en/deep-dive/spaced-retrieval-long-term-retention",
    );
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      "Why Spaced Retrieval Practice Outperforms Re-Reading in STEM Retention",
    );

    expect(consoleErrors).toEqual([]);
  });

  for (const width of READER_VIEWPORTS) {
    test(`Deep Dive Reader layout & overflow check at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto("/id/deep-dive/spaced-retrieval-long-term-retention", {
        waitUntil: "networkidle",
      });

      const metrics = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        articleWidth:
          document
            .getElementById("deep-dive-article")
            ?.getBoundingClientRect().width ?? 0,
        stickyAsideVisible: Boolean(
          document.querySelector("aside[aria-label='Daftar Bagian']") &&
            window.getComputedStyle(
              document.querySelector("aside[aria-label='Daftar Bagian']")!,
            ).display !== "none",
        ),
      }));

      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
      expect(metrics.articleWidth).toBeLessThanOrEqual(746);

      if (width >= 1200) {
        expect(metrics.stickyAsideVisible).toBe(true);
      } else {
        expect(metrics.stickyAsideVisible).toBe(false);
      }
    });
  }

  test("DepthToggle switches Simple/Detailed/Academic, preserves repeated section order, TOC & EvidencePopover work, and missing evidence shows fallback", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on("pageerror", (err) => consoleErrors.push(err.message));

    await page.setViewportSize({ width: 1280, height: 844 });
    await page.goto("/id/deep-dive/spaced-retrieval-long-term-retention", {
      waitUntil: "networkidle",
    });

    // Order of repeated sectionType ("FINDINGS") is preserved
    const orderIndices = await page.evaluate(() =>
      Array.from(document.querySelectorAll("[data-deep-dive-section]")).map(
        (el) => Number(el.getAttribute("data-order-index")),
      ),
    );
    expect(orderIndices).toEqual([1, 2, 3, 4, 5]);

    // Default depth is Detailed -> verified evidence popover works
    const verifiedTrigger = page
      .getByRole("button", { name: /Bukti Terverifikasi/i })
      .first();
    await expect(verifiedTrigger).toBeVisible();
    await verifiedTrigger.click();
    await expect(
      page.getByText(/79\.4%.*66\.8%/),
    ).toBeVisible();
    await page.keyboard.press("Escape");

    // Switch to Simple depth
    await page.getByRole("tab", { name: "Simple" }).click();
    await expect(
      page.getByText(/Mengapa cara mengulang materi menentukan daya ingat/),
    ).toBeVisible();

    // Switch to Academic depth -> KaTeX math & table render
    await page.getByRole("tab", { name: "Academic" }).click();
    await expect(page.locator(".katex").first()).toBeVisible();
    await expect(page.getByRole("table").first()).toBeVisible();

    // TOC link navigates cleanly
    await page
      .locator("aside[aria-label='Daftar Bagian'] a")
      .last()
      .click();

    // Verify missing evidence fallback fixture when fixture mode is active
    if (process.env.KNOWVIA_E2E_SEED_FIXTURE === "1") {
      await page.goto("/id/deep-dive/e2e-missing-evidence-fixture", {
        waitUntil: "networkidle",
      });
      expect(
        await page.getByText(/Bukti Terverifikasi/i).count(),
      ).toBe(0);
      await page
        .getByRole("button", { name: /Kutipan Sumber Terhapus/i })
        .click();
      await expect(
        page.getByText("Bukti sumber asli tidak lagi tersedia."),
      ).toBeVisible();

      await page.goto("/en/deep-dive/e2e-missing-evidence-fixture", {
        waitUntil: "networkidle",
      });
      await page
        .getByRole("button", { name: /Deleted Source Citation/i })
        .click();
      await expect(
        page.getByText("The original source evidence is no longer available."),
      ).toBeVisible();
    }

    expect(consoleErrors).toEqual([]);
  });
});
