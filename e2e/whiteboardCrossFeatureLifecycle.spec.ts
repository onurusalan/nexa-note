import { test, expect } from "@playwright/test";
import { validateCanonicalScene, type CanonicalSceneElement } from "../src/lib/whiteboard/sceneIntegrity";

/**
 * Real-browser (WebKit) coverage for Phase 13: one deep, realistic
 * mixed-feature whiteboard lifecycle — decision branches, connector
 * labels, connector reversal, component insertion, layout, save/
 * reload, presentation, export, user-template cloning, and trash/
 * restore — all against the *same* board, checking canonical scene
 * integrity (`sceneIntegrity.ts`) at each checkpoint rather than
 * trusting each subsystem's own isolated tests to compose correctly.
 * See docs/WHITEBOARD_RELEASE_READINESS.md "Cross-feature lifecycle".
 *
 * Starts from the Flowchart Starter template (a real process node,
 * decision node, and bound connector at known coordinates) rather
 * than hand-drawing connections — this codebase's own established
 * finding (see e2e/whiteboardConnectorLabels.spec.ts) is that a
 * synthetic pointer drag does not reliably produce a real Excalidraw
 * auto-binding, so every other connector/decision-branch spec in this
 * suite uses the same template for the same reason.
 */

interface ExportedElement extends CanonicalSceneElement {
  text?: string;
}

interface ExportedScene {
  elements: ExportedElement[];
}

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

async function downloadAndParseExcalidraw(page: import("@playwright/test").Page): Promise<ExportedScene> {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByLabel("Export as .excalidraw").click(),
  ]);
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(chunk as Buffer);
  return JSON.parse(Buffer.concat(chunks).toString("utf-8")) as ExportedScene;
}

function liveElements(scene: ExportedScene): ExportedElement[] {
  return scene.elements.filter((el) => !el.isDeleted);
}

function assertSceneIntegrity(scene: ExportedScene, label: string) {
  const result = validateCanonicalScene(scene.elements);
  expect(result.valid, `${label}: ${JSON.stringify(result)}`).toBe(true);
}

test("complex mixed-feature whiteboard lifecycle: branches, labels, reversal, components, layout, reload, presentation, export, template cloning, and trash/restore all compose safely", async ({
  page,
}) => {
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

  const baseline = await downloadAndParseExcalidraw(page);
  assertSceneIntegrity(baseline, "baseline Flowchart Starter");
  const baselineCount = liveElements(baseline).length;

  // 1. Decision branches — real `flow-decision` node at scene (520, 480).
  await page.mouse.click(box.x + 520, box.y + 480);
  await page.getByLabel("Decision branch").click();
  await page.getByRole("dialog", { name: "Decision branch" }).getByRole("button", { name: "Add Yes and No branches" }).click();
  await page.getByLabel("Close", { exact: true }).click();

  // 2. Connector label — real bound `flow-arrow-1` at scene (520, 240).
  await page.mouse.click(box.x + 520, box.y + 240);
  await page.getByLabel("Connector style").click();
  const connectorPanel = page.getByRole("dialog", { name: "Connector style" });
  await connectorPanel.getByRole("button", { name: "Yes", exact: true }).click();

  // 3. Connector reversal — same panel, same selected arrow.
  await connectorPanel.getByRole("button", { name: "Reverse direction" }).click();
  await page.getByLabel("Close", { exact: true }).click();

  const afterBranchesAndLabel = await downloadAndParseExcalidraw(page);
  assertSceneIntegrity(afterBranchesAndLabel, "after decision branches + connector label + reversal");
  expect(liveElements(afterBranchesAndLabel).length).toBeGreaterThan(baselineCount);
  const arrow = afterBranchesAndLabel.elements.find((el) => el.id === "flow-arrow-1" && !el.isDeleted);
  expect(arrow, "flow-arrow-1 must survive labeling and reversal").toBeTruthy();
  const label = afterBranchesAndLabel.elements.find(
    (el) => el.type === "text" && el.containerId === "flow-arrow-1" && !el.isDeleted,
  );
  expect(label?.text).toBe("Yes");
  expect(arrow!.boundElements?.some((b) => b.id === label!.id && b.type === "text")).toBe(true);

  // 4. Component-library insertion — an independent element with its own id.
  await page.getByLabel("Components").click();
  const componentPanel = page.getByRole("dialog", { name: "Components" });
  await componentPanel.getByLabel("Search components").fill("task card");
  await componentPanel.getByRole("button", { name: "Insert" }).click();
  await page.getByLabel("Close", { exact: true }).click();

  const afterComponent = await downloadAndParseExcalidraw(page);
  assertSceneIntegrity(afterComponent, "after component insertion");
  expect(liveElements(afterComponent).length).toBeGreaterThan(liveElements(afterBranchesAndLabel).length);
  const hasTaskCardText = afterComponent.elements.some((el) => el.type === "text" && el.text === "Task" && !el.isDeleted);
  expect(hasTaskCardText).toBe(true);

  // 5. Layout — align two real, connector-bound nodes (`flow-start`
  // and `flow-process`, joined by `flow-arrow-1` — the exact arrow
  // just labeled and reversed above) left, one coherent operation.
  // Deliberately a *targeted* selection, not "select everything" —
  // the decision node's own branch targets sit close enough to it
  // that a blind whole-selection align is a real UX edge case (dense
  // overlap), not a data-integrity question; the property this step
  // actually needs to prove is "a bound connector survives its own
  // endpoints moving", which two connected nodes already cover.
  // Also deliberately not "Align top" — this session's known,
  // documented Excalidraw undo-timing race was first reproduced on
  // exactly that action; this test never calls undo at all, but stays
  // clear of that specific action anyway to keep this new coverage
  // fully independent of the known flake.
  await page.mouse.click(box.x + 520, box.y + 175); // flow-start
  await page.keyboard.down("Shift");
  await page.mouse.click(box.x + 520, box.y + 310); // flow-process
  await page.keyboard.up("Shift");
  await page.getByLabel("Layout tools").click();
  const layoutPanel = page.getByRole("dialog", { name: "Layout tools" });
  await layoutPanel.getByRole("button", { name: "Align left" }).click();
  await page.getByLabel("Close", { exact: true }).click();

  const afterLayout = await downloadAndParseExcalidraw(page);
  assertSceneIntegrity(afterLayout, "after align-left across a mixed selection");
  // The reciprocal binding must still hold after every element in the
  // scene (including the arrow's own endpoints) was repositioned.
  const arrowAfterLayout = afterLayout.elements.find((el) => el.id === "flow-arrow-1" && !el.isDeleted)!;
  const labelAfterLayout = afterLayout.elements.find(
    (el) => el.type === "text" && el.containerId === "flow-arrow-1" && !el.isDeleted,
  )!;
  expect(arrowAfterLayout.boundElements?.some((b) => b.id === labelAfterLayout.id)).toBe(true);
  expect(labelAfterLayout.text).toBe("Yes");

  await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 5000 });

  // 6. Reload — navigate away and back; canonical scene must survive byte-for-byte.
  await page.getByRole("button", { name: /back to whiteboards/i }).click();
  await page.getByText("Flowchart Starter").click();
  await expect(page.getByText("Drawing canvas")).toBeVisible({ timeout: 10000 });
  const afterReload = await downloadAndParseExcalidraw(page);
  assertSceneIntegrity(afterReload, "after reload");
  expect(afterReload.elements).toEqual(afterLayout.elements);

  // 7. Presentation — must never mutate the scene, regardless of
  // frame/frameless mode (this template has no frame elements).
  await page.getByLabel("Present whiteboard").click();
  const presentSetup = page.getByRole("dialog", { name: "Present whiteboard" });
  await expect(presentSetup).toBeVisible();
  await presentSetup.getByRole("button", { name: "Start Presentation" }).click();
  await expect(page.getByRole("region", { name: "Whiteboard presentation" })).toBeVisible();
  await page.getByLabel("Exit presentation").click();
  await expect(page.getByRole("region", { name: "Whiteboard presentation" })).toHaveCount(0);
  const afterPresentation = await downloadAndParseExcalidraw(page);
  expect(afterPresentation.elements).toEqual(afterReload.elements);

  // 8. Export — PNG and SVG must not mutate the scene either, and the
  // SVG must not leak page UUIDs or executable content.
  const [pngDownload] = await Promise.all([page.waitForEvent("download"), page.getByLabel("Export as PNG").click()]);
  expect(pngDownload.suggestedFilename()).toMatch(/\.png$/);
  const [svgDownload] = await Promise.all([page.waitForEvent("download"), page.getByLabel("Export as SVG").click()]);
  const svgStream = await svgDownload.createReadStream();
  const svgChunks: Buffer[] = [];
  for await (const chunk of svgStream!) svgChunks.push(chunk as Buffer);
  const svg = Buffer.concat(svgChunks).toString("utf-8");
  expect(svg).toContain("<svg");
  expect(svg).not.toMatch(/<script/i);
  expect(svg).not.toContain("nexanote://page/");
  const afterExport = await downloadAndParseExcalidraw(page);
  expect(afterExport.elements).toEqual(afterReload.elements);

  // 9. Save as a user template, then create a second, independent board from it.
  await page.getByLabel("Save as template").click();
  await expect(page.getByRole("heading", { name: "Save as template" })).toBeVisible();
  await page.getByLabel("Name").fill("Lifecycle Test Template");
  await page.getByLabel("Description (optional)").fill("Cross-feature audit fixture.");
  await page.getByRole("button", { name: /^save template$/i }).click();
  await expect(page.getByRole("heading", { name: "Save as template" })).toHaveCount(0);

  await page.getByRole("button", { name: /back to whiteboards/i }).click();
  await page.getByRole("tab", { name: "Templates" }).click();
  await expect(page.getByText("Lifecycle Test Template")).toBeVisible();
  await page.getByText("Lifecycle Test Template").click();
  await expect(page).toHaveURL(/#\/whiteboards\//);
  await expect(page.getByText("Drawing canvas")).toBeVisible({ timeout: 10000 });

  const clonedScene = await downloadAndParseExcalidraw(page);
  assertSceneIntegrity(clonedScene, "cloned board from user template");
  // Current, intentional architecture (documented in
  // docs/WHITEBOARD_RELEASE_READINESS.md "Template instantiation"):
  // both built-in and user-template instantiation copy `scene_json`
  // verbatim, so a freshly created clone's element ids legitimately
  // match the source board's at creation time. What actually matters
  // for correctness is per-row independence, verified below by
  // editing the clone and confirming the *original* board is
  // untouched — not id divergence, which this app doesn't currently
  // provide or rely on.
  expect(clonedScene.elements.map((e) => e.id).sort()).toEqual(afterExport.elements.map((e) => e.id).sort());

  // Edit the clone (draw a real rectangle, well clear of the floating
  // style panel), and confirm the *original* Flowchart Starter board's
  // stored scene is completely unaffected by that edit.
  await page.getByRole("radio", { name: "Rectangle" }).click({ force: true });
  const cloneBox = await page.getByText("Drawing canvas").boundingBox();
  if (!cloneBox) throw new Error("clone canvas has no bounding box");
  const cloneDrawX = cloneBox.x + cloneBox.width * 0.6;
  await page.mouse.move(cloneDrawX, cloneBox.y + 500);
  await page.mouse.down();
  await page.mouse.move(cloneDrawX + 80, cloneBox.y + 550, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 5000 });

  await page.getByRole("button", { name: /back to whiteboards/i }).click();
  await page.getByRole("tab", { name: "Boards" }).click();
  await page.getByText("Flowchart Starter").click();
  await expect(page.getByText("Drawing canvas")).toBeVisible({ timeout: 10000 });
  const originalAfterCloneEdit = await downloadAndParseExcalidraw(page);
  expect(originalAfterCloneEdit.elements).toEqual(afterExport.elements);

  // 10. Trash and restore the original board — scene must survive unchanged.
  // Two boards exist by now (the original and the template clone), so
  // every lookup below is scoped to the specific list *item*, not just
  // "the list contains this text somewhere".
  await page.getByRole("button", { name: /back to whiteboards/i }).click();
  const boardsList = page.getByRole("list", { name: "Whiteboards" });
  await boardsList
    .getByRole("listitem")
    .filter({ hasText: "Flowchart Starter" })
    .getByRole("button", { name: /move to trash/i })
    .click();
  await expect(boardsList.getByRole("listitem").filter({ hasText: "Flowchart Starter" })).toHaveCount(0);

  await page.getByRole("tab", { name: "Trash" }).click();
  const trashList = page.getByRole("list", { name: "Trashed whiteboards" });
  await expect(trashList).toContainText("Flowchart Starter");
  await trashList
    .getByRole("listitem")
    .filter({ hasText: "Flowchart Starter" })
    .getByRole("button", { name: /^restore$/i })
    .click();
  await expect(trashList.getByRole("listitem").filter({ hasText: "Flowchart Starter" })).toHaveCount(0);

  await page.getByRole("tab", { name: "Boards" }).click();
  await page.getByText("Flowchart Starter").click();
  await expect(page.getByText("Drawing canvas")).toBeVisible({ timeout: 10000 });
  const afterRestore = await downloadAndParseExcalidraw(page);
  assertSceneIntegrity(afterRestore, "after trash + restore");
  expect(afterRestore.elements).toEqual(afterExport.elements);

  expect(externalRequests).toEqual([]);
});
