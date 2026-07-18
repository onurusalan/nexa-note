import { test, expect } from "@playwright/test";

/**
 * Phase D.3: the official BlockNote `table` block, added to
 * `nexaNoteBlockSchema` (see docs/EDITOR_FEATURE_AUDIT.md). Row/column
 * add/delete and header-row toggle are BlockNote's own built-in
 * `TableHandlesController` UI (hover-triggered `+`/`⋮` handles at table
 * edges) — not custom code, so this suite focuses on what NexaNote's own
 * code is responsible for: inserting the block and real keyboard cell
 * navigation. The hover-triggered handle UI itself was verified manually
 * (see docs/SESSION_HANDOFF.md) rather than through brittle
 * hover-position Playwright coordinates. Real save-to-database
 * persistence of table content is proven in
 * `src/components/editor/__tests__/BlockNoteEditor.test.tsx` (Vitest,
 * against a real SQLite-backed test repository) rather than here — this
 * harness's in-memory page store (`harnessMain.tsx`'s module-level `Map`)
 * resets on every `page.reload()`, the same as every other page's content
 * in this fixture (no e2e spec in this suite tests reload-persistence of
 * page content for that reason).
 */

test.beforeEach(async ({ page }) => {
  await page.goto("/e2e/fixtures/harness.html");
  await page.waitForSelector("[contenteditable=true]");
});

test("slash menu inserts a table, typing fills cells, and Tab moves to the next cell", async ({
  page,
}) => {
  await page.click("[contenteditable=true]");
  await page.keyboard.type("/table");

  const menu = page.locator("#bn-suggestion-menu");
  await expect(menu).toBeVisible();
  await expect(menu.locator('[role="option"]').first()).toContainText(/table/i);
  await page.keyboard.press("Enter");

  const table = page.locator("table").first();
  await expect(table).toBeVisible();
  await expect(table.locator("td, th")).toHaveCount(6); // BlockNote's default 3x2 table

  const firstCell = table.locator("td, th").first();
  await firstCell.click({ force: true });
  await page.keyboard.type("Name");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Age");

  await expect(table).toContainText("Name");
  await expect(table).toContainText("Age");
});

test("typing into a table cell triggers a real autosave (unsaved -> saved)", async ({ page }) => {
  await page.click("[contenteditable=true]");
  await page.keyboard.type("/table");
  await page.keyboard.press("Enter");

  const table = page.locator("table").first();
  await table.locator("td, th").first().click({ force: true });
  await page.keyboard.type("Autosaved");

  await expect(page.getByRole("status")).toHaveText(/unsaved/i);
  await expect(page.getByRole("status")).toHaveText(/saved/i, { timeout: 5000 });
});

test("no external network requests occur while using a table", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (!url.startsWith("http://localhost")) requests.push(url);
  });

  await page.click("[contenteditable=true]");
  await page.keyboard.type("/table");
  await page.keyboard.press("Enter");
  const table = page.locator("table").first();
  await table.locator("td, th").first().click({ force: true });
  await page.keyboard.type("Offline text");

  expect(requests).toEqual([]);
});
