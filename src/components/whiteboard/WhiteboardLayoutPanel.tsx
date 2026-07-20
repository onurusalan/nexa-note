import { useState } from "react";
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  ArrowDownWideNarrow,
  ArrowRight,
  Grid3x3,
  MoveHorizontal,
  MoveVertical,
  Sparkles,
  StretchHorizontal,
  StretchVertical,
} from "lucide-react";
import { SidePanel } from "../ui/SidePanel";
import { Button } from "../ui/Button";
import type { DiagramDirection } from "../../lib/whiteboard/layoutTools";

export type LayoutAction =
  | "align-left"
  | "align-right"
  | "align-h-center"
  | "align-top"
  | "align-bottom"
  | "align-v-center"
  | "distribute-horizontal"
  | "distribute-vertical"
  | "match-width"
  | "match-height"
  | "stack-horizontal"
  | "stack-vertical"
  | "tidy";

export interface WhiteboardLayoutPanelProps {
  open: boolean;
  /** Non-connector, unlocked elements currently selected — drives which actions are enabled. */
  selectedCount: number;
  onClose: () => void;
  onAction: (action: LayoutAction) => void;
  onArrangeGrid: (columns: number) => void;
  onDiagramLayout: (direction: DiagramDirection) => void;
  /** Set (non-null) right after a diagram-layout attempt that couldn't be applied — cleared on the next successful action or panel close. */
  diagramLimitation: string | null;
}

const PAIR_ACTIONS: { action: LayoutAction; label: string; icon: typeof AlignStartHorizontal }[] = [
  { action: "align-left", label: "Align left", icon: AlignStartVertical },
  { action: "align-h-center", label: "Align center", icon: AlignCenterVertical },
  { action: "align-right", label: "Align right", icon: AlignEndVertical },
  { action: "align-top", label: "Align top", icon: AlignStartHorizontal },
  { action: "align-v-center", label: "Align middle", icon: AlignCenterHorizontal },
  { action: "align-bottom", label: "Align bottom", icon: AlignEndHorizontal },
  { action: "match-width", label: "Match width", icon: StretchHorizontal },
  { action: "match-height", label: "Match height", icon: StretchVertical },
  { action: "stack-horizontal", label: "Stack horizontally", icon: MoveHorizontal },
  { action: "stack-vertical", label: "Stack vertically", icon: MoveVertical },
];

const TRIO_ACTIONS: { action: LayoutAction; label: string; icon: typeof AlignStartHorizontal }[] = [
  { action: "distribute-horizontal", label: "Distribute horizontally", icon: MoveHorizontal },
  { action: "distribute-vertical", label: "Distribute vertically", icon: MoveVertical },
];

/**
 * Phase 6 — smart layout and spacing tools. All actions operate on the
 * current canvas selection; alignment/stacking/matching need 2+
 * eligible shapes, distribution needs 3+ (an equal-gap operation is
 * undefined for fewer). See docs/WHITEBOARD_LAYOUT_TOOLS.md.
 */
export function WhiteboardLayoutPanel({
  open,
  selectedCount,
  onClose,
  onAction,
  onArrangeGrid,
  onDiagramLayout,
  diagramLimitation,
}: WhiteboardLayoutPanelProps) {
  const [gridColumns, setGridColumns] = useState(3);
  const pairEnabled = selectedCount >= 2;
  const trioEnabled = selectedCount >= 3;

  return (
    <SidePanel open={open} titleId="whiteboard-layout-title" title="Layout tools" onClose={onClose}>
      {selectedCount === 0 ? (
        <p className="text-sm text-muted-foreground">
          Select two or more shapes on the canvas to align, distribute, or arrange them.
        </p>
      ) : (
        <div className="flex flex-col gap-4">
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-xs font-medium text-muted-foreground">Align &amp; match ({selectedCount} selected)</legend>
            <div className="grid grid-cols-2 gap-1.5">
              {PAIR_ACTIONS.map(({ action, label, icon: Icon }) => (
                <Button key={action} type="button" variant="secondary" disabled={!pairEnabled} onClick={() => onAction(action)}>
                  <Icon aria-hidden="true" size={14} />
                  <span className="ml-1.5 text-xs">{label}</span>
                </Button>
              ))}
            </div>
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-xs font-medium text-muted-foreground">Distribute (needs 3+)</legend>
            <div className="grid grid-cols-2 gap-1.5">
              {TRIO_ACTIONS.map(({ action, label, icon: Icon }) => (
                <Button key={action} type="button" variant="secondary" disabled={!trioEnabled} onClick={() => onAction(action)}>
                  <Icon aria-hidden="true" size={14} />
                  <span className="ml-1.5 text-xs">{label}</span>
                </Button>
              ))}
            </div>
          </fieldset>

          <fieldset className="flex flex-col gap-2 border-t border-border pt-3">
            <legend className="mb-1 text-xs font-medium text-muted-foreground">Arrange</legend>
            <div className="flex items-center gap-2">
              <label htmlFor="layout-grid-columns" className="text-xs text-muted-foreground">
                Grid columns
              </label>
              <input
                id="layout-grid-columns"
                type="number"
                min={1}
                max={12}
                value={gridColumns}
                onChange={(event) => setGridColumns(Math.max(1, Math.min(12, Number(event.target.value) || 1)))}
                className="w-16 rounded border border-border px-2 py-1 text-sm"
              />
              <Button type="button" variant="secondary" disabled={!pairEnabled} onClick={() => onArrangeGrid(gridColumns)}>
                <Grid3x3 aria-hidden="true" size={14} />
                <span className="ml-1.5 text-xs">Arrange grid</span>
              </Button>
            </div>
            <Button type="button" variant="primary" disabled={!pairEnabled} onClick={() => onAction("tidy")}>
              <Sparkles aria-hidden="true" size={14} />
              <span className="ml-1.5 text-xs">Tidy Selection</span>
            </Button>
          </fieldset>

          <fieldset className="flex flex-col gap-2 border-t border-border pt-3">
            <legend className="mb-1 text-xs font-medium text-muted-foreground">Diagram auto-layout</legend>
            <p className="text-xs text-muted-foreground">
              Only works for a selection where every connector is bound to a shape at both ends, with no cycles.
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              <Button type="button" variant="secondary" disabled={!pairEnabled} onClick={() => onDiagramLayout("vertical")}>
                <ArrowDownWideNarrow aria-hidden="true" size={14} />
                <span className="ml-1.5 text-xs">Flow top-to-bottom</span>
              </Button>
              <Button type="button" variant="secondary" disabled={!pairEnabled} onClick={() => onDiagramLayout("horizontal")}>
                <ArrowRight aria-hidden="true" size={14} />
                <span className="ml-1.5 text-xs">Flow left-to-right</span>
              </Button>
            </div>
            {diagramLimitation && (
              <p role="alert" className="text-xs text-destructive">
                {diagramLimitation}
              </p>
            )}
          </fieldset>
        </div>
      )}
    </SidePanel>
  );
}
