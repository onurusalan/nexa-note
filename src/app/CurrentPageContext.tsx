import {
  createContext,
  useContext,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import type { Page } from "../domain/page";

interface CurrentPageContextValue {
  currentPage: Page | null;
  setCurrentPage: Dispatch<SetStateAction<Page | null>>;
}

const CurrentPageContext = createContext<CurrentPageContextValue | null>(null);

/**
 * Shares the currently-loaded page between `PageView` (which owns the one
 * `usePage` call that fetches it and records it as recently opened) and
 * `RightContextPanel` (which only reads it). Without this, both components
 * independently calling `usePage` would double-fetch the page and, worse,
 * double-call `recordRecentPage` for a single page open.
 */
export function CurrentPageProvider({ children }: { children: ReactNode }) {
  const [currentPage, setCurrentPage] = useState<Page | null>(null);
  return (
    <CurrentPageContext.Provider value={{ currentPage, setCurrentPage }}>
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
