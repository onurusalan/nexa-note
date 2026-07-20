/**
 * Phase 10 — persistent, per-whiteboard "dismiss the blank-board
 * onboarding starter surface" state. Plain `localStorage`, the same
 * lightweight pattern `recentComponents.ts`/`recentTemplates.ts`
 * already use for UI-only preferences — deliberately **not** the
 * global `workspacePreferencesStore` (a single fixed-field JSON blob
 * with no per-entity keying; see docs/WHITEBOARD_ONBOARDING.md for why
 * a per-whiteboard-id list is a better structural fit here) and
 * deliberately **not** a database column or a hidden/visible scene
 * element — dismissal must never touch `scene_json`, create a
 * revision, or regenerate a thumbnail.
 *
 * Bounded like a FIFO cache (`MAX_ENTRIES`) rather than reconciled
 * against the live whiteboard id set on every read — this module has
 * no access to "every whiteboard id that still exists," and doing a
 * repository round-trip just to prune a small `localStorage` array
 * would be a real cost for no real benefit. A stale entry for a
 * deleted whiteboard is harmless (it's just an id string nothing ever
 * looks up again) and evicts naturally, oldest-first, once the bound
 * is exceeded.
 */

const STORAGE_KEY = "nexanote:dismissed-whiteboard-onboarding";
const MAX_ENTRIES = 300;

function readDismissedIds(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === "string");
  } catch {
    return [];
  }
}

export function isOnboardingDismissed(whiteboardId: string): boolean {
  return readDismissedIds().includes(whiteboardId);
}

/** Records dismissal for this whiteboard. Never touches scene data, revisions, or thumbnails. */
export function dismissOnboardingForWhiteboard(whiteboardId: string): void {
  const existing = readDismissedIds().filter((id) => id !== whiteboardId);
  const next = [...existing, whiteboardId].slice(-MAX_ENTRIES);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Best-effort only — a full/unavailable localStorage should never block dismissal from taking effect for this session.
  }
}
