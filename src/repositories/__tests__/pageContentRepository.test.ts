import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDatabase, type TestDatabase } from "../../db/testing/createTestDatabase";
import { createPageRepository, type PageRepository } from "../pageRepository";
import {
  ContentNotFoundError,
  InvalidContentError,
  PageNotFoundError,
  PageTrashedError,
  UnsupportedSchemaVersionError,
  ValidationError,
} from "../../domain/errors";
import { PAGE_CONTENT_SCHEMA_VERSION } from "../../domain/page";
import type { EditorBlock } from "../../domain/pageContent";

function paragraph(value: string, id = "p1"): EditorBlock {
  return {
    id,
    type: "paragraph",
    props: { textColor: "default", backgroundColor: "default", textAlignment: "left" },
    content: [{ type: "text", text: value, styles: {} }],
    children: [],
  } as unknown as EditorBlock;
}

function toggleListItem(value: string, id = "tg1"): EditorBlock {
  return {
    id,
    type: "toggleListItem",
    props: { textColor: "default", backgroundColor: "default", textAlignment: "left" },
    content: [{ type: "text", text: value, styles: {} }],
    children: [],
  } as unknown as EditorBlock;
}

describe("pageRepository: content operations", () => {
  let db: TestDatabase;
  let repo: PageRepository;

  beforeEach(async () => {
    db = await createTestDatabase();
    repo = createPageRepository(db.driver);
  });

  afterEach(async () => {
    await db.cleanup();
  });

  it("loads the initial empty content for a freshly created page", async () => {
    const page = await repo.createPage({ title: "New page" });
    const content = await repo.getPageContent(page.id);
    expect(content.blocks).toEqual([]);
    expect(content.plainText).toBe("");
    expect(content.schemaVersion).toBe(PAGE_CONTENT_SCHEMA_VERSION);
  });

  it("saves valid BlockNote content and reloads it unchanged", async () => {
    const page = await repo.createPage({ title: "Doc" });
    const blocks = [paragraph("Hello world")];
    await repo.savePageContent({ pageId: page.id, blocks });

    const reloaded = await repo.getPageContent(page.id);
    expect(reloaded.blocks).toEqual(blocks);
  });

  it("updates content_json on save", async () => {
    const page = await repo.createPage({ title: "Doc" });
    await repo.savePageContent({ pageId: page.id, blocks: [paragraph("First")] });
    await repo.savePageContent({ pageId: page.id, blocks: [paragraph("Second")] });

    const reloaded = await repo.getPageContent(page.id);
    expect(reloaded.blocks).toEqual([paragraph("Second")]);
  });

  it("updates plain_text on save, derived from blocks", async () => {
    const page = await repo.createPage({ title: "Doc" });
    await repo.savePageContent({ pageId: page.id, blocks: [paragraph("Some readable text")] });

    const reloaded = await repo.getPageContent(page.id);
    expect(reloaded.plainText).toBe("Some readable text");
  });

  it("updates page_contents.updated_at on save", async () => {
    const page = await repo.createPage({ title: "Doc" });
    const before = await repo.getPageContent(page.id);
    await new Promise((resolve) => setTimeout(resolve, 10));
    await repo.savePageContent({ pageId: page.id, blocks: [paragraph("Updated")] });
    const after = await repo.getPageContent(page.id);
    expect(new Date(after.updatedAt).getTime()).toBeGreaterThan(
      new Date(before.updatedAt).getTime(),
    );
  });

  it("bumps the page's own updated_at when body content changes", async () => {
    const page = await repo.createPage({ title: "Doc" });
    await new Promise((resolve) => setTimeout(resolve, 10));
    const result = await repo.savePageContent({ pageId: page.id, blocks: [paragraph("Body")] });
    const reloadedPage = await repo.getPageById(page.id);
    expect(reloadedPage.updatedAt).toBe(result.updatedAt);
    expect(new Date(reloadedPage.updatedAt).getTime()).toBeGreaterThan(
      new Date(page.updatedAt).getTime(),
    );
  });

  it("does not change the page title when saving content", async () => {
    const page = await repo.createPage({ title: "Original Title" });
    await repo.savePageContent({ pageId: page.id, blocks: [paragraph("Body")] });
    const reloadedPage = await repo.getPageById(page.id);
    expect(reloadedPage.title).toBe("Original Title");
  });

  it("does not create a duplicate page_contents row on repeated saves", async () => {
    const page = await repo.createPage({ title: "Doc" });
    await repo.savePageContent({ pageId: page.id, blocks: [paragraph("A")] });
    await repo.savePageContent({ pageId: page.id, blocks: [paragraph("B")] });

    const rows = await db.driver.select<{ count: number }>(
      "SELECT COUNT(*) as count FROM page_contents WHERE page_id = ?",
      [page.id],
    );
    expect(rows[0]?.count).toBe(1);
  });

  it("rejects getPageContent for a missing page", async () => {
    await expect(repo.getPageContent("00000000-0000-0000-0000-000000000000")).rejects.toThrow(
      PageNotFoundError,
    );
  });

  it("rejects savePageContent for a missing page", async () => {
    await expect(
      repo.savePageContent({
        pageId: "00000000-0000-0000-0000-000000000000",
        blocks: [paragraph("x")],
      }),
    ).rejects.toThrow(PageNotFoundError);
  });

  it("rejects savePageContent for an invalid page id", async () => {
    await expect(
      repo.savePageContent({ pageId: "not-a-uuid", blocks: [paragraph("x")] }),
    ).rejects.toThrow(ValidationError);
  });

  it("rejects editing a trashed page's content", async () => {
    const page = await repo.createPage({ title: "Doc" });
    await repo.movePageToTrash(page.id);
    await expect(
      repo.savePageContent({ pageId: page.id, blocks: [paragraph("x")] }),
    ).rejects.toThrow(PageTrashedError);
  });

  it("reports existing corrupt stored JSON safely on load", async () => {
    const page = await repo.createPage({ title: "Doc" });
    await db.driver.execute("UPDATE page_contents SET content_json = ? WHERE page_id = ?", [
      "{not valid json",
      page.id,
    ]);
    await expect(repo.getPageContent(page.id)).rejects.toThrow(InvalidContentError);
  });

  it("does not overwrite corrupt stored content while loading it", async () => {
    const page = await repo.createPage({ title: "Doc" });
    await db.driver.execute("UPDATE page_contents SET content_json = ? WHERE page_id = ?", [
      "{not valid json",
      page.id,
    ]);
    await expect(repo.getPageContent(page.id)).rejects.toThrow(InvalidContentError);

    const rows = await db.driver.select<{ content_json: string }>(
      "SELECT content_json FROM page_contents WHERE page_id = ?",
      [page.id],
    );
    expect(rows[0]?.content_json).toBe("{not valid json");
  });

  it("rejects a stored schema version newer than this app supports", async () => {
    const page = await repo.createPage({ title: "Doc" });
    await db.driver.execute("UPDATE page_contents SET schema_version = ? WHERE page_id = ?", [
      PAGE_CONTENT_SCHEMA_VERSION + 1,
      page.id,
    ]);
    await expect(repo.getPageContent(page.id)).rejects.toThrow(UnsupportedSchemaVersionError);
  });

  it("reports content not found if the page_contents row is unexpectedly missing", async () => {
    const page = await repo.createPage({ title: "Doc" });
    await db.driver.execute("DELETE FROM page_contents WHERE page_id = ?", [page.id]);
    await expect(repo.getPageContent(page.id)).rejects.toThrow(ContentNotFoundError);
  });

  it("survives repository reinitialization against the same database file", async () => {
    const page = await repo.createPage({ title: "Doc" });
    await repo.savePageContent({ pageId: page.id, blocks: [paragraph("Persisted")] });

    const repoAgain = createPageRepository(db.driver);
    const reloaded = await repoAgain.getPageContent(page.id);
    expect(reloaded.blocks).toEqual([paragraph("Persisted")]);
  });

  it("saves and reloads a toggle list item block", async () => {
    const page = await repo.createPage({ title: "Doc" });
    await repo.savePageContent({ pageId: page.id, blocks: [toggleListItem("Details")] });

    const reloaded = await repo.getPageContent(page.id);
    expect(reloaded.blocks).toEqual([toggleListItem("Details")]);
    expect(reloaded.plainText).toBe("Details");
  });
});
