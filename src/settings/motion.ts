import type { MotionPreference } from "./workspacePreferences";

/**
 * Applies the explicit "Reduce motion" workspace preference as a
 * `data-motion` attribute on `<html>` — see docs/WORKSPACE_PREFERENCES.md
 * "Motion" for why "system" and "full" both leave the attribute absent
 * (relying on the `@media (prefers-reduced-motion: reduce)` rules already
 * in `src/App.css` rather than duplicating OS-preference detection with a
 * second `matchMedia` listener, and why "full" deliberately never forces
 * motion back on against an OS-level reduced-motion request).
 */
export function applyMotionPreference(preference: MotionPreference): void {
  if (preference === "reduce") {
    document.documentElement.setAttribute("data-motion", "reduce");
  } else {
    document.documentElement.removeAttribute("data-motion");
  }
}
