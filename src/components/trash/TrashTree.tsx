import { TrashTreeItem } from "./TrashTreeItem";
import type { TrashTreeNode } from "../../lib/pageTreeUtils";

export interface TrashTreeProps {
  nodes: TrashTreeNode[];
  /** Looks up a still-active page's current title by id, for the "was in X" hint on root trash items. */
  findActivePageTitle: (id: string) => string | undefined;
}

export function TrashTree({ nodes, findActivePageTitle }: TrashTreeProps) {
  return (
    <ul role="tree" aria-label="Trash">
      {nodes.map((node) => (
        <TrashTreeItem
          key={node.page.id}
          node={node}
          depth={0}
          originalParentName={
            node.page.parentId ? findActivePageTitle(node.page.parentId) : undefined
          }
        />
      ))}
    </ul>
  );
}
