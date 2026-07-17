import { create } from "zustand";

/**
 * Phase 1B refresh strategy: a local, in-memory "version" counter per data
 * family, bumped after a successful mutation. Data-loading hooks
 * (`src/hooks/*`) include the relevant version in their effect dependency
 * array, so they refetch exactly when something they depend on actually
 * changed — no polling, no server-state library, no cache invalidation
 * keys to manage. See docs/ARCHITECTURE.md "Data Refresh Strategy" for the
 * full write-up of when each version bumps and why they're kept separate.
 *
 * `pagesVersion` and `recentVersion` are intentionally distinct: bumping
 * `pagesVersion` from `recordRecentPage` would re-trigger the very effect
 * that calls `recordRecentPage` (loading a page), causing an infinite
 * refetch loop. Recording a visit only ever bumps `recentVersion`.
 */
interface DataVersionState {
  /** Bumped after createPage (affects the page tree, root list, favorites). */
  pagesVersion: number;
  /** Bumped after recordRecentPage (affects only the Recent section). */
  recentVersion: number;
  bumpPagesVersion: () => void;
  bumpRecentVersion: () => void;
}

export const useDataVersionStore = create<DataVersionState>((set) => ({
  pagesVersion: 0,
  recentVersion: 0,
  bumpPagesVersion: () => set((s) => ({ pagesVersion: s.pagesVersion + 1 })),
  bumpRecentVersion: () => set((s) => ({ recentVersion: s.recentVersion + 1 })),
}));
