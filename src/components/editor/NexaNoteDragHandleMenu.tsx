import { SideMenuExtension } from "@blocknote/core/extensions";
import {
  DragHandleMenu,
  RemoveBlockItem,
  useBlockNoteEditor,
  useComponentsContext,
  useExtensionState,
} from "@blocknote/react";

/**
 * Custom block-action menu (Phase 2B), opened from the side menu's drag
 * handle. BlockNote's own `DragHandleMenu` default only offers Delete and
 * block colors — this composes it with two additional actions the task
 * requires: Duplicate and Move up/down (`editor.moveBlocksUp`/
 * `moveBlocksDown` are BlockNote's own public API, not reimplemented
 * here). No action is included that could silently fail: all four items
 * only render once a block is actually the menu's target (see
 * `useExtensionState` below, matching BlockNote's own `RemoveBlockItem`
 * pattern), and `editor.removeBlocks`/`insertBlocks`/`moveBlocksUp`/
 * `moveBlocksDown` are all synchronous, always-defined editor methods.
 */
export function NexaNoteDragHandleMenu() {
  const editor = useBlockNoteEditor();
  const Components = useComponentsContext()!;
  const block = useExtensionState(SideMenuExtension, {
    editor,
    selector: (state) => state?.block,
  });

  if (block === undefined) {
    return null;
  }

  return (
    <DragHandleMenu>
      <Components.Generic.Menu.Item
        className="bn-menu-item"
        onClick={() => editor.moveBlocksUp(block)}
      >
        Move up
      </Components.Generic.Menu.Item>
      <Components.Generic.Menu.Item
        className="bn-menu-item"
        onClick={() => editor.moveBlocksDown(block)}
      >
        Move down
      </Components.Generic.Menu.Item>
      <Components.Generic.Menu.Item
        className="bn-menu-item"
        onClick={() => {
          editor.insertBlocks(
            [{ type: block.type, props: block.props, content: block.content } as never],
            block,
            "after",
          );
        }}
      >
        Duplicate
      </Components.Generic.Menu.Item>
      <RemoveBlockItem>Delete</RemoveBlockItem>
    </DragHandleMenu>
  );
}
