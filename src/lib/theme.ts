/**
 * Theme preference is a device-local UI setting, not document data — it
 * lives in `localStorage`, never in SQLite or page content, matching the
 * precedent already set for other UI-only state (see
 * `src/state/uiStore.ts`). This module holds the framework-free core
 * (storage key, resolution logic, DOM application) so both the Zustand
 * store and the anti-flash inline script in `index.html` can share the
 * exact same constants without importing React.
 */

export type ThemePreference = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

export const THEME_STORAGE_KEY = "nexanote:theme";

const VALID_PREFERENCES: ReadonlySet<string> = new Set(["light", "dark", "system"]);

export function isThemePreference(value: unknown): value is ThemePreference {
  return typeof value === "string" && VALID_PREFERENCES.has(value);
}

export function readStoredThemePreference(): ThemePreference {
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (isThemePreference(raw)) return raw;
  } catch {
    // localStorage unavailable (e.g. disabled) — fall back to system.
  }
  return "system";
}

export function writeStoredThemePreference(preference: ThemePreference): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Best-effort only; the in-memory store still reflects the choice for
    // this session even if persistence fails.
  }
}

export function systemPrefersDark(): boolean {
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function resolveTheme(preference: ThemePreference): ResolvedTheme {
  if (preference === "system") return systemPrefersDark() ? "dark" : "light";
  return preference;
}

/** Applies (or removes) the `dark` class on `<html>` — the single DOM effect every theme change produces. */
export function applyResolvedTheme(resolved: ResolvedTheme): void {
  document.documentElement.classList.toggle("dark", resolved === "dark");
}
