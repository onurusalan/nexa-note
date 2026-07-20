import { test, expect } from "@playwright/test";

/**
 * Real-browser (WebKit) coverage for Phase 8: structural connector
 * bindings on built-in templates. See docs/WHITEBOARD_CONNECTORS.md.
 * Verifies real startBinding/endBinding via the exported scene (never
 * just a visible "Saved" indicator), and that dragging a bound shape
 * in the live editor actually moves its connector's endpoint.
 */

async function createFlowchartWhiteboard(page: import("@playwright/test").Page) {
  await page.goto("/e2e/fixtures/harness.html#/whiteboards");
  await page.getByRole("button", { name: /new from template/i }).click();
  const templateList = page.getByRole("list", { name: "Whiteboard templates" });
  await templateList.getByRole("button", { name: /flowchart starter/i }).click();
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
    elements: {
      id: string;
      type: string;
      x: number;
      y: number;
      startBinding?: { elementId: string };
      endBinding?: { elementId: string };
    }[];
  };
}

test("Flowchart Starter's arrows carry real startBinding/endBinding — not just a visible connection", async ({ page }) => {
  await createFlowchartWhiteboard(page);
  const scene = await downloadAndParseExcalidraw(page);
  const arrow1 = scene.elements.find((el) => el.id === "flow-arrow-1");
  expect(arrow1?.startBinding?.elementId).toBe("flow-start");
  expect(arrow1?.endBinding?.elementId).toBe("flow-process");

  const structuralArrows = scene.elements.filter((el) => el.type === "arrow" && el.startBinding && el.endBinding);
  expect(structuralArrows.length).toBe(5);
});

test("dragging a bound process node moves its connector's endpoint, and the binding survives a reload", async ({ page }) => {
  await createFlowchartWhiteboard(page);

  const before = await downloadAndParseExcalidraw(page);
  const arrow2Before = before.elements.find((el) => el.id === "flow-arrow-2")!;
  const processBefore = before.elements.find((el) => el.id === "flow-process")!;
  expect(arrow2Before.startBinding?.elementId).toBe("flow-process");

  const canvas = page.getByText("Drawing canvas");
  const box = await canvas.boundingBox();
  if (!box) throw new Error("canvas has no bounding box");

  // flow-process sits at scene (400, 270) with a 240x80 box (see
  // templates.ts's `flowchartStarter()`), and a freshly created
  // whiteboard opens with no scroll/zoom applied (empty `appState` in
  // the template's own scene JSON) — scene coordinates map directly
  // onto canvas pixels offset only by the canvas element's own origin.
  const processCenterX = box.x + 400 + 120;
  const processCenterY = box.y + 270 + 40;

  await page.mouse.move(processCenterX, processCenterY);
  await page.mouse.down();
  await page.mouse.move(processCenterX + 300, processCenterY + 250, { steps: 8 });
  await page.mouse.up();

  const after = await downloadAndParseExcalidraw(page);
  const processAfter = after.elements.find((el) => el.id === "flow-process")!;
  expect(processAfter.x).not.toBe(processBefore.x);

  const arrow2After = after.elements.find((el) => el.id === "flow-arrow-2")!;
  expect(arrow2After.x !== arrow2Before.x || arrow2After.y !== arrow2Before.y).toBe(true);
  // The binding itself (not just the geometry) must still be there —
  // Excalidraw's own drag handling is what recomputed the endpoint,
  // and it only does that because the binding is real.
  expect(arrow2After.startBinding?.elementId).toBe("flow-process");
  expect(arrow2After.endBinding?.elementId).toBe("flow-decision");

  await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 5000 });

  await page.getByRole("button", { name: /back to whiteboards/i }).click();
  await expect(page.getByRole("heading", { name: "Whiteboards", exact: true })).toBeVisible();
  await page.getByText("Flowchart Starter").click();
  await expect(page.getByText("Drawing canvas")).toBeVisible({ timeout: 10000 });

  const reloaded = await downloadAndParseExcalidraw(page);
  const arrow2Reloaded = reloaded.elements.find((el) => el.id === "flow-arrow-2")!;
  expect(arrow2Reloaded.startBinding?.elementId).toBe("flow-process");
  expect(arrow2Reloaded.endBinding?.elementId).toBe("flow-decision");
});

test("exporting the Flowchart as PNG and SVG succeeds with real, nonempty output after the arrows are bound", async ({ page }) => {
  await createFlowchartWhiteboard(page);

  const [pngDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByLabel("Export as PNG").click(),
  ]);
  const pngPath = await pngDownload.path();
  expect(pngPath).not.toBeNull();

  const [svgDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByLabel("Export as SVG").click(),
  ]);
  const svgStream = await svgDownload.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of svgStream!) chunks.push(chunk as Buffer);
  const svgContent = Buffer.concat(chunks).toString("utf-8");
  expect(svgContent).toContain("<svg");
  expect(svgContent.length).toBeGreaterThan(500);
});
