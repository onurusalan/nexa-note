import { test, expect } from "@playwright/test";

/**
 * Real-browser (WebKit) coverage for Phase 8.1: the connector-editing
 * panel (preset picker + reverse direction). Uses the Flowchart
 * Starter template's already-bound `flow-arrow-1` (verified real in
 * e2e/whiteboardConnectors.spec.ts) rather than hand-drawing a fresh
 * arrow — Excalidraw's hover-based auto-binding for a freshly drawn
 * arrow proved unreliable under Playwright's synthetic pointer events
 * in this harness (see docs/WHITEBOARD_CONNECTORS.md), so a
 * template's already-real binding is the robust way to test connector
 * *editing* without re-fighting that separate, unrelated flakiness.
 * See docs/WHITEBOARD_CONNECTORS.md.
 */

async function createFlowchartWhiteboard(page: import("@playwright/test").Page) {
  await page.goto("/e2e/fixtures/harness.html#/whiteboards");
  await page.getByRole("button", { name: /new from template/i }).click();
  const templateList = page.getByRole("list", { name: "Whiteboard templates" });
  await templateList.getByRole("button", { name: /flowchart starter/i }).click();
  await expect(page.getByText("Drawing canvas")).toBeVisible({ timeout: 10000 });
  const canvas = page.getByText("Drawing canvas");
  const box = await canvas.boundingBox();
  if (!box) throw new Error("canvas has no bounding box");
  return box;
}

/** Selects `flow-arrow-1` (the Start -> Process connector) by clicking its scene midpoint (520, 240) — a vertical line spanning the narrow gap between the two shapes (see `flowchartStarter()` in templates.ts). */
async function selectFlowArrow1(page: import("@playwright/test").Page, box: { x: number; y: number }) {
  await page.mouse.click(box.x + 520, box.y + 240);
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
      strokeWidth?: number;
      strokeColor?: string;
      endArrowhead?: string | null;
      startBinding?: { elementId: string } | null;
      endBinding?: { elementId: string } | null;
    }[];
  };
}

test("the connector panel shows an empty state with no arrow selected, and lists all 7 presets once a bound arrow is selected", async ({ page }) => {
  const box = await createFlowchartWhiteboard(page);
  await page.getByLabel("Connector style").click();
  const panel = page.getByRole("dialog", { name: "Connector style" });
  await expect(panel.getByText(/select one or more arrows/i)).toBeVisible();
  await page.getByLabel("Close", { exact: true }).click();

  await selectFlowArrow1(page, box);
  await page.getByLabel("Connector style").click();
  await expect(panel.getByText(/1 arrow selected/i)).toBeVisible();
  await expect(panel.getByRole("radio")).toHaveCount(7);
});

test("applying the Emphasis preset restyles the bound arrow, verified via export, and is one undo step", async ({ page }) => {
  const box = await createFlowchartWhiteboard(page);

  const before = await downloadAndParseExcalidraw(page);
  const arrowBefore = before.elements.find((el) => el.id === "flow-arrow-1")!;
  expect(arrowBefore.strokeWidth).not.toBe(4);

  await selectFlowArrow1(page, box);
  await page.getByLabel("Connector style").click();
  const panel = page.getByRole("dialog", { name: "Connector style" });
  await panel.getByRole("radio", { name: "Emphasis" }).click();
  await panel.getByRole("button", { name: "Apply" }).click();
  await page.getByLabel("Close", { exact: true }).click();

  const after = await downloadAndParseExcalidraw(page);
  const arrowAfter = after.elements.find((el) => el.id === "flow-arrow-1")!;
  expect(arrowAfter.strokeWidth).toBe(4);
  expect(arrowAfter.endArrowhead).toBe("triangle");
  // The binding itself must survive a pure style restyle.
  expect(arrowAfter.startBinding?.elementId).toBe("flow-start");
  expect(arrowAfter.endBinding?.elementId).toBe("flow-process");

  await page.mouse.click(box.x + 50, box.y + 20);
  await page.keyboard.press("Meta+z");
  const undone = await downloadAndParseExcalidraw(page);
  const arrowUndone = undone.elements.find((el) => el.id === "flow-arrow-1")!;
  expect(arrowUndone.strokeWidth).not.toBe(4);
});

test("reversing the bound arrow swaps its startBinding and endBinding", async ({ page }) => {
  const box = await createFlowchartWhiteboard(page);

  const before = await downloadAndParseExcalidraw(page);
  const arrowBefore = before.elements.find((el) => el.id === "flow-arrow-1")!;
  expect(arrowBefore.startBinding?.elementId).toBe("flow-start");
  expect(arrowBefore.endBinding?.elementId).toBe("flow-process");

  await selectFlowArrow1(page, box);
  await page.getByLabel("Connector style").click();
  const panel = page.getByRole("dialog", { name: "Connector style" });
  await expect(panel.getByRole("button", { name: "Reverse direction" })).toBeEnabled();
  await panel.getByRole("button", { name: "Reverse direction" }).click();
  await page.getByLabel("Close", { exact: true }).click();

  const after = await downloadAndParseExcalidraw(page);
  const arrowAfter = after.elements.find((el) => el.id === "flow-arrow-1")!;
  expect(arrowAfter.startBinding?.elementId).toBe("flow-process");
  expect(arrowAfter.endBinding?.elementId).toBe("flow-start");
});

test("no external network requests occur while editing a connector", async ({ page }) => {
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

  const box = await createFlowchartWhiteboard(page);
  await selectFlowArrow1(page, box);
  await page.getByLabel("Connector style").click();
  const panel = page.getByRole("dialog", { name: "Connector style" });
  await panel.getByRole("radio", { name: "Orthogonal" }).click();
  await panel.getByRole("button", { name: "Apply" }).click();

  expect(externalRequests).toEqual([]);
});
