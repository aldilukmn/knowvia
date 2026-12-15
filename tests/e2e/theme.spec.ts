import { expect, test } from "@playwright/test";

const THEME_STORAGE_KEY = "knowvia-theme";

test.describe("Knowvia Phase 1.7C: Theme System & Dark Mode", () => {
  test("defaults to system preference, follows real-time OS colorScheme changes, and avoids FOUC on reload", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        errors.push(msg.text());
      }
    });

    await page.setViewportSize({ width: 1280, height: 844 });
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/id", { waitUntil: "networkidle" });

    // Footer segmented switcher defaults to "system"
    const footerSystem = page
      .locator("footer")
      .getByTestId("theme-segmented-system");
    await expect(footerSystem).toHaveAttribute("aria-checked", "true");
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.classList.contains("dark")),
      )
      .toBe(false);

    // Real-time OS switch to dark updates theme without reload
    await page.emulateMedia({ colorScheme: "dark" });
    await expect
      .poll(() =>
        page.evaluate(() => ({
          hasDark: document.documentElement.classList.contains("dark"),
          dataTheme: document.documentElement.getAttribute("data-theme"),
          bg: getComputedStyle(document.body).backgroundColor,
        })),
      )
      .toEqual({
        hasDark: true,
        dataTheme: "dark",
        bg: "rgb(14, 14, 13)",
      });

    // Reload under system + dark -> anti-FOUC script sets .dark before/at domcontentloaded
    await page.reload({ waitUntil: "domcontentloaded" });
    const preHydrationState = await page.evaluate(() => ({
      hasDark: document.documentElement.classList.contains("dark"),
      dataTheme: document.documentElement.getAttribute("data-theme"),
    }));
    expect(preHydrationState).toEqual({ hasDark: true, dataTheme: "dark" });

    expect(errors).toEqual([]);
  });

  test("persists manual Light/Dark selection across reload and navigation, and ignores OS preference changes", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));

    await page.setViewportSize({ width: 1280, height: 844 });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/id", { waitUntil: "networkidle" });

    // Switch manually to Light via header dropdown
    await page.locator("header").getByTestId("theme-switcher-trigger").click();
    await page.getByTestId("theme-option-light").click();

    await expect
      .poll(() =>
        page.evaluate(
          (k) => ({
            stored: window.localStorage.getItem(k),
            hasDark: document.documentElement.classList.contains("dark"),
            dataTheme: document.documentElement.getAttribute("data-theme"),
          }),
          THEME_STORAGE_KEY,
        ),
      )
      .toEqual({
        stored: "light",
        hasDark: false,
        dataTheme: "light",
      });

    // Switch manually to Dark via footer segmented control while OS is forced light
    await page.emulateMedia({ colorScheme: "light" });
    await page.locator("footer").getByTestId("theme-segmented-dark").click();

    await expect
      .poll(() =>
        page.evaluate(
          (k) => ({
            stored: window.localStorage.getItem(k),
            hasDark: document.documentElement.classList.contains("dark"),
          }),
          THEME_STORAGE_KEY,
        ),
      )
      .toEqual({ stored: "dark", hasDark: true });

    // Reload -> dark persists and is active immediately at domcontentloaded
    await page.reload({ waitUntil: "domcontentloaded" });
    expect(
      await page.evaluate(() =>
        document.documentElement.classList.contains("dark"),
      ),
    ).toBe(true);

    // Navigate to Deep Dive and Login -> dark persists across pages
    await page.goto("/id/deep-dive/spaced-retrieval-long-term-retention", {
      waitUntil: "networkidle",
    });
    expect(
      await page.evaluate(() =>
        document.documentElement.classList.contains("dark"),
      ),
    ).toBe(true);

    await page.goto("/id/login", { waitUntil: "networkidle" });
    expect(
      await page.evaluate(() =>
        document.documentElement.classList.contains("dark"),
      ),
    ).toBe(true);

    expect(errors).toEqual([]);
  });

  test("synchronizes theme selection across tabs in the same browser context", async ({
    context,
  }) => {
    const pageA = await context.newPage();
    const pageB = await context.newPage();

    await pageA.emulateMedia({ colorScheme: "light" });
    await pageB.emulateMedia({ colorScheme: "light" });
    await pageA.goto("/id", { waitUntil: "networkidle" });
    await pageB.goto("/id", { waitUntil: "networkidle" });

    await pageA.locator("footer").getByTestId("theme-segmented-dark").click();

    await expect
      .poll(() =>
        pageB.evaluate(() => ({
          hasDark: document.documentElement.classList.contains("dark"),
          dataTheme: document.documentElement.getAttribute("data-theme"),
        })),
      )
      .toEqual({ hasDark: true, dataTheme: "dark" });

    await pageA.close();
    await pageB.close();
  });

  test("falls back cleanly to system when localStorage holds an invalid value or throws", async ({
    page,
    context,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));

    await page.emulateMedia({ colorScheme: "dark" });
    await page.addInitScript((key) => {
      window.localStorage.setItem(key, "corrupted-theme-value");
    }, THEME_STORAGE_KEY);
    await page.goto("/id", { waitUntil: "networkidle" });

    await expect(
      page.locator("footer").getByTestId("theme-segmented-system"),
    ).toHaveAttribute("aria-checked", "true");
    expect(
      await page.evaluate(() =>
        document.documentElement.classList.contains("dark"),
      ),
    ).toBe(true);
    expect(errors).toEqual([]);

    // Blocked localStorage in a fresh page
    const blockedPage = await context.newPage();
    const blockedErrors: string[] = [];
    blockedPage.on("pageerror", (err) => blockedErrors.push(err.message));
    await blockedPage.emulateMedia({ colorScheme: "dark" });
    await blockedPage.addInitScript(() => {
      Object.defineProperty(window, "localStorage", {
        configurable: true,
        get() {
          throw new DOMException("Blocked", "SecurityError");
        },
      });
    });

    await blockedPage.goto("/id", { waitUntil: "networkidle" });
    await expect(
      blockedPage.locator("footer").getByTestId("theme-segmented-system"),
    ).toHaveAttribute("aria-checked", "true");
    expect(
      await blockedPage.evaluate(() =>
        document.documentElement.classList.contains("dark"),
      ),
    ).toBe(true);
    expect(blockedErrors).toEqual([]);
    await blockedPage.close();
  });
});
