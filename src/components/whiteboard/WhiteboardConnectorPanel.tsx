import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { SidePanel } from "../ui/SidePanel";
import { Button } from "../ui/Button";
import { CONNECTOR_UI_PRESETS, type ConnectorPresetKey } from "../../lib/whiteboard/designTokens";

export interface WhiteboardConnectorPanelProps {
  open: boolean;
  /** How many selected elements are real arrows — drives the empty state. */
  selectedArrowCount: number;
  /** Exactly one arrow selected enables "Reverse direction" (reversing a multi-arrow selection at once has no single sensible meaning). */
  canReverse: boolean;
  onClose: () => void;
  onApplyPreset: (presetId: ConnectorPresetKey) => void;
  onReverse: () => void;
}

/**
 * Phase 8.1 — the connector-editing panel: a curated preset picker for
 * the currently-selected arrow(s), not a rebuild of Excalidraw's own
 * per-element property panel. See docs/WHITEBOARD_CONNECTORS.md.
 */
export function WhiteboardConnectorPanel({
  open,
  selectedArrowCount,
  canReverse,
  onClose,
  onApplyPreset,
  onReverse,
}: WhiteboardConnectorPanelProps) {
  const [presetId, setPresetId] = useState<ConnectorPresetKey>("primaryArrow");

  return (
    <SidePanel open={open} titleId="whiteboard-connector-title" title="Connector style" onClose={onClose}>
      {selectedArrowCount === 0 ? (
        <p className="text-sm text-muted-foreground">Select one or more arrows on the canvas to change their style.</p>
      ) : (
        <div className="flex flex-col gap-4">
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-xs font-medium text-muted-foreground">
              Style preset ({selectedArrowCount} arrow{selectedArrowCount === 1 ? "" : "s"} selected)
            </legend>
            <div role="radiogroup" aria-label="Connector preset" className="flex flex-col gap-1.5">
              {CONNECTOR_UI_PRESETS.map((preset) => (
                <label
                  key={preset.id}
                  className="flex cursor-pointer items-start gap-2 rounded-md border border-border p-2 text-sm hover:bg-muted"
                >
                  <input
                    type="radio"
                    name="connector-preset"
                    className="mt-0.5"
                    checked={presetId === preset.id}
                    onChange={() => setPresetId(preset.id)}
                  />
                  <span>
                    <span className="block font-medium text-foreground">{preset.label}</span>
                    <span className="block text-xs text-muted-foreground">{preset.description}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="flex justify-between gap-2 border-t border-border pt-3">
            <Button type="button" variant="secondary" disabled={!canReverse} onClick={onReverse}>
              <RotateCcw aria-hidden="true" size={14} />
              <span className="ml-1.5 text-xs">Reverse direction</span>
            </Button>
            <Button type="button" variant="primary" onClick={() => onApplyPreset(presetId)}>
              Apply
            </Button>
          </div>
        </div>
      )}
    </SidePanel>
  );
}
