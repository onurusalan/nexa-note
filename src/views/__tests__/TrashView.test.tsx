import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderAppAt } from "../../testing/renderApp";
import { renderWithProviders } from "../../testing/renderWithProviders";
import { createTestRepository, type TestRepository } from "../../testing/createTestRepository";
import { createStubRepository } from "../../testing/stubRepository";
import { TrashView } from "../TrashView";

describe("TrashView (integration)", () => {
  let testRepo: TestRepository;

  beforeEach(async () => {
    testRepo = await createTestRepository();
  });

  afterEach(async () => {
    await testRepo.cleanup();
  });

  it("renders at /trash", async () => {
    renderAppAt(testRepo.repository, "/trash");
    await waitFor(() => expect(screen.getByRole("heading", { name: "Trash" })).toBeInTheDocument());
  });

  it("marks the sidebar Trash item active on /trash", async () => {
    renderAppAt(testRepo.repository, "/trash");
    await waitFor(() => expect(screen.getByRole("heading", { name: "Trash" })).toBeInTheDocument());
    const trashLink = screen.getByRole("link", { name: "Trash" });
    expect(trashLink).toHaveClass("bg-muted");
  });

  it("shows the empty state when nothing is trashed", async () => {
    renderAppAt(testRepo.repository, "/trash");
    await waitFor(() => expect(screen.getByText(/trash is empty/i)).toBeInTheDocument());
  });

  it("renders trashed root pages", async () => {
    const page = await testRepo.repository.createPage({ title: "Deleted Doc" });
    await testRepo.repository.movePageToTrash(page.id);

    renderAppAt(testRepo.repository, "/trash");
    await waitFor(() => expect(screen.getByRole("treeitem", { name: /deleted doc/i })).toBeInTheDocument());
  });

  it("renders nested trashed descendants under their root", async () => {
    const parent = await testRepo.repository.createPage({ title: "Parent" });
    await testRepo.repository.createPage({ title: "Child", parentId: parent.id });
    await testRepo.repository.movePageToTrash(parent.id);

    renderAppAt(testRepo.repository, "/trash");
    await waitFor(() => expect(screen.getByRole("treeitem", { name: /parent/i })).toBeInTheDocument());
    expect(screen.getByRole("treeitem", { name: /child/i })).toBeInTheDocument();
    // Only one root-level treeitem group — Child is a `<ul role="group">` nested inside Parent's `<li>`.
    const tree = screen.getByRole("tree", { name: /trash/i });
    expect(within(tree).getAllByRole("treeitem")).toHaveLength(2);
  });

  it("shows a loading state", () => {
    const repository = createStubRepository({
      listTrashedPages: () => new Promise(() => {}),
      getPageTree: () => Promise.resolve([]),
    });
    renderWithProviders(<TrashView />, { repository, initialEntries: ["/trash"] });
    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("shows an error state with a working retry", async () => {
    let callCount = 0;
    const repository = createStubRepository({
      listTrashedPages: () => {
        callCount += 1;
        return callCount === 1 ? Promise.reject(new Error("boom")) : Promise.resolve([]);
      },
      getPageTree: () => Promise.resolve([]),
    });
    renderWithProviders(<TrashView />, { repository, initialEntries: ["/trash"] });

    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /try again/i }));

    await waitFor(() => expect(screen.getByText(/trash is empty/i)).toBeInTheDocument());
  });
});

describe("Restore (integration)", () => {
  let testRepo: TestRepository;

  beforeEach(async () => {
    testRepo = await createTestRepository();
  });

  afterEach(async () => {
    await testRepo.cleanup();
  });

  it("restore calls the repository once and returns the page to the normal tree", async () => {
    const page = await testRepo.repository.createPage({ title: "Recoverable" });
    await testRepo.repository.movePageToTrash(page.id);
    const restoreSpy = vi.spyOn(testRepo.repository, "restorePage");

    renderAppAt(testRepo.repository, "/trash");
    await waitFor(() =>
      expect(screen.getByRole("treeitem", { name: /recoverable/i })).toBeInTheDocument(),
    );

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /restore recoverable/i }));

    await waitFor(() => expect(restoreSpy).toHaveBeenCalledTimes(1));
    expect(restoreSpy).toHaveBeenCalledWith(page.id);
  });

  it("removes the restored page from Trash and navigates to it", async () => {
    const page = await testRepo.repository.createPage({ title: "Recoverable" });
    await testRepo.repository.movePageToTrash(page.id);

    renderAppAt(testRepo.repository, "/trash");
    await waitFor(() =>
      expect(screen.getByRole("treeitem", { name: /recoverable/i })).toBeInTheDocument(),
    );

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /restore recoverable/i }));

    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Recoverable" })).toBeInTheDocument(),
    );
  });

  it("restores a trashed subtree intact", async () => {
    const parent = await testRepo.repository.createPage({ title: "Parent" });
    const child = await testRepo.repository.createPage({ title: "Child", parentId: parent.id });
    await testRepo.repository.movePageToTrash(parent.id);

    renderAppAt(testRepo.repository, "/trash");
    await waitFor(() => expect(screen.getByRole("treeitem", { name: /parent/i })).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /restore parent/i }));

    await waitFor(async () => {
      const restoredChild = await testRepo.repository.getPageById(child.id);
      expect(restoredChild.isTrashed).toBe(false);
      expect(restoredChild.parentId).toBe(parent.id);
    });
  });

  it("falls back to root when the original parent is unavailable, and the UI reflects it", async () => {
    const parentA = await testRepo.repository.createPage({ title: "Parent A" });
    const page = await testRepo.repository.createPage({ title: "Orphaned", parentId: parentA.id });
    await testRepo.repository.movePageToTrash(page.id);
    await testRepo.repository.movePageToTrash(parentA.id);

    renderAppAt(testRepo.repository, "/trash");
    await waitFor(() =>
      expect(screen.getByRole("treeitem", { name: /orphaned/i })).toBeInTheDocument(),
    );

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /restore orphaned/i }));

    await waitFor(async () => {
      const restored = await testRepo.repository.getPageById(page.id);
      expect(restored.parentId).toBeNull();
    });
  });

  it("restore failure is displayed safely", async () => {
    const page = await testRepo.repository.createPage({ title: "Recoverable" });
    await testRepo.repository.movePageToTrash(page.id);
    vi.spyOn(testRepo.repository, "restorePage").mockRejectedValueOnce(
      new Error("SQLITE internal detail"),
    );

    renderAppAt(testRepo.repository, "/trash");
    await waitFor(() =>
      expect(screen.getByRole("treeitem", { name: /recoverable/i })).toBeInTheDocument(),
    );

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /restore recoverable/i }));

    const alerts = await screen.findAllByRole("alert");
    expect(alerts.length).toBeGreaterThan(0);
    expect(alerts.some((el) => /something went wrong/i.test(el.textContent ?? ""))).toBe(true);
    expect(alerts.every((el) => !/SQLITE/.test(el.textContent ?? ""))).toBe(true);
  });
});
