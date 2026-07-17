import type { AutosaveStatus } from "../../lib/autosaveController";

const LABELS: Record<AutosaveStatus, string> = {
  idle: "Saved",
  saved: "Saved",
  unsaved: "Unsaved changes",
  saving: "Saving…",
  error: "Could not save",
};

/**
 * Compact, restrained save-status text — not a toast, doesn't flash on
 * every keystroke (the autosave controller only transitions status on
 * meaningful events: a real edit, a save starting, and a save settling —
 * see `src/lib/autosaveController.ts`). `role="status"` with
 * `aria-live="polite"` announces changes to assistive tech without
 * interrupting typing. Exposes no SQL/plugin/internal detail — see
 * `toUserMessage` for how the underlying error is translated before it
 * ever reaches `errorMessage`.
 */
export function SaveStatusIndicator({
  status,
  errorMessage,
}: {
  status: AutosaveStatus;
  errorMessage: string | null;
}) {
  const label = LABELS[status];
  const isError = status === "error";

  return (
    <div
      role="status"
      aria-live="polite"
      className={`text-xs ${isError ? "text-destructive" : "text-muted-foreground"}`}
    >
      {isError && errorMessage ? errorMessage : label}
    </div>
  );
}
