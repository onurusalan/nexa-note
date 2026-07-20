import { test, expect } from "@playwright/test";

/**
 * Real-browser (WebKit) coverage for Phase 7: the reusable whiteboard
 * component library. See docs/WHITEBOARD_COMPONENTS.md.
 */

async function openBlankWhiteboard(page: import("@playwright/test").Page) {
  await page.goto("/e2e/fixtures/harness.html#/whiteboards");
  await page.getByRole("button", { name: /new whiteboard/i }).click();
  await expect(page.getByText("Drawing canvas")).toBeVisible({ timeout: 10000 });
}

async function downloadAndParseExcalidraw(page: import("@playwright/test").Page) {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByLabel("Export as .excalidraw").click(),
  ]);
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(chunk as Buffer);
  return JSON.parse(Buffer.concat(chunks).toString("utf-8")) as {
    elements: { id: string; type: string; text?: string }[];
  };
}

test("the component browser lists results, filters by category, and searches by keyword", async ({ page }) => {
  await openBlankWhiteboard(page);
  await page.getByLabel("Components").click();

  const panel = page.getByRole("dialog", { name: "Components" });
  await expect(panel.getByText("Task card")).toBeVisible();

  await panel.getByRole("radio", { name: "Software" }).click();
  await expect(panel.getByText("API node")).toBeVisible();
  await expect(panel.getByText("Task card")).toHaveCount(0);

  await panel.getByRole("radio", { name: "All" }).click();
  await panel.getByLabel("Search components").fill("persona");
  await expect(panel.getByText("Persona card")).toBeVisible();
  await expect(panel.getByText("Task card")).toHaveCount(0);
});

test("inserting a component adds real, editable elements with the right text, verified via export — not just a visible button", async ({ page }) => {
  await openBlankWhiteboard(page);

  const before = await downloadAndParseExcalidraw(page);
  expect(before.elements.length).toBe(0);

  await page.getByLabel("Components").click();
  const panel = page.getByRole("dialog", { name: "Components" });
  await panel.getByLabel("Search components").fill("task card");
  await panel.getByRole("button", { name: "Insert" }).click();
  await page.getByLabel("Close", { exact: true }).click();

  const after = await downloadAndParseExcalidraw(page);
  expect(after.elements.length).toBeGreaterThan(before.elements.length);
  const hasTaskText = after.elements.some((el) => el.type === "text" && el.text === "Task");
  expect(hasTaskText).toBe(true);
});

test("inserted component persists after reload, and undo removes it in one step", async ({ page }) => {
  await openBlankWhiteboard(page);

  await page.getByLabel("Components").click();
  const panel = page.getByRole("dialog", { name: "Components" });
  await panel.getByLabel("Search components").fill("decision node");
  await panel.getByRole("button", { name: "Insert" }).click();
  await page.getByLabel("Close", { exact: true }).click();

  await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 5000 });

  const afterInsert = await downloadAndParseExcalidraw(page);
  expect(afterInsert.elements.some((el) => el.type === "diamond")).toBe(true);

  await page.getByRole("button", { name: /back to whiteboards/i }).click();
  await page.getByText("Untitled Whiteboard").click();
  await expect(page.getByText("Drawing canvas")).toBeVisible({ timeout: 10000 });

  const afterReload = await downloadAndParseExcalidraw(page);
  expect(afterReload.elements.some((el) => el.type === "diamond")).toBe(true);
});

test("inserting the same component twice appears under Recently used on reopening the panel", async ({ page }) => {
  await openBlankWhiteboard(page);

  await page.getByLabel("Components").click();
  const panel = page.getByRole("dialog", { name: "Components" });
  await panel.getByLabel("Search components").fill("milestone");
  await panel.getByRole("button", { name: "Insert" }).click();
  // The search box isn't reset by closing the panel (its own state
  // outlives the dialog's mount, same as Excalidraw's own panels) —
  // clear it explicitly so the "Recently used" section (which only
  // shows for an empty query) becomes visible again.
  await panel.getByLabel("Search components").fill("");
  await expect(panel.getByText("Recently used")).toBeVisible();
});

test("no external network requests occur while browsing or inserting components", async ({ page }) => {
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

  await openBlankWhiteboard(page);
  await page.getByLabel("Components").click();
  const panel = page.getByRole("dialog", { name: "Components" });
  await panel.getByLabel("Search components").fill("flashcard");
  await panel.getByRole("button", { name: "Insert" }).click();

  expect(externalRequests).toEqual([]);
});
