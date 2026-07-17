import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderAppAt } from "../../../testing/renderApp";
import { createTestRepository, type TestRepository } from "../../../testing/createTestRepository";

describe("Move to Trash (integration)", () => {
  let testRepo: TestRepository;

  beforeEach(async () => {
    testRepo = await createTestRepository();
  });

  afterEach(async () => {
    await testRepo.cleanup();
  });

  it("opens a confirmation dialog", async () => {
    const page = await testRepo.repository.createPage({ title: "Doomed" });
    renderAppAt(testRepo.repository, `/page/${page.id}`);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Doomed" })).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /move to trash/i }));

    const dialog = screen.getByRole("alertdialog");
    expect(dialog).toBeInTheDocument();
    // Must clarify it's reversible, and must never claim/imply permanent deletion.
    expect(dialog).toHaveTextContent(/not permanent deletion/i);
    expect(dialog).not.toHaveTextContent(/will (be )?permanently (delete|remove)/i);
  });

  it("cancel does not call the repository or change data", async () => {
    const page = await testRepo.repository.createPage({ title: "Doomed" });
    const trashSpy = vi.spyOn(testRepo.repository, "movePageToTrash");
    renderAppAt(testRepo.repository, `/page/${page.id}`);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Doomed" })).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /move to trash/i }));
    const dialog = screen.getByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: /^cancel$/i }));

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(trashSpy).not.toHaveBeenCalled();
    const persisted = await testRepo.repository.getPageById(page.id);
    expect(persisted.isTrashed).toBe(false);
  });

  it("cancel returns focus to the Move to Trash trigger", async () => {
    const page = await testRepo.repository.createPage({ title: "Doomed" });
    renderAppAt(testRepo.repository, `/page/${page.id}`);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Doomed" })).toBeInTheDocument());

    const trigger = screen.getByRole("button", { name: /move to trash/i });
    const user = userEvent.setup();
    await user.click(trigger);
    const dialog = screen.getByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: /^cancel$/i }));

    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("confirm calls movePageToTrash exactly once and mentions nested pages when the page has children", async () => {
    const parent = await testRepo.repository.createPage({ title: "Parent" });
    await testRepo.repository.createPage({ title: "Child", parentId: parent.id });
    const trashSpy = vi.spyOn(testRepo.repository, "movePageToTrash");
    renderAppAt(testRepo.repository, `/page/${parent.id}`);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Parent" })).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /move to trash/i }));
    const dialog = screen.getByRole("alertdialog");
    expect(dialog).toHaveTextContent(/nested pages/i);
    await user.click(within(dialog).getByRole("button", { name: /^move to trash$/i }));

    await waitFor(() => expect(trashSpy).toHaveBeenCalledTimes(1));
    expect(trashSpy).toHaveBeenCalledWith(parent.id);
  });

  it("navigates to / after a successful trash and the page leaves the normal tree/favorites/recents", async () => {
    const page = await testRepo.repository.createPage({ title: "Doomed" });
    await testRepo.repository.addFavorite(page.id);
    await testRepo.repository.recordRecentPage(page.id);
    renderAppAt(testRepo.repository, `/page/${page.id}`);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Doomed" })).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /move to trash/i }));
    const dialog = screen.getByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: /^move to trash$/i }));

    await waitFor(() => expect(screen.getByText(/welcome to nexanote/i)).toBeInTheDocument());
    expect(screen.queryByRole("treeitem", { name: /doomed/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /doomed/i })).not.toBeInTheDocument();
  });

  it("trash failure keeps the page accessible and shows a safe error, without navigating away", async () => {
    const page = await testRepo.repository.createPage({ title: "Doomed" });
    vi.spyOn(testRepo.repository, "movePageToTrash").mockRejectedValueOnce(
      new Error("SQLITE internal detail"),
    );
    renderAppAt(testRepo.repository, `/page/${page.id}`);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Doomed" })).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /move to trash/i }));
    const dialog = screen.getByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: /^move to trash$/i }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/something went wrong/i);
    expect(alert.textContent).not.toMatch(/SQLITE/);
    expect(screen.getByRole("heading", { name: "Doomed" })).toBeInTheDocument();
  });

  it("does not record a recent visit for a trashed route", async () => {
    const page = await testRepo.repository.createPage({ title: "Doomed" });
    await testRepo.repository.movePageToTrash(page.id);
    const recordSpy = vi.spyOn(testRepo.repository, "recordRecentPage");

    renderAppAt(testRepo.repository, `/page/${page.id}`);
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(recordSpy).not.toHaveBeenCalled();
  });
});
