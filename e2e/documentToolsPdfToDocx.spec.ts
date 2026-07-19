import { test, expect } from "@playwright/test";

/**
 * Real-browser (WebKit) coverage for Document Tools' text-focused PDF
 * to DOCX. Uses `e2e/fixtures/sample-multipage.pdf` (real selectable
 * text) and `e2e/fixtures/no-text.pdf` (a real empty-content-stream
 * PDF, exercising the scanned-PDF detection path). See docs/PDF_TO_DOCX.md.
 */

test("converting a PDF with real selectable text produces a real DOCX output", async ({
  page,
}) => {
  await page.goto("/e2e/fixtures/harness.html#/document-tools/pdf-to-docx");
  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /select a pdf/i }).click();
  const chooser = await fileChooserPromise;
  await chooser.setFiles(["e2e/fixtures/sample-multipage.pdf"]);

  await expect(page.getByText(/3 pages/)).toBeVisible({ timeout: 5000 });
  await expect(page.getByText(/with selectable text/)).toBeVisible();

  await page.getByRole("button", { name: /convert to docx/i }).click();
  await expect(page.getByText("sample-multipage.docx")).toBeVisible({ timeout: 5000 });
  await expect(page.getByRole("button", { name: /^open$/i })).toBeVisible();
});

test("a scanned (no-selectable-text) PDF is refused with a clear message, never a silent empty file", async ({
  page,
}) => {
  await page.goto("/e2e/fixtures/harness.html#/document-tools/pdf-to-docx");
  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /select a pdf/i }).click();
  const chooser = await fileChooserPromise;
  await chooser.setFiles(["e2e/fixtures/no-text.pdf"]);

  await expect(page.getByRole("alert")).toContainText(/scanned pages/i, { timeout: 5000 });
  await expect(page.getByRole("button", { name: /convert to docx/i })).toBeDisabled();
});

test("the tool is labeled honestly as text-focused, never claiming pixel-perfect conversion", async ({
  page,
}) => {
  await page.goto("/e2e/fixtures/harness.html#/document-tools/pdf-to-docx");
  await expect(
    page.getByRole("heading", { name: /pdf to editable docx — text focused/i }),
  ).toBeVisible();
  await expect(page.getByText(/not.*pixel-perfect/i)).toBeVisible();
});

test("no external network requests occur while converting a PDF to DOCX", async ({ page }) => {
  const externalRequests: string[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (!url.startsWith("http://localhost") && !url.startsWith("http://127.0.0.1")) {
      externalRequests.push(url);
    }
  });

  await page.goto("/e2e/fixtures/harness.html#/document-tools/pdf-to-docx");
  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /select a pdf/i }).click();
  const chooser = await fileChooserPromise;
  await chooser.setFiles(["e2e/fixtures/sample-multipage.pdf"]);
  await expect(page.getByText(/3 pages/)).toBeVisible({ timeout: 5000 });
  await page.getByRole("button", { name: /convert to docx/i }).click();
  await expect(page.getByRole("button", { name: /^open$/i })).toBeVisible({ timeout: 5000 });

  expect(externalRequests).toEqual([]);
});
