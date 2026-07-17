import { type ReactNode } from "react";

export interface TooltipProps {
  label: string;
  children: ReactNode;
}

/**
 * Minimal hover/focus tooltip built with plain CSS (no positioning
 * library, no remote assets). The wrapped child is expected to already
 * carry its own accessible name (e.g. `aria-label`); this only adds a
 * visual hint, shown on both hover and keyboard focus so it isn't
 * hover-only.
 */
export function Tooltip({ label, children }: TooltipProps) {
  return (
    <span className="group relative inline-flex">
      {children}
      <span
        role="tooltip"
        className="pointer-events-none absolute left-1/2 top-full z-50 mt-1.5
          -translate-x-1/2 whitespace-nowrap rounded-md bg-foreground px-2 py-1
          text-xs text-background opacity-0 transition-opacity duration-100
          group-hover:opacity-100 group-focus-within:opacity-100"
      >
        {label}
      </span>
    </span>
  );
}
