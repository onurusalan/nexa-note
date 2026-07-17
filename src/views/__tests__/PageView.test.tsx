import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { PageView } from "../PageView";
import { RepositoryProvider } from "../../app/RepositoryContext";
import { CurrentPageProvider } from "../../app/CurrentPageContext";
import { createTestRepository, type TestRepository } from "../../testing/createTestRepository";

function renderPageView(repository: TestRepository["repository"], pageId: string) {
  return render(
    <MemoryRouter initialEntries={[`/page/${pageId}`]}>
      <RepositoryProvider repository={repository}>
        <CurrentPageProvider>
          <Routes>
            <Route path="/page/:pageId" element={<PageView />} />
          </Routes>
        </CurrentPageProvider>
      </RepositoryProvider>
    </MemoryRouter>,
  );
}

describe("PageView", () => {
  let testRepo: TestRepository;

  beforeEach(async () => {
    testRepo = await createTestRepository();
  });

  afterEach(async () => {
    await testRepo.cleanup();
  });

  it("displays page metadata: title, parent location, created and updated dates", async () => {
    const parent = await testRepo.repository.createPage({ title: "Parent Page" });
    const child = await testRepo.repository.createPage({
      title: "Child Page",
      parentId: parent.id,
    });

    renderPageView(testRepo.repository, child.id);

    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Child Page" })).toBeInTheDocument(),
    );
    expect(screen.getByText(/parent page/i)).toBeInTheDocument();
    expect(screen.getByText(/created/i)).toBeInTheDocument();
    expect(screen.getByText(/updated/i)).toBeInTheDocument();
  });

  it("shows the root breadcrumb for a root-level page", async () => {
    const page = await testRepo.repository.createPage({ title: "Root Page" });
    renderPageView(testRepo.repository, page.id);

    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Root Page" })).toBeInTheDocument(),
    );
    expect(screen.getByRole("navigation", { name: /breadcrumb/i })).toHaveTextContent("Root");
  });

  it("displays the editor-deferred placeholder, not a functional editor", async () => {
    const page = await testRepo.repository.createPage({ title: "Blank Page" });
    renderPageView(testRepo.repository, page.id);

    await waitFor(() => expect(screen.getByText(/phase 2/i)).toBeInTheDocument());

    // No editable surface of any kind should be present.
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(document.querySelector("[contenteditable]")).toBeNull();
    expect(document.querySelector("textarea")).toBeNull();
  });

  it("shows a loading state before the page resolves", () => {
    // A page id that is syntactically valid but never resolves lets us
    // observe the loading state deterministically.
    const repository: TestRepository["repository"] = {
      ...testRepo.repository,
      getPageById: () => new Promise(() => {}),
    };
    renderPageView(repository, "00000000-0000-4000-8000-000000000000");
    expect(document.querySelectorAll('[role="presentation"]').length).toBeGreaterThan(0);
  });
});
