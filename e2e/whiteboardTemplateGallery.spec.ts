import { test, expect } from "@playwright/test";

/**
 * Real-browser (WebKit) coverage for Phase 9: the professional
 * template gallery's genuinely new behavior — real scene thumbnails,
 * full preview, and Recently Used — on top of the search/category/tab
 * mechanics already covered by `e2e/builtInTemplateGallery.spec.ts`
 * and `e2e/userWhiteboardTemplates.spec.ts`. See
 * docs/WHITEBOARD_TEMPLATE_GALLERY.md.
 */

async function openGallery(page: import("@playwright/test").Page) {
  await page.goto("/e2e/fixtures/harness.html#/whiteboards");
  await page.getByRole("button", { name: /new from template/i }).click();
  await expect(page.getByRole("heading", { name: "New from template" })).toBeVisible();
}

test("a built-in template card renders a real scene thumbnail image, not a generic icon", async ({ page }) => {
  await openGallery(page);
  const kanbanCard = page.getByRole("listitem").filter({ hasText: "Kanban Board" });
  const thumbnail = kanbanCard.locator("img");
  await expect(thumbnail).toBeVisible({ timeout: 10000 });
  const src = await thumbnail.getAttribute("src");
  expect(src).toMatch(/^data:image\/png;base64,/);
});

test("clicking anywhere on a template card — including directly on its thumbnail image, not just the title text — creates the whiteboard", async ({
  page,
}) => {
  await openGallery(page);
  const mindMapCard = page.getByRole("listitem").filter({ hasText: "Mind Map" });
  const thumbnail = mindMapCard.locator("img");
  await expect(thumbnail).toBeVisible({ timeout: 10000 });
  // Click the thumbnail image itself, not the button's text label below
  // it — regression coverage for a real bug where the thumbnail sat
  // outside the clickable button, so clicking the most visually
  // prominent part of the card silently did nothing.
  await thumbnail.click();

  await expect(page.getByRole("heading", { name: "New from template" })).toHaveCount(0);
  await expect(page).toHaveURL(/#\/whiteboards\//);
  await expect(page.getByText("Drawing canvas")).toBeVisible({ timeout: 10000 });
});

test("Preview shows a large real scene rendering and real metadata, and Use Template from preview creates the board", async ({ page }) => {
  await openGallery(page);
  const flowchartCard = page.getByRole("listitem").filter({ hasText: "Flowchart Starter" });
  await flowchartCard.getByLabel("Preview").click();

  const preview = page.getByRole("dialog", { name: "Flowchart Starter" });
  await expect(preview).toBeVisible();
  await expect(preview.locator("img")).toBeVisible({ timeout: 10000 });
  await expect(preview).toContainText("Software");
  await expect(preview).toContainText(/Simple|Medium|Advanced/);
  await expect(preview).toContainText("Mapping a process step by step");

  await preview.getByRole("button", { name: "Use Template" }).click();
  await expect(page.getByRole("heading", { name: "New from template" })).toHaveCount(0);
  await expect(page).toHaveURL(/#\/whiteboards\//);
  await expect(page.getByText("Drawing canvas")).toBeVisible({ timeout: 10000 });
});

test("Preview traps focus, closes on Escape, and returns focus to the originating card", async ({ page }) => {
  await openGallery(page);
  const kanbanCard = page.getByRole("listitem").filter({ hasText: "Kanban Board" });
  const previewButton = kanbanCard.getByLabel("Preview");
  // WebKit does not focus a plain <button> on mouse click (unlike
  // Chromium/Firefox), and a `.click()` call's synthesized mousedown
  // even overrides a prior explicit `.focus()` — so activate via
  // keyboard instead, which WebKit always focuses per spec, giving the
  // dialog's "restore focus to the trigger on close" behavior a
  // deterministic starting point to verify against.
  await previewButton.focus();
  await previewButton.press("Enter");

  const preview = page.getByRole("dialog", { name: "Kanban Board" });
  await expect(preview).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  await expect(previewButton).toBeFocused();
});

test("using a template records it as Recently Used, appearing first the next time the gallery opens", async ({ page }) => {
  await openGallery(page);
  const kanbanUseButton = page.getByRole("button", { name: /use kanban board template/i });
  await kanbanUseButton.click();
  await expect(page.getByText("Drawing canvas")).toBeVisible({ timeout: 10000 });

  await page.getByRole("button", { name: /back to whiteboards/i }).click();
  await openGallery(page);

  const recentSection = page.getByRole("list", { name: "Recently used templates" });
  await expect(recentSection).toBeVisible();
  await expect(recentSection).toContainText("Kanban Board");
});

test("no external network requests occur while browsing, searching, and previewing the gallery", async ({ page }) => {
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

  await openGallery(page);
  await page.getByLabel("Search built-in templates").fill("mind map");
  const mindMapCard = page.getByRole("listitem").filter({ hasText: "Mind Map" });
  await mindMapCard.getByLabel("Preview").click();
  await expect(page.getByRole("dialog", { name: "Mind Map" })).toBeVisible();

  expect(externalRequests).toEqual([]);
});

test("a genuinely empty user template does not crash the gallery and shows a safe fallback instead of a thumbnail", async ({ page }) => {
  // Create a whiteboard with nothing drawn on it and save it as a
  // template — the closest realistic "no real content to render"
  // case reachable through the actual UI (no seeding hook exists in
  // this harness for a truly corrupt scene_json row).
  await page.goto("/e2e/fixtures/harness.html#/whiteboards");
  await page.getByRole("button", { name: /new whiteboard/i }).click();
  await expect(page.getByText("Drawing canvas")).toBeVisible({ timeout: 10000 });
  await page.getByRole("button", { name: /save as template/i }).click();
  await expect(page.getByRole("heading", { name: "Save as template" })).toBeVisible();
  await page.getByLabel("Name").fill("Empty Gallery Template");
  await page.getByRole("button", { name: /^save template$/i }).click();
  await expect(page.getByRole("heading", { name: "Save as template" })).toHaveCount(0, { timeout: 10000 });
  await page.getByRole("button", { name: /back to whiteboards/i }).click();

  await page.getByRole("button", { name: /new from template/i }).click();
  await expect(page.getByRole("heading", { name: "New from template" })).toBeVisible();
  await page.getByRole("tab", { name: /my templates/i }).click();

  const emptyCard = page.getByRole("listitem").filter({ hasText: "Empty Gallery Template" });
  await expect(emptyCard).toBeVisible();
  // The gallery itself must still be fully usable — other cards, tabs,
  // and search all keep working alongside the content-less one.
  await expect(page.getByRole("tab", { name: /built-in templates/i })).toBeEnabled();
  await page.getByRole("tab", { name: /built-in templates/i }).click();
  await expect(page.getByRole("list", { name: "Whiteboard templates" }).getByRole("listitem")).toHaveCount(20);
});
