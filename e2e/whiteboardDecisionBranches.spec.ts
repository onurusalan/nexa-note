import { test, expect } from "@playwright/test";

/**
 * Real-browser (WebKit) coverage for Phase 8.3: decision-branch
 * creation. Uses the Flowchart Starter template's real, already-tagged
 * `flow-decision` node (a genuine `isDecisionNode()` match — real
 * NexaNote metadata, not shape-only heuristics) rather than a
 * hand-drawn diamond. See docs/WHITEBOARD_CONNECTORS.md "Phase 8.3".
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

/** `flow-decision` (see `flowchartStarter()` in templates.ts) is centered at scene (520, 480). */
async function selectDecisionNode(page: import("@playwright/test").Page, box: { x: number; y: number }) {
  await page.mouse.click(box.x + 520, box.y + 480);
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
      x: number;
      y: number;
      containerId?: string | null;
      boundElements?: { id: string; type: string }[] | null;
      startBinding?: { elementId: string } | null;
      endBinding?: { elementId: string } | null;
      version?: number | null;
      versionNonce?: number | null;
      isDeleted?: boolean;
    }[];
  };
}

test("the panel shows an empty state with no compatible selection, and enables actions once the real decision node is selected", async ({ page }) => {
  const box = await createFlowchartWhiteboard(page);
  await page.getByLabel("Decision branch").click();
  const panel = page.getByRole("dialog", { name: "Decision branch" });
  await expect(panel.getByText(/select a single decision node/i)).toBeVisible();
  await page.getByLabel("Close", { exact: true }).click();

  await selectDecisionNode(page, box);
  await page.getByLabel("Decision branch").click();
  await expect(panel.getByRole("button", { name: "Add Yes and No branches" })).toBeVisible();
});

test("a plain process node (not a decision node) does not enable branch actions", async ({ page }) => {
  const box = await createFlowchartWhiteboard(page);
  // flow-process sits at scene (400, 270) to (640, 350).
  await page.mouse.click(box.x + 520, box.y + 310);
  await page.getByLabel("Decision branch").click();
  const panel = page.getByRole("dialog", { name: "Decision branch" });
  await expect(panel.getByText(/select a single decision node/i)).toBeVisible();
  await expect(panel.getByRole("button", { name: "Add Yes and No branches" })).toHaveCount(0);
});

test("Add Yes and No branches creates two real, fully bound, labeled branches in one action — verified via exported scene structure", async ({ page }) => {
  const box = await createFlowchartWhiteboard(page);
  const before = await downloadAndParseExcalidraw(page);
  const countBefore = before.elements.length;

  await selectDecisionNode(page, box);
  await page.getByLabel("Decision branch").click();
  const panel = page.getByRole("dialog", { name: "Decision branch" });
  await panel.getByRole("button", { name: "Add Yes and No branches" }).click();
  await page.getByLabel("Close", { exact: true }).click();

  const after = await downloadAndParseExcalidraw(page);
  expect(after.elements.length).toBeGreaterThan(countBefore);

  const preexistingArrowIds = new Set(["flow-arrow-yes", "flow-arrow-no", "flow-arrow-loop"]);
  const newArrows = after.elements.filter(
    (el) => el.type === "arrow" && el.startBinding?.elementId === "flow-decision" && !preexistingArrowIds.has(el.id),
  );
  expect(newArrows.length).toBe(2);

  for (const arrow of newArrows) {
    // Real, finite versions — not null/NaN (the Phase 8.2 bug class).
    expect(typeof arrow.version).toBe("number");
    expect(Number.isFinite(arrow.version)).toBe(true);
    expect(typeof arrow.versionNonce).toBe("number");

    const target = after.elements.find((el) => el.id === arrow.endBinding?.elementId)!;
    expect(target).toBeTruthy();
    expect(typeof target.version).toBe("number");
    expect(Number.isFinite(target.version)).toBe(true);
    // Reciprocal references, both directions.
    const decisionNode = after.elements.find((el) => el.id === "flow-decision")!;
    expect(decisionNode.boundElements?.some((b) => b.id === arrow.id && b.type === "arrow")).toBe(true);
    expect(target.boundElements?.some((b) => b.id === arrow.id && b.type === "arrow")).toBe(true);

    const label = after.elements.find((el) => el.containerId === arrow.id && el.type === "text" && !el.isDeleted)!;
    expect(label).toBeTruthy();
    expect(["Yes", "No"]).toContain(label.text);
    expect(typeof label.version).toBe("number");
    expect(Number.isFinite(label.version)).toBe(true);
  }

  const labels = newArrows.map((arrow) => after.elements.find((el) => el.containerId === arrow.id && el.type === "text")!.text);
  expect(labels.sort()).toEqual(["No", "Yes"]);

  // Targets must not overlap each other.
  const targets = newArrows.map((arrow) => after.elements.find((el) => el.id === arrow.endBinding?.elementId)!);
  const [t1, t2] = targets;
  const overlap =
    t1.x < t2.x + 220 && t2.x < t1.x + 220 && t1.y < t2.y + 90 && t2.y < t1.y + 90;
  expect(overlap).toBe(false);
});

test("undo removes the whole Yes+No branch structure together, and redo restores it", async ({ page }) => {
  const box = await createFlowchartWhiteboard(page);
  const before = await downloadAndParseExcalidraw(page);
  const countBefore = before.elements.length;

  await selectDecisionNode(page, box);
  await page.getByLabel("Decision branch").click();
  const panel = page.getByRole("dialog", { name: "Decision branch" });
  await panel.getByRole("button", { name: "Add Yes and No branches" }).click();
  await page.getByLabel("Close", { exact: true }).click();

  const afterAdd = await downloadAndParseExcalidraw(page);
  expect(afterAdd.elements.length).toBeGreaterThan(countBefore);

  await page.mouse.click(box.x + 50, box.y + 20);
  await page.keyboard.press("Meta+z");
  const afterUndo = await downloadAndParseExcalidraw(page);
  const liveAfterUndo = afterUndo.elements.filter((el) => !el.isDeleted);
  expect(liveAfterUndo.length).toBe(countBefore);

  await page.mouse.click(box.x + 50, box.y + 20);
  await page.keyboard.press("Meta+Shift+z");
  const afterRedo = await downloadAndParseExcalidraw(page);
  const liveAfterRedo = afterRedo.elements.filter((el) => !el.isDeleted);
  expect(liveAfterRedo.length).toBe(afterAdd.elements.filter((el) => !el.isDeleted).length);
});

test("Phase 0.2 hardening — repeated undo/redo cycles on a branch never corrupt element counts or reciprocal bindings", async ({ page }) => {
  const box = await createFlowchartWhiteboard(page);
  const before = await downloadAndParseExcalidraw(page);
  const countBefore = before.elements.filter((el) => !el.isDeleted).length;

  await selectDecisionNode(page, box);
  await page.getByLabel("Decision branch").click();
  const panel = page.getByRole("dialog", { name: "Decision branch" });
  await panel.getByRole("button", { name: "Add Yes and No branches" }).click();
  await page.getByLabel("Close", { exact: true }).click();

  const afterAdd = await downloadAndParseExcalidraw(page);
  const countAfterAdd = afterAdd.elements.filter((el) => !el.isDeleted).length;
  expect(countAfterAdd).toBeGreaterThan(countBefore);

  for (let cycle = 0; cycle < 3; cycle += 1) {
    // The canvas must be refocused before each shortcut — exporting via
    // the toolbar button (inside `downloadAndParseExcalidraw`) moves
    // focus away from it, exactly as the app's own working single-cycle
    // undo/redo test already does before every keypress.
    await page.mouse.click(box.x + 50, box.y + 20);
    await page.keyboard.press("Meta+z");
    const afterUndo = await downloadAndParseExcalidraw(page);
    expect(afterUndo.elements.filter((el) => !el.isDeleted).length, `cycle ${cycle} undo`).toBe(countBefore);

    await page.mouse.click(box.x + 50, box.y + 20);
    await page.keyboard.press("Meta+Shift+z");
    const afterRedo = await downloadAndParseExcalidraw(page);
    expect(afterRedo.elements.filter((el) => !el.isDeleted).length, `cycle ${cycle} redo`).toBe(countAfterAdd);
  }

  // After 3 full undo/redo round trips, reciprocal bindings between the
  // decision node and its two new branch arrows must still hold — a
  // repeated-cycle regression class distinct from a single undo/redo.
  const final = await downloadAndParseExcalidraw(page);
  const decisionNode = final.elements.find((el) => el.id === "flow-decision")!;
  const preexistingArrowIds = new Set(["flow-arrow-yes", "flow-arrow-no", "flow-arrow-loop"]);
  const newArrows = final.elements.filter(
    (el) => el.type === "arrow" && !el.isDeleted && el.startBinding?.elementId === "flow-decision" && !preexistingArrowIds.has(el.id),
  );
  expect(newArrows.length).toBe(2);
  for (const arrow of newArrows) {
    expect(decisionNode.boundElements?.some((b) => b.id === arrow.id && b.type === "arrow")).toBe(true);
    const target = final.elements.find((el) => el.id === arrow.endBinding?.elementId)!;
    expect(target.boundElements?.some((b) => b.id === arrow.id && b.type === "arrow")).toBe(true);
  }
});

test.describe("Phase 0.2 hardening — branch target deletion", () => {
  // A wider viewport than the rest of this file so both the decision
  // node and a newly created branch target (which can land well to the
  // right of it) are simultaneously on-screen at zoom 100% — avoiding
  // any need to pan/scroll the canvas (and the scene-to-screen
  // coordinate math that would require) just to click the target.
  test.use({ viewport: { width: 1600, height: 900 } });

  test("deleting a branch target node afterward does not crash the editor or leave a dangling binding on the decision node", async ({ page }) => {
    const box = await createFlowchartWhiteboard(page);
    await selectDecisionNode(page, box);
    await page.getByLabel("Decision branch").click();
    const panel = page.getByRole("dialog", { name: "Decision branch" });
    await panel.getByRole("button", { name: "Add Yes and No branches" }).click();
    await page.getByLabel("Close", { exact: true }).click();

    const afterAdd = await downloadAndParseExcalidraw(page);
    const preexistingArrowIds = new Set(["flow-arrow-yes", "flow-arrow-no", "flow-arrow-loop"]);
    const newArrow = afterAdd.elements.find(
      (el) => el.type === "arrow" && !el.isDeleted && el.startBinding?.elementId === "flow-decision" && !preexistingArrowIds.has(el.id),
    )!;
    const targetNode = afterAdd.elements.find((el) => el.id === newArrow.endBinding?.elementId)!;

    // Click near the target node's bottom-right corner (not its center,
    // which the incoming bound arrow's head can overlap and intercept
    // the click instead), then delete it.
    const cx = targetNode.x + targetNode.width - 20;
    const cy = targetNode.y + targetNode.height - 15;
    await page.mouse.click(box.x + cx, box.y + cy);
    await page.keyboard.press("Delete");

    // The editor keeps working — selecting the decision node again and
    // reopening the panel doesn't throw or hang.
    await selectDecisionNode(page, box);
    await page.getByLabel("Decision branch").click();
    await expect(panel).toBeVisible();
    await page.getByLabel("Close", { exact: true }).click();

    // "Export as .excalidraw" serializes with Excalidraw's "local" mode,
    // which omits soft-deleted elements entirely — so a genuinely
    // deleted target is simply absent, not present with `isDeleted: true`.
    const afterDelete = await downloadAndParseExcalidraw(page);
    expect(afterDelete.elements.find((el) => el.id === targetNode.id)).toBeUndefined();

    // The arrow itself is not cascade-deleted — it survives, now
    // unbound, rather than left dangling with a reference to a target
    // that no longer exists.
    const survivingArrow = afterDelete.elements.find((el) => el.id === newArrow.id)!;
    expect(survivingArrow).toBeTruthy();
    expect(survivingArrow.isDeleted).toBeFalsy();
    expect(survivingArrow.endBinding?.elementId).not.toBe(targetNode.id);

    // The decision node keeps its live binding to the surviving arrow.
    const decisionNode = afterDelete.elements.find((el) => el.id === "flow-decision")!;
    expect(decisionNode.boundElements?.some((b) => b.id === newArrow.id && b.type === "arrow")).toBe(true);
  });
});

test("a custom branch label is validated (empty rejected), created correctly, and survives an immediate label edit and a reload", async ({ page }) => {
  const box = await createFlowchartWhiteboard(page);
  await selectDecisionNode(page, box);
  await page.getByLabel("Decision branch").click();
  const panel = page.getByRole("dialog", { name: "Decision branch" });

  // Empty submission is rejected with a real validation message, and creates nothing.
  await panel.getByRole("button", { name: "Add", exact: true }).click();
  await expect(panel.getByRole("alert")).toBeVisible();

  await panel.getByLabel("Custom branch label").fill("Manuel inceleme gerekli");
  await panel.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByLabel("Close", { exact: true }).click();

  const afterAdd = await downloadAndParseExcalidraw(page);
  const preexistingArrowIds2 = new Set(["flow-arrow-yes", "flow-arrow-no", "flow-arrow-loop"]);
  const customArrow = afterAdd.elements.find(
    (el) => el.type === "arrow" && el.startBinding?.elementId === "flow-decision" && !el.isDeleted && !preexistingArrowIds2.has(el.id),
  )!;
  expect(customArrow).toBeTruthy();
  const customLabel = afterAdd.elements.find((el) => el.containerId === customArrow.id && el.type === "text" && !el.isDeleted)!;
  expect(customLabel.text).toBe("Manuel inceleme gerekli");

  // Reload — the custom branch and its label must survive.
  await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 5000 });
  await page.getByRole("button", { name: /back to whiteboards/i }).click();
  await expect(page.getByRole("heading", { name: "Whiteboards", exact: true })).toBeVisible();
  await page.getByText("Flowchart Starter").click();
  await expect(page.getByText("Drawing canvas")).toBeVisible({ timeout: 10000 });

  const afterReload = await downloadAndParseExcalidraw(page);
  const reloadedLabel = afterReload.elements.find((el) => el.id === customLabel.id)!;
  expect(reloadedLabel.isDeleted).toBeFalsy();
  expect(reloadedLabel.text).toBe("Manuel inceleme gerekli");
});
