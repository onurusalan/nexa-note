import { create } from "zustand";

export type PageWidthMode = "normal" | "full";

/**
 * Ephemeral UI-only state: never persisted to SQLite or localStorage, and
 * never a source of truth for page data — see docs/ARCHITECTURE.md "State
 * Management Rules". Lost on app restart, by design.
 */
interface UiState {
  sidebarCollapsed: boolean;
  rightPanelCollapsed: boolean;
  expandedPageIds: ReadonlySet<string>;
  /**
   * Per-page editor width preference (Phase 2B). Deliberately in-memory
   * only, per-session — not a `pages` column, not written to SQLite. A
   * page not present in this map uses the "normal" default. See
   * docs/EDITOR_ARCHITECTURE.md "Page Width Mode".
   */
  pageWidthModes: ReadonlyMap<string, PageWidthMode>;
  toggleSidebar: () => void;
  toggleRightPanel: () => void;
  togglePageExpanded: (pageId: string) => void;
  setPageExpanded: (pageId: string, expanded: boolean) => void;
  setPageWidthMode: (pageId: string, mode: PageWidthMode) => void;
}

export const useUiStore = create<UiState>((set) => ({
  sidebarCollapsed: false,
  rightPanelCollapsed: false,
  expandedPageIds: new Set(),
  pageWidthModes: new Map(),

  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  toggleRightPanel: () => set((s) => ({ rightPanelCollapsed: !s.rightPanelCollapsed })),

  setPageWidthMode: (pageId, mode) =>
    set((s) => {
      const next = new Map(s.pageWidthModes);
      next.set(pageId, mode);
      return { pageWidthModes: next };
    }),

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
