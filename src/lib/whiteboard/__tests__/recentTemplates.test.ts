import { beforeEach, describe, expect, it } from "vitest";
import { getRecentTemplateIds, pruneRecentTemplateIds, recordRecentTemplateId } from "../recentTemplates";

describe("recentTemplates", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("starts empty", () => {
    expect(getRecentTemplateIds()).toEqual([]);
  });

  it("records an id and returns it most-recent-first", () => {
    recordRecentTemplateId("kanban-board");
    recordRecentTemplateId("flowchart-starter");
    expect(getRecentTemplateIds()).toEqual(["flowchart-starter", "kanban-board"]);
  });

  it("moves a re-used id to the front instead of duplicating it", () => {
    recordRecentTemplateId("kanban-board");
    recordRecentTemplateId("flowchart-starter");
    recordRecentTemplateId("kanban-board");
    expect(getRecentTemplateIds()).toEqual(["kanban-board", "flowchart-starter"]);
  });

  it("caps history at a bounded length", () => {
    for (let i = 0; i < 12; i += 1) recordRecentTemplateId(`template-${i}`);
    expect(getRecentTemplateIds().length).toBeLessThanOrEqual(8);
    expect(getRecentTemplateIds()[0]).toBe("template-11");
  });

  it("never throws on corrupted storage content", () => {
    localStorage.setItem("nexanote:recent-whiteboard-templates", "{not json");
    expect(() => getRecentTemplateIds()).not.toThrow();
    expect(getRecentTemplateIds()).toEqual([]);
  });

  it("works for both built-in slugs and user-template UUIDs", () => {
    recordRecentTemplateId("kanban-board");
    recordRecentTemplateId("3f8e9c2a-1234-4abc-8def-000000000001");
    expect(getRecentTemplateIds()).toEqual(["3f8e9c2a-1234-4abc-8def-000000000001", "kanban-board"]);
  });
});

describe("pruneRecentTemplateIds", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("removes an id no longer present in the valid set", () => {
    recordRecentTemplateId("kanban-board");
    recordRecentTemplateId("deleted-user-template");
    const pruned = pruneRecentTemplateIds(new Set(["kanban-board"]));
    expect(pruned).toEqual(["kanban-board"]);
    expect(getRecentTemplateIds()).toEqual(["kanban-board"]);
  });

  it("keeps everything when all ids are still valid", () => {
    recordRecentTemplateId("kanban-board");
    recordRecentTemplateId("flowchart-starter");
    const pruned = pruneRecentTemplateIds(new Set(["kanban-board", "flowchart-starter"]));
    expect(pruned).toEqual(["flowchart-starter", "kanban-board"]);
  });
});
