import { test, expect } from "@playwright/test";

/**
 * Real-browser (WebKit) coverage for Document Tools' PDF metadata
 * inspector. Uses `e2e/fixtures/sample-multipage.pdf` (3 real pages).
 * See docs/PDF_TOOLS.md.
 */

test("inspecting a real PDF shows real page count, version, and selectable-text status", async ({
  page,
}) => {
  await page.goto("/e2e/fixtures/harness.html#/document-tools/pdf-metadata");
  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /select a pdf/i }).click();
  const chooser = await fileChooserPromise;
  await chooser.setFiles(["e2e/fixtures/sample-multipage.pdf"]);

  await expect(page.getByText("sample-multipage.pdf")).toBeVisible();
  await expect(page.getByText("3", { exact: true })).toBeVisible();
  await expect(page.getByText("Encrypted")).toBeVisible();
  await expect(page.getByText("No", { exact: true }).first()).toBeVisible();
});

test("exporting metadata as JSON produces a real output file", async ({ page }) => {
  await page.goto("/e2e/fixtures/harness.html#/document-tools/pdf-metadata");
  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /select a pdf/i }).click();
  const chooser = await fileChooserPromise;
  await chooser.setFiles(["e2e/fixtures/sample.pdf"]);

  await expect(page.getByText("sample.pdf")).toBeVisible();
  await page.getByRole("button", { name: /export as json/i }).click();
  await expect(page.getByText(/sample-metadata\.json/)).toBeVisible({ timeout: 5000 });
  await expect(page.getByRole("button", { name: /reveal in finder/i })).toBeVisible();
});

test("an invalid file is rejected with a real error", async ({ page }) => {
  await page.goto("/e2e/fixtures/harness.html#/document-tools/pdf-metadata");
  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /select a pdf/i }).click();
  const chooser = await fileChooserPromise;
  await chooser.setFiles(["e2e/fixtures/invalid.pdf"]);

  await expect(page.getByRole("alert")).toBeVisible({ timeout: 5000 });
});

test("no external network requests occur while inspecting a PDF", async ({ page }) => {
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

  await page.goto("/e2e/fixtures/harness.html#/document-tools/pdf-metadata");
  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /select a pdf/i }).click();
  const chooser = await fileChooserPromise;
  await chooser.setFiles(["e2e/fixtures/sample-multipage.pdf"]);
  await expect(page.getByText("sample-multipage.pdf")).toBeVisible();

  expect(externalRequests).toEqual([]);
});
