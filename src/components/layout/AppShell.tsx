import { Outlet, useParams } from "react-router-dom";
import { Sidebar } from "./Sidebar";
import { RightContextPanel } from "./RightContextPanel";
import { CurrentPageProvider } from "../../app/CurrentPageContext";
import { FeedbackRegion } from "../ui/FeedbackRegion";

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
 */
export function AppShell() {
  const { pageId } = useParams<{ pageId?: string }>();

  return (
    <CurrentPageProvider>
      <div className="flex h-screen w-screen overflow-hidden bg-background text-foreground">
        <Sidebar activePageId={pageId} />
        <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <Outlet />
        </main>
        <RightContextPanel />
      </div>
      <FeedbackRegion />
    </CurrentPageProvider>
  );
}
