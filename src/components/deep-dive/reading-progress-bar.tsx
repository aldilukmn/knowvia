"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";

interface ReadingProgressBarProps {
  targetId: string;
}

export function ReadingProgressBar({ targetId }: ReadingProgressBarProps) {
  const t = useTranslations("deepDive");
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    function updateProgress() {
      const target = document.getElementById(targetId);
      if (!target) {
        return;
      }
      const rect = target.getBoundingClientRect();
      const totalScrollable = Math.max(1, target.offsetHeight - window.innerHeight);
      const scrolled = Math.min(Math.max(0, -rect.top), totalScrollable);
      const pct = Math.round((scrolled / totalScrollable) * 100);
      setProgress(Math.min(100, Math.max(0, pct)));
    }

    updateProgress();
    window.addEventListener("scroll", updateProgress, { passive: true });
    window.addEventListener("resize", updateProgress, { passive: true });
    return () => {
      window.removeEventListener("scroll", updateProgress);
      window.removeEventListener("resize", updateProgress);
    };
  }, [targetId]);

  return (
    <div
      role="progressbar"
      aria-label={t("readingProgressLabel")}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={progress}
      className="h-0.5 w-full overflow-hidden bg-muted"
    >
      <div
        className="h-full bg-primary transition-[width] duration-[var(--duration-fast)] ease-[var(--ease-standard)]"
        style={{ width: `${progress}%` }}
      />
    </div>
  );
}
