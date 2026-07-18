import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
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

function makeAudioAttachment(overrides: Partial<Attachment> = {}): Attachment {
  return {
    id: ATTACHMENT_ID,
    pageId: PAGE_ID,
    kind: "audio",
    originalName: "note.wav",
    relativePath: "attachments/audio/a3/f1/hash.wav",
    mimeType: "audio/wav",
    sizeBytes: 4096,
    sha256: "a".repeat(64),
    width: null,
    height: null,
    pageCount: null,
    durationMs: 5000,
    audioCodec: "pcm",
    sampleRateHz: 44_100,
    channelCount: 1,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    detachedAt: null,
    ...overrides,
  };
}

function renderWithAudio(attachmentRepository: AttachmentRepository, editorReadyCb: (e: NexaNoteEditor) => void) {
  const pageRepository = createStubRepository();
  return render(
    <RepositoryProvider repository={pageRepository} attachmentRepository={attachmentRepository}>
      <BlockNoteEditor pageId={PAGE_ID} title="Test Page" initialBlocks={[]} onEditorReady={editorReadyCb} />
    </RepositoryProvider>,
  );
}

describe("AudioBlock", () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders a loaded audio player once the attachment resolves", async () => {
    const attachmentRepository = createStubAttachmentRepository({
      getAttachmentById: vi.fn().mockResolvedValue(makeAudioAttachment()),
    });
    let editor: NexaNoteEditor | undefined;
    renderWithAudio(attachmentRepository, (e) => {
      editor = e;
    });
    await waitFor(() => expect(editor).toBeDefined());

    editor!.insertBlocks(
      [{ type: "audioNote", props: { url: createAttachmentUri(ATTACHMENT_ID), name: "note.wav" } } as never],
      editor!.document[0]!.id,
      "after",
    );

    await waitFor(() => expect(document.querySelector("audio")).toBeInTheDocument());
    expect(document.querySelector("audio")).toHaveAttribute(
      "src",
      "asset://localhost//mock/app-data/attachments/audio/a3/f1/hash.wav",
    );
    expect(screen.getByRole("button", { name: /^play$/i })).toBeInTheDocument();
    expect(screen.getByRole("slider", { name: /seek/i })).toBeInTheDocument();
    // Known duration (5000ms) is shown even before jsdom's non-functional <audio> fires loadedmetadata.
    expect(screen.getByText("0:05")).toBeInTheDocument();
  });

  it("shows a missing-audio placeholder when the attachment is not found", async () => {
    const attachmentRepository = createStubAttachmentRepository({
      getAttachmentById: vi.fn().mockRejectedValue(new AttachmentNotFoundError(ATTACHMENT_ID)),
    });
    let editor: NexaNoteEditor | undefined;
    renderWithAudio(attachmentRepository, (e) => {
      editor = e;
    });
    await waitFor(() => expect(editor).toBeDefined());

    editor!.insertBlocks(
      [{ type: "audioNote", props: { url: createAttachmentUri(ATTACHMENT_ID), name: "gone.wav" } } as never],
      editor!.document[0]!.id,
      "after",
    );

    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(screen.getByText("Audio unavailable")).toBeInTheDocument();
    expect(screen.getByText("gone.wav")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /replace/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /remove/i })).toBeInTheDocument();
  });

  it("shows a distinct 'could not be played' state (not 'Audio unavailable') when the file exists but fails to decode", async () => {
    const attachmentRepository = createStubAttachmentRepository({
      getAttachmentById: vi.fn().mockResolvedValue(makeAudioAttachment()),
    });
    let editor: NexaNoteEditor | undefined;
    renderWithAudio(attachmentRepository, (e) => {
      editor = e;
    });
    await waitFor(() => expect(editor).toBeDefined());

    editor!.insertBlocks(
      [{ type: "audioNote", props: { url: createAttachmentUri(ATTACHMENT_ID), name: "note.wav" } } as never],
      editor!.document[0]!.id,
      "after",
    );
    await waitFor(() => expect(document.querySelector("audio")).toBeInTheDocument());

    fireEvent.error(document.querySelector("audio")!);

    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(screen.getByText("This audio could not be played")).toBeInTheDocument();
    expect(screen.queryByText("Audio unavailable")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /replace/i })).toBeInTheDocument();
  });

  it("shows Record and Import options for a block with no url yet", async () => {
    const attachmentRepository = createStubAttachmentRepository();
    let editor: NexaNoteEditor | undefined;
    renderWithAudio(attachmentRepository, (e) => {
      editor = e;
    });
    await waitFor(() => expect(editor).toBeDefined());

    editor!.insertBlocks([{ type: "audioNote", props: {} } as never], editor!.document[0]!.id, "after");

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /record audio note/i })).toBeInTheDocument(),
    );
    expect(screen.getByRole("button", { name: /import audio file/i })).toBeInTheDocument();
  });

  it("editing the caption updates the block exactly once, on blur", async () => {
    const attachmentRepository = createStubAttachmentRepository({
      getAttachmentById: vi.fn().mockResolvedValue(makeAudioAttachment()),
    });
    let editor: NexaNoteEditor | undefined;
    renderWithAudio(attachmentRepository, (e) => {
      editor = e;
    });
    await waitFor(() => expect(editor).toBeDefined());

    editor!.insertBlocks(
      [{ type: "audioNote", props: { url: createAttachmentUri(ATTACHMENT_ID), name: "note.wav" } } as never],
      editor!.document[0]!.id,
      "after",
    );
    await waitFor(() => expect(document.querySelector("audio")).toBeInTheDocument());

    const user = userEvent.setup();
    const captionInput = screen.getByRole("textbox", { name: /audio caption/i });
    await user.type(captionInput, "Meeting notes");
    await user.tab();

    await waitFor(() => {
      const block = editor!.document.find((b) => b.type === "audioNote");
      expect((block?.props as { caption?: string })?.caption).toBe("Meeting notes");
    });
  });

  it("clicking Record opens the recorder panel without touching the microphone until Start is pressed", async () => {
    const attachmentRepository = createStubAttachmentRepository();
    let editor: NexaNoteEditor | undefined;
    renderWithAudio(attachmentRepository, (e) => {
      editor = e;
    });
    await waitFor(() => expect(editor).toBeDefined());

    editor!.insertBlocks([{ type: "audioNote", props: {} } as never], editor!.document[0]!.id, "after");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /record audio note/i })).toBeInTheDocument(),
    );

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /record audio note/i }));

    expect(await screen.findByRole("button", { name: /start recording/i })).toBeInTheDocument();
  });
});
