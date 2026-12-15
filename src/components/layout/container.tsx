import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

export type ContainerSize = "reading" | "readingShell" | "main" | "wide";

const CONTAINER_WIDTH_MAP: Record<ContainerSize, string> = {
  reading: "max-w-[680px]",
  readingShell: "max-w-[1024px]",
  main: "max-w-[1160px]",
  wide: "max-w-[1280px]",
};

interface PageContainerProps extends HTMLAttributes<HTMLDivElement> {
  size?: ContainerSize;
  children: ReactNode;
}

export function PageContainer({
  size = "main",
  className,
  children,
  ...props
}: PageContainerProps) {
  return (
    <div
      className={cn(
        "mx-auto w-full px-4 md:px-6 lg:px-8",
        CONTAINER_WIDTH_MAP[size],
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

interface PageSectionProps extends HTMLAttributes<HTMLElement> {
  children: ReactNode;
}

export function PageSection({
  className,
  children,
  ...props
}: PageSectionProps) {
  return (
    <section className={cn("py-8 md:py-12", className)} {...props}>
      {children}
    </section>
  );
}
