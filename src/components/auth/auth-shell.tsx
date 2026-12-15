import type { ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ThemeSwitcher } from "@/components/theme/theme-switcher";
import { Link } from "@/i18n/navigation";

interface AuthShellProps {
  title: string;
  subtitle: string;
  currentPath: "/login" | "/register";
  children: ReactNode;
}

export function AuthShell({
  title,
  subtitle,
  currentPath,
  children,
}: AuthShellProps) {
  const locale = useLocale();
  const tAuth = useTranslations("auth");
  const tCommon = useTranslations("common");
  const tBrand = useTranslations("brand");

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--fg-primary)] flex flex-col justify-between px-4 py-8 sm:px-6 lg:px-8">
      <header className="mx-auto flex w-full max-w-md items-center justify-between">
        <Link
          href="/"
          className="inline-flex flex-col text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] rounded-[var(--radius-sm)]"
        >
          <span className="text-lg font-semibold tracking-tight text-[var(--fg-primary)]">
            {tBrand("name")}
          </span>
          <span className="text-xs text-[var(--fg-secondary)]">
            {tAuth("tagline")}
          </span>
        </Link>

        <div className="flex items-center gap-2">
          <ThemeSwitcher variant="dropdown" />
          <nav aria-label="Language switcher" className="flex items-center gap-1 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--bg-surface)] p-1">
            <Link
              href={currentPath}
              locale="id"
              aria-current={locale === "id" ? "page" : undefined}
              className={`rounded-[var(--radius-sm)] px-2.5 py-1 text-xs font-medium transition-colors ${
                locale === "id"
                  ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                  : "text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
              }`}
            >
              {tCommon("switchToIndonesian")}
            </Link>
            <Link
              href={currentPath}
              locale="en"
              aria-current={locale === "en" ? "page" : undefined}
              className={`rounded-[var(--radius-sm)] px-2.5 py-1 text-xs font-medium transition-colors ${
                locale === "en"
                  ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                  : "text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
              }`}
            >
              {tCommon("switchToEnglish")}
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto my-8 w-full max-w-md">
        <section className="rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-sm)] sm:p-8">
          <div className="mb-6 space-y-1.5">
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--fg-primary)]">
              {title}
            </h1>
            <p className="text-sm leading-relaxed text-[var(--fg-secondary)]">
              {subtitle}
            </p>
          </div>
          {children}
        </section>
      </main>

      <footer className="mx-auto flex w-full max-w-md items-center justify-between text-xs text-[var(--fg-tertiary)]">
        <span>
          {tBrand("name")} — {tAuth("tagline")}
        </span>
        <Link
          href="/"
          className="font-medium text-[var(--primary)] hover:text-[var(--primary-hover)] underline-offset-4 hover:underline"
        >
          {tAuth("backToExplore")}
        </Link>
      </footer>
    </div>
  );
}
