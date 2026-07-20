/**
 * Bounded "recently used" template history for the Phase 9 gallery —
 * plain `localStorage`, the same pattern `recentComponents.ts` (Phase
 * 7) already established. Never touches template/whiteboard scene
 * data, `updated_at`, or any DB row — using a template updates this
 * list; *previewing* one does not (see docs/WHITEBOARD_TEMPLATE_GALLERY.md
 * "Recently Used" for why that distinction is deliberate). Works for
 * both built-in and user template IDs, since IDs from either space
 * never collide (built-ins are fixed short slugs like
 * `"kanban-board"`; user templates are real whiteboard UUIDs).
 */

const STORAGE_KEY = "nexanote:recent-whiteboard-templates";
const MAX_ENTRIES = 8;

export function getRecentTemplateIds(): string[] {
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

export function recordRecentTemplateId(id: string): string[] {
  const existing = getRecentTemplateIds().filter((existingId) => existingId !== id);
  const next = [id, ...existing].slice(0, MAX_ENTRIES);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Best-effort only — a full/unavailable localStorage should never break template use.
  }
  return next;
}

/** Drops any id no longer in `validIds` (e.g. a user template that was permanently deleted) — called whenever the gallery loads, so a stale reference never lingers or renders a broken card. */
export function pruneRecentTemplateIds(validIds: ReadonlySet<string>): string[] {
  const pruned = getRecentTemplateIds().filter((id) => validIds.has(id));
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(pruned));
  } catch {
    // Best-effort only.
  }
  return pruned;
}
