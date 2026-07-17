import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { IconButton } from "../ui/IconButton";

export function SidebarHeader({
  collapsed,
  onToggle,
}: {
  collapsed: boolean;
  onToggle: () => void;
}) {
  if (collapsed) {
    return (
      <div className="flex h-12 items-center justify-center border-b border-border">
        <IconButton label="Expand sidebar" onClick={onToggle}>
          <PanelLeftOpen aria-hidden="true" size={16} />
        </IconButton>
      </div>
    );
  }

  return (
    <div className="flex h-12 items-center justify-between border-b border-border px-3">
      <span className="text-sm font-semibold tracking-tight text-sidebar-foreground">
        NexaNote
      </span>
      <IconButton label="Collapse sidebar" onClick={onToggle}>
        <PanelLeftClose aria-hidden="true" size={16} />
      </IconButton>
    </div>
  );
}
