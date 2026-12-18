import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/cn";

const alertVariants = cva("rounded-lg border p-4 text-sm [&>p]:mt-1", {
  variants: {
    variant: {
      default: "border-border bg-muted/40",
      info: "border-primary/30 bg-primary/5",
      warning: "border-warning/40 bg-warning/10",
      destructive: "border-destructive/40 bg-destructive/10",
    },
  },
  defaultVariants: { variant: "default" },
});

export interface AlertProps extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof alertVariants> {}
export const Alert = ({ className, variant, ...p }: AlertProps) => <div role="alert" className={cn(alertVariants({ variant }), className)} {...p} />;
export const AlertTitle = ({ className, ...p }: React.HTMLAttributes<HTMLHeadingElement>) => <h5 className={cn("font-semibold leading-none", className)} {...p} />;
