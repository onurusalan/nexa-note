import { test, expect } from "@playwright/test";

/**
 * Real-browser (WebKit) coverage for Phase 6: a derived, collapsible
 * table of contents built from a page's H1-H3 headings. See
 * docs/TABLE_OF_CONTENTS.md.
 */

test.beforeEach(async ({ page }) => {
  await page.goto("/e2e/fixtures/harness.html");
  await page.waitForSelector("[contenteditable=true]");
});

test("the toggle is present, and the panel is collapsed by default", async ({ page }) => {
  await expect(page.getByLabel("Show table of contents")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Table of contents" })).toHaveCount(0);
});

test("opening the panel with no headings shows an empty-state message", async ({ page }) => {
  await page.getByLabel("Show table of contents").click();
  const panel = page.getByRole("navigation", { name: "Table of contents" });
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("No headings yet");
});

test("typing headings populates the panel live, in document order", async ({ page }) => {
  await page.getByLabel("Show table of contents").click();
  await page.click("[contenteditable=true]");
  await page.keyboard.type("# Introduction");
  await page.keyboard.press("Enter");
  await page.keyboard.type("## Background");
  await page.keyboard.press("Enter");
  await page.keyboard.type("### Details");

  const panel = page.getByRole("navigation", { name: "Table of contents" });
  const entries = panel.locator("button[data-toc-entry]");
  await expect(entries).toHaveCount(3);
  await expect(entries.nth(0)).toHaveText("Introduction");
  await expect(entries.nth(1)).toHaveText("Background");
  await expect(entries.nth(2)).toHaveText("Details");
});

test("an empty heading is not listed", async ({ page }) => {
  await page.getByLabel("Show table of contents").click();
  await page.click("[contenteditable=true]");
  await page.keyboard.type("# ");

  const panel = page.getByRole("navigation", { name: "Table of contents" });
  await expect(panel).toContainText("No headings yet");
});

test("duplicate heading text is listed as two separate entries", async ({ page }) => {
  await page.getByLabel("Show table of contents").click();
  await page.click("[contenteditable=true]");
  await page.keyboard.type("# Notes");
  await page.keyboard.press("Enter");
  await page.keyboard.type("# Notes");

  const entries = page.locator("button[data-toc-entry]");
  await expect(entries).toHaveCount(2);
  await expect(entries.nth(0)).toHaveText("Notes");
  await expect(entries.nth(1)).toHaveText("Notes");
});

test("clicking an entry moves the cursor to that heading", async ({ page }) => {
  await page.click("[contenteditable=true]");
  await page.keyboard.type("# Target Heading");
  await page.keyboard.press("Enter");
  for (let i = 0; i < 15; i++) {
    await page.keyboard.type(`paragraph number ${i}`);
    await page.keyboard.press("Enter");
  }
  await page.getByLabel("Show table of contents").click();
  await page.getByRole("button", { name: "Target Heading" }).click();

  // The cursor moved to the start of the heading block — typing now
  // lands directly on it rather than at the document's current end.
  await page.keyboard.type("Prefix ");
  const heading = page.locator('[data-content-type="heading"]').filter({ hasText: "Target Heading" });
  await expect(heading).toHaveText("Prefix Target Heading");
});

test("arrow keys move focus between entries", async ({ page }) => {
  await page.click("[contenteditable=true]");
  await page.keyboard.type("# First");
  await page.keyboard.press("Enter");
  await page.keyboard.type("# Second");
  await page.keyboard.press("Enter");
  await page.keyboard.type("# Third");
  await page.getByLabel("Show table of contents").click();

  const entries = page.locator("button[data-toc-entry]");
  await entries.nth(0).focus();
  await page.keyboard.press("ArrowDown");
  await expect(entries.nth(1)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(entries.nth(2)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(entries.nth(1)).toBeFocused();
});

test("the panel is hidden while in Focus Mode and reappears after exiting", async ({ page }) => {
  await page.getByLabel("Show table of contents").click();
  await page.click("[contenteditable=true]");
  await page.keyboard.type("# Heading");

  await expect(page.getByRole("navigation", { name: "Table of contents" })).toBeVisible();
  await page.getByLabel("Enter Focus Mode").click();
  await expect(page.getByRole("navigation", { name: "Table of contents" })).toHaveCount(0);
  await page.getByLabel("Exit Focus Mode").click();
  await expect(page.getByRole("navigation", { name: "Table of contents" })).toBeVisible();
});

test("the panel still works while in Reading Mode", async ({ page }) => {
  await page.click("[contenteditable=true]");
  await page.keyboard.type("# Read Only Heading");
  await page.getByLabel("Show table of contents").click();
  await page.getByLabel("Enter Reading Mode").click();

  const panel = page.getByRole("navigation", { name: "Table of contents" });
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("Read Only Heading");
});

test("toggling the panel and clicking an entry does not trigger autosave, a version, or a recovery draft", async ({
  page,
}) => {
  await page.click("[contenteditable=true]");
  await page.keyboard.type("# Stable Heading");
  await expect(page.getByRole("status")).toHaveText(/^saved$/i, { timeout: 5000 });

  await page.getByLabel("Show table of contents").click();
  await expect(page.getByRole("status")).not.toHaveText(/saving|unsaved/i);
  await page.getByRole("button", { name: "Stable Heading" }).click();
  await expect(page.getByRole("status")).not.toHaveText(/saving|unsaved/i);
});

test("works in both light and dark themes", async ({ page }) => {
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("radio", { name: "Dark" }).click();
  await page.goBack();
  await page.waitForSelector("[contenteditable=true]");

  await page.click("[contenteditable=true]");
  await page.keyboard.type("# Dark Theme Heading");
  await page.getByLabel("Show table of contents").click();

  const panel = page.getByRole("navigation", { name: "Table of contents" });
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("Dark Theme Heading");
});

test("the show-table-of-contents preference persists across reload", async ({ page }) => {
  await page.getByLabel("Show table of contents").click();
  await expect(page.getByRole("navigation", { name: "Table of contents" })).toBeVisible();

  await page.reload();
  await page.waitForSelector("[contenteditable=true]");
  await expect(page.getByRole("navigation", { name: "Table of contents" })).toBeVisible();
});

test("no external network requests occur while using the table of contents", async ({ page }) => {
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

  await page.click("[contenteditable=true]");
  await page.keyboard.type("# Network Audit Heading");
  await page.getByLabel("Show table of contents").click();
  await page.getByRole("button", { name: "Network Audit Heading" }).click();

  expect(externalRequests).toEqual([]);
});
