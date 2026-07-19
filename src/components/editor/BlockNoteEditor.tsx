import { useCallback, useEffect, useRef } from "react";
import {
  useCreateBlockNote,
  SuggestionMenuController,
  SideMenuController,
  SideMenu,
  FormattingToolbarController,
} from "@blocknote/react";
import { NexaNoteFormattingToolbar } from "./NexaNoteFormattingToolbar";
import { BlockNoteView } from "@blocknote/shadcn";
import "@blocknote/shadcn/style.css";
import { nexaNoteBlockSchema, type NexaNoteEditor } from "../../lib/blockNoteSchema";
import { toInitialBlocks } from "../../lib/pageContentCodec";
import { codeBlockIndentExtension } from "../../lib/editor/codeBlockIndentExtension";
import { findReplaceExtension } from "../../lib/editor/findReplaceExtension";
import { useFindReplace } from "../../hooks/useFindReplace";
import { FindReplacePanel } from "./FindReplacePanel";
import { useTableOfContents } from "../../hooks/useTableOfContents";
import { TableOfContentsPanel } from "./TableOfContentsPanel";
import { usePageMetrics } from "../../hooks/usePageMetrics";
import { PageMetricsBar } from "./PageMetricsBar";
import { IconButton } from "../ui/IconButton";
import { List } from "lucide-react";
import { filterSuggestionItems, getNexaNoteSlashMenuItems } from "../../lib/slashMenuItems";
import { usePageContentAutosave } from "../../hooks/usePageContentAutosave";
import { useRecoveryDraftAutosave } from "../../hooks/useRecoveryDraftAutosave";
import { SaveStatusIndicator } from "./SaveStatusIndicator";
import { NexaNoteDragHandleMenu } from "./NexaNoteDragHandleMenu";
import { PageWidthToggle } from "./PageWidthToggle";
import { useThemeStore } from "../../state/themeStore";
import { useUiStore } from "../../state/uiStore";
import { useWorkspacePreferencesStore } from "../../settings/workspacePreferencesStore";
import { PageContentColumn } from "../layout/PageContentColumn";
import { PageIdProvider } from "../../lib/blocks/pageIdContext";
import { useAttachmentRepository } from "../../app/RepositoryContext";
import { importAttachmentFile } from "../../lib/attachments/attachmentService";
import { logDevError, toUserMessage } from "../../lib/errorMessages";
import { useFeedbackStore } from "../../state/feedbackStore";
import type { AttachmentKind } from "../../domain/attachment";
import type { EditorBlock } from "../../domain/pageContent";

function firstImageFileFromClipboard(items: DataTransferItemList | null): File | null {
  if (!items) return null;
  for (const item of Array.from(items)) {
    if (item.kind === "file" && item.type.startsWith("image/")) {
      return item.getAsFile();
    }
  }
  return null;
}

/** Maps an imported attachment's real `kind` (decided by Rust content sniffing — never the file's extension or claimed MIME) to the block type that should be inserted for it. */
function blockTypeForKind(kind: AttachmentKind): "image" | "pdf" | "genericFile" {
  if (kind === "image") return "image";
  if (kind === "pdf") return "pdf";
  return "genericFile";
}

export interface BlockNoteEditorProps {
  pageId: string;
  /** Current page title, used only to label recovery drafts (Phase C) — never edited from here. */
  title: string;
  initialBlocks: EditorBlock[];
  /**
   * Test-only seam: hands the created editor instance to the caller.
   * jsdom cannot simulate real contenteditable typing, so UI integration
   * tests drive the editor through its own public transaction API
   * instead — see `NexaNoteEditor`'s doc comment. Never passed in
   * production (`PageView` doesn't pass it).
   */
  onEditorReady?: (editor: NexaNoteEditor) => void;
}

/**
 * The real page-body editor. One instance per page: `PageView` mounts this
 * with `key={pageId}` (see docs/EDITOR_ARCHITECTURE.md "Editor Lifecycle"),
 * so switching pages always tears down the previous editor/autosave
 * controller and creates a fresh one rather than trying to mutate an
 * existing editor's content in place — this is what guarantees content
 * from one page can never leak into another and keeps StrictMode's
 * double-invoked effects safe (each mount starts from the same
 * already-loaded `initialBlocks`, so a duplicate mount cannot desync from
 * what's on screen).
 */
export function BlockNoteEditor({ pageId, title, initialBlocks, onEditorReady }: BlockNoteEditorProps) {
  const editor = useCreateBlockNote({
    schema: nexaNoteBlockSchema,
    initialContent: toInitialBlocks(initialBlocks),
    // Tab always indents/nests the selected block(s) rather than moving
    // focus to an open formatting toolbar first — see
    // docs/EDITOR_KEYBOARD_BEHAVIOR.md "Tab Behavior".
    tabBehavior: "prefer-indent",
    extensions: [codeBlockIndentExtension, findReplaceExtension],
  });
  const { status, errorMessage, notifyChange } = usePageContentAutosave(pageId, initialBlocks);
  const { notifyChange: notifyRecoveryDraftChange } = useRecoveryDraftAutosave(
    pageId,
    title,
    initialBlocks,
  );
  const tableOfContents = useTableOfContents(editor, initialBlocks);
  const pageMetrics = usePageMetrics(initialBlocks);

  useEffect(() => {
    onEditorReady?.(editor);
    // Runs once per editor instance (this component is remounted per page,
    // not updated in place — see the lifecycle doc comment above).
  }, [editor]);

  // BlockNote's `onChange` only fires for actual document transactions
  // (typing, block insert/delete, checkbox toggle, ...), never merely for
  // the editor having been constructed with `initialContent` — so no
  // extra "is this the hydration echo" guard is needed here. This ref
  // exists only to hand `onChange` a stable, current `notifyChange`
  // without re-subscribing the editor's change listener on every render.
  const notifyChangeRef = useRef(notifyChange);
  notifyChangeRef.current = notifyChange;
  const notifyRecoveryDraftChangeRef = useRef(notifyRecoveryDraftChange);
  notifyRecoveryDraftChangeRef.current = notifyRecoveryDraftChange;
  const tableOfContentsNotifyChangeRef = useRef(tableOfContents.notifyChange);
  tableOfContentsNotifyChangeRef.current = tableOfContents.notifyChange;
  const pageMetricsNotifyChangeRef = useRef(pageMetrics.notifyChange);
  pageMetricsNotifyChangeRef.current = pageMetrics.notifyChange;

  // Stable identity across renders (BlockNote re-queries items on every
  // keystroke; a fresh function per render would work but stays cleaner
  // to reason about as a fixed reference tied to this one editor instance).
  const getSlashMenuItems = useCallback(
    async (query: string) => filterSuggestionItems(getNexaNoteSlashMenuItems(editor), query),
    [editor],
  );

  const fontSize = useWorkspacePreferencesStore((s) => s.fontSize);
  const spellcheckEnabled = useWorkspacePreferencesStore((s) => s.spellcheckEnabled);
  const resolvedTheme = useThemeStore((s) => s.resolved);
  const readingMode = useUiStore((s) => s.readingMode);
  const focusMode = useUiStore((s) => s.focusMode);
  const attachmentRepository = useAttachmentRepository();
  const editorContainerRef = useRef<HTMLDivElement>(null);
  const findReplace = useFindReplace(editor, !readingMode);
  const showTableOfContents = useWorkspacePreferencesStore((s) => s.showTableOfContents);
  const toggleShowTableOfContents = useWorkspacePreferencesStore((s) => s.toggleShowTableOfContents);

  // Cmd/Ctrl+F opens the find panel, scoped to this one page's editor
  // — not the browser/WebView's own find overlay (`event.preventDefault()`
  // stops that). Local to this component (not the app-wide
  // `useViewModeKeyboardShortcuts`) since find/replace only makes sense
  // while a page editor is actually mounted.
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key.toLowerCase() === "f") {
        event.preventDefault();
        findReplace.openPanel();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [findReplace]);

  // BlockNote/ProseMirror expose no first-class spellcheck prop — the
  // reliable control point is the native `spellcheck` HTML attribute on
  // the actual contenteditable DOM node it renders, so this reaches past
  // the component boundary rather than exposing a nonfunctional toggle.
  // See docs/WORKSPACE_PREFERENCES.md "Spellcheck".
  useEffect(() => {
    const contentEditableEl = editorContainerRef.current?.querySelector('[contenteditable="true"]');
    contentEditableEl?.setAttribute("spellcheck", spellcheckEnabled ? "true" : "false");
  }, [spellcheckEnabled, editor]);

  /**
   * Imports one dropped/pasted/pasted-clipboard file via the same unified
   * pipeline every block's own file input uses, then inserts a block of
   * the *actual* resulting kind (image/PDF/generic file — decided by Rust
   * content sniffing, not the file's extension) after `afterBlock`. A
   * block is only ever inserted after a successful import — a failed
   * import never leaves a broken empty block — and returns the inserted
   * block (so a multi-file drop can insert each file after the previous
   * one, preserving drop order) or `null` on failure (already reported to
   * the feedback store).
   */
  const importAndInsertFile = useCallback(
    async (file: File, afterBlock: { id: string }) => {
      try {
        const { uri, attachment } = await importAttachmentFile(file, pageId, attachmentRepository);
        const type = blockTypeForKind(attachment.kind);
        const [inserted] = editor.insertBlocks(
          [{ type, props: { url: uri, name: file.name } }] as never,
          afterBlock,
          "after",
        );
        return inserted;
      } catch (error) {
        logDevError("BlockNoteEditor.importFile", error);
        useFeedbackStore.getState().pushFeedback("error", toUserMessage(error));
        return null;
      }
    },
    [attachmentRepository, editor, pageId],
  );

  /**
   * Imports every file in a drop, in order, inserting each one's block
   * immediately after the previous one so the resulting block order
   * matches drop order. Sequential (not `Promise.all`) so ordering is
   * deterministic and each insertion has a real preceding block to anchor
   * to. A failed file is reported and skipped — it never blocks or
   * corrupts the files around it.
   */
  const importAndInsertFiles = useCallback(
    async (files: File[]) => {
      let anchor: { id: string } = editor.getTextCursorPosition().block;
      for (const file of files) {
        const inserted = await importAndInsertFile(file, anchor);
        if (inserted) anchor = { id: inserted.id };
      }
    },
    [editor, importAndInsertFile],
  );

  return (
    <div
      className="relative flex flex-1 flex-col gap-2 overflow-y-auto"
      data-font-size={fontSize}
      data-reading-mode={readingMode}
    >
      <div className="flex items-center justify-between gap-3">
        <PageMetricsBar metrics={pageMetrics.metrics} />
        <div className="flex items-center gap-3">
        <IconButton
          label={showTableOfContents ? "Hide table of contents" : "Show table of contents"}
          active={showTableOfContents}
          aria-pressed={showTableOfContents}
          onClick={toggleShowTableOfContents}
        >
          <List aria-hidden="true" size={16} />
        </IconButton>
        <PageWidthToggle />
        <SaveStatusIndicator status={status} errorMessage={errorMessage} />
        </div>
      </div>
      <FindReplacePanel state={findReplace} editable={!readingMode} />
      <PageContentColumn ref={editorContainerRef} className="flex-1">
        {/* Focus Mode hides all nonessential navigation chrome — the
            table of contents is nav, not content, so it's suppressed
            there too (same treatment as the sidebar/right panel — see
            docs/FOCUS_AND_READING_MODE.md), reappearing exactly as it
            was once Focus Mode exits since only the *rendering* is
            gated, never the `showTableOfContents` preference itself. */}
        {!focusMode && <TableOfContentsPanel state={tableOfContents} open={showTableOfContents} />}
        <PageIdProvider pageId={pageId}>
          <BlockNoteView
            editor={editor}
            editable={!readingMode}
            theme={resolvedTheme}
            slashMenu={false}
            sideMenu={false}
            filePanel={false}
            formattingToolbar={false}
            onChange={() => {
              const blocks = [...editor.document];
              notifyChangeRef.current(blocks);
              notifyRecoveryDraftChangeRef.current(blocks);
              tableOfContentsNotifyChangeRef.current(blocks);
              pageMetricsNotifyChangeRef.current(blocks);
            }}
            onDrop={(event) => {
              const files = Array.from(event.dataTransfer?.files ?? []);
              if (files.length === 0) return; // let BlockNote's own block-reorder drag handling proceed
              // Stops WKWebView from navigating to the dropped file (the
              // WebView's default behavior for a file drop) — must happen
              // synchronously, before the async import below.
              event.preventDefault();
              void importAndInsertFiles(files);
            }}
            onPaste={(event) => {
              const file = firstImageFileFromClipboard(event.clipboardData?.items ?? null);
              if (!file) return; // let normal text/HTML paste proceed; PDF/generic-file clipboard paste is not supported — see docs/PDF_ARCHITECTURE.md "Clipboard Behavior"
              event.preventDefault();
              void importAndInsertFiles([file]);
            }}
            onClick={(event) => {
              // Links render as plain, inert anchors while editing (see
              // docs/EDITOR_ARCHITECTURE.md "Formatting and Link
              // Toolbars") — contenteditable regions don't navigate on
              // anchor click. In Reading Mode the content is no longer
              // contenteditable, so a real click would otherwise either
              // do nothing useful or navigate the whole app window away
              // from itself; instead, open the link through the same
              // Tauri opener plugin every other "open externally" action
              // in this app already uses (never a raw `window.open`).
              if (!readingMode) return;
              const anchor = (event.target as HTMLElement).closest("a[href]");
              const href = anchor?.getAttribute("href");
              if (!href) return;
              event.preventDefault();
              void import("@tauri-apps/plugin-opener").then(({ openUrl }) => openUrl(href));
            }}
            data-testid="blocknote-editor"
          >
            {!readingMode && (
              <>
                <SuggestionMenuController triggerCharacter="/" getItems={getSlashMenuItems} />
                <SideMenuController
                  sideMenu={(props) => <SideMenu {...props} dragHandleMenu={NexaNoteDragHandleMenu} />}
                />
                <FormattingToolbarController formattingToolbar={NexaNoteFormattingToolbar} />
              </>
            )}
          </BlockNoteView>
        </PageIdProvider>
      </PageContentColumn>
    </div>
  );
}
