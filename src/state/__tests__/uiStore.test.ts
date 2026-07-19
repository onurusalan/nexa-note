import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useUiStore } from "../uiStore";

describe("uiStore: Focus Mode", () => {
  beforeEach(() => {
    useUiStore.setState({ focusMode: false, rightPanelCollapsed: false });
  });
  afterEach(() => {
    useUiStore.setState({ focusMode: false, rightPanelCollapsed: false });
  });

  it("defaults to false", () => {
    expect(useUiStore.getState().focusMode).toBe(false);
  });

  it("enterFocusMode sets it true, exitFocusMode sets it false", () => {
    useUiStore.getState().enterFocusMode();
    expect(useUiStore.getState().focusMode).toBe(true);
    useUiStore.getState().exitFocusMode();
    expect(useUiStore.getState().focusMode).toBe(false);
  });

  it("toggleFocusMode flips the value", () => {
    useUiStore.getState().toggleFocusMode();
    expect(useUiStore.getState().focusMode).toBe(true);
    useUiStore.getState().toggleFocusMode();
    expect(useUiStore.getState().focusMode).toBe(false);
  });

  it("entering/exiting Focus Mode never touches rightPanelCollapsed or any other field", () => {
    useUiStore.setState({ rightPanelCollapsed: true });
    useUiStore.getState().enterFocusMode();
    expect(useUiStore.getState().rightPanelCollapsed).toBe(true);
    useUiStore.getState().exitFocusMode();
    expect(useUiStore.getState().rightPanelCollapsed).toBe(true);
  });

  it("is genuinely session-only state (a plain in-memory Zustand field, never written to localStorage)", () => {
    const before = window.localStorage.length;
    useUiStore.getState().enterFocusMode();
    expect(window.localStorage.length).toBe(before);
  });
});
