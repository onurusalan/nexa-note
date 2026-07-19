import { Outlet, useParams } from "react-router-dom";
import { Sidebar } from "./Sidebar";
import { RightContextPanel } from "./RightContextPanel";
import { CurrentPageProvider } from "../../app/CurrentPageContext";
import { FeedbackRegion } from "../ui/FeedbackRegion";
import { useUiStore } from "../../state/uiStore";
import { useViewModeKeyboardShortcuts } from "../../hooks/useViewModeKeyboardShortcuts";
import { FocusModeToggle } from "./FocusModeToggle";

/**
 * Three-column desktop shell: sidebar | main content (routed) | context
 * panel. `pageId` comes from the matched child route
 * (`/page/:pageId`) — React Router merges child-route params into
 * `useParams()` for every component rendered in the same route branch, so
 * this layout component sees it even though its own path has no param.
 *
 * `min-w-0` on the main column is required so the flex child can actually
 * shrink below its content's intrinsic width instead of forcing horizontal
 * overflow on the whole shell when the window narrows.
 *
 * **Focus Mode** (session-only — see docs/FOCUS_AND_READING_MODE.md):
 * while `useUiStore`'s `focusMode` is true, the sidebar and right
 * context panel are simply not rendered at all — nothing about their
 * own state (`sidebarCollapsed`, `rightPanelCollapsed`) is read,
 * mutated, or restored, so exiting Focus Mode always shows exactly
 * what was there before, with no bookkeeping to get wrong.
 */
export function AppShell() {
  const { pageId } = useParams<{ pageId?: string }>();
  const focusMode = useUiStore((s) => s.focusMode);
  useViewModeKeyboardShortcuts();

  return (
    <CurrentPageProvider>
      <div className="flex h-screen w-screen overflow-hidden bg-background text-foreground">
        {!focusMode && <Sidebar activePageId={pageId} />}
        <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <Outlet />
        </main>
        {!focusMode && <RightContextPanel />}
      </div>
      <FocusModeToggle />
      <FeedbackRegion />
    </CurrentPageProvider>
  );
}
