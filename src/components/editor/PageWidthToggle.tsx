import { AlignCenter, Maximize, Minimize2, StretchHorizontal } from "lucide-react";
import { useWorkspacePreferencesStore } from "../../settings/workspacePreferencesStore";
import type { PageWidth } from "../../settings/workspacePreferences";

/**
 * Global workspace preference (Phase D.2), persisted to `localStorage` —
 * promoted from the Phase 2B per-page, session-only toggle (see
 * docs/WORKSPACE_PREFERENCES.md "Page Width"). A per-page override never
 * had a real use case distinct from "the last width I picked," so this
 * intentionally applies to every page rather than reintroducing a
 * per-page map alongside the new persisted default.
 */
const OPTIONS: ReadonlyArray<{ value: PageWidth; label: string; icon: typeof AlignCenter }> = [
  { value: "narrow", label: "Narrow width", icon: Minimize2 },
  { value: "normal", label: "Normal width", icon: AlignCenter },
  { value: "wide", label: "Wide width", icon: StretchHorizontal },
  { value: "full", label: "Full width", icon: Maximize },
];

export function PageWidthToggle() {
  const mode = useWorkspacePreferencesStore((s) => s.pageWidth);
  const setPageWidth = useWorkspacePreferencesStore((s) => s.setPageWidth);

  return (
    <div role="group" aria-label="Page width" className="flex items-center gap-0.5">
      {OPTIONS.map(({ value, label, icon: Icon }) => (
        <button
          key={value}
          type="button"
          aria-pressed={mode === value}
          aria-label={label}
          title={label}
          onClick={() => setPageWidth(value)}
          className={`rounded p-1 ${mode === value ? "bg-muted text-foreground" : "text-muted-foreground hover:bg-muted"}`}
        >
          <Icon size={14} aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}
