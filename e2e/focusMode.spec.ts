import { test, expect } from "@playwright/test";

/**
 * Real-browser (WebKit) coverage for Phase 3: Focus Mode. Session-only
 * state (`src/state/uiStore.ts`'s `focusMode`) — never persisted, never
 * auto-reopened after a reload. Distinct from macOS full-screen mode
 * (not exercised here — Playwright doesn't control the OS window
 * chrome) and from Reading Mode (a separate, later phase). See
 * docs/FOCUS_AND_READING_MODE.md.
 */

test.beforeEach(async ({ page }) => {
  await page.goto("/e2e/fixtures/harness.html");
  await page.waitForSelector("[contenteditable=true]");
});

test("entering Focus Mode hides the sidebar, exiting restores it", async ({ page }) => {
  const sidebar = page.getByRole("navigation", { name: "Page navigation" });
  await expect(sidebar).toBeVisible();

  await page.getByLabel("Enter Focus Mode").click();
  await expect(sidebar).toHaveCount(0);
  await expect(page.locator("[contenteditable=true]")).toBeVisible();

  await page.getByLabel("Exit Focus Mode").click();
  await expect(sidebar).toBeVisible();
});

test("the right details panel is hidden while in Focus Mode", async ({ page }) => {
  await expect(page.getByRole("complementary", { name: "Page details" })).toBeVisible();
  await page.getByLabel("Enter Focus Mode").click();
  await expect(page.getByRole("complementary", { name: "Page details" })).toHaveCount(0);
});

test("Cmd/Ctrl+Shift+F toggles Focus Mode", async ({ page }) => {
  const sidebar = page.getByRole("navigation", { name: "Page navigation" });
  await expect(sidebar).toBeVisible();

  await page.keyboard.press("Meta+Shift+F");
  await expect(sidebar).toHaveCount(0);

  await page.keyboard.press("Meta+Shift+F");
  await expect(sidebar).toBeVisible();
});

test("Escape exits Focus Mode when no dialog is open", async ({ page }) => {
  await page.getByLabel("Enter Focus Mode").click();
  await expect(page.getByRole("navigation", { name: "Page navigation" })).toHaveCount(0);

  await page.keyboard.press("Escape");
  await expect(page.getByRole("navigation", { name: "Page navigation" })).toBeVisible();
});

test("Escape closes an open dialog first, without exiting Focus Mode on the same keypress", async ({
  page,
}) => {
  await page.getByLabel("Enter Focus Mode").click();
  // Version history is still reachable while in Focus Mode (only the
  // sidebar/right panel are hidden, not the page's own header actions).
  await page.getByLabel("Version history").click();
  const panel = page.getByRole("dialog", { name: "Version history" });
  await expect(panel).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  // Focus Mode itself is untouched by that same Escape press.
  await expect(page.getByRole("navigation", { name: "Page navigation" })).toHaveCount(0);
});

test("Focus Mode preserves the active page, editor content, and save status", async ({ page }) => {
  await page.click("[contenteditable=true]");
  await page.keyboard.type("Content that must survive Focus Mode");

  await page.getByLabel("Enter Focus Mode").click();
  await expect(page.locator("[contenteditable=true]")).toContainText(
    "Content that must survive Focus Mode",
  );
  await expect(page.getByRole("status")).toBeVisible();
});

test("switching between light and dark theme works the same while in Focus Mode", async ({ page }) => {
  await page.getByLabel("Enter Focus Mode").click();
  // The sidebar's own Settings link is hidden in Focus Mode, but the
  // theme is still controllable however the app otherwise allows it —
  // exit, switch, re-enter, to prove the mode itself doesn't break theming.
  await page.getByLabel("Exit Focus Mode").click();
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("radio", { name: "Dark" }).click();
  await page.goBack();
  await page.waitForSelector("[contenteditable=true]");

  await page.getByLabel("Enter Focus Mode").click();
  await expect(page.locator("html")).toHaveClass(/dark/);
});

test("Focus Mode does not trigger a save (no autosave from the toggle itself)", async ({ page }) => {
  await expect(page.getByRole("status")).not.toHaveText(/saving/i);
  await page.getByLabel("Enter Focus Mode").click();
  await expect(page.getByRole("status")).not.toHaveText(/saving|unsaved/i);
  await page.getByLabel("Exit Focus Mode").click();
  await expect(page.getByRole("status")).not.toHaveText(/saving|unsaved/i);
});

test("Focus Mode does not persist across a reload", async ({ page }) => {
  await page.getByLabel("Enter Focus Mode").click();
  await expect(page.getByRole("navigation", { name: "Page navigation" })).toHaveCount(0);

  await page.reload();
  await page.waitForSelector("[contenteditable=true]");
  await expect(page.getByRole("navigation", { name: "Page navigation" })).toBeVisible();
});

test("no external network requests occur while toggling Focus Mode", async ({ page }) => {
  const externalRequests: string[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (
      !url.startsWith("http://localhost") &&
      !url.startsWith("http://127.0.0.1") &&
      !url.startsWith("blob:") &&
      !url.startsWith("data:")
    ) {
      externalRequests.push(url);
    }
  });

  await page.getByLabel("Enter Focus Mode").click();
  await page.getByLabel("Exit Focus Mode").click();
  expect(externalRequests).toEqual([]);
});
