import {
  BlockNoteSchema,
  createCodeBlockSpec,
  defaultBlockSpecs,
  type Block,
  type BlockNoteEditor,
} from "@blocknote/core";
import { imageBlockSpec } from "./blocks/imageBlock";
import { pdfBlockSpec } from "./blocks/pdfBlock";
import { genericFileBlockSpec } from "./blocks/genericFileBlock";
import { audioBlockSpec } from "./blocks/audioBlock";
import { whiteboardBlockSpec } from "./blocks/whiteboardBlock";

/**
 * A curated, local, plain-text list of common languages for the code
 * block's language selector — no highlighter, no remote grammar/theme
 * fetch (BlockNote's syntax highlighting is opt-in via a `createHighlighter`
 * option we deliberately do not provide — see docs/EDITOR_ARCHITECTURE.md
 * "Code Block Language Policy"). Selecting a language only sets
 * `props.language`, stored as plain metadata alongside the code text.
 */
export const CODE_BLOCK_LANGUAGES: Record<string, { name: string; aliases?: string[] }> = {
  text: { name: "Plain Text", aliases: ["plaintext", "txt"] },
  javascript: { name: "JavaScript", aliases: ["js"] },
  typescript: { name: "TypeScript", aliases: ["ts"] },
  jsx: { name: "JSX" },
  tsx: { name: "TSX" },
  python: { name: "Python", aliases: ["py"] },
  rust: { name: "Rust", aliases: ["rs"] },
  go: { name: "Go", aliases: ["golang"] },
  java: { name: "Java" },
  c: { name: "C" },
  cpp: { name: "C++" },
  csharp: { name: "C#", aliases: ["cs"] },
  swift: { name: "Swift" },
  kotlin: { name: "Kotlin" },
  ruby: { name: "Ruby", aliases: ["rb"] },
  php: { name: "PHP" },
  html: { name: "HTML" },
  css: { name: "CSS" },
  sql: { name: "SQL" },
  json: { name: "JSON" },
  yaml: { name: "YAML", aliases: ["yml"] },
  bash: { name: "Bash", aliases: ["sh", "shell"] },
  markdown: { name: "Markdown", aliases: ["md"] },
};

/**
 * The NexaNote editor schema: BlockNote's basic, local, text-oriented
 * blocks, `toggleListItem` (official BlockNote block, added Phase 2B),
 * and — added Phase 2C1 — a custom local `image` block (`src/lib/blocks/
 * imageBlock.tsx`), replacing BlockNote's own stock image block so it can
 * add missing-file/replace/reveal-in-Finder handling the stock block
 * doesn't provide. A custom `callout` block was attempted in Phase 2B and
 * deferred after a real, reproducible defect was found in its cursor
 * placement — see docs/EDITOR_ARCHITECTURE.md "Deferred Blocks". Still
 * excludes `video`, `audio`, `file` (never in scope) and `table`/math
 * (deferred — same doc section).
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
    toggleListItem: defaultBlockSpecs.toggleListItem,
    quote: defaultBlockSpecs.quote,
    codeBlock: createCodeBlockSpec({
      defaultLanguage: "text",
      supportedLanguages: CODE_BLOCK_LANGUAGES,
    }),
    divider: defaultBlockSpecs.divider,
    table: defaultBlockSpecs.table,
    image: imageBlockSpec(),
    pdf: pdfBlockSpec(),
    genericFile: genericFileBlockSpec(),
    audioNote: audioBlockSpec(),
    whiteboardNote: whiteboardBlockSpec(),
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

/**
 * The concrete `Block` union produced by `nexaNoteBlockSchema` — i.e. every
 * block type this app's editor can actually create, including
 * `toggleListItem`. `src/domain/pageContent.ts`'s `EditorBlock` is a
 * type-only re-export of this (erased at compile time, so the domain layer
 * stays free of runtime React/BlockNote dependencies — see that file's doc
 * comment). Kept here, not in `domain/`, because it must be derived from
 * the schema itself to stay in sync as blocks are added or removed.
 */
export type NexaNoteBlock = Block<
  (typeof nexaNoteBlockSchema)["blockSchema"],
  (typeof nexaNoteBlockSchema)["inlineContentSchema"],
  (typeof nexaNoteBlockSchema)["styleSchema"]
>;
