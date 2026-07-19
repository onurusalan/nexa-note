import { Loader2 } from "lucide-react";
import type { JobStage } from "../../lib/documentTools/jobTypes";

const STAGE_LABELS: Partial<Record<JobStage, string>> = {
  validating: "Validating files…",
  preparing: "Preparing…",
  processing: "Processing…",
  finalizing: "Finishing up…",
};

/**
 * Real, honest job-stage indicator — never a fake percentage. Every
 * `document_tools` operation is a single Tauri IPC round-trip with no
 * incremental progress signal, so this is deliberately indeterminate
 * (`role="status"` + a spinner), not a progress bar pretending to know
 * how far along it is.
 */
export function ConversionProgress({ stage, onCancel }: { stage: JobStage; onCancel?: () => void }) {
  const label = STAGE_LABELS[stage];
  if (!label) return null;
  return (
    <div
      className="flex items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-foreground"
      role="status"
      aria-live="polite"
    >
      <Loader2 className="nn-spin" size={16} aria-hidden="true" />
      <span>{label}</span>
      {onCancel && (
        <button
          type="button"
          className="ml-auto text-xs text-muted-foreground underline hover:text-foreground"
          onClick={onCancel}
        >
          Cancel
        </button>
      )}
    </div>
  );
}
