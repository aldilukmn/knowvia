import fs from "node:fs";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

function resolveLocalChromiumExecutable(): string | undefined {
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    return process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  }
  const localAppData = process.env.LOCALAPPDATA;
  if (!localAppData) {
    return undefined;
  }
  const fallbackHeadless = path.join(
    localAppData,
    "ms-playwright",
    "chromium_headless_shell-1223",
    "chrome-headless-shell-win64",
    "chrome-headless-shell.exe",
  );
  const expectedNew = path.join(
    localAppData,
    "ms-playwright",
    "chromium_headless_shell-1259",
    "chrome-headless-shell-win64",
    "chrome-headless-shell.exe",
  );
  if (!fs.existsSync(expectedNew) && fs.existsSync(fallbackHeadless)) {
    return fallbackHeadless;
  }
  return undefined;
}

const executablePath = resolveLocalChromiumExecutable();

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:3000",
    trace: "on-first-retry",
    ...(executablePath
      ? { launchOptions: { executablePath } }
      : {}),
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: "pnpm exec next start -H 127.0.0.1 -p 3000",
    url: "http://127.0.0.1:3000/id",
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
