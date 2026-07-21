/**
 * Phase 12 — persistent, per-whiteboard presentation preferences
 * (overview toggle, transition mode, custom frame order, last chosen
 * start slide). Plain `localStorage`, the same lightweight pattern
 * `onboardingDismissal.ts`/`recentComponents.ts` already use for
 * UI-only preferences — deliberately never touches `scene_json`,
 * never creates a revision, never regenerates a thumbnail, and never
 * updates the whiteboard's content timestamp. See
 * docs/WHITEBOARD_PRESENTATION_MODE.md "Preferences".
 *
 * Bounded like a FIFO/LRU cache (`MAX_ENTRIES`, evicted by
 * `updatedAt`) rather than reconciled against the live whiteboard id
 * set on every read — same reasoning as `onboardingDismissal.ts`: a
 * stale entry for a deleted whiteboard is harmless and evicts
 * naturally once the bound is exceeded.
 */

export type PresentationTransitionMode = "instant" | "smooth";

export interface PresentationPreferences {
  /** `null` means "use the recommended default for this frame count" — never persisted as a real choice until the user actually toggles it. */
  includeOverview: boolean | null;
  transitionMode: PresentationTransitionMode;
  /** Saved frame-slide order (frame element ids). `null`/empty means "use the deterministic default order". */
  customFrameOrder: string[];
  /** The frame id last chosen as the start slide, when still valid. */
  lastStartFrameId: string | null;
}

export const DEFAULT_PRESENTATION_PREFERENCES: PresentationPreferences = {
  includeOverview: null,
  transitionMode: "smooth",
  customFrameOrder: [],
  lastStartFrameId: null,
};

const STORAGE_KEY = "nexanote:whiteboard-presentation-preferences";
const MAX_ENTRIES = 200;

interface StoredEntry {
  whiteboardId: string;
  includeOverview: boolean | null;
  transitionMode: PresentationTransitionMode;
  customFrameOrder: string[];
  lastStartFrameId: string | null;
  updatedAt: number;
}

function isTransitionMode(value: unknown): value is PresentationTransitionMode {
  return value === "instant" || value === "smooth";
}

/** Defensive schema validation — any malformed/corrupt entry (hand-edited storage, a future format change) falls back to defaults rather than throwing or propagating garbage. */
function coerceEntry(raw: unknown): StoredEntry | null {
  if (typeof raw !== "object" || raw === null) return null;
  const value = raw as Record<string, unknown>;
  if (typeof value.whiteboardId !== "string" || value.whiteboardId.length === 0) return null;
  const includeOverview = typeof value.includeOverview === "boolean" ? value.includeOverview : null;
  const transitionMode = isTransitionMode(value.transitionMode) ? value.transitionMode : DEFAULT_PRESENTATION_PREFERENCES.transitionMode;
  const customFrameOrder = Array.isArray(value.customFrameOrder)
    ? value.customFrameOrder.filter((id): id is string => typeof id === "string")
    : [];
  const lastStartFrameId = typeof value.lastStartFrameId === "string" ? value.lastStartFrameId : null;
  const updatedAt = typeof value.updatedAt === "number" && Number.isFinite(value.updatedAt) ? value.updatedAt : 0;
  return { whiteboardId: value.whiteboardId, includeOverview, transitionMode, customFrameOrder, lastStartFrameId, updatedAt };
}

function readAllEntries(): StoredEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(coerceEntry).filter((entry): entry is StoredEntry => entry !== null);
  } catch {
    return [];
  }
}

function writeAllEntries(entries: StoredEntry[]): void {
  try {
    // Oldest-first eviction once the bound is exceeded — same FIFO/LRU
    // shape as `onboardingDismissal.ts`, keyed here by `updatedAt`
    // rather than array position since entries are updated in place.
    const bounded = [...entries].sort((a, b) => a.updatedAt - b.updatedAt).slice(-MAX_ENTRIES);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(bounded));
  } catch {
    // Best-effort only — a full/unavailable localStorage should never block presentation from working for this session; it just won't remember the choice next time.
  }
}

export function readPresentationPreferences(whiteboardId: string): PresentationPreferences {
  const entry = readAllEntries().find((e) => e.whiteboardId === whiteboardId);
  if (!entry) return { ...DEFAULT_PRESENTATION_PREFERENCES, customFrameOrder: [] };
  return {
    includeOverview: entry.includeOverview,
    transitionMode: entry.transitionMode,
    customFrameOrder: entry.customFrameOrder,
    lastStartFrameId: entry.lastStartFrameId,
  };
}

/** Merges `patch` into whatever is currently stored for `whiteboardId` (creating a fresh entry if none exists yet) and writes it back — never touches scene data, revisions, or thumbnails. */
export function writePresentationPreferences(whiteboardId: string, patch: Partial<PresentationPreferences>): void {
  const entries = readAllEntries();
  const existingIndex = entries.findIndex((e) => e.whiteboardId === whiteboardId);
  const base: StoredEntry =
    existingIndex >= 0
      ? entries[existingIndex]
      : { whiteboardId, ...DEFAULT_PRESENTATION_PREFERENCES, customFrameOrder: [], updatedAt: 0 };
  const next: StoredEntry = {
    ...base,
    ...patch,
    whiteboardId,
    updatedAt: Date.now(),
  };
  if (existingIndex >= 0) entries[existingIndex] = next;
  else entries.push(next);
  writeAllEntries(entries);
}

/**
 * Reconciles a stored custom order / start-slide choice against the
 * frame ids that actually exist right now — called before presentation
 * starts (and whenever setup rebuilds its plan), never assumed valid
 * from storage alone. Returns a preferences object safe to feed
 * directly into `buildPresentationPlan`.
 */
export function sanitizePresentationPreferences(
  preferences: PresentationPreferences,
  liveFrameIds: ReadonlySet<string>,
): PresentationPreferences {
  const seen = new Set<string>();
  const customFrameOrder = preferences.customFrameOrder.filter((id) => {
    if (!liveFrameIds.has(id) || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  const lastStartFrameId = preferences.lastStartFrameId && liveFrameIds.has(preferences.lastStartFrameId) ? preferences.lastStartFrameId : null;
  return { ...preferences, customFrameOrder, lastStartFrameId };
}

/** Test-only reset — production code never needs to clear this store mid-session. */
export function __resetPresentationPreferencesForTests(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}
