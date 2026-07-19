import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RepositoryProvider } from "../../../app/RepositoryContext";
import { BlockNoteEditor } from "../BlockNoteEditor";
import { createStubRepository } from "../../../testing/stubRepository";
import { createStubAttachmentRepository } from "../../../testing/stubAttachmentRepository";
import { createStubTranscriptRepository } from "../../../testing/stubTranscriptRepository";
import { createAttachmentUri } from "../../../lib/attachmentUri";
import {
  AttachmentNotFoundError,
  TranscriptionCancelledError,
  TranscriptUserEditedConflictError,
} from "../../../domain/errors";
import type { AttachmentRepository } from "../../../repositories/attachmentRepository";
import type { TranscriptRepository } from "../../../repositories/transcriptRepository";
import type { Attachment } from "../../../domain/attachment";
import type { Transcript } from "../../../domain/transcript";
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

function renderWithAudio(
  attachmentRepository: AttachmentRepository,
  editorReadyCb: (e: NexaNoteEditor) => void,
  transcriptRepository?: TranscriptRepository,
) {
  const pageRepository = createStubRepository();
  return render(
    <RepositoryProvider
      repository={pageRepository}
      attachmentRepository={attachmentRepository}
      transcriptRepository={transcriptRepository}
    >
      <BlockNoteEditor pageId={PAGE_ID} title="Test Page" initialBlocks={[]} onEditorReady={editorReadyCb} />
    </RepositoryProvider>,
  );
}

function makeTranscript(overrides: Partial<Transcript> = {}): Transcript {
  return {
    id: "t1",
    attachmentId: ATTACHMENT_ID,
    pageId: PAGE_ID,
    languageCode: "en-US",
    text: "This is the transcribed text.",
    status: "ready",
    source: "imported_audio",
    engine: "apple_speech_on_device",
    isUserEdited: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    completedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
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

  it("transcribing shows a review panel, and Insert below adds a paragraph block with the transcript text", async () => {
    const attachmentRepository = createStubAttachmentRepository({
      getAttachmentById: vi.fn().mockResolvedValue(makeAudioAttachment()),
    });
    const transcriptRepository = createStubTranscriptRepository({
      getTranscriptForAttachment: vi.fn().mockResolvedValue(null),
      checkSpeechSupport: vi.fn().mockResolvedValue({
        languageCode: "en-US",
        supported: true,
        authStatus: "authorized",
      }),
      transcribeAudioAttachment: vi.fn().mockResolvedValue(makeTranscript()),
    });
    let editor: NexaNoteEditor | undefined;
    renderWithAudio(
      attachmentRepository,
      (e) => {
        editor = e;
      },
      transcriptRepository,
    );
    await waitFor(() => expect(editor).toBeDefined());

    editor!.insertBlocks(
      [{ type: "audioNote", props: { url: createAttachmentUri(ATTACHMENT_ID), name: "note.wav" } } as never],
      editor!.document[0]!.id,
      "after",
    );
    await waitFor(() => expect(document.querySelector("audio")).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /toggle transcription panel/i }));
    await waitFor(() => expect(screen.getByRole("button", { name: /^transcribe audio$/i })).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: /^transcribe audio$/i }));

    await waitFor(() => expect(screen.getByRole("group", { name: /transcript review/i })).toBeInTheDocument());
    expect(screen.getByDisplayValue("This is the transcribed text.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /insert below/i }));

    await waitFor(() => {
      const paragraph = editor!.document.find(
        (b) => b.type === "paragraph" && JSON.stringify(b.content).includes("This is the transcribed text."),
      );
      expect(paragraph).toBeDefined();
    });
  });

  it("shows an unsupported message when no on-device recognizer exists for the language", async () => {
    const attachmentRepository = createStubAttachmentRepository({
      getAttachmentById: vi.fn().mockResolvedValue(makeAudioAttachment()),
    });
    const transcriptRepository = createStubTranscriptRepository({
      getTranscriptForAttachment: vi.fn().mockResolvedValue(null),
      checkSpeechSupport: vi.fn().mockResolvedValue({
        languageCode: "en-US",
        supported: false,
        authStatus: "not_determined",
      }),
    });
    let editor: NexaNoteEditor | undefined;
    renderWithAudio(
      attachmentRepository,
      (e) => {
        editor = e;
      },
      transcriptRepository,
    );
    await waitFor(() => expect(editor).toBeDefined());

    editor!.insertBlocks(
      [{ type: "audioNote", props: { url: createAttachmentUri(ATTACHMENT_ID), name: "note.wav" } } as never],
      editor!.document[0]!.id,
      "after",
    );
    await waitFor(() => expect(document.querySelector("audio")).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /toggle transcription panel/i }));

    await waitFor(() =>
      expect(screen.getByText(/on-device speech recognition isn't available/i)).toBeInTheDocument(),
    );
  });

  it("offers Replace/Keep when retranscribing would discard user edits", async () => {
    const attachmentRepository = createStubAttachmentRepository({
      getAttachmentById: vi.fn().mockResolvedValue(makeAudioAttachment()),
    });
    const existingEdited = makeTranscript({ isUserEdited: true, text: "My edited transcript." });
    const transcriptRepository = createStubTranscriptRepository({
      getTranscriptForAttachment: vi.fn().mockResolvedValue(existingEdited),
      checkSpeechSupport: vi.fn().mockResolvedValue({
        languageCode: "en-US",
        supported: true,
        authStatus: "authorized",
      }),
      transcribeAudioAttachment: vi.fn().mockRejectedValue(new TranscriptUserEditedConflictError(ATTACHMENT_ID)),
    });
    let editor: NexaNoteEditor | undefined;
    renderWithAudio(
      attachmentRepository,
      (e) => {
        editor = e;
      },
      transcriptRepository,
    );
    await waitFor(() => expect(editor).toBeDefined());

    editor!.insertBlocks(
      [{ type: "audioNote", props: { url: createAttachmentUri(ATTACHMENT_ID), name: "note.wav" } } as never],
      editor!.document[0]!.id,
      "after",
    );
    await waitFor(() => expect(document.querySelector("audio")).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /toggle transcription panel/i }));
    await waitFor(() => expect(screen.getByRole("button", { name: /retranscribe/i })).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: /retranscribe/i }));

    await waitFor(() => expect(screen.getByText(/edits that would be lost/i)).toBeInTheDocument());
    expect(screen.getByRole("button", { name: /keep edited version/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^replace$/i })).toBeInTheDocument();
  });

  it("disables Replace and Remove audio while a transcription is actively processing", async () => {
    const attachmentRepository = createStubAttachmentRepository({
      getAttachmentById: vi.fn().mockResolvedValue(makeAudioAttachment()),
    });
    let resolveTranscription: (t: Transcript) => void = () => {};
    const pending = new Promise<Transcript>((resolve) => {
      resolveTranscription = resolve;
    });
    const transcriptRepository = createStubTranscriptRepository({
      getTranscriptForAttachment: vi.fn().mockResolvedValue(null),
      checkSpeechSupport: vi.fn().mockResolvedValue({
        languageCode: "en-US",
        supported: true,
        authStatus: "authorized",
      }),
      transcribeAudioAttachment: vi.fn().mockReturnValue(pending),
    });
    let editor: NexaNoteEditor | undefined;
    renderWithAudio(
      attachmentRepository,
      (e) => {
        editor = e;
      },
      transcriptRepository,
    );
    await waitFor(() => expect(editor).toBeDefined());

    editor!.insertBlocks(
      [{ type: "audioNote", props: { url: createAttachmentUri(ATTACHMENT_ID), name: "note.wav" } } as never],
      editor!.document[0]!.id,
      "after",
    );
    await waitFor(() => expect(document.querySelector("audio")).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /toggle transcription panel/i }));
    await waitFor(() => expect(screen.getByRole("button", { name: /^transcribe audio$/i })).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: /^transcribe audio$/i }));

    await waitFor(() => expect(screen.getByText(/transcribing on-device/i)).toBeInTheDocument());
    expect(screen.getByRole("button", { name: /replace audio/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /remove audio block/i })).toBeDisabled();

    resolveTranscription(makeTranscript());
    await waitFor(() => expect(screen.getByRole("group", { name: /transcript review/i })).toBeInTheDocument());
    expect(screen.getByRole("button", { name: /replace audio/i })).toBeEnabled();
    expect(screen.getByRole("button", { name: /remove audio block/i })).toBeEnabled();
  });

  it("clicking Cancel during processing calls cancelTranscription and returns to the ready state", async () => {
    const attachmentRepository = createStubAttachmentRepository({
      getAttachmentById: vi.fn().mockResolvedValue(makeAudioAttachment()),
    });
    let rejectTranscription: (err: unknown) => void = () => {};
    const pending = new Promise<Transcript>((_resolve, reject) => {
      rejectTranscription = reject;
    });
    const cancelTranscription = vi.fn().mockImplementation(async () => {
      rejectTranscription(new TranscriptionCancelledError());
    });
    const transcriptRepository = createStubTranscriptRepository({
      getTranscriptForAttachment: vi.fn().mockResolvedValue(null),
      checkSpeechSupport: vi.fn().mockResolvedValue({
        languageCode: "en-US",
        supported: true,
        authStatus: "authorized",
      }),
      transcribeAudioAttachment: vi.fn().mockReturnValue(pending),
      cancelTranscription,
    });
    let editor: NexaNoteEditor | undefined;
    renderWithAudio(
      attachmentRepository,
      (e) => {
        editor = e;
      },
      transcriptRepository,
    );
    await waitFor(() => expect(editor).toBeDefined());

    editor!.insertBlocks(
      [{ type: "audioNote", props: { url: createAttachmentUri(ATTACHMENT_ID), name: "note.wav" } } as never],
      editor!.document[0]!.id,
      "after",
    );
    await waitFor(() => expect(document.querySelector("audio")).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /toggle transcription panel/i }));
    await waitFor(() => expect(screen.getByRole("button", { name: /^transcribe audio$/i })).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: /^transcribe audio$/i }));

    await waitFor(() => expect(screen.getByText(/transcribing on-device/i)).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: /^cancel$/i }));

    expect(cancelTranscription).toHaveBeenCalledWith(ATTACHMENT_ID);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /^transcribe audio$/i })).toBeInTheDocument(),
    );
    expect(screen.queryByRole("group", { name: /transcript review/i })).not.toBeInTheDocument();
  });
});
