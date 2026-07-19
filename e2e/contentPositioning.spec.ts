import { test, expect } from "@playwright/test";

/**
 * Real-browser (WebKit) coverage for Phase 2: page content-column
 * positioning. `src/components/layout/PageContentColumn.tsx` is the
 * single shared horizontal axis the breadcrumb, title, metadata, and
 * editor all render within — this suite proves the breadcrumb/title
 * really share the editor's own column (same left edge, same max
 * width), across width × position combinations, not just that the
 * preference persists. See docs/CONTENT_POSITIONING.md.
 */

test.beforeEach(async ({ page }) => {
  await page.goto("/e2e/fixtures/harness.html");
  await page.waitForSelector("[contenteditable=true]");
});

async function setPreferences(
  page: import("@playwright/test").Page,
  width: "Narrow" | "Normal" | "Wide" | "Full",
  position: "Centered" | "Left aligned",
) {
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("radiogroup", { name: "Page width" }).getByRole("radio", { name: width, exact: true }).click();
  await page.getByRole("radio", { name: position }).click();
  await page.goBack();
  await page.waitForSelector("[contenteditable=true]");
}

async function sharedAxisBoxes(page: import("@playwright/test").Page) {
  const breadcrumb = page.getByRole("navigation", { name: "Breadcrumb" });
  const editor = page.locator('[data-testid="blocknote-editor"]').first();
  const breadcrumbBox = await breadcrumb.boundingBox();
  const editorBox = await editor.boundingBox();
  if (!breadcrumbBox || !editorBox) throw new Error("missing bounding box");
  return { breadcrumbBox, editorBox };
}

test("the content-position control is present in Settings and defaults to Centered", async ({ page }) => {
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("radiogroup", { name: "Content position" })).toBeVisible();
  await expect(page.getByRole("radio", { name: "Centered" })).toHaveAttribute("aria-checked", "true");
});

test("breadcrumb and editor share the same left edge and width when left-aligned", async ({ page }) => {
  await setPreferences(page, "Normal", "Left aligned");
  const { breadcrumbBox, editorBox } = await sharedAxisBoxes(page);
  expect(Math.abs(breadcrumbBox.x - editorBox.x)).toBeLessThan(2);
  expect(Math.abs(breadcrumbBox.width - editorBox.width)).toBeLessThan(2);
});

test("breadcrumb and editor share the same left edge and width when centered", async ({ page }) => {
  await setPreferences(page, "Normal", "Centered");
  const { breadcrumbBox, editorBox } = await sharedAxisBoxes(page);
  expect(Math.abs(breadcrumbBox.x - editorBox.x)).toBeLessThan(2);
  expect(Math.abs(breadcrumbBox.width - editorBox.width)).toBeLessThan(2);
});

test("the column width changes between Narrow and Wide, in both centered and left modes", async ({
  page,
}) => {
  await setPreferences(page, "Narrow", "Centered");
  const narrowWidth = (await sharedAxisBoxes(page)).editorBox.width;

  await setPreferences(page, "Wide", "Centered");
  const wideWidth = (await sharedAxisBoxes(page)).editorBox.width;
  expect(wideWidth).toBeGreaterThan(narrowWidth);

  await setPreferences(page, "Narrow", "Left aligned");
  const narrowLeftWidth = (await sharedAxisBoxes(page)).editorBox.width;
  await setPreferences(page, "Wide", "Left aligned");
  const wideLeftWidth = (await sharedAxisBoxes(page)).editorBox.width;
  expect(wideLeftWidth).toBeGreaterThan(narrowLeftWidth);
});

test("Full width ignores content position — centered and left produce the same layout", async ({ page }) => {
  await setPreferences(page, "Full", "Centered");
  const centeredBox = (await sharedAxisBoxes(page)).editorBox;

  await setPreferences(page, "Full", "Left aligned");
  const leftBox = (await sharedAxisBoxes(page)).editorBox;

  expect(Math.abs(centeredBox.x - leftBox.x)).toBeLessThan(2);
  expect(Math.abs(centeredBox.width - leftBox.width)).toBeLessThan(2);
});

test("content position persists across navigating away and back", async ({ page }) => {
  await setPreferences(page, "Normal", "Left aligned");
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("radio", { name: "Left aligned" })).toHaveAttribute("aria-checked", "true");
});

test("changing content position does not affect the page's save status", async ({ page }) => {
  await expect(page.getByRole("status")).not.toHaveText(/saving/i);
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("radio", { name: "Left aligned" }).click();
  await page.goBack();
  await page.waitForSelector("[contenteditable=true]");
  // No autosave was triggered by the preference change — the status
  // indicator never shows "Saving…"/"Unsaved" as a result of it.
  await expect(page.getByRole("status")).not.toHaveText(/saving|unsaved/i);
});

test("no external network requests occur while changing content position", async ({ page }) => {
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

  await setPreferences(page, "Wide", "Left aligned");
  expect(externalRequests).toEqual([]);
});
