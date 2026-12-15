"use client";

import { useTranslations } from "next-intl";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { ReadingDepth } from "@/lib/deep-dive/types";

interface DepthToggleProps {
  value: ReadingDepth;
  onChange: (depth: ReadingDepth) => void;
}

const DEPTH_OPTIONS: readonly ReadingDepth[] = [
  "simple",
  "detailed",
  "academic",
];

export function DepthToggle({ value, onChange }: DepthToggleProps) {
  const t = useTranslations("deepDive.depth");

  return (
    <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
      <Tabs
        value={value}
        onValueChange={(nextValue) => {
          if (
            nextValue === "simple" ||
            nextValue === "detailed" ||
            nextValue === "academic"
          ) {
            onChange(nextValue);
          }
        }}
      >
        <TabsList aria-label={t("ariaLabel")}>
          {DEPTH_OPTIONS.map((depth) => (
            <TabsTrigger key={depth} value={depth}>
              {t(`labels.${depth}`)}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <p className="text-caption text-fg-tertiary">
        {t(`descriptions.${value}`)}
      </p>
    </div>
  );
}
