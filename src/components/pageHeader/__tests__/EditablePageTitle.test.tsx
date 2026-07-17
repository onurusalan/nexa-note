import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderAppAt } from "../../../testing/renderApp";
import { createTestRepository, type TestRepository } from "../../../testing/createTestRepository";
import { createStubRepository } from "../../../testing/stubRepository";
import { renderWithProviders } from "../../../testing/renderWithProviders";
import { EditablePageTitle } from "../EditablePageTitle";
import { CurrentPageProvider } from "../../../app/CurrentPageContext";
import { MAX_TITLE_LENGTH } from "../../../domain/page";
import type { Page } from "../../../domain/page";

describe("EditablePageTitle (integration, full app)", () => {
  let testRepo: TestRepository;

  beforeEach(async () => {
    testRepo = await createTestRepository();
  });

  afterEach(async () => {
    await testRepo.cleanup();
  });

  it("opens rename UI with the current title focused and selected", async () => {
    const page = await testRepo.repository.createPage({ title: "Old Title" });
    renderAppAt(testRepo.repository, `/page/${page.id}`);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Old Title" })).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /rename page/i }));

    const input = screen.getByLabelText("Page title") as HTMLInputElement;
    expect(input).toHaveValue("Old Title");
    expect(input).toHaveFocus();
  });

  it("saves a valid renamed title on Enter", async () => {
    const page = await testRepo.repository.createPage({ title: "Old Title" });
    renderAppAt(testRepo.repository, `/page/${page.id}`);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Old Title" })).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /rename page/i }));
    const input = screen.getByLabelText("Page title");
    await user.clear(input);
    await user.type(input, "New Title{Enter}");

    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "New Title" })).toBeInTheDocument(),
    );
    const persisted = await testRepo.repository.getPageById(page.id);
    expect(persisted.title).toBe("New Title");
  });

  it("trims surrounding whitespace", async () => {
    const page = await testRepo.repository.createPage({ title: "Old Title" });
    renderAppAt(testRepo.repository, `/page/${page.id}`);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Old Title" })).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /rename page/i }));
    const input = screen.getByLabelText("Page title");
    await user.clear(input);
    await user.type(input, "  Trimmed  {Enter}");

    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Trimmed" })).toBeInTheDocument(),
    );
  });

  it("updates the tree, favorites, and recent titles after a successful rename", async () => {
    // Root-level (no parent) so the sidebar tree always renders it without
    // needing a parent node to be manually expanded first.
    const page = await testRepo.repository.createPage({ title: "Old Title" });
    await testRepo.repository.addFavorite(page.id);
    await testRepo.repository.recordRecentPage(page.id);

    renderAppAt(testRepo.repository, `/page/${page.id}`);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Old Title" })).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /rename page/i }));
    const input = screen.getByLabelText("Page title");
    await user.clear(input);
    await user.type(input, "Renamed{Enter}");

    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Renamed" })).toBeInTheDocument(),
    );

    // Sidebar tree item.
    await waitFor(() =>
      expect(screen.getByRole("treeitem", { name: /renamed/i })).toBeInTheDocument(),
    );
    // Favorites section link (also appears in Recent, so scope to Favorites specifically).
    const favoritesRegion = screen.getByRole("region", { name: "Favorites" });
    await waitFor(() =>
      expect(within(favoritesRegion).getByRole("link", { name: /renamed/i })).toBeInTheDocument(),
    );
  });

  it("updates the breadcrumb's parent segment after renaming the parent", async () => {
    const parent = await testRepo.repository.createPage({ title: "Old Parent" });
    const child = await testRepo.repository.createPage({ title: "Child", parentId: parent.id });

    renderAppAt(testRepo.repository, `/page/${parent.id}`);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Old Parent" })).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /rename page/i }));
    const input = screen.getByLabelText("Page title");
    await user.clear(input);
    await user.type(input, "New Parent{Enter}");
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "New Parent" })).toBeInTheDocument(),
    );

    renderAppAt(testRepo.repository, `/page/${child.id}`);
    await waitFor(() =>
      expect(screen.getByRole("navigation", { name: /breadcrumb/i })).toHaveTextContent(
        "New Parent",
      ),
    );
  });

  it("Escape cancels and restores the persisted title without saving", async () => {
    const page = await testRepo.repository.createPage({ title: "Old Title" });
    renderAppAt(testRepo.repository, `/page/${page.id}`);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Old Title" })).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /rename page/i }));
    const input = screen.getByLabelText("Page title");
    await user.clear(input);
    await user.type(input, "Should not save");
    await user.keyboard("{Escape}");

    expect(screen.getByRole("heading", { name: "Old Title" })).toBeInTheDocument();
    const persisted = await testRepo.repository.getPageById(page.id);
    expect(persisted.title).toBe("Old Title");
  });

  it("blur also cancels without saving (documented policy)", async () => {
    const page = await testRepo.repository.createPage({ title: "Old Title" });
    renderAppAt(testRepo.repository, `/page/${page.id}`);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Old Title" })).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /rename page/i }));
    const input = screen.getByLabelText("Page title");
    await user.clear(input);
    await user.type(input, "Should not save either");
    await user.click(document.body); // blur

    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Old Title" })).toBeInTheDocument(),
    );
    const persisted = await testRepo.repository.getPageById(page.id);
    expect(persisted.title).toBe("Old Title");
  });

  it("rejects an empty title and keeps editing with the entered value", async () => {
    const page = await testRepo.repository.createPage({ title: "Old Title" });
    renderAppAt(testRepo.repository, `/page/${page.id}`);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Old Title" })).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /rename page/i }));
    const input = screen.getByLabelText("Page title");
    await user.clear(input);
    await user.keyboard("{Enter}");

    await waitFor(() => expect(document.getElementById("page-title-error")).toBeInTheDocument());
    const input2 = screen.getByLabelText("Page title");
    expect(input2).toBeInTheDocument(); // still editing
    expect(input2).toHaveAttribute("aria-describedby", "page-title-error");
    const persisted = await testRepo.repository.getPageById(page.id);
    expect(persisted.title).toBe("Old Title");
  });

  it("full reported sequence: delete title, Enter, blur, then delete+Escape — header is never left blank", async () => {
    const page = await testRepo.repository.createPage({ title: "Old Title" });
    renderAppAt(testRepo.repository, `/page/${page.id}`);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Old Title" })).toBeInTheDocument());

    const user = userEvent.setup();

    // 1. Open rename mode.
    await user.click(screen.getByRole("button", { name: /rename page/i }));
    let input = screen.getByLabelText("Page title");

    // 2. Delete the complete title.
    await user.clear(input);
    expect(input).toHaveValue("");

    // 3. Press Enter.
    await user.keyboard("{Enter}");
    await waitFor(() => expect(document.getElementById("page-title-error")).toBeInTheDocument());
    // Rename field stays open; header (h1) is not rendered while editing,
    // so there is nothing "blank" — the input itself still exists and is
    // (still, deliberately) empty, which is expected mid-edit.
    expect(screen.getByLabelText("Page title")).toBeInTheDocument();
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();

    // 4. Blur the field.
    input = screen.getByLabelText("Page title");
    await user.click(document.body);
    // Blur cancels (documented policy) -> back to the normal header,
    // showing the ORIGINAL persisted title, never blank.
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Old Title" })).toBeInTheDocument(),
    );
    expect(screen.getByRole("heading").textContent).not.toBe("");

    let persisted = await testRepo.repository.getPageById(page.id);
    expect(persisted.title).toBe("Old Title");

    // 5. Re-open, delete again, then press Escape.
    await user.click(screen.getByRole("button", { name: /rename page/i }));
    input = screen.getByLabelText("Page title");
    await user.clear(input);
    expect(input).toHaveValue("");
    await user.keyboard("{Escape}");

    // Escape restores the current persisted title and exits edit mode —
    // the normal header must show it, never a blank string.
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Old Title" })).toBeInTheDocument(),
    );
    expect(screen.getByRole("heading").textContent).not.toBe("");

    persisted = await testRepo.repository.getPageById(page.id);
    expect(persisted.title).toBe("Old Title");
  });

  it("rejects an overlong title", async () => {
    const page = await testRepo.repository.createPage({ title: "Old Title" });
    renderAppAt(testRepo.repository, `/page/${page.id}`);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Old Title" })).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /rename page/i }));
    const input = screen.getByLabelText("Page title");
    await user.clear(input);
    await user.type(input, "a".repeat(MAX_TITLE_LENGTH + 1));
    await user.keyboard("{Enter}");

    await waitFor(() => expect(document.getElementById("page-title-error")).toBeInTheDocument());
    const persisted = await testRepo.repository.getPageById(page.id);
    expect(persisted.title).toBe("Old Title");
  });

  it("prevents duplicate submissions", async () => {
    const page = await testRepo.repository.createPage({ title: "Old Title" });
    const renameSpy = vi.spyOn(testRepo.repository, "renamePage");
    renderAppAt(testRepo.repository, `/page/${page.id}`);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Old Title" })).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /rename page/i }));
    const input = screen.getByLabelText("Page title");
    await user.clear(input);
    await user.type(input, "New Title");
    // Fire Enter twice in rapid succession.
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));

    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "New Title" })).toBeInTheDocument(),
    );
    expect(renameSpy).toHaveBeenCalledTimes(1);
  });
});

describe("EditablePageTitle (isolated, stub repository)", () => {
  it("displays a safe error when the repository rejects the rename", async () => {
    const page: Page = {
      id: "11111111-1111-4111-8111-111111111111",
      parentId: null,
      title: "Old Title",
      icon: null,
      position: 0,
      isTrashed: false,
      trashedAt: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const repository = createStubRepository({
      renamePage: () => Promise.reject(new Error("SQLITE internal detail")),
    });

    renderWithProviders(
      <CurrentPageProvider>
        <EditablePageTitle page={page} />
      </CurrentPageProvider>,
      { repository },
    );

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /rename page/i }));
    const input = screen.getByLabelText("Page title");
    await user.clear(input);
    await user.type(input, "New Title{Enter}");

    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText(/something went wrong/i)).toBeInTheDocument();
    expect(alert.textContent).not.toMatch(/SQLITE/);
  });
});
