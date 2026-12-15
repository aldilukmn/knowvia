"use client";

import { useEffect } from "react";

interface LocaleHtmlSyncProps {
  locale: string;
}

/**
 * Synchronizes `<html lang>` on client-side transitions between `/id` and `/en`,
 * because Next.js preserves the root layout across `[locale]` sibling navigations.
 */
export function LocaleHtmlSync({ locale }: LocaleHtmlSyncProps) {
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  return null;
}
