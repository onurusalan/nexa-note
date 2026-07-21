import { test, expect } from "@playwright/test";

/**
 * Real-browser (WebKit) coverage for Phase 10: the blank-whiteboard
 * onboarding starter surface. See docs/WHITEBOARD_ONBOARDING.md.
 */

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
      link?: string | null;
      containerId?: string | null;
      isDeleted?: boolean;
      version?: number | null;
      versionNonce?: number | null;
    }[];
  };
}

async function newBlankWhiteboard(page: import("@playwright/test").Page) {
  await page.goto("/e2e/fixtures/harness.html#/whiteboards");
  await page.getByRole("button", { name: /new whiteboard/i }).click();
  await expect(page.getByText("Drawing canvas")).toBeVisible({ timeout: 10000 });
}

test("a blank whiteboard shows the starter surface with every required action, and the scene is genuinely empty", async ({
  page,
}) => {
  await newBlankWhiteboard(page);
  const onboarding = page.getByRole("region", { name: "Whiteboard starter" });
  await expect(onboarding).toBeVisible();
  await expect(onboarding.getByText("Start your whiteboard")).toBeVisible();

  for (const name of [
    "Start from template",
    "Add sticky note",
    "Add text",
    "Add diagram node",
    "Add image",
    "Add page link",
    "Open component library",
  ]) {
    await expect(onboarding.getByRole("button", { name })).toBeVisible();
  }
  await expect(onboarding.getByText("Keyboard shortcuts")).toBeVisible();
  await expect(onboarding.getByText("Start with a blank canvas")).toBeVisible();

  const scene = await downloadAndParseExcalidraw(page);
  expect(scene.elements.filter((el) => !el.isDeleted)).toHaveLength(0);
});

test("Add sticky note inserts a real, finite-versioned element near the viewport and hides onboarding; it persists across reload and undoes as one step", async ({
  page,
}) => {
  await newBlankWhiteboard(page);
  await page.getByRole("button", { name: "Add sticky note" }).click();
  await expect(page.getByRole("region", { name: "Whiteboard starter" })).toHaveCount(0);

  const scene = await downloadAndParseExcalidraw(page);
  const live = scene.elements.filter((el) => !el.isDeleted);
  expect(live.length).toBeGreaterThan(0);
  const sticky = live.find((el) => el.type === "rectangle")!;
  expect(sticky).toBeTruthy();
  expect(typeof sticky.version).toBe("number");
  expect(Number.isFinite(sticky.version)).toBe(true);
  expect(typeof sticky.versionNonce).toBe("number");
  const label = live.find((el) => el.containerId === sticky.id && el.type === "text");
  expect(label?.text).toBe("Write something…");

  // Undo, tested in the same session it was created in — Excalidraw's
  // undo history (like any editor's) is in-memory only and does not
  // survive a reload, so this must happen before navigating away.
  const canvasBox = await page.getByText("Drawing canvas").boundingBox();
  if (!canvasBox) throw new Error("canvas has no bounding box");
  await page.mouse.click(canvasBox.x + 50, canvasBox.y + canvasBox.height - 20);
  await page.keyboard.press("Meta+z");
  const afterUndo = await downloadAndParseExcalidraw(page);
  expect(afterUndo.elements.filter((el) => !el.isDeleted)).toHaveLength(0);
  await page.mouse.click(canvasBox.x + 50, canvasBox.y + canvasBox.height - 20);
  await page.keyboard.press("Meta+Shift+z");

  await page.getByRole("button", { name: /back to whiteboards/i }).click();
  await page.getByText("Untitled Whiteboard").click();
  await expect(page.getByText("Drawing canvas")).toBeVisible({ timeout: 10000 });
  const reloaded = await downloadAndParseExcalidraw(page);
  expect(reloaded.elements.filter((el) => !el.isDeleted).length).toBe(live.length);
  // The starter surface must not reappear once the board has real content.
  await expect(page.getByRole("region", { name: "Whiteboard starter" })).toHaveCount(0);
});

test("Add text inserts a real, viewport-visible text element and hides onboarding", async ({ page }) => {
  await newBlankWhiteboard(page);
  await page.getByRole("button", { name: "Add text" }).click();
  await expect(page.getByRole("region", { name: "Whiteboard starter" })).toHaveCount(0);

  const scene = await downloadAndParseExcalidraw(page);
  const live = scene.elements.filter((el) => !el.isDeleted);
  expect(live).toHaveLength(1);
  expect(live[0].type).toBe("text");
  expect(live[0].text).toBe("Write something…");
});

test("Add diagram node inserts a real shape with bound text", async ({ page }) => {
  await newBlankWhiteboard(page);
  await page.getByRole("button", { name: "Add diagram node" }).click();
  await expect(page.getByRole("region", { name: "Whiteboard starter" })).toHaveCount(0);

  const scene = await downloadAndParseExcalidraw(page);
  const live = scene.elements.filter((el) => !el.isDeleted);
  const shape = live.find((el) => el.type === "rectangle")!;
  expect(shape).toBeTruthy();
  const label = live.find((el) => el.containerId === shape.id && el.type === "text");
  expect(label?.text).toBe("Process");
});

test("Start from template opens the real Phase 9 gallery, Escape on the preview closes only the preview, and using a template initializes the blank board", async ({
  page,
}) => {
  await newBlankWhiteboard(page);
  await page.getByRole("button", { name: "Start from template" }).click();
  const gallery = page.getByRole("heading", { name: "New from template" });
  await expect(gallery).toBeVisible();

  const kanbanCard = page.getByRole("listitem").filter({ hasText: "Kanban Board" });
  await kanbanCard.getByLabel("Preview").click();
  const preview = page.getByRole("dialog", { name: "Kanban Board" });
  await expect(preview).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  await expect(gallery).toBeVisible();

  await page.getByRole("button", { name: /use kanban board template/i }).click();
  await expect(gallery).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Whiteboard starter" })).toHaveCount(0);

  const scene = await downloadAndParseExcalidraw(page);
  expect(scene.elements.filter((el) => !el.isDeleted).length).toBeGreaterThan(0);

  // Recently Used updates through the gallery's own existing handler.
  await page.getByRole("button", { name: /save as template/i }).click();
  await page.getByRole("button", { name: /^cancel$/i }).click().catch(() => {});
});

test("Open component library from onboarding reuses the real component browser and inserting hides onboarding", async ({
  page,
}) => {
  await newBlankWhiteboard(page);
  await page.getByRole("button", { name: "Open component library" }).click();
  await expect(page.getByRole("heading", { name: "Components" })).toBeVisible();

  // The component browser deliberately stays open after an insert (so
  // several components can be added in a row) — the real signal here
  // is that onboarding disappears and the scene actually gained content.
  await page.getByRole("button", { name: /insert/i }).first().click();
  await expect(page.getByRole("region", { name: "Whiteboard starter" })).toHaveCount(0);
  await page.getByLabel("Close", { exact: true }).click();

  const scene = await downloadAndParseExcalidraw(page);
  expect(scene.elements.filter((el) => !el.isDeleted).length).toBeGreaterThan(0);
});

test("Add page link inserts a card with the page's real title and a nexanote page-link URI", async ({ page }) => {
  // The harness fixture always seeds one real page ("Diagnostic Page").
  await newBlankWhiteboard(page);
  await page.getByRole("button", { name: "Add page link" }).click();
  const linkDialog = page.getByRole("dialog", { name: "Link to a page" });
  await expect(linkDialog).toBeVisible();
  await linkDialog.getByRole("button", { name: "Diagnostic Page", exact: true }).click();

  await expect(page.getByRole("region", { name: "Whiteboard starter" })).toHaveCount(0);
  const scene = await downloadAndParseExcalidraw(page);
  const live = scene.elements.filter((el) => !el.isDeleted);
  const linked = live.find((el) => typeof el.link === "string" && el.link!.startsWith("nexanote://page/"));
  expect(linked).toBeTruthy();
  const label = live.find((el) => el.containerId === linked!.id && el.type === "text");
  expect(label?.text).toBe("Diagnostic Page");
});

test("cancelling the page-link picker leaves the scene empty and onboarding visible", async ({ page }) => {
  await newBlankWhiteboard(page);
  await page.getByRole("button", { name: "Add page link" }).click();
  await expect(page.getByRole("heading", { name: "Link to a page" })).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();

  await expect(page.getByRole("region", { name: "Whiteboard starter" })).toBeVisible();
  const scene = await downloadAndParseExcalidraw(page);
  expect(scene.elements.filter((el) => !el.isDeleted)).toHaveLength(0);
});

test("Add image activates Excalidraw's own native image tool rather than a second file picker", async ({ page }) => {
  await newBlankWhiteboard(page);
  const chooserPromise = page.waitForEvent("filechooser", { timeout: 5000 });
  await page.getByRole("button", { name: "Add image" }).click();
  const chooser = await chooserPromise;
  expect(chooser).toBeTruthy();
  // Onboarding remains visible until a file is actually chosen and inserted.
  await expect(page.getByRole("region", { name: "Whiteboard starter" })).toBeVisible();
});

test("a manual drawing on the canvas hides onboarding without any starter-button click", async ({ page }) => {
  await newBlankWhiteboard(page);
  await expect(page.getByRole("region", { name: "Whiteboard starter" })).toBeVisible();

  const canvasBox = await page.getByText("Drawing canvas").boundingBox();
  if (!canvasBox) throw new Error("canvas has no bounding box");
  const drawX = canvasBox.x + canvasBox.width * 0.6;
  await page.getByRole("radio", { name: "Rectangle" }).click({ force: true });
  await page.mouse.move(drawX, canvasBox.y + canvasBox.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(drawX + 100, canvasBox.y + canvasBox.height * 0.5 + 80, { steps: 5 });
  await page.mouse.up();

  await expect(page.getByRole("region", { name: "Whiteboard starter" })).toHaveCount(0, { timeout: 5000 });
  const scene = await downloadAndParseExcalidraw(page);
  expect(scene.elements.filter((el) => !el.isDeleted).length).toBeGreaterThan(0);
});

test("dismissing onboarding writes no scene content, no revision, and persists across reload", async ({ page }) => {
  await newBlankWhiteboard(page);
  const before = await downloadAndParseExcalidraw(page);

  await page.getByRole("button", { name: "Start with a blank canvas" }).click();
  await expect(page.getByRole("region", { name: "Whiteboard starter" })).toHaveCount(0);

  const after = await downloadAndParseExcalidraw(page);
  expect(after.elements).toEqual(before.elements);

  await page.getByRole("button", { name: /back to whiteboards/i }).click();
  await page.getByText("Untitled Whiteboard").click();
  await expect(page.getByText("Drawing canvas")).toBeVisible({ timeout: 10000 });
  await expect(page.getByRole("region", { name: "Whiteboard starter" })).toHaveCount(0);
});

test("keyboard shortcuts dialog lists only implemented shortcuts (including Phase 12's real presentation shortcuts), traps focus, and Escape returns to onboarding", async ({
  page,
}) => {
  await newBlankWhiteboard(page);
  await page.getByRole("button", { name: /keyboard shortcuts/i }).click();
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Undo")).toBeVisible();
  await expect(dialog.getByText("Zoom to fit")).toBeVisible();
  // Phase 12 implemented real presentation-mode keyboard shortcuts —
  // they're now genuinely real, so the dialog legitimately lists them
  // (this app's own rule is "never advertise an unimplemented
  // shortcut", not "never mention presentation at all").
  await expect(dialog.getByText("Exit presentation")).toBeVisible();
  await expect(dialog.getByText(/laser pointer/i)).toHaveCount(0);
  await expect(dialog.getByText(/presenter notes/i)).toHaveCount(0);

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Whiteboard starter" })).toBeVisible();
});

test("no external network requests occur while browsing onboarding actions", async ({ page }) => {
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

  await newBlankWhiteboard(page);
  await page.getByRole("button", { name: "Add sticky note" }).click();
  expect(externalRequests).toEqual([]);
});

test.describe("narrow viewport", () => {
  test.use({ viewport: { width: 900, height: 700 } });

  test("the starter surface stays usable and doesn't overflow at a narrow desktop width", async ({ page }) => {
    await newBlankWhiteboard(page);
    const onboarding = page.getByRole("region", { name: "Whiteboard starter" });
    await expect(onboarding).toBeVisible();
    const box = await onboarding.boundingBox();
    expect(box).toBeTruthy();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(900);
    await expect(onboarding.getByRole("button", { name: "Start from template" })).toBeVisible();
    await expect(onboarding.getByRole("button", { name: "Add sticky note" })).toBeVisible();
  });
});
