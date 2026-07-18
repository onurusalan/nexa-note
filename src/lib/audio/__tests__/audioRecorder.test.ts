import { describe, expect, it } from "vitest";
import { isRecorderStateTerminal, pickSupportedMimeType } from "../audioRecorder";

describe("pickSupportedMimeType", () => {
  it("prefers audio/mp4 when supported", () => {
    const supported = new Set(["audio/mp4", "audio/webm"]);
    expect(pickSupportedMimeType((type) => supported.has(type))).toBe("audio/mp4");
  });

  it("falls back to audio/webm when mp4 isn't supported", () => {
    const supported = new Set(["audio/webm"]);
    expect(pickSupportedMimeType((type) => supported.has(type))).toBe("audio/webm");
  });

  it("falls back to audio/ogg when neither mp4 nor webm is supported", () => {
    const supported = new Set(["audio/ogg"]);
    expect(pickSupportedMimeType((type) => supported.has(type))).toBe("audio/ogg");
  });

  it("returns null when nothing is supported", () => {
    expect(pickSupportedMimeType(() => false)).toBeNull();
  });
});

describe("isRecorderStateTerminal", () => {
  it("treats saved/failed/unavailable as terminal", () => {
    expect(isRecorderStateTerminal("saved")).toBe(true);
    expect(isRecorderStateTerminal("failed")).toBe(true);
    expect(isRecorderStateTerminal("unavailable")).toBe(true);
  });

  it("treats every other state as non-terminal", () => {
    for (const state of [
      "idle",
      "requesting_permission",
      "recording",
      "stopping",
      "preview",
      "saving",
      "discarding",
      "permission_denied",
    ] as const) {
      expect(isRecorderStateTerminal(state)).toBe(false);
    }
  });
});
