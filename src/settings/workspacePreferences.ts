/**
 * Workspace preferences: local, device-only UI settings — never page
 * content, never SQLite, never synced. Same rationale as
 * `src/lib/theme.ts` (which predates this and is intentionally not folded
 * in here, to keep the anti-flash `<head>` script's dependency-free
 * contract unchanged) — see docs/WORKSPACE_PREFERENCES.md.
 *
 * Deliberately excludes fields the brief describes but this slice does
 * not implement (sidebar/right-panel drag-resize widths,
 * `showTableOfContents`, `showPageMetadata`): those features don't exist
 * yet, and a versioned+additive schema means adding fields later, when
 * their features ship, needs no migration of this one — see "no
 * speculative schema" precedent in `src/db/migrations/0001_init.ts`.
 */

export type FontSize = "small" | "default" | "large";
export type PageWidth = "narrow" | "normal" | "wide" | "full";
export type MotionPreference = "system" | "reduce" | "full";
export type ContentPosition = "centered" | "left";

export interface WorkspacePreferences {
  schemaVersion: 1;
  fontSize: FontSize;
  pageWidth: PageWidth;
  sidebarCollapsed: boolean;
  showBreadcrumbs: boolean;
  spellcheckEnabled: boolean;
  motionPreference: MotionPreference;
  /** Horizontal position of the page content column (breadcrumb, title, metadata, editor) within the available width — see docs/CONTENT_POSITIONING.md. Defaults to "centered", the app's existing behavior before this preference existed. */
  contentPosition: ContentPosition;
  /** Whether the derived table-of-contents panel is expanded inside the editor — see docs/TABLE_OF_CONTENTS.md. Never affects page content, autosave, versions, or `updated_at`. Defaults to `false` (collapsed) so pages with no headings don't show an empty panel by default. */
  showTableOfContents: boolean;
}

export const WORKSPACE_PREFERENCES_STORAGE_KEY = "nexanote.workspace-preferences.v1";

export const WORKSPACE_PREFERENCES_SCHEMA_VERSION = 1;

export const DEFAULT_WORKSPACE_PREFERENCES: WorkspacePreferences = {
  schemaVersion: 1,
  fontSize: "default",
  pageWidth: "normal",
  sidebarCollapsed: false,
  showBreadcrumbs: true,
  spellcheckEnabled: true,
  motionPreference: "system",
  contentPosition: "centered",
  showTableOfContents: false,
};

const VALID_FONT_SIZES: ReadonlySet<string> = new Set(["small", "default", "large"]);
const VALID_PAGE_WIDTHS: ReadonlySet<string> = new Set(["narrow", "normal", "wide", "full"]);
const VALID_MOTION_PREFERENCES: ReadonlySet<string> = new Set(["system", "reduce", "full"]);
const VALID_CONTENT_POSITIONS: ReadonlySet<string> = new Set(["centered", "left"]);

function isFontSize(value: unknown): value is FontSize {
  return typeof value === "string" && VALID_FONT_SIZES.has(value);
}
function isPageWidth(value: unknown): value is PageWidth {
  return typeof value === "string" && VALID_PAGE_WIDTHS.has(value);
}
function isMotionPreference(value: unknown): value is MotionPreference {
  return typeof value === "string" && VALID_MOTION_PREFERENCES.has(value);
}
function isContentPosition(value: unknown): value is ContentPosition {
  return typeof value === "string" && VALID_CONTENT_POSITIONS.has(value);
}

/**
 * Validates and normalizes an arbitrary parsed JSON value into a complete
 * `WorkspacePreferences`, field by field: any missing, wrong-typed, or
 * out-of-range field falls back to its individual default rather than
 * rejecting the whole record — a corrupt `fontSize` shouldn't also cost
 * the user their `pageWidth`. Unknown fields (from a future schema
 * version, or hand-edited storage) are silently dropped. There is only
 * one schema version so far; a future `schemaVersion: 2` migration would
 * branch here on the incoming value, not rewrite this function's shape.
 */
export function normalizeWorkspacePreferences(value: unknown): WorkspacePreferences {
  const record = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  return {
    schemaVersion: 1,
    fontSize: isFontSize(record.fontSize) ? record.fontSize : DEFAULT_WORKSPACE_PREFERENCES.fontSize,
    pageWidth: isPageWidth(record.pageWidth)
      ? record.pageWidth
      : DEFAULT_WORKSPACE_PREFERENCES.pageWidth,
    sidebarCollapsed:
      typeof record.sidebarCollapsed === "boolean"
        ? record.sidebarCollapsed
        : DEFAULT_WORKSPACE_PREFERENCES.sidebarCollapsed,
    showBreadcrumbs:
      typeof record.showBreadcrumbs === "boolean"
        ? record.showBreadcrumbs
        : DEFAULT_WORKSPACE_PREFERENCES.showBreadcrumbs,
    spellcheckEnabled:
      typeof record.spellcheckEnabled === "boolean"
        ? record.spellcheckEnabled
        : DEFAULT_WORKSPACE_PREFERENCES.spellcheckEnabled,
    motionPreference: isMotionPreference(record.motionPreference)
      ? record.motionPreference
      : DEFAULT_WORKSPACE_PREFERENCES.motionPreference,
    contentPosition: isContentPosition(record.contentPosition)
      ? record.contentPosition
      : DEFAULT_WORKSPACE_PREFERENCES.contentPosition,
    showTableOfContents:
      typeof record.showTableOfContents === "boolean"
        ? record.showTableOfContents
        : DEFAULT_WORKSPACE_PREFERENCES.showTableOfContents,
  };
}

export function readStoredWorkspacePreferences(): WorkspacePreferences {
  try {
    const raw = window.localStorage.getItem(WORKSPACE_PREFERENCES_STORAGE_KEY);
    if (raw === null) return { ...DEFAULT_WORKSPACE_PREFERENCES };
    return normalizeWorkspacePreferences(JSON.parse(raw));
  } catch {
    // Corrupt JSON, or localStorage unavailable — safe defaults.
    return { ...DEFAULT_WORKSPACE_PREFERENCES };
  }
}

export function writeStoredWorkspacePreferences(preferences: WorkspacePreferences): void {
  try {
    window.localStorage.setItem(WORKSPACE_PREFERENCES_STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // Best-effort only — the in-memory store still reflects the choice
    // for this session even if persistence fails.
  }
}

/** Page-width presets in CSS pixels — see docs/WORKSPACE_PREFERENCES.md "Page Width". */
export const PAGE_WIDTH_MAX_WIDTH_PX: Record<Exclude<PageWidth, "full">, number> = {
  narrow: 680,
  normal: 840,
  wide: 1080,
};
