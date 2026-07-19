import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useWorkspacePreferencesStore } from "../workspacePreferencesStore";
import {
  DEFAULT_WORKSPACE_PREFERENCES,
  WORKSPACE_PREFERENCES_STORAGE_KEY,
} from "../workspacePreferences";

describe("workspacePreferencesStore", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute("data-motion");
    useWorkspacePreferencesStore.setState({ ...DEFAULT_WORKSPACE_PREFERENCES });
  });
  afterEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute("data-motion");
  });

  it("setFontSize updates state and persists to localStorage", () => {
    useWorkspacePreferencesStore.getState().setFontSize("large");
    expect(useWorkspacePreferencesStore.getState().fontSize).toBe("large");
    const stored = JSON.parse(window.localStorage.getItem(WORKSPACE_PREFERENCES_STORAGE_KEY)!);
    expect(stored.fontSize).toBe("large");
  });

  it("setPageWidth updates state independently of other fields", () => {
    useWorkspacePreferencesStore.getState().setFontSize("small");
    useWorkspacePreferencesStore.getState().setPageWidth("wide");
    expect(useWorkspacePreferencesStore.getState().fontSize).toBe("small");
    expect(useWorkspacePreferencesStore.getState().pageWidth).toBe("wide");
  });

  it("toggleSidebarCollapsed flips and persists the value", () => {
    expect(useWorkspacePreferencesStore.getState().sidebarCollapsed).toBe(false);
    useWorkspacePreferencesStore.getState().toggleSidebarCollapsed();
    expect(useWorkspacePreferencesStore.getState().sidebarCollapsed).toBe(true);
    const stored = JSON.parse(window.localStorage.getItem(WORKSPACE_PREFERENCES_STORAGE_KEY)!);
    expect(stored.sidebarCollapsed).toBe(true);
  });

  it("setMotionPreference('reduce') sets data-motion on <html>", () => {
    useWorkspacePreferencesStore.getState().setMotionPreference("reduce");
    expect(document.documentElement.getAttribute("data-motion")).toBe("reduce");
  });

  it("setMotionPreference('system' | 'full') leaves data-motion absent", () => {
    useWorkspacePreferencesStore.getState().setMotionPreference("reduce");
    useWorkspacePreferencesStore.getState().setMotionPreference("full");
    expect(document.documentElement.hasAttribute("data-motion")).toBe(false);

    useWorkspacePreferencesStore.getState().setMotionPreference("reduce");
    useWorkspacePreferencesStore.getState().setMotionPreference("system");
    expect(document.documentElement.hasAttribute("data-motion")).toBe(false);
  });

  it("reset restores every field to its default and persists it", () => {
    useWorkspacePreferencesStore.getState().setFontSize("large");
    useWorkspacePreferencesStore.getState().setPageWidth("wide");
    useWorkspacePreferencesStore.getState().setSidebarCollapsed(true);
    useWorkspacePreferencesStore.getState().setMotionPreference("reduce");
    useWorkspacePreferencesStore.getState().setContentPosition("left");

    useWorkspacePreferencesStore.getState().reset();

    expect(useWorkspacePreferencesStore.getState()).toMatchObject(DEFAULT_WORKSPACE_PREFERENCES);
    expect(document.documentElement.hasAttribute("data-motion")).toBe(false);
    const stored = JSON.parse(window.localStorage.getItem(WORKSPACE_PREFERENCES_STORAGE_KEY)!);
    expect(stored).toEqual(DEFAULT_WORKSPACE_PREFERENCES);
  });

  it("setContentPosition updates state independently of other fields and persists", () => {
    useWorkspacePreferencesStore.getState().setPageWidth("wide");
    useWorkspacePreferencesStore.getState().setContentPosition("left");
    expect(useWorkspacePreferencesStore.getState().pageWidth).toBe("wide");
    expect(useWorkspacePreferencesStore.getState().contentPosition).toBe("left");
    const stored = JSON.parse(window.localStorage.getItem(WORKSPACE_PREFERENCES_STORAGE_KEY)!);
    expect(stored.contentPosition).toBe("left");
  });

  it("changing contentPosition does not touch any page-content-related state (no autosave/version/recovery hook exists to trigger)", () => {
    // Workspace preferences are a pure localStorage-backed Zustand store
    // with no SQLite/repository dependency at all — there is nothing here
    // that *could* create an autosave, a page version, or a recovery
    // draft, or bump a page's updated_at. Asserting the store's own
    // surface has no such side channel.
    const before = { ...useWorkspacePreferencesStore.getState() };
    useWorkspacePreferencesStore.getState().setContentPosition("left");
    const after = useWorkspacePreferencesStore.getState();
    expect(after.contentPosition).toBe("left");
    expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort());
  });

  it("workspace preferences are stored only under their own localStorage key", () => {
    useWorkspacePreferencesStore.getState().setFontSize("large");
    expect(window.localStorage.length).toBe(1);
    expect(window.localStorage.key(0)).toBe(WORKSPACE_PREFERENCES_STORAGE_KEY);
  });
});
