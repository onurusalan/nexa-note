import { test, expect } from "@playwright/test";

/**
 * Real-browser (WebKit) coverage for NexaNote page export — Markdown,
 * plain text, HTML, NexaNote JSON, PDF, and Word (.docx). Uses the same
 * in-memory Playwright fixture as the other specs
 * (`e2e/fixtures/harnessMain.tsx`). PDF/DOCX generation itself goes
 * through Rust (`page_to_pdf`/`page_to_docx`, mocked here the same way
 * every other Document Tools command is mocked in
 * `e2e/fixtures/fakeTauriInternals.ts` — see `docs/PAGE_TO_PDF_EXPORT.md`
 * and `docs/PAGE_TO_DOCX_EXPORT.md` for the real generation's own
 * Rust-level test coverage, since a real `lopdf` PDF or OOXML `.docx`
 * can't be generated inside this browser-only harness).
 *
 * Export is a plain `<a download>` Blob click — no Tauri IPC — so these
 * tests capture Playwright's real `download` event and read the actual
 * downloaded file content, not a mocked stand-in.
 *
 * **Known real-app characteristic exercised here, not a test workaround**:
 * `PageHeaderActions`' `currentBlocks` (shared with Version History's own
 * diff-against-current logic — see `src/views/PageView.tsx`'s
 * `loadedBlocks`) is the page's last-*loaded* snapshot, not a live view of
 * in-progress unsaved edits. So a test that types text and immediately
 * exports would only prove the export menu wires up — not that it moves
 * real data — since the export would still see the pre-edit snapshot.
 * Every test below that needs typed content to appear in an export
 * therefore types, waits for the 600ms autosave debounce to actually
 * persist, then navigates away and back (a real client-side route change,
 * not a full reload) so the page remounts and reloads the just-saved
 * content — exactly the same "reopen to see it" step a real user would
 * need. See docs/PAGE_EXPORT.md "Known Gaps".
 */

test.describe("page export", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/e2e/fixtures/harness.html");
    await page.waitForSelector("[contenteditable=true]");
  });

  async function typeAndPersist(page: import("@playwright/test").Page, text: string) {
    await page.click("[contenteditable=true]");
    await page.keyboard.type(text);
    await page.waitForTimeout(900);
    await page.getByRole("link", { name: "Whiteboards" }).click();
    await page.getByRole("treeitem", { name: "Diagnostic Page" }).click();
    await page.waitForSelector("[contenteditable=true]");
    await expect(page.locator("[contenteditable=true]")).toContainText(text);
  }

  test("the Export page control is present once content has loaded, with all six formats", async ({ page }) => {
    await expect(page.getByLabel("Export page")).toBeVisible();
    await page.getByLabel("Export page").click();
    const menu = page.getByRole("menu", { name: /export page as/i });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: /markdown/i })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: /plain text/i })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: /^html/i })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: /nexanote json/i })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: /^pdf/i })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: /word \(\.docx\)/i })).toBeVisible();
  });

  test("Escape closes the menu without downloading anything", async ({ page }) => {
    await page.getByLabel("Export page").click();
    await expect(page.getByRole("menu")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toBeHidden();
  });

  test("exporting as Markdown downloads a real .md file containing the real page content", async ({ page }) => {
    await typeAndPersist(page, "Exported paragraph text");

    await page.getByLabel("Export page").click();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("menuitem", { name: /markdown/i }).click(),
    ]);

    expect(download.suggestedFilename()).toMatch(/\.md$/);
    const stream = await download.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream!) chunks.push(chunk as Buffer);
    const content = Buffer.concat(chunks).toString("utf-8");
    expect(content).toContain("Exported paragraph text");
  });

  test("exporting as plain text produces content with no Markdown syntax", async ({ page }) => {
    await typeAndPersist(page, "Plain content check");

    await page.getByLabel("Export page").click();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("menuitem", { name: /plain text/i }).click(),
    ]);

    expect(download.suggestedFilename()).toMatch(/\.txt$/);
    const stream = await download.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream!) chunks.push(chunk as Buffer);
    const content = Buffer.concat(chunks).toString("utf-8");
    expect(content).toContain("Plain content check");
    expect(content).not.toContain("**");
  });

  test("exporting as HTML produces a self-contained document with an escaped body", async ({ page }) => {
    await typeAndPersist(page, "HTML export check");

    await page.getByLabel("Export page").click();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("menuitem", { name: /^html/i }).click(),
    ]);

    expect(download.suggestedFilename()).toMatch(/\.html$/);
    const stream = await download.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream!) chunks.push(chunk as Buffer);
    const content = Buffer.concat(chunks).toString("utf-8");
    expect(content).toContain("<!doctype html>");
    expect(content).toContain("HTML export check");
    expect(content).not.toContain("<script>");
  });

  test("exporting as NexaNote JSON produces valid, parseable JSON with page metadata", async ({ page }) => {
    await typeAndPersist(page, "JSON export check");

    await page.getByLabel("Export page").click();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("menuitem", { name: /nexanote json/i }).click(),
    ]);

    expect(download.suggestedFilename()).toMatch(/\.json$/);
    const stream = await download.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream!) chunks.push(chunk as Buffer);
    const content = Buffer.concat(chunks).toString("utf-8");
    const parsed = JSON.parse(content);
    expect(parsed.version).toBe(1);
    expect(parsed.page).toHaveProperty("title");
    expect(JSON.stringify(parsed.blocks)).toContain("JSON export check");
  });

  test("exporting as PDF generates a real output file with Open and Reveal actions", async ({ page }) => {
    await typeAndPersist(page, "PDF export check");

    await page.getByLabel("Export page").click();
    await page.getByRole("menuitem", { name: /^pdf/i }).click();

    await expect(page.getByText(/\.pdf$/)).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole("button", { name: /^open$/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /reveal in finder/i })).toBeVisible();
  });

  test("closing and reopening the export menu clears a previous PDF result", async ({ page }) => {
    await typeAndPersist(page, "PDF export check");

    await page.getByLabel("Export page").click();
    await page.getByRole("menuitem", { name: /^pdf/i }).click();
    await expect(page.getByText(/\.pdf$/)).toBeVisible({ timeout: 5000 });

    await page.getByLabel("Export page", { exact: true }).click(); // close
    await page.getByLabel("Export page", { exact: true }).click(); // reopen
    await expect(page.getByText(/\.pdf$/)).toHaveCount(0);
  });

  test("exporting as Word generates a real output file with Open and Reveal actions", async ({ page }) => {
    await typeAndPersist(page, "DOCX export check");

    await page.getByLabel("Export page").click();
    await page.getByRole("menuitem", { name: /word \(\.docx\)/i }).click();

    await expect(page.getByText(/\.docx$/)).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole("button", { name: /^open$/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /reveal in finder/i })).toBeVisible();
  });

  test("no external network requests during export", async ({ page }) => {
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

    await page.click("[contenteditable=true]");
    await page.keyboard.type("Network audit check");
    await page.waitForTimeout(400);
    await page.getByLabel("Export page").click();
    await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("menuitem", { name: /markdown/i }).click(),
    ]);

    expect(externalRequests).toEqual([]);
  });
});
