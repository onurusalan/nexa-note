import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import userEvent from "@testing-library/user-event";
import { PageTree } from "../PageTree";
import { AppRoutes } from "../../../app/AppRoutes";
import { RepositoryProvider } from "../../../app/RepositoryContext";
import { renderWithProviders } from "../../../testing/renderWithProviders";
import { createStubRepository } from "../../../testing/stubRepository";
import { createTestRepository, type TestRepository } from "../../../testing/createTestRepository";

describe("PageTree (isolated states via stub repository)", () => {
  it("shows a loading state", () => {
    const repository = createStubRepository({
      getPageTree: () => new Promise(() => {}),
    });
    renderWithProviders(<PageTree activePageId={undefined} />, { repository });
    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("shows an error state", async () => {
    const repository = createStubRepository({
      getPageTree: () => Promise.reject(new Error("boom")),
    });
    renderWithProviders(<PageTree activePageId={undefined} />, { repository });
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
  });

  it("shows an empty state with a create action when there are no pages", async () => {
    const repository = createStubRepository({
      getPageTree: () => Promise.resolve([]),
    });
    renderWithProviders(<PageTree activePageId={undefined} />, { repository });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /create your first page/i })).toBeInTheDocument(),
    );
  });
});

describe("PageTree (real repository)", () => {
  let testRepo: TestRepository;

  beforeEach(async () => {
    testRepo = await createTestRepository();
  });

  afterEach(async () => {
    await testRepo.cleanup();
  });

  it("renders root pages", async () => {
    await testRepo.repository.createPage({ title: "Root One" });
    await testRepo.repository.createPage({ title: "Root Two" });

    renderWithProviders(<PageTree activePageId={undefined} />, { repository: testRepo.repository });

    await waitFor(() => expect(screen.getByText("Root One")).toBeInTheDocument());
    expect(screen.getByText("Root Two")).toBeInTheDocument();
  });

  it("renders nested child pages once expanded", async () => {
    const parent = await testRepo.repository.createPage({ title: "Parent" });
    await testRepo.repository.createPage({ title: "Child", parentId: parent.id });

    renderWithProviders(<PageTree activePageId={undefined} />, { repository: testRepo.repository });
    await waitFor(() => expect(screen.getByText("Parent")).toBeInTheDocument());

    expect(screen.queryByText("Child")).not.toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /expand parent/i }));

    expect(await screen.findByText("Child")).toBeInTheDocument();
  });

  it("collapses an expanded node", async () => {
    const parent = await testRepo.repository.createPage({ title: "Parent" });
    await testRepo.repository.createPage({ title: "Child", parentId: parent.id });

    renderWithProviders(<PageTree activePageId={undefined} />, { repository: testRepo.repository });
    await waitFor(() => expect(screen.getByText("Parent")).toBeInTheDocument());

    const user = userEvent.setup();
    const toggle = screen.getByRole("button", { name: /expand parent/i });
    await user.click(toggle);
    expect(await screen.findByText("Child")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /collapse parent/i }));
    expect(screen.queryByText("Child")).not.toBeInTheDocument();
  });

  it("excludes trashed pages", async () => {
    await testRepo.repository.createPage({ title: "Kept" });
    const trashed = await testRepo.repository.createPage({ title: "Trashed" });
    await testRepo.repository.movePageToTrash(trashed.id);

    renderWithProviders(<PageTree activePageId={undefined} />, { repository: testRepo.repository });

    await waitFor(() => expect(screen.getByText("Kept")).toBeInTheDocument());
    expect(screen.queryByText("Trashed")).not.toBeInTheDocument();
  });

  it("navigates when a page item is activated", async () => {
    await testRepo.repository.createPage({ title: "Clickable" });

    render(
      <MemoryRouter initialEntries={["/"]}>
        <RepositoryProvider repository={testRepo.repository}>
          <AppRoutes />
        </RepositoryProvider>
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getByText("Clickable")).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(screen.getByRole("treeitem", { name: /clickable/i }));

    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Clickable" })).toBeInTheDocument(),
    );
  });

  it("has an accessible label for the tree", async () => {
    await testRepo.repository.createPage({ title: "Root" });
    renderWithProviders(<PageTree activePageId={undefined} />, { repository: testRepo.repository });
    await waitFor(() => expect(screen.getByRole("tree", { name: /pages/i })).toBeInTheDocument());
  });
});

describe("PageTree (nested-page creation)", () => {
  let testRepo: TestRepository;

  beforeEach(async () => {
    testRepo = await createTestRepository();
  });

  afterEach(async () => {
    await testRepo.cleanup();
  });

  it("creates a child with the correct parent id, expands the parent, and navigates to the child", async () => {
    const parent = await testRepo.repository.createPage({ title: "Parent" });

    render(
      <MemoryRouter initialEntries={["/"]}>
        <RepositoryProvider repository={testRepo.repository}>
          <AppRoutes />
        </RepositoryProvider>
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getByText("Parent")).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /new page inside parent/i }));

    // Navigated to the new child page (its default title, "Untitled",
    // appears as the main heading)...
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Untitled" })).toBeInTheDocument(),
    );

    // ...the parent auto-expanded...
    expect(screen.getByRole("button", { name: /collapse parent/i })).toBeInTheDocument();

    // ...and the created page's parentId is really the clicked parent.
    const children = await testRepo.repository.listChildren(parent.id);
    expect(children).toHaveLength(1);
    expect(children[0].parentId).toBe(parent.id);
  });

  it("shows a clear error if the parent becomes trashed before creation completes", async () => {
    const parent = await testRepo.repository.createPage({ title: "Parent" });
    renderWithProviders(<PageTree activePageId={undefined} />, { repository: testRepo.repository });
    await waitFor(() => expect(screen.getByText("Parent")).toBeInTheDocument());

    // Trash the parent out from under the still-rendered (stale) tree item,
    // without re-rendering, to simulate the parent becoming unavailable
    // between render and the user's click.
    await testRepo.repository.movePageToTrash(parent.id);

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /new page inside parent/i }));

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(/can't be used as a parent/i),
    );
  });
});
