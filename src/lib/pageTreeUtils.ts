import type { PageTreeNode } from "../domain/page";

export function findNodeTitle(nodes: readonly PageTreeNode[], id: string): string | undefined {
  for (const node of nodes) {
    if (node.id === id) return node.title.trim() || "Untitled";
    const found = findNodeTitle(node.children, id);
    if (found) return found;
  }
  return undefined;
}
