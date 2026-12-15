"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/skeleton";
import type { ChartBlockData } from "./chart-block-inner";

const DynamicChartInner = dynamic(
  () => import("./chart-block-inner").then((mod) => mod.ChartBlockInner),
  {
    ssr: false,
    loading: () => (
      <div className="rounded-lg border border-border bg-surface p-4 sm:p-5">
        <Skeleton className="mb-3 h-5 w-52" />
        <Skeleton className="h-[280px] w-full" />
      </div>
    ),
  },
);

interface ChartBlockProps {
  data: ChartBlockData;
  invalidMessage: string;
}

export function ChartBlock({ data, invalidMessage }: ChartBlockProps) {
  return <DynamicChartInner data={data} invalidMessage={invalidMessage} />;
}
