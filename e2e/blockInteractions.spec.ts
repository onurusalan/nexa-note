import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/e2e/fixtures/harness.html");
  await page.waitForSelector("[contenteditable=true]");
  await page.click("[contenteditable=true]");
});

test("undo (Cmd+Z) and redo (Cmd+Shift+Z) update the document", async ({ page }) => {
  await page.keyboard.type("hello");
  await expect(page.locator("[contenteditable=true]")).toHaveText("hello");

  await page.keyboard.press("Meta+z");
  await expect(page.locator("[contenteditable=true]")).not.toHaveText("hello");

  await page.keyboard.press("Meta+Shift+z");
  await expect(page.locator("[contenteditable=true]")).toHaveText("hello");
});

test("undo/redo eventually persists the final document via autosave", async ({ page }) => {
  await page.keyboard.type("keep this");
  await page.keyboard.press("Meta+z"); // undo the typing
  await page.keyboard.press("Meta+Shift+z"); // redo it back

  await expect(page.getByRole("status")).toHaveText(/^saved$/i, { timeout: 5000 });
  const text = await page.locator("[contenteditable=true]").textContent();
  expect(text).toBe("keep this");
});

test("toggle list item can be created and expanded/collapsed", async ({ page }) => {
  await page.keyboard.type("/toggle");
  const menu = page.locator("#bn-suggestion-menu");
  await expect(menu).toBeVisible();
  await expect(menu).toContainText("Toggle List");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Toggle summary");

  const toggleButton = page.locator(".bn-toggle-button");
  await expect(toggleButton).toBeVisible();
  const wrapper = page.locator(".bn-toggle-wrapper");
  await expect(wrapper).toHaveAttribute("data-show-children", "false");
  await toggleButton.click();
  await expect(wrapper).toHaveAttribute("data-show-children", "true");
});

test("checklist can be created and toggled", async ({ page }) => {
  await page.keyboard.type("/todo");
  const menu = page.locator("#bn-suggestion-menu");
  await expect(menu).toBeVisible();
  await page.keyboard.press("Enter");
  await page.keyboard.type("Buy milk");

  const checkbox = page.locator('[data-content-type="checkListItem"] input[type="checkbox"]');
  await expect(checkbox).toBeVisible();
  await expect(checkbox).not.toBeChecked();
  await checkbox.click();
  await expect(checkbox).toBeChecked();
});

test("the block side menu opens a menu with Move up, Move down, Duplicate, and Delete", async ({
  page,
}) => {
  await page.keyboard.type("first block");
  const block = page.locator("[data-content-type='paragraph']").first();
  await block.hover();

  const dragHandle = page.locator(".bn-side-menu button").last();
  await expect(dragHandle).toBeVisible();
  await dragHandle.click();

  const menu = page.locator(".bn-drag-handle-menu");
  await expect(menu).toBeVisible();
  await expect(menu).toContainText("Move up");
  await expect(menu).toContainText("Move down");
  await expect(menu).toContainText("Duplicate");
  await expect(menu).toContainText("Delete");
});

test("page-width toggle switches between narrow, normal, wide and full width", async ({ page }) => {
  const container = page.locator("[data-testid=blocknote-editor]").locator("..");
  await expect(container).toHaveCSS("max-width", "840px"); // normal (default)

  await page.getByRole("button", { name: "Full width" }).click();
  await expect(container).toHaveClass(/max-w-none/);

  await page.getByRole("button", { name: "Narrow width" }).click();
  await expect(container).toHaveCSS("max-width", "680px");

  await page.getByRole("button", { name: "Wide width" }).click();
  await expect(container).toHaveCSS("max-width", "1080px");

  await page.getByRole("button", { name: "Normal width" }).click();
  await expect(container).toHaveCSS("max-width", "840px");
});

test("duplicating a block via the side menu doubles its content", async ({ page }) => {
  await page.keyboard.type("dup me");
  const block = page.locator("[data-content-type='paragraph']").first();
  await block.hover();
  const dragHandle = page.locator(".bn-side-menu button").last();
  await dragHandle.click();
  await page.getByText("Duplicate", { exact: true }).click();

  const blocks = page.locator("[data-content-type='paragraph']");
  await expect(blocks).toHaveCount(2);
  await expect(blocks.nth(0)).toHaveText("dup me");
  await expect(blocks.nth(1)).toHaveText("dup me");
});
