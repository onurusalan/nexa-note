import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { RepositoryProvider } from "../RepositoryContext";
import { AppRoutes } from "../AppRoutes";
import { createTestRepository, type TestRepository } from "../../testing/createTestRepository";
import type { Page } from "../../domain/page";

function renderAt(repository: TestRepository["repository"], path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <RepositoryProvider repository={repository}>
        <AppRoutes />
      </RepositoryProvider>
    </MemoryRouter>,
  );
}

describe("routing", () => {
  let testRepo: TestRepository;

  beforeEach(async () => {
    testRepo = await createTestRepository();
  });

  afterEach(async () => {
    await testRepo.cleanup();
  });

  it("renders the home state at /", () => {
    renderAt(testRepo.repository, "/");
    expect(screen.getByText(/welcome to nexanote/i)).toBeInTheDocument();
  });

  it("loads and displays a page at /page/:pageId", async () => {
    const page = await testRepo.repository.createPage({ title: "Meeting Notes" });
    renderAt(testRepo.repository, `/page/${page.id}`);

    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Meeting Notes" })).toBeInTheDocument(),
    );
  });

  it("shows an error for an invalid (non-UUID) page id", async () => {
    renderAt(testRepo.repository, "/page/not-a-real-uuid");
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(screen.getByRole("alert")).toHaveTextContent(/isn't valid/i);
  });

  it("shows a not-found state for a well-formed but missing page id", async () => {
    renderAt(testRepo.repository, "/page/00000000-0000-4000-8000-000000000000");
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(screen.getByRole("alert")).toHaveTextContent(/could not be found/i);
  });

  it("treats a trashed page as unavailable in normal navigation", async () => {
    const page = await testRepo.repository.createPage({ title: "Doomed" });
    await testRepo.repository.movePageToTrash(page.id);
    renderAt(testRepo.repository, `/page/${page.id}`);

    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(screen.getByRole("alert")).toHaveTextContent(/trash/i);
  });

  it("highlights the active page in the sidebar tree", async () => {
    const a: Page = await testRepo.repository.createPage({ title: "Page A" });
    await testRepo.repository.createPage({ title: "Page B" });
    renderAt(testRepo.repository, `/page/${a.id}`);

    await waitFor(() => {
      const activeItem = screen.getByRole("treeitem", { name: /page a/i });
      expect(activeItem).toHaveAttribute("aria-selected", "true");
    });
    const inactiveItem = screen.getByRole("treeitem", { name: /page b/i });
    expect(inactiveItem).toHaveAttribute("aria-selected", "false");
  });
});
