import type { MetadataRoute } from "next";
import { resolveAbsoluteAppUrl } from "@/lib/seo/metadata";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/media/", "/icons/", "/pdf/"],
        disallow: [
          "/api/",
          "/id/admin/",
          "/en/admin/",
          "/id/research-lab",
          "/en/research-lab",
          "/id/my-research",
          "/en/my-research",
          "/id/collections",
          "/en/collections",
          "/id/bookmarks",
          "/en/bookmarks",
          "/id/settings",
          "/en/settings",
        ],
      },
    ],
    sitemap: resolveAbsoluteAppUrl("/sitemap.xml"),
  };
}
