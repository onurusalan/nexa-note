import { test, expect } from "@playwright/test";

/**
 * Real-browser (WebKit) coverage for Document Tools' PDF page organizer
 * (reorder/rotate/delete, then export). Uses
 * `e2e/fixtures/sample-multipage.pdf` (3 real pages). See docs/PDF_TOOLS.md.
 */

test("reordering, rotating, and removing a page, then exporting, produces one output file", async ({
  page,
}) => {
  await page.goto("/e2e/fixtures/harness.html#/document-tools/pdf-organize");
  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /select a pdf/i }).click();
  const chooser = await fileChooserPromise;
  await chooser.setFiles(["e2e/fixtures/sample-multipage.pdf"]);

  const list = page.getByRole("list", { name: "Pages" });
  await expect(list.getByRole("listitem")).toHaveCount(3);

  // Move page 1 down, rotate page 2 (now first) 90 degrees right, remove page 3.
  await list.getByRole("listitem").first().getByRole("button", { name: /move page 1 down/i }).click();
  await list
    .getByRole("listitem")
    .first()
    .getByRole("button", { name: /rotate page 2 right/i })
    .click();
  await list.getByRole("listitem").last().getByRole("button", { name: /remove page 3/i }).click();

  await page.getByRole("button", { name: /export organized pdf/i }).click();

  await expect(page.getByText(/organized\.pdf/)).toBeVisible({ timeout: 5000 });
  await expect(page.getByRole("button", { name: /^open$/i })).toBeVisible();
});

test("removing every page disables export, and restoring one re-enables it", async ({ page }) => {
  await page.goto("/e2e/fixtures/harness.html#/document-tools/pdf-organize");
  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /select a pdf/i }).click();
  const chooser = await fileChooserPromise;
  await chooser.setFiles(["e2e/fixtures/no-text.pdf"]);

  const list = page.getByRole("list", { name: "Pages" });
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await list.getByRole("button", { name: /remove page 1/i }).click();

  await expect(page.getByRole("button", { name: /export organized pdf/i })).toBeDisabled();

  await list.getByRole("button", { name: /restore page 1/i }).click();
  await expect(page.getByRole("button", { name: /export organized pdf/i })).toBeEnabled();
});

test("no external network requests occur while organizing a PDF", async ({ page }) => {
  const externalRequests: string[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (!url.startsWith("http://localhost") && !url.startsWith("http://127.0.0.1")) {
      externalRequests.push(url);
    }
  });

  await page.goto("/e2e/fixtures/harness.html#/document-tools/pdf-organize");
  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /select a pdf/i }).click();
  const chooser = await fileChooserPromise;
  await chooser.setFiles(["e2e/fixtures/sample-multipage.pdf"]);
  await expect(page.getByRole("list", { name: "Pages" }).getByRole("listitem")).toHaveCount(3);
  await page.getByRole("button", { name: /export organized pdf/i }).click();
  await expect(page.getByRole("button", { name: /^open$/i })).toBeVisible({ timeout: 5000 });

  expect(externalRequests).toEqual([]);
});
