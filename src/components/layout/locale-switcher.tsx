"use client";

import { useLocale, useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

interface LocaleSwitcherProps {
  className?: string;
  touchSize?: "compact" | "comfortable";
}

export function LocaleSwitcher({
  className,
  touchSize = "compact",
}: LocaleSwitcherProps) {
  const locale = useLocale();
  const pathname = usePathname();
  const tNav = useTranslations("nav");
  const tCommon = useTranslations("common");

  const safeHref = pathname && pathname.startsWith("/") ? pathname : "/";
  const itemClasses =
    touchSize === "comfortable"
      ? "inline-flex min-h-11 items-center justify-center rounded-sm px-3 text-xs font-medium whitespace-nowrap transition-colors"
      : "inline-flex min-h-8 items-center justify-center rounded-sm px-2.5 text-xs font-medium whitespace-nowrap transition-colors";

  return (
    <nav
      aria-label={tNav("languageLabel")}
      className={cn(
        "inline-flex shrink-0 items-center gap-0.5 rounded-md border border-border bg-muted p-1",
        className,
      )}
    >
      <Link
        href={safeHref}
        locale="id"
        aria-current={locale === "id" ? "page" : undefined}
        className={cn(
          itemClasses,
          locale === "id"
            ? "bg-surface-elevated text-foreground shadow-[var(--shadow-sm)]"
            : "text-muted-foreground hover:text-foreground",
        )}
      >
        {tCommon("switchToIndonesian")}
      </Link>
      <Link
        href={safeHref}
        locale="en"
        aria-current={locale === "en" ? "page" : undefined}
        className={cn(
          itemClasses,
          locale === "en"
            ? "bg-surface-elevated text-foreground shadow-[var(--shadow-sm)]"
            : "text-muted-foreground hover:text-foreground",
        )}
      >
        {tCommon("switchToEnglish")}
      </Link>
    </nav>
  );
}
