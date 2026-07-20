import { test, expect } from "@playwright/test";

/**
 * Real-browser (WebKit) coverage for Phase 5: the whiteboard template
 * customization panel. Since Excalidraw renders to `<canvas>`,
 * individual element colors aren't inspectable from the DOM — real
 * style-change verification is done by exporting the live scene as a
 * real `.excalidraw` file and parsing its JSON, the same technique
 * `e2e/whiteboards.spec.ts`'s own export tests already use. See
 * docs/WHITEBOARD_CUSTOMIZATION.md.
 */

async function createKanbanWhiteboard(page: import("@playwright/test").Page) {
  await page.goto("/e2e/fixtures/harness.html#/whiteboards");
  await page.getByRole("button", { name: /new from template/i }).click();
  const templateList = page.getByRole("list", { name: "Whiteboard templates" });
  await templateList.getByRole("button", { name: /kanban board/i }).click();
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
    elements: { id: string; type: string; backgroundColor?: string; customData?: { nexanote?: { role?: string } } }[];
  };
}

test("the customize panel lists all 7 style presets and 3 scope options on a template whiteboard", async ({ page }) => {
  await createKanbanWhiteboard(page);
  await page.getByLabel("Customize template").click();

  await expect(page.getByRole("heading", { name: "Customize template" })).toBeVisible();
  const presetGroup = page.getByRole("radiogroup", { name: "Style preset" });
  await expect(presetGroup.getByRole("radio")).toHaveCount(7);
  await expect(presetGroup).toContainText("Minimal");
  await expect(presetGroup).toContainText("Professional");
  await expect(presetGroup).toContainText("Modern");
  await expect(presetGroup).toContainText("Colorful");
  await expect(presetGroup).toContainText("Soft Pastel");
  await expect(presetGroup).toContainText("Dark Presentation");
  await expect(presetGroup).toContainText("High Contrast");

  const scopeGroup = page.getByRole("radiogroup", { name: "Customization scope" });
  await expect(scopeGroup.getByRole("radio")).toHaveCount(3);
});

test("applying Dark Presentation actually recolors the exported scene", async ({ page }) => {
  await createKanbanWhiteboard(page);
  await page.getByLabel("Customize template").click();
  await page.getByRole("radio", { name: /dark presentation/i }).click();
  await page.getByRole("radio", { name: /entire whiteboard/i }).click();
  await page.getByRole("button", { name: "Apply" }).click();
  await page.getByLabel("Close", { exact: true }).click();

  const scene = await downloadAndParseExcalidraw(page);
  const taggedShapes = scene.elements.filter(
    (el) => el.customData?.nexanote?.role === "shape" && (el.type === "rectangle" || el.type === "ellipse"),
  );
  expect(taggedShapes.length).toBeGreaterThan(0);
  // Dark Presentation always uses one of the family primaryText colors
  // (near-black/saturated) as the shape fill — never the original
  // pastel template background.
  for (const shape of taggedShapes) {
    expect(shape.backgroundColor).not.toBe("#e7f5ff"); // original Kanban "To Do" blue background
  }
});

test("Reset template styling restores the original colors after a real confirmation", async ({ page }) => {
  await createKanbanWhiteboard(page);
  await page.getByLabel("Customize template").click();
  await page.getByRole("radio", { name: /dark presentation/i }).click();
  await page.getByRole("radio", { name: /entire whiteboard/i }).click();
  await page.getByRole("button", { name: "Apply" }).click();

  await page.getByRole("button", { name: "Reset template styling" }).click();
  await expect(page.getByRole("heading", { name: "Reset template styling?" })).toBeVisible();
  await page.getByRole("button", { name: "Reset styling" }).click();
  await page.getByLabel("Close", { exact: true }).click();

  const scene = await downloadAndParseExcalidraw(page);
  const backlogColumn = scene.elements.find((el) => el.id === "kanban-col-0");
  expect(backlogColumn?.backgroundColor).toBe("#e9ecef"); // original "gray" family background
});

test("Apply is one undo step — Cmd+Z reverts every restyled element at once", async ({ page }) => {
  await createKanbanWhiteboard(page);
  await page.getByLabel("Customize template").click();
  await page.getByRole("radio", { name: /dark presentation/i }).click();
  await page.getByRole("radio", { name: /entire whiteboard/i }).click();
  await page.getByRole("button", { name: "Apply" }).click();
  await page.getByLabel("Close", { exact: true }).click();

  const canvas = page.getByText("Drawing canvas");
  const box = await canvas.boundingBox();
  if (!box) throw new Error("canvas has no bounding box");
  await page.mouse.click(box.x + 20, box.y + 20);
  await page.keyboard.press("Meta+z");

  const scene = await downloadAndParseExcalidraw(page);
  const backlogColumn = scene.elements.find((el) => el.id === "kanban-col-0");
  expect(backlogColumn?.backgroundColor).toBe("#e9ecef"); // back to the original color in one undo
});

test("a blank whiteboard with no template elements shows the empty state and no Apply action", async ({ page }) => {
  await page.goto("/e2e/fixtures/harness.html#/whiteboards");
  await page.getByRole("button", { name: /^new whiteboard$/i }).click();
  await expect(page.getByText("Drawing canvas")).toBeVisible({ timeout: 10000 });

  await page.getByLabel("Customize template").click();
  await expect(page.getByText(/no recognized template elements/i)).toBeVisible();
  await expect(page.getByRole("button", { name: "Apply" })).toHaveCount(0);
});

test("no external network requests occur while customizing a template", async ({ page }) => {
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

  await createKanbanWhiteboard(page);
  await page.getByLabel("Customize template").click();
  await page.getByRole("radio", { name: /modern/i }).click();
  await page.getByRole("radio", { name: /entire whiteboard/i }).click();
  await page.getByRole("button", { name: "Apply" }).click();

  expect(externalRequests).toEqual([]);
});
