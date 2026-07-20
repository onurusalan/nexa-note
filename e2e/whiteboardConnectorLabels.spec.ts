import { test, expect } from "@playwright/test";

/**
 * Real-browser (WebKit) coverage for Phase 8.2: reliable connector
 * labels. Uses the Flowchart Starter template's already-proven-real
 * `flow-arrow-1` binding (see e2e/whiteboardConnectors.spec.ts and
 * e2e/whiteboardConnectorPanel.spec.ts) rather than hand-drawing a
 * fresh arrow — this session's own e2e-harness finding is that a
 * synthetic pointer drag does not reliably produce a real Excalidraw
 * auto-binding. See docs/WHITEBOARD_CONNECTORS.md.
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
      text?: string;
      containerId?: string | null;
      boundElements?: { id: string; type: string }[] | null;
      startBinding?: { elementId: string } | null;
      endBinding?: { elementId: string } | null;
      isDeleted?: boolean;
    }[];
  };
}

test("adding a quick label creates a real bound text element, verified via exported scene structure", async ({ page }) => {
  const box = await createFlowchartWhiteboard(page);
  await selectFlowArrow1(page, box);
  await page.getByLabel("Connector style").click();
  const panel = page.getByRole("dialog", { name: "Connector style" });
  await panel.getByRole("button", { name: "Yes", exact: true }).click();
  await page.getByLabel("Close", { exact: true }).click();

  const scene = await downloadAndParseExcalidraw(page);
  const arrow = scene.elements.find((el) => el.id === "flow-arrow-1")!;
  const label = scene.elements.find((el) => el.type === "text" && el.containerId === "flow-arrow-1" && !el.isDeleted)!;
  expect(label).toBeTruthy();
  expect(label.text).toBe("Yes");
  expect(arrow.boundElements?.some((b) => b.id === label.id && b.type === "text")).toBe(true);
});

test("a custom Turkish label is set correctly and survives node movement, reversal, and reload", async ({ page }) => {
  const box = await createFlowchartWhiteboard(page);
  await selectFlowArrow1(page, box);
  await page.getByLabel("Connector style").click();
  const panel = page.getByRole("dialog", { name: "Connector style" });
  await panel.getByLabel("Custom connector label").fill("Gerekli değil");
  await panel.getByRole("button", { name: "Set" }).click();
  await page.getByLabel("Close", { exact: true }).click();

  const afterSet = await downloadAndParseExcalidraw(page);
  const labelAfterSet = afterSet.elements.find((el) => el.type === "text" && el.containerId === "flow-arrow-1" && !el.isDeleted)!;
  expect(labelAfterSet.text).toBe("Gerekli değil");
  const labelId = labelAfterSet.id;

  // Reverse the connector (while it's still in its known vertical
  // position, easy to reselect) — label must survive with the same text.
  await page.mouse.click(box.x + 50, box.y + 20);
  await selectFlowArrow1(page, box);
  await page.getByLabel("Connector style").click();
  await panel.getByRole("button", { name: "Reverse direction" }).click();
  await page.getByLabel("Close", { exact: true }).click();

  const afterReverse = await downloadAndParseExcalidraw(page);
  const labelAfterReverse = afterReverse.elements.find((el) => el.id === labelId)!;
  expect(labelAfterReverse.isDeleted).toBeFalsy();
  expect(labelAfterReverse.text).toBe("Gerekli değil");
  const arrowAfterReverse = afterReverse.elements.find((el) => el.id === "flow-arrow-1")!;
  expect(arrowAfterReverse.startBinding?.elementId).toBe("flow-process");
  expect(arrowAfterReverse.endBinding?.elementId).toBe("flow-start");

  // Move the bound process node (flow-process) — reversal didn't
  // change where either shape sits, so the same drag coordinates
  // still land on it. The label must survive the move too.
  await page.mouse.move(box.x + 520, box.y + 310);
  await page.mouse.down();
  await page.mouse.move(box.x + 800, box.y + 550, { steps: 8 });
  await page.mouse.up();

  const afterMove = await downloadAndParseExcalidraw(page);
  const labelAfterMove = afterMove.elements.find((el) => el.id === labelId)!;
  expect(labelAfterMove.isDeleted).toBeFalsy();
  expect(labelAfterMove.text).toBe("Gerekli değil");

  // Reload — label must still be there.
  await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 5000 });
  await page.getByRole("button", { name: /back to whiteboards/i }).click();
  await expect(page.getByRole("heading", { name: "Whiteboards", exact: true })).toBeVisible();
  await page.getByText("Flowchart Starter").click();
  await expect(page.getByText("Drawing canvas")).toBeVisible({ timeout: 10000 });

  const afterReload = await downloadAndParseExcalidraw(page);
  const labelAfterReload = afterReload.elements.find((el) => el.id === labelId)!;
  expect(labelAfterReload.isDeleted).toBeFalsy();
  expect(labelAfterReload.text).toBe("Gerekli değil");
});

test("removing a label soft-deletes it and clears the arrow's reciprocal reference", async ({ page }) => {
  const box = await createFlowchartWhiteboard(page);
  await selectFlowArrow1(page, box);
  await page.getByLabel("Connector style").click();
  const panel = page.getByRole("dialog", { name: "Connector style" });
  await panel.getByRole("button", { name: "No", exact: true }).click();

  await expect(panel.getByRole("button", { name: "Remove label" })).toBeEnabled();
  await panel.getByRole("button", { name: "Remove label" }).click();
  await page.getByLabel("Close", { exact: true }).click();

  const scene = await downloadAndParseExcalidraw(page);
  const liveLabels = scene.elements.filter((el) => el.type === "text" && el.containerId === "flow-arrow-1" && !el.isDeleted);
  expect(liveLabels).toHaveLength(0);
  const arrow = scene.elements.find((el) => el.id === "flow-arrow-1")!;
  expect(arrow.boundElements?.some((b) => b.type === "text")).toBeFalsy();
});

test("exporting PNG and SVG succeeds with a labeled connector present", async ({ page }) => {
  const box = await createFlowchartWhiteboard(page);
  await selectFlowArrow1(page, box);
  await page.getByLabel("Connector style").click();
  const panel = page.getByRole("dialog", { name: "Connector style" });
  await panel.getByRole("button", { name: "Success", exact: true }).click();
  await page.getByLabel("Close", { exact: true }).click();

  const [pngDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByLabel("Export as PNG").click(),
  ]);
  expect(await pngDownload.path()).not.toBeNull();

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
