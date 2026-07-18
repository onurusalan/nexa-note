import { test, expect } from "@playwright/test";

/**
 * Real-browser (WebKit) regression coverage for the Phase 2B slash-menu
 * keyboard bug. jsdom cannot reproduce this: the actual defect was a
 * missing CSS rule (Tailwind never scanned `node_modules/@blocknote/*`),
 * which only a real layout/style engine can catch — a jsdom test asserting
 * on `aria-selected` alone would have passed even with the bug present,
 * since the underlying selection *state* was always correct; only its
 * visual representation was missing. See docs/EDITOR_ARCHITECTURE.md
 * "Slash-Menu Keyboard Bug — Root Cause and Fix".
 */

test.beforeEach(async ({ page }) => {
  await page.goto("/e2e/fixtures/harness.html");
  await page.waitForSelector("[contenteditable=true]");
});

test("slash menu opens, arrow keys move visible selection, Enter inserts the block", async ({
  page,
}) => {
  await page.click("[contenteditable=true]");
  await page.keyboard.type("/");

  const menu = page.locator("#bn-suggestion-menu");
  await expect(menu).toBeVisible();

  const items = menu.locator('[role="option"]');
  await expect(items.first()).toBeVisible();

  // Selection starts at index 0.
  await expect(items.nth(0)).toHaveAttribute("aria-selected", "true");
  const initialBg = await items.nth(0).evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(initialBg).not.toBe("rgba(0, 0, 0, 0)"); // the actual bug: this was transparent

  await page.keyboard.press("ArrowDown");
  await expect(items.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(items.nth(0)).not.toHaveAttribute("aria-selected", "true");
  const selectedBg = await items.nth(1).evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(selectedBg).not.toBe("rgba(0, 0, 0, 0)");

  await page.keyboard.press("ArrowDown");
  await expect(items.nth(2)).toHaveAttribute("aria-selected", "true");

  await page.keyboard.press("ArrowUp");
  await expect(items.nth(1)).toHaveAttribute("aria-selected", "true");

  const editor = page.locator("[contenteditable=true]");
  await expect(editor).toHaveAttribute("aria-activedescendant", /bn-suggestion-menu-item-1/);

  await page.keyboard.press("Enter");
  await expect(menu).not.toBeVisible();

  const insertedType = await page
    .locator("[data-content-type]")
    .first()
    .getAttribute("data-content-type");
  expect(insertedType).toBe("heading"); // item 1 of the default list is Heading 2
});

test("Escape closes the menu without inserting a block", async ({ page }) => {
  await page.click("[contenteditable=true]");
  await page.keyboard.type("/");
  const menu = page.locator("#bn-suggestion-menu");
  await expect(menu).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(menu).not.toBeVisible();

  // Escape only dismisses the popup — it does not undo the "/" the user
  // already typed (matching standard slash-menu UX; only Enter/click on a
  // command replaces it with a block). No block-type conversion happened.
  const editorText = await page.locator("[contenteditable=true]").textContent();
  expect(editorText).toBe("/");
  const blockType = await page.locator("[data-content-type]").first().getAttribute("data-content-type");
  expect(blockType).toBe("paragraph");
});

test("typing filters the visible commands", async ({ page }) => {
  await page.click("[contenteditable=true]");
  await page.keyboard.type("/heading");
  const menu = page.locator("#bn-suggestion-menu");
  await expect(menu).toBeVisible();

  const items = menu.locator('[role="option"]');
  const count = await items.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i++) {
    await expect(items.nth(i)).toContainText(/heading/i);
  }
});

test("mouse hover and true keyboard selection remain visually distinguishable", async ({
  page,
}) => {
  await page.click("[contenteditable=true]");
  await page.keyboard.type("/");
  const menu = page.locator("#bn-suggestion-menu");
  await expect(menu).toBeVisible();
  const items = menu.locator('[role="option"]');

  await items.nth(0).hover();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");

  const hoveredBg = await items.nth(0).evaluate((el) => getComputedStyle(el).backgroundColor);
  const selectedBg = await items.nth(2).evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(hoveredBg).not.toBe(selectedBg);
});

test("does not open the menu for unsupported media/database commands", async ({ page }) => {
  await page.click("[contenteditable=true]");
  await page.keyboard.type("/");
  const menu = page.locator("#bn-suggestion-menu");
  await expect(menu).toBeVisible();

  // "Image" was forbidden through Phase 2B; Phase 2C1 added genuine local
  // image support (see e2e/imageAttachments.spec.ts). "File"/"PDF" were
  // forbidden through Phase 2C1; Phase B added genuine local PDF/generic-
  // file support (see e2e/fileAttachments.spec.ts), so both are expected
  // here now. "Table" was forbidden through Phase D.2; Phase D.3 added
  // genuine table support (see e2e/tableBlock.spec.ts). "Audio" was
  // forbidden here too until the voice-first session added genuine local
  // audio recording/import support (see e2e/audioBlock.spec.ts), so it's
  // expected here now as well. Video remains unsupported.
  for (const forbidden of ["Video"]) {
    await expect(menu).not.toContainText(forbidden);
  }
});
