import { test, expect } from "@playwright/test";

/**
 * Real-browser (WebKit) coverage for Phase 7: derived word/character/
 * reading-time/attachment counts, displayed alongside the existing
 * save-status indicator. See docs/PAGE_METRICS.md.
 */

test.beforeEach(async ({ page }) => {
  await page.goto("/e2e/fixtures/harness.html");
  await page.waitForSelector("[contenteditable=true]");
});

test("an empty page shows zero words and zero characters, no reading time", async ({ page }) => {
  const metrics = page.getByLabel("Page metrics");
  await expect(metrics).toContainText("0 words");
  await expect(metrics).toContainText("0 characters");
  await expect(metrics).not.toContainText("read");
});

test("typing updates the word and character counts live", async ({ page }) => {
  await page.click("[contenteditable=true]");
  await page.keyboard.type("the quick brown fox");

  const metrics = page.getByLabel("Page metrics");
  await expect(metrics).toContainText("4 words");
  await expect(metrics).toContainText(`${"the quick brown fox".length} characters`);
  await expect(metrics).toContainText("min read");
});

test("Turkish text is counted correctly", async ({ page }) => {
  await page.click("[contenteditable=true]");
  await page.keyboard.type("İstanbul'da güzel bir gün geçirdik");

  const metrics = page.getByLabel("Page metrics");
  await expect(metrics).toContainText("5 words");
});

test("reading time is at least 1 minute once the page has any words", async ({ page }) => {
  await page.click("[contenteditable=true]");
  await page.keyboard.type("just a few words");

  const metrics = page.getByLabel("Page metrics");
  await expect(metrics).toContainText("~1 min read");
});

test("an inserted image block is counted as an attachment", async ({ page }) => {
  await page.click("[contenteditable=true]");
  await page.keyboard.type("/image");
  await expect(page.locator("#bn-suggestion-menu")).toContainText("Image");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: /click to upload/i }).first()).toBeVisible();

  const metrics = page.getByLabel("Page metrics");
  await expect(metrics).toContainText("1 attachment");
});

test("does not affect the save-status indicator's own transitions", async ({ page }) => {
  await page.click("[contenteditable=true]");
  await page.keyboard.type("hello");
  await expect(page.getByRole("status")).toHaveText(/^saved$/i, { timeout: 5000 });
  await expect(page.getByLabel("Page metrics")).toContainText("1 word");
});

test("metrics remain visible while in Reading Mode", async ({ page }) => {
  await page.click("[contenteditable=true]");
  await page.keyboard.type("hello world");
  await page.getByLabel("Enter Reading Mode").click();

  await expect(page.getByLabel("Page metrics")).toContainText("2 words");
});

test("no external network requests occur while metrics are computed", async ({ page }) => {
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
  await page.keyboard.type("network audit content for metrics");

  expect(externalRequests).toEqual([]);
});
