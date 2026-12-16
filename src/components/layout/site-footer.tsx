import { useTranslations } from "next-intl";
import { ThemeSwitcher } from "@/components/theme/theme-switcher";
import { Separator } from "@/components/ui/separator";
import { Link } from "@/i18n/navigation";
import { PageContainer } from "./container";
import { LocaleSwitcher } from "./locale-switcher";
import type { HeaderUserSummary } from "./site-header";

interface SiteFooterProps {
  user?: HeaderUserSummary | null;
}

export function SiteFooter({ user = null }: SiteFooterProps) {
  const tBrand = useTranslations("brand");
  const tNav = useTranslations("nav");
  const tFooter = useTranslations("footer");
  const tTheme = useTranslations("theme");

  return (
    <footer className="border-t border-border bg-surface">
      <PageContainer size="wide" className="py-10">
        <div className="grid gap-8 md:grid-cols-3">
          <div className="space-y-2">
            <p className="text-h4 font-semibold text-foreground">
              {tBrand("name")}
            </p>
            <p className="text-body-sm text-muted-foreground">
              {tFooter("tagline")}
            </p>
            <p className="max-w-sm text-caption text-fg-tertiary">
              {tFooter("principle")}
            </p>
          </div>

          <div className="space-y-2.5">
            <p className="text-label text-fg-tertiary">
              {tFooter("modulesHeading")}
            </p>
            <ul className="space-y-2 text-body-sm">
              <li>
                <Link
                  href="/"
                  className="text-foreground hover:text-primary hover:underline"
                >
                  {tNav("explore")}
                </Link>
              </li>
              <li>
                <Link
                  href="/papers"
                  className="text-foreground hover:text-primary hover:underline"
                >
                  {tNav("library")}
                </Link>
              </li>
              <li>
                <Link
                  href="/deep-dive"
                  className="text-foreground hover:text-primary hover:underline"
                >
                  {tNav("deepDives")}
                </Link>
              </li>
              <li>
                <span className="text-muted-foreground">
                  {tNav("researchLab")} ({tNav("comingSoon")})
                </span>
              </li>
            </ul>
          </div>

          <div className="space-y-3">
            <p className="text-label text-fg-tertiary">
              {tFooter("accountHeading")}
            </p>
            {user ? (
              <div className="space-y-2">
                <p className="text-body-sm text-foreground">
                  <span className="text-muted-foreground">
                    {tNav("signedInAs")}{" "}
                  </span>
                  <span className="font-medium">{user.name ?? user.email}</span>
                </p>
                <div className="flex flex-wrap gap-x-3 gap-y-1.5 text-caption">
                  <Link
                    href="/my-research"
                    className="font-medium text-primary hover:text-primary-hover hover:underline"
                  >
                    {tNav("myResearch")}
                  </Link>
                  <Link
                    href="/collections"
                    className="font-medium text-primary hover:text-primary-hover hover:underline"
                  >
                    {tNav("collections")}
                  </Link>
                  <Link
                    href="/bookmarks"
                    className="font-medium text-primary hover:text-primary-hover hover:underline"
                  >
                    {tNav("bookmarks")}
                  </Link>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-3 text-body-sm">
                <Link
                  href="/login"
                  className="font-medium text-primary hover:text-primary-hover hover:underline"
                >
                  {tNav("login")}
                </Link>
                <Link
                  href="/register"
                  className="font-medium text-primary hover:text-primary-hover hover:underline"
                >
                  {tNav("register")}
                </Link>
              </div>
            )}
            <div className="space-y-3 pt-1">
              <div>
                <p className="mb-1.5 text-label text-fg-tertiary">
                  {tFooter("languageHeading")}
                </p>
                <LocaleSwitcher />
              </div>
              <div>
                <p className="mb-1.5 text-label text-fg-tertiary">
                  {tTheme("label")}
                </p>
                <ThemeSwitcher variant="segmented" />
              </div>
            </div>
          </div>
        </div>

        <Separator className="my-6" />

        <p className="text-caption text-fg-tertiary">{tFooter("copyright")}</p>
      </PageContainer>
    </footer>
  );
}
