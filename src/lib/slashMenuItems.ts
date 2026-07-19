import {
  filterSuggestionItems,
  insertOrUpdateBlockForSlashMenu,
} from "@blocknote/core/extensions";
import {
  getDefaultReactSlashMenuItems,
  type DefaultReactSuggestionItem,
} from "@blocknote/react";
import { FileText, LayoutGrid, Mic, Paperclip } from "lucide-react";
import { createElement } from "react";
import type { NexaNoteEditor } from "./blockNoteSchema";

/**
 * Command groups for the slash menu (Phase 2B; Media added Phase 2C1;
 * Files added Phase B). English labels — see
 * docs/EDITOR_ARCHITECTURE.md "Slash-Menu Language Policy" for why (the
 * rest of the UI is entirely English; a half-translated menu would be a
 * worse experience than a consistent one).
 */
export const SLASH_MENU_GROUPS = {
  basic: "Basic",
  structure: "Structure",
  technical: "Technical",
  media: "Media",
  files: "Files",
} as const;

/**
 * Maps BlockNote's default item `title` (English, from its own dictionary
 * — `DefaultReactSuggestionItem` has no stable `key` field, only `title`)
 * to one of our three groups. Any title not listed here is dropped (see
 * `getNexaNoteSlashMenuItems`) — this is what removes heading levels 4-6,
 * "Toggle Heading" variants, and the "emoji" command from the menu.
 */
const GROUP_BY_TITLE: Record<string, string> = {
  Paragraph: SLASH_MENU_GROUPS.basic,
  "Heading 1": SLASH_MENU_GROUPS.basic,
  "Heading 2": SLASH_MENU_GROUPS.basic,
  "Heading 3": SLASH_MENU_GROUPS.basic,
  "Bullet List": SLASH_MENU_GROUPS.basic,
  "Numbered List": SLASH_MENU_GROUPS.basic,
  "Check List": SLASH_MENU_GROUPS.basic,
  Quote: SLASH_MENU_GROUPS.structure,
  "Toggle List": SLASH_MENU_GROUPS.structure,
  Divider: SLASH_MENU_GROUPS.structure,
  Table: SLASH_MENU_GROUPS.structure,
  "Code Block": SLASH_MENU_GROUPS.technical,
  Image: SLASH_MENU_GROUPS.media,
};

/** Extra search aliases layered on top of BlockNote's own dictionary, for commands the task specifically calls out (e.g. "todo" for the checklist, and Turkish terms for "Image" — see docs/EDITOR_ARCHITECTURE.md "Slash-Menu Language Policy": aliases are invisible search terms, not displayed labels, so adding non-English aliases doesn't create a half-translated UI). */
const EXTRA_ALIASES: Record<string, string[]> = {
  "Check List": ["todo"],
  Image: ["picture", "photo", "resim", "fotoğraf"],
  Table: ["tablo", "grid"],
};

/**
 * Curated slash-menu command list (Phase 2B). Built on top of
 * `getDefaultReactSlashMenuItems` — which already excludes every block
 * type not present in `nexaNoteBlockSchema` (see `blockNoteSchema.ts`),
 * so video/audio/BlockNote's stock file block are structurally absent,
 * not filtered here (Phase D.3 added `table` to the schema — see
 * docs/EDITOR_FEATURE_AUDIT.md) — with two changes:
 *
 * 1. Regroups items into exactly three categories (Basic/Structure/
 *    Technical) instead of BlockNote's finer-grained default groups.
 * 2. Drops the default "emoji" item — it opens a `:`-triggered emoji
 *    picker menu NexaNote has no configuration for, which would be a
 *    visible command that does nothing useful (explicitly prohibited) —
 *    and drops heading levels 4-6 and "toggle heading" variants, which
 *    aren't in the Phase 2A/2B supported-blocks list.
 *
 * A category only appears in the menu if it has at least one item in it
 * (enforced naturally: an empty group produces no items, so
 * `SuggestionMenu`'s per-group label never renders for it).
 *
 * No "Callout" entry: re-attempted for Phase D.3 and reverted again after
 * a real-browser regression test reproduced the exact same historical
 * defect — see docs/EDITOR_ARCHITECTURE.md "Deferred Blocks" and
 * docs/EDITOR_FEATURE_AUDIT.md "Callout" for the new root-cause detail
 * found this time (typed text lands in a new nested child block, not the
 * callout's own content — traced to `insertOrUpdateBlockForSlashMenu`'s
 * cursor-position handling for custom `content: "inline"` React blocks).
 *
 * The "Image" item's `onItemClick` is replaced (Phase 2C1): the default
 * generated item inserts an image block and then tries to open BlockNote's
 * own file panel, which `BlockNoteEditor.tsx` disables (`filePanel={false}`)
 * since the custom image block (`src/lib/blocks/imageBlock.tsx`) has its
 * own local-only upload UI. The override just inserts the block, landing
 * on that block's own "click to upload" placeholder — no URL-insertion
 * path exists anywhere in this flow.
 */
/**
 * PDF and File are custom NexaNote block types ("pdf", "genericFile" —
 * `src/lib/blocks/pdfBlock.tsx`/`genericFileBlock.tsx`), not part of
 * BlockNote's own dictionary the way "Image" happens to be (its
 * `propSchema` shape matches BlockNote's built-in `image` upload-item
 * defaults closely enough that `getDefaultReactSlashMenuItems` generates
 * one for it). These two are hand-built instead — inserting the block
 * lands on that block's own "click to upload" placeholder, identical in
 * spirit to the Image override above, with no URL-insertion path.
 */
function buildFileCommandItems(editor: NexaNoteEditor): DefaultReactSuggestionItem[] {
  return [
    {
      title: "PDF",
      group: SLASH_MENU_GROUPS.files,
      aliases: ["pdf", "document", "belge", "doküman"],
      icon: createElement(FileText, { size: 18 }),
      onItemClick: () => {
        insertOrUpdateBlockForSlashMenu(editor, { type: "pdf" } as never);
      },
    },
    {
      title: "File",
      group: SLASH_MENU_GROUPS.files,
      aliases: ["file", "attachment", "dosya", "ek"],
      icon: createElement(Paperclip, { size: 18 }),
      onItemClick: () => {
        insertOrUpdateBlockForSlashMenu(editor, { type: "genericFile" } as never);
      },
    },
    {
      title: "Audio",
      group: SLASH_MENU_GROUPS.media,
      aliases: ["audio", "voice", "recording", "record", "ses", "ses kaydı", "sesli not"],
      icon: createElement(Mic, { size: 18 }),
      onItemClick: () => {
        insertOrUpdateBlockForSlashMenu(editor, { type: "audioNote" } as never);
      },
    },
    {
      title: "Whiteboard",
      group: SLASH_MENU_GROUPS.media,
      aliases: ["whiteboard", "canvas", "draw", "sketch", "beyaz tahta", "çizim"],
      icon: createElement(LayoutGrid, { size: 18 }),
      onItemClick: () => {
        insertOrUpdateBlockForSlashMenu(editor, { type: "whiteboardNote" } as never);
      },
    },
  ];
}

export function getNexaNoteSlashMenuItems(
  editor: NexaNoteEditor,
): DefaultReactSuggestionItem[] {
  const defaultItems = getDefaultReactSlashMenuItems(editor)
    .filter((item) => item.title in GROUP_BY_TITLE)
    .map((item) => ({
      ...item,
      group: GROUP_BY_TITLE[item.title],
      aliases: [...(item.aliases ?? []), ...(EXTRA_ALIASES[item.title] ?? [])],
      ...(item.title === "Image"
        ? {
            onItemClick: () => {
              insertOrUpdateBlockForSlashMenu(editor, { type: "image" } as never);
            },
          }
        : {}),
    }));
  return [...defaultItems, ...buildFileCommandItems(editor)];
}

export { filterSuggestionItems };
