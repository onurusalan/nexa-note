import type { ReactNode } from "react";
import {
  LayoutTemplate,
  StickyNote,
  Type,
  Workflow,
  ImageIcon,
  Link2,
  Shapes,
  Keyboard,
  X,
} from "lucide-react";
import { Button } from "../ui/Button";

export interface WhiteboardOnboardingProps {
  onStartFromTemplate: () => void;
  onAddSticky: () => void;
  onAddText: () => void;
  onAddDiagramNode: () => void;
  onAddImage: () => void;
  onAddPageLink: () => void;
  onOpenComponentLibrary: () => void;
  onViewShortcuts: () => void;
  onDismiss: () => void;
}

/**
 * Phase 10 — the blank-whiteboard starter surface. A restrained,
 * slim strip — but rendered as a normal flow element directly above
 * the canvas (a second, shorter header row), never absolutely
 * positioned *over* it. An earlier version overlaid the canvas
 * directly and reliably intercepted clicks meant for Excalidraw's own
 * always-on-top-center tool selector (rectangle/arrow/text/etc.) —
 * not just a hypothetical, a real regression caught by
 * `e2e/whiteboardLayoutTools.spec.ts`. Rendering in normal flow
 * (shrinking the canvas by this strip's height instead of floating
 * over it) makes that whole class of overlap structurally impossible,
 * without needing to reverse-engineer Excalidraw's own toolbar
 * geometry. Never a blocking modal: no focus trap, and the canvas
 * underneath is fully usable at all times. Every action below invokes
 * a real, already-shipped application flow — see
 * docs/WHITEBOARD_ONBOARDING.md for exactly which one each button
 * reuses.
 */
export function WhiteboardOnboarding({
  onStartFromTemplate,
  onAddSticky,
  onAddText,
  onAddDiagramNode,
  onAddImage,
  onAddPageLink,
  onOpenComponentLibrary,
  onViewShortcuts,
  onDismiss,
}: WhiteboardOnboardingProps) {
  return (
    <div
      role="region"
      aria-label="Whiteboard starter"
      className="flex shrink-0 flex-wrap items-center gap-3 border-b border-border bg-muted/40 px-3 py-1.5"
    >
      <div className="shrink-0">
        <h2 className="text-xs font-semibold leading-tight text-foreground">Start your whiteboard</h2>
        <p className="text-[11px] leading-tight text-muted-foreground">Choose a template or add your first item.</p>
      </div>

      <Button variant="primary" size="sm" className="shrink-0" onClick={onStartFromTemplate}>
        <LayoutTemplate aria-hidden="true" size={14} />
        <span>Start from template</span>
      </Button>

      <div className="flex shrink-0 flex-wrap items-center gap-1">
        <StarterActionButton icon={<StickyNote aria-hidden="true" size={14} />} label="Add sticky note" onClick={onAddSticky} />
        <StarterActionButton icon={<Type aria-hidden="true" size={14} />} label="Add text" onClick={onAddText} />
        <StarterActionButton icon={<Workflow aria-hidden="true" size={14} />} label="Add diagram node" onClick={onAddDiagramNode} />
        <StarterActionButton icon={<ImageIcon aria-hidden="true" size={14} />} label="Add image" onClick={onAddImage} />
        <StarterActionButton icon={<Link2 aria-hidden="true" size={14} />} label="Add page link" onClick={onAddPageLink} />
        <StarterActionButton icon={<Shapes aria-hidden="true" size={14} />} label="Open component library" onClick={onOpenComponentLibrary} />
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-2">
        <button
          type="button"
          className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
          onClick={onViewShortcuts}
        >
          <Keyboard aria-hidden="true" size={12} className="mr-1 inline" />
          Keyboard shortcuts
        </button>
        <button
          type="button"
          className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
          onClick={onDismiss}
        >
          Start with a blank canvas
        </button>
        <IconOnlyDismiss onClick={onDismiss} />
      </div>
    </div>
  );
}

function StarterActionButton({ icon, label, onClick }: { icon: ReactNode; label: string; onClick: () => void }) {
  return (
    <Button variant="secondary" size="sm" className="whitespace-nowrap" onClick={onClick} title={label}>
      {icon}
      <span>{label}</span>
    </Button>
  );
}

function IconOnlyDismiss({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label="Dismiss whiteboard starter"
      title="Dismiss"
      className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
      onClick={onClick}
    >
      <X aria-hidden="true" size={14} />
    </button>
  );
}
