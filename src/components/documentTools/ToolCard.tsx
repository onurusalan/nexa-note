import type { ReactNode } from "react";

/**
 * One tool entry on the Document Tools home screen. `available` controls
 * whether this renders as a real, keyboard-activatable button (a working
 * tool) or an honestly-labeled, non-interactive "Coming soon" card —
 * never a disabled-looking button that implies a feature which silently
 * does nothing. See docs/DOCUMENT_TOOLS_ARCHITECTURE.md "Honest UI
 * States".
 */
export function ToolCard({
  icon,
  title,
  description,
  available,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  available: boolean;
  onClick?: () => void;
}) {
  if (!available) {
    return (
      <div className="flex flex-col gap-2 rounded-lg border border-dashed border-border p-4 opacity-70">
        <div className="flex items-center gap-2 text-muted-foreground">
          {icon}
          <span className="text-sm font-medium">{title}</span>
          <span className="ml-auto rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            Coming soon
          </span>
        </div>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-col gap-2 rounded-lg border border-border p-4 text-left hover:bg-muted"
    >
      <div className="flex items-center gap-2 text-foreground">
        {icon}
        <span className="text-sm font-medium">{title}</span>
      </div>
      <p className="text-xs text-muted-foreground">{description}</p>
    </button>
  );
}
