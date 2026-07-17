import { useCallback, useEffect, useRef } from "react";
import {
  useCreateBlockNote,
  SuggestionMenuController,
  SideMenuController,
  SideMenu,
} from "@blocknote/react";
import { BlockNoteView } from "@blocknote/shadcn";
import "@blocknote/shadcn/style.css";
import { nexaNoteBlockSchema, type NexaNoteEditor } from "../../lib/blockNoteSchema";
import { toInitialBlocks } from "../../lib/pageContentCodec";
import { filterSuggestionItems, getNexaNoteSlashMenuItems } from "../../lib/slashMenuItems";
import { usePageContentAutosave } from "../../hooks/usePageContentAutosave";
import { SaveStatusIndicator } from "./SaveStatusIndicator";
import { NexaNoteDragHandleMenu } from "./NexaNoteDragHandleMenu";
import { PageWidthToggle } from "./PageWidthToggle";
import { useUiStore } from "../../state/uiStore";
import type { EditorBlock } from "../../domain/pageContent";

export interface BlockNoteEditorProps {
  pageId: string;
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
export function BlockNoteEditor({ pageId, initialBlocks, onEditorReady }: BlockNoteEditorProps) {
  const editor = useCreateBlockNote({
    schema: nexaNoteBlockSchema,
    initialContent: toInitialBlocks(initialBlocks),
  });
  const { status, errorMessage, notifyChange } = usePageContentAutosave(pageId, initialBlocks);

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

  // Stable identity across renders (BlockNote re-queries items on every
  // keystroke; a fresh function per render would work but stays cleaner
  // to reason about as a fixed reference tied to this one editor instance).
  const getSlashMenuItems = useCallback(
    async (query: string) => filterSuggestionItems(getNexaNoteSlashMenuItems(editor), query),
    [editor],
  );

  const widthMode = useUiStore((s) => s.pageWidthModes.get(pageId) ?? "normal");

  return (
    <div className="flex flex-1 flex-col gap-2 overflow-y-auto">
      <div className="flex items-center justify-end gap-3">
        <PageWidthToggle pageId={pageId} />
        <SaveStatusIndicator status={status} errorMessage={errorMessage} />
      </div>
      <div className={`mx-auto w-full flex-1 ${widthMode === "full" ? "max-w-none px-8" : "max-w-3xl"}`}>
        <BlockNoteView
          editor={editor}
          theme="light"
          slashMenu={false}
          sideMenu={false}
          onChange={() => notifyChangeRef.current([...editor.document])}
          data-testid="blocknote-editor"
        >
          <SuggestionMenuController triggerCharacter="/" getItems={getSlashMenuItems} />
          <SideMenuController
            sideMenu={(props) => <SideMenu {...props} dragHandleMenu={NexaNoteDragHandleMenu} />}
          />
        </BlockNoteView>
      </div>
    </div>
  );
}
