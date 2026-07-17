import type { HTMLAttributes } from "react";

export function ScrollArea({ className = "", ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={`overflow-y-auto overflow-x-hidden ${className}`} {...props} />;
}
