"use client";

import { Check, Monitor, Moon, Sun } from "lucide-react";
import { useTranslations } from "next-intl";
import { useTheme } from "@/components/theme/theme-provider";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { THEME_PREFERENCES, type ThemePreference } from "@/lib/theme/theme";
import { cn } from "@/lib/utils";

interface ThemeSwitcherProps {
  variant?: "dropdown" | "segmented";
  className?: string;
  onThemeChange?: (next: ThemePreference) => void;
}

const OPTION_ICONS: Record<ThemePreference, typeof Sun> = {
  light: Sun,
  dark: Moon,
  system: Monitor,
};

export function ThemeSwitcher({
  variant = "dropdown",
  className,
  onThemeChange,
}: ThemeSwitcherProps) {
  const t = useTranslations("theme");
  const { theme, mounted, setTheme } = useTheme();

  const activePreference: ThemePreference = mounted ? theme : "system";
  const TriggerIcon = OPTION_ICONS[activePreference];

  function handleSelect(next: ThemePreference) {
    setTheme(next);
    onThemeChange?.(next);
  }

  if (variant === "segmented") {
    return (
      <div
        role="radiogroup"
        aria-label={t("menuLabel")}
        data-testid="theme-switcher-segmented"
        className={cn(
          "inline-flex items-center rounded-md border border-border bg-surface-muted p-0.5",
          className,
        )}
      >
        {THEME_PREFERENCES.map((option) => {
          const Icon = OPTION_ICONS[option];
          const isActive = activePreference === option;
          return (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={isActive}
              data-testid={`theme-segmented-${option}`}
              onClick={() => handleSelect(option)}
              className={cn(
                "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-sm px-2.5 text-xs font-medium whitespace-nowrap transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                isActive
                  ? "bg-surface-elevated text-foreground shadow-[var(--shadow-sm)]"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t(`options.${option}`)}</span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={t("toggleAriaLabel")}
          title={t("currentStatus", {
            theme: t(`options.${activePreference}`),
          })}
          data-testid="theme-switcher-trigger"
          className={cn("shrink-0 md:h-10 md:w-10", className)}
        >
          <TriggerIcon className="h-4 w-4" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[10rem]">
        <DropdownMenuLabel className="text-xs text-fg-tertiary">
          {t("menuLabel")}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {THEME_PREFERENCES.map((option) => {
          const Icon = OPTION_ICONS[option];
          const isActive = activePreference === option;
          return (
            <DropdownMenuItem
              key={option}
              role="menuitemradio"
              aria-checked={isActive}
              data-testid={`theme-option-${option}`}
              onSelect={() => handleSelect(option)}
              className={cn(
                "flex items-center justify-between gap-2",
                isActive && "bg-primary-soft text-primary focus:bg-primary-soft focus:text-primary",
              )}
            >
              <span className="flex items-center gap-2">
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t(`options.${option}`)}</span>
              </span>
              {isActive ? (
                <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : null}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
