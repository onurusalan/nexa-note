import { forwardRef, type ButtonHTMLAttributes } from "react";

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Required: icon-only controls must always have an accessible name. */
  label: string;
  active?: boolean;
}

/**
 * A square icon-only button. Always carries `aria-label` (and a native
 * `title` for a mouse-hover tooltip) so it has an accessible name even
 * without visible text — see docs/PHASE_1B "Accessibility" notes.
 */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, active = false, className = "", type = "button", ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      aria-pressed={props["aria-pressed"] ?? undefined}
      className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md
        text-muted-foreground transition-colors hover:bg-muted hover:text-foreground
        disabled:pointer-events-none disabled:opacity-50
        ${active ? "bg-muted text-foreground" : ""} ${className}`}
      {...props}
    />
  );
});
