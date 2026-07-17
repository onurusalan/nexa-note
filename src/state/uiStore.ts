import { create } from "zustand";

/**
 * Ephemeral UI-only state: never persisted to SQLite or localStorage, and
 * never a source of truth for page data — see docs/ARCHITECTURE.md "State
 * Management Rules". Lost on app restart, by design.
 */
interface UiState {
  sidebarCollapsed: boolean;
  rightPanelCollapsed: boolean;
  expandedPageIds: ReadonlySet<string>;
  toggleSidebar: () => void;
  toggleRightPanel: () => void;
  togglePageExpanded: (pageId: string) => void;
  setPageExpanded: (pageId: string, expanded: boolean) => void;
}

export const useUiStore = create<UiState>((set) => ({
  sidebarCollapsed: false,
  rightPanelCollapsed: false,
  expandedPageIds: new Set(),

  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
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
