import { Route, Routes } from "react-router-dom";
import { AppShell } from "../components/layout/AppShell";
import { HomeView } from "../views/HomeView";
import { PageView } from "../views/PageView";
import { TrashView } from "../views/TrashView";
import { BackupsView } from "../views/BackupsView";
import { SettingsView } from "../views/SettingsView";
import { WhiteboardsHomeView } from "../views/WhiteboardsHomeView";
import { WhiteboardEditorView } from "../views/WhiteboardEditorView";

/**
 * Route tree, separated from the router wrapper (`AppRouter.tsx`) so tests
 * can mount it inside a `MemoryRouter` with controlled `initialEntries`
 * instead of a real `HashRouter` reading/writing `window.location.hash`.
 */
export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route path="/" element={<HomeView />} />
        <Route path="/page/:pageId" element={<PageView />} />
        <Route path="/trash" element={<TrashView />} />
        <Route path="/backups" element={<BackupsView />} />
        <Route path="/whiteboards" element={<WhiteboardsHomeView />} />
        <Route path="/whiteboards/:whiteboardId" element={<WhiteboardEditorView />} />
        <Route path="/settings" element={<SettingsView />} />
      </Route>
    </Routes>
  );
}
