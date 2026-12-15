import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { SiteFooter } from "./site-footer";
import { SiteHeader, type HeaderUserSummary } from "./site-header";

interface PublicShellProps {
  children: ReactNode;
  user?: HeaderUserSummary | null;
}

export function PublicShell({ children, user = null }: PublicShellProps) {
  const tNav = useTranslations("nav");

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
      >
        {tNav("skipToContent")}
      </a>
      <SiteHeader user={user} />
      <main id="main-content" className="flex-1">
        {children}
      </main>
      <SiteFooter user={user} />
    </div>
  );
}
