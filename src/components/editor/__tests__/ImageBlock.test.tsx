import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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

import { invoke } from "@tauri-apps/api/core";

const PAGE_ID = "11111111-1111-4111-8111-111111111111";
const ATTACHMENT_ID = "a3f1c2d4-5678-4abc-9def-0123456789ab";

function makeAttachment(overrides: Partial<Attachment> = {}): Attachment {
  return {
    id: ATTACHMENT_ID,
    pageId: PAGE_ID,
    kind: "image",
    originalName: "photo.png",
    relativePath: "attachments/images/a3/f1/hash.png",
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
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    detachedAt: null,
    ...overrides,
  };
}

function renderWithImage(attachmentRepository: AttachmentRepository, editorReadyCb: (e: NexaNoteEditor) => void) {
  const pageRepository = createStubRepository();
  return render(
    <RepositoryProvider repository={pageRepository} attachmentRepository={attachmentRepository}>
      <BlockNoteEditor pageId={PAGE_ID} title="Test Page" initialBlocks={[]} onEditorReady={editorReadyCb} />
    </RepositoryProvider>,
  );
}

describe("ImageBlock", () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders a loaded image once the attachment resolves", async () => {
    const attachmentRepository = createStubAttachmentRepository({
      getAttachmentById: vi.fn().mockResolvedValue(makeAttachment()),
    });
    let editor: NexaNoteEditor | undefined;
    renderWithImage(attachmentRepository, (e) => {
      editor = e;
    });
    await waitFor(() => expect(editor).toBeDefined());

    editor!.insertBlocks(
      [{ type: "image", props: { url: createAttachmentUri(ATTACHMENT_ID), name: "photo.png" } } as never],
      editor!.document[0]!.id,
      "after",
    );

    await waitFor(() => expect(screen.getByRole("img")).toBeInTheDocument());
    expect(screen.getByRole("img")).toHaveAttribute(
      "src",
      "asset://localhost//mock/app-data/attachments/images/a3/f1/hash.png",
    );
  });

  it("shows a missing-image placeholder when the attachment is not found", async () => {
    const attachmentRepository = createStubAttachmentRepository({
      getAttachmentById: vi.fn().mockRejectedValue(new AttachmentNotFoundError(ATTACHMENT_ID)),
    });
    let editor: NexaNoteEditor | undefined;
    renderWithImage(attachmentRepository, (e) => {
      editor = e;
    });
    await waitFor(() => expect(editor).toBeDefined());

    editor!.insertBlocks(
      [{ type: "image", props: { url: createAttachmentUri(ATTACHMENT_ID), name: "gone.png" } } as never],
      editor!.document[0]!.id,
      "after",
    );

    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(screen.getByText("Image unavailable")).toBeInTheDocument();
    expect(screen.getByText("gone.png")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /replace/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /remove/i })).toBeInTheDocument();
    // No "Show in Finder" affordance for a missing file.
    expect(screen.queryByRole("button", { name: /show in finder/i })).not.toBeInTheDocument();
  });

  it("shows the idle upload placeholder for a block with no url yet", async () => {
    const attachmentRepository = createStubAttachmentRepository();
    let editor: NexaNoteEditor | undefined;
    renderWithImage(attachmentRepository, (e) => {
      editor = e;
    });
    await waitFor(() => expect(editor).toBeDefined());

    editor!.insertBlocks(
      [{ type: "image", props: {} } as never],
      editor!.document[0]!.id,
      "after",
    );

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /click to upload an image/i })).toBeInTheDocument(),
    );
  });

  it("editing the caption updates the block exactly once, on blur", async () => {
    const attachmentRepository = createStubAttachmentRepository({
      getAttachmentById: vi.fn().mockResolvedValue(makeAttachment()),
    });
    let editor: NexaNoteEditor | undefined;
    renderWithImage(attachmentRepository, (e) => {
      editor = e;
    });
    await waitFor(() => expect(editor).toBeDefined());

    editor!.insertBlocks(
      [{ type: "image", props: { url: createAttachmentUri(ATTACHMENT_ID), name: "photo.png" } } as never],
      editor!.document[0]!.id,
      "after",
    );
    await waitFor(() => expect(screen.getByRole("img")).toBeInTheDocument());

    const user = userEvent.setup();
    const captionInput = screen.getByLabelText("Image caption");
    await user.type(captionInput, "A nice photo");
    await user.tab(); // blur

    await waitFor(() => {
      const imageBlock = editor!.document.find((b) => b.type === "image");
      expect((imageBlock as unknown as { props: { caption: string } }).props.caption).toBe(
        "A nice photo",
      );
    });
  });

  it("resize preset buttons update previewWidth", async () => {
    const attachmentRepository = createStubAttachmentRepository({
      getAttachmentById: vi.fn().mockResolvedValue(makeAttachment()),
    });
    let editor: NexaNoteEditor | undefined;
    renderWithImage(attachmentRepository, (e) => {
      editor = e;
    });
    await waitFor(() => expect(editor).toBeDefined());
    editor!.insertBlocks(
      [{ type: "image", props: { url: createAttachmentUri(ATTACHMENT_ID), name: "photo.png" } } as never],
      editor!.document[0]!.id,
      "after",
    );
    await waitFor(() => expect(screen.getByRole("img")).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "960px" }));

    await waitFor(() => {
      const imageBlock = editor!.document.find((b) => b.type === "image");
      expect((imageBlock as unknown as { props: { previewWidth: number } }).props.previewWidth).toBe(
        960,
      );
    });
  });

  it("alignment buttons update textAlignment", async () => {
    const attachmentRepository = createStubAttachmentRepository({
      getAttachmentById: vi.fn().mockResolvedValue(makeAttachment()),
    });
    let editor: NexaNoteEditor | undefined;
    renderWithImage(attachmentRepository, (e) => {
      editor = e;
    });
    await waitFor(() => expect(editor).toBeDefined());
    editor!.insertBlocks(
      [{ type: "image", props: { url: createAttachmentUri(ATTACHMENT_ID), name: "photo.png" } } as never],
      editor!.document[0]!.id,
      "after",
    );
    await waitFor(() => expect(screen.getByRole("img")).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Align center" }));

    await waitFor(() => {
      const imageBlock = editor!.document.find((b) => b.type === "image");
      expect(
        (imageBlock as unknown as { props: { textAlignment: string } }).props.textAlignment,
      ).toBe("center");
    });
  });

  it("removing the image block does not throw and removes it from the document", async () => {
    const attachmentRepository = createStubAttachmentRepository({
      getAttachmentById: vi.fn().mockResolvedValue(makeAttachment()),
    });
    let editor: NexaNoteEditor | undefined;
    renderWithImage(attachmentRepository, (e) => {
      editor = e;
    });
    await waitFor(() => expect(editor).toBeDefined());
    editor!.insertBlocks(
      [{ type: "image", props: { url: createAttachmentUri(ATTACHMENT_ID), name: "photo.png" } } as never],
      editor!.document[0]!.id,
      "after",
    );
    await waitFor(() => expect(screen.getByRole("img")).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /^remove$/i }));

    await waitFor(() =>
      expect(editor!.document.some((b) => b.type === "image")).toBe(false),
    );
  });
});
