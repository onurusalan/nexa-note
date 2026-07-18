import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { RepositoryProvider } from "../../../app/RepositoryContext";
import { BlockNoteEditor } from "../BlockNoteEditor";
import { createStubRepository } from "../../../testing/stubRepository";
import { createStubAttachmentRepository } from "../../../testing/stubAttachmentRepository";
import { createAttachmentUri } from "../../../lib/attachmentUri";
import { AttachmentNotFoundError } from "../../../domain/errors";
import type { AttachmentRepository } from "../../../repositories/attachmentRepository";
import type { Attachment } from "../../../domain/attachment";
import type { NexaNoteEditor } from "../../../lib/blockNoteSchema";

vi.mock("@tauri-apps/api/path", () => ({
  appDataDir: vi.fn().mockResolvedValue("/mock/app-data"),
  join: vi.fn(async (...parts: string[]) => parts.join("/")),
}));

vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: vi.fn((path: string) => `asset://localhost/${path}`),
  invoke: vi.fn(),
}));

// `pdfjs-dist`'s canvas module touches browser-only globals (`DOMMatrix`)
// unconditionally at import time, which jsdom does not provide — see
// `src/lib/pdf/loadPdfjs.ts`'s doc comment. Every real PDF-rendering
// behavior is instead covered by Playwright (`e2e/fileAttachments.spec.ts`,
// a real WebKit engine); these component tests only exercise states that
// never need pdf.js to actually load (idle/missing/invalid-uri/card-shell),
// so `loadPdfjs` is mocked to a never-resolving loader — enough to prove
// nothing in those code paths crashes or accidentally renders
// viewer-only UI before a document loads.
vi.mock("../../../lib/pdf/loadPdfjs", () => ({
  loadPdfjs: () => new Promise(() => {}),
}));

import { invoke } from "@tauri-apps/api/core";

const PAGE_ID = "11111111-1111-4111-8111-111111111111";
const PDF_ATTACHMENT_ID = "b4f1c2d4-5678-4abc-9def-0123456789ab";
const FILE_ATTACHMENT_ID = "c5f1c2d4-5678-4abc-9def-0123456789ab";

function makePdfAttachment(overrides: Partial<Attachment> = {}): Attachment {
  return {
    id: PDF_ATTACHMENT_ID,
    pageId: PAGE_ID,
    kind: "pdf",
    originalName: "report.pdf",
    relativePath: "attachments/pdf/b4/f1/hash.pdf",
    mimeType: "application/pdf",
    sizeBytes: 4096,
    sha256: "b".repeat(64),
    width: null,
    height: null,
    pageCount: null,
    durationMs: null,
    audioCodec: null,
    sampleRateHz: null,
    channelCount: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    detachedAt: null,
    ...overrides,
  };
}

function makeFileAttachment(overrides: Partial<Attachment> = {}): Attachment {
  return {
    id: FILE_ATTACHMENT_ID,
    pageId: PAGE_ID,
    kind: "generic_file",
    originalName: "notes.txt",
    relativePath: "attachments/files/c5/f1/hash.txt",
    mimeType: "text/plain",
    sizeBytes: 128,
    sha256: "c".repeat(64),
    width: null,
    height: null,
    pageCount: null,
    durationMs: null,
    audioCodec: null,
    sampleRateHz: null,
    channelCount: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    detachedAt: null,
    ...overrides,
  };
}

function renderEditor(attachmentRepository: AttachmentRepository, editorReadyCb: (e: NexaNoteEditor) => void) {
  const pageRepository = createStubRepository();
  return render(
    <RepositoryProvider repository={pageRepository} attachmentRepository={attachmentRepository}>
      <BlockNoteEditor pageId={PAGE_ID} title="Test Page" initialBlocks={[]} onEditorReady={editorReadyCb} />
    </RepositoryProvider>,
  );
}

describe("PdfBlock", () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows a missing-PDF placeholder when the attachment is not found", async () => {
    const attachmentRepository = createStubAttachmentRepository({
      getAttachmentById: vi.fn().mockRejectedValue(new AttachmentNotFoundError(PDF_ATTACHMENT_ID)),
    });
    let editor: NexaNoteEditor | undefined;
    renderEditor(attachmentRepository, (e) => {
      editor = e;
    });
    await waitFor(() => expect(editor).toBeDefined());

    editor!.insertBlocks(
      [{ type: "pdf", props: { url: createAttachmentUri(PDF_ATTACHMENT_ID), name: "gone.pdf" } } as never],
      editor!.document[0]!.id,
      "after",
    );

    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(screen.getByText("PDF unavailable")).toBeInTheDocument();
    expect(screen.getByText("gone.pdf")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /replace/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /remove/i })).toBeInTheDocument();
  });

  it("shows the idle upload placeholder for a block with no url yet", async () => {
    const attachmentRepository = createStubAttachmentRepository();
    let editor: NexaNoteEditor | undefined;
    renderEditor(attachmentRepository, (e) => {
      editor = e;
    });
    await waitFor(() => expect(editor).toBeDefined());

    editor!.insertBlocks([{ type: "pdf", props: {} } as never], editor!.document[0]!.id, "after");

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /click to upload a pdf/i })).toBeInTheDocument(),
    );
  });

  it("treats a malformed stored url as invalid rather than attempting resolution", async () => {
    const getAttachmentById = vi.fn();
    const attachmentRepository = createStubAttachmentRepository({ getAttachmentById });
    let editor: NexaNoteEditor | undefined;
    renderEditor(attachmentRepository, (e) => {
      editor = e;
    });
    await waitFor(() => expect(editor).toBeDefined());

    editor!.insertBlocks(
      [{ type: "pdf", props: { url: "https://example.com/not-a-real-attachment.pdf", name: "x.pdf" } } as never],
      editor!.document[0]!.id,
      "after",
    );

    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(getAttachmentById).not.toHaveBeenCalled();
  });

  it("card mode is the default display mode for a newly inserted block", async () => {
    const attachmentRepository = createStubAttachmentRepository({
      getAttachmentById: vi.fn().mockResolvedValue(makePdfAttachment()),
    });
    let editor: NexaNoteEditor | undefined;
    renderEditor(attachmentRepository, (e) => {
      editor = e;
    });
    await waitFor(() => expect(editor).toBeDefined());

    editor!.insertBlocks(
      [{ type: "pdf", props: { url: createAttachmentUri(PDF_ATTACHMENT_ID), name: "report.pdf" } } as never],
      editor!.document[0]!.id,
      "after",
    );

    await waitFor(() => expect(screen.getByText("report.pdf")).toBeInTheDocument());
    // Embedded-viewer-only affordances must not appear before "Open" is clicked.
    expect(screen.queryByLabelText("Page number")).not.toBeInTheDocument();
  });
});

describe("GenericFileBlock", () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders a file card with metadata once the attachment resolves", async () => {
    const attachmentRepository = createStubAttachmentRepository({
      getAttachmentById: vi.fn().mockResolvedValue(makeFileAttachment()),
    });
    let editor: NexaNoteEditor | undefined;
    renderEditor(attachmentRepository, (e) => {
      editor = e;
    });
    await waitFor(() => expect(editor).toBeDefined());

    editor!.insertBlocks(
      [{ type: "genericFile", props: { url: createAttachmentUri(FILE_ATTACHMENT_ID), name: "notes.txt" } } as never],
      editor!.document[0]!.id,
      "after",
    );

    await waitFor(() => expect(screen.getByText("notes.txt")).toBeInTheDocument());
    expect(screen.getByText(/TXT/)).toBeInTheDocument();
    // Never shows the raw file contents, hash, or attachment id — only metadata.
    expect(screen.queryByText(FILE_ATTACHMENT_ID)).not.toBeInTheDocument();
    expect(screen.queryByText(/c{10,}/)).not.toBeInTheDocument();
  });

  it("shows a missing-file placeholder when the attachment is not found", async () => {
    const attachmentRepository = createStubAttachmentRepository({
      getAttachmentById: vi.fn().mockRejectedValue(new AttachmentNotFoundError(FILE_ATTACHMENT_ID)),
    });
    let editor: NexaNoteEditor | undefined;
    renderEditor(attachmentRepository, (e) => {
      editor = e;
    });
    await waitFor(() => expect(editor).toBeDefined());

    editor!.insertBlocks(
      [{ type: "genericFile", props: { url: createAttachmentUri(FILE_ATTACHMENT_ID), name: "gone.txt" } } as never],
      editor!.document[0]!.id,
      "after",
    );

    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(screen.getByText("File unavailable")).toBeInTheDocument();
    expect(screen.getByText("gone.txt")).toBeInTheDocument();
  });

  it("shows the idle upload placeholder for a block with no url yet", async () => {
    const attachmentRepository = createStubAttachmentRepository();
    let editor: NexaNoteEditor | undefined;
    renderEditor(attachmentRepository, (e) => {
      editor = e;
    });
    await waitFor(() => expect(editor).toBeDefined());

    editor!.insertBlocks(
      [{ type: "genericFile", props: {} } as never],
      editor!.document[0]!.id,
      "after",
    );

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /click to upload a file/i })).toBeInTheDocument(),
    );
  });

  it("editing the caption updates the block exactly once, on blur", async () => {
    const attachmentRepository = createStubAttachmentRepository({
      getAttachmentById: vi.fn().mockResolvedValue(makeFileAttachment()),
    });
    let editor: NexaNoteEditor | undefined;
    renderEditor(attachmentRepository, (e) => {
      editor = e;
    });
    await waitFor(() => expect(editor).toBeDefined());

    editor!.insertBlocks(
      [{ type: "genericFile", props: { url: createAttachmentUri(FILE_ATTACHMENT_ID), name: "notes.txt" } } as never],
      editor!.document[0]!.id,
      "after",
    );
    await waitFor(() => expect(screen.getByText("notes.txt")).toBeInTheDocument());

    const captionInput = screen.getByLabelText("File caption");
    captionInput.focus();
    (captionInput as HTMLInputElement).value = "Meeting notes";
    captionInput.blur();

    await waitFor(() => {
      const block = editor!.document.find((b) => b.type === "genericFile");
      expect((block?.props as { caption?: string } | undefined)?.caption).toBe("Meeting notes");
    });
  });
});
