import { AlignCenter, StretchHorizontal } from "lucide-react";
import { useUiStore, type PageWidthMode } from "../../state/uiStore";

/**
 * Local, per-session page-width preference (Phase 2B). Not persisted to
 * SQLite — a session-only UI convenience, not a document property — see
 * docs/EDITOR_ARCHITECTURE.md "Page Width Mode" for why a full settings
 * system/database column was judged out of scope for this phase.
 */
export function PageWidthToggle({ pageId }: { pageId: string }) {
  const mode = useUiStore((s) => s.pageWidthModes.get(pageId) ?? "normal");
  const setPageWidthMode = useUiStore((s) => s.setPageWidthMode);

  function setMode(next: PageWidthMode) {
    setPageWidthMode(pageId, next);
  }

  return (
    <div role="group" aria-label="Page width" className="flex items-center gap-0.5">
      <button
        type="button"
        aria-pressed={mode === "normal"}
        aria-label="Normal width"
        title="Normal width"
        onClick={() => setMode("normal")}
        className={`rounded p-1 ${mode === "normal" ? "bg-muted text-foreground" : "text-muted-foreground hover:bg-muted"}`}
      >
        <AlignCenter size={14} aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-pressed={mode === "full"}
        aria-label="Full width"
        title="Full width"
        onClick={() => setMode("full")}
        className={`rounded p-1 ${mode === "full" ? "bg-muted text-foreground" : "text-muted-foreground hover:bg-muted"}`}
      >
        <StretchHorizontal size={14} aria-hidden="true" />
      </button>
    </div>
  );
}
