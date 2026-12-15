"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export type ToastVariant = "success" | "error" | "info";

export interface ToastInput {
  id?: string;
  variant?: ToastVariant;
  title: string;
  description?: string;
  durationMs?: number;
  /** Number of route pathname transitions this toast may survive before auto-clearing. */
  surviveNavigations?: number;
}

interface ToastItem {
  id: string;
  variant: ToastVariant;
  title: string;
  description?: string;
  durationMs: number;
  remainingNavigations: number;
}

interface ToastContextValue {
  toast: (input: ToastInput) => string;
  dismiss: (id: string) => void;
  dismissAll: () => void;
}

const MAX_ACTIVE_TOASTS = 3;
const DEFAULT_SUCCESS_DURATION_MS = 4500;
const DEFAULT_INFO_DURATION_MS = 4500;
const DEFAULT_ERROR_DURATION_MS = 6000;

const NOOP_TOAST_CONTEXT: ToastContextValue = {
  toast: () => "",
  dismiss: () => {},
  dismissAll: () => {},
};

const ToastContext = createContext<ToastContextValue>(NOOP_TOAST_CONTEXT);

function getDefaultDurationMs(variant: ToastVariant): number {
  if (variant === "error") {
    return DEFAULT_ERROR_DURATION_MS;
  }
  if (variant === "info") {
    return DEFAULT_INFO_DURATION_MS;
  }
  return DEFAULT_SUCCESS_DURATION_MS;
}

function getToastStyles(variant: ToastVariant) {
  if (variant === "error") {
    return {
      cardClass: "border-[var(--destructive-border)]",
      badgeClass: "bg-[var(--destructive-soft)] text-[var(--destructive)]",
      Icon: AlertCircle,
    };
  }
  if (variant === "info") {
    return {
      cardClass: "border-[var(--info-border)]",
      badgeClass: "bg-[var(--info-soft)] text-[var(--info)]",
      Icon: Info,
    };
  }
  return {
    cardClass: "border-[var(--success-border)]",
    badgeClass: "bg-[var(--success-soft)] text-[var(--success)]",
    Icon: CheckCircle2,
  };
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const tCommon = useTranslations("common");
  const pathname = usePathname() ?? "";
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const previousPathnameRef = useRef<string>(pathname);

  const clearTimer = useCallback((id: string) => {
    const existingTimer = timersRef.current.get(id);
    if (existingTimer) {
      clearTimeout(existingTimer);
      timersRef.current.delete(id);
    }
  }, []);

  const clearAllTimers = useCallback(() => {
    for (const timer of timersRef.current.values()) {
      clearTimeout(timer);
    }
    timersRef.current.clear();
  }, []);

  const dismiss = useCallback(
    (id: string) => {
      clearTimer(id);
      setToasts((prev) => prev.filter((item) => item.id !== id));
    },
    [clearTimer],
  );

  const dismissAll = useCallback(() => {
    clearAllTimers();
    setToasts([]);
  }, [clearAllTimers]);

  const scheduleDismiss = useCallback(
    (id: string, durationMs: number) => {
      clearTimer(id);
      if (durationMs > 0 && Number.isFinite(durationMs)) {
        const timer = setTimeout(() => {
          timersRef.current.delete(id);
          setToasts((prev) => prev.filter((item) => item.id !== id));
        }, durationMs);
        timersRef.current.set(id, timer);
      }
    },
    [clearTimer],
  );

  const toast = useCallback(
    (input: ToastInput) => {
      const variant: ToastVariant = input.variant ?? "info";
      const durationMs =
        input.durationMs !== undefined
          ? input.durationMs
          : getDefaultDurationMs(variant);
      const id =
        input.id ??
        `${variant}::${input.title}::${input.description ?? ""}`;
      const remainingNavigations = Math.max(0, input.surviveNavigations ?? 0);

      const nextItem: ToastItem = {
        id,
        variant,
        title: input.title,
        description: input.description,
        durationMs,
        remainingNavigations,
      };

      setToasts((prev) => {
        const withoutDuplicate = prev.filter((item) => item.id !== id);
        const updated = [...withoutDuplicate, nextItem];
        if (updated.length > MAX_ACTIVE_TOASTS) {
          const evicted = updated.slice(0, updated.length - MAX_ACTIVE_TOASTS);
          for (const item of evicted) {
            clearTimer(item.id);
          }
          return updated.slice(updated.length - MAX_ACTIVE_TOASTS);
        }
        return updated;
      });

      scheduleDismiss(id, durationMs);
      return id;
    },
    [clearTimer, scheduleDismiss],
  );

  useEffect(() => {
    if (previousPathnameRef.current === pathname) {
      return;
    }
    previousPathnameRef.current = pathname;

    setToasts((prev) => {
      if (prev.length === 0) {
        return prev;
      }
      const next: ToastItem[] = [];
      for (const item of prev) {
        if (item.remainingNavigations > 0) {
          next.push({
            ...item,
            remainingNavigations: item.remainingNavigations - 1,
          });
        } else {
          clearTimer(item.id);
        }
      }
      return next;
    });
  }, [pathname, clearTimer]);

  useEffect(() => {
    return () => {
      clearAllTimers();
    };
  }, [clearAllTimers]);

  const contextValue = useMemo<ToastContextValue>(
    () => ({ toast, dismiss, dismissAll }),
    [toast, dismiss, dismissAll],
  );

  return (
    <ToastContext.Provider value={contextValue}>
      {children}
      <div
        aria-label="Notifications"
        data-testid="knowvia-toast-viewport"
        className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col items-end gap-2.5 sm:inset-x-auto sm:right-4 sm:w-full sm:max-w-sm"
      >
        {toasts.map((item) => {
          const { cardClass, badgeClass, Icon } = getToastStyles(item.variant);
          const isError = item.variant === "error";
          const hasDescription = Boolean(item.description);

          return (
            <div
              key={item.id}
              role={isError ? "alert" : "status"}
              aria-live={isError ? "assertive" : "polite"}
              aria-atomic="true"
              data-testid="knowvia-toast"
              data-toast-id={item.id}
              data-toast-variant={item.variant}
              className={cn(
                "pointer-events-auto flex gap-3 rounded-[var(--radius-lg)] border bg-[var(--bg-surface-elevated)] p-3.5 text-foreground shadow-[var(--shadow-md)] transition-opacity duration-[var(--duration-normal)] motion-reduce:transition-none",
                hasDescription
                  ? "w-full items-start"
                  : "w-full sm:w-auto items-center",
                cardClass,
              )}
            >
              <span
                className={cn(
                  "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
                  hasDescription && "mt-0.5",
                  badgeClass,
                )}
                aria-hidden="true"
              >
                <Icon className="h-4 w-4" />
              </span>

              <div
                className={cn(
                  "min-w-0 flex-1",
                  !hasDescription && "sm:flex-initial",
                )}
              >
                <p className="text-sm font-semibold leading-snug text-foreground">
                  {item.title}
                </p>
                {item.description ? (
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {item.description}
                  </p>
                ) : null}
              </div>

              <button
                type="button"
                onClick={() => dismiss(item.id)}
                aria-label={tCommon("close")}
                data-testid="knowvia-toast-close"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-muted-foreground transition-colors duration-[var(--duration-fast)] hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  return useContext(ToastContext);
}
