import { createExtension } from "@blocknote/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as PMNode } from "@tiptap/pm/model";
import { findMatches, type FindOptions } from "./findReplace";

export const findReplacePluginKey = new PluginKey<FindReplacePluginState>("nexanote-find-replace");

/**
 * Block types with `content: "none"` — attachment cards with no text
 * of their own (see docs/FIND_AND_REPLACE.md "Search Scope"). Excluded
 * from the searchable-text walk entirely, the same exclusion list used
 * by `TextAlignButton`'s own `textAlignment` gating (both are really
 * "this block type carries no plain text content" checks).
 */
const NON_SEARCHABLE_BLOCK_TYPES = new Set(["image", "pdf", "genericFile", "audioNote", "whiteboardNote"]);

export interface DocumentMatch {
  from: number;
  to: number;
}

interface FindReplacePluginState {
  decorations: DecorationSet;
  matches: DocumentMatch[];
  currentIndex: number;
}

/**
 * Walks the document's real text nodes in order, skipping the subtree
 * of any non-searchable attachment block, and builds a single
 * position-mapped string: `text[i]` is the character at document
 * position `positions[i]`. A `"\n"` is inserted between block-level
 * nodes (mirroring `Node.textBetween`'s own `blockSeparator` behavior)
 * so a match can never accidentally span two unrelated blocks.
 */
function buildDocumentIndex(doc: PMNode): { text: string; positions: number[] } {
  let text = "";
  const positions: number[] = [];
  doc.descendants((node, pos) => {
    if (NON_SEARCHABLE_BLOCK_TYPES.has(node.type.name)) return false;
    if (node.isText) {
      const nodeText = node.text ?? "";
      for (let i = 0; i < nodeText.length; i++) positions.push(pos + i);
      text += nodeText;
      return false;
    }
    if (node.isBlock && text.length > 0 && text[text.length - 1] !== "\n") {
      text += "\n";
      positions.push(pos);
    }
    return true;
  });
  return { text, positions };
}

/** Computes real document (ProseMirror-position) matches for `query` against `doc`'s searchable text. */
export function computeDocumentMatches(doc: PMNode, query: string, options: FindOptions): DocumentMatch[] {
  const { text, positions } = buildDocumentIndex(doc);
  return findMatches(text, query, options)
    .filter((m) => m.end > m.start)
    .map((m) => ({ from: positions[m.start], to: positions[m.end - 1] + 1 }));
}

function buildDecorations(doc: PMNode, matches: DocumentMatch[], currentIndex: number): DecorationSet {
  return DecorationSet.create(
    doc,
    matches.map((m, i) =>
      Decoration.inline(m.from, m.to, {
        class: i === currentIndex ? "nn-find-match nn-find-match-current" : "nn-find-match",
      }),
    ),
  );
}

/**
 * A NexaNote `BlockNoteExtension` wrapping a real ProseMirror plugin —
 * the plugin's state holds the current match list and the decorations
 * that highlight them. Highlights are entirely runtime: they live in
 * `EditorState.plugins` state, never in `content_json`, and vanish the
 * moment the find panel closes (or the editor unmounts) — see
 * docs/FIND_AND_REPLACE.md "Runtime-Only Highlights".
 *
 * Updated by dispatching a transaction with `tr.setMeta(findReplacePluginKey, {...})`
 * (see `useFindReplace.ts`) rather than exposing any bespoke API — the
 * standard ProseMirror pattern, so ordinary document edits
 * automatically re-map existing decorations through `tr.mapping`
 * instead of invalidating them outright.
 */
export const findReplaceExtension = createExtension({
  key: "nexanote-find-replace",
  prosemirrorPlugins: [
    new Plugin<FindReplacePluginState>({
      key: findReplacePluginKey,
      state: {
        init: () => ({ decorations: DecorationSet.empty, matches: [], currentIndex: 0 }),
        apply(tr, prev) {
          const meta = tr.getMeta(findReplacePluginKey) as
            | { matches: DocumentMatch[]; currentIndex: number }
            | undefined;
          if (meta) {
            return {
              decorations: buildDecorations(tr.doc, meta.matches, meta.currentIndex),
              matches: meta.matches,
              currentIndex: meta.currentIndex,
            };
          }
          if (tr.docChanged) {
            return {
              decorations: prev.decorations.map(tr.mapping, tr.doc),
              matches: prev.matches,
              currentIndex: prev.currentIndex,
            };
          }
          return prev;
        },
      },
      props: {
        decorations(state) {
          return findReplacePluginKey.getState(state)?.decorations;
        },
      },
    }),
  ],
});
