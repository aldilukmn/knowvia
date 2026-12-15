import { describe, expect, it } from "vitest";
import packageJson from "../../package.json";
import enMessages from "../../messages/en.json";
import idMessages from "../../messages/id.json";
import { siteConfig } from "@/config/site";
import { routing } from "@/i18n/routing";
import { logger } from "@/lib/logger";
import { cn } from "@/lib/utils";

function collectLeafPaths(obj: Record<string, unknown>, prefix = ""): string[] {
  const paths: string[] = [];
  for (const [key, value] of Object.entries(obj)) {
    const nextPath = prefix ? `${prefix}.${key}` : key;
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      paths.push(...collectLeafPaths(value as Record<string, unknown>, nextPath));
    } else {
      paths.push(nextPath);
    }
  }
  return paths.sort();
}

describe("Knowvia Phase 1.1 Foundation", () => {
  it("merges utility classes with cn()", () => {
    expect(cn("px-2 py-1", "px-4", false && "hidden")).toBe("py-1 px-4");
  });

  it("exposes official Knowvia branding and locales", () => {
    expect(packageJson.name).toBe("knowvia");
    expect(siteConfig.name).toBe("Knowvia");
    expect(siteConfig.tagline).toBe("A pathway to knowledge");
    expect(siteConfig.defaultLocale).toBe("id");
    expect(siteConfig.locales).toEqual(["id", "en"]);
  });

  it("configures next-intl routing with id default and en secondary", () => {
    expect(routing.defaultLocale).toBe("id");
    expect(routing.locales).toEqual(["id", "en"]);
    expect(routing.localePrefix).toBe("always");
  });

  it("keeps identical translation key parity between id and en messages", () => {
    const idPaths = collectLeafPaths(idMessages as Record<string, unknown>);
    const enPaths = collectLeafPaths(enMessages as Record<string, unknown>);
    expect(idPaths).toEqual(enPaths);
    expect(idPaths.length).toBeGreaterThan(0);
    expect(idMessages.brand.name).toBe("Knowvia");
    expect(enMessages.brand.tagline).toBe("A pathway to knowledge");
  });

  it("initializes Pino structured logger", () => {
    expect(typeof logger.info).toBe("function");
    expect(typeof logger.error).toBe("function");
  });
});
