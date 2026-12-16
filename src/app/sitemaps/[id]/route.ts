import { NextRequest, NextResponse } from "next/server";
import { enforcePublicReadRateLimit } from "@/lib/api/rate-limit";
import {
  SITEMAP_PAGE_SIZE,
  buildSitemapUrlSetXml,
  collectAllSitemapEntries,
  partitionSitemapEntries,
} from "@/lib/seo/sitemap";

export const dynamic = "force-dynamic";

function parsePartitionId(rawParam: string): number | null {
  const normalized = rawParam.endsWith(".xml")
    ? rawParam.slice(0, -4)
    : rawParam;
  if (!/^\d+$/.test(normalized)) {
    return null;
  }
  const parsed = Number.parseInt(normalized, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    return null;
  }
  return parsed;
}

function parseSnapshotCutoff(rawCutoff: string | null): Date | null {
  if (!rawCutoff) {
    return new Date();
  }
  const parsed = new Date(rawCutoff);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed;
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  await enforcePublicReadRateLimit(req, "seo:sitemap-partition", 120);

  const { id: rawId } = await context.params;
  const partitionIndex = parsePartitionId(rawId);
  if (partitionIndex === null) {
    return new NextResponse("Invalid sitemap partition id.", {
      status: 400,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const cutoffDate = parseSnapshotCutoff(req.nextUrl.searchParams.get("cutoff"));
  if (!cutoffDate) {
    return new NextResponse("Invalid sitemap cutoff timestamp.", {
      status: 400,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const entries = await collectAllSitemapEntries({ cutoffDate });
  const partitions = partitionSitemapEntries(entries, SITEMAP_PAGE_SIZE);
  const partition = partitions[partitionIndex];

  if (!partition) {
    return new NextResponse("Sitemap partition not found.", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const xml = buildSitemapUrlSetXml(partition);
  return new NextResponse(xml, {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=60, s-maxage=300",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
