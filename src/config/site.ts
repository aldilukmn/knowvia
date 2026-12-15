export const siteConfig = {
  name: "Knowvia",
  tagline: "A pathway to knowledge",
  defaultLocale: "id" as const,
  locales: ["id", "en"] as const,
  metadata: {
    id: {
      title: "Knowvia — A pathway to knowledge",
      description:
        "Platform eksplorasi penelitian ilmiah, Deep Dive berlapis kedalaman, dan analisis bukti penelitian yang dapat ditelusuri.",
    },
    en: {
      title: "Knowvia — A pathway to knowledge",
      description:
        "Scientific research discovery platform featuring layered Deep Dives and evidence-traceable research analysis.",
    },
  },
} as const;

export type AppLocale = (typeof siteConfig.locales)[number];
