import { expect, test } from "@playwright/test";

const VIEWPORTS = [390, 768, 900, 1024, 1100, 1200, 1440] as const;
const LOCALES = ["id", "en"] as const;

test.describe("Knowvia Phase 1.7A: Responsive Frontend Foundation", () => {
  for (const locale of LOCALES) {
    for (const width of VIEWPORTS) {
      test(`[${locale}] renders cleanly without horizontal overflow or wrapped nav at ${width}px`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 844 });
        await page.goto(`/${locale}`, { waitUntil: "networkidle" });

        // 1. No horizontal overflow
        const overflow = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));
        expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);

        // 2. Visible primary navigation items must stay single-line (height <= 44px)
        const navMetrics = await page.evaluate(() => {
          const links = Array.from(
            document.querySelectorAll(
              'header nav[aria-label="Navigasi utama"] a, header nav[aria-label="Primary navigation"] a',
            ),
          ).filter((el) => {
            const style = window.getComputedStyle(el);
            const rect = el.getBoundingClientRect();
            return style.display !== "none" && rect.width > 0 && rect.height > 0;
          });
          return links.map((el) => ({
            text: (el.textContent ?? "").trim(),
            height: el.getBoundingClientRect().height,
            top: el.getBoundingClientRect().top,
          }));
        });

        if (width < 768) {
          expect(navMetrics.length).toBe(0);
        } else if (width < 1024) {
          expect(navMetrics.length).toBe(3);
        } else {
          expect(navMetrics.length).toBe(4);
        }

        for (const item of navMetrics) {
          expect(item.height).toBeLessThanOrEqual(44);
        }

        const firstItem = navMetrics[0];
        if (firstItem && navMetrics.length > 1) {
          const firstTop = firstItem.top;
          for (const item of navMetrics) {
            expect(Math.abs(item.top - firstTop)).toBeLessThanOrEqual(4);
          }
        }

        // 3. Single consolidated navbar search trigger across all viewports
        const visibleSearchTriggers = await page.evaluate(() => {
          return Array.from(
            document.querySelectorAll('header [data-testid="navbar-search-trigger"]'),
          ).filter((el) => {
            const style = window.getComputedStyle(el);
            const rect = el.getBoundingClientRect();
            return style.display !== "none" && rect.width > 0 && rect.height > 0;
          }).length;
        });
        expect(visibleSearchTriggers).toBe(1);

        // 4. Drawer button visibility: visible < 1024px, hidden >= 1024px
        const menuLabel =
          locale === "id" ? "Buka menu navigasi" : "Open navigation menu";
        const menuButton = page.getByRole("button", { name: menuLabel });
        if (width < 1024) {
          await expect(menuButton).toBeVisible();
        } else {
          await expect(menuButton).toBeHidden();
        }
      });
    }
  }

  test("mobile drawer opens and closes via Escape at 390px, and mobile input font-size is >= 16px", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/id", { waitUntil: "networkidle" });

    // Check computed font-family and mobile input >= 16px
    const typography = await page.evaluate(() => {
      const bodyFont = window.getComputedStyle(document.body).fontFamily;
      const codeEl = document.querySelector("code");
      const codeFont = codeEl ? window.getComputedStyle(codeEl).fontFamily : "";
      const inputEl = document.getElementById("explore-search-input");
      const inputFontSize = inputEl
        ? parseFloat(window.getComputedStyle(inputEl).fontSize)
        : 0;
      return { bodyFont, codeFont, inputFontSize };
    });

    expect(typography.bodyFont).toContain("Google Sans Flex Variable");
    expect(typography.codeFont).toContain("Google Sans Code");
    expect(typography.inputFontSize).toBeGreaterThanOrEqual(16);

    const menuButton = page.getByRole("button", {
      name: "Buka menu navigasi",
    });
    await menuButton.click();

    const drawerDialog = page.getByRole("dialog");
    await expect(drawerDialog).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(drawerDialog).toBeHidden();
  });

  test("locale switcher toggles between /id and /en and updates html lang", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/id", { waitUntil: "networkidle" });
    await expect(page.locator("html")).toHaveAttribute("lang", "id");

    await page
      .locator("header")
      .getByRole("link", { name: "EN" })
      .click();
    await page.waitForURL("**/en");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(
      page.getByRole("heading", { level: 1 }),
    ).toContainText("Explore scientific research");

    await page
      .locator("header")
      .getByRole("link", { name: "ID" })
      .click();
    await page.waitForURL("**/id");
    await expect(page.locator("html")).toHaveAttribute("lang", "id");
  });

  test("keyboard navigation (Tab focus ring, Ctrl+K Search dialog, Escape close) and English login route preservation", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/en", { waitUntil: "networkidle" });

    // First Tab reaches skip-to-content link
    await page.keyboard.press("Tab");
    const skipLink = page.getByRole("link", { name: "Skip to main content" });
    await expect(skipLink).toBeFocused();

    // Ctrl+K opens a single search dialog, repeated Ctrl+K toggles it cleanly
    await page.keyboard.press("Control+k");
    const searchDialog = page.getByRole("dialog", { name: "Search Knowvia" });
    await expect(searchDialog).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(1);

    await page.keyboard.press("Control+k");
    await expect(searchDialog).toBeHidden();

    // Clicking the single navbar trigger opens the same dialog, Escape closes it
    await page.getByTestId("navbar-search-trigger").click();
    await expect(searchDialog).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(searchDialog).toBeHidden();

    // Auth Follow-up #1: English user clicking Sign in navigates to /en/login (not /id/login)
    await page
      .locator("header")
      .getByRole("link", { name: "Sign in" })
      .click();
    await page.waitForURL("**/en/login");
    await expect(
      page.getByRole("heading", { name: "Sign in to Knowvia" }),
    ).toBeVisible();
  });

  test("/id/explore and /en/explore return 308 Permanent Redirect to canonical routes", async ({
    request,
  }) => {
    const idResp = await request.get("/id/explore", { maxRedirects: 0 });
    expect(idResp.status()).toBe(308);
    expect(idResp.headers()["location"]).toMatch(/\/id$/);

    const enResp = await request.get("/en/explore", { maxRedirects: 0 });
    expect(enResp.status()).toBe(308);
    expect(enResp.headers()["location"]).toMatch(/\/en$/);
  });

  if (process.env.EXPECT_GOOGLE_OAUTH_RUNTIME === "1") {
    test("Auth follow-up #2: /en/login reflects runtime AUTH_GOOGLE_ID/SECRET without rebuild", async ({
      page,
    }) => {
      await page.goto("/en/login", { waitUntil: "networkidle" });
      await expect(
        page.getByRole("button", { name: "Continue with Google" }),
      ).toBeVisible();
    });
  }
});
