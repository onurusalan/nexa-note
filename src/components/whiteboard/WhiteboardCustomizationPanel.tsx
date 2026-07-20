import { useState } from "react";
import { SidePanel } from "../ui/SidePanel";
import { Button } from "../ui/Button";
import { ConfirmationDialog } from "../ui/ConfirmationDialog";
import { STYLE_PRESETS, type StylePresetId } from "../../lib/whiteboard/customizationPresets";
import type { CustomizationScope } from "../../lib/whiteboard/applyCustomization";

export interface WhiteboardCustomizationPanelProps {
  open: boolean;
  /** How many template-tagged elements currently exist on the board — drives the empty state and the scope options' element counts. */
  taggedElementCount: number;
  /** How many template-tagged elements are currently selected — 0 disables the "Selected elements" scope. */
  taggedSelectedCount: number;
  onClose: () => void;
  onApply: (presetId: StylePresetId, scope: CustomizationScope) => void;
  onReset: (scope: CustomizationScope) => void;
}

const SCOPE_OPTIONS: { value: CustomizationScope; label: string }[] = [
  { value: "selection", label: "Selected elements only" },
  { value: "template", label: "Original template elements" },
  { value: "whole-scene", label: "Entire whiteboard (template elements only)" },
];

/**
 * The Phase 5 customization panel — a curated preset picker plus an
 * explicit, labeled scope choice, not a rebuild of Excalidraw's own
 * per-element property panel. See docs/WHITEBOARD_CUSTOMIZATION.md.
 *
 * Both "Apply" and "Reset" are one explicit action each (never a live
 * "preview as you drag a slider" — see that doc's "Live Preview"
 * section for why), and `onReset` for the two broad scopes
 * ("template"/"whole-scene") is gated behind a real confirmation
 * dialog here, before `onReset` is ever called — the caller never
 * needs to gate that itself.
 */
export function WhiteboardCustomizationPanel({
  open,
  taggedElementCount,
  taggedSelectedCount,
  onClose,
  onApply,
  onReset,
}: WhiteboardCustomizationPanelProps) {
  const [presetId, setPresetId] = useState<StylePresetId>("professional");
  const [scope, setScope] = useState<CustomizationScope>("whole-scene");
  const [pendingResetScope, setPendingResetScope] = useState<CustomizationScope | null>(null);

  const scopeIsUsable = (value: CustomizationScope) => (value === "selection" ? taggedSelectedCount > 0 : taggedElementCount > 0);
  const canApply = taggedElementCount > 0 && scopeIsUsable(scope);

  function requestReset() {
    if (scope === "selection") {
      onReset(scope);
      return;
    }
    // "Ask for confirmation if the operation affects many elements" —
    // both non-selection scopes can affect the whole board, so both
    // are gated; "selection" (bounded to whatever the user just
    // picked, already an explicit, visible choice) is not.
    setPendingResetScope(scope);
  }

  return (
    <>
      <SidePanel open={open} titleId="whiteboard-customization-title" title="Customize template" onClose={onClose}>
        {taggedElementCount === 0 ? (
          <p className="text-sm text-muted-foreground">
            This board has no recognized template elements to customize yet. Start from a built-in template, or use
            the component library, to get elements this panel can restyle.
          </p>
        ) : (
          <div className="flex flex-col gap-4">
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-xs font-medium text-muted-foreground">Style preset</legend>
              <div role="radiogroup" aria-label="Style preset" className="flex flex-col gap-1.5">
                {STYLE_PRESETS.map((preset) => (
                  <label
                    key={preset.id}
                    className="flex cursor-pointer items-start gap-2 rounded-md border border-border p-2 text-sm hover:bg-muted"
                  >
                    <input
                      type="radio"
                      name="style-preset"
                      className="mt-0.5"
                      checked={presetId === preset.id}
                      onChange={() => setPresetId(preset.id)}
                    />
                    <span>
                      <span className="block font-medium text-foreground">{preset.name}</span>
                      <span className="block text-xs text-muted-foreground">{preset.description}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-xs font-medium text-muted-foreground">Apply to</legend>
              <div role="radiogroup" aria-label="Customization scope" className="flex flex-col gap-1.5">
                {SCOPE_OPTIONS.map((option) => {
                  const usable = scopeIsUsable(option.value);
                  return (
                    <label
                      key={option.value}
                      className={`flex items-center gap-2 rounded-md border border-border p-2 text-sm ${
                        usable ? "cursor-pointer hover:bg-muted" : "cursor-not-allowed opacity-50"
                      }`}
                    >
                      <input
                        type="radio"
                        name="customization-scope"
                        checked={scope === option.value}
                        disabled={!usable}
                        onChange={() => setScope(option.value)}
                      />
                      {option.label}
                      {option.value === "selection" && (
                        <span className="ml-auto text-xs text-muted-foreground">{taggedSelectedCount} selected</span>
                      )}
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <div className="flex justify-end gap-2 border-t border-border pt-3">
              <Button type="button" variant="secondary" onClick={requestReset}>
                Reset template styling
              </Button>
              <Button type="button" variant="primary" disabled={!canApply} onClick={() => onApply(presetId, scope)}>
                Apply
              </Button>
            </div>
          </div>
        )}
      </SidePanel>
      <ConfirmationDialog
        open={pendingResetScope !== null}
        title="Reset template styling?"
        description={
          pendingResetScope === "whole-scene"
            ? "This restores every template element on this whiteboard to its original style. Your text, images, links, and layout are all preserved."
            : "This restores the original template's elements to their original style. Your text, images, links, and layout are all preserved."
        }
        confirmLabel="Reset styling"
        onConfirm={() => {
          if (pendingResetScope) onReset(pendingResetScope);
          setPendingResetScope(null);
        }}
        onCancel={() => setPendingResetScope(null)}
      />
    </>
  );
}
