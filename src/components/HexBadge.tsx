import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function HexBadge({
  children,
  size = "md",
  className,
}: {
  children: ReactNode;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const s = { sm: "h-7 w-8 text-xs", md: "h-10 w-11 text-sm", lg: "h-14 w-16 text-lg" }[size];
  return (
    <span
      aria-hidden="true"
      className={cn(
        "hex inline-flex shrink-0 items-center justify-center bg-primary font-bold text-primary-foreground",
        s,
        className,
      )}
    >
      {children}
    </span>
  );
}
