import { NextRequest, NextResponse } from "next/server";
import { enforcePublicReadRateLimit } from "@/lib/api/rate-limit";
import {
  SITEMAP_PAGE_SIZE,
  buildSitemapIndexXml,
  collectAllSitemapEntries,
  partitionSitemapEntries,
} from "@/lib/seo/sitemap";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest): Promise<NextResponse> {
  await enforcePublicReadRateLimit(req, "seo:sitemap-index", 60);

  const cutoffDate = new Date();
  const entries = await collectAllSitemapEntries({ cutoffDate });
  const partitions = partitionSitemapEntries(entries, SITEMAP_PAGE_SIZE);
  const xml = buildSitemapIndexXml({
    partitionCount: partitions.length,
    cutoffIso: cutoffDate.toISOString(),
  });

  return new NextResponse(xml, {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=60, s-maxage=300",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
