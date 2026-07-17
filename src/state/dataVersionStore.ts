import { create } from "zustand";

/**
 * Local, in-memory "version" counters, one per data family, bumped after a
 * successful mutation. Data-loading hooks (`src/hooks/*`) include the
 * relevant counter(s) in their effect dependency array, so they refetch
 * exactly when something they depend on actually changed — no polling, no
 * server-state library, no cache-invalidation keys to manage. See
 * docs/ARCHITECTURE.md "Data Refresh Strategy" for the full mutation→refresh
 * mapping.
 *
 * Five separate counters, not one broad counter, specifically so a mutation
 * only ever triggers the refetches it actually affects:
 *
 * - `treeVersion` — the sidebar page tree. Bumped by create/rename/trash/restore.
 * - `favoritesVersion` — the favorites list AND any single page's favorite
 *   status (`useIsFavorite` reuses this counter too, rather than adding a
 *   sixth one, since both are driven by the same favorites table). Bumped
 *   by addFavorite/removeFavorite/rename/trash/restore.
 * - `recentVersion` — the recent-pages list. Bumped by recordRecentPage/
 *   rename/trash/restore.
 * - `trashVersion` — the Trash view. Bumped by trash/restore.
 * - `currentPageVersion` — tells `usePage` to re-fetch the *currently
 *   displayed* page (not create a new fetch on every rerender — only when
 *   this counter changes). Bumped by rename/trash/restore, so a rename
 *   updates the open page's own title without navigating, and a trash
 *   (from any UI path, including a future one that isn't the page's own
 *   header) makes `usePage` notice the page it's displaying is no longer
 *   valid. Deliberately NOT bumped by recordRecentPage — `usePage` calls
 *   `recordRecentPage` after a successful fetch, so if this counter were
 *   bumped by that same call and `usePage` depended on it, that would
 *   immediately re-trigger the fetch → record → bump cycle forever. See
 *   `src/hooks/usePage.ts`.
 */
interface DataVersionState {
  treeVersion: number;
  favoritesVersion: number;
  recentVersion: number;
  trashVersion: number;
  currentPageVersion: number;
  bumpTreeVersion: () => void;
  bumpFavoritesVersion: () => void;
  bumpRecentVersion: () => void;
  bumpTrashVersion: () => void;
  bumpCurrentPageVersion: () => void;
}

export const useDataVersionStore = create<DataVersionState>((set) => ({
  treeVersion: 0,
  favoritesVersion: 0,
  recentVersion: 0,
  trashVersion: 0,
  currentPageVersion: 0,

  bumpTreeVersion: () => set((s) => ({ treeVersion: s.treeVersion + 1 })),
  bumpFavoritesVersion: () => set((s) => ({ favoritesVersion: s.favoritesVersion + 1 })),
  bumpRecentVersion: () => set((s) => ({ recentVersion: s.recentVersion + 1 })),
  bumpTrashVersion: () => set((s) => ({ trashVersion: s.trashVersion + 1 })),
  bumpCurrentPageVersion: () => set((s) => ({ currentPageVersion: s.currentPageVersion + 1 })),
}));
