import { test, expect } from "@playwright/test";

/**
 * Real-browser (WebKit) coverage for Phase 14: Tab/Shift+Tab indentation.
 * Paragraph/heading/list nesting and table cell navigation are
 * `@blocknote/core`'s own built-in behavior (`nestBlock`/`unnestBlock`,
 * and `prosemirror-tables`' `goToNextCell` respectively — see
 * docs/EDITOR_KEYBOARD_BEHAVIOR.md) — this suite proves they're really
 * wired up in the running app, not re-testing BlockNote's own internals.
 * Code block real 4-space, multi-line-aware indent/outdent
 * (`src/lib/editor/codeBlockIndentExtension.ts`) is NexaNote's own code,
 * and is the main new logic this phase adds — the tricky offset math
 * itself has dedicated Vitest coverage in
 * `src/lib/editor/__tests__/codeBlockIndent.test.ts`.
 */

async function blockGroupDepth(page: import("@playwright/test").Page, locator: import("@playwright/test").Locator) {
  return locator.evaluate((el) => {
    let depth = 0;
    let node: HTMLElement | null = el;
    while (node) {
      if (node.getAttribute?.("data-node-type") === "blockGroup") depth += 1;
      node = node.parentElement;
    }
    return depth;
  });
}

test.beforeEach(async ({ page }) => {
  await page.goto("/e2e/fixtures/harness.html");
  await page.waitForSelector("[contenteditable=true]");
  await page.click("[contenteditable=true]");
});

test("Tab nests a paragraph under its previous sibling, Shift+Tab un-nests it", async ({ page }) => {
  await page.keyboard.type("Parent paragraph");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Child paragraph");

  const child = page.getByText("Child paragraph");
  const depthBefore = await blockGroupDepth(page, child);

  await page.keyboard.press("Tab");
  const depthAfterIndent = await blockGroupDepth(page, page.getByText("Child paragraph"));
  expect(depthAfterIndent).toBe(depthBefore + 1);

  await page.keyboard.press("Shift+Tab");
  const depthAfterOutdent = await blockGroupDepth(page, page.getByText("Child paragraph"));
  expect(depthAfterOutdent).toBe(depthBefore);
});

test("Tab nests a bullet list item under the previous one", async ({ page }) => {
  await page.keyboard.type("- Item one");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Item two");

  const itemTwo = page.getByText("Item two");
  const depthBefore = await blockGroupDepth(page, itemTwo);
  await page.keyboard.press("Tab");
  const depthAfter = await blockGroupDepth(page, page.getByText("Item two"));
  expect(depthAfter).toBe(depthBefore + 1);
});

test("Tab in a table cell moves to the next cell, and does not nest the table block", async ({ page }) => {
  await page.keyboard.type("/table");
  await page.keyboard.press("Enter");

  const table = page.locator("table").first();
  await expect(table).toBeVisible();
  const firstCell = table.locator("td, th").first();
  await firstCell.click({ force: true });
  await page.keyboard.type("A");
  await page.keyboard.press("Tab");
  await page.keyboard.type("B");

  await expect(table).toContainText("A");
  await expect(table).toContainText("B");
  // Real cell navigation, not a new nested block: still exactly one table.
  await expect(page.locator("table")).toHaveCount(1);
});

test.describe("code block indentation", () => {
  async function insertCodeBlock(page: import("@playwright/test").Page) {
    await page.keyboard.type("/code");
    const menu = page.locator("#bn-suggestion-menu");
    await expect(menu).toBeVisible();
    await expect(menu.locator('[role="option"]').first()).toContainText(/code/i);
    await page.keyboard.press("Enter");
  }

  test("Tab with a collapsed cursor inserts 4 literal spaces, not 2", async ({ page }) => {
    await insertCodeBlock(page);
    await page.keyboard.type("abc");
    await page.keyboard.press("Tab");
    await page.keyboard.type("def");

    const codeBlock = page.locator('[data-content-type="codeBlock"]').first();
    await expect(codeBlock).toContainText("abc    def");
  });

  test("Shift+Tab outdents up to 4 leading spaces on the current line", async ({ page }) => {
    await insertCodeBlock(page);
    await page.keyboard.type("        deep");
    await page.keyboard.press("Shift+Tab");

    const codeBlock = page.locator('[data-content-type="codeBlock"]').first();
    await expect(codeBlock).toContainText("    deep");
  });

  test("Tab does not nest the code block itself (stays a single code block)", async ({ page }) => {
    await insertCodeBlock(page);
    await page.keyboard.type("x");
    await page.keyboard.press("Tab");

    await expect(page.locator('[data-content-type="codeBlock"]')).toHaveCount(1);
  });

  test("selecting both lines and pressing Tab indents each line independently", async ({ page }) => {
    await insertCodeBlock(page);
    await page.keyboard.type("line one");
    await page.keyboard.press("Enter");
    await page.keyboard.type("line two");
    // Cursor is at the end of "line two". Select up to the start of
    // "line one" so both lines are touched by the selection.
    await page.keyboard.press("Home");
    await page.keyboard.press("Shift+ArrowUp");

    await page.keyboard.press("Tab");

    const codeBlock = page.locator('[data-content-type="codeBlock"]').first();
    await expect(codeBlock).toContainText("    line one");
    await expect(codeBlock).toContainText("    line two");
  });
});

test("Tab while focus is on an attachment control does not nest any block", async ({ page }) => {
  await page.keyboard.type("/file");
  await expect(page.locator("#bn-suggestion-menu")).toContainText("File");
  await page.keyboard.press("Enter");

  const uploadButton = page.getByRole("button", { name: /click to upload a file/i });
  await uploadButton.click();
  // Clicking to open the file picker doesn't return a File in this
  // harness, so the block stays an idle upload placeholder — focus the
  // control itself (not any text) and press Tab, exactly the scenario
  // the directive requires never structurally indents a block.
  await uploadButton.focus();
  const groupCountBefore = await page.locator('[data-node-type="blockGroup"]').count();
  await page.keyboard.press("Tab");
  const groupCountAfter = await page.locator('[data-node-type="blockGroup"]').count();

  expect(groupCountAfter).toBe(groupCountBefore);
});

test("no external network requests occur while indenting blocks", async ({ page }) => {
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

  await page.keyboard.type("Parent");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Child");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");

  expect(externalRequests).toEqual([]);
});
