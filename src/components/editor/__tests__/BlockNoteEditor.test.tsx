import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { RepositoryProvider } from "../../../app/RepositoryContext";
import { CurrentPageProvider } from "../../../app/CurrentPageContext";
import { PageView } from "../../../views/PageView";
import { BlockNoteEditor } from "../BlockNoteEditor";
import { createTestRepository, type TestRepository } from "../../../testing/createTestRepository";
import { createTestDatabase, type TestDatabase } from "../../../db/testing/createTestDatabase";
import { createPageRepository, type PageRepository } from "../../../repositories/pageRepository";
import { DatabaseError } from "../../../domain/errors";
import type { NexaNoteEditor } from "../../../lib/blockNoteSchema";
import type { EditorBlock } from "../../../domain/pageContent";

function renderPageView(repository: PageRepository, pageId: string) {
  return render(
    <MemoryRouter initialEntries={[`/page/${pageId}`]}>
      <RepositoryProvider repository={repository}>
        <CurrentPageProvider>
          <Routes>
            <Route path="/page/:pageId" element={<PageView />} />
          </Routes>
        </CurrentPageProvider>
      </RepositoryProvider>
    </MemoryRouter>,
  );
}

function renderEditorDirectly(
  repository: PageRepository,
  pageId: string,
  initialBlocks: EditorBlock[],
  onEditorReady: (editor: NexaNoteEditor) => void,
) {
  return render(
    <RepositoryProvider repository={repository}>
      <BlockNoteEditor pageId={pageId} initialBlocks={initialBlocks} onEditorReady={onEditorReady} />
    </RepositoryProvider>,
  );
}

describe("BlockNoteEditor", () => {
  let testRepo: TestRepository;

  beforeEach(async () => {
    testRepo = await createTestRepository();
  });

  afterEach(async () => {
    await testRepo.cleanup();
  });

  it("renders existing page content", async () => {
    const page = await testRepo.repository.createPage({ title: "Doc" });
    await testRepo.repository.savePageContent({
      pageId: page.id,
      blocks: [
        {
          id: "p1",
          type: "paragraph",
          props: { textColor: "default", backgroundColor: "default", textAlignment: "left" },
          content: [{ type: "text", text: "Existing saved content", styles: {} }],
          children: [],
        } as never,
      ],
    });

    renderPageView(testRepo.repository, page.id);

    await waitFor(() => expect(screen.getByText("Existing saved content")).toBeInTheDocument());
  });

  it("edits create unsaved -> saving -> saved status transitions and persist", async () => {
    const page = await testRepo.repository.createPage({ title: "Doc" });
    let editor: NexaNoteEditor | undefined;

    renderEditorDirectly(testRepo.repository, page.id, [], (e) => {
      editor = e;
    });

    await waitFor(() => expect(editor).toBeDefined());
    expect(screen.getByRole("status").textContent).toMatch(/saved/i);

    editor!.insertBlocks(
      [
        {
          type: "paragraph",
          content: [{ type: "text", text: "typed by the test", styles: {} }],
        } as never,
      ],
      editor!.document[0]!.id,
      "after",
    );

    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/unsaved/i));
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/^saved$/i), {
      timeout: 3000,
    });

    const saved = await testRepo.repository.getPageContent(page.id);
    expect(saved.plainText).toContain("typed by the test");
  });

  it("creating and toggling a checklist block persists checked state", async () => {
    const page = await testRepo.repository.createPage({ title: "Doc" });
    let editor: NexaNoteEditor | undefined;

    renderEditorDirectly(testRepo.repository, page.id, [], (e) => {
      editor = e;
    });
    await waitFor(() => expect(editor).toBeDefined());

    editor!.replaceBlocks(editor!.document, [
      {
        type: "checkListItem",
        props: { checked: true },
        content: [{ type: "text", text: "Buy milk", styles: {} }],
      } as never,
    ]);

    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/unsaved/i));
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/^saved$/i), {
      timeout: 3000,
    });

    const saved = await testRepo.repository.getPageContent(page.id);
    const block = saved.blocks[0] as unknown as { props: { checked: boolean } };
    expect(block.props.checked).toBe(true);
    expect(saved.plainText).toContain("Buy milk");
  });

  it("shows a safe error status when saving fails, without discarding editor content", async () => {
    const page = await testRepo.repository.createPage({ title: "Doc" });
    const failingRepo: PageRepository = {
      ...testRepo.repository,
      savePageContent: () => Promise.reject(new DatabaseError("simulated failure", { cause: "boom" })),
    };
    let editor: NexaNoteEditor | undefined;

    renderEditorDirectly(failingRepo, page.id, [], (e) => {
      editor = e;
    });
    await waitFor(() => expect(editor).toBeDefined());

    editor!.insertBlocks(
      [{ type: "paragraph", content: [{ type: "text", text: "will fail", styles: {} }] } as never],
      editor!.document[0]!.id,
      "after",
    );

    await waitFor(
      () => expect(screen.getByRole("status").textContent).toMatch(/something went wrong/i),
      { timeout: 3000 },
    );

    // Content must still be visible in the editor after a save failure.
    expect(screen.getByText("will fail")).toBeInTheDocument();
  });

  it("keeps content from one page from appearing when viewing another", async () => {
    const pageA = await testRepo.repository.createPage({ title: "A" });
    const pageB = await testRepo.repository.createPage({ title: "B" });
    await testRepo.repository.savePageContent({
      pageId: pageA.id,
      blocks: [
        {
          id: "a1",
          type: "paragraph",
          props: { textColor: "default", backgroundColor: "default", textAlignment: "left" },
          content: [{ type: "text", text: "Content only for page A", styles: {} }],
          children: [],
        } as never,
      ],
    });

    const { unmount } = renderPageView(testRepo.repository, pageA.id);
    await waitFor(() => expect(screen.getByText("Content only for page A")).toBeInTheDocument());
    unmount();

    renderPageView(testRepo.repository, pageB.id);
    await waitFor(() => expect(document.querySelector("[contenteditable]")).toBeInTheDocument());
    expect(screen.queryByText("Content only for page A")).not.toBeInTheDocument();
  });

  it("shows a safe recovery state for invalid stored content instead of an editor", async () => {
    const db: TestDatabase = await createTestDatabase();
    try {
      const repository = createPageRepository(db.driver);
      const page = await repository.createPage({ title: "Corrupt" });
      await db.driver.execute("UPDATE page_contents SET content_json = ? WHERE page_id = ?", [
        "{not valid json",
        page.id,
      ]);

      renderPageView(repository, page.id);

      await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
      expect(document.querySelector("[contenteditable]")).toBeNull();
    } finally {
      await db.cleanup();
    }
  });

  it("does not render an editor for a trashed page", async () => {
    const page = await testRepo.repository.createPage({ title: "Doomed" });
    await testRepo.repository.movePageToTrash(page.id);

    renderPageView(testRepo.repository, page.id);

    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(document.querySelector("[contenteditable]")).toBeNull();
  });
});
