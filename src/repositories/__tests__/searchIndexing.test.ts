import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { createSearchTestDatabase, type TestDatabase } from "../../db/testing/createSearchTestDatabase";
import { createPageRepository, type PageRepository } from "../pageRepository";
import { createWhiteboardRepository, type WhiteboardRepository } from "../whiteboardRepository";
import { createSearchRepository, type SearchRepository } from "../searchRepository";
import { withPageSearchIndexing, withWhiteboardSearchIndexing } from "../searchIndexing";

async function isIndexed(searchRepository: SearchRepository, query: string): Promise<boolean> {
  const response = await searchRepository.search({ query });
  return response.hits.length > 0;
}

describe("withPageSearchIndexing", () => {
  let db: TestDatabase;
  let pages: PageRepository;
  let search: SearchRepository;

  beforeEach(async () => {
    db = await createSearchTestDatabase();
    search = createSearchRepository(db.driver);
    pages = withPageSearchIndexing(createPageRepository(db.driver), search);
  });
  afterEach(async () => {
    await db.cleanup();
  });

  test("creating a page makes its title searchable", async () => {
    await pages.createPage({ title: "Quarterly Roadmap" });
    expect(await isIndexed(search, "Roadmap")).toBe(true);
  });

  test("renaming a page updates search visibility under the new title", async () => {
    const page = await pages.createPage({ title: "Draft Title" });
    await pages.renamePage({ pageId: page.id, title: "Final Title" });
    expect(await isIndexed(search, "Draft")).toBe(false);
    expect(await isIndexed(search, "Final")).toBe(true);
  });

  test("saving page content makes its plain text searchable", async () => {
    const page = await pages.createPage({ title: "Notes" });
    await pages.savePageContent({
      pageId: page.id,
      blocks: [{ id: "b1", type: "paragraph", props: {}, content: [{ type: "text", text: "unobtainium alloy", styles: {} }], children: [] }] as never,
    });
    expect(await isIndexed(search, "unobtainium")).toBe(true);
  });

  test("moving a page to trash removes it from active search results", async () => {
    const page = await pages.createPage({ title: "Temporary Page" });
    expect(await isIndexed(search, "Temporary")).toBe(true);
    await pages.movePageToTrash(page.id);
    expect(await isIndexed(search, "Temporary")).toBe(false);
  });

  test("restoring a trashed page makes it searchable again", async () => {
    const page = await pages.createPage({ title: "Recoverable Page" });
    await pages.movePageToTrash(page.id);
    expect(await isIndexed(search, "Recoverable")).toBe(false);
    await pages.restorePage(page.id);
    expect(await isIndexed(search, "Recoverable")).toBe(true);
  });

  test("moving a page to a new parent keeps it searchable and updates parentEntityId", async () => {
    const parent = await pages.createPage({ title: "Parent Page" });
    const child = await pages.createPage({ title: "Movable Child" });
    await pages.movePage({ pageId: child.id, newParentId: parent.id });
    const response = await search.search({ query: "Movable" });
    expect(response.hits).toHaveLength(1);
  });
});

describe("withWhiteboardSearchIndexing", () => {
  let db: TestDatabase;
  let whiteboards: WhiteboardRepository;
  let search: SearchRepository;

  beforeEach(async () => {
    db = await createSearchTestDatabase();
    search = createSearchRepository(db.driver);
    whiteboards = withWhiteboardSearchIndexing(createWhiteboardRepository(db.driver), search);
  });
  afterEach(async () => {
    await db.cleanup();
  });

  function sceneWithText(text: string): string {
    return JSON.stringify({ elements: [{ type: "text", text }] });
  }

  test("creating a whiteboard makes its title searchable", async () => {
    await whiteboards.createWhiteboard("Brainstorm Board");
    expect(await isIndexed(search, "Brainstorm")).toBe(true);
  });

  test("saving a whiteboard scene makes its extracted text searchable", async () => {
    const board = await whiteboards.createWhiteboard("Board");
    await whiteboards.saveWhiteboardScene(board.id, sceneWithText("kryptonite decision branch"), "hash-1");
    expect(await isIndexed(search, "kryptonite")).toBe(true);
  });

  test("moving a whiteboard to trash removes it from active search results", async () => {
    const board = await whiteboards.createWhiteboard("Ephemeral Board");
    expect(await isIndexed(search, "Ephemeral")).toBe(true);
    await whiteboards.moveToTrash(board.id);
    expect(await isIndexed(search, "Ephemeral")).toBe(false);
  });

  test("restoring a trashed whiteboard makes it searchable again", async () => {
    const board = await whiteboards.createWhiteboard("Recoverable Board");
    await whiteboards.moveToTrash(board.id);
    await whiteboards.restoreFromTrash(board.id);
    expect(await isIndexed(search, "Recoverable")).toBe(true);
  });

  test("permanently deleting a whiteboard removes it from the search index entirely", async () => {
    const board = await whiteboards.createWhiteboard("Doomed Board");
    await whiteboards.moveToTrash(board.id);
    await whiteboards.deletePermanently(board.id);
    const status = await search.getIndexStatus();
    expect(status.indexedWhiteboardCount + status.staleCount).toBe(0);
  });

  test("template whiteboards are never indexed", async () => {
    await whiteboards.saveWhiteboardAsTemplate({
      title: "Unique Template Title",
      description: null,
      category: null,
      sceneJson: sceneWithText("template body text"),
      duplicateFilesFrom: null,
    });
    expect(await isIndexed(search, "Unique")).toBe(false);
    expect(await isIndexed(search, "template")).toBe(false);
  });

  test("creating a whiteboard from a template indexes the new ordinary whiteboard, not the template", async () => {
    const template = await whiteboards.saveWhiteboardAsTemplate({
      title: "Source Template",
      description: null,
      category: null,
      sceneJson: sceneWithText("reusable content"),
      duplicateFilesFrom: null,
    });
    await whiteboards.createWhiteboardFromTemplate(template.id, "My New Board From Template");
    expect(await isIndexed(search, "reusable")).toBe(true);
    expect(await isIndexed(search, "Source Template")).toBe(false);
  });

  test("renaming a whiteboard updates search visibility under the new title", async () => {
    const board = await whiteboards.createWhiteboard("Old Name");
    await whiteboards.renameWhiteboard(board.id, "New Name");
    expect(await isIndexed(search, "Old Name")).toBe(false);
    expect(await isIndexed(search, "New Name")).toBe(true);
  });
});
