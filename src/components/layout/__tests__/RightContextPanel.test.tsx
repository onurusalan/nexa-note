import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import { renderAppAt } from "../../../testing/renderApp";
import { createTestRepository, type TestRepository } from "../../../testing/createTestRepository";

describe("RightContextPanel (integration)", () => {
  let testRepo: TestRepository;

  beforeEach(async () => {
    testRepo = await createTestRepository();
  });

  afterEach(async () => {
    await testRepo.cleanup();
  });

  it("shows 'select a page' when there is no selected page", async () => {
    renderAppAt(testRepo.repository, "/");
    const aside = screen.getByRole("complementary");
    await waitFor(() =>
      expect(within(aside).getByText(/select a page/i)).toBeInTheDocument(),
    );
  });

  it("shows page metadata once loaded", async () => {
    const page = await testRepo.repository.createPage({ title: "Details Page" });
    renderAppAt(testRepo.repository, `/page/${page.id}`);
    const aside = screen.getByRole("complementary");

    await waitFor(() => expect(within(aside).getByText("Page ID")).toBeInTheDocument());
    expect(within(aside).getByText(page.id)).toBeInTheDocument();
    expect(within(aside).getByText("Root page")).toBeInTheDocument();
  });

  it("shows a not-found state for a missing page", async () => {
    renderAppAt(testRepo.repository, "/page/00000000-0000-4000-8000-000000000000");
    const aside = screen.getByRole("complementary");
    await waitFor(() => expect(within(aside).getByRole("alert")).toHaveTextContent(/could not be found/i));
  });

  it("shows a trashed/unavailable state for a trashed page", async () => {
    const page = await testRepo.repository.createPage({ title: "Doomed" });
    await testRepo.repository.movePageToTrash(page.id);
    renderAppAt(testRepo.repository, `/page/${page.id}`);
    const aside = screen.getByRole("complementary");
    await waitFor(() => expect(within(aside).getByRole("alert")).toHaveTextContent(/trash/i));
  });

  it("shows a safe generic error and never gets stuck on an indefinite skeleton", async () => {
    renderAppAt(testRepo.repository, "/page/not-a-real-uuid");
    const aside = screen.getByRole("complementary");
    await waitFor(() => expect(within(aside).getByRole("alert")).toHaveTextContent(/isn't valid/i));
    // No lingering "presentation" skeleton placeholders once resolved.
    expect(within(aside).queryAllByRole("presentation")).toHaveLength(0);
  });

  it("does not issue a duplicate page fetch (shares PageView's single usePage call)", async () => {
    const page = await testRepo.repository.createPage({ title: "Details Page" });
    const getByIdSpy = vi.spyOn(testRepo.repository, "getPageById");
    renderAppAt(testRepo.repository, `/page/${page.id}`);

    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Details Page" })).toBeInTheDocument(),
    );
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(getByIdSpy).toHaveBeenCalledTimes(1);
  });
});
