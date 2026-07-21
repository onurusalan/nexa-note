import { test, expect } from "@playwright/test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Real-browser (WebKit) coverage for Phase 12: professional whiteboard
 * presentation mode. See docs/WHITEBOARD_PRESENTATION_MODE.md.
 *
 * Per docs/SESSION_HANDOFF.md, this repository has a documented,
 * pre-existing, non-deterministic Excalidraw Store timing race that
 * can rarely surface on an undo *immediately* following a
 * programmatic `updateScene` commit. Presentation mode itself never
 * calls undo and never commits a scene-element change (every
 * `updateScene` call it makes is `captureUpdate: CaptureUpdateAction.NEVER`,
 * appState-only) — so none of the tests below exercise that
 * undo-after-updateScene pattern, and none are expected to intersect
 * with the known race.
 */

function frameEl(id: string, name: string, x: number, y: number, width: number, height: number) {
  return {
    id,
    type: "frame",
    x,
    y,
    width,
    height,
    angle: 0,
    strokeColor: "#000000",
    backgroundColor: "transparent",
    fillStyle: "solid",
    strokeWidth: 1,
    strokeStyle: "solid",
    roughness: 1,
    opacity: 100,
    groupIds: [],
    frameId: null,
    roundness: null,
    seed: 1,
    versionNonce: 1,
    isDeleted: false,
    boundElements: null,
    updated: 1,
    link: null,
    locked: false,
    name,
  };
}

function textEl(id: string, frameId: string, x: number, y: number, text: string) {
  return {
    id,
    type: "text",
    x,
    y,
    width: 160,
    height: 25,
    angle: 0,
    strokeColor: "#000000",
    backgroundColor: "transparent",
    fillStyle: "solid",
    strokeWidth: 1,
    strokeStyle: "solid",
    roughness: 1,
    opacity: 100,
    groupIds: [],
    frameId,
    roundness: null,
    seed: 1,
    versionNonce: 1,
    isDeleted: false,
    boundElements: null,
    updated: 1,
    link: null,
    locked: false,
    text,
    fontSize: 20,
    // FONT_FAMILY_NORMAL (2), not Excalidraw's default hand-drawn
    // Virgil (1) — see designTokens.ts's own doc comment: Virgil can
    // trigger an offline-unsafe fallback-font network fetch on first
    // render, which built-in template content deliberately avoids too.
    fontFamily: 2,
    textAlign: "left",
    verticalAlign: "top",
    containerId: null,
    originalText: text,
    lineHeight: 1.25,
    baseline: 18,
  };
}

async function newBlankWhiteboard(page: import("@playwright/test").Page) {
  await page.goto("/e2e/fixtures/harness.html#/whiteboards");
  await page.getByRole("button", { name: /new whiteboard/i }).click();
  await expect(page.getByText("Drawing canvas")).toBeVisible({ timeout: 10000 });
}

/** Imports a synthetic scene with three real Excalidraw frames arranged as a 2-over-1 grid — a top row (Intro, Details) and a second row (Wrap-up) — so the deterministic default ordering is unambiguous and easy to assert on. */
async function importThreeFrameScene(page: import("@playwright/test").Page) {
  await newBlankWhiteboard(page);
  const dir = mkdtempSync(join(tmpdir(), "nexanote-presentation-"));
  const path = join(dir, "three-frames.excalidraw");
  writeFileSync(
    path,
    JSON.stringify({
      type: "excalidraw",
      version: 2,
      source: "https://excalidraw.com",
      elements: [
        frameEl("frame-intro", "Intro", 0, 0, 400, 300),
        textEl("text-intro", "frame-intro", 50, 50, "Welcome"),
        frameEl("frame-details", "Details", 500, 0, 400, 300),
        textEl("text-details", "frame-details", 550, 50, "Do the work"),
        frameEl("frame-wrapup", "Wrap-up", 0, 400, 400, 300),
        textEl("text-wrapup", "frame-wrapup", 50, 450, "Thanks"),
      ],
      appState: {},
      files: {},
    }),
  );
  await page.setInputFiles('input[type="file"]', path);
  await expect(page.getByRole("alert")).toHaveCount(0);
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
    elements: { id: string; type: string; version?: number; versionNonce?: number; isDeleted?: boolean }[];
  };
}

function canvasArea(page: import("@playwright/test").Page) {
  return page.locator('[data-testid="whiteboard-canvas-area"]');
}

function presentationRegion(page: import("@playwright/test").Page) {
  return page.getByRole("region", { name: "Whiteboard presentation" });
}

test("an empty whiteboard disables Present with a clear explanation", async ({ page }) => {
  await newBlankWhiteboard(page);
  const button = page.getByLabel(/present whiteboard/i);
  await expect(button).toBeDisabled();
  await expect(button).toHaveAttribute("aria-label", /add content first/i);
});

test("frameless presentation: one full-canvas slide, hidden toolbar, read-only, and exact restoration on exit", async ({ page }) => {
  await newBlankWhiteboard(page);
  const canvas = page.getByText("Drawing canvas");
  const box = await canvas.boundingBox();
  if (!box) throw new Error("canvas has no bounding box");
  // Selecting a drawing tool opens Excalidraw's own floating style
  // panel over the left portion of the canvas, which intercepts
  // pointer events aimed at it — draw well to the right of that panel
  // (the same pattern e2e/whiteboardLayoutTools.spec.ts's
  // `drawTwoRectangles` helper already establishes).
  const drawX = box.x + box.width * 0.6;
  await page.getByRole("radio", { name: "Rectangle" }).click({ force: true });
  await page.mouse.move(drawX, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(drawX + 120, box.y + 160, { steps: 5 });
  await page.mouse.up();

  const before = await downloadAndParseExcalidraw(page);
  expect(before.elements.filter((el) => !el.isDeleted)).toHaveLength(1);

  await page.getByLabel("Present whiteboard").click();
  const setup = page.getByRole("dialog", { name: "Present whiteboard" });
  await expect(setup).toBeVisible();
  await expect(setup.getByText(/this whiteboard has no frames/i)).toBeVisible();
  await setup.getByRole("button", { name: "Start Presentation" }).click();

  const region = presentationRegion(page);
  await expect(region).toBeVisible();
  await expect(region).toHaveAttribute("data-total-slides", "1");
  await expect(region).toHaveAttribute("data-slide-index", "0");
  await expect(page.getByText("1 / 1")).toBeVisible();
  // The editing toolbar (a button only present outside presentation) is gone.
  await expect(page.getByLabel("Export as .excalidraw")).toHaveCount(0);

  // Attempt several editing actions — none may change the scene.
  await page.keyboard.press("Delete");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Meta+z");
  await page.mouse.move(drawX, box.y + 220);
  await page.mouse.down();
  await page.mouse.move(drawX + 120, box.y + 300, { steps: 5 });
  await page.mouse.up();

  await page.getByLabel("Exit presentation").click();
  await expect(region).toHaveCount(0);
  await expect(page.getByLabel("Export as .excalidraw")).toBeVisible();

  const after = await downloadAndParseExcalidraw(page);
  expect(after.elements).toEqual(before.elements);
});

test("frame-based presentation: default order, overview slide, real thumbnails, reordering, and navigation", async ({ page }) => {
  await importThreeFrameScene(page);
  await page.getByLabel("Present whiteboard").click();
  const setup = page.getByRole("dialog", { name: "Present whiteboard" });
  await expect(setup).toBeVisible();
  await expect(setup.getByText("4 slides")).toBeVisible(); // overview + 3 frames, overview on by default for 2+ frames

  const slideList = setup.getByRole("list", { name: "Presentation slides" });
  const rows = slideList.getByRole("listitem");
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(0)).toContainText("Board overview");
  await expect(rows.nth(1)).toContainText("Intro");
  await expect(rows.nth(2)).toContainText("Details");
  await expect(rows.nth(3)).toContainText("Wrap-up");

  // Real, rendered thumbnails — not the fallback icon — for every valid slide.
  await expect(setup.locator("img")).toHaveCount(4, { timeout: 10000 });

  // Turn the overview off.
  await setup.getByLabel("Include board overview").click();
  await expect(setup.getByText("3 slides")).toBeVisible();

  // Move "Details" above "Intro".
  await setup.getByLabel("Move Details up").click();
  const reorderedRows = slideList.getByRole("listitem");
  await expect(reorderedRows.nth(0)).toContainText("Details");
  await expect(reorderedRows.nth(1)).toContainText("Intro");

  await setup.getByRole("button", { name: "Start Presentation" }).click();
  const region = presentationRegion(page);
  await expect(region).toHaveAttribute("data-total-slides", "3");
  await expect(region.getByText("Details", { exact: true })).toBeVisible();
  await expect(page.getByText("1 / 3")).toBeVisible();

  await page.getByLabel("Next slide").click();
  await expect(page.getByText("2 / 3")).toBeVisible();
  await expect(region.getByText("Intro", { exact: true })).toBeVisible();

  await page.keyboard.press("ArrowRight");
  await expect(page.getByText("3 / 3")).toBeVisible();
  await expect(region.getByText("Wrap-up", { exact: true })).toBeVisible();

  // Boundary clamping — Next at the last slide stays put.
  await page.keyboard.press("ArrowRight");
  await expect(page.getByText("3 / 3")).toBeVisible();

  await page.keyboard.press("Home");
  await expect(page.getByText("1 / 3")).toBeVisible();
  await page.keyboard.press("End");
  await expect(page.getByText("3 / 3")).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByText("2 / 3")).toBeVisible();

  await page.getByLabel("Exit presentation").click();
  await expect(region).toHaveCount(0);

  // Reopen setup — the custom order and overview choice persisted.
  await page.getByLabel("Present whiteboard").click();
  const setup2 = page.getByRole("dialog", { name: "Present whiteboard" });
  await expect(setup2.getByText("3 slides")).toBeVisible();
  const rows2 = setup2.getByRole("list", { name: "Presentation slides" }).getByRole("listitem");
  await expect(rows2.nth(0)).toContainText("Details");
  await expect(rows2.nth(1)).toContainText("Intro");
});

test("escape layering: closing the navigator does not exit presentation; a second Escape does", async ({ page }) => {
  await importThreeFrameScene(page);
  await page.getByLabel("Present whiteboard").click();
  await page.getByRole("dialog", { name: "Present whiteboard" }).getByRole("button", { name: "Start Presentation" }).click();

  const region = presentationRegion(page);
  await expect(region).toBeVisible();

  await page.getByLabel("Slide navigator").click();
  const navigator = page.getByRole("dialog", { name: "Slide navigator" });
  await expect(navigator).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(navigator).toHaveCount(0);
  await expect(region).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(region).toHaveCount(0);
});

test("fullscreen toggle never crashes and never exits presentation, whether or not the environment supports it", async ({ page }) => {
  await importThreeFrameScene(page);
  await page.getByLabel("Present whiteboard").click();
  await page.getByRole("dialog", { name: "Present whiteboard" }).getByRole("button", { name: "Start Presentation" }).click();

  const region = presentationRegion(page);
  await expect(region).toBeVisible();
  await page.getByLabel(/fullscreen/i).click();
  // Give a real (unstubbed) fullscreen request or rejection a moment to settle.
  await page.waitForTimeout(300);
  await expect(region).toBeVisible();
  await expect(region).toHaveCount(1);
});

test("state restoration: scroll position and active tool return to their pre-presentation values", async ({ page }) => {
  await importThreeFrameScene(page);
  const canvas = page.getByText("Drawing canvas");
  const box = await canvas.boundingBox();
  if (!box) throw new Error("canvas has no bounding box");

  await page.getByRole("radio", { name: "Rectangle" }).click({ force: true });
  // Pan the canvas to a distinctive scroll position (the wheel event
  // targets whatever is under the pointer, so move over the canvas first).
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(140, 90);
  await page.waitForTimeout(200);

  const area = canvasArea(page);
  const originalScrollX = Number(await area.getAttribute("data-nn-scroll-x"));
  const originalScrollY = Number(await area.getAttribute("data-nn-scroll-y"));
  const originalTool = await area.getAttribute("data-nn-active-tool");
  expect(originalTool).toBe("rectangle");

  await page.getByLabel("Present whiteboard").click();
  await page.getByRole("dialog", { name: "Present whiteboard" }).getByRole("button", { name: "Start Presentation" }).click();
  await expect(presentationRegion(page)).toBeVisible();
  await page.getByLabel("Next slide").click();
  await page.waitForTimeout(200);

  await page.getByLabel("Exit presentation").click();
  await expect(presentationRegion(page)).toHaveCount(0);
  await page.waitForTimeout(200);

  await expect(area).toHaveAttribute("data-nn-active-tool", "rectangle");
  const restoredScrollX = Number(await area.getAttribute("data-nn-scroll-x"));
  const restoredScrollY = Number(await area.getAttribute("data-nn-scroll-y"));
  expect(Math.abs(restoredScrollX - originalScrollX)).toBeLessThan(1);
  expect(Math.abs(restoredScrollY - originalScrollY)).toBeLessThan(1);
});

test("state restoration: selection is hidden while presenting and restored afterward", async ({ page }) => {
  await importThreeFrameScene(page);
  const canvas = page.getByText("Drawing canvas");
  const box = await canvas.boundingBox();
  if (!box) throw new Error("canvas has no bounding box");
  // A neutral click focuses the canvas container so the keyboard
  // shortcut below actually reaches Excalidraw (the same pattern
  // e2e/whiteboardLayoutTools.spec.ts already relies on).
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.press("Meta+a");
  await page.waitForTimeout(200);

  const area = canvasArea(page);
  const originalSelectedCount = await area.getAttribute("data-nn-selected-count");
  expect(Number(originalSelectedCount)).toBeGreaterThan(0);

  await page.getByLabel("Present whiteboard").click();
  await page.getByRole("dialog", { name: "Present whiteboard" }).getByRole("button", { name: "Start Presentation" }).click();
  await expect(presentationRegion(page)).toBeVisible();
  await page.waitForTimeout(200);
  // No lingering selection highlight from before presenting started.
  await expect(area).toHaveAttribute("data-nn-selected-count", "0");

  await page.getByLabel("Exit presentation").click();
  await expect(presentationRegion(page)).toHaveCount(0);
  await page.waitForTimeout(200);
  await expect(area).toHaveAttribute("data-nn-selected-count", originalSelectedCount!);
});

test("resize during presentation refits the current slide without changing which slide is showing", async ({ page }) => {
  await importThreeFrameScene(page);
  await page.getByLabel("Present whiteboard").click();
  await page.getByRole("dialog", { name: "Present whiteboard" }).getByRole("button", { name: "Start Presentation" }).click();
  const region = presentationRegion(page);
  await expect(region).toBeVisible();
  await page.getByLabel("Next slide").click();
  await expect(region).toHaveAttribute("data-slide-index", "1");

  await page.setViewportSize({ width: 900, height: 700 });
  await page.waitForTimeout(300);
  await expect(region).toHaveAttribute("data-slide-index", "1");
  await expect(page.getByLabel("Exit presentation")).toBeVisible();

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(300);
  await expect(region).toHaveAttribute("data-slide-index", "1");
});

test("setup panel changes (overview, order) write no scene mutation, even without starting", async ({ page }) => {
  await importThreeFrameScene(page);
  const before = await downloadAndParseExcalidraw(page);

  await page.getByLabel("Present whiteboard").click();
  const setup = page.getByRole("dialog", { name: "Present whiteboard" });
  await setup.getByLabel("Include board overview").click();
  await setup.getByLabel("Move Details up").click();
  await setup.getByRole("button", { name: "Cancel" }).click();
  await expect(setup).toHaveCount(0);

  const after = await downloadAndParseExcalidraw(page);
  expect(after.elements).toEqual(before.elements);
});

test("no external network requests occur while presenting", async ({ page }) => {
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

  await importThreeFrameScene(page);
  await page.getByLabel("Present whiteboard").click();
  const setup = page.getByRole("dialog", { name: "Present whiteboard" });
  await expect(setup.locator("img")).toHaveCount(4, { timeout: 10000 });
  await setup.getByRole("button", { name: "Start Presentation" }).click();
  await expect(presentationRegion(page)).toBeVisible();
  await page.getByLabel("Next slide").click();
  await page.getByLabel("Slide navigator").click();
  await page.getByLabel("Exit presentation").click();

  expect(externalRequests).toEqual([]);
});

test.describe("narrow viewport", () => {
  test.use({ viewport: { width: 900, height: 700 } });

  test("presentation HUD controls stay reachable at a narrow width", async ({ page }) => {
    await importThreeFrameScene(page);
    await page.getByLabel("Present whiteboard").click();
    await page.getByRole("dialog", { name: "Present whiteboard" }).getByRole("button", { name: "Start Presentation" }).click();
    await expect(page.getByLabel("Previous slide")).toBeVisible();
    await expect(page.getByLabel("Next slide")).toBeVisible();
    await expect(page.getByLabel("Exit presentation")).toBeVisible();
  });
});
