import {
  createContext,
  useContext,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import type { Page } from "../domain/page";

/**
 * Mirrors `PageLoadState` from `usePage` (see `src/hooks/usePage.ts`) but is
 * shared via context so more than one component can react to it without
 * each calling `usePage` independently — see below.
 */
export type CurrentPageState =
  | { status: "none" }
  | { status: "loading" }
  | { status: "ready"; page: Page }
  | {
      status: "unavailable";
      reason: "not-found" | "trashed" | "invalid-id" | "error";
      message: string;
    };

const NONE_STATE: CurrentPageState = { status: "none" };

interface CurrentPageContextValue {
  currentPageState: CurrentPageState;
  setCurrentPageState: Dispatch<SetStateAction<CurrentPageState>>;
}

const CurrentPageContext = createContext<CurrentPageContextValue | null>(null);

/**
 * Shares the currently-loaded page (or its loading/unavailable state)
 * between `PageView` (which owns the one `usePage` call that fetches it
 * and records it as recently opened) and `RightContextPanel` (which only
 * reads it). Without this, both components independently calling `usePage`
 * would double-fetch the page and, worse, double-call `recordRecentPage`
 * for a single page open.
 *
 * Sharing the *full* load state (not just the successfully-loaded `Page`)
 * is what lets `RightContextPanel` render its own not-found/trashed/error
 * states instead of getting stuck on an indefinite loading skeleton when
 * the page fails to load — the Phase 1B limitation this was introduced to
 * fix in Phase 1C.
 */
export function CurrentPageProvider({ children }: { children: ReactNode }) {
  const [currentPageState, setCurrentPageState] = useState<CurrentPageState>(NONE_STATE);
  return (
    <CurrentPageContext.Provider value={{ currentPageState, setCurrentPageState }}>
      {children}
    </CurrentPageContext.Provider>
  );
}

export function useCurrentPageContext(): CurrentPageContextValue {
  const context = useContext(CurrentPageContext);
  if (!context) {
    throw new Error("useCurrentPageContext must be used within a CurrentPageProvider");
  }
  return context;
}
