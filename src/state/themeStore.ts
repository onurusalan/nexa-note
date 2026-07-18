import { create } from "zustand";
import {
  applyResolvedTheme,
  readStoredThemePreference,
  resolveTheme,
  writeStoredThemePreference,
  type ResolvedTheme,
  type ThemePreference,
} from "../lib/theme";

interface ThemeState {
  preference: ThemePreference;
  resolved: ResolvedTheme;
  setPreference: (preference: ThemePreference) => void;
}

const initialPreference = readStoredThemePreference();
const initialResolved = resolveTheme(initialPreference);
// The anti-flash inline script in index.html already applied the class
// before this module ever runs; re-applying here is a harmless no-op in
// the normal case and the correctness fallback if that script didn't run
// (e.g. under a test environment with no real document).
applyResolvedTheme(initialResolved);

export const useThemeStore = create<ThemeState>((set) => ({
  preference: initialPreference,
  resolved: initialResolved,

  setPreference: (preference) => {
    writeStoredThemePreference(preference);
    const resolved = resolveTheme(preference);
    applyResolvedTheme(resolved);
    set({ preference, resolved });
  },
}));

// System-theme changes only matter while the user's preference is
// "system" — re-resolve and re-apply on each change, but never touch
// `preference` itself (an explicit light/dark choice must never be
// silently overridden by an OS change).
if (typeof window !== "undefined" && window.matchMedia) {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const handleChange = () => {
    const { preference } = useThemeStore.getState();
    if (preference !== "system") return;
    const resolved = resolveTheme(preference);
    applyResolvedTheme(resolved);
    useThemeStore.setState({ resolved });
  };
  media.addEventListener("change", handleChange);
}
