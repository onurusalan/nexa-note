import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Sidebar } from "../Sidebar";
import { renderWithProviders } from "../../../testing/renderWithProviders";
import { createTestRepository, type TestRepository } from "../../../testing/createTestRepository";
import { useUiStore } from "../../../state/uiStore";
import { useWorkspacePreferencesStore } from "../../../settings/workspacePreferencesStore";

describe("Sidebar", () => {
  let testRepo: TestRepository;

  beforeEach(async () => {
    testRepo = await createTestRepository();
    useUiStore.setState({ expandedPageIds: new Set() });
    useWorkspacePreferencesStore.setState({ sidebarCollapsed: false });
  });

  afterEach(async () => {
    await testRepo.cleanup();
  });

  it("is expanded by default and shows the workspace sections", async () => {
    renderWithProviders(<Sidebar activePageId={undefined} />, { repository: testRepo.repository });
    expect(screen.getByText("NexaNote")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("Pages")).toBeInTheDocument());
    expect(screen.getByText("Favorites")).toBeInTheDocument();
    expect(screen.getByText("Recent")).toBeInTheDocument();
  });

  it("collapses when the collapse button is activated, hiding the tree", async () => {
    renderWithProviders(<Sidebar activePageId={undefined} />, { repository: testRepo.repository });
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: /collapse sidebar/i }));

    expect(screen.queryByText("NexaNote")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /expand sidebar/i })).toBeInTheDocument();
  });

  it("expands again from the collapsed state", async () => {
    renderWithProviders(<Sidebar activePageId={undefined} />, { repository: testRepo.repository });
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: /collapse sidebar/i }));
    await user.click(screen.getByRole("button", { name: /expand sidebar/i }));

    expect(screen.getByText("NexaNote")).toBeInTheDocument();
  });

  it("provides an accessible label for icon-only controls", async () => {
    renderWithProviders(<Sidebar activePageId={undefined} />, { repository: testRepo.repository });
    expect(screen.getByRole("button", { name: /collapse sidebar/i })).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /^new page$/i })).toBeInTheDocument(),
    );
  });

  it("supports keyboard activation of the collapse control", async () => {
    renderWithProviders(<Sidebar activePageId={undefined} />, { repository: testRepo.repository });
    const user = userEvent.setup();

    const collapseButton = screen.getByRole("button", { name: /collapse sidebar/i });
    collapseButton.focus();
    expect(collapseButton).toHaveFocus();
    await user.keyboard("{Enter}");

    expect(screen.queryByText("NexaNote")).not.toBeInTheDocument();
  });

  it("creates a root page from the New page action", async () => {
    renderWithProviders(<Sidebar activePageId={undefined} />, { repository: testRepo.repository });
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByRole("button", { name: /^new page$/i })).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: /^new page$/i }));

    await waitFor(async () => {
      const roots = await testRepo.repository.listRootPages();
      expect(roots).toHaveLength(1);
      expect(roots[0].title).toBe("Untitled");
    });
  });
});
