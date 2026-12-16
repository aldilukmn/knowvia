"use client";

import type { RoleName } from "@prisma/client";
import { useState } from "react";
import { LogOut, Menu } from "lucide-react";
import { signOut } from "next-auth/react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { ThemeSwitcher } from "@/components/theme/theme-switcher";
import { useToast } from "@/components/ui/toast";
import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { PageContainer } from "./container";
import { LocaleSwitcher } from "./locale-switcher";
import { SearchTriggerDialog } from "./search-trigger-dialog";

export interface HeaderUserSummary {
  id?: string;
  name?: string | null;
  email?: string | null;
  image?: string | null;
  roles?: RoleName[];
}

interface SiteHeaderProps {
  user?: HeaderUserSummary | null;
}

function KnowviaMark() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0 text-primary"
    >
      <rect
        x="2.5"
        y="2.5"
        width="19"
        height="19"
        rx="5"
        stroke="currentColor"
        strokeWidth="1.75"
      />
      <path
        d="M8 7.5V16.5M8 12L15.5 7.5M10.5 10.5L16 16.5"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function getInitials(user: HeaderUserSummary): string {
  const source = user.name?.trim() || user.email?.trim() || "K";
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]?.[0] ?? ""}${parts[1]?.[0] ?? ""}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

const navLinkClass =
  "inline-flex min-h-10 items-center rounded-md px-2.5 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors duration-[var(--duration-fast)] hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

export function SiteHeader({ user = null }: SiteHeaderProps) {
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const tBrand = useTranslations("brand");
  const tNav = useTranslations("nav");
  const tAuth = useTranslations("auth");
  const tTheme = useTranslations("theme");
  const { toast } = useToast();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);

  const hasEditorialAccess = Boolean(
    user?.roles?.includes("ADMIN") || user?.roles?.includes("EDITOR"),
  );

  const secondaryItems: Array<{ label: string; href?: string }> = [
    { label: tNav("researchLab") },
    { label: tNav("myResearch"), href: "/my-research" },
    { label: tNav("collections"), href: "/collections" },
    { label: tNav("bookmarks"), href: "/bookmarks" },
    ...(hasEditorialAccess ? [{ label: tNav("adminStudio") }] : []),
  ];

  async function handleSignOut() {
    if (isSigningOut) {
      return;
    }
    setIsSigningOut(true);
    try {
      await signOut({ redirect: false });
      toast({
        id: "auth-logout-success",
        variant: "info",
        title: tAuth("feedback.logoutSuccessTitle"),
        durationMs: 4000,
        surviveNavigations: pathname !== "/" ? 1 : 0,
      });
      setDrawerOpen(false);
      router.push(`/${locale}`);
      router.refresh();
    } finally {
      setIsSigningOut(false);
    }
  }

  return (
    <header className="sticky top-0 z-40 w-full border-b border-border bg-surface">
      <PageContainer
        size="wide"
        className="flex h-16 items-center justify-between gap-2 md:gap-3"
      >
        <div className="flex min-w-0 items-center gap-2 lg:gap-4">
          <Link
            href="/"
            className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-md pr-1 text-foreground whitespace-nowrap md:min-h-10"
          >
            <KnowviaMark />
            <span className="text-[17px] font-semibold tracking-[-0.015em]">
              {tBrand("name")}
            </span>
          </Link>

          {/* Primary navigation: active public routes only */}
          <nav
            aria-label={tNav("primaryNavLabel")}
            className="hidden items-center gap-0.5 md:flex min-[1200px]:gap-1"
          >
            <Link
              href="/"
              className={cn(
                navLinkClass,
                pathname === "/" &&
                  "bg-primary-soft text-primary hover:bg-primary-soft hover:text-primary",
              )}
            >
              {tNav("explore")}
            </Link>

            <Link
              href="/papers"
              className={cn(
                navLinkClass,
                pathname.startsWith("/papers") &&
                  "bg-primary-soft text-primary hover:bg-primary-soft hover:text-primary",
              )}
            >
              <span className="min-[1200px]:hidden">
                {tNav("libraryCompact")}
              </span>
              <span className="hidden min-[1200px]:inline">
                {tNav("library")}
              </span>
            </Link>

            <Link
              href="/deep-dive"
              className={cn(
                navLinkClass,
                pathname.startsWith("/deep-dive") &&
                  "bg-primary-soft text-primary hover:bg-primary-soft hover:text-primary",
              )}
            >
              {tNav("deepDives")}
            </Link>
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <SearchTriggerDialog />

          <ThemeSwitcher variant="dropdown" className="hidden md:inline-flex" />

          <LocaleSwitcher className="hidden md:inline-flex" />

          {user ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={tNav("accountMenu")}
                  className="hidden min-h-10 items-center gap-2 rounded-full border border-border-control bg-surface-elevated p-1 pr-2.5 text-sm font-medium text-foreground transition-colors hover:bg-muted md:inline-flex"
                >
                  <Avatar className="h-7 w-7">
                    {user.image ? (
                      <AvatarImage src={user.image} alt={user.name ?? ""} />
                    ) : null}
                    <AvatarFallback>{getInitials(user)}</AvatarFallback>
                  </Avatar>
                  <span className="hidden max-w-24 truncate min-[1200px]:inline">
                    {user.name ?? user.email}
                  </span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel className="space-y-0.5">
                  <p className="truncate text-sm font-medium text-foreground">
                    {user.name ?? user.email ?? tNav("accountMenu")}
                  </p>
                  {user.name && user.email ? (
                    <p className="truncate text-xs font-normal text-muted-foreground">
                      {user.email}
                    </p>
                  ) : null}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                {secondaryItems.map((item) =>
                  item.href ? (
                    <DropdownMenuItem key={item.label} asChild>
                      <Link href={item.href}>{item.label}</Link>
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem
                      key={item.label}
                      disabled
                      className="flex items-center justify-between gap-2"
                    >
                      <span>{item.label}</span>
                      <Badge variant="outline">{tNav("comingSoon")}</Badge>
                    </DropdownMenuItem>
                  ),
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  disabled={isSigningOut}
                  onSelect={() => {
                    void handleSignOut();
                  }}
                >
                  <LogOut className="mr-2 h-4 w-4" aria-hidden="true" />
                  <span>{isSigningOut ? tNav("loggingOut") : tNav("logout")}</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <>
              <Button
                asChild
                variant="outline"
                size="sm"
                className="hidden whitespace-nowrap md:inline-flex md:min-h-10"
              >
                <Link href="/login">{tNav("login")}</Link>
              </Button>
              <Button
                asChild
                variant="default"
                size="sm"
                className="hidden whitespace-nowrap lg:inline-flex lg:min-h-10"
              >
                <Link href="/register">{tNav("register")}</Link>
              </Button>
            </>
          )}

          {/* Drawer trigger: Mobile (< 768px) & Tablet (768px-1023px) */}
          <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
            <SheetTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label={tNav("openMenu")}
                className="lg:hidden"
              >
                <Menu className="h-5 w-5" aria-hidden="true" />
              </Button>
            </SheetTrigger>
            <SheetContent side="right" closeLabel={tNav("closeMenu")}>
              <SheetHeader>
                <SheetTitle>{tBrand("name")}</SheetTitle>
                <SheetDescription>{tBrand("tagline")}</SheetDescription>
              </SheetHeader>

              <div className="mt-6 flex flex-1 flex-col gap-5 overflow-y-auto">
                {/* Language & Theme Switchers inside mobile/tablet drawer */}
                <div className="flex items-center justify-between md:hidden">
                  <span className="text-sm font-medium text-muted-foreground">
                    {tNav("languageLabel")}
                  </span>
                  <LocaleSwitcher touchSize="comfortable" />
                </div>

                <div className="flex items-center justify-between gap-2 md:hidden">
                  <span className="text-sm font-medium text-muted-foreground">
                    {tTheme("label")}
                  </span>
                  <ThemeSwitcher variant="segmented" />
                </div>

                {/* Primary links on mobile (< 768px) */}
                <nav
                  aria-label={tNav("primaryNavLabel")}
                  className="flex flex-col gap-1 md:hidden"
                >
                  <Link
                    href="/"
                    onClick={() => setDrawerOpen(false)}
                    className={cn(
                      "inline-flex min-h-11 items-center justify-between rounded-md px-3 text-sm font-medium",
                      pathname === "/"
                        ? "bg-primary-soft text-primary"
                        : "text-foreground hover:bg-muted",
                    )}
                  >
                    <span>{tNav("explore")}</span>
                  </Link>
                  <Link
                    href="/papers"
                    onClick={() => setDrawerOpen(false)}
                    className={cn(
                      "inline-flex min-h-11 items-center justify-between rounded-md px-3 text-sm font-medium",
                      pathname.startsWith("/papers")
                        ? "bg-primary-soft text-primary"
                        : "text-foreground hover:bg-muted",
                    )}
                  >
                    <span>{tNav("library")}</span>
                  </Link>
                  <Link
                    href="/deep-dive"
                    onClick={() => setDrawerOpen(false)}
                    className={cn(
                      "inline-flex min-h-11 items-center justify-between rounded-md px-3 text-sm font-medium",
                      pathname.startsWith("/deep-dive")
                        ? "bg-primary-soft text-primary"
                        : "text-foreground hover:bg-muted",
                    )}
                  >
                    <span>{tNav("deepDives")}</span>
                  </Link>
                </nav>

                <Separator className="md:hidden" />

                {/* Secondary navigation placeholders (Mobile & Tablet) */}
                <div className="space-y-2">
                  <p className="text-label text-fg-tertiary">
                    {tNav("secondaryNavLabel")}
                  </p>
                  <nav
                    aria-label={tNav("secondaryNavLabel")}
                    className="flex flex-col gap-1"
                  >
                    {secondaryItems.map((item) =>
                      item.href ? (
                        <Link
                          key={item.label}
                          href={item.href}
                          onClick={() => setDrawerOpen(false)}
                          className={cn(
                            "inline-flex min-h-11 items-center justify-between rounded-md px-3 text-sm font-medium",
                            pathname.startsWith(item.href)
                              ? "bg-primary-soft text-primary"
                              : "text-foreground hover:bg-muted",
                          )}
                        >
                          <span>{item.label}</span>
                        </Link>
                      ) : (
                        <div
                          key={item.label}
                          aria-disabled="true"
                          className="inline-flex min-h-11 items-center justify-between rounded-md px-3 text-sm font-medium text-muted-foreground opacity-80"
                        >
                          <span>{item.label}</span>
                          <Badge variant="outline">{tNav("comingSoon")}</Badge>
                        </div>
                      ),
                    )}
                  </nav>
                </div>

                <Separator />

                {/* Auth Actions */}
                <div className="mt-auto flex flex-col gap-2 pt-2">
                  {user ? (
                    <>
                      <div className="flex items-center gap-2.5 rounded-md border border-border bg-surface-muted/60 px-3 py-2.5">
                        <Avatar className="h-8 w-8">
                          {user.image ? (
                            <AvatarImage src={user.image} alt={user.name ?? ""} />
                          ) : null}
                          <AvatarFallback>{getInitials(user)}</AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <p className="text-xs text-fg-tertiary">
                            {tNav("signedInAs")}
                          </p>
                          <p className="truncate text-sm font-medium text-foreground">
                            {user.name ?? user.email}
                          </p>
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        className="w-full"
                        disabled={isSigningOut}
                        onClick={() => {
                          void handleSignOut();
                        }}
                      >
                        <LogOut className="h-4 w-4" aria-hidden="true" />
                        <span>
                          {isSigningOut ? tNav("loggingOut") : tNav("logout")}
                        </span>
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button asChild variant="outline" className="w-full">
                        <Link
                          href="/login"
                          onClick={() => setDrawerOpen(false)}
                        >
                          {tNav("login")}
                        </Link>
                      </Button>
                      <Button asChild variant="default" className="w-full">
                        <Link
                          href="/register"
                          onClick={() => setDrawerOpen(false)}
                        >
                          {tNav("register")}
                        </Link>
                      </Button>
                    </>
                  )}
                </div>
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </PageContainer>
    </header>
  );
}
