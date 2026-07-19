import { test, expect } from "@playwright/test";

/**
 * Real-browser (WebKit) coverage for Document Tools' PDF Merge — the
 * first complete Document Tools vertical slice. Uses the same simple,
 * hand-built fixture PDFs (`e2e/fixtures/sample.pdf`,
 * `no-text.pdf`, `invalid.pdf`) the rest of the suite already relies on.
 * See docs/DOCUMENT_TOOLS_ARCHITECTURE.md and docs/PDF_TOOLS.md.
 */

test("Document Tools home lists Merge PDFs as available and other tools as Coming soon", async ({
  page,
}) => {
  await page.goto("/e2e/fixtures/harness.html#/document-tools");
  await expect(page.getByRole("heading", { name: "Document Tools", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /merge pdfs/i })).toBeVisible();
  await expect(page.getByText("Split PDF")).toBeVisible();
  await expect(page.getByText("Coming soon").first()).toBeVisible();
});

test("selecting two PDFs, reordering, and merging succeeds with real output actions", async ({
  page,
}) => {
  await page.goto("/e2e/fixtures/harness.html#/document-tools");
  await page.getByRole("button", { name: /merge pdfs/i }).click();
  await expect(page.getByRole("heading", { name: "Merge PDFs", exact: true })).toBeVisible();

  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /select pdfs/i }).click();
  const chooser = await fileChooserPromise;
  await chooser.setFiles([
    "e2e/fixtures/sample.pdf",
    "e2e/fixtures/no-text.pdf",
  ]);

  const list = page.getByRole("list", { name: "Selected PDFs" });
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect(list).toContainText("sample.pdf");
  await expect(list).toContainText("no-text.pdf");
  await expect(list).toContainText("1 page");

  // Reorder: move the second file up, then verify order changed.
  const items = list.getByRole("listitem");
  const secondItemMoveUp = items.nth(1).getByRole("button", { name: /move.*up/i });
  await secondItemMoveUp.click();
  await expect(items.nth(0)).toContainText("no-text.pdf");
  await expect(items.nth(1)).toContainText("sample.pdf");

  await page.getByRole("button", { name: /^merge pdfs$/i }).click();

  await expect(page.getByRole("button", { name: /^open$/i })).toBeVisible({ timeout: 5000 });
  await expect(page.getByText("merged.pdf")).toBeVisible();
  await expect(page.getByRole("button", { name: /reveal in finder/i })).toBeVisible();

  await page.getByRole("button", { name: /start another operation/i }).click();
  await expect(page.getByRole("button", { name: /select pdfs/i })).toBeVisible();
});

test("removing a selected file works, and merge is disabled with fewer than two files", async ({
  page,
}) => {
  await page.goto("/e2e/fixtures/harness.html#/document-tools/pdf-merge");
  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /select pdfs/i }).click();
  const chooser = await fileChooserPromise;
  await chooser.setFiles(["e2e/fixtures/sample.pdf", "e2e/fixtures/no-text.pdf"]);

  const list = page.getByRole("list", { name: "Selected PDFs" });
  await expect(list.getByRole("listitem")).toHaveCount(2);

  await list.getByRole("listitem").first().getByRole("button", { name: /^remove/i }).click();
  await expect(list.getByRole("listitem")).toHaveCount(1);

  await expect(page.getByRole("button", { name: /^merge pdfs$/i })).toBeDisabled();
});

test("an invalid file is flagged with a real error instead of a silent failure", async ({
  page,
}) => {
  await page.goto("/e2e/fixtures/harness.html#/document-tools/pdf-merge");
  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /select pdfs/i }).click();
  const chooser = await fileChooserPromise;
  await chooser.setFiles(["e2e/fixtures/sample.pdf", "e2e/fixtures/invalid.pdf"]);

  const list = page.getByRole("list", { name: "Selected PDFs" });
  await expect(list).toContainText("invalid.pdf");
  await expect(list).toContainText(/valid pdf/i);
});

test("no external network requests occur while selecting and merging PDFs", async ({ page }) => {
  const externalRequests: string[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (!url.startsWith("http://localhost") && !url.startsWith("http://127.0.0.1")) {
      externalRequests.push(url);
    }
  });

  await page.goto("/e2e/fixtures/harness.html#/document-tools/pdf-merge");
  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /select pdfs/i }).click();
  const chooser = await fileChooserPromise;
  await chooser.setFiles(["e2e/fixtures/sample.pdf", "e2e/fixtures/no-text.pdf"]);
  await page.getByRole("button", { name: /^merge pdfs$/i }).click();
  await expect(page.getByRole("button", { name: /^open$/i })).toBeVisible({ timeout: 5000 });

  expect(externalRequests).toEqual([]);
});
