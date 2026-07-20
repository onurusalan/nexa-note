/**
 * Bounded "recently used" component history for the Phase 7 component
 * browser — plain `localStorage`, the same pattern already used for
 * other lightweight UI-only preferences (`src/lib/theme.ts`,
 * `src/state/uiStore.ts`). Never touches whiteboard scene data or the
 * database — inserting/browsing a component is not something that
 * should create a whiteboard revision by itself.
 */

const STORAGE_KEY = "nexanote:recent-whiteboard-components";
const MAX_ENTRIES = 6;

export function getRecentComponentIds(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === "string").slice(0, MAX_ENTRIES);
  } catch {
    return [];
  }
}

export function recordRecentComponentId(id: string): string[] {
  const existing = getRecentComponentIds().filter((existingId) => existingId !== id);
  const next = [id, ...existing].slice(0, MAX_ENTRIES);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Best-effort only — a full/unavailable localStorage should never break insertion.
  }
  return next;
}
