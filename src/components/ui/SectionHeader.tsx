import type { ReactNode } from "react";

export interface SectionHeaderProps {
  children: ReactNode;
  action?: ReactNode;
}

export function SectionHeader({ children, action }: SectionHeaderProps) {
  return (
    <div className="flex items-center justify-between px-2 py-1">
      <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {children}
      </span>
      {action}
    </div>
  );
}
