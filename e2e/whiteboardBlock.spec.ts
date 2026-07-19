import { test, expect } from "@playwright/test";

/**
 * Real-browser (WebKit) coverage for the embedded whiteboard block
 * (`src/lib/blocks/whiteboardBlock.tsx`) — inserting it via the slash
 * menu, creating a new whiteboard from the placeholder, and opening the
 * full editor from the resulting preview card. See
 * docs/WHITEBOARD_ARCHITECTURE.md "Embedded Whiteboard Block".
 */

test("slash menu inserts a whiteboard block, creating a new whiteboard opens the full editor", async ({
  page,
}) => {
  await page.goto("/e2e/fixtures/harness.html");
  await page.click("[contenteditable=true]");
  await page.keyboard.type("/whiteboard");

  const menu = page.locator("#bn-suggestion-menu");
  await expect(menu).toBeVisible();
  await expect(menu.locator('[role="option"]').first()).toContainText(/whiteboard/i);
  await page.keyboard.press("Enter");

  await expect(page.getByText("Embed a whiteboard")).toBeVisible();
  await page.getByRole("button", { name: /create new whiteboard/i }).click();

  await expect(page.getByText("Whiteboard — click to open")).toBeVisible({ timeout: 5000 });
  await page.getByRole("button", { name: /whiteboard — click to open/i }).click();

  await expect(page).toHaveURL(/#\/whiteboards\//);
  await expect(page.getByText("Drawing canvas")).toBeVisible({ timeout: 10000 });
});

test("choosing an existing whiteboard embeds it without creating a new one", async ({ page }) => {
  await page.goto("/e2e/fixtures/harness.html");

  // First block: creates a real, independent whiteboard — the picker in
  // the second block below has something real (not a stub) to choose.
  await page.click("[contenteditable=true]");
  await page.keyboard.type("/whiteboard");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Embed a whiteboard")).toBeVisible();
  await page.getByRole("button", { name: /create new whiteboard/i }).click();
  await expect(page.getByText("Whiteboard — click to open")).toBeVisible({ timeout: 5000 });

  // Second block, on a new line: chooses the whiteboard the first block
  // just created instead of making another one.
  await page.keyboard.press("Enter");
  await page.keyboard.type("/whiteboard");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Embed a whiteboard")).toBeVisible();
  await page.getByRole("button", { name: /choose existing/i }).click();

  await expect(page.getByRole("heading", { name: "Embed a whiteboard" })).toBeVisible();
  await page.getByRole("button", { name: "Untitled Whiteboard", exact: true }).click();

  await expect(page.getByRole("heading", { name: "Embed a whiteboard" })).toHaveCount(0);
  // Both blocks now show the same embedded whiteboard card — exactly one
  // new whiteboard was ever created (the picker reused it, not a second
  // "Create new whiteboard" click).
  await expect(page.getByText("Whiteboard — click to open")).toHaveCount(2);
});
