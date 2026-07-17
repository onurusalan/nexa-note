import { HashRouter } from "react-router-dom";
import { AppRoutes } from "./AppRoutes";

/**
 * Uses `HashRouter` (routes like `#/page/<uuid>`), not `BrowserRouter`.
 * Tauri serves the built app from a custom asset protocol in production
 * with no server-side history-API fallback for arbitrary paths, so a
 * path-based router risks breaking on a hard reload of a non-root route.
 * Hash routing sidesteps that entirely and needs no server configuration,
 * at the cost of a `#` in the (invisible, since Tauri windows have no
 * address bar) URL. See docs/ARCHITECTURE.md "Routing" for the full
 * rationale.
 */
export function AppRouter() {
  return (
    <HashRouter>
      <AppRoutes />
    </HashRouter>
  );
}
