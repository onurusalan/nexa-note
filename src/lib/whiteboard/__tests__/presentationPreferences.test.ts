import { afterEach, beforeEach, describe, expect, test } from "vitest";
import {
  DEFAULT_PRESENTATION_PREFERENCES,
  __resetPresentationPreferencesForTests,
  readPresentationPreferences,
  sanitizePresentationPreferences,
  writePresentationPreferences,
} from "../presentationPreferences";

beforeEach(() => {
  __resetPresentationPreferencesForTests();
});
afterEach(() => {
  __resetPresentationPreferencesForTests();
});

describe("readPresentationPreferences", () => {
  test("returns defaults for a whiteboard with nothing stored", () => {
    expect(readPresentationPreferences("wb-1")).toEqual({ ...DEFAULT_PRESENTATION_PREFERENCES, customFrameOrder: [] });
  });

  test("falls back to defaults for malformed stored JSON", () => {
    localStorage.setItem("nexanote:whiteboard-presentation-preferences", "{not json");
    expect(readPresentationPreferences("wb-1")).toEqual({ ...DEFAULT_PRESENTATION_PREFERENCES, customFrameOrder: [] });
  });

  test("falls back to defaults for a non-array stored value", () => {
    localStorage.setItem("nexanote:whiteboard-presentation-preferences", JSON.stringify({ not: "an array" }));
    expect(readPresentationPreferences("wb-1")).toEqual({ ...DEFAULT_PRESENTATION_PREFERENCES, customFrameOrder: [] });
  });

  test("falls back to defaults for a corrupt individual entry (missing whiteboardId)", () => {
    localStorage.setItem("nexanote:whiteboard-presentation-preferences", JSON.stringify([{ transitionMode: "instant" }]));
    expect(readPresentationPreferences("wb-1").transitionMode).toBe("smooth");
  });

  test("falls back to a valid transitionMode default when the stored value is invalid", () => {
    writePresentationPreferences("wb-1", { transitionMode: "instant" });
    const raw = JSON.parse(localStorage.getItem("nexanote:whiteboard-presentation-preferences")!);
    raw[0].transitionMode = "sideways";
    localStorage.setItem("nexanote:whiteboard-presentation-preferences", JSON.stringify(raw));
    expect(readPresentationPreferences("wb-1").transitionMode).toBe("smooth");
  });
});

describe("writePresentationPreferences", () => {
  test("persists and reads back a full preference set", () => {
    writePresentationPreferences("wb-1", {
      includeOverview: true,
      transitionMode: "instant",
      customFrameOrder: ["f2", "f1"],
      lastStartFrameId: "f2",
    });
    expect(readPresentationPreferences("wb-1")).toEqual({
      includeOverview: true,
      transitionMode: "instant",
      customFrameOrder: ["f2", "f1"],
      lastStartFrameId: "f2",
    });
  });

  test("per-whiteboard isolation — writing for one whiteboard never affects another", () => {
    writePresentationPreferences("wb-1", { transitionMode: "instant" });
    writePresentationPreferences("wb-2", { transitionMode: "smooth" });
    expect(readPresentationPreferences("wb-1").transitionMode).toBe("instant");
    expect(readPresentationPreferences("wb-2").transitionMode).toBe("smooth");
  });

  test("a partial update merges onto the existing entry rather than resetting it", () => {
    writePresentationPreferences("wb-1", { includeOverview: true, customFrameOrder: ["a", "b"] });
    writePresentationPreferences("wb-1", { transitionMode: "instant" });
    const prefs = readPresentationPreferences("wb-1");
    expect(prefs.includeOverview).toBe(true);
    expect(prefs.customFrameOrder).toEqual(["a", "b"]);
    expect(prefs.transitionMode).toBe("instant");
  });

  test("bounded storage — the oldest entry is evicted once the cap is exceeded", () => {
    for (let i = 0; i < 205; i += 1) {
      writePresentationPreferences(`wb-${i}`, { transitionMode: "instant" });
    }
    const raw = JSON.parse(localStorage.getItem("nexanote:whiteboard-presentation-preferences")!) as unknown[];
    expect(raw.length).toBeLessThanOrEqual(200);
    // The very first written entry ("wb-0") should have been evicted first.
    expect(readPresentationPreferences("wb-0")).toEqual({ ...DEFAULT_PRESENTATION_PREFERENCES, customFrameOrder: [] });
    expect(readPresentationPreferences("wb-204").transitionMode).toBe("instant");
  });
});

describe("sanitizePresentationPreferences", () => {
  test("drops stale frame ids from the custom order", () => {
    const prefs = { ...DEFAULT_PRESENTATION_PREFERENCES, customFrameOrder: ["a", "deleted", "b"] };
    const sanitized = sanitizePresentationPreferences(prefs, new Set(["a", "b"]));
    expect(sanitized.customFrameOrder).toEqual(["a", "b"]);
  });

  test("drops duplicate frame ids from the custom order", () => {
    const prefs = { ...DEFAULT_PRESENTATION_PREFERENCES, customFrameOrder: ["a", "a", "b"] };
    const sanitized = sanitizePresentationPreferences(prefs, new Set(["a", "b"]));
    expect(sanitized.customFrameOrder).toEqual(["a", "b"]);
  });

  test("clears lastStartFrameId when it no longer refers to a live frame", () => {
    const prefs = { ...DEFAULT_PRESENTATION_PREFERENCES, lastStartFrameId: "gone" };
    const sanitized = sanitizePresentationPreferences(prefs, new Set(["a"]));
    expect(sanitized.lastStartFrameId).toBeNull();
  });

  test("keeps a still-valid lastStartFrameId", () => {
    const prefs = { ...DEFAULT_PRESENTATION_PREFERENCES, lastStartFrameId: "a" };
    const sanitized = sanitizePresentationPreferences(prefs, new Set(["a"]));
    expect(sanitized.lastStartFrameId).toBe("a");
  });
});
