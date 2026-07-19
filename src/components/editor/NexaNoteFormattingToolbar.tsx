import { FormattingToolbar, TextAlignButton, getFormattingToolbarItems } from "@blocknote/react";

/**
 * BlockNote's default formatting toolbar (`getFormattingToolbarItems`)
 * already wires up Bold/Italic/Underline/Strike, block-type select,
 * nest/unnest (Increase/Decrease indent), link, color, and file
 * actions — plus Align Left/Center/Right via `TextAlignButton`, which
 * already handles multi-block selections, skips blocks whose prop
 * schema has no `textAlignment` (code blocks, attachment blocks — see
 * `docs/EDITOR_TEXT_ALIGNMENT.md`), and special-cases table cells.
 * `getFormattingToolbarItems` just doesn't include the fourth
 * `TextAlignButton` variant, Justify — reusing the exact same
 * component (real disabled/selected state, accessible tooltip,
 * keyboard-reachable) rather than building a new one.
 */
export function NexaNoteFormattingToolbar() {
  const items = getFormattingToolbarItems();
  const lastAlignButtonIndex = items.findIndex((item) => item.key === "textAlignRightButton");
  items.splice(
    lastAlignButtonIndex + 1,
    0,
    <TextAlignButton textAlignment="justify" key="textAlignJustifyButton" />,
  );
  return <FormattingToolbar>{items}</FormattingToolbar>;
}
