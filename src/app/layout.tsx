import type { Metadata } from "next";
import { hasLocale } from "next-intl";
import { getLocale } from "next-intl/server";
import type { ReactNode } from "react";
import "@fontsource-variable/google-sans-flex/wght.css";
import "@fontsource/google-sans-code/400.css";
import "@fontsource/google-sans-code/500.css";
import "./globals.css";
import { ThemeProvider } from "@/components/theme/theme-provider";
import { siteConfig } from "@/config/site";
import { routing } from "@/i18n/routing";
import { getMetadataBaseUrl } from "@/lib/seo/metadata";
import { THEME_INIT_SCRIPT } from "@/lib/theme/theme";

const googleVerification = process.env.GOOGLE_SITE_VERIFICATION?.trim();

export const metadata: Metadata = {
  metadataBase: getMetadataBaseUrl(),
  title: {
    default: `${siteConfig.name} — ${siteConfig.tagline}`,
    template: `%s | ${siteConfig.name}`,
  },
  description: siteConfig.metadata.id.description,
  ...(googleVerification
    ? { verification: { google: googleVerification } }
    : {}),
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  let lang: string = routing.defaultLocale;
  try {
    const requestedLocale = await getLocale();
    if (hasLocale(routing.locales, requestedLocale)) {
      lang = requestedLocale;
    }
  } catch {
    lang = routing.defaultLocale;
  }

  return (
    <html lang={lang} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-[var(--bg-canvas)] font-sans text-[var(--fg-primary)] antialiased">
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
