import { test, expect } from "@playwright/test";

/**
 * Real-browser (WebKit) coverage for the Document Tools home screen's
 * LibreOffice detection status. See docs/PDF_TOOLS.md /
 * docs/OFFICE_CONVERSION.md.
 */

test("Document Tools home reports LibreOffice status, and DOC/DOCX to PDF stay honestly labeled Coming soon", async ({
  page,
}) => {
  await page.goto("/e2e/fixtures/harness.html#/document-tools");
  await expect(page.getByRole("heading", { name: "Document Tools", exact: true })).toBeVisible();

  await expect(page.getByText(/libreoffice/i)).toBeVisible({ timeout: 5000 });
  await expect(page.getByText("DOC to PDF")).toBeVisible();
  await expect(page.getByText("DOCX to PDF")).toBeVisible();
  // Neither is a real button yet — no conversion is implemented this slice.
  await expect(page.getByRole("button", { name: /doc to pdf/i })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /docx to pdf/i })).toHaveCount(0);
});

test("no external network requests occur while checking LibreOffice availability", async ({
  page,
}) => {
  const externalRequests: string[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (!url.startsWith("http://localhost") && !url.startsWith("http://127.0.0.1")) {
      externalRequests.push(url);
    }
  });

  await page.goto("/e2e/fixtures/harness.html#/document-tools");
  await expect(page.getByText(/libreoffice/i)).toBeVisible({ timeout: 5000 });

  expect(externalRequests).toEqual([]);
});
