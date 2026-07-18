# NexaNote Editor Feature Audit (Phase D.3)

Mandatory audit of the existing editor's block/formatting coverage before
adding anything new, per the Phase D.3 brief. Most of this was already
documented piecemeal across `docs/EDITOR_ARCHITECTURE.md` (Phases 2A/2B/
2C1/B); this table consolidates it into one reference and records what
changed in Phase D.3 itself.

Legend: **codec** = structural validation in `src/domain/pageContent.ts`'s
`rawBlockSchema` (deliberately generic — see that file's doc comment) +
any block-specific sanitization in `src/lib/pageContentCodec.ts`. **Plain
text** = contributes to `extractPlainText` (future FTS5 search input).
**History/Recovery** = works in the read-only version-history preview and
crash-recovery draft preview, both of which render the same block tree
read-only, so anything that round-trips through the codec works in both
automatically — no separate preview-specific code exists per block type.

| Feature | Status | Block/style | Slash command | Toolbar | Shortcut | Codec | Plain text | History/Recovery | Theme | WKWebView | Decision |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Paragraph | shipped (2A) | block | yes | block-type select | — | generic | yes | yes | yes | yes | keep |
| Heading 1–3 | shipped (2A) | block | yes | block-type select | Cmd+Alt+1/2/3 | generic | yes | yes | yes | yes | keep |
| Heading 4–6 | not offered | — | dropped from menu | — | — | — | — | — | — | — | excluded — not in supported-blocks list |
| Bulleted list | shipped (2A) | block | yes | block-type select | Cmd+Shift+8 | generic | yes | yes | yes | yes | keep |
| Numbered list | shipped (2A) | block | yes | block-type select | Cmd+Shift+7 | generic | yes | yes | yes | yes | keep |
| Checklist | shipped (2A) | block | yes | block-type select | Cmd+Shift+9 | generic | yes | yes | yes | yes | keep — content-only, no task-system link |
| Quote | shipped (2A) | block | yes | block-type select | Mod-Alt-q / `> ` | generic | yes | yes | yes | yes | keep |
| Code block | shipped (2A/2B) | block | yes | block-type select | Cmd+Alt+c | generic | yes | yes | yes | yes | keep — curated language list, no highlighter/network |
| Divider | shipped (2A) | block | yes | — | — | generic | n/a (no text) | yes | yes | yes | keep |
| Toggle list | shipped (2B, official block) | block | yes | block-type select | Cmd+Shift+6 | generic | yes (children in reading order) | yes | yes | yes | keep |
| **Table** | **shipped (D.3)** | block | yes | block-type select + hover row/col handles | — | table-aware (new) | yes (new) | yes | yes | yes | **added — see "Table" below** |
| **Callout** | **re-attempted and reverted (D.3)** | — | — | — | — | — | — | — | — | fails | **deferred again — see "Callout" below, new root cause found** |
| Math/equation | not attempted | — | — | — | — | — | — | — | — | — | deferred — needs a rendering-library decision, own evaluation |
| Image | shipped (2C1, custom block) | block | yes | — | — | URI-scheme sanitized | caption only | yes | yes | yes | keep |
| PDF | shipped (B, custom block) | block | yes (hand-built) | — | — | URI-scheme + displayMode/fitMode sanitized | name+caption | yes | yes | yes | keep |
| Generic file | shipped (B, custom block) | block | yes (hand-built) | — | — | URI-scheme sanitized | name+caption | yes | yes | yes | keep |
| Bold/Italic/Underline/Strike | shipped (2A) | inline style | — | yes | Cmd+B/I/U (strike: toolbar only) | generic | n/a (style, not text) | yes | yes | yes | keep |
| Inline code | shipped (2A) | inline style | — | yes | — | generic | n/a | yes | yes | yes | keep |
| Link | shipped (2A) | inline node | — | yes | — | scheme allow-list (http/https/mailto) | text preserved even if stripped | yes | yes | yes | keep |
| Text/background color | shipped (2A, BlockNote default) | props | — | yes | — | generic | n/a | yes | yes | yes | keep — BlockNote's own restrained palette, not arbitrary hex |
| Undo/redo | shipped (2A) | editor history | — | — | Cmd+Z / Cmd+Shift+Z | n/a | n/a | n/a | n/a | yes | keep — unmodified ProseMirror history |
| Slash menu | shipped (2B) | — | — | — | `/` | n/a | n/a | n/a | yes | yes | keep — regrouped into Basic/Structure/Technical/Media/Files |
| Drag handle | shipped (2B) | — | — | Move up/down/Duplicate/Delete | — | n/a | n/a | n/a | yes | yes | keep |
| Copy/paste, multi-block select | shipped (unmodified BlockNote/ProseMirror) | — | — | — | — | generic | n/a | n/a | n/a | yes | keep |

## Table (added Phase D.3)

BlockNote's own official block (`defaultBlockSpecs.table` — internally
`createTableBlockSpec()`), not a custom NexaNote implementation. Adding it
to `nexaNoteBlockSchema` (`src/lib/blockNoteSchema.ts`) was low-risk
because:

- Row/column add/delete and header-row toggle come from `@blocknote/react`'s
  own built-in `TableHandlesController` (hover-triggered `+`/`⋮` handles),
  rendered automatically once a `table` block exists in the schema and
  `tableHandles` isn't explicitly disabled on `BlockNoteView` — no new
  UI code was needed for this.
- Tab/Shift+Tab cell navigation is ProseMirror's own `prosemirror-tables`
  behavior (`TableExtension` in `@blocknote/core`), not custom code.

What genuinely needed new code, because a table's `content` shape
(`{ type: "tableContent", rows: [{ cells: [...] }] }`) is not an
inline-content array the way every other block's `content` is:

- **Plain-text extraction** (`extractTableText`/`extractTableCellText` in
  `src/lib/pageContentCodec.ts`): rows become lines, cells joined with
  `" | "` — a deterministic separator, not an attempt at faithful
  Markdown-table formatting. Without this, table text would have silently
  contributed nothing to `plain_text`/future search.
- **Link sanitization** (`sanitizeTableContent`): the existing
  `sanitizeInlineContent` short-circuits on anything that isn't an array,
  so an unsafe link (`javascript:`, etc.) pasted into a table cell would
  never have been stripped without this — verified with a dedicated test
  (`pageContentCodec.test.ts`: "sanitizes an unsafe link nested inside a
  table cell").

**Deliberately not attempted**: sorting, filtering, or database-style
properties on the table block (explicitly out of scope per the brief —
that's Phase K "professional database views," a different feature
entirely from a plain editable table).

**Row/column bounds**: no explicit maximum enforced — BlockNote's own
table extension has no hard limit either. Judged acceptable for a
note-taking table (not a data-import target); revisit only if real usage
shows a problem.

## Callout (re-attempted and reverted, Phase D.3)

A Phase 2B attempt (`createReactBlockSpec`, `content: "inline"`) was
reverted after a reproducible defect: inserting an empty callout and
typing immediately afterward placed the typed text in a new sibling
paragraph instead of inside the callout (see
`docs/EDITOR_ARCHITECTURE.md` "Deferred Blocks"). That investigation
root-caused it *partway* — an empty content region with no rendered
height couldn't visibly receive a cursor — but a `min-height` fix
addressed only the visual symptom, not the underlying behavior, and the
attempt was reverted rather than shipped with an unresolved
content-correctness bug.

**Phase D.3 re-attempt**: built fresh, deliberately avoiding the suspected
original cause — the icon wrapper is `contentEditable={false}` **and
never empty** (always renders a real Lucide icon with real intrinsic
size), so the row structurally cannot collapse to zero height regardless
of the text content's state, and the content region is a single,
unconditionally-rendered `<div ref={props.contentRef} />` with no
children of its own, mirroring BlockNote's own official custom-block
example pattern (icon span + bare content div) as closely as possible.

**Result: the exact same historical defect reproduced anyway**, caught by
a dedicated real-browser (WebKit) regression test that specifically
targeted the original report (insert via slash menu, type immediately,
assert the text lands inside the callout's own content). Inspecting the
live DOM after the failure showed the actual mechanism precisely:

```html
<div class="... node-callout ...">
  <div class="nn-callout-content" data-node-view-content="">
    <br class="ProseMirror-trailingBreak">  <!-- still empty -->
  </div>
</div>
<div class="bn-block-group" data-node-type="blockGroup">
  <!-- a NEW CHILD block-group nested under the callout -->
  <p class="bn-inline-content">Heads up</p>
</div>
```

The typed text lands as a **new nested child block** under the callout,
not merely a sibling — worse than the originally reported "separate
paragraph" framing suggested, though the same underlying class of bug.
Reading `@blocknote/core`'s own
`insertOrUpdateBlockForSlashMenu`/`setSelectionToNextContentEditableBlock`
(`extensions/SuggestionMenu/getDefaultSlashMenuItems.ts`) shows the
cursor-position handling that runs after any slash-menu insertion; for a
custom React block with `content: "inline"`, something in that path (or
in the interaction between it and the custom block's ProseMirror node
view) does not resolve the cursor into the new block's own content the
way it does for BlockNote's own built-in `content: "inline"` blocks
(quote, paragraph, heading). This looks like a genuine limitation of
custom React blocks in the installed BlockNote version (`0.51.4`)
combined with slash-menu insertion specifically, not a defect isolated to
any particular DOM/CSS choice in either revert.

**Decision**: deferred again, not shipped. Per the standing rule ("do not
mark partially implemented work as complete" / "rather than ship a block
that can silently misplace typed content"), no `callout` entry exists in
`nexaNoteBlockSchema`, no slash-menu command, no codec sanitization for
it. All code from this attempt was fully reverted — no dead/half-wired
callout code remains anywhere in the tree.

**For a future attempt**: before trying again, reproduce the defect
against BlockNote's official documentation example verbatim (not
NexaNote's styled version) in complete isolation, to determine whether
this is fixed in a newer BlockNote release or is a persistent upstream
limitation worth reporting. If it's confirmed upstream and unfixed,
consider inserting callouts through a path that doesn't call
`insertOrUpdateBlockForSlashMenu` (e.g. a toolbar/context-menu action that
explicitly calls `editor.setTextCursorPosition(newBlock, "start")` itself
after insertion) rather than the slash menu, since the slash-menu
insertion path specifically is implicated here.

## Table of contents, page metadata, keyboard shortcuts registry

Not attempted in this slice — see `docs/SESSION_HANDOFF.md` for the
current next-action plan. These remain D.3.13/D.4 scope.
