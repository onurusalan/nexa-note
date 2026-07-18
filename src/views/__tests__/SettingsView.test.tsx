import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SettingsView } from "../SettingsView";
import { THEME_STORAGE_KEY } from "../../lib/theme";
import { useWorkspacePreferencesStore } from "../../settings/workspacePreferencesStore";
import {
  DEFAULT_WORKSPACE_PREFERENCES,
  WORKSPACE_PREFERENCES_STORAGE_KEY,
} from "../../settings/workspacePreferences";

function themeGroup() {
  return screen.getByRole("radiogroup", { name: "Theme" });
}
function fontSizeGroup() {
  return screen.getByRole("radiogroup", { name: "Font size" });
}
function pageWidthGroup() {
  return screen.getByRole("radiogroup", { name: "Page width" });
}
function motionGroup() {
  return screen.getByRole("radiogroup", { name: "Motion" });
}

describe("SettingsView", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove("dark");
    document.documentElement.removeAttribute("data-motion");
    useWorkspacePreferencesStore.setState({ ...DEFAULT_WORKSPACE_PREFERENCES });
  });
  afterEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove("dark");
    document.documentElement.removeAttribute("data-motion");
  });

  it("shows System selected by default with no stored preference", () => {
    render(<SettingsView />);
    const systemOption = within(themeGroup()).getByRole("radio", { name: "System" });
    expect(systemOption).toHaveAttribute("aria-checked", "true");
  });

  it("clicking Dark selects it, persists it, and applies the dark class", async () => {
    const user = userEvent.setup();
    render(<SettingsView />);

    await user.click(within(themeGroup()).getByRole("radio", { name: "Dark" }));

    expect(within(themeGroup()).getByRole("radio", { name: "Dark" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(within(themeGroup()).getByRole("radio", { name: "Light" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("switching back to Light removes the dark class", async () => {
    const user = userEvent.setup();
    render(<SettingsView />);

    await user.click(within(themeGroup()).getByRole("radio", { name: "Dark" }));
    await user.click(within(themeGroup()).getByRole("radio", { name: "Light" }));

    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
  });

  it("shows Default font size and Normal page width selected by default", () => {
    render(<SettingsView />);
    expect(within(fontSizeGroup()).getByRole("radio", { name: "Default" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(within(pageWidthGroup()).getByRole("radio", { name: "Normal" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it("clicking Large font size persists it", async () => {
    const user = userEvent.setup();
    render(<SettingsView />);

    await user.click(within(fontSizeGroup()).getByRole("radio", { name: "Large" }));

    expect(within(fontSizeGroup()).getByRole("radio", { name: "Large" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    const stored = JSON.parse(window.localStorage.getItem(WORKSPACE_PREFERENCES_STORAGE_KEY)!);
    expect(stored.fontSize).toBe("large");
  });

  it("clicking Wide page width persists it", async () => {
    const user = userEvent.setup();
    render(<SettingsView />);

    await user.click(within(pageWidthGroup()).getByRole("radio", { name: "Wide" }));

    const stored = JSON.parse(window.localStorage.getItem(WORKSPACE_PREFERENCES_STORAGE_KEY)!);
    expect(stored.pageWidth).toBe("wide");
  });

  it("toggling 'Show breadcrumbs' off persists it", async () => {
    const user = userEvent.setup();
    render(<SettingsView />);

    await user.click(screen.getByRole("switch", { name: /show breadcrumbs/i }));

    const stored = JSON.parse(window.localStorage.getItem(WORKSPACE_PREFERENCES_STORAGE_KEY)!);
    expect(stored.showBreadcrumbs).toBe(false);
  });

  it("toggling Spellcheck off persists it", async () => {
    const user = userEvent.setup();
    render(<SettingsView />);

    await user.click(screen.getByRole("switch", { name: /spellcheck/i }));

    const stored = JSON.parse(window.localStorage.getItem(WORKSPACE_PREFERENCES_STORAGE_KEY)!);
    expect(stored.spellcheckEnabled).toBe(false);
  });

  it("selecting Reduce motion applies the data-motion attribute", async () => {
    const user = userEvent.setup();
    render(<SettingsView />);

    await user.click(within(motionGroup()).getByRole("radio", { name: "Reduce" }));

    expect(document.documentElement.getAttribute("data-motion")).toBe("reduce");
  });

  it("resetting workspace preferences requires confirmation and restores defaults", async () => {
    const user = userEvent.setup();
    render(<SettingsView />);

    await user.click(within(fontSizeGroup()).getByRole("radio", { name: "Large" }));
    await user.click(screen.getByRole("button", { name: "Reset workspace preferences" }));

    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(
      screen.getByText(/pages, attachments, versions, and backups will not be affected/i),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Reset" }));

    expect(within(fontSizeGroup()).getByRole("radio", { name: "Default" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    const stored = JSON.parse(window.localStorage.getItem(WORKSPACE_PREFERENCES_STORAGE_KEY)!);
    expect(stored.fontSize).toBe("default");
  });

  it("cancelling the reset dialog leaves preferences unchanged", async () => {
    const user = userEvent.setup();
    render(<SettingsView />);

    await user.click(within(fontSizeGroup()).getByRole("radio", { name: "Large" }));
    await user.click(screen.getByRole("button", { name: "Reset workspace preferences" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(within(fontSizeGroup()).getByRole("radio", { name: "Large" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });
});
