# NexaNote Editor Keyboard Behavior — Tab/Shift+Tab Indentation

Documents Tab/Shift+Tab across every block type in the editor. Most of
this is `@blocknote/core`'s own built-in behavior, verified rather than
reimplemented — see "What's Already Built-In" below. The one real gap
NexaNote's own code fills is real 4-space, multi-line-aware code block
indentation.

## Per-Block-Type Behavior

| Block type | Tab | Shift+Tab |
|---|---|---|
| Paragraph, heading | Nests under the previous sibling block (`editor.nestBlock()`) | Un-nests (`editor.unnestBlock()`) |
| Bullet/numbered/check/toggle list item | Nests within the list (same mechanism as paragraphs — BlockNote makes no structural distinction) | Un-nests |
| Code block | Real 4-space indent (selection-aware; see below) | Real 4-space outdent (selection-aware) |
| Table cell | Moves to the next/previous cell (`prosemirror-tables`) | Never nests the table block itself |
| Attachment/audio blocks (image, PDF, generic file, audio note, whiteboard note) | No structural change — these blocks have `content: "none"`, so there is no ProseMirror text selection for Tab to act on; if focus happens to be on a native control inside the block (e.g. an upload button), Tab is the browser's own focus-navigation, not an editor command | Same |

## What's Already Built-In (No NexaNote Code)

`@blocknote/core` registers global `Tab`/`Shift-Tab` keyboard shortcuts
that call `editor.nestBlock()`/`editor.unnestBlock()` — this already
covers paragraphs, headings, and every list item type identically (all
sink/lift the same `blockContainer` node under its previous sibling).
`useCreateBlockNote`'s `tabBehavior` option is set to `"prefer-indent"`
in `src/components/editor/BlockNoteEditor.tsx` so Tab always indents
regardless of whether a formatting toolbar happens to be open (the
default, `"prefer-navigate-ui"`, moves focus to the toolbar first in
that case — better for toolbar keyboard accessibility, but less
predictable for a plain "press Tab to indent" expectation).

Tables' Tab-to-next-cell is `prosemirror-tables`' own behavior
(`TableExtension.ts`'s `goToNextCell`/`goToPrevCell`, gated by
`isInTable`) — already exercised by `e2e/tableBlock.spec.ts`.

**Toolbar Increase/Decrease indent buttons already exist too** —
`@blocknote/react` exports `NestBlockButton`/`UnnestBlockButton`
(`RiIndentIncrease`/`RiIndentDecrease` icons, real
`canNestBlock()`/`canUnnestBlock()`-driven disabled state, accessible
tooltip labels) as part of the **default** formatting toolbar's button
set. NexaNote's `BlockNoteEditor.tsx` never overrides `formattingToolbar`
(only `slashMenu`/`sideMenu`/`filePanel` are customized), so these
buttons were already present with zero additional code.

## Code Block Indentation (NexaNote's Own Code)

`@blocknote/core`'s own `codeBlock` spec has a Tab handler, but it only
inserts a fixed **2 spaces** at the cursor, and has **no Shift-Tab
outdent at all**. `src/lib/editor/codeBlockIndentExtension.ts` replaces
this with real behavior:

- **Tab, collapsed cursor**: inserts 4 literal spaces at the cursor —
  matches the built-in's simple "insert a tab-width of spaces" intent,
  just widened from 2 to 4.
- **Tab, non-empty selection**: indents every line the selection
  touches (a selection that ends exactly at the start of a line does
  not touch that line — matches "I selected one full line" intuition
  rather than also indenting an unselected caret position).
- **Shift-Tab** (collapsed or not): outdents every touched line by up
  to 4 leading spaces — fewer if a line has less leading whitespace
  than that, never removing non-whitespace characters.
- Tab/Shift-Tab **never nest/un-nest the code block itself** and never
  fall through to the generic block-nesting behavior.

### How the Override Works

A NexaNote `BlockNoteExtension` (`src/lib/editor/codeBlockIndentExtension.ts`,
registered via `useCreateBlockNote`'s `extensions` option) declares
`runsBefore: ["code-block-keyboard-shortcuts"]` — the exact `key` the
built-in codeBlock extension registers itself under. BlockNote's
extension manager turns `runsBefore` into a real Tiptap extension
priority via a topological sort, so this extension's `Tab`/`Shift-Tab`
handlers run *before* the built-in ones; returning `true` stops the
built-in handler (and the lower-priority generic `nestBlock`/
`unnestBlock` Tab handler) from ever firing when the cursor is in a
`codeBlock`. For every other block type, the handlers immediately
return `false`, so nothing else changes.

The character-offset math for "which lines does this selection touch,
and where should the cursor land after the edit" is a pure function,
`indentCodeLines` (`src/lib/editor/codeBlockIndent.ts`) — deliberately
separated from any ProseMirror/BlockNote API so it's unit-testable
without a real editor instance. A NexaNote code block's text uses
literal `"\n"` characters for line breaks (confirmed from
`@blocknote/core`'s own Enter handler, `tr.insertText("\n")`) rather
than per-line nodes, so this is genuinely just string/offset
arithmetic, not document-structure manipulation — a deliberately
lower-risk approach than patching ProseMirror positions directly for
every line, given this session's own standing caution around fragile
BlockNote/ProseMirror customization (see the "callout blocker"
precedent in `docs/EDITOR_ARCHITECTURE.md`).

## Testing

- **Vitest** (`src/lib/editor/__tests__/codeBlockIndent.test.ts`, 12
  tests): collapsed-cursor indent, multi-line-selection indent
  (including the "selection ends exactly at next line's start doesn't
  touch it" boundary case), outdent removing up to 4 spaces (fewer if
  the line has less), outdent never touching non-whitespace, multi-line
  outdent, cursor-inside-removed-whitespace clamping, an indent→outdent
  round trip restoring the exact original text and selection, and
  single-line (no-newline) text.
- **Playwright** (`e2e/editorIndentation.spec.ts`, WebKit, 9 tests):
  Tab really nests a paragraph (verified via real `blockGroup` DOM
  nesting depth, not just "no error was thrown") and Shift+Tab
  un-nests it; Tab nests a bullet list item; Tab in a table cell moves
  to the next cell without nesting the table; a collapsed-cursor Tab
  in a code block inserts exactly 4 spaces (not 2); Shift+Tab outdents
  up to 4 leading spaces; Tab never nests the code block itself; a
  real two-line selection Tab indents both lines independently; Tab
  while focus is on an attachment block's native control (an upload
  button) never nests any block; a real network-request audit.
