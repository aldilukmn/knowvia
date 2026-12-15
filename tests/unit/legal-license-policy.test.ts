import { describe, expect, it } from "vitest";
import {
  evaluateStorageLicensePolicy,
  sanitizeProvenanceUrl,
} from "@/lib/research/files/legal-license-policy";

describe("Legal License Policy & Provenance URL Separation (Phase 2.4A)", () => {
  it("allows CC0, Public Domain, and CC BY variants without NC/ND/SA", () => {
    expect(
      evaluateStorageLicensePolicy({ license: "cc0", oaStatus: "gold", isOpenAccess: true }),
    ).toEqual({
      allowed: true,
      accessType: "PUBLIC_DOMAIN",
      canonicalLicense: "CC0-1.0",
    });

    expect(
      evaluateStorageLicensePolicy({
        license: "https://creativecommons.org/publicdomain/zero/1.0/",
        oaStatus: "diamond",
        isOpenAccess: true,
      }),
    ).toEqual({
      allowed: true,
      accessType: "PUBLIC_DOMAIN",
      canonicalLicense: "CC0-1.0",
    });

    expect(
      evaluateStorageLicensePolicy({
        license: "Public Domain",
        oaStatus: "green",
        isOpenAccess: true,
      }),
    ).toEqual({
      allowed: true,
      accessType: "PUBLIC_DOMAIN",
      canonicalLicense: "Public-Domain",
    });

    expect(
      evaluateStorageLicensePolicy({
        license: "https://creativecommons.org/licenses/by/4.0/",
        oaStatus: "gold",
        isOpenAccess: true,
      }),
    ).toEqual({
      allowed: true,
      accessType: "OPEN_ACCESS",
      canonicalLicense: "CC-BY-4.0",
    });

    expect(
      evaluateStorageLicensePolicy({
        license: "cc-by-3.0",
        oaStatus: "hybrid",
        isOpenAccess: true,
      }),
    ).toEqual({
      allowed: true,
      accessType: "OPEN_ACCESS",
      canonicalLicense: "CC-BY-3.0",
    });
  });

  it("blocks Bronze OA, Closed, unknown, publisher-specific, and CC BY-NC/ND/SA (link-out only)", () => {
    for (const testCase of [
      { license: "cc-by", oaStatus: "bronze", isOpenAccess: true },
      { license: "cc-by", oaStatus: "closed", isOpenAccess: false },
      { license: null, oaStatus: "gold", isOpenAccess: true },
      { license: "publisher-specific-oa", oaStatus: "gold", isOpenAccess: true },
      { license: "cc-by-nc", oaStatus: "gold", isOpenAccess: true },
      { license: "https://creativecommons.org/licenses/by-nc-sa/4.0/", oaStatus: "gold", isOpenAccess: true },
      { license: "cc-by-nd-4.0", oaStatus: "green", isOpenAccess: true },
      { license: "cc-by-sa-4.0", oaStatus: "gold", isOpenAccess: true },
    ]) {
      const result = evaluateStorageLicensePolicy(testCase);
      expect(result.allowed).toBe(false);
    }
  });

  it("strips credentials, fragments, and signed query tokens for sanitizedProvenanceUrl and falls back to canonical landing URL", () => {
    const ephemeral =
      "https://user:pass@cdn.publisher.org/articles/123.pdf?token=secret&X-Amz-Signature=deadbeef&expires=99999#page=2";
    const landing = "https://publisher.org/doi/10.1000/xyz123";

    expect(sanitizeProvenanceUrl(ephemeral, landing)).toBe(landing);

    const directClean = sanitizeProvenanceUrl(
      "https://arxiv.org/pdf/2401.00001.pdf?download=1#section1",
    );
    expect(directClean).toBe("https://arxiv.org/pdf/2401.00001.pdf?download=1");
  });
});
