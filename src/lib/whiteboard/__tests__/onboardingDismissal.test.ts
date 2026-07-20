import { beforeEach, describe, expect, test } from "vitest";
import { dismissOnboardingForWhiteboard, isOnboardingDismissed } from "../onboardingDismissal";

describe("onboardingDismissal", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  test("a whiteboard with no recorded dismissal is not dismissed", () => {
    expect(isOnboardingDismissed("board-1")).toBe(false);
  });

  test("dismissing a whiteboard makes it report dismissed", () => {
    dismissOnboardingForWhiteboard("board-1");
    expect(isOnboardingDismissed("board-1")).toBe(true);
  });

  test("dismissing one whiteboard does not affect another", () => {
    dismissOnboardingForWhiteboard("board-1");
    expect(isOnboardingDismissed("board-2")).toBe(false);
  });

  test("dismissing the same whiteboard twice does not duplicate the entry", () => {
    dismissOnboardingForWhiteboard("board-1");
    dismissOnboardingForWhiteboard("board-1");
    const raw = JSON.parse(localStorage.getItem("nexanote:dismissed-whiteboard-onboarding") ?? "[]") as string[];
    expect(raw.filter((id) => id === "board-1")).toHaveLength(1);
  });

  test("malformed stored JSON is treated as no dismissals, not an error", () => {
    localStorage.setItem("nexanote:dismissed-whiteboard-onboarding", "{not json");
    expect(isOnboardingDismissed("board-1")).toBe(false);
  });

  test("a non-array stored value is treated as no dismissals", () => {
    localStorage.setItem("nexanote:dismissed-whiteboard-onboarding", JSON.stringify({ foo: "bar" }));
    expect(isOnboardingDismissed("board-1")).toBe(false);
  });

  test("the dismissal list is bounded — oldest entries evict once the cap is exceeded", () => {
    for (let i = 0; i < 305; i += 1) {
      dismissOnboardingForWhiteboard(`board-${i}`);
    }
    expect(isOnboardingDismissed("board-0")).toBe(false);
    expect(isOnboardingDismissed("board-4")).toBe(false);
    expect(isOnboardingDismissed("board-304")).toBe(true);
    const raw = JSON.parse(localStorage.getItem("nexanote:dismissed-whiteboard-onboarding") ?? "[]") as string[];
    expect(raw.length).toBeLessThanOrEqual(300);
  });

  test("re-dismissing an already-dismissed whiteboard refreshes its recency without growing the list", () => {
    dismissOnboardingForWhiteboard("board-1");
    for (let i = 0; i < 299; i += 1) {
      dismissOnboardingForWhiteboard(`board-extra-${i}`);
    }
    // board-1 is now the oldest entry; re-dismissing it should keep it alive
    // past the point where it would otherwise have been evicted.
    dismissOnboardingForWhiteboard("board-1");
    dismissOnboardingForWhiteboard("board-newest");
    expect(isOnboardingDismissed("board-1")).toBe(true);
  });
});
