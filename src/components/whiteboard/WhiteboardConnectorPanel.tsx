import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { SidePanel } from "../ui/SidePanel";
import { Button } from "../ui/Button";
import { CONNECTOR_UI_PRESETS, type ConnectorPresetKey } from "../../lib/whiteboard/designTokens";
import { QUICK_CONNECTOR_LABELS } from "../../lib/whiteboard/connectorLabels";

export interface WhiteboardConnectorPanelProps {
  open: boolean;
  /** How many selected elements are real arrows — drives the empty state. */
  selectedArrowCount: number;
  /**
   * Exactly one arrow selected enables "Reverse direction" and the
   * label controls below — reversing/labeling a multi-arrow selection
   * at once has no single sensible meaning (a custom label especially
   * must never silently overwrite several different connectors' text
   * at once), so both are scoped to a single selected arrow. See
   * docs/WHITEBOARD_CONNECTORS.md "Phase 8.2".
   */
  canReverse: boolean;
  /** The single selected arrow's current label text, or `null` if it has none — drives whether "Remove label" is enabled and pre-fills the custom text input. */
  currentLabelText: string | null;
  onClose: () => void;
  onApplyPreset: (presetId: ConnectorPresetKey) => void;
  onReverse: () => void;
  onSetLabel: (text: string) => void;
  onRemoveLabel: () => void;
}

/**
 * Phase 8.1/8.2 — the connector-editing panel: a curated preset picker
 * plus a real, structurally-bound label editor for the currently
 * selected arrow(s), not a rebuild of Excalidraw's own per-element
 * property panel. See docs/WHITEBOARD_CONNECTORS.md.
 */
export function WhiteboardConnectorPanel({
  open,
  selectedArrowCount,
  canReverse,
  currentLabelText,
  onClose,
  onApplyPreset,
  onReverse,
  onSetLabel,
  onRemoveLabel,
}: WhiteboardConnectorPanelProps) {
  const [presetId, setPresetId] = useState<ConnectorPresetKey>("primaryArrow");
  // Not pre-filled from `currentLabelText`: this panel component stays
  // mounted across opens (only its `SidePanel` child unmounts), so a
  // `useState` initial value here would only ever reflect whichever
  // arrow was selected the very first time the panel opened — the
  // current label is shown as static read-only text instead (below),
  // which is always fresh.
  const [customLabel, setCustomLabel] = useState("");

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

          <fieldset className="flex flex-col gap-2 border-t border-border pt-3">
            <legend className="mb-1 text-xs font-medium text-muted-foreground">
              Label {canReverse ? "" : "(select exactly one arrow)"}
            </legend>
            {!canReverse ? (
              <p className="text-xs text-muted-foreground">Labels can only be added to one arrow at a time.</p>
            ) : (
              <>
                {currentLabelText && (
                  <p className="text-xs text-muted-foreground">
                    Current: <span className="font-medium text-foreground">{currentLabelText}</span>
                  </p>
                )}
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_CONNECTOR_LABELS.map((quickLabel) => (
                    <button
                      key={quickLabel}
                      type="button"
                      onClick={() => onSetLabel(quickLabel)}
                      className="rounded-full border border-border px-2.5 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      {quickLabel}
                    </button>
                  ))}
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    aria-label="Custom connector label"
                    placeholder="Custom label…"
                    value={customLabel}
                    onChange={(event) => setCustomLabel(event.target.value)}
                    className="w-full min-w-0 rounded-md border border-border px-2.5 py-1.5 text-sm"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={customLabel.trim().length === 0}
                    onClick={() => {
                      onSetLabel(customLabel);
                      setCustomLabel("");
                    }}
                  >
                    Set
                  </Button>
                </div>
                <Button type="button" variant="secondary" size="sm" disabled={!currentLabelText} onClick={onRemoveLabel}>
                  Remove label
                </Button>
              </>
            )}
          </fieldset>
        </div>
      )}
    </SidePanel>
  );
}
