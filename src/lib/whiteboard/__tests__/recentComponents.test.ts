import { beforeEach, describe, expect, it } from "vitest";
import { getRecentComponentIds, recordRecentComponentId } from "../recentComponents";

describe("recentComponents", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("starts empty", () => {
    expect(getRecentComponentIds()).toEqual([]);
  });

  it("records an id and returns it most-recent-first", () => {
    recordRecentComponentId("task-card");
    recordRecentComponentId("decision-node");
    expect(getRecentComponentIds()).toEqual(["decision-node", "task-card"]);
  });

  it("moves a re-used id to the front instead of duplicating it", () => {
    recordRecentComponentId("task-card");
    recordRecentComponentId("decision-node");
    recordRecentComponentId("task-card");
    expect(getRecentComponentIds()).toEqual(["task-card", "decision-node"]);
  });

  it("caps history at a bounded length", () => {
    for (let i = 0; i < 10; i += 1) recordRecentComponentId(`component-${i}`);
    expect(getRecentComponentIds().length).toBeLessThanOrEqual(6);
    expect(getRecentComponentIds()[0]).toBe("component-9");
  });

  it("never throws on corrupted storage content", () => {
    localStorage.setItem("nexanote:recent-whiteboard-components", "{not json");
    expect(() => getRecentComponentIds()).not.toThrow();
    expect(getRecentComponentIds()).toEqual([]);
  });
});
