import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { RepositoryProvider } from "../app/RepositoryContext";
import { AppRoutes } from "../app/AppRoutes";
import type { PageRepository } from "../repositories/pageRepository";

/** Renders the full route tree (shell + routes) at `path`, with a test-injected repository. */
export function renderAppAt(repository: PageRepository, path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <RepositoryProvider repository={repository}>
        <AppRoutes />
      </RepositoryProvider>
    </MemoryRouter>,
  );
}
