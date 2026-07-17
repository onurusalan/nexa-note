import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderAppAt } from "../../../testing/renderApp";
import { createTestRepository, type TestRepository } from "../../../testing/createTestRepository";

describe("FavoriteToggle (integration)", () => {
  let testRepo: TestRepository;

  beforeEach(async () => {
    testRepo = await createTestRepository();
  });

  afterEach(async () => {
    await testRepo.cleanup();
  });

  it("favorites a non-favorite page and reflects aria-pressed", async () => {
    const page = await testRepo.repository.createPage({ title: "Page" });
    renderAppAt(testRepo.repository, `/page/${page.id}`);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Page" })).toBeInTheDocument());

    const toggle = await screen.findByRole("button", { name: /add to favorites/i });
    expect(toggle).toHaveAttribute("aria-pressed", "false");

    const user = userEvent.setup();
    await user.click(toggle);

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /remove from favorites/i })).toHaveAttribute(
        "aria-pressed",
        "true",
      ),
    );
    await expect(testRepo.repository.isFavorite(page.id)).resolves.toBe(true);
  });

  it("shows the favorited page in the sidebar Favorites section", async () => {
    const page = await testRepo.repository.createPage({ title: "Important" });
    renderAppAt(testRepo.repository, `/page/${page.id}`);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Important" })).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /add to favorites/i }));

    const favoritesRegion = screen.getByRole("region", { name: "Favorites" });
    await waitFor(() =>
      expect(within(favoritesRegion).getByRole("link", { name: /important/i })).toBeInTheDocument(),
    );
  });

  it("unfavorites a favorited page and it disappears from the sidebar", async () => {
    const page = await testRepo.repository.createPage({ title: "Important" });
    await testRepo.repository.addFavorite(page.id);
    renderAppAt(testRepo.repository, `/page/${page.id}`);
    const favoritesRegion = screen.getByRole("region", { name: "Favorites" });

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /remove from favorites/i })).toBeInTheDocument(),
    );
    expect(within(favoritesRegion).getByRole("link", { name: /important/i })).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /remove from favorites/i }));

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /add to favorites/i })).toBeInTheDocument(),
    );
    expect(
      within(favoritesRegion).queryByRole("link", { name: /important/i }),
    ).not.toBeInTheDocument();
  });

  it("does not issue duplicate mutation calls on rapid double-clicks", async () => {
    const page = await testRepo.repository.createPage({ title: "Page" });
    const addSpy = vi.spyOn(testRepo.repository, "addFavorite");
    renderAppAt(testRepo.repository, `/page/${page.id}`);
    const toggle = await screen.findByRole("button", { name: /add to favorites/i });

    toggle.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    toggle.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /remove from favorites/i })).toBeInTheDocument(),
    );
    expect(addSpy).toHaveBeenCalledTimes(1);
  });

  it("displays a safe error when the repository rejects the favorite mutation", async () => {
    const page = await testRepo.repository.createPage({ title: "Page" });
    vi.spyOn(testRepo.repository, "addFavorite").mockRejectedValueOnce(
      new Error("SQLITE internal detail"),
    );
    renderAppAt(testRepo.repository, `/page/${page.id}`);
    const toggle = await screen.findByRole("button", { name: /add to favorites/i });

    const user = userEvent.setup();
    await user.click(toggle);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/something went wrong/i);
    expect(alert.textContent).not.toMatch(/SQLITE/);
  });
});
