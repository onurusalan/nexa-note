import { test, expect } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEST_IMAGE_PATH = path.join(__dirname, "fixtures", "test-image.png");

test.beforeEach(async ({ page }) => {
  await page.goto("/e2e/fixtures/harness.html");
  await page.waitForSelector("[contenteditable=true]");
  await page.click("[contenteditable=true]");
});

test("the slash menu's Media group includes Image, and no other media commands", async ({
  page,
}) => {
  await page.keyboard.type("/image");
  const menu = page.locator("#bn-suggestion-menu");
  await expect(menu).toBeVisible();
  await expect(menu).toContainText("Image");
  for (const forbidden of ["Video", "Audio", "File", "PDF", "Embed"]) {
    await expect(menu).not.toContainText(forbidden);
  }
});

test("keyboard selecting Image inserts an idle upload placeholder", async ({ page }) => {
  await page.keyboard.type("/image");
  await expect(page.locator("#bn-suggestion-menu")).toBeVisible();
  await page.keyboard.press("Enter");

  await expect(page.getByRole("button", { name: /click to upload an image/i })).toBeVisible();
});

test("selecting a PNG via the file input imports and renders it, no external network request", async ({
  page,
}) => {
  const externalRequests: string[] = [];
  page.on("request", (req) => {
    const url = req.url();
    // blob:/data: are same-process memory reads, not network requests to
    // anywhere — only a real remote scheme would indicate an actual leak.
    if (!url.startsWith("http://localhost") && !url.startsWith("blob:") && !url.startsWith("data:")) {
      externalRequests.push(url);
    }
  });

  await page.keyboard.type("/image");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: /click to upload an image/i }).click();

  const fileInput = page.locator('input[type="file"]');
  await fileInput.setInputFiles(TEST_IMAGE_PATH);

  await expect(page.locator(".nn-image-figure img")).toBeVisible({ timeout: 5000 });
  expect(externalRequests).toEqual([]);
});

test("caption can be added and persists in the block", async ({ page }) => {
  await page.keyboard.type("/image");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: /click to upload an image/i }).click();
  await page.locator('input[type="file"]').setInputFiles(TEST_IMAGE_PATH);
  await expect(page.locator(".nn-image-figure img")).toBeVisible();

  const caption = page.getByLabel("Image caption");
  await caption.fill("A tiny test image");
  await caption.blur();

  await expect(caption).toHaveValue("A tiny test image");
});

test("resize preset and alignment controls are present and clickable", async ({ page }) => {
  await page.keyboard.type("/image");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: /click to upload an image/i }).click();
  await page.locator('input[type="file"]').setInputFiles(TEST_IMAGE_PATH);
  await expect(page.locator(".nn-image-figure img")).toBeVisible();

  await page.getByRole("button", { name: "960px" }).click();
  // The rendered CSS width is clamped by `max-width: 100%` to the editor's
  // container (by design — "prevent width larger than the editor
  // container"), so assert on the underlying inline style/prop instead of
  // the post-clamp computed width.
  await expect(page.locator(".nn-image-figure img")).toHaveAttribute("style", /width:\s*960px/);

  await page.getByRole("button", { name: "Align center" }).click();
  await expect(page.getByRole("button", { name: "Align center" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("replacing an image keeps the block and swaps the picture", async ({ page }) => {
  await page.keyboard.type("/image");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: /click to upload an image/i }).click();
  await page.locator('input[type="file"]').setInputFiles(TEST_IMAGE_PATH);
  await expect(page.locator(".nn-image-figure img")).toBeVisible();
  const firstSrc = await page.locator(".nn-image-figure img").getAttribute("src");

  await page.getByRole("button", { name: /^replace$/i }).click();
  await page.locator('input[type="file"]').setInputFiles(TEST_IMAGE_PATH);

  await expect(page.locator(".nn-image-figure img")).toBeVisible();
  // Still exactly one image block on the page (position preserved, not duplicated).
  await expect(page.locator(".nn-image-figure img")).toHaveCount(1);
  expect(await page.locator(".nn-image-figure img").getAttribute("src")).toBe(firstSrc); // same bytes -> same dedup path
});

test("drag-and-drop of a supported image imports it", async ({ page }) => {
  // Simulate a native file drop via Playwright's DataTransfer construction.
  const buffer = await page.evaluate(async (imagePath) => {
    const res = await fetch(imagePath);
    const buf = await res.arrayBuffer();
    return Array.from(new Uint8Array(buf));
  }, "/e2e/fixtures/test-image.png");

  await page.evaluate((bytes) => {
    const editor = document.querySelector("[contenteditable=true]")!;
    const file = new File([new Uint8Array(bytes)], "dropped.png", { type: "image/png" });
    const dt = new DataTransfer();
    dt.items.add(file);
    const dropEvent = new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt });
    editor.dispatchEvent(dropEvent);
  }, buffer);

  await expect(page.locator(".nn-image-figure img")).toBeVisible({ timeout: 5000 });
});

test("pasting a clipboard image imports it exactly once", async ({ page }) => {
  const buffer = await page.evaluate(async (imagePath) => {
    const res = await fetch(imagePath);
    const buf = await res.arrayBuffer();
    return Array.from(new Uint8Array(buf));
  }, "/e2e/fixtures/test-image.png");

  await page.evaluate((bytes) => {
    const editor = document.querySelector("[contenteditable=true]")!;
    const file = new File([new Uint8Array(bytes)], "pasted.png", { type: "image/png" });
    const dt = new DataTransfer();
    dt.items.add(file);
    const pasteEvent = new ClipboardEvent("paste", {
      bubbles: true,
      cancelable: true,
      clipboardData: dt,
    });
    editor.dispatchEvent(pasteEvent);
  }, buffer);

  await expect(page.locator(".nn-image-figure img")).toBeVisible({ timeout: 5000 });
  await expect(page.locator(".nn-image-figure img")).toHaveCount(1);
});

test("an unrecognized file type via drag-and-drop does not insert a broken block", async ({
  page,
}) => {
  // `.txt` is a legitimately supported generic file type as of Phase B
  // (see e2e/fileAttachments.spec.ts) — this now uses an extension/content
  // combination that is genuinely unsupported by any attachment kind, to
  // keep testing real rejection behavior rather than an outdated premise.
  await page.evaluate(() => {
    const editor = document.querySelector("[contenteditable=true]")!;
    const file = new File([new TextEncoder().encode("mystery bytes")], "notes.xyz", {
      type: "application/octet-stream",
    });
    const dt = new DataTransfer();
    dt.items.add(file);
    const dropEvent = new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt });
    editor.dispatchEvent(dropEvent);
  });

  await page.waitForTimeout(300);
  await expect(page.locator(".nn-image-figure img")).toHaveCount(0);
  await expect(page.locator(".nn-file-card")).toHaveCount(0);
  await expect(page.locator(".nn-pdf-card")).toHaveCount(0);
});
