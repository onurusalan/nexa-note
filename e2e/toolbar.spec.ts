import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/e2e/fixtures/harness.html");
  await page.waitForSelector("[contenteditable=true]");
  await page.click("[contenteditable=true]");
});

test("selecting text shows a formatting toolbar with only supported controls", async ({
  page,
}) => {
  await page.keyboard.type("select me");
  await page.keyboard.press("Shift+Home");

  const toolbar = page.locator(".bn-toolbar").first();
  await expect(toolbar).toBeVisible();

  for (const forbidden of ["AI", "Comment", "Share", "Export", "Upload", "Collaborat"]) {
    await expect(toolbar).not.toContainText(forbidden);
  }
});

test("bold formatting via the toolbar updates the document and persists", async ({ page }) => {
  await page.keyboard.type("make me bold");
  await page.keyboard.press("Shift+Home");

  const toolbar = page.locator(".bn-toolbar").first();
  await expect(toolbar).toBeVisible();
  await toolbar.getByLabel(/bold/i).click();

  await expect(page.locator("strong, b")).toContainText("make me bold");
  await expect(page.getByRole("status")).toHaveText(/^saved$/i, { timeout: 5000 });
});

test("toolbar disappears once the selection is cleared", async ({ page }) => {
  await page.keyboard.type("some text");
  await page.keyboard.press("Shift+Home");
  const toolbar = page.locator(".bn-toolbar").first();
  await expect(toolbar).toBeVisible();

  await page.keyboard.press("ArrowRight");
  await expect(toolbar).not.toBeVisible();
});
