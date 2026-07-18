import { Monitor, Moon, Sun } from "lucide-react";
import { useThemeStore } from "../state/themeStore";
import type { ThemePreference } from "../lib/theme";

const THEME_OPTIONS: ReadonlyArray<{ value: ThemePreference; label: string; icon: typeof Sun }> = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
];

/**
 * `/settings` — local, device-only preferences. Nothing here is ever
 * written to SQLite or page content; the theme preference lives in
 * `localStorage` only (see src/lib/theme.ts) — restarting on a different
 * machine, or restoring a backup, never carries it along, which is
 * correct for a purely cosmetic per-device setting.
 */
export function SettingsView() {
  const preference = useThemeStore((s) => s.preference);
  const setPreference = useThemeStore((s) => s.setPreference);

  return (
    <div className="flex h-full flex-col overflow-y-auto px-8 py-6">
      <h1 className="mb-1 text-2xl font-semibold text-foreground">Settings</h1>
      <p className="mb-6 text-xs text-muted-foreground">
        Preferences are stored on this device only.
      </p>

      <section>
        <h2 className="mb-2 text-sm font-medium text-foreground">Theme</h2>
        <div
          role="radiogroup"
          aria-label="Theme"
          className="flex w-fit gap-1 rounded-lg border border-border bg-muted/40 p-1"
        >
          {THEME_OPTIONS.map(({ value, label, icon: Icon }) => {
            const active = preference === value;
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setPreference(value)}
                className={`flex items-center gap-2 rounded-md px-3 py-1.5 text-sm transition-colors
                  ${
                    active
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
              >
                <Icon aria-hidden="true" size={15} />
                {label}
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
