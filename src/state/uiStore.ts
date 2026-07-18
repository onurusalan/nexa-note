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
}

export const useUiStore = create<UiState>((set) => ({
  rightPanelCollapsed: false,
  expandedPageIds: new Set(),

  toggleRightPanel: () => set((s) => ({ rightPanelCollapsed: !s.rightPanelCollapsed })),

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
