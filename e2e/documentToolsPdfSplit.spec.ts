import { test, expect } from "@playwright/test";

/**
 * Real-browser (WebKit) coverage for Document Tools' PDF Split /
 * Extraction. Uses the existing `e2e/fixtures/sample-multipage.pdf`
 * (3 real pages). See docs/PDF_TOOLS.md.
 */

test("splitting every page into a separate file produces one output per page", async ({
  page,
}) => {
  await page.goto("/e2e/fixtures/harness.html#/document-tools/pdf-split");
  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /select a pdf/i }).click();
  const chooser = await fileChooserPromise;
  await chooser.setFiles(["e2e/fixtures/sample-multipage.pdf"]);

  await expect(page.getByText("3 pages")).toBeVisible();
  await page.getByRole("radio", { name: /split every page/i }).check();
  await page.getByRole("button", { name: /^split pdf$/i }).click();

  const list = page.getByRole("list", { name: "Output files" });
  await expect(list.getByRole("listitem")).toHaveCount(3, { timeout: 5000 });
});

test("custom page ranges create one file per range, with a live preview and validation", async ({
  page,
}) => {
  await page.goto("/e2e/fixtures/harness.html#/document-tools/pdf-split");
  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /select a pdf/i }).click();
  const chooser = await fileChooserPromise;
  await chooser.setFiles(["e2e/fixtures/sample-multipage.pdf"]);
  await expect(page.getByText("3 pages")).toBeVisible();

  await page.getByRole("radio", { name: /custom page ranges/i }).check();
  const rangeInput = page.getByLabel(/pages \(e\.g\./i);

  // Invalid: out of range for a 3-page document.
  await rangeInput.fill("1-5");
  await expect(page.getByRole("alert")).toContainText(/only has 3 pages/i);

  // Valid: two ranges → two files (not combined).
  await rangeInput.fill("1,3");
  await expect(page.getByText("Will create 2 files.")).toBeVisible();
  await page.getByRole("button", { name: /^split pdf$/i }).click();

  const list = page.getByRole("list", { name: "Output files" });
  await expect(list.getByRole("listitem")).toHaveCount(2, { timeout: 5000 });
});

test("combining selected pages produces a single output file", async ({ page }) => {
  await page.goto("/e2e/fixtures/harness.html#/document-tools/pdf-split");
  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /select a pdf/i }).click();
  const chooser = await fileChooserPromise;
  await chooser.setFiles(["e2e/fixtures/sample-multipage.pdf"]);
  await expect(page.getByText("3 pages")).toBeVisible();

  await page.getByRole("radio", { name: /custom page ranges/i }).check();
  await page.getByLabel(/pages \(e\.g\./i).fill("1,3");
  await page.getByRole("checkbox", { name: /combine all selected pages/i }).check();
  await expect(page.getByText("Will create 1 file.")).toBeVisible();

  await page.getByRole("button", { name: /^split pdf$/i }).click();
  const list = page.getByRole("list", { name: "Output files" });
  await expect(list.getByRole("listitem")).toHaveCount(1, { timeout: 5000 });
});

test("no external network requests occur while splitting a PDF", async ({ page }) => {
  const externalRequests: string[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (!url.startsWith("http://localhost") && !url.startsWith("http://127.0.0.1")) {
      externalRequests.push(url);
    }
  });

  await page.goto("/e2e/fixtures/harness.html#/document-tools/pdf-split");
  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /select a pdf/i }).click();
  const chooser = await fileChooserPromise;
  await chooser.setFiles(["e2e/fixtures/sample-multipage.pdf"]);
  await expect(page.getByText("3 pages")).toBeVisible();
  await page.getByRole("button", { name: /^split pdf$/i }).click();
  await expect(page.getByRole("list", { name: "Output files" })).toBeVisible({ timeout: 5000 });

  expect(externalRequests).toEqual([]);
});
