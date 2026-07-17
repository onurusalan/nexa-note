import { BlockNoteSchema, defaultBlockSpecs, type BlockNoteEditor } from "@blocknote/core";

/**
 * The Phase 2A editor schema: only BlockNote's basic, local, text-oriented
 * blocks. Deliberately excludes `image`, `video`, `audio`, `file` (upload
 * infrastructure — Phase 2B+), `table` (not in the Phase 2A supported-blocks
 * list), and `toggleListItem` (not requested for Phase 2A).
 *
 * Restricting the *schema* — rather than post-filtering the slash menu or
 * formatting toolbar — is what keeps every BlockNote-provided menu
 * automatically free of unsupported blocks: the default slash menu, the
 * block-type-select in the formatting toolbar, and drag-handle block
 * conversion all enumerate `editor.schema.blockSchema`, so a block type
 * that was never added here simply cannot appear as a broken/no-op menu
 * item anywhere in the UI. See docs/EDITOR_ARCHITECTURE.md "Supported
 * Blocks" for the full rationale.
 */
export const nexaNoteBlockSchema = BlockNoteSchema.create({
  blockSpecs: {
    paragraph: defaultBlockSpecs.paragraph,
    heading: defaultBlockSpecs.heading,
    bulletListItem: defaultBlockSpecs.bulletListItem,
    numberedListItem: defaultBlockSpecs.numberedListItem,
    checkListItem: defaultBlockSpecs.checkListItem,
    quote: defaultBlockSpecs.quote,
    codeBlock: defaultBlockSpecs.codeBlock,
    divider: defaultBlockSpecs.divider,
  },
});

/**
 * The concrete editor instance type produced by `nexaNoteBlockSchema`.
 * Exported for `BlockNoteEditor.tsx`'s `onEditorReady` test seam — jsdom
 * cannot simulate real contenteditable keystrokes into ProseMirror, so UI
 * integration tests drive the editor through this same instance's public
 * transaction API (`insertBlocks`/`updateBlock`/etc.), which is the
 * identical code path a real keystroke ultimately goes through — see
 * docs/TESTING_STRATEGY.md "BlockNote under jsdom".
 */
export type NexaNoteEditor = BlockNoteEditor<
  (typeof nexaNoteBlockSchema)["blockSchema"],
  (typeof nexaNoteBlockSchema)["inlineContentSchema"],
  (typeof nexaNoteBlockSchema)["styleSchema"]
>;
