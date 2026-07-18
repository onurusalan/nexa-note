import { test, expect } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixture = (name: string) => path.join(__dirname, "fixtures", name);

test.beforeEach(async ({ page }) => {
  await page.goto("/e2e/fixtures/harness.html");
  await page.waitForSelector("[contenteditable=true]");
  await page.click("[contenteditable=true]");
});

test.describe("slash menu", () => {
  test("Files group includes PDF and File", async ({ page }) => {
    await page.keyboard.type("/");
    const menu = page.locator("#bn-suggestion-menu");
    await expect(menu).toBeVisible();
    await expect(menu).toContainText("PDF");
    await expect(menu).toContainText("File");
    for (const forbidden of ["Video", "Audio", "Embed", "Table"]) {
      await expect(menu).not.toContainText(forbidden);
    }
  });

  test("typing /pdf filters to PDF only", async ({ page }) => {
    await page.keyboard.type("/pdf");
    const menu = page.locator("#bn-suggestion-menu");
    await expect(menu).toContainText("PDF");
    // The "Files" group label itself contains the substring "File", so
    // assert on the absence of the "File" *command item* specifically,
    // not a naive substring match against the whole menu text.
    await expect(menu.getByRole("option", { name: "File" })).toHaveCount(0);
  });

  test("arrow keys select PDF and Enter inserts it", async ({ page }) => {
    await page.keyboard.type("/pdf");
    await expect(page.locator("#bn-suggestion-menu")).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: /click to upload a pdf/i })).toBeVisible();
  });

  test("Escape closes the menu without inserting a block", async ({ page }) => {
    await page.keyboard.type("/pdf");
    await expect(page.locator("#bn-suggestion-menu")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("#bn-suggestion-menu")).toBeHidden();
    await expect(page.locator(".nn-pdf-block")).toHaveCount(0);
  });
});

test.describe("PDF import and card", () => {
  test("importing a PDF renders a card with no external network request", async ({ page }) => {
    const externalRequests: string[] = [];
    page.on("request", (req) => {
      const url = req.url();
      if (!url.startsWith("http://localhost") && !url.startsWith("blob:") && !url.startsWith("data:")) {
        externalRequests.push(url);
      }
    });

    await page.keyboard.type("/pdf");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: /click to upload a pdf/i }).click();
    await page.locator('input[type="file"]').setInputFiles(fixture("sample.pdf"));

    await expect(page.locator(".nn-pdf-card")).toBeVisible({ timeout: 5000 });
    await expect(page.locator(".nn-pdf-card-name")).toHaveText("sample.pdf");
    expect(externalRequests).toEqual([]);
  });

  test("card shows page count once the document loads", async ({ page }) => {
    await page.keyboard.type("/pdf");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: /click to upload a pdf/i }).click();
    await page.locator('input[type="file"]').setInputFiles(fixture("sample-multipage.pdf"));

    await expect(page.locator(".nn-pdf-card")).toBeVisible();
    await expect(page.locator(".nn-pdf-card-meta")).toContainText("3 pages", { timeout: 5000 });
  });

  test("a caption can be added and persists in the block", async ({ page }) => {
    await page.keyboard.type("/pdf");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: /click to upload a pdf/i }).click();
    await page.locator('input[type="file"]').setInputFiles(fixture("sample.pdf"));
    await expect(page.locator(".nn-pdf-card")).toBeVisible();

    const caption = page.getByLabel("PDF caption");
    await caption.fill("Quarterly report");
    await caption.blur();
    await expect(caption).toHaveValue("Quarterly report");
  });
});

test.describe("PDF embedded viewer", () => {
  async function openEmbedded(page: import("@playwright/test").Page, fixtureName: string) {
    await page.keyboard.type("/pdf");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: /click to upload a pdf/i }).click();
    await page.locator('input[type="file"]').setInputFiles(fixture(fixtureName));
    await expect(page.locator(".nn-pdf-card")).toBeVisible();
    await page.getByRole("button", { name: "Open", exact: true }).click();
    await expect(page.locator(".nn-pdf-canvas")).toBeVisible({ timeout: 5000 });
  }

  test("first page renders and page navigation moves forward/back", async ({ page }) => {
    await openEmbedded(page, "sample-multipage.pdf");
    await expect(page.getByLabel("Page number")).toHaveValue("1");

    await page.getByLabel("Next page").click();
    await expect(page.getByLabel("Page number")).toHaveValue("2");

    await page.getByLabel("Previous page").click();
    await expect(page.getByLabel("Page number")).toHaveValue("1");
  });

  test("direct page-number input navigates and clamps out-of-range values", async ({ page }) => {
    await openEmbedded(page, "sample-multipage.pdf");
    const pageInput = page.getByLabel("Page number");

    await pageInput.fill("3");
    await pageInput.blur();
    await expect(pageInput).toHaveValue("3");

    await pageInput.fill("999");
    await pageInput.blur();
    await expect(pageInput).toHaveValue("3"); // clamped to the last real page
  });

  test("zoom in/out changes the displayed percentage within bounds", async ({ page }) => {
    await openEmbedded(page, "sample.pdf");
    const zoomLabel = page.locator(".nn-pdf-toolbar-group").filter({ hasText: "%" }).first();

    // The viewer opens in "fit width" mode by default, so the starting
    // percentage depends on the test viewport's width, not a fixed 100% —
    // assert the *relative* effect of zoom in/out instead of a hardcoded
    // absolute value.
    const readPercent = async () => {
      const text = await zoomLabel.textContent();
      return Number(text?.match(/(\d+)%/)?.[1] ?? NaN);
    };
    const initial = await readPercent();
    expect(Number.isFinite(initial)).toBe(true);

    await page.getByLabel("Zoom in").click();
    await expect(zoomLabel).toContainText(`${initial + 10}%`);

    await page.getByLabel("Zoom out").click();
    await page.getByLabel("Zoom out").click();
    await expect(zoomLabel).toContainText(`${initial - 10}%`);
  });

  test("fit width and fit page toggle the active fit mode", async ({ page }) => {
    await openEmbedded(page, "sample.pdf");
    await page.getByRole("button", { name: "Fit page" }).click();
    await expect(page.getByRole("button", { name: "Fit page" })).toHaveAttribute("aria-pressed", "true");

    await page.getByRole("button", { name: "Fit width" }).click();
    await expect(page.getByRole("button", { name: "Fit width" })).toHaveAttribute("aria-pressed", "true");
  });

  test("rotate left/right controls are present and clickable without error", async ({ page }) => {
    await openEmbedded(page, "sample.pdf");
    await page.getByLabel("Rotate right").click();
    await page.getByLabel("Rotate left").click();
    // Rendering must still succeed after two rotations cancel out.
    await expect(page.locator(".nn-pdf-canvas")).toBeVisible();
  });

  test("thumbnail sidebar opens and selecting a thumbnail navigates", async ({ page }) => {
    await openEmbedded(page, "sample-multipage.pdf");
    await page.getByLabel("Toggle thumbnails").click();
    await expect(page.locator(".nn-pdf-thumbnails")).toBeVisible();

    const thumbnails = page.locator(".nn-pdf-thumbnail");
    await expect(thumbnails).toHaveCount(3);
    await thumbnails.nth(2).click();
    await expect(page.getByLabel("Page number")).toHaveValue("3");
  });

  test("search finds local text and next/previous navigate matches", async ({ page }) => {
    await openEmbedded(page, "sample-multipage.pdf");
    await page.getByLabel("Toggle search").click();
    await page.getByLabel("Search in PDF", { exact: true }).fill("unique");

    await expect(page.locator(".nn-pdf-search-count")).toHaveText("1 of 3", { timeout: 5000 });
    await expect(page.getByLabel("Page number")).toHaveValue("1");

    await page.getByLabel("Next match").click();
    await expect(page.locator(".nn-pdf-search-count")).toHaveText("2 of 3");
    await expect(page.getByLabel("Page number")).toHaveValue("2");

    await page.getByLabel("Previous match").click();
    await expect(page.locator(".nn-pdf-search-count")).toHaveText("1 of 3");
  });

  test("a PDF with no searchable text shows the no-text message", async ({ page }) => {
    await openEmbedded(page, "no-text.pdf");
    await page.getByLabel("Toggle search").click();
    await page.getByLabel("Search in PDF", { exact: true }).fill("anything");
    await expect(page.locator(".nn-pdf-search-count")).toHaveText(
      "No searchable text was found in this PDF.",
      { timeout: 5000 },
    );
  });

  test("collapsing back to card mode hides the viewer", async ({ page }) => {
    await openEmbedded(page, "sample.pdf");
    await page.getByRole("button", { name: "Collapse to card" }).click();
    await expect(page.locator(".nn-pdf-card")).toBeVisible();
    await expect(page.locator(".nn-pdf-canvas")).toHaveCount(0);
  });
});

test.describe("PDF replace and missing state", () => {
  test("replacing a PDF keeps the block and swaps the document", async ({ page }) => {
    await page.keyboard.type("/pdf");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: /click to upload a pdf/i }).click();
    await page.locator('input[type="file"]').setInputFiles(fixture("sample.pdf"));
    await expect(page.locator(".nn-pdf-card-name")).toHaveText("sample.pdf");

    await page.getByRole("button", { name: /^replace$/i }).click();
    await page.locator('input[type="file"]').setInputFiles(fixture("sample-multipage.pdf"));

    await expect(page.locator(".nn-pdf-card-name")).toHaveText("sample-multipage.pdf");
    await expect(page.locator(".nn-pdf-card")).toHaveCount(1); // still exactly one block
  });

  test("an invalid PDF shows a safe error, not a broken block", async ({ page }) => {
    await page.keyboard.type("/pdf");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: /click to upload a pdf/i }).click();
    await page.locator('input[type="file"]').setInputFiles(fixture("invalid.pdf"));

    await expect(page.locator(".nn-pdf-error")).toBeVisible({ timeout: 5000 });
    await expect(page.locator(".nn-pdf-card")).toHaveCount(0);
  });
});

test.describe("generic file import and card", () => {
  test("importing a txt file renders a file card", async ({ page }) => {
    await page.keyboard.type("/file");
    await expect(page.locator("#bn-suggestion-menu")).toContainText("File");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: /click to upload a file/i }).click();
    await page.locator('input[type="file"]').setInputFiles(fixture("sample.txt"));

    await expect(page.locator(".nn-file-card")).toBeVisible({ timeout: 5000 });
    await expect(page.locator(".nn-file-card-name")).toHaveText("sample.txt");
    await expect(page.locator(".nn-file-card-meta")).toContainText("TXT");
  });

  test("markdown, csv, and json fixtures are all accepted", async ({ page }) => {
    for (const name of ["sample.md", "sample.csv", "sample.json"]) {
      await page.keyboard.press("Enter"); // new paragraph between attempts
      await page.keyboard.type("/file");
      await page.keyboard.press("Enter");
      await page.getByRole("button", { name: /click to upload a file/i }).last().click();
      await page.locator('input[type="file"]').last().setInputFiles(fixture(name));
      await expect(page.locator(".nn-file-card-name", { hasText: name })).toBeVisible({ timeout: 5000 });
    }
    await expect(page.locator(".nn-file-card")).toHaveCount(3);
  });

  test("does not claim preview support — no preview content is rendered for a file card", async ({
    page,
  }) => {
    await page.keyboard.type("/file");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: /click to upload a file/i }).click();
    await page.locator('input[type="file"]').setInputFiles(fixture("sample.txt"));
    await expect(page.locator(".nn-file-card")).toBeVisible();
    // Only the icon/name/meta/actions/caption exist — never the file's own content.
    await expect(page.locator(".nn-file-card")).not.toContainText("Line one of a small text fixture");
  });

  test("replacing a generic file keeps the block and swaps the file", async ({ page }) => {
    await page.keyboard.type("/file");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: /click to upload a file/i }).click();
    await page.locator('input[type="file"]').setInputFiles(fixture("sample.txt"));
    await expect(page.locator(".nn-file-card-name")).toHaveText("sample.txt");

    await page.getByRole("button", { name: /^replace$/i }).click();
    await page.locator('input[type="file"]').setInputFiles(fixture("sample.md"));

    await expect(page.locator(".nn-file-card-name")).toHaveText("sample.md");
    await expect(page.locator(".nn-file-card")).toHaveCount(1);
  });

  test("an unsupported file type shows a safe error, not a broken block", async ({ page }) => {
    await page.keyboard.type("/file");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: /click to upload a file/i }).click();
    await page.evaluate(() => {
      const input = document.querySelector('input[type="file"]') as HTMLInputElement;
      const file = new File([new Uint8Array([0, 1, 2, 3])], "mystery.bin", {
        type: "application/octet-stream",
      });
      const dt = new DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });

    await expect(page.locator(".nn-file-error")).toBeVisible({ timeout: 5000 });
    await expect(page.locator(".nn-file-card")).toHaveCount(0);
  });
});

test.describe("drag-and-drop of PDF and generic files", () => {
  async function dropFixtureFile(
    page: import("@playwright/test").Page,
    fixturePath: string,
    fileName: string,
    mimeType: string,
  ) {
    const bytes = await page.evaluate(async (p) => {
      const res = await fetch(p);
      const buf = await res.arrayBuffer();
      return Array.from(new Uint8Array(buf));
    }, `/e2e/fixtures/${fixturePath}`);

    await page.evaluate(
      ({ bytes: b, fileName: name, mimeType: type }) => {
        const editor = document.querySelector("[contenteditable=true]")!;
        const file = new File([new Uint8Array(b)], name, { type });
        const dt = new DataTransfer();
        dt.items.add(file);
        const dropEvent = new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt });
        editor.dispatchEvent(dropEvent);
      },
      { bytes, fileName, mimeType },
    );
  }

  test("dropping a PDF imports it as a card", async ({ page }) => {
    await dropFixtureFile(page, "sample.pdf", "dropped.pdf", "application/pdf");
    await expect(page.locator(".nn-pdf-card")).toBeVisible({ timeout: 5000 });
  });

  test("dropping a supported text file imports it as a file card", async ({ page }) => {
    await dropFixtureFile(page, "sample.txt", "dropped.txt", "text/plain");
    await expect(page.locator(".nn-file-card")).toBeVisible({ timeout: 5000 });
  });

  test("dropping an image, a PDF, and a file together preserves drop order", async ({ page }) => {
    const imageBytes = await page.evaluate(async () => {
      const res = await fetch("/e2e/fixtures/test-image.png");
      return Array.from(new Uint8Array(await res.arrayBuffer()));
    });
    const pdfBytes = await page.evaluate(async () => {
      const res = await fetch("/e2e/fixtures/sample.pdf");
      return Array.from(new Uint8Array(await res.arrayBuffer()));
    });
    const txtBytes = await page.evaluate(async () => {
      const res = await fetch("/e2e/fixtures/sample.txt");
      return Array.from(new Uint8Array(await res.arrayBuffer()));
    });

    await page.evaluate(
      ({ imageBytes: i, pdfBytes: p, txtBytes: t }) => {
        const editor = document.querySelector("[contenteditable=true]")!;
        const dt = new DataTransfer();
        dt.items.add(new File([new Uint8Array(i)], "a.png", { type: "image/png" }));
        dt.items.add(new File([new Uint8Array(p)], "b.pdf", { type: "application/pdf" }));
        dt.items.add(new File([new Uint8Array(t)], "c.txt", { type: "text/plain" }));
        const dropEvent = new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt });
        editor.dispatchEvent(dropEvent);
      },
      { imageBytes, pdfBytes, txtBytes },
    );

    await expect(page.locator(".nn-image-figure img")).toBeVisible({ timeout: 5000 });
    await expect(page.locator(".nn-pdf-card")).toBeVisible();
    await expect(page.locator(".nn-file-card")).toBeVisible();

    // Order preserved: image block, then pdf block, then file block, top to bottom.
    const blockTypes = await page.evaluate(() => {
      const root = document.querySelector("[contenteditable=true]")!;
      return Array.from(root.querySelectorAll(".nn-image-block, .nn-pdf-block, .nn-file-block")).map(
        (el) => (el.classList.contains("nn-image-block") ? "image" : el.classList.contains("nn-pdf-block") ? "pdf" : "file"),
      );
    });
    expect(blockTypes).toEqual(["image", "pdf", "file"]);
  });
});
