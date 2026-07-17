import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import userEvent from "@testing-library/user-event";
import { RecentPagesSection } from "../RecentPagesSection";
import { AppRoutes } from "../../../app/AppRoutes";
import { RepositoryProvider } from "../../../app/RepositoryContext";
import { renderWithProviders } from "../../../testing/renderWithProviders";
import { createTestRepository, type TestRepository } from "../../../testing/createTestRepository";

describe("RecentPagesSection", () => {
  let testRepo: TestRepository;

  beforeEach(async () => {
    testRepo = await createTestRepository();
  });

  afterEach(async () => {
    await testRepo.cleanup();
  });

  it("shows an empty state when nothing has been opened yet", async () => {
    renderWithProviders(<RecentPagesSection />, { repository: testRepo.repository });
    await waitFor(() =>
      expect(screen.getByText(/pages you open will show up here/i)).toBeInTheDocument(),
    );
  });

  it("renders recents newest first", async () => {
    const a = await testRepo.repository.createPage({ title: "Older" });
    const b = await testRepo.repository.createPage({ title: "Newer" });
    await testRepo.repository.recordRecentPage(a.id);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await testRepo.repository.recordRecentPage(b.id);

    renderWithProviders(<RecentPagesSection />, { repository: testRepo.repository });

    await waitFor(() => expect(screen.getAllByRole("link")).toHaveLength(2));
    const links = screen.getAllByRole("link");
    expect(links[0]).toHaveTextContent("Newer");
    expect(links[1]).toHaveTextContent("Older");
  });

  it("records a page as recent exactly once per successful open, not on every rerender", async () => {
    const recordSpy = vi.spyOn(testRepo.repository, "recordRecentPage");
    const page = await testRepo.repository.createPage({ title: "Visited" });

    render(
      <MemoryRouter initialEntries={[`/page/${page.id}`]}>
        <RepositoryProvider repository={testRepo.repository}>
          <AppRoutes />
        </RepositoryProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(recordSpy).toHaveBeenCalledTimes(1));
    // Give any accidental extra effect runs a chance to fire before asserting the ceiling.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(recordSpy).toHaveBeenCalledTimes(1);
    expect(recordSpy).toHaveBeenCalledWith(page.id);
  });

  it("does not create duplicate rows when a page is reopened", async () => {
    const page = await testRepo.repository.createPage({ title: "Visited" });
    await testRepo.repository.recordRecentPage(page.id);
    await testRepo.repository.recordRecentPage(page.id);

    const recents = await testRepo.repository.listRecentPages();
    expect(recents.filter((p) => p.id === page.id)).toHaveLength(1);
  });

  it("navigates from a recent item", async () => {
    const page = await testRepo.repository.createPage({ title: "Come back here" });
    await testRepo.repository.recordRecentPage(page.id);

    render(
      <MemoryRouter initialEntries={["/"]}>
        <RepositoryProvider repository={testRepo.repository}>
          <AppRoutes />
        </RepositoryProvider>
      </MemoryRouter>,
    );

    await waitFor(() =>
      expect(screen.getByRole("link", { name: /come back here/i })).toBeInTheDocument(),
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("link", { name: /come back here/i }));

    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Come back here" })).toBeInTheDocument(),
    );
  });
});
