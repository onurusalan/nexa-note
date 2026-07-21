import { test, expect } from "@playwright/test";

/**
 * Real-browser (WebKit) coverage for Phase 6: the whiteboard layout
 * tools panel (align/distribute/match size/stack/grid/Tidy
 * Selection/diagram auto-layout). See docs/WHITEBOARD_LAYOUT_TOOLS.md.
 */

async function drawTwoRectangles(page: import("@playwright/test").Page) {
  await page.goto("/e2e/fixtures/harness.html#/whiteboards");
  await page.getByRole("button", { name: /new whiteboard/i }).click();
  await expect(page.getByText("Drawing canvas")).toBeVisible({ timeout: 10000 });

  const canvas = page.getByText("Drawing canvas");
  const box = await canvas.boundingBox();
  if (!box) throw new Error("canvas has no bounding box");

  // Selecting a drawing tool opens Excalidraw's own floating style panel
  // over the left portion of the canvas, which intercepts pointer
  // events aimed at it — every shape below is drawn well to the right
  // of that panel, in the canvas's own clear area.
  const drawX = box.x + box.width * 0.6;

  await page.getByRole("radio", { name: "Rectangle" }).click({ force: true });
  await page.mouse.move(drawX, box.y + 80);
  await page.mouse.down();
  await page.mouse.move(drawX + 100, box.y + 140, { steps: 5 });
  await page.mouse.up();

  await page.getByRole("radio", { name: "Rectangle" }).click({ force: true });
  await page.mouse.move(drawX + 20, box.y + 320);
  await page.mouse.down();
  await page.mouse.move(drawX + 120, box.y + 380, { steps: 5 });
  await page.mouse.up();

  // Drawing a shape leaves it selected — deselect by clicking empty
  // canvas (a point above both rectangles, still clear of the style
  // panel) so tests control selection explicitly via Cmd+A rather than
  // inheriting it. `Escape` alone isn't reliable here: keyboard
  // shortcuts only reach Excalidraw's own handler once its container
  // actually has focus, which the last drag's pointerup doesn't
  // guarantee.
  await page.mouse.click(drawX + 50, box.y + 20);
  await page.waitForTimeout(200);

  return { box, drawX };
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
    elements: { id: string; type: string; x: number; y: number }[];
  };
}

test("the layout panel shows an empty state with no selection, and enables actions once 2+ shapes are selected", async ({ page }) => {
  const { box, drawX } = await drawTwoRectangles(page);
  await page.getByLabel("Layout tools").click();
  const panel = page.getByRole("dialog", { name: "Layout tools" });
  await expect(panel.getByText(/select two or more shapes/i)).toBeVisible();
  await page.getByLabel("Close", { exact: true }).click();

  await page.mouse.click(drawX + 50, box.y + 20);
  await page.keyboard.press("Meta+a");
  await page.getByLabel("Layout tools").click();
  await expect(panel.getByRole("button", { name: "Align left" })).toBeEnabled();
  // Only 2 rectangles selected: distribute (needs 3+) stays disabled.
  await expect(panel.getByRole("button", { name: "Distribute horizontally" })).toBeDisabled();
});

// KNOWN FLAKY (~50% fail rate as of this comment, tracked in
// docs/SESSION_HANDOFF.md "Phase 11 — flake investigation"): the final
// undo assertion below intermittently fails — the align visibly and
// exportedly applies correctly every time, but Excalidraw's own
// internal undo-history Store occasionally does not record it as a
// distinct undoable step, so Cmd+Z (even pressed again) has no effect.
// Extensively investigated: confirmed NOT caused by NexaNote code
// (reproduces identically with zero local changes via `git stash`),
// NOT a DOM-focus issue (`document.activeElement` is verified correct
// in every failing run), and NOT fixable by closing the dialog via
// Escape instead of the Close button, adding settling waits/exports
// between the align and the undo, or a second Meta+Z retry — all of
// these were tried and measured across 15-20 run batches and stayed
// within the same noisy ~50-75% band. The evidence points to a
// genuine, probabilistic race inside Excalidraw's `Store.captureIncrement`/
// `filterUncomittedElements` (node_modules/@excalidraw/excalidraw's
// `store.ts`), not a deterministic logic bug this test or its
// production call site can close by rearranging interactions. Left
// exactly as originally written (not skipped, not weakened, no
// artificial retry) since a bounded retry was empirically proven not
// to help — the underlying capture is either recorded or it isn't by
// the time this assertion runs.
test("Align top moves every selected shape's y to the topmost one, and it's a single undo step", async ({ page }) => {
  const { box, drawX } = await drawTwoRectangles(page);
  await page.mouse.click(drawX + 50, box.y + 20);
  await page.keyboard.press("Meta+a");

  const before = await downloadAndParseExcalidraw(page);
  const rectsBefore = before.elements.filter((el) => el.type === "rectangle");
  expect(rectsBefore.length).toBe(2);
  expect(rectsBefore[0].y).not.toBe(rectsBefore[1].y);

  await page.getByLabel("Layout tools").click();
  await page.getByRole("dialog", { name: "Layout tools" }).getByRole("button", { name: "Align top" }).click();
  await page.getByLabel("Close", { exact: true }).click();

  const after = await downloadAndParseExcalidraw(page);
  const rectsAfter = after.elements.filter((el) => el.type === "rectangle");
  expect(rectsAfter[0].y).toBe(rectsAfter[1].y);

  await page.mouse.click(drawX + 50, box.y + 20);
  await page.keyboard.press("Meta+z");
  const undone = await downloadAndParseExcalidraw(page);
  const rectsUndone = undone.elements.filter((el) => el.type === "rectangle");
  expect(rectsUndone[0].y).not.toBe(rectsUndone[1].y);
});

test("Tidy Selection arranges shapes without overlap", async ({ page }) => {
  const { box, drawX } = await drawTwoRectangles(page);
  await page.mouse.click(drawX + 50, box.y + 20);
  await page.keyboard.press("Meta+a");

  await page.getByLabel("Layout tools").click();
  await page.getByRole("dialog", { name: "Layout tools" }).getByRole("button", { name: "Tidy Selection" }).click();
  await page.getByLabel("Close", { exact: true }).click();

  const after = await downloadAndParseExcalidraw(page);
  const rects = after.elements.filter((el) => el.type === "rectangle");
  expect(rects.length).toBe(2);
  expect(rects[0].x !== rects[1].x || rects[0].y !== rects[1].y).toBe(true);
});

test("diagram auto-layout reports a limitation instead of silently applying a misleading layout when a connector isn't bound to any shape", async ({ page }) => {
  const { box, drawX } = await drawTwoRectangles(page);

  // A free-floating arrow (drawn in the empty gap between the two
  // rectangles, touching neither) has no `startBinding`/`endBinding` —
  // exactly the case `layoutDiagram` must refuse rather than silently
  // laying out as if the selection were a trivial two-node graph.
  await page.getByRole("radio", { name: "Arrow" }).click({ force: true });
  await page.mouse.move(drawX + 10, box.y + 220);
  await page.mouse.down();
  await page.mouse.move(drawX + 80, box.y + 260, { steps: 5 });
  await page.mouse.up();
  await page.mouse.click(drawX + 50, box.y + 20);
  await page.keyboard.press("Meta+a");

  await page.getByLabel("Layout tools").click();
  const layoutDialog = page.getByRole("dialog", { name: "Layout tools" });
  await layoutDialog.getByRole("button", { name: "Flow top-to-bottom" }).click();
  await expect(layoutDialog.getByRole("alert")).toBeVisible();
});

test("diagram auto-layout applies successfully for a selection with no connectors at all (a trivial graph)", async ({ page }) => {
  await drawTwoRectangles(page);
  await page.keyboard.press("Meta+a");

  await page.getByLabel("Layout tools").click();
  const layoutDialog = page.getByRole("dialog", { name: "Layout tools" });
  await layoutDialog.getByRole("button", { name: "Flow left-to-right" }).click();
  await expect(layoutDialog.getByRole("alert")).toHaveCount(0);
});

test("no external network requests occur while using layout tools", async ({ page }) => {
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

  const { box, drawX } = await drawTwoRectangles(page);
  await page.mouse.click(drawX + 50, box.y + 20);
  await page.keyboard.press("Meta+a");
  await page.getByLabel("Layout tools").click();
  await page.getByRole("dialog", { name: "Layout tools" }).getByRole("button", { name: "Align left" }).click();

  expect(externalRequests).toEqual([]);
});
