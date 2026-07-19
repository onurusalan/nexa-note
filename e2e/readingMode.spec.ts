import { test, expect } from "@playwright/test";

/**
 * Real-browser (WebKit) coverage for Phase 4: Reading Mode. A separate,
 * read-only view of the active page — distinct from Focus Mode (which
 * only hides app chrome) and from history preview (which shows an
 * *older* version's content, not the live page). See
 * docs/FOCUS_AND_READING_MODE.md.
 *
 * Uses stable locators throughout rather than `[contenteditable=true]`
 * — the latter can't match its own element once Reading Mode flips the
 * attribute to `"false"`, since a CSS attribute selector requires the
 * exact value. `EDITOR` is the stable root container;
 * `EDITABLE_REGION` is the nested element that actually carries the
 * `contenteditable` attribute BlockNote toggles.
 */

const EDITOR = '[data-testid="blocknote-editor"]';
const EDITABLE_REGION = '[data-testid="blocknote-editor"] [contenteditable]';

test.beforeEach(async ({ page }) => {
  await page.goto("/e2e/fixtures/harness.html");
  await page.waitForSelector("[contenteditable=true]");
});

test("entering Reading Mode makes the editor read-only, exiting restores editing", async ({ page }) => {
  const region = page.locator(EDITABLE_REGION);
  await expect(region).toHaveAttribute("contenteditable", "true");

  await page.getByLabel("Enter Reading Mode").click();
  await expect(region).toHaveAttribute("contenteditable", "false");

  await page.getByLabel("Exit Reading Mode").click();
  await expect(region).toHaveAttribute("contenteditable", "true");
});

test("Reading Mode hides the slash menu", async ({ page }) => {
  await page.getByLabel("Enter Reading Mode").click();
  await page.locator(EDITOR).click();
  await page.keyboard.type("/");
  await expect(page.locator("#bn-suggestion-menu")).toHaveCount(0);
});

test("Reading Mode hides the formatting toolbar even after selecting text before entering", async ({
  page,
}) => {
  await page.click("[contenteditable=true]");
  await page.keyboard.type("some text");
  await page.keyboard.press("Shift+Home");
  await expect(page.locator(".bn-toolbar")).toBeVisible();

  await page.getByLabel("Enter Reading Mode").click();
  await expect(page.locator(".bn-toolbar")).toHaveCount(0);
});

test("typing while in Reading Mode does not change the document", async ({ page }) => {
  await page.click("[contenteditable=true]");
  await page.keyboard.type("original content");
  await page.waitForTimeout(700);
  await page.getByLabel("Enter Reading Mode").click();

  await page.locator(EDITOR).click();
  await page.keyboard.type(" MORE TEXT");

  await expect(page.locator(EDITOR)).toContainText("original content");
  await expect(page.locator(EDITOR)).not.toContainText("MORE TEXT");
});

test("Reading Mode preserves page width and content position preferences", async ({ page }) => {
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("radiogroup", { name: "Page width" }).getByRole("radio", { name: "Wide" }).click();
  await page.getByRole("radio", { name: "Left aligned" }).click();
  await page.goBack();
  await page.waitForSelector("[contenteditable=true]");

  const editorBefore = await page.locator(EDITOR).boundingBox();

  await page.getByLabel("Enter Reading Mode").click();
  const editorAfter = await page.locator(EDITOR).boundingBox();

  expect(editorBefore).toBeTruthy();
  expect(editorAfter).toBeTruthy();
  expect(Math.abs(editorBefore!.width - editorAfter!.width)).toBeLessThan(2);
  expect(Math.abs(editorBefore!.x - editorAfter!.x)).toBeLessThan(2);
});

test("Reading Mode and Focus Mode compose independently", async ({ page }) => {
  await page.getByLabel("Enter Reading Mode").click();
  await page.getByLabel("Enter Focus Mode").click();

  await expect(page.locator(EDITABLE_REGION)).toHaveAttribute("contenteditable", "false");
  await expect(page.getByRole("navigation", { name: "Page navigation" })).toHaveCount(0);

  // Escape while both are active exits Reading Mode first (the more
  // content-specific of the two) — Focus Mode stays on.
  await page.keyboard.press("Escape");
  await expect(page.locator(EDITABLE_REGION)).toHaveAttribute("contenteditable", "true");
  await expect(page.getByRole("navigation", { name: "Page navigation" })).toHaveCount(0);

  await page.keyboard.press("Escape");
  await expect(page.getByRole("navigation", { name: "Page navigation" })).toBeVisible();
});

test("Reading Mode does not trigger autosave, a version, or a recovery draft", async ({ page }) => {
  await expect(page.getByRole("status")).not.toHaveText(/saving/i);
  await page.getByLabel("Enter Reading Mode").click();
  await expect(page.getByRole("status")).not.toHaveText(/saving|unsaved/i);
  await page.getByLabel("Exit Reading Mode").click();
  await expect(page.getByRole("status")).not.toHaveText(/saving|unsaved/i);
});

test("works in both light and dark themes", async ({ page }) => {
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("radio", { name: "Dark" }).click();
  await page.goBack();
  await page.waitForSelector("[contenteditable=true]");

  await page.getByLabel("Enter Reading Mode").click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await expect(page.locator(EDITABLE_REGION)).toHaveAttribute("contenteditable", "false");
});

test("clicking a real link in Reading Mode opens it via the Tauri opener plugin, not in-app navigation", async ({
  page,
}) => {
  await page.click("[contenteditable=true]");
  await page.keyboard.type("visit example");
  await page.keyboard.press("Shift+Home");
  const toolbar = page.locator(".bn-toolbar").first();
  await expect(toolbar).toBeVisible();
  await toolbar.getByLabel("Create link").click();
  await page.getByPlaceholder("Edit URL").fill("https://example.com/");
  await page.keyboard.press("Enter");
  await expect(page.locator(`a[href="https://example.com/"]`)).toBeVisible();

  await page.getByLabel("Enter Reading Mode").click();
  await page.locator(`a[href="https://example.com/"]`).click();

  // The click handler dynamically `import()`s the opener plugin — a
  // real async module load, not instant — so this polls rather than
  // reading `__nexanoteOpenedUrls` immediately after the click.
  await expect(async () => {
    const openedUrls = await page.evaluate(
      () => (window as unknown as { __nexanoteOpenedUrls?: string[] }).__nexanoteOpenedUrls ?? [],
    );
    expect(openedUrls).toContain("https://example.com/");
  }).toPass();
  // Still on the same page — this was never a real in-app navigation.
  await expect(page.locator(EDITOR)).toBeVisible();
});

test("no external network requests occur while toggling Reading Mode", async ({ page }) => {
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

  await page.getByLabel("Enter Reading Mode").click();
  await page.getByLabel("Exit Reading Mode").click();
  expect(externalRequests).toEqual([]);
});
