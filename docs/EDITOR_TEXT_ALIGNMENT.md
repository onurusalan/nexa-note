# NexaNote Text Alignment — Implemented

Left/Center/Right/Justify block text alignment, via BlockNote's own
official `textAlignment` prop and `TextAlignButton` — not simulated
with spaces, margins, or stored CSS/class names.

## Already Built-In — Verified, Not Reimplemented

`@blocknote/core`'s `defaultProps` already includes `textAlignment:
"left" | "center" | "right" | "justify"` (default `"left"`) as part of
the standard prop schema every stock block spec uses. NexaNote's
`nexaNoteBlockSchema` (`src/lib/blockNoteSchema.ts`) uses
`defaultBlockSpecs.paragraph`/`heading`/`bulletListItem`/
`numberedListItem`/`checkListItem`/`toggleListItem`/`quote`/`table`
directly (BlockNote's own stock specs, unmodified) — so alignment
support on every one of those block types, including individual table
cells, already existed with **zero NexaNote schema changes**.

`@blocknote/react`'s `TextAlignButton` (used for Left/Center/Right by
`getFormattingToolbarItems`, part of the **default** formatting
toolbar) already:

- Applies alignment across every block in a multi-block selection in
  one call, via `editor.getSelection()?.blocks`.
- Skips blocks whose prop schema has no `textAlignment` field
  (`blockHasType(block, editor, block.type, {textAlignment:
  defaultProps.textAlignment})` — `codeBlock`'s propSchema is only
  `{ language }`, and every attachment block's (`image`/`pdf`/
  `genericFile`/`audioNote`/`whiteboardNote`) custom propSchema has no
  `textAlignment` either, since they're `content: "none"` blocks with
  no text to align) — never corrupting or touching them.
- Special-cases `table` blocks, applying alignment to the individual
  selected cells rather than the table block itself.
- Shows a real selected/disabled state (`isSelected`,
  `state === undefined` → `null`) and a real accessible tooltip/label
  (`dict.formatting_toolbar.align_*.tooltip` — "Align text left" /
  "Align text center" / "Align text right" / "Justify text").

None of this required new code — it was verified empirically (real
Playwright interaction tests, not just reading the source) before
building anything.

## The One Real Gap: Justify

`getFormattingToolbarItems` wires up Left/Center/Right but not the
fourth `TextAlignButton` variant, Justify.
`src/components/editor/NexaNoteFormattingToolbar.tsx` renders
BlockNote's own default item list and splices in
`<TextAlignButton textAlignment="justify" />` right after the Right
button — reusing the exact same component (same multi-block/skip/
table-cell/disabled-state logic described above), not a new
implementation. Wired into `BlockNoteEditor.tsx` via
`formattingToolbar={false}` on `BlockNoteView` (following the same
render-prop override pattern already used for the side menu) plus
`<FormattingToolbarController formattingToolbar={NexaNoteFormattingToolbar} />`.

## Codec Validation

`props.textAlignment` flows through `serializeBlocks`
(`src/lib/pageContentCodec.ts`) like any other prop, but is explicitly
validated at save time: `sanitizeTextAlignment` clamps any value
outside `left`/`center`/`right`/`justify` (corrupted content, a
hand-edited backup restore, a future rollback) back to `left` —
applied to every block's own `props.textAlignment` (skipping
attachment/pdf blocks, which get their own dedicated sanitizers) and,
separately, to each table cell's `props.textAlignment` inside
`sanitizeTableContent`. This is real, defense-in-depth validation —
not an assumption that BlockNote's own runtime would otherwise reject
an invalid value.

## Export Fidelity

`pageToHtml` (`src/lib/pageExport/exportBlocks.ts`) renders a real
`style="text-align:<value>"` attribute for any block (or table cell)
whose alignment is a non-default, valid value — omitted entirely for
`left` (the default, matching BlockNote's own `renderHTML` behavior of
never emitting a style for the default value) and for any invalid
value (defense-in-depth, mirroring the codec's own fallback).
Markdown/plain-text export intentionally carry no alignment
representation — neither format has a native concept of block-level
text alignment, and inventing bespoke syntax for it would be
non-standard.

## Testing

- **Vitest** (`src/lib/pageExport/__tests__/exportBlocks.test.ts`, 6
  new tests): non-default alignment renders a real `text-align` style;
  default `left` omits the style entirely; an invalid persisted value
  falls back safely (no style, not a crash); alignment applies to
  headings/quotes; table cells are aligned independently; a code block
  never gets a `text-align` style.
- **Vitest** (`src/lib/__tests__/pageContentCodec.test.ts`, 10 new
  tests): every valid alignment round-trips through `serializeBlocks`;
  an invalid string value falls back to `left`; a non-string value
  falls back to `left`; unrelated props on the same block are
  untouched by the fallback; table cells get the same fallback
  independently; a block type with no `textAlignment` prop
  (`codeBlock`) never has one added; nested children are sanitized too.
- **Playwright** (`e2e/textAlignment.spec.ts`, WebKit, 8 tests): all
  four controls are present with real accessible labels; clicking
  Align Center visibly updates a real block and triggers a real
  autosave; Justify updates a block; alignment applies to a heading;
  an attachment block has no alignment control that could apply to it
  (its own layout is provably untouched); undo restores the previous
  (default, unstyled) alignment; alignment works in both light and
  dark themes; a real network-request audit.

## Known Limitation

Table-cell alignment relies on `TableHandlesExtension`'s own cell
selection — the formatting toolbar's alignment buttons only affect
table cells when BlockNote's own table cell-selection UI (drag to
select a cell range) is active, exactly matching upstream BlockNote's
behavior; this is not a NexaNote-specific limitation to work around.
