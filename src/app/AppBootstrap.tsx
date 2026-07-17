import type { ReactNode } from "react";
import { useBootstrapState } from "./RepositoryContext";
import { StartupErrorScreen, StartupInitializingScreen } from "./StartupScreen";

/**
 * Renders `children` only once the database/repository bootstrap has
 * succeeded. This is the single gate that guarantees the rest of the UI
 * (routes, tree, favorites, recents) never queries pages before the
 * repository is ready — see docs/ARCHITECTURE.md.
 */
export function AppBootstrap({ children }: { children: ReactNode }) {
  const state = useBootstrapState();

  if (state.status === "initializing") {
    return <StartupInitializingScreen />;
  }
  if (state.status === "failed") {
    return <StartupErrorScreen message={state.message} />;
  }
  return <>{children}</>;
}
