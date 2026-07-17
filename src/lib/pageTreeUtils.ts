import type { Page, PageTreeNode } from "../domain/page";

export function findNodeTitle(nodes: readonly PageTreeNode[], id: string): string | undefined {
  for (const node of nodes) {
    if (node.id === id) return node.title.trim() || "Untitled";
    const found = findNodeTitle(node.children, id);
    if (found) return found;
  }
  return undefined;
}

export function pageHasChildren(nodes: readonly PageTreeNode[], id: string): boolean {
  for (const node of nodes) {
    if (node.id === id) return node.children.length > 0;
    if (pageHasChildren(node.children, id)) return true;
  }
  return false;
}

export interface TrashTreeNode {
  page: Page;
  children: TrashTreeNode[];
}

/**
 * Groups a flat list of trashed pages (from `PageRepository.listTrashedPages`)
 * into root/descendant trees, per the display strategy documented in
 * docs/DATABASE_SCHEMA.md: a page is a trash "root" when it is trashed and
 * its parent is either null, missing, or not itself part of the same
 * trashed set (i.e. it wasn't cascade-trashed alongside this page). This
 * avoids showing a confusing flat, duplicate-heavy list when a whole
 * subtree was trashed together.
 *
 * Pure function — no I/O — so it's unit-testable independent of SQLite.
 */
export function buildTrashTree(trashedPages: readonly Page[]): TrashTreeNode[] {
  const trashedIds = new Set(trashedPages.map((p) => p.id));
  const childrenByParent = new Map<string, Page[]>();
  const roots: Page[] = [];

  for (const page of trashedPages) {
    const parentIsAlsoTrashed = page.parentId !== null && trashedIds.has(page.parentId);
    if (parentIsAlsoTrashed) {
      const siblings = childrenByParent.get(page.parentId as string) ?? [];
      siblings.push(page);
      childrenByParent.set(page.parentId as string, siblings);
    } else {
      roots.push(page);
    }
  }

  function build(page: Page): TrashTreeNode {
    const children = (childrenByParent.get(page.id) ?? []).map(build);
    return { page, children };
  }

  return roots.map(build);
}
