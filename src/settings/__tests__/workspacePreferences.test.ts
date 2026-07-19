import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_WORKSPACE_PREFERENCES,
  normalizeWorkspacePreferences,
  readStoredWorkspacePreferences,
  writeStoredWorkspacePreferences,
  WORKSPACE_PREFERENCES_STORAGE_KEY,
  type WorkspacePreferences,
} from "../workspacePreferences";

describe("workspacePreferences", () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => window.localStorage.clear());

  it("readStoredWorkspacePreferences returns defaults when nothing is stored", () => {
    expect(readStoredWorkspacePreferences()).toEqual(DEFAULT_WORKSPACE_PREFERENCES);
  });

  it("readStoredWorkspacePreferences returns defaults on corrupt (non-JSON) storage", () => {
    window.localStorage.setItem(WORKSPACE_PREFERENCES_STORAGE_KEY, "{not valid json");
    expect(readStoredWorkspacePreferences()).toEqual(DEFAULT_WORKSPACE_PREFERENCES);
  });

  it("writeStoredWorkspacePreferences then readStoredWorkspacePreferences round-trips", () => {
    const prefs: WorkspacePreferences = {
      ...DEFAULT_WORKSPACE_PREFERENCES,
      fontSize: "large",
      pageWidth: "wide",
    };
    writeStoredWorkspacePreferences(prefs);
    expect(readStoredWorkspacePreferences()).toEqual(prefs);
  });

  it("normalizeWorkspacePreferences falls back to defaults for a non-object value", () => {
    expect(normalizeWorkspacePreferences(null)).toEqual(DEFAULT_WORKSPACE_PREFERENCES);
    expect(normalizeWorkspacePreferences("a string")).toEqual(DEFAULT_WORKSPACE_PREFERENCES);
    expect(normalizeWorkspacePreferences(42)).toEqual(DEFAULT_WORKSPACE_PREFERENCES);
  });

  it("normalizeWorkspacePreferences falls back per-field rather than rejecting the whole record", () => {
    const result = normalizeWorkspacePreferences({
      fontSize: "gigantic", // invalid
      pageWidth: "wide", // valid
      sidebarCollapsed: "yes", // wrong type
      showBreadcrumbs: false, // valid
    });
    expect(result.fontSize).toBe(DEFAULT_WORKSPACE_PREFERENCES.fontSize);
    expect(result.pageWidth).toBe("wide");
    expect(result.sidebarCollapsed).toBe(DEFAULT_WORKSPACE_PREFERENCES.sidebarCollapsed);
    expect(result.showBreadcrumbs).toBe(false);
  });

  it("normalizeWorkspacePreferences strips unknown fields", () => {
    const result = normalizeWorkspacePreferences({
      fontSize: "small",
      futureFieldFromANewerVersion: "should not survive",
    }) as unknown as Record<string, unknown>;
    expect(result.futureFieldFromANewerVersion).toBeUndefined();
  });

  it("normalizeWorkspacePreferences recovers a partial old record (schema migration case)", () => {
    // Simulates a hand-edited or older-format record missing several fields.
    const result = normalizeWorkspacePreferences({ schemaVersion: 1, fontSize: "large" });
    expect(result).toEqual({ ...DEFAULT_WORKSPACE_PREFERENCES, fontSize: "large" });
  });

  it("readStoredWorkspacePreferences recovers from an unknown motionPreference value", () => {
    window.localStorage.setItem(
      WORKSPACE_PREFERENCES_STORAGE_KEY,
      JSON.stringify({ motionPreference: "turbo" }),
    );
    expect(readStoredWorkspacePreferences().motionPreference).toBe(
      DEFAULT_WORKSPACE_PREFERENCES.motionPreference,
    );
  });

  it("defaults contentPosition to 'centered' — the app's existing behavior before this preference existed", () => {
    expect(DEFAULT_WORKSPACE_PREFERENCES.contentPosition).toBe("centered");
  });

  it("round-trips a valid contentPosition", () => {
    const prefs: WorkspacePreferences = { ...DEFAULT_WORKSPACE_PREFERENCES, contentPosition: "left" };
    writeStoredWorkspacePreferences(prefs);
    expect(readStoredWorkspacePreferences().contentPosition).toBe("left");
  });

  it("falls back to 'centered' for an invalid stored contentPosition", () => {
    window.localStorage.setItem(
      WORKSPACE_PREFERENCES_STORAGE_KEY,
      JSON.stringify({ contentPosition: "diagonal" }),
    );
    expect(readStoredWorkspacePreferences().contentPosition).toBe("centered");
  });
});
