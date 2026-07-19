import { useCallback, useState } from "react";
import { extractHeadings, type TocEntry } from "../lib/editor/tableOfContents";
import type { EditorBlock } from "../domain/pageContent";
import type { NexaNoteEditor } from "../lib/blockNoteSchema";

export interface UseTableOfContentsResult {
  entries: TocEntry[];
  /** Call from the editor's `onChange` alongside the autosave/recovery notifiers — cheap enough (a plain document walk) to run on every change without its own debounce. */
  notifyChange: (blocks: EditorBlock[]) => void;
  /** Scrolls the heading into view and moves the editor's text cursor there. No-op if the block no longer exists (e.g. it was deleted after the panel was built from a slightly stale render). */
  goToHeading: (id: string) => void;
}

/**
 * Owns the derived, session-only table-of-contents list for one mounted
 * editor. Never reads or writes page content, autosave state, versions,
 * or `updated_at` — see docs/TABLE_OF_CONTENTS.md.
 */
export function useTableOfContents(
  editor: NexaNoteEditor | null,
  initialBlocks: EditorBlock[],
): UseTableOfContentsResult {
  const [entries, setEntries] = useState<TocEntry[]>(() => extractHeadings(initialBlocks));

  const notifyChange = useCallback((blocks: EditorBlock[]) => {
    setEntries(extractHeadings(blocks));
  }, []);

  const goToHeading = useCallback(
    (id: string) => {
      if (!editor) return;
      const block = editor.getBlock(id);
      if (!block) return;
      editor.setTextCursorPosition(id, "start");
      editor.focus();
      const element = editor.domElement?.querySelector(`[data-id="${id}"]`);
      element?.scrollIntoView({ behavior: "smooth", block: "start" });
    },
    [editor],
  );

  return { entries, notifyChange, goToHeading };
}
