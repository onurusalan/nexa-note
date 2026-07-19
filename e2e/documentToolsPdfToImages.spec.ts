import { test, expect } from "@playwright/test";

/**
 * Real-browser (WebKit) coverage for Document Tools' PDF to Images —
 * real PDF.js canvas rendering, page by page, entirely client-side (no
 * Rust PDF-parsing command at all for this tool). Uses
 * `e2e/fixtures/sample-multipage.pdf` (3 real pages). See docs/PDF_TOOLS.md.
 */

test("exporting all pages of a real PDF produces one real image file per page", async ({
  page,
}) => {
  await page.goto("/e2e/fixtures/harness.html#/document-tools/pdf-to-images");
  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /select a pdf/i }).click();
  const chooser = await fileChooserPromise;
  await chooser.setFiles(["e2e/fixtures/sample-multipage.pdf"]);

  await expect(page.getByText("3 pages")).toBeVisible({ timeout: 10000 });
  await page.getByRole("button", { name: /^export images$/i }).click();

  const list = page.getByRole("list", { name: "Output files" });
  await expect(list.getByRole("listitem")).toHaveCount(3, { timeout: 15000 });
});

test("a custom page range exports only the requested pages, with live validation", async ({
  page,
}) => {
  await page.goto("/e2e/fixtures/harness.html#/document-tools/pdf-to-images");
  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /select a pdf/i }).click();
  const chooser = await fileChooserPromise;
  await chooser.setFiles(["e2e/fixtures/sample-multipage.pdf"]);
  await expect(page.getByText("3 pages")).toBeVisible({ timeout: 10000 });

  await page.getByRole("radio", { name: /page range/i }).check();
  const rangeInput = page.getByLabel(/pages \(e\.g\./i);
  await rangeInput.fill("1-5");
  await expect(page.getByRole("alert")).toContainText(/only has 3 pages/i);

  await rangeInput.fill("1,3");
  await expect(page.getByText("Will export 2 pages.")).toBeVisible();
  await page.getByRole("button", { name: /^export images$/i }).click();

  const list = page.getByRole("list", { name: "Output files" });
  await expect(list.getByRole("listitem")).toHaveCount(2, { timeout: 15000 });
});

test("choosing JPEG format and a quality slider still exports real files", async ({ page }) => {
  await page.goto("/e2e/fixtures/harness.html#/document-tools/pdf-to-images");
  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /select a pdf/i }).click();
  const chooser = await fileChooserPromise;
  await chooser.setFiles(["e2e/fixtures/sample-multipage.pdf"]);
  await expect(page.getByText("3 pages")).toBeVisible({ timeout: 10000 });

  await page.getByLabel("Format").selectOption("jpeg");
  await expect(page.getByLabel("JPEG quality")).toBeVisible();

  await page.getByRole("button", { name: /^export images$/i }).click();
  const list = page.getByRole("list", { name: "Output files" });
  await expect(list.getByRole("listitem")).toHaveCount(3, { timeout: 15000 });
  await expect(list).toContainText(".jpg");
});

test("no external network requests occur while rendering PDF pages to images", async ({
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

  await page.goto("/e2e/fixtures/harness.html#/document-tools/pdf-to-images");
  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /select a pdf/i }).click();
  const chooser = await fileChooserPromise;
  await chooser.setFiles(["e2e/fixtures/sample-multipage.pdf"]);
  await expect(page.getByText("3 pages")).toBeVisible({ timeout: 10000 });
  await page.getByRole("button", { name: /^export images$/i }).click();
  await expect(page.getByRole("list", { name: "Output files" }).getByRole("listitem")).toHaveCount(
    3,
    { timeout: 15000 },
  );

  expect(externalRequests).toEqual([]);
});
