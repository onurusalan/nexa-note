import { afterEach, describe, expect, it, vi } from "vitest";
import {
  notifyAudioStarted,
  notifyAudioStopped,
  pauseActiveAudio,
  resetAudioPlaybackCoordinatorForTests,
} from "../audioPlaybackCoordinator";

function fakeAudioElement(paused = true): HTMLAudioElement {
  return { paused, pause: vi.fn(function (this: { paused: boolean }) {
    this.paused = true;
  }) } as unknown as HTMLAudioElement;
}

describe("audioPlaybackCoordinator", () => {
  afterEach(() => resetAudioPlaybackCoordinatorForTests());

  it("pauses the previously playing element when a new one starts", () => {
    const first = fakeAudioElement(false);
    const second = fakeAudioElement(false);

    notifyAudioStarted(first);
    notifyAudioStarted(second);

    expect(first.pause).toHaveBeenCalledTimes(1);
    expect(second.pause).not.toHaveBeenCalled();
  });

  it("does not pause an element starting itself (no-op for the same element)", () => {
    const el = fakeAudioElement(false);
    notifyAudioStarted(el);
    notifyAudioStarted(el);
    expect(el.pause).not.toHaveBeenCalled();
  });

  it("notifyAudioStopped clears the active element so a later notifyAudioStarted for a third element does not pause a stale reference", () => {
    const first = fakeAudioElement(false);
    const second = fakeAudioElement(false);
    notifyAudioStarted(first);
    notifyAudioStopped(first);
    notifyAudioStarted(second);
    expect(second.pause).not.toHaveBeenCalled();
  });

  it("pauseActiveAudio pauses whatever is currently playing", () => {
    const el = fakeAudioElement(false);
    notifyAudioStarted(el);
    pauseActiveAudio();
    expect(el.pause).toHaveBeenCalledTimes(1);
  });

  it("pauseActiveAudio is a no-op when nothing is playing", () => {
    expect(() => pauseActiveAudio()).not.toThrow();
  });

  it("pauseActiveAudio does not call pause twice on an already-paused element", () => {
    const el = fakeAudioElement(true); // starts "playing" in our tracking even though .paused is already true in this fake
    notifyAudioStarted(el);
    pauseActiveAudio();
    expect(el.pause).not.toHaveBeenCalled();
  });
});
