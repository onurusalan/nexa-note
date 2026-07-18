import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { RepositoryProvider } from "../../../app/RepositoryContext";
import { BlockNoteEditor } from "../BlockNoteEditor";
import { createTestRepository, type TestRepository } from "../../../testing/createTestRepository";
import { useWorkspacePreferencesStore } from "../../../settings/workspacePreferencesStore";
import { DEFAULT_WORKSPACE_PREFERENCES } from "../../../settings/workspacePreferences";

/**
 * Verifies the editor actually reflects workspace preferences (font size,
 * page width, spellcheck) — and, just as importantly, that changing them
 * never touches the page's own persisted content or save state. Separate
 * from `BlockNoteEditor.test.tsx` to keep that file's focus on editor
 * behavior rather than the Phase D.2 preferences wiring.
 */
describe("BlockNoteEditor workspace-preferences wiring", () => {
  let testRepo: TestRepository;

  beforeEach(async () => {
    testRepo = await createTestRepository();
    useWorkspacePreferencesStore.setState({ ...DEFAULT_WORKSPACE_PREFERENCES });
  });

  afterEach(async () => {
    await testRepo.cleanup();
    useWorkspacePreferencesStore.setState({ ...DEFAULT_WORKSPACE_PREFERENCES });
  });

  function renderEditor(pageId: string) {
    return render(
      <RepositoryProvider
        repository={testRepo.repository}
        versionRepository={testRepo.versionRepository}
        recoveryRepository={testRepo.recoveryRepository}
      >
        <BlockNoteEditor pageId={pageId} title="Test Page" initialBlocks={[]} />
      </RepositoryProvider>,
    );
  }

  it("applies the font-size preference as a data attribute on the editor root", async () => {
    useWorkspacePreferencesStore.getState().setFontSize("large");
    const page = await testRepo.repository.createPage({ title: "Doc" });
    renderEditor(page.id);

    await waitFor(() => expect(screen.getByTestId("blocknote-editor")).toBeInTheDocument());
    expect(document.querySelector('[data-font-size="large"]')).toBeInTheDocument();
  });

  it("applies the page-width preference as an inline max-width, and 'full' removes it", async () => {
    useWorkspacePreferencesStore.getState().setPageWidth("narrow");
    const page = await testRepo.repository.createPage({ title: "Doc" });
    const { container } = renderEditor(page.id);

    await waitFor(() => expect(screen.getByTestId("blocknote-editor")).toBeInTheDocument());
    const narrowContainer = container.querySelector('[style*="max-width"]') as HTMLElement | null;
    expect(narrowContainer?.style.maxWidth).toBe("680px");

    useWorkspacePreferencesStore.getState().setPageWidth("full");
    await waitFor(() => {
      expect(container.querySelector('[style*="max-width"]')).toBeNull();
    });
  });

  it("applies the spellcheck preference to the editor's contenteditable element", async () => {
    useWorkspacePreferencesStore.getState().setSpellcheckEnabled(false);
    const page = await testRepo.repository.createPage({ title: "Doc" });
    renderEditor(page.id);

    await waitFor(() => expect(screen.getByTestId("blocknote-editor")).toBeInTheDocument());
    const contentEditableEl = document.querySelector('[contenteditable="true"]');
    expect(contentEditableEl).toHaveAttribute("spellcheck", "false");
  });

  it("changing font size, page width, and spellcheck never changes the page's save status", async () => {
    const page = await testRepo.repository.createPage({ title: "Doc" });
    renderEditor(page.id);
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/saved/i));

    useWorkspacePreferencesStore.getState().setFontSize("small");
    useWorkspacePreferencesStore.getState().setPageWidth("wide");
    useWorkspacePreferencesStore.getState().setSpellcheckEnabled(false);

    // Give any (incorrect) autosave debounce a chance to fire, then assert
    // the status never left "saved" — a real edit would have transitioned
    // through "unsaved"/"saving" first.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.getByRole("status").textContent).toMatch(/saved/i);

    const reloaded = await testRepo.repository.getPageById(page.id);
    expect(reloaded.updatedAt).toBe(page.updatedAt);
  });
});
