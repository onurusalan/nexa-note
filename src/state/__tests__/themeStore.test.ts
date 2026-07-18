import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { THEME_STORAGE_KEY } from "../../lib/theme";

/**
 * `themeStore.ts` does real work at module-load time (reads localStorage,
 * resolves the initial theme, subscribes to `matchMedia`'s "change"
 * event), so each test needs its own fresh module instance with its own
 * controllable `matchMedia` mock — reusing the cached singleton across
 * tests would leak the previous test's OS-preference subscription.
 */
async function freshThemeStore(initialMatches: boolean) {
  vi.resetModules();
  const target = new EventTarget() as EventTarget & { matches: boolean };
  target.matches = initialMatches;
  window.matchMedia = vi.fn().mockReturnValue(target) as unknown as typeof window.matchMedia;
  const mod = await import("../themeStore");
  return { useThemeStore: mod.useThemeStore, mediaTarget: target };
}

describe("themeStore", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove("dark");
  });
  afterEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove("dark");
  });

  it("defaults to 'system' with no stored preference, resolved from the OS setting", async () => {
    const { useThemeStore } = await freshThemeStore(false);
    expect(useThemeStore.getState().preference).toBe("system");
    expect(useThemeStore.getState().resolved).toBe("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("setPreference('dark') persists to localStorage, resolves, and applies the dark class", async () => {
    const { useThemeStore } = await freshThemeStore(false);
    useThemeStore.getState().setPreference("dark");
    expect(useThemeStore.getState().resolved).toBe("dark");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("theme preference is stored only under its own localStorage key — nothing else is written", async () => {
    const { useThemeStore } = await freshThemeStore(false);
    useThemeStore.getState().setPreference("dark");
    expect(window.localStorage.length).toBe(1);
    expect(window.localStorage.key(0)).toBe(THEME_STORAGE_KEY);
  });

  it("an OS theme change updates resolved theme while preference is 'system'", async () => {
    const { useThemeStore, mediaTarget } = await freshThemeStore(false);
    expect(useThemeStore.getState().resolved).toBe("light");

    mediaTarget.matches = true;
    mediaTarget.dispatchEvent(new Event("change"));

    expect(useThemeStore.getState().resolved).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("an OS theme change never overrides an explicit light/dark preference", async () => {
    const { useThemeStore, mediaTarget } = await freshThemeStore(false);
    useThemeStore.getState().setPreference("light");

    mediaTarget.matches = true;
    mediaTarget.dispatchEvent(new Event("change"));

    expect(useThemeStore.getState().preference).toBe("light");
    expect(useThemeStore.getState().resolved).toBe("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });
});
