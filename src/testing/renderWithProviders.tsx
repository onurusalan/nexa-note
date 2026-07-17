import type { ReactElement } from "react";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { RepositoryProvider } from "../app/RepositoryContext";
import type { PageRepository } from "../repositories/pageRepository";

export interface RenderWithProvidersOptions {
  repository: PageRepository;
  initialEntries?: string[];
}

/** Renders `ui` inside a MemoryRouter + a test-injected RepositoryProvider (never opens the real database). */
export function renderWithProviders(ui: ReactElement, options: RenderWithProvidersOptions) {
  return render(
    <MemoryRouter initialEntries={options.initialEntries ?? ["/"]}>
      <RepositoryProvider repository={options.repository}>{ui}</RepositoryProvider>
    </MemoryRouter>,
  );
}
