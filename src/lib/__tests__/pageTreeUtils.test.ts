import { describe, expect, it } from "vitest";
import { buildTrashTree, findNodeTitle, pageHasChildren } from "../pageTreeUtils";
import type { Page, PageTreeNode } from "../../domain/page";

function makePage(overrides: Partial<Page> & { id: string }): Page {
  const now = new Date().toISOString();
  return {
    id: overrides.id,
    parentId: overrides.parentId ?? null,
    title: overrides.title ?? "Untitled",
    icon: overrides.icon ?? null,
    position: overrides.position ?? 0,
    isTrashed: overrides.isTrashed ?? true,
    trashedAt: overrides.trashedAt ?? now,
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
  };
}

describe("buildTrashTree", () => {
  it("returns an empty array for no trashed pages", () => {
    expect(buildTrashTree([])).toEqual([]);
  });

  it("treats a page with no parent as a root", () => {
    const page = makePage({ id: "a" });
    const tree = buildTrashTree([page]);
    expect(tree).toEqual([{ page, children: [] }]);
  });

  it("treats a page whose parent is not in the trashed set as a root", () => {
    // parentId references a page that still exists and is active (not
    // part of this trashed list at all).
    const page = makePage({ id: "a", parentId: "still-active-parent" });
    const tree = buildTrashTree([page]);
    expect(tree).toEqual([{ page, children: [] }]);
  });

  it("nests a page under its trashed parent instead of listing it as a second root", () => {
    const parent = makePage({ id: "parent" });
    const child = makePage({ id: "child", parentId: "parent" });
    const tree = buildTrashTree([parent, child]);

    expect(tree).toHaveLength(1);
    expect(tree[0].page.id).toBe("parent");
    expect(tree[0].children).toHaveLength(1);
    expect(tree[0].children[0].page.id).toBe("child");
  });

  it("nests multiple levels of a cascade-trashed subtree", () => {
    const grandparent = makePage({ id: "gp" });
    const parent = makePage({ id: "p", parentId: "gp" });
    const child = makePage({ id: "c", parentId: "p" });
    const tree = buildTrashTree([grandparent, parent, child]);

    expect(tree).toHaveLength(1);
    expect(tree[0].children[0].children[0].page.id).toBe("c");
  });

  it("produces multiple independent roots for unrelated trashed subtrees", () => {
    const rootA = makePage({ id: "a" });
    const rootB = makePage({ id: "b" });
    const tree = buildTrashTree([rootA, rootB]);
    expect(tree.map((n) => n.page.id).sort()).toEqual(["a", "b"]);
  });
});

describe("findNodeTitle", () => {
  const tree: PageTreeNode[] = [
    {
      id: "1",
      parentId: null,
      title: "Root",
      icon: null,
      isTrashed: false,
      children: [{ id: "2", parentId: "1", title: "Child", icon: null, isTrashed: false, children: [] }],
    },
  ];

  it("finds a root-level title", () => {
    expect(findNodeTitle(tree, "1")).toBe("Root");
  });

  it("finds a nested title", () => {
    expect(findNodeTitle(tree, "2")).toBe("Child");
  });

  it("returns undefined for a missing id", () => {
    expect(findNodeTitle(tree, "missing")).toBeUndefined();
  });
});

describe("pageHasChildren", () => {
  const tree: PageTreeNode[] = [
    {
      id: "1",
      parentId: null,
      title: "Root",
      icon: null,
      isTrashed: false,
      children: [{ id: "2", parentId: "1", title: "Child", icon: null, isTrashed: false, children: [] }],
    },
  ];

  it("returns true for a node with children", () => {
    expect(pageHasChildren(tree, "1")).toBe(true);
  });

  it("returns false for a leaf node", () => {
    expect(pageHasChildren(tree, "2")).toBe(false);
  });

  it("returns false for a missing id", () => {
    expect(pageHasChildren(tree, "missing")).toBe(false);
  });
});
