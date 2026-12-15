import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium leading-[1.35] transition-colors [&_svg]:size-3.5 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "border-border bg-muted text-foreground",
        verified: "border-success-border bg-success-soft text-success",
        openAccess:
          "border-open-access-border bg-open-access-soft text-open-access",
        published: "border-published-border bg-published-soft text-published",
        warning: "border-warning-border bg-warning-soft text-warning",
        destructive:
          "border-destructive-border bg-destructive-soft text-destructive",
        info: "border-info-border bg-info-soft text-info",
        accent: "border-accent-border bg-accent-soft text-accent",
        outline: "border-border-strong bg-surface text-muted-foreground",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };
