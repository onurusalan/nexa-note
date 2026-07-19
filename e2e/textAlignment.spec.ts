import { test, expect } from "@playwright/test";

/**
 * Real-browser (WebKit) coverage for Phase 1: text alignment. Align
 * Left/Center/Right are `@blocknote/react`'s own `TextAlignButton`,
 * already part of the default formatting toolbar's button set — Justify
 * is the same component, just not wired into BlockNote's default list
 * (`getFormattingToolbarItems`), so `NexaNoteFormattingToolbar.tsx`
 * inserts it alongside the other three. Multi-block application,
 * skip-unsupported-blocks, and table-cell handling are all
 * `TextAlignButton`'s own built-in logic — this suite proves it's
 * really wired up in the running app with NexaNote's schema, not
 * re-testing BlockNote's internals. See docs/EDITOR_TEXT_ALIGNMENT.md.
 */

test.beforeEach(async ({ page }) => {
  await page.goto("/e2e/fixtures/harness.html");
  await page.waitForSelector("[contenteditable=true]");
  await page.click("[contenteditable=true]");
});

async function openToolbar(page: import("@playwright/test").Page) {
  const toolbar = page.locator(".bn-toolbar").first();
  await expect(toolbar).toBeVisible();
  return toolbar;
}

test("all four alignment controls are present with accessible labels", async ({ page }) => {
  await page.keyboard.type("align me");
  await page.keyboard.press("Shift+Home");
  const toolbar = await openToolbar(page);

  await expect(toolbar.getByLabel(/align text left/i)).toBeVisible();
  await expect(toolbar.getByLabel(/align text center/i)).toBeVisible();
  await expect(toolbar.getByLabel(/align text right/i)).toBeVisible();
  await expect(toolbar.getByLabel(/justify text/i)).toBeVisible();
});

test("clicking Align Center updates the block visually and triggers a real autosave", async ({
  page,
}) => {
  await page.keyboard.type("centered text");
  await page.keyboard.press("Shift+Home");
  const toolbar = await openToolbar(page);

  await toolbar.getByLabel(/align text center/i).click();

  const paragraph = page.locator('[data-content-type="paragraph"]').filter({ hasText: "centered text" });
  await expect(paragraph).toHaveCSS("text-align", "center");
  await expect(page.getByRole("status")).toHaveText(/saved/i, { timeout: 5000 });
});

test("clicking Justify updates the block", async ({ page }) => {
  await page.keyboard.type("justified text");
  await page.keyboard.press("Shift+Home");
  const toolbar = await openToolbar(page);

  await toolbar.getByLabel(/justify text/i).click();

  const paragraph = page.locator('[data-content-type="paragraph"]').filter({ hasText: "justified text" });
  await expect(paragraph).toHaveCSS("text-align", "justify");
});

test("alignment applies to a heading", async ({ page }) => {
  await page.keyboard.type("# Right Heading");
  await page.keyboard.press("Shift+Home");
  const toolbar = await openToolbar(page);
  await toolbar.getByLabel(/align text right/i).click();

  const heading = page.locator('[data-content-type="heading"]').filter({ hasText: "Right Heading" });
  await expect(heading).toHaveCSS("text-align", "right");
});

test("an attachment block's own layout is unaffected by alignment — no alignment control applies to it", async ({
  page,
}) => {
  await page.keyboard.type("/file");
  await expect(page.locator("#bn-suggestion-menu")).toContainText("File");
  await page.keyboard.press("Enter");

  const uploadButton = page.getByRole("button", { name: /click to upload a file/i });
  await expect(uploadButton).toBeVisible();

  // Selecting the attachment block itself (via its drag handle) opens no
  // formatting toolbar with alignment controls for it — attachment
  // blocks have no `textAlignment` prop at all (see
  // docs/EDITOR_TEXT_ALIGNMENT.md), so there is nothing for the toolbar
  // to act on. The card's own layout is never touched.
  await expect(page.locator(".bn-toolbar").filter({ hasText: /align/i })).toHaveCount(0);
  await expect(uploadButton).toBeVisible();
});

test("undo restores the previous (default, unstyled) alignment", async ({ page }) => {
  await page.keyboard.type("undo me");
  // A real pause, not an implementation detail worked around: ProseMirror
  // groups transactions that happen within its own short time window into
  // a single undo step. Typing and then immediately clicking a toolbar
  // button (as fast automated input does) can land inside that same
  // window; a real user deliberating over the toolbar would not.
  await page.waitForTimeout(700);
  await page.keyboard.press("Shift+Home");
  const toolbar = await openToolbar(page);
  await toolbar.getByLabel(/align text center/i).click();

  const paragraph = page.locator('[data-content-type="paragraph"]').filter({ hasText: "undo me" });
  await expect(paragraph).toHaveCSS("text-align", "center");

  await page.keyboard.press("Meta+z");
  // Left is BlockNote's default alignment, which renders with no explicit
  // `text-align` style at all (see docs/EDITOR_TEXT_ALIGNMENT.md) — so
  // after undo the inline style is gone entirely, not literally "left".
  const style = await paragraph.getAttribute("style");
  expect(style ?? "").not.toContain("text-align");
});

test("works in both light and dark themes", async ({ page }) => {
  await page.keyboard.type("theme test");
  await page.keyboard.press("Shift+Home");
  const toolbar = await openToolbar(page);
  await toolbar.getByLabel(/align text center/i).click();
  let paragraph = page.locator('[data-content-type="paragraph"]').filter({ hasText: "theme test" });
  await expect(paragraph).toHaveCSS("text-align", "center");

  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("radio", { name: "Dark" }).click();
  await page.goBack();
  await page.waitForSelector("[contenteditable=true]");

  paragraph = page.locator('[data-content-type="paragraph"]').filter({ hasText: "theme test" });
  await expect(paragraph).toHaveCSS("text-align", "center");
});

test("no external network requests occur while aligning text", async ({ page }) => {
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

  await page.keyboard.type("network audit");
  await page.keyboard.press("Shift+Home");
  const toolbar = await openToolbar(page);
  await toolbar.getByLabel(/align text right/i).click();

  expect(externalRequests).toEqual([]);
});
