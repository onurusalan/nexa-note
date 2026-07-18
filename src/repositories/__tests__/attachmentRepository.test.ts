import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDatabase, type TestDatabase } from "../../db/testing/createTestDatabase";
import { createPageRepository, type PageRepository } from "../pageRepository";
import { createAttachmentRepository, type AttachmentRepository } from "../attachmentRepository";
import { AttachmentNotFoundError, ValidationError } from "../../domain/errors";
import type { CreateAttachmentInput } from "../../domain/attachment";

function makeInput(pageId: string, overrides: Partial<CreateAttachmentInput> = {}): CreateAttachmentInput {
  return {
    pageId,
    kind: "image",
    originalName: "photo.png",
    relativePath: "attachments/images/ab/cd/abcd1234.png",
    mimeType: "image/png",
    sizeBytes: 1024,
    sha256: "a".repeat(64),
    width: 800,
    height: 600,
    pageCount: null,
    durationMs: null,
    audioCodec: null,
    sampleRateHz: null,
    channelCount: null,
    ...overrides,
  };
}

describe("attachmentRepository", () => {
  let db: TestDatabase;
  let pages: PageRepository;
  let attachments: AttachmentRepository;

  beforeEach(async () => {
    db = await createTestDatabase();
    pages = createPageRepository(db.driver);
    attachments = createAttachmentRepository(db.driver);
  });

  afterEach(async () => {
    await db.cleanup();
  });

  it("creates attachment metadata", async () => {
    const page = await pages.createPage({ title: "Doc" });
    const attachment = await attachments.createAttachment(makeInput(page.id));
    expect(attachment.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(attachment.pageId).toBe(page.id);
    expect(attachment.originalName).toBe("photo.png");
    expect(attachment.mimeType).toBe("image/png");
    expect(attachment.detachedAt).toBeNull();
  });

  it("gets an attachment by id", async () => {
    const page = await pages.createPage({ title: "Doc" });
    const created = await attachments.createAttachment(makeInput(page.id));
    const fetched = await attachments.getAttachmentById(created.id);
    expect(fetched).toEqual(created);
  });

  it("lists attachments for a page", async () => {
    const page = await pages.createPage({ title: "Doc" });
    await attachments.createAttachment(makeInput(page.id, { originalName: "a.png" }));
    await attachments.createAttachment(makeInput(page.id, { originalName: "b.png" }));
    const list = await attachments.listAttachmentsForPage(page.id);
    expect(list).toHaveLength(2);
    expect(list.map((a) => a.originalName)).toEqual(["a.png", "b.png"]);
  });

  it("returns AttachmentNotFoundError for a missing attachment", async () => {
    await expect(attachments.getAttachmentById("00000000-0000-4000-8000-000000000000")).rejects.toThrow(
      AttachmentNotFoundError,
    );
  });

  it("keeps attachments accessible for a page that has been trashed and restored", async () => {
    const page = await pages.createPage({ title: "Doc" });
    const created = await attachments.createAttachment(makeInput(page.id));

    await pages.movePageToTrash(page.id);
    const stillThere = await attachments.getAttachmentById(created.id);
    expect(stillThere.id).toBe(created.id);

    await pages.restorePage(page.id);
    const afterRestore = await attachments.getAttachmentById(created.id);
    expect(afterRestore.id).toBe(created.id);
  });

  it("allows different pages to reference the same physical relative path (deduplication)", async () => {
    const pageA = await pages.createPage({ title: "A" });
    const pageB = await pages.createPage({ title: "B" });
    const sharedPath = "attachments/images/aa/bb/shared-hash.png";

    const attachmentA = await attachments.createAttachment(
      makeInput(pageA.id, { relativePath: sharedPath, originalName: "from-a.png" }),
    );
    const attachmentB = await attachments.createAttachment(
      makeInput(pageB.id, { relativePath: sharedPath, originalName: "from-b.png" }),
    );

    expect(attachmentA.id).not.toBe(attachmentB.id);
    expect(attachmentA.relativePath).toBe(attachmentB.relativePath);
  });

  it("stores only a relative path, never an absolute one", async () => {
    const page = await pages.createPage({ title: "Doc" });
    const created = await attachments.createAttachment(makeInput(page.id));
    expect(created.relativePath.startsWith("/")).toBe(false);
    expect(created.relativePath).not.toContain("/Users/");
  });

  it("rejects an absolute path", async () => {
    const page = await pages.createPage({ title: "Doc" });
    await expect(
      attachments.createAttachment(
        makeInput(page.id, { relativePath: "/Users/someone/secret.png" }),
      ),
    ).rejects.toThrow(ValidationError);
  });

  it("rejects a path traversal attempt", async () => {
    const page = await pages.createPage({ title: "Doc" });
    await expect(
      attachments.createAttachment(
        makeInput(page.id, { relativePath: "attachments/images/../../../etc/passwd" }),
      ),
    ).rejects.toThrow(ValidationError);
  });

  it("creates a PDF attachment with nullable width/height and a page_count", async () => {
    const page = await pages.createPage({ title: "Doc" });
    const attachment = await attachments.createAttachment(
      makeInput(page.id, {
        kind: "pdf",
        originalName: "report.pdf",
        relativePath: "attachments/pdf/aa/bb/hash.pdf",
        mimeType: "application/pdf",
        width: null,
        height: null,
        pageCount: 5,
        durationMs: null,
        audioCodec: null,
        sampleRateHz: null,
        channelCount: null,
      }),
    );
    expect(attachment.kind).toBe("pdf");
    expect(attachment.width).toBeNull();
    expect(attachment.height).toBeNull();
    expect(attachment.pageCount).toBe(5);
  });

  it("creates a generic_file attachment with nullable width/height/page_count", async () => {
    const page = await pages.createPage({ title: "Doc" });
    const attachment = await attachments.createAttachment(
      makeInput(page.id, {
        kind: "generic_file",
        originalName: "notes.txt",
        relativePath: "attachments/files/aa/bb/hash.txt",
        mimeType: "text/plain",
        width: null,
        height: null,
        pageCount: null,
        durationMs: null,
        audioCodec: null,
        sampleRateHz: null,
        channelCount: null,
      }),
    );
    expect(attachment.kind).toBe("generic_file");
    expect(attachment.pageCount).toBeNull();
  });

  it("creates an audio attachment with duration/codec/sample-rate/channel metadata", async () => {
    const page = await pages.createPage({ title: "Doc" });
    const attachment = await attachments.createAttachment(
      makeInput(page.id, {
        kind: "audio",
        originalName: "note.wav",
        relativePath: "attachments/audio/aa/bb/hash.wav",
        mimeType: "audio/wav",
        width: null,
        height: null,
        pageCount: null,
        durationMs: 4200,
        audioCodec: "pcm",
        sampleRateHz: 44_100,
        channelCount: 1,
      }),
    );
    expect(attachment.kind).toBe("audio");
    expect(attachment.width).toBeNull();
    expect(attachment.durationMs).toBe(4200);
    expect(attachment.audioCodec).toBe("pcm");
    expect(attachment.sampleRateHz).toBe(44_100);
    expect(attachment.channelCount).toBe(1);
  });

  it("creates an M4A audio attachment with null metadata (duration/codec unknown for this container)", async () => {
    const page = await pages.createPage({ title: "Doc" });
    const attachment = await attachments.createAttachment(
      makeInput(page.id, {
        kind: "audio",
        originalName: "voice.m4a",
        relativePath: "attachments/audio/cc/dd/hash.m4a",
        mimeType: "audio/mp4",
        width: null,
        height: null,
        pageCount: null,
        durationMs: null,
        audioCodec: null,
        sampleRateHz: null,
        channelCount: null,
      }),
    );
    expect(attachment.kind).toBe("audio");
    expect(attachment.durationMs).toBeNull();
  });

  it("survives repository reinitialization against the same database file", async () => {
    const page = await pages.createPage({ title: "Doc" });
    const created = await attachments.createAttachment(makeInput(page.id));

    const attachmentsAgain = createAttachmentRepository(db.driver);
    const fetched = await attachmentsAgain.getAttachmentById(created.id);
    expect(fetched.id).toBe(created.id);
  });
});
