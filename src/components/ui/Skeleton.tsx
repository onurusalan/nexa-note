import type { HTMLAttributes } from "react";

/** Restrained loading placeholder — avoids full-screen spinners for small local operations. */
export function Skeleton({ className = "", ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      role="presentation"
      className={`animate-pulse rounded-md bg-muted ${className}`}
      {...props}
    />
  );
}
