"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  DEFAULT_THEME_PREFERENCE,
  applyThemeToDocument,
  getSystemPrefersDark,
  isValidThemePreference,
  readStoredThemePreference,
  resolveThemePreference,
  THEME_STORAGE_KEY,
  writeStoredThemePreference,
  type ResolvedTheme,
  type ThemePreference,
} from "@/lib/theme/theme";

export interface ThemeContextValue {
  theme: ThemePreference;
  resolvedTheme: ResolvedTheme;
  mounted: boolean;
  setTheme: (nextTheme: ThemePreference) => void;
}

const DEFAULT_THEME_CONTEXT: ThemeContextValue = {
  theme: DEFAULT_THEME_PREFERENCE,
  resolvedTheme: "light",
  mounted: false,
  setTheme: () => {},
};

const ThemeContext = createContext<ThemeContextValue>(DEFAULT_THEME_CONTEXT);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemePreference>(DEFAULT_THEME_PREFERENCE);
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>("light");
  const [mounted, setMounted] = useState(false);

  const syncTheme = useCallback(
    (preference: ThemePreference, systemPrefersDark: boolean = getSystemPrefersDark()) => {
      const nextResolved = resolveThemePreference(preference, systemPrefersDark);
      setThemeState(preference);
      setResolvedTheme(nextResolved);
      applyThemeToDocument(nextResolved);
    },
    [],
  );

  useEffect(() => {
    const initialPreference = readStoredThemePreference();
    syncTheme(initialPreference);
    setMounted(true);
  }, [syncTheme]);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }

    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const handleMediaChange = (event: MediaQueryListEvent) => {
      if (theme === "system") {
        syncTheme("system", event.matches);
      }
    };

    mediaQuery.addEventListener("change", handleMediaChange);
    return () => {
      mediaQuery.removeEventListener("change", handleMediaChange);
    };
  }, [theme, syncTheme]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const handleStorageChange = (event: StorageEvent) => {
      if (event.key !== THEME_STORAGE_KEY) {
        return;
      }
      const nextPref = isValidThemePreference(event.newValue)
        ? event.newValue
        : DEFAULT_THEME_PREFERENCE;
      syncTheme(nextPref);
    };

    window.addEventListener("storage", handleStorageChange);
    return () => {
      window.removeEventListener("storage", handleStorageChange);
    };
  }, [syncTheme]);

  const setTheme = useCallback(
    (nextTheme: ThemePreference) => {
      writeStoredThemePreference(nextTheme);
      syncTheme(nextTheme);
    },
    [syncTheme],
  );

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      resolvedTheme,
      mounted,
      setTheme,
    }),
    [theme, resolvedTheme, mounted, setTheme],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
