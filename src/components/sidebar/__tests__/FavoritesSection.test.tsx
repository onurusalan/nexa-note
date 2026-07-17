import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import userEvent from "@testing-library/user-event";
import { FavoritesSection } from "../FavoritesSection";
import { AppRoutes } from "../../../app/AppRoutes";
import { RepositoryProvider } from "../../../app/RepositoryContext";
import { renderWithProviders } from "../../../testing/renderWithProviders";
import { createTestRepository, type TestRepository } from "../../../testing/createTestRepository";

describe("FavoritesSection", () => {
  let testRepo: TestRepository;

  beforeEach(async () => {
    testRepo = await createTestRepository();
  });

  afterEach(async () => {
    await testRepo.cleanup();
  });

  it("shows an empty state when there are no favorites", async () => {
    renderWithProviders(<FavoritesSection />, { repository: testRepo.repository });
    await waitFor(() => expect(screen.getByText(/no favorites yet/i)).toBeInTheDocument());
  });

  it("renders favorited pages", async () => {
    const page = await testRepo.repository.createPage({ title: "Important" });
    await testRepo.repository.addFavorite(page.id);

    renderWithProviders(<FavoritesSection />, { repository: testRepo.repository });
    await waitFor(() => expect(screen.getByText("Important")).toBeInTheDocument());
  });

  it("navigates to a page when a favorite is activated", async () => {
    const page = await testRepo.repository.createPage({ title: "Important" });
    await testRepo.repository.addFavorite(page.id);

    render(
      <MemoryRouter initialEntries={["/"]}>
        <RepositoryProvider repository={testRepo.repository}>
          <AppRoutes />
        </RepositoryProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByRole("link", { name: /important/i })).toBeInTheDocument());
    const user = userEvent.setup();
    await user.click(screen.getByRole("link", { name: /important/i }));

    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Important" })).toBeInTheDocument(),
    );
  });
});
