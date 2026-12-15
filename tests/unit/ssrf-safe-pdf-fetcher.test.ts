// @vitest-environment node
import { EventEmitter } from "node:events";
import type https from "node:https";
import { describe, expect, it, vi } from "vitest";
import {
  fetchExternalPdfSafely,
  isBlockedIpAddress,
  validateExternalPdfUrl,
} from "@/infrastructure/files/ssrf-safe-pdf-fetcher";
import { AppError } from "@/lib/errors/app-error";

function createFakeClientRequest(
  handler: (
    options: https.RequestOptions,
    resEmitter: EventEmitter & {
      statusCode: number;
      headers: Record<string, string>;
      resume: () => void;
    },
  ) => Buffer | void,
): typeof https.request {
  return ((options: https.RequestOptions, cb?: (res: unknown) => void) => {
    const req = new EventEmitter() as EventEmitter & {
      end: () => void;
      destroy: () => void;
    };
    req.destroy = vi.fn();
    req.end = () => {
      const res = new EventEmitter() as EventEmitter & {
        statusCode: number;
        headers: Record<string, string>;
        resume: () => void;
      };
      res.statusCode = 200;
      res.headers = {};
      res.resume = vi.fn();
      queueMicrotask(() => {
        const body = handler(options, res);
        if (cb) {
          cb(res);
        }
        if (body) {
          queueMicrotask(() => {
            res.emit("data", body);
            res.emit("end");
          });
        }
      });
    };
    return req as never;
  }) as unknown as typeof https.request;
}

describe("SSRF-Safe External PDF Fetcher (Phase 2.4A)", () => {
  it("blocks private/loopback/metadata/CGNAT IPv4 and IPv6 addresses while allowing public IPs", () => {
    for (const blocked of [
      "127.0.0.1",
      "10.0.0.1",
      "172.16.0.1",
      "192.168.1.50",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "224.0.0.1",
      "::1",
      "::",
      "::ffff:127.0.0.1",
      "::ffff:169.254.169.254",
      "fc00::1",
      "fd12:3456:789a::1",
      "fe80::1",
      "ff02::1",
    ]) {
      expect(isBlockedIpAddress(blocked)).toBe(true);
    }

    expect(isBlockedIpAddress("93.184.216.34")).toBe(false);
    expect(isBlockedIpAddress("2606:2800:220:1:248:1893:25c8:1946")).toBe(false);
  });

  it("blocks non-HTTPS, custom ports, embedded credentials, IP literals, and internal hostnames", () => {
    for (const url of [
      "http://example.org/paper.pdf",
      "https://example.org:8443/paper.pdf",
      "https://user:pass@example.org/paper.pdf",
      "https://127.0.0.1/paper.pdf",
      "https://[::1]/paper.pdf",
      "https://metadata.internal/paper.pdf",
      "https://printer.local/paper.pdf",
      "https://intranet/paper.pdf",
    ]) {
      expect(() => validateExternalPdfUrl(url)).toThrow(AppError);
    }
  });

  it("pins the validated public DNS IP into the socket lookup to prevent DNS rebinding", async () => {
    let lookupCalls = 0;
    const fakeDns = {
      lookup: vi.fn(async () => {
        lookupCalls += 1;
        // Simulate DNS rebinding on any hypothetical second lookup for the same hop
        if (lookupCalls === 1) {
          return [{ address: "93.184.216.34", family: 4 }];
        }
        return [{ address: "127.0.0.1", family: 4 }];
      }),
    };

    const pinnedAddressesSeen: string[] = [];
    const validPdf = Buffer.from(
      "%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n",
      "latin1",
    );

    const fakeRequest = createFakeClientRequest((options, res) => {
      options.lookup?.("example.org", {} as never, (_err, addr) => {
        pinnedAddressesSeen.push(String(addr));
      });
      res.statusCode = 200;
      res.headers = { "content-type": "application/pdf" };
      return validPdf;
    });

    const result = await fetchExternalPdfSafely(
      "https://example.org/paper.pdf?token=ephemeral-download-secret",
      { dns: fakeDns, request: fakeRequest },
    );

    expect(pinnedAddressesSeen).toEqual(["93.184.216.34"]);
    expect(lookupCalls).toBe(1);
    expect(result.fileSize).toBe(validPdf.byteLength);
    expect(result.finalEphemeralUrl).toContain("token=ephemeral-download-secret");
  });

  it("rejects redirect to private IP, >5 redirects, HTML pages, and 401/403 paywalls", async () => {
    const publicDns = {
      lookup: vi.fn(async () => [{ address: "93.184.216.34", family: 4 }]),
    };

    // Redirect hop 2 -> 127.0.0.1 literal
    await expect(
      fetchExternalPdfSafely("https://example.org/start.pdf", {
        dns: publicDns,
        request: createFakeClientRequest((_opts, res) => {
          res.statusCode = 302;
          res.headers = { location: "https://127.0.0.1/internal.pdf" };
        }),
      }),
    ).rejects.toThrow(AppError);

    // > 5 redirects
    let hop = 0;
    await expect(
      fetchExternalPdfSafely("https://example.org/hop0.pdf", {
        dns: publicDns,
        request: createFakeClientRequest((_opts, res) => {
          hop += 1;
          res.statusCode = 302;
          res.headers = { location: `https://example.org/hop${hop}.pdf` };
        }),
      }),
    ).rejects.toThrow(/SSRF_REDIRECT_LIMIT/);

    // Paywall 403 -> 422 LICENSE_NOT_PERMITTED
    await expect(
      fetchExternalPdfSafely("https://example.org/paywalled.pdf", {
        dns: publicDns,
        request: createFakeClientRequest((_opts, res) => {
          res.statusCode = 403;
          res.headers = {};
        }),
      }),
    ).rejects.toMatchObject({ code: "LICENSE_NOT_PERMITTED", statusCode: 422 });

    // HTML login wall disguised as download
    await expect(
      fetchExternalPdfSafely("https://example.org/login.pdf", {
        dns: publicDns,
        request: createFakeClientRequest((_opts, res) => {
          res.statusCode = 200;
          res.headers = { "content-type": "text/html; charset=utf-8" };
        }),
      }),
    ).rejects.toMatchObject({ code: "UNSUPPORTED_MEDIA_TYPE" });
  });
});
