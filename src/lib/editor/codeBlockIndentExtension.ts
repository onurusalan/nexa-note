import { createExtension } from "@blocknote/core";
import { TextSelection } from "@tiptap/pm/state";
import { indentCodeLines } from "./codeBlockIndent";

/**
 * Real 4-space, multi-line-selection-aware Tab/Shift-Tab indentation for
 * code blocks — replaces `@blocknote/core`'s own built-in `codeBlock`
 * Tab handler, which only inserts a fixed 2 spaces at the cursor and has
 * no Shift-Tab outdent at all (`node_modules/@blocknote/core/src/blocks/Code/block.ts`).
 * See docs/EDITOR_KEYBOARD_BEHAVIOR.md "Code Block Indentation".
 *
 * `runsBefore: ["code-block-keyboard-shortcuts"]` (the exact `key` the
 * built-in codeBlock extension registers itself under) makes this
 * extension's `Tab`/`Shift-Tab` handlers run first; returning `true`
 * here stops the built-in handler (and the generic block-nesting
 * `Tab`/`Shift-Tab` handler, priority-lower still) from ever firing for
 * a codeBlock. For every other block type, both handlers return `false`
 * immediately, so paragraphs/headings/list items keep using BlockNote's
 * own `nestBlock`/`unnestBlock`, and tables keep their own
 * `prosemirror-tables` Tab-to-next-cell behavior untouched — this
 * extension only ever engages inside a `codeBlock`.
 */
export const codeBlockIndentExtension = createExtension({
  key: "nexanote-code-block-indent",
  runsBefore: ["code-block-keyboard-shortcuts"],
  keyboardShortcuts: {
    Tab: ({ editor }) =>
      editor.transact((tr) => {
        const { $from, $to } = tr.selection;
        if ($from.parent.type.name !== "codeBlock") return false;

        const parentStart = $from.start();
        const text = $from.parent.textContent;
        const selectionStart = $from.pos - parentStart;
        const selectionEnd = $to.pos - parentStart;

        // A collapsed cursor just inserts a literal tab-width of spaces —
        // matches the built-in behavior's intent (widened from 2 to 4
        // spaces), rather than reflowing the whole line the cursor
        // happens to be on.
        if (selectionStart === selectionEnd) {
          tr.insertText("    ", $from.pos);
          return true;
        }

        const result = indentCodeLines(text, selectionStart, selectionEnd, "indent");
        tr.insertText(result.text, parentStart, parentStart + text.length);
        tr.setSelection(TextSelection.near(tr.doc.resolve(parentStart + result.selectionEnd)));
        return true;
      }),
    "Shift-Tab": ({ editor }) =>
      editor.transact((tr) => {
        const { $from, $to } = tr.selection;
        if ($from.parent.type.name !== "codeBlock") return false;

        const parentStart = $from.start();
        const text = $from.parent.textContent;
        const selectionStart = $from.pos - parentStart;
        const selectionEnd = $to.pos - parentStart;

        const result = indentCodeLines(text, selectionStart, selectionEnd, "outdent");
        if (result.text === text) return true; // nothing to outdent — still handled, no-op
        tr.insertText(result.text, parentStart, parentStart + text.length);
        tr.setSelection(TextSelection.near(tr.doc.resolve(parentStart + result.selectionStart)));
        return true;
      }),
  },
});
