import { useState } from "react";
import { SidePanel } from "../ui/SidePanel";
import { Button } from "../ui/Button";

export interface WhiteboardDecisionBranchPanelProps {
  open: boolean;
  /** Whether exactly one compatible (unlocked, real NexaNote decision node) element is currently selected — drives the empty state. */
  decisionNodeSelected: boolean;
  onClose: () => void;
  onAddYes: () => void;
  onAddNo: () => void;
  onAddBoth: () => void;
  onAddCustom: (labelText: string) => void;
}

const MAX_CUSTOM_LABEL_LENGTH = 60;

/**
 * Phase 8.3 — decision-branch creation. Only ever active for exactly
 * one selected, real (metadata-tagged) decision node — see
 * `isDecisionNode()` in `decisionBranches.ts` and
 * docs/WHITEBOARD_CONNECTORS.md "Phase 8.3".
 */
export function WhiteboardDecisionBranchPanel({
  open,
  decisionNodeSelected,
  onClose,
  onAddYes,
  onAddNo,
  onAddBoth,
  onAddCustom,
}: WhiteboardDecisionBranchPanelProps) {
  const [customLabel, setCustomLabel] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);

  function handleAddCustom() {
    const trimmed = customLabel.trim();
    if (trimmed.length === 0) {
      setValidationError("Enter a label for the branch.");
      return;
    }
    if (trimmed.length > MAX_CUSTOM_LABEL_LENGTH) {
      setValidationError(`Keep the label under ${MAX_CUSTOM_LABEL_LENGTH} characters.`);
      return;
    }
    setValidationError(null);
    onAddCustom(trimmed);
    setCustomLabel("");
  }

  return (
    <SidePanel open={open} titleId="whiteboard-decision-branch-title" title="Decision branch" onClose={onClose}>
      {!decisionNodeSelected ? (
        <p className="text-sm text-muted-foreground">
          Select a single decision node (a template or component-library decision diamond) to add branches to it.
        </p>
      ) : (
        <div className="flex flex-col gap-4">
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-xs font-medium text-muted-foreground">Add a branch</legend>
            <div className="grid grid-cols-1 gap-1.5">
              <Button type="button" variant="secondary" onClick={onAddYes}>
                Add Yes branch
              </Button>
              <Button type="button" variant="secondary" onClick={onAddNo}>
                Add No branch
              </Button>
              <Button type="button" variant="primary" onClick={onAddBoth}>
                Add Yes and No branches
              </Button>
            </div>
          </fieldset>

          <fieldset className="flex flex-col gap-2 border-t border-border pt-3">
            <legend className="mb-1 text-xs font-medium text-muted-foreground">Custom branch</legend>
            <div className="flex gap-1.5">
              <input
                type="text"
                aria-label="Custom branch label"
                aria-describedby={validationError ? "decision-branch-custom-error" : undefined}
                aria-invalid={validationError ? true : undefined}
                placeholder="Branch label…"
                value={customLabel}
                onChange={(event) => {
                  setCustomLabel(event.target.value);
                  if (validationError) setValidationError(null);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") handleAddCustom();
                }}
                className="w-full min-w-0 rounded-md border border-border px-2.5 py-1.5 text-sm"
              />
              <Button type="button" variant="secondary" size="sm" onClick={handleAddCustom}>
                Add
              </Button>
            </div>
            {validationError && (
              <p id="decision-branch-custom-error" role="alert" className="text-xs text-destructive">
                {validationError}
              </p>
            )}
          </fieldset>
        </div>
      )}
    </SidePanel>
  );
}
