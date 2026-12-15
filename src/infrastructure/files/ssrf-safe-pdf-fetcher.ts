import dns from "node:dns";
import type { LookupAddress } from "node:dns";
import https from "node:https";
import net from "node:net";
import { AppError } from "@/lib/errors/app-error";
import {
  EXTERNAL_FETCH_MAX_REDIRECTS,
  EXTERNAL_FETCH_SOCKET_TIMEOUT_MS,
  EXTERNAL_FETCH_TIMEOUT_MS,
  MAX_PDF_UPLOAD_BYTES,
} from "@/lib/research/files/file-limits";
import {
  computeSha256Hex,
  validatePdfHeaderAndTrailer,
} from "@/lib/research/files/pdf-ingress-validator";

export interface DnsResolverLike {
  lookup(
    hostname: string,
    options: { all: true; verbatim: true },
  ): Promise<LookupAddress[]>;
}

export interface SsrfSafeFetchDeps {
  dns?: DnsResolverLike;
  request?: typeof https.request;
}

export interface SsrfSafeDownloadResult {
  buffer: Buffer;
  fileSize: number;
  checksumSha256: string;
  redirectCount: number;
  finalEphemeralUrl: string;
}

const DISALLOWED_HOST_SUFFIXES = [
  ".local",
  ".internal",
  ".localhost",
  ".localdomain",
  ".home.arpa",
];

function ipv4ToInt(ip: string): number {
  const parts = ip.split(".").map((segment) => Number.parseInt(segment, 10));
  if (
    parts.length !== 4 ||
    parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)
  ) {
    throw new AppError("VALIDATION_ERROR", "Invalid IPv4 address.");
  }
  return (
    ((parts[0]! << 24) |
      (parts[1]! << 16) |
      (parts[2]! << 8) |
      parts[3]!) >>>
    0
  );
}

function isInIpv4Cidr(ipInt: number, baseIp: string, prefixLen: number): boolean {
  const baseInt = ipv4ToInt(baseIp);
  const mask = prefixLen === 0 ? 0 : (0xffffffff << (32 - prefixLen)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

function unwrapIpv4MappedIpv6(address: string): string | null {
  const lower = address.toLowerCase();
  if (!lower.startsWith("::ffff:")) {
    return null;
  }
  const suffix = lower.slice(7);
  if (net.isIPv4(suffix)) {
    return suffix;
  }
  const hexGroups = suffix.split(":");
  if (hexGroups.length === 2) {
    const high = Number.parseInt(hexGroups[0]!, 16);
    const low = Number.parseInt(hexGroups[1]!, 16);
    if (
      Number.isInteger(high) &&
      Number.isInteger(low) &&
      high >= 0 &&
      high <= 0xffff &&
      low >= 0 &&
      low <= 0xffff
    ) {
      return `${(high >> 8) & 0xff}.${high & 0xff}.${(low >> 8) & 0xff}.${low & 0xff}`;
    }
  }
  return null;
}

export function isBlockedIpAddress(rawAddress: string): boolean {
  const trimmed = rawAddress.trim().split("%")[0] ?? "";
  const ipVersion = net.isIP(trimmed);
  if (ipVersion === 0) {
    return true;
  }

  if (ipVersion === 4) {
    const ipInt = ipv4ToInt(trimmed);
    return (
      isInIpv4Cidr(ipInt, "0.0.0.0", 8) ||
      isInIpv4Cidr(ipInt, "10.0.0.0", 8) ||
      isInIpv4Cidr(ipInt, "100.64.0.0", 10) ||
      isInIpv4Cidr(ipInt, "127.0.0.0", 8) ||
      isInIpv4Cidr(ipInt, "169.254.0.0", 16) ||
      isInIpv4Cidr(ipInt, "172.16.0.0", 12) ||
      isInIpv4Cidr(ipInt, "192.0.0.0", 24) ||
      isInIpv4Cidr(ipInt, "192.0.2.0", 24) ||
      isInIpv4Cidr(ipInt, "192.168.0.0", 16) ||
      isInIpv4Cidr(ipInt, "198.18.0.0", 15) ||
      isInIpv4Cidr(ipInt, "198.51.100.0", 24) ||
      isInIpv4Cidr(ipInt, "203.0.113.0", 24) ||
      isInIpv4Cidr(ipInt, "224.0.0.0", 4) ||
      isInIpv4Cidr(ipInt, "240.0.0.0", 4)
    );
  }

  const mappedIpv4 = unwrapIpv4MappedIpv6(trimmed);
  if (mappedIpv4) {
    return isBlockedIpAddress(mappedIpv4);
  }

  const lower = trimmed.toLowerCase();
  if (lower === "::" || lower === "::1" || lower === "0:0:0:0:0:0:0:1" || lower === "0:0:0:0:0:0:0:0") {
    return true;
  }

  const normalizedHex = expandIpv6FirstHextet(lower);
  if (normalizedHex === null) {
    return true;
  }

  // fc00::/7 (Unique Local), fe80::/10 (Link-Local), ff00::/8 (Multicast)
  if ((normalizedHex & 0xfe00) === 0xfc00) {
    return true;
  }
  if ((normalizedHex & 0xffc0) === 0xfe80) {
    return true;
  }
  if ((normalizedHex & 0xff00) === 0xff00) {
    return true;
  }

  return false;
}

function expandIpv6FirstHextet(address: string): number | null {
  if (address.startsWith("::")) {
    return 0;
  }
  const firstSegment = address.split(":")[0];
  if (!firstSegment) {
    return null;
  }
  const value = Number.parseInt(firstSegment, 16);
  return Number.isInteger(value) && value >= 0 && value <= 0xffff ? value : null;
}

export function validateExternalPdfUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new AppError("VALIDATION_ERROR", "SSRF_BLOCKED_HOST: Invalid URL.", {
      statusCode: 422,
    });
  }

  if (parsed.protocol !== "https:") {
    throw new AppError(
      "VALIDATION_ERROR",
      "SSRF_BLOCKED_HOST: Only HTTPS URLs are permitted for external PDF acquisition.",
      { statusCode: 422 },
    );
  }

  if (parsed.username || parsed.password) {
    throw new AppError(
      "VALIDATION_ERROR",
      "SSRF_BLOCKED_HOST: Embedded URL credentials are prohibited.",
      { statusCode: 422 },
    );
  }

  if (parsed.port !== "" && parsed.port !== "443") {
    throw new AppError(
      "VALIDATION_ERROR",
      "SSRF_BLOCKED_HOST: Non-443 HTTPS ports are prohibited.",
      { statusCode: 422 },
    );
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    !hostname ||
    hostname === "localhost" ||
    !hostname.includes(".") ||
    net.isIP(hostname) !== 0 ||
    DISALLOWED_HOST_SUFFIXES.some((suffix) => hostname.endsWith(suffix))
  ) {
    throw new AppError(
      "VALIDATION_ERROR",
      "SSRF_BLOCKED_HOST: Target hostname is not an eligible public domain.",
      { statusCode: 422 },
    );
  }

  return parsed;
}

export async function resolveAndPinPublicIp(
  hostname: string,
  dnsResolver: DnsResolverLike = dns.promises,
): Promise<LookupAddress> {
  const addresses = await dnsResolver.lookup(hostname, {
    all: true,
    verbatim: true,
  });

  if (!addresses || addresses.length === 0) {
    throw new AppError(
      "SERVICE_UNAVAILABLE",
      "SSRF_BLOCKED_HOST: Hostname resolved to no IP addresses.",
      { statusCode: 503 },
    );
  }

  // Reject the host if ANY resolved address falls within a private/restricted range.
  for (const entry of addresses) {
    if (isBlockedIpAddress(entry.address)) {
      throw new AppError(
        "FORBIDDEN",
        "SSRF_BLOCKED_HOST: Destination resolves to a blocked or private network address.",
        { statusCode: 422 },
      );
    }
  }

  return addresses[0]!;
}

const REDIRECT_STATUS_CODES = new Set([301, 302, 303, 307, 308]);

function isRejectedContentType(contentTypeHeader: string | undefined): boolean {
  if (!contentTypeHeader) {
    return false;
  }
  const mime = contentTypeHeader.split(";")[0]?.trim().toLowerCase() ?? "";
  return (
    mime.includes("text/html") ||
    mime.includes("application/xhtml") ||
    mime.includes("application/json") ||
    mime.includes("text/xml") ||
    mime.includes("application/xml")
  );
}

/**
 * Isolated SSRF-safe external PDF downloader (completely separate from ProviderHttpClient).
 * Pins validated public DNS results directly into `node:https` socket connection,
 * handles redirects manually up to 5 hops with full per-hop revalidation, and keeps
 * ephemeral download URLs strictly in memory.
 */
export async function fetchExternalPdfSafely(
  ephemeralDownloadUrl: string,
  deps: SsrfSafeFetchDeps = {},
): Promise<SsrfSafeDownloadResult> {
  const dnsResolver = deps.dns ?? dns.promises;
  const doHttpsRequest = deps.request ?? https.request;
  const overallDeadline = Date.now() + EXTERNAL_FETCH_TIMEOUT_MS;

  let currentUrl = validateExternalPdfUrl(ephemeralDownloadUrl);
  let redirectCount = 0;

  while (true) {
    const remainingMs = overallDeadline - Date.now();
    if (remainingMs <= 0) {
      throw new AppError(
        "SERVICE_UNAVAILABLE",
        "EXTERNAL_FETCH_TIMEOUT: External PDF download exceeded 20-second limit.",
        { statusCode: 503 },
      );
    }

    const pinnedIp = await resolveAndPinPublicIp(currentUrl.hostname, dnsResolver);

    const hopResult = await new Promise<
      | { kind: "redirect"; location: string }
      | { kind: "ok"; buffer: Buffer }
    >((resolve, reject) => {
      let settled = false;
      const settleError = (err: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(overallTimer);
        req.destroy();
        reject(err);
      };

      const req = doHttpsRequest(
        {
          protocol: "https:",
          hostname: currentUrl.hostname,
          port: 443,
          path: `${currentUrl.pathname}${currentUrl.search}`,
          method: "GET",
          servername: currentUrl.hostname,
          rejectUnauthorized: true,
          timeout: Math.min(EXTERNAL_FETCH_SOCKET_TIMEOUT_MS, remainingMs),
          headers: {
            Host: currentUrl.host,
            "User-Agent": "Knowvia/1.0 (+https://knowvia.app)",
            Accept: "application/pdf,application/octet-stream;q=0.8",
          },
          lookup: (_hostname, opts, cb) => {
            if (opts && typeof opts === "object" && "all" in opts && opts.all) {
              cb(null, [
                {
                  address: pinnedIp.address,
                  family: pinnedIp.family,
                },
              ]);
            } else {
              cb(null, pinnedIp.address, pinnedIp.family);
            }
          },
        },
        (res) => {
          const status = res.statusCode ?? 0;

          if (REDIRECT_STATUS_CODES.has(status)) {
            const location = res.headers.location;
            res.resume();
            if (!location || typeof location !== "string") {
              settleError(
                new AppError(
                  "SERVICE_UNAVAILABLE",
                  "UPSTREAM_INVALID_REDIRECT: Redirect response missing Location header.",
                  { statusCode: 502 },
                ),
              );
              return;
            }
            if (!settled) {
              settled = true;
              clearTimeout(overallTimer);
              resolve({ kind: "redirect", location });
            }
            return;
          }

          if (status === 401 || status === 403 || status === 407) {
            res.resume();
            settleError(
              new AppError(
                "LICENSE_NOT_PERMITTED",
                "UPSTREAM_AUTH_REQUIRED: External host requires authentication or paywall access.",
                { statusCode: 422 },
              ),
            );
            return;
          }

          if (status < 200 || status >= 300) {
            res.resume();
            settleError(
              new AppError(
                "SERVICE_UNAVAILABLE",
                `UPSTREAM_HTTP_ERROR: Upstream returned HTTP ${status}.`,
                { statusCode: 503 },
              ),
            );
            return;
          }

          const contentTypeHeader = Array.isArray(res.headers["content-type"])
            ? res.headers["content-type"][0]
            : res.headers["content-type"];
          if (isRejectedContentType(contentTypeHeader)) {
            res.resume();
            settleError(
              new AppError(
                "UNSUPPORTED_MEDIA_TYPE",
                "UPSTREAM_NOT_PDF: Upstream returned non-PDF content type.",
                { statusCode: 422 },
              ),
            );
            return;
          }

          const contentLengthHeader = res.headers["content-length"];
          const parsedLength =
            typeof contentLengthHeader === "string"
              ? Number.parseInt(contentLengthHeader, 10)
              : Number.NaN;
          if (Number.isFinite(parsedLength) && parsedLength > MAX_PDF_UPLOAD_BYTES) {
            res.resume();
            settleError(
              new AppError(
                "PAYLOAD_TOO_LARGE",
                "External PDF exceeds maximum allowed size of 25 MiB.",
                { statusCode: 413 },
              ),
            );
            return;
          }

          const chunks: Buffer[] = [];
          let totalBytes = 0;
          let headerChecked = false;

          res.on("data", (chunk: Buffer | Uint8Array | string) => {
            if (settled) return;
            const buf = Buffer.isBuffer(chunk)
              ? chunk
              : typeof chunk === "string"
                ? Buffer.from(chunk)
                : Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);

            totalBytes += buf.byteLength;
            if (totalBytes > MAX_PDF_UPLOAD_BYTES) {
              settleError(
                new AppError(
                  "PAYLOAD_TOO_LARGE",
                  "External PDF stream exceeded 25 MiB.",
                  { statusCode: 413 },
                ),
              );
              return;
            }

            chunks.push(buf);

            if (!headerChecked && totalBytes >= 5) {
              headerChecked = true;
              const head = Buffer.concat(chunks, totalBytes)
                .subarray(0, 5)
                .toString("latin1");
              if (head !== "%PDF-") {
                settleError(
                  new AppError(
                    "UNSUPPORTED_MEDIA_TYPE",
                    "UPSTREAM_NOT_PDF: Response stream does not start with %PDF-.",
                    { statusCode: 422 },
                  ),
                );
              }
            }
          });

          res.once("end", () => {
            if (settled) return;
            settled = true;
            clearTimeout(overallTimer);
            resolve({ kind: "ok", buffer: Buffer.concat(chunks, totalBytes) });
          });

          res.once("error", (err) => {
            settleError(
              new AppError(
                "SERVICE_UNAVAILABLE",
                "Upstream PDF stream failed.",
                { statusCode: 503, cause: err },
              ),
            );
          });
        },
      );

      const overallTimer = setTimeout(() => {
        settleError(
          new AppError(
            "SERVICE_UNAVAILABLE",
            "EXTERNAL_FETCH_TIMEOUT: External PDF download exceeded 20-second limit.",
            { statusCode: 503 },
          ),
        );
      }, remainingMs);
      overallTimer.unref?.();

      req.once("timeout", () => {
        settleError(
          new AppError(
            "SERVICE_UNAVAILABLE",
            "EXTERNAL_FETCH_TIMEOUT: Upstream socket timed out.",
            { statusCode: 503 },
          ),
        );
      });

      req.once("error", (err) => {
        settleError(
          new AppError(
            "SERVICE_UNAVAILABLE",
            "Failed to connect to external PDF host.",
            { statusCode: 503, cause: err },
          ),
        );
      });

      req.end();
    });

    if (hopResult.kind === "redirect") {
      redirectCount += 1;
      if (redirectCount > EXTERNAL_FETCH_MAX_REDIRECTS) {
        throw new AppError(
          "VALIDATION_ERROR",
          `SSRF_REDIRECT_LIMIT: Exceeded maximum of ${EXTERNAL_FETCH_MAX_REDIRECTS} redirects.`,
          { statusCode: 422 },
        );
      }

      let nextUrlRaw: string;
      try {
        nextUrlRaw = new URL(hopResult.location, currentUrl).toString();
      } catch {
        throw new AppError(
          "VALIDATION_ERROR",
          "SSRF_BLOCKED_HOST: Redirect Location header is invalid.",
          { statusCode: 422 },
        );
      }
      currentUrl = validateExternalPdfUrl(nextUrlRaw);
      continue;
    }

    validatePdfHeaderAndTrailer(hopResult.buffer);
    const checksumSha256 = computeSha256Hex(hopResult.buffer);

    return {
      buffer: hopResult.buffer,
      fileSize: hopResult.buffer.byteLength,
      checksumSha256,
      redirectCount,
      finalEphemeralUrl: currentUrl.toString(),
    };
  }
}
