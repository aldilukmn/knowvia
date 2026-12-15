import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../messages/en.json";
import idMessages from "../../messages/id.json";
import { ThemeProvider, useTheme } from "@/components/theme/theme-provider";
import { ThemeSwitcher } from "@/components/theme/theme-switcher";
import {
  THEME_INIT_SCRIPT,
  THEME_STORAGE_KEY,
  readStoredThemePreference,
  writeStoredThemePreference,
} from "@/lib/theme/theme";

type MediaChangeListener = (event: MediaQueryListEvent) => void;

function createMockMatchMedia(initialMatches: boolean) {
  let matches = initialMatches;
  const listeners = new Set<MediaChangeListener>();

  const mockFn = vi.fn().mockImplementation((query: string) => ({
    matches,
    media: query,
    onchange: null,
    addEventListener: (_event: string, cb: MediaChangeListener) => {
      listeners.add(cb);
    },
    removeEventListener: (_event: string, cb: MediaChangeListener) => {
      listeners.delete(cb);
    },
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));

  return {
    mockFn,
    triggerChange(nextDark: boolean) {
      matches = nextDark;
      const event = { matches: nextDark } as MediaQueryListEvent;
      for (const listener of listeners) {
        listener(event);
      }
    },
  };
}

function ThemeStatusProbe() {
  const { theme, resolvedTheme, mounted } = useTheme();
  return (
    <div data-testid="theme-probe">
      {`${theme}:${resolvedTheme}:${mounted}`}
    </div>
  );
}

function renderWithTheme(locale: "id" | "en", ui: ReactNode) {
  const messages = locale === "id" ? idMessages : enMessages;
  return render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      <ThemeProvider>{ui}</ThemeProvider>
    </NextIntlClientProvider>,
  );
}

describe("Phase 1.7C: Theme System, Anti-FOUC, & ThemeSwitcher", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove("dark");
    document.documentElement.removeAttribute("data-theme");
    document.documentElement.style.colorScheme = "";
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("defaults new users to 'system' and follows OS dark/light preference dynamically", () => {
    const mm = createMockMatchMedia(true);
    vi.stubGlobal("matchMedia", mm.mockFn);

    renderWithTheme("id", <ThemeStatusProbe />);

    expect(screen.getByTestId("theme-probe")).toHaveTextContent("system:dark:true");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(document.documentElement.style.colorScheme).toBe("dark");

    act(() => {
      mm.triggerChange(false);
    });

    expect(screen.getByTestId("theme-probe")).toHaveTextContent("system:light:true");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(document.documentElement.style.colorScheme).toBe("light");
  });

  it("persists manual light/dark selection to localStorage and restores across remount", () => {
    const mm = createMockMatchMedia(false);
    vi.stubGlobal("matchMedia", mm.mockFn);

    const { unmount } = renderWithTheme(
      "id",
      <>
        <ThemeStatusProbe />
        <ThemeSwitcher variant="segmented" />
      </>,
    );

    const darkRadio = screen.getByTestId("theme-segmented-dark");
    fireEvent.click(darkRadio);

    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(screen.getByTestId("theme-probe")).toHaveTextContent("dark:dark:true");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(darkRadio).toHaveAttribute("aria-checked", "true");

    unmount();
    document.documentElement.classList.remove("dark");

    renderWithTheme("en", <ThemeStatusProbe />);
    expect(screen.getByTestId("theme-probe")).toHaveTextContent("dark:dark:true");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("executes synchronous anti-FOUC init script cleanly for stored and system preferences", () => {
    const mm = createMockMatchMedia(true);
    vi.stubGlobal("matchMedia", mm.mockFn);

    // Default system (dark OS) -> sets .dark before React hydration
    window.localStorage.removeItem(THEME_STORAGE_KEY);
    new Function(THEME_INIT_SCRIPT)();
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");

    // Manual light overrides dark OS
    window.localStorage.setItem(THEME_STORAGE_KEY, "light");
    new Function(THEME_INIT_SCRIPT)();
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
  });

  it("renders accessible bilingual labels for segmented switcher in Indonesian and English", () => {
    const mm = createMockMatchMedia(false);
    vi.stubGlobal("matchMedia", mm.mockFn);

    renderWithTheme(
      "id",
      <>
        <ThemeSwitcher variant="segmented" />
        <ThemeSwitcher variant="dropdown" />
      </>,
    );

    expect(
      screen.getByRole("radiogroup", { name: idMessages.theme.menuLabel }),
    ).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Terang" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Gelap" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Sistem" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(
      screen.getByRole("button", { name: idMessages.theme.toggleAriaLabel }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "Gelap" }));
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    cleanup();

    renderWithTheme("en", <ThemeSwitcher variant="segmented" />);
    expect(
      screen.getByRole("radiogroup", { name: enMessages.theme.menuLabel }),
    ).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Light" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Dark" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByRole("radio", { name: "System" })).toBeInTheDocument();
  });

  it("falls back to 'system' when localStorage contains an invalid value", () => {
    const mm = createMockMatchMedia(true);
    vi.stubGlobal("matchMedia", mm.mockFn);

    for (const invalidVal of ["sepia", ""]) {
      window.localStorage.setItem(THEME_STORAGE_KEY, invalidVal);
      expect(readStoredThemePreference()).toBe("system");

      document.documentElement.classList.remove("dark");
      document.documentElement.removeAttribute("data-theme");
      expect(() => new Function(THEME_INIT_SCRIPT)()).not.toThrow();
      expect(document.documentElement.classList.contains("dark")).toBe(true);
      expect(document.documentElement.getAttribute("data-theme")).toBe("dark");

      renderWithTheme("id", <ThemeStatusProbe />);
      expect(screen.getByTestId("theme-probe")).toHaveTextContent("system:dark:true");
      cleanup();
    }
  });

  it("handles inaccessible localStorage gracefully without crashing and still resolves OS theme on mount", () => {
    const mm = createMockMatchMedia(true);
    vi.stubGlobal("matchMedia", mm.mockFn);

    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("Storage access denied", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Storage access denied", "SecurityError");
    });

    expect(readStoredThemePreference()).toBe("system");
    expect(() => writeStoredThemePreference("dark")).not.toThrow();
    expect(() => new Function(THEME_INIT_SCRIPT)()).not.toThrow();

    renderWithTheme(
      "en",
      <>
        <ThemeStatusProbe />
        <ThemeSwitcher variant="segmented" />
      </>,
    );

    expect(screen.getByTestId("theme-probe")).toHaveTextContent("system:dark:true");
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    expect(() => fireEvent.click(screen.getByTestId("theme-segmented-light"))).not.toThrow();
    expect(screen.getByTestId("theme-probe")).toHaveTextContent("light:light:true");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("does not override manual light/dark selection on OS media change and resumes when switched back to 'system'", () => {
    const mm = createMockMatchMedia(false);
    vi.stubGlobal("matchMedia", mm.mockFn);

    renderWithTheme(
      "id",
      <>
        <ThemeStatusProbe />
        <ThemeSwitcher variant="segmented" />
      </>,
    );

    // Manual light stays light even when OS switches to dark
    fireEvent.click(screen.getByTestId("theme-segmented-light"));
    expect(screen.getByTestId("theme-probe")).toHaveTextContent("light:light:true");

    act(() => {
      mm.triggerChange(true);
    });
    expect(screen.getByTestId("theme-probe")).toHaveTextContent("light:light:true");
    expect(document.documentElement.classList.contains("dark")).toBe(false);

    // Manual dark stays dark even when OS switches to light
    fireEvent.click(screen.getByTestId("theme-segmented-dark"));
    expect(screen.getByTestId("theme-probe")).toHaveTextContent("dark:dark:true");

    act(() => {
      mm.triggerChange(false);
    });
    expect(screen.getByTestId("theme-probe")).toHaveTextContent("dark:dark:true");
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    // Switch back to system -> follows OS immediately (currently light), then OS change -> dark
    fireEvent.click(screen.getByTestId("theme-segmented-system"));
    expect(screen.getByTestId("theme-probe")).toHaveTextContent("system:light:true");
    expect(document.documentElement.classList.contains("dark")).toBe(false);

    act(() => {
      mm.triggerChange(true);
    });
    expect(screen.getByTestId("theme-probe")).toHaveTextContent("system:dark:true");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("synchronizes across tabs via StorageEvent while ignoring unrelated keys", () => {
    const mm = createMockMatchMedia(true);
    vi.stubGlobal("matchMedia", mm.mockFn);

    renderWithTheme("id", <ThemeStatusProbe />);
    expect(screen.getByTestId("theme-probe")).toHaveTextContent("system:dark:true");

    act(() => {
      window.dispatchEvent(
        new StorageEvent("storage", { key: "other-key", newValue: "light" }),
      );
    });
    expect(screen.getByTestId("theme-probe")).toHaveTextContent("system:dark:true");

    act(() => {
      window.dispatchEvent(
        new StorageEvent("storage", { key: THEME_STORAGE_KEY, newValue: "light" }),
      );
    });
    expect(screen.getByTestId("theme-probe")).toHaveTextContent("light:light:true");
    expect(document.documentElement.classList.contains("dark")).toBe(false);

    act(() => {
      window.dispatchEvent(
        new StorageEvent("storage", { key: THEME_STORAGE_KEY, newValue: "dark" }),
      );
    });
    expect(screen.getByTestId("theme-probe")).toHaveTextContent("dark:dark:true");
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    act(() => {
      window.dispatchEvent(
        new StorageEvent("storage", { key: THEME_STORAGE_KEY, newValue: "invalid" }),
      );
    });
    expect(screen.getByTestId("theme-probe")).toHaveTextContent("system:dark:true");

    act(() => {
      window.dispatchEvent(
        new StorageEvent("storage", { key: THEME_STORAGE_KEY, newValue: null }),
      );
    });
    expect(screen.getByTestId("theme-probe")).toHaveTextContent("system:dark:true");
  });
});
