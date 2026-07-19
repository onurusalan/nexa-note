import { useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { useThemeStore } from "../state/themeStore";
import { useWorkspacePreferencesStore } from "../settings/workspacePreferencesStore";
import type { ContentPosition, FontSize, MotionPreference, PageWidth } from "../settings/workspacePreferences";
import type { ThemePreference } from "../lib/theme";
import { Button } from "../components/ui/Button";
import { ConfirmationDialog } from "../components/ui/ConfirmationDialog";

const THEME_OPTIONS: ReadonlyArray<{ value: ThemePreference; label: string; icon: typeof Sun }> = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
];

const FONT_SIZE_OPTIONS: ReadonlyArray<{ value: FontSize; label: string }> = [
  { value: "small", label: "Small" },
  { value: "default", label: "Default" },
  { value: "large", label: "Large" },
];

const PAGE_WIDTH_OPTIONS: ReadonlyArray<{ value: PageWidth; label: string }> = [
  { value: "narrow", label: "Narrow" },
  { value: "normal", label: "Normal" },
  { value: "wide", label: "Wide" },
  { value: "full", label: "Full" },
];

const CONTENT_POSITION_OPTIONS: ReadonlyArray<{ value: ContentPosition; label: string }> = [
  { value: "centered", label: "Centered" },
  { value: "left", label: "Left aligned" },
];

const MOTION_OPTIONS: ReadonlyArray<{ value: MotionPreference; label: string }> = [
  { value: "system", label: "System" },
  { value: "reduce", label: "Reduce" },
  { value: "full", label: "Full" },
];

/** A labeled row of radio-style pill buttons — the shared shape every preference group in this view uses. */
function PillGroup<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div>
      <span className="mb-2 block text-sm font-medium text-foreground">{label}</span>
      <div
        role="radiogroup"
        aria-label={label}
        className="flex w-fit gap-1 rounded-lg border border-border bg-muted/40 p-1"
      >
        {options.map((option) => {
          const active = value === option.value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(option.value)}
              className={`rounded-md px-3 py-1.5 text-sm transition-colors ${
                active
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Toggle({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex w-fit cursor-pointer items-start gap-3">
      <input
        type="checkbox"
        role="switch"
        aria-checked={checked}
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 h-4 w-4 accent-accent"
      />
      <span>
        <span className="block text-sm font-medium text-foreground">{label}</span>
        {description && <span className="block text-xs text-muted-foreground">{description}</span>}
      </span>
    </label>
  );
}

/**
 * `/settings` — local, device-only preferences. Nothing here is ever
 * written to SQLite or page content: theme lives in its own
 * `localStorage` key (see `src/lib/theme.ts`), everything else in
 * `src/settings/workspacePreferences.ts`'s single namespaced record — see
 * docs/WORKSPACE_PREFERENCES.md. Restoring a backup or moving to another
 * device never carries any of this along, which is correct for settings
 * that describe how *this* device's window looks, not the workspace's
 * actual content.
 */
export function SettingsView() {
  const themePreference = useThemeStore((s) => s.preference);
  const setThemePreference = useThemeStore((s) => s.setPreference);

  const fontSize = useWorkspacePreferencesStore((s) => s.fontSize);
  const setFontSize = useWorkspacePreferencesStore((s) => s.setFontSize);
  const pageWidth = useWorkspacePreferencesStore((s) => s.pageWidth);
  const setPageWidth = useWorkspacePreferencesStore((s) => s.setPageWidth);
  const contentPosition = useWorkspacePreferencesStore((s) => s.contentPosition);
  const setContentPosition = useWorkspacePreferencesStore((s) => s.setContentPosition);
  const sidebarCollapsed = useWorkspacePreferencesStore((s) => s.sidebarCollapsed);
  const setSidebarCollapsed = useWorkspacePreferencesStore((s) => s.setSidebarCollapsed);
  const showBreadcrumbs = useWorkspacePreferencesStore((s) => s.showBreadcrumbs);
  const setShowBreadcrumbs = useWorkspacePreferencesStore((s) => s.setShowBreadcrumbs);
  const spellcheckEnabled = useWorkspacePreferencesStore((s) => s.spellcheckEnabled);
  const setSpellcheckEnabled = useWorkspacePreferencesStore((s) => s.setSpellcheckEnabled);
  const motionPreference = useWorkspacePreferencesStore((s) => s.motionPreference);
  const setMotionPreference = useWorkspacePreferencesStore((s) => s.setMotionPreference);
  const reset = useWorkspacePreferencesStore((s) => s.reset);

  const [resetDialogOpen, setResetDialogOpen] = useState(false);

  return (
    <div className="flex h-full flex-col overflow-y-auto px-8 py-6">
      <h1 className="mb-1 text-2xl font-semibold text-foreground">Settings</h1>
      <p className="mb-6 text-xs text-muted-foreground">
        Preferences are stored on this device only.
      </p>

      <div className="flex max-w-xl flex-col gap-8">
        <section>
          <h2 className="mb-3 text-sm font-semibold text-foreground">Appearance</h2>
          <div className="flex flex-col gap-4">
            <PillGroup label="Theme" options={THEME_OPTIONS} value={themePreference} onChange={setThemePreference} />
            <PillGroup label="Font size" options={FONT_SIZE_OPTIONS} value={fontSize} onChange={setFontSize} />
            <PillGroup label="Page width" options={PAGE_WIDTH_OPTIONS} value={pageWidth} onChange={setPageWidth} />
            <PillGroup
              label="Content position"
              options={CONTENT_POSITION_OPTIONS}
              value={contentPosition}
              onChange={setContentPosition}
            />
          </div>
        </section>

        <section>
          <h2 className="mb-3 text-sm font-semibold text-foreground">Navigation</h2>
          <div className="flex flex-col gap-3">
            <Toggle
              label="Sidebar collapsed by default"
              checked={sidebarCollapsed}
              onChange={setSidebarCollapsed}
            />
            <Toggle
              label="Show breadcrumbs"
              description="Page context stays available to screen readers even when hidden."
              checked={showBreadcrumbs}
              onChange={setShowBreadcrumbs}
            />
          </div>
        </section>

        <section>
          <h2 className="mb-3 text-sm font-semibold text-foreground">Editor</h2>
          <Toggle
            label="Spellcheck"
            description="Applies to the page editor and page titles."
            checked={spellcheckEnabled}
            onChange={setSpellcheckEnabled}
          />
        </section>

        <section>
          <h2 className="mb-3 text-sm font-semibold text-foreground">Accessibility</h2>
          <PillGroup
            label="Motion"
            options={MOTION_OPTIONS}
            value={motionPreference}
            onChange={setMotionPreference}
          />
          <p className="mt-2 max-w-md text-xs text-muted-foreground">
            "Reduce" turns off menu and sidebar animation regardless of your system setting. If
            your system already requests reduced motion, NexaNote always respects that — "Full"
            does not override it.
          </p>
        </section>

        <section>
          <h2 className="mb-3 text-sm font-semibold text-foreground">Reset</h2>
          <Button variant="secondary" size="sm" onClick={() => setResetDialogOpen(true)}>
            Reset workspace preferences
          </Button>
        </section>
      </div>

      <ConfirmationDialog
        open={resetDialogOpen}
        title="Reset workspace preferences?"
        description="Font size, page width, content position, sidebar state, breadcrumbs, spellcheck, and motion return to their defaults. Pages, attachments, versions, and backups will not be affected."
        confirmLabel="Reset"
        onConfirm={() => {
          reset();
          setResetDialogOpen(false);
        }}
        onCancel={() => setResetDialogOpen(false)}
      />
    </div>
  );
}
