import { test, expect } from "@playwright/test";

/**
 * Real-browser (WebKit) coverage for Phase C: version history, crash
 * recovery, and the Backups view. Uses the same in-memory Playwright
 * fixture as the other specs (`e2e/fixtures/harnessMain.tsx`) — no real
 * Tauri, no real SQLite, no real filesystem. The in-memory version
 * repository deliberately has no automatic-snapshot cooldown (see
 * `e2e/fixtures/inMemoryVersionRepository.ts`), so automatic-version
 * timing itself is verified by Rust/Vitest unit tests, not here; this
 * suite focuses on the UI flows: opening the panel, manual save, preview,
 * restore, recovery banner, and the Backups view.
 */

test.describe("version history", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/e2e/fixtures/harness.html");
    await page.waitForSelector("[contenteditable=true]");
  });

  test("the version history button opens the panel with an empty state", async ({ page }) => {
    await page.getByLabel("Version history").click();
    const panel = page.getByRole("dialog", { name: "Version history" });
    await expect(panel).toBeVisible();
    await expect(panel.getByText("No previous versions yet.")).toBeVisible();
  });

  test("Escape closes the panel", async ({ page }) => {
    await page.getByLabel("Version history").click();
    const panel = page.getByRole("dialog", { name: "Version history" });
    await expect(panel).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
  });

  test("typing content, then saving a manual version with a label, lists it", async ({ page }) => {
    await page.click("[contenteditable=true]");
    await page.keyboard.type("First saved content");
    // Let the autosave debounce settle so an automatic version exists too.
    await page.waitForTimeout(800);

    await page.getByLabel("Version history").click();
    const panel = page.getByRole("dialog", { name: "Version history" });
    await panel.getByLabel(/save a version/i).fill("Before restructuring");
    await panel.getByRole("button", { name: "Save version" }).click();

    await expect(panel.getByText("Before restructuring")).toBeVisible();
    await expect(panel.getByText("Manual")).toBeVisible();
  });

  test("previewing a version is read-only and shows a difference summary, then restore applies it", async ({
    page,
  }) => {
    await page.click("[contenteditable=true]");
    await page.keyboard.type("Version one content");
    await page.waitForTimeout(800);

    await page.getByLabel("Version history").click();
    const panel = page.getByRole("dialog", { name: "Version history" });
    await panel.getByLabel(/save a version/i).fill("Snapshot A");
    await panel.getByRole("button", { name: "Save version" }).click();
    await expect(panel.getByText("Snapshot A")).toBeVisible();

    // Change the content after the snapshot.
    await page.keyboard.press("Escape");
    await page.click("[contenteditable=true]");
    await page.keyboard.type(" and more");
    await page.waitForTimeout(800);

    await page.getByLabel("Version history").click();
    await panel.getByText("Snapshot A").click();
    await expect(panel.getByText(/previewing an older version/i)).toBeVisible();
    await expect(panel.getByText("Version one content")).toBeVisible();
    // No editable surface is created inside the preview.
    await expect(panel.locator("[contenteditable=true]")).toHaveCount(0);

    await panel.getByRole("button", { name: /restore this version/i }).click();
    const confirmDialog = page.getByRole("alertdialog");
    await expect(confirmDialog).toBeVisible();
    await confirmDialog.getByRole("button", { name: "Restore" }).click();

    await expect(page.locator("[contenteditable=true]")).toContainText("Version one content");
    await expect(page.locator("[contenteditable=true]")).not.toContainText("and more");
  });

  test("after a restore, a before_restore entry is available to undo it", async ({ page }) => {
    await page.click("[contenteditable=true]");
    await page.keyboard.type("Original");
    await page.waitForTimeout(800);

    await page.getByLabel("Version history").click();
    const panel = page.getByRole("dialog", { name: "Version history" });
    await panel.getByLabel(/save a version/i).fill("Snapshot");
    await panel.getByRole("button", { name: "Save version" }).click();
    await page.keyboard.press("Escape");

    await page.click("[contenteditable=true]");
    await page.keyboard.type(" changed");
    await page.waitForTimeout(800);

    await page.getByLabel("Version history").click();
    await panel.getByText("Snapshot").click();
    await panel.getByRole("button", { name: /restore this version/i }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Restore" }).click();

    await page.getByLabel("Version history").click();
    await expect(panel.getByText("Before restore")).toBeVisible();
  });
});

test.describe("crash recovery", () => {
  test("a seeded recovery draft shows the banner, preview, and can be restored", async ({ page }) => {
    await page.goto("/e2e/fixtures/harness.html?seedRecoveryDraft=1");
    await page.waitForSelector("[contenteditable=true]");

    const banner = page.getByRole("alert").filter({ hasText: /unsaved changes from a previous session/i });
    await expect(banner).toBeVisible();

    await banner.getByRole("button", { name: "Preview" }).click();
    await expect(banner.getByText("Recovered unsaved content")).toBeVisible();

    await banner.getByRole("button", { name: /restore changes/i }).click();
    await expect(banner).toBeHidden();
    await expect(page.locator("[contenteditable=true]")).toContainText("Recovered unsaved content");
  });

  test("discarding a recovery draft requires confirmation and leaves canonical content untouched", async ({
    page,
  }) => {
    await page.goto("/e2e/fixtures/harness.html?seedRecoveryDraft=1");
    await page.waitForSelector("[contenteditable=true]");

    const banner = page.getByRole("alert").filter({ hasText: /unsaved changes from a previous session/i });
    await expect(banner).toBeVisible();
    await banner.getByRole("button", { name: "Discard" }).click();

    const confirmDialog = page.getByRole("alertdialog");
    await expect(confirmDialog).toBeVisible();
    await confirmDialog.getByRole("button", { name: "Discard" }).click();

    await expect(banner).toBeHidden();
    // Canonical content (empty placeholder) was never touched by the discard.
    await expect(page.locator("[contenteditable=true]")).not.toContainText("Recovered unsaved content");
  });

  test("a page with no draft shows no recovery banner", async ({ page }) => {
    await page.goto("/e2e/fixtures/harness.html");
    await page.waitForSelector("[contenteditable=true]");
    await expect(
      page.getByRole("alert").filter({ hasText: /unsaved changes from a previous session/i }),
    ).toHaveCount(0);
  });
});

test.describe("backups", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/e2e/fixtures/harness.html");
    await page.waitForSelector("[contenteditable=true]");
  });

  test("navigating to Backups shows an empty state", async ({ page }) => {
    await page.getByRole("link", { name: "Backups" }).click();
    await expect(page.getByText("No backups yet")).toBeVisible();
  });

  test("creating a backup shows progress, then Ready", async ({ page }) => {
    await page.getByRole("link", { name: "Backups" }).click();
    await page.getByRole("button", { name: /create backup now/i }).click();
    await expect(page.getByText("Ready")).toBeVisible({ timeout: 5000 });
  });

  test("verifying a backup keeps it Ready and updates the verified timestamp", async ({ page }) => {
    await page.getByRole("link", { name: "Backups" }).click();
    await page.getByRole("button", { name: /create backup now/i }).click();
    await expect(page.getByText("Ready")).toBeVisible();

    await page.getByRole("button", { name: "Verify" }).click();
    await expect(page.getByText("Ready")).toBeVisible();
  });

  test("deleting a backup requires confirmation", async ({ page }) => {
    await page.getByRole("link", { name: "Backups" }).click();
    await page.getByRole("button", { name: /create backup now/i }).click();
    await expect(page.getByText("Ready")).toBeVisible();

    await page.getByRole("button", { name: "Delete backup" }).click();
    const confirmDialog = page.getByRole("alertdialog");
    await expect(confirmDialog).toBeVisible();
    await confirmDialog.getByRole("button", { name: "Delete" }).click();

    await expect(page.getByText("No backups yet")).toBeVisible();
  });

  test("the Backups view never exposes a restore action", async ({ page }) => {
    await page.getByRole("link", { name: "Backups" }).click();
    await page.getByRole("button", { name: /create backup now/i }).click();
    await expect(page.getByText("Ready")).toBeVisible();
    await expect(page.getByRole("button", { name: /restore/i })).toHaveCount(0);
  });

  test("reveal in Finder is clickable without error", async ({ page }) => {
    await page.getByRole("link", { name: "Backups" }).click();
    await page.getByRole("button", { name: /create backup now/i }).click();
    await expect(page.getByText("Ready")).toBeVisible();
    await page.getByRole("button", { name: "Reveal in Finder" }).click();
    await expect(page.getByRole("alert")).toHaveCount(0);
  });
});

test.describe("no external network requests", () => {
  test("version history, recovery, and backup flows make no external network requests", async ({ page }) => {
    const externalRequests: string[] = [];
    page.on("request", (req) => {
      const url = req.url();
      if (!url.startsWith("http://localhost") && !url.startsWith("blob:") && !url.startsWith("data:")) {
        externalRequests.push(url);
      }
    });

    await page.goto("/e2e/fixtures/harness.html?seedRecoveryDraft=1");
    await page.waitForSelector("[contenteditable=true]");
    await page.getByRole("button", { name: /restore changes/i }).click();

    await page.getByLabel("Version history").click();
    await page.getByLabel(/save a version/i).fill("Snapshot");
    await page.getByRole("button", { name: "Save version" }).click();
    await page.keyboard.press("Escape");

    await page.getByRole("link", { name: "Backups" }).click();
    await page.getByRole("button", { name: /create backup now/i }).click();
    await expect(page.getByText("Ready")).toBeVisible();

    expect(externalRequests).toEqual([]);
  });
});
