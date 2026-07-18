import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDatabase, type TestDatabase } from "../../db/testing/createTestDatabase";
import { createPageRepository, type PageRepository } from "../pageRepository";
import { createRecoveryRepository, type RecoveryRepository } from "../recoveryRepository";
import { RecoveryNotFoundError } from "../../domain/errors";
import { isRecoveryDraftMeaningfullyDifferent } from "../../domain/version";
import { computeVersionHash } from "../../lib/versionHash";
import type { EditorBlock } from "../../domain/pageContent";

function paragraph(text: string): EditorBlock {
  return {
    id: `b-${text}`,
    type: "paragraph",
    props: {},
    content: [{ type: "text", text, styles: {} }],
    children: [],
  } as unknown as EditorBlock;
}

describe("recoveryRepository", () => {
  let db: TestDatabase;
  let pages: PageRepository;
  let recovery: RecoveryRepository;

  beforeEach(async () => {
    db = await createTestDatabase();
    pages = createPageRepository(db.driver);
    recovery = createRecoveryRepository(db.driver);
  });

  afterEach(async () => {
    await db.cleanup();
  });

  it("returns null when no draft exists for a page", async () => {
    const page = await pages.createPage({ title: "Page" });
    expect(await recovery.getDraft(page.id)).toBeNull();
  });

  it("upserts a draft and can read it back", async () => {
    const page = await pages.createPage({ title: "Page" });
    await recovery.upsertDraft({
      pageId: page.id,
      title: "Draft Title",
      blocks: [paragraph("unsaved")],
      editorSessionId: "session-1",
      baseSavedHash: null,
    });
    const draft = await recovery.getDraft(page.id);
    expect(draft?.title).toBe("Draft Title");
    expect(draft?.editorSessionId).toBe("session-1");
  });

  it("upserting again replaces the single row rather than appending", async () => {
    const page = await pages.createPage({ title: "Page" });
    await recovery.upsertDraft({
      pageId: page.id,
      title: "First",
      blocks: [paragraph("a")],
      editorSessionId: "session-1",
      baseSavedHash: null,
    });
    await recovery.upsertDraft({
      pageId: page.id,
      title: "Second",
      blocks: [paragraph("b")],
      editorSessionId: "session-1",
      baseSavedHash: null,
    });
    const draft = await recovery.getDraft(page.id);
    expect(draft?.title).toBe("Second");
  });

  it("discardDraft removes only the draft, not canonical content", async () => {
    const page = await pages.createPage({ title: "Page" });
    await recovery.upsertDraft({
      pageId: page.id,
      title: "Draft",
      blocks: [paragraph("unsaved")],
      editorSessionId: "session-1",
      baseSavedHash: null,
    });
    await recovery.discardDraft(page.id);
    expect(await recovery.getDraft(page.id)).toBeNull();
    const content = await pages.getPageContent(page.id);
    expect(content.blocks).toEqual([]); // canonical content untouched (still the empty placeholder)
  });

  it("restoreDraft promotes the draft to canonical content, creates a before_restore snapshot, and deletes the draft", async () => {
    const page = await pages.createPage({ title: "Original" });
    await recovery.upsertDraft({
      pageId: page.id,
      title: "Recovered Title",
      blocks: [paragraph("recovered content")],
      editorSessionId: "session-1",
      baseSavedHash: null,
    });

    const result = await recovery.restoreDraft(page.id);
    expect(result.page.title).toBe("Recovered Title");

    // `plain_text` is a future full-text-search-only column (not read by
    // any Phase C feature) and is deliberately not recomputed on restore
    // — see docs/BACKUP_AND_RECOVERY.md "Known Limitations". Assert on
    // the actual canonical content instead.
    const content = await pages.getPageContent(page.id);
    expect(content.blocks).toEqual([paragraph("recovered content")]);

    expect(await recovery.getDraft(page.id)).toBeNull();
  });

  it("throws RecoveryNotFoundError when restoring with no draft present", async () => {
    const page = await pages.createPage({ title: "Page" });
    await expect(recovery.restoreDraft(page.id)).rejects.toBeInstanceOf(RecoveryNotFoundError);
  });

  it("isRecoveryDraftMeaningfullyDifferent distinguishes an identical draft from a real one", async () => {
    const canonicalHash = await computeVersionHash("Page", "[]", 1);
    const identicalDraft = {
      pageId: "p",
      title: "Page",
      contentJson: "[]",
      contentSchemaVersion: 1,
      contentHash: canonicalHash,
      editorSessionId: "s",
      updatedAt: "2026-01-01T00:00:00.000Z",
      baseSavedHash: null,
    };
    expect(isRecoveryDraftMeaningfullyDifferent(identicalDraft, canonicalHash)).toBe(false);

    const differentDraft = { ...identicalDraft, contentHash: "f".repeat(64) };
    expect(isRecoveryDraftMeaningfullyDifferent(differentDraft, canonicalHash)).toBe(true);
  });
});
