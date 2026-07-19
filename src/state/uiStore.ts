import { create } from "zustand";

/**
 * Ephemeral UI-only state: never persisted to SQLite or localStorage, and
 * never a source of truth for page data — see docs/ARCHITECTURE.md "State
 * Management Rules". Lost on app restart, by design.
 *
 * Sidebar-collapsed state and page-width mode used to live here as
 * per-session-only values (Phase 2B) but were promoted to persisted,
 * global workspace preferences in Phase D.2 — see
 * `src/settings/workspacePreferencesStore.ts` and
 * docs/WORKSPACE_PREFERENCES.md. What remains here (right-panel
 * collapsed, expanded tree nodes) is genuinely session-only: not
 * something a user has ever asked to survive a restart.
 */
interface UiState {
  rightPanelCollapsed: boolean;
  expandedPageIds: ReadonlySet<string>;
  toggleRightPanel: () => void;
  togglePageExpanded: (pageId: string) => void;
  setPageExpanded: (pageId: string, expanded: boolean) => void;
  /**
   * Focus Mode (session-only — see docs/FOCUS_AND_READING_MODE.md).
   * Deliberately does **not** mutate `rightPanelCollapsed` or the
   * persisted `sidebarCollapsed` workspace preference to "hide, then
   * restore" them — `AppShell.tsx` just conditionally skips rendering
   * the sidebar/right panel while `focusMode` is true. Whatever those
   * were set to before Focus Mode is simply never touched, so exiting
   * automatically shows the exact same layout as before entering,
   * with no restore bookkeeping needed or possible to get wrong.
   */
  focusMode: boolean;
  enterFocusMode: () => void;
  exitFocusMode: () => void;
  toggleFocusMode: () => void;
  /**
   * Reading Mode (session-only — see docs/FOCUS_AND_READING_MODE.md):
   * a separate, read-only view of the active page's editor. Composes
   * independently of Focus Mode — either, both, or neither can be
   * active at once.
   */
  readingMode: boolean;
  enterReadingMode: () => void;
  exitReadingMode: () => void;
  toggleReadingMode: () => void;
}

export const useUiStore = create<UiState>((set) => ({
  rightPanelCollapsed: false,
  expandedPageIds: new Set(),
  focusMode: false,
  readingMode: false,

  toggleRightPanel: () => set((s) => ({ rightPanelCollapsed: !s.rightPanelCollapsed })),

  enterFocusMode: () => set({ focusMode: true }),
  exitFocusMode: () => set({ focusMode: false }),
  toggleFocusMode: () => set((s) => ({ focusMode: !s.focusMode })),

  enterReadingMode: () => set({ readingMode: true }),
  exitReadingMode: () => set({ readingMode: false }),
  toggleReadingMode: () => set((s) => ({ readingMode: !s.readingMode })),

  togglePageExpanded: (pageId) =>
    set((s) => {
      const next = new Set(s.expandedPageIds);
      if (next.has(pageId)) next.delete(pageId);
      else next.add(pageId);
      return { expandedPageIds: next };
    }),

  setPageExpanded: (pageId, expanded) =>
    set((s) => {
      if (expanded === s.expandedPageIds.has(pageId)) return s;
      const next = new Set(s.expandedPageIds);
      if (expanded) next.add(pageId);
      else next.delete(pageId);
      return { expandedPageIds: next };
    }),
}));
