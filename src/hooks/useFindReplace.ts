import { useCallback, useEffect, useMemo, useState } from "react";
import type { NexaNoteEditor } from "../lib/blockNoteSchema";
import { clampMatchIndex } from "../lib/editor/findReplace";
import { computeDocumentMatches, findReplacePluginKey, type DocumentMatch } from "../lib/editor/findReplaceExtension";

export interface UseFindReplaceResult {
  open: boolean;
  openPanel: () => void;
  closePanel: () => void;
  query: string;
  setQuery: (query: string) => void;
  replaceText: string;
  setReplaceText: (text: string) => void;
  caseSensitive: boolean;
  setCaseSensitive: (value: boolean) => void;
  wholeWord: boolean;
  setWholeWord: (value: boolean) => void;
  matchCount: number;
  currentIndex: number;
  goToNext: () => void;
  goToPrevious: () => void;
  replaceCurrent: () => void;
  replaceAll: () => void;
}

function scrollToCurrentMatch() {
  // A DOM-level nicety, not correctness-critical: the decoration
  // itself (`nn-find-match-current`) is what actually marks the match;
  // this just brings it into view, same as a browser's own find bar.
  requestAnimationFrame(() => {
    document.querySelector(".nn-find-match-current")?.scrollIntoView({ block: "nearest" });
  });
}

/**
 * Owns current-page find/replace state and drives the
 * `findReplaceExtension` ProseMirror plugin via `editor.transact` +
 * `tr.setMeta`. `editable` gates replace operations (disabled in
 * Reading Mode and history preview — see docs/FIND_AND_REPLACE.md
 * "Replace Behavior") — find/highlight still works read-only, matching
 * a real browser find bar's own behavior.
 */
export function useFindReplace(editor: NexaNoteEditor | null, editable: boolean): UseFindReplaceResult {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [replaceText, setReplaceText] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [matches, setMatches] = useState<DocumentMatch[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);

  const dispatchHighlights = useCallback(
    (nextMatches: DocumentMatch[], nextIndex: number) => {
      if (!editor) return;
      editor.transact((tr) => {
        tr.setMeta(findReplacePluginKey, { matches: nextMatches, currentIndex: nextIndex });
      });
    },
    [editor],
  );

  const recompute = useCallback(
    (preferredIndex: number) => {
      if (!editor) return;
      const doc = editor.prosemirrorState.doc;
      const nextMatches = computeDocumentMatches(doc, query, { caseSensitive, wholeWord });
      const nextIndex = clampMatchIndex(preferredIndex, nextMatches.length);
      setMatches(nextMatches);
      setCurrentIndex(nextIndex);
      dispatchHighlights(nextMatches, nextIndex);
      if (nextMatches.length > 0) scrollToCurrentMatch();
    },
    [editor, query, caseSensitive, wholeWord, dispatchHighlights],
  );

  // Recompute whenever the query/options change, or the panel opens.
  // Deliberately not on every keystroke elsewhere in the document —
  // this hook has no subscription to `editor.onChange`, so a match
  // list only ever goes stale between an edit and the next query/option
  // change (or Replace, which recomputes itself) — acceptable for a
  // find panel the user is actively typing into, matching a browser's
  // own find-bar behavior of not live-tracking unrelated edits.
  useEffect(() => {
    if (!open) return;
    recompute(currentIndex);
    // currentIndex intentionally excluded from `recompute`'s deps — it
    // reads it as the "preferred" index once per call, and must not
    // also be a re-trigger source (that would fight goToNext/
    // goToPrevious's own state updates).
  }, [open, query, caseSensitive, wholeWord, recompute]);

  const openPanel = useCallback(() => setOpen(true), []);
  const closePanel = useCallback(() => {
    setOpen(false);
    setMatches([]);
    dispatchHighlights([], 0);
  }, [dispatchHighlights]);

  const goToNext = useCallback(() => {
    if (matches.length === 0) return;
    const nextIndex = (currentIndex + 1) % matches.length;
    setCurrentIndex(nextIndex);
    dispatchHighlights(matches, nextIndex);
    scrollToCurrentMatch();
  }, [matches, currentIndex, dispatchHighlights]);

  const goToPrevious = useCallback(() => {
    if (matches.length === 0) return;
    const nextIndex = (currentIndex - 1 + matches.length) % matches.length;
    setCurrentIndex(nextIndex);
    dispatchHighlights(matches, nextIndex);
    scrollToCurrentMatch();
  }, [matches, currentIndex, dispatchHighlights]);

  const replaceCurrent = useCallback(() => {
    if (!editor || !editable || matches.length === 0) return;
    const match = matches[currentIndex];
    editor.transact((tr) => {
      // ProseMirror's own `insertText` preserves the marks common
      // across the whole replaced range (the same mechanism typing
      // over a selection uses) — the conservative, standard way to
      // keep surrounding formatting intact rather than guessing.
      tr.insertText(replaceText, match.from, match.to);
    });
    // Recompute against the now-current document — the replaced text
    // may or may not still match the query (e.g. case-sensitive
    // replace-with-different-case), so don't just assume one fewer match.
    recompute(currentIndex);
  }, [editor, editable, matches, currentIndex, replaceText, recompute]);

  const replaceAll = useCallback(() => {
    if (!editor || !editable || matches.length === 0) return;
    editor.transact((tr) => {
      // Reverse document order: replacing later matches first means
      // earlier matches' positions never shift out from under this
      // same transaction.
      for (let i = matches.length - 1; i >= 0; i -= 1) {
        const match = matches[i];
        tr.insertText(replaceText, match.from, match.to);
      }
    });
    recompute(0);
  }, [editor, editable, matches, replaceText, recompute]);

  const matchCount = useMemo(() => matches.length, [matches]);

  return {
    open,
    openPanel,
    closePanel,
    query,
    setQuery,
    replaceText,
    setReplaceText,
    caseSensitive,
    setCaseSensitive,
    wholeWord,
    setWholeWord,
    matchCount,
    currentIndex,
    goToNext,
    goToPrevious,
    replaceCurrent,
    replaceAll,
  };
}
