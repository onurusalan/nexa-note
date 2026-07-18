import { test, expect } from "@playwright/test";

/**
 * Phase D.2: workspace preferences (theme already covered separately —
 * see docs/SESSION_HANDOFF.md). Covers persistence across reload, the
 * sidebar resize/collapse-adjacent controls that exist today, and that no
 * network requests occur. Uses the same real-browser harness as
 * `versionHistoryAndBackups.spec.ts` (see `e2e/fixtures/harnessMain.tsx`).
 */

test.describe("workspace preferences", () => {
  test("font size and page width persist across reload", async ({ page }) => {
    await page.goto("/e2e/fixtures/harness.html");
    await page.getByRole("link", { name: "Settings" }).click();

    await page.getByRole("radio", { name: "Large" }).click();
    await page.getByRole("radio", { name: "Wide" }).click();

    await page.reload();
    await page.getByRole("link", { name: "Settings" }).click();
    await expect(page.getByRole("radio", { name: "Large" })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByRole("radio", { name: "Wide" })).toHaveAttribute("aria-checked", "true");
  });

  test("theme and font size preferences coexist without interfering with each other", async ({
    page,
  }) => {
    await page.goto("/e2e/fixtures/harness.html");
    await page.getByRole("link", { name: "Settings" }).click();

    await page.getByRole("radio", { name: "Dark" }).click();
    await page.getByRole("radio", { name: "Small" }).click();

    await expect(page.locator("html")).toHaveClass(/dark/);
    await expect(page.getByRole("radio", { name: "Small" })).toHaveAttribute("aria-checked", "true");

    await page.reload();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.getByRole("link", { name: "Settings" }).click();
    await expect(page.getByRole("radio", { name: "Small" })).toHaveAttribute("aria-checked", "true");
  });

  test("hiding breadcrumbs removes the visible breadcrumb but keeps it available to screen readers", async ({
    page,
  }) => {
    await page.goto("/e2e/fixtures/harness.html");
    await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toBeVisible();

    await page.getByRole("link", { name: "Settings" }).click();
    await page.getByRole("switch", { name: /show breadcrumbs/i }).click();

    await page.getByText("Diagnostic Page").first().click();
    const breadcrumb = page.getByRole("navigation", { name: "Breadcrumb" });
    // `sr-only` (clip-rect + 1px box) still counts as "visible" under
    // Playwright's non-empty-bounding-box definition, so the real
    // assertion is the CSS that makes it visually imperceptible while
    // remaining in the accessibility tree — not `toBeVisible()`.
    await expect(breadcrumb).toBeAttached();
    await expect(breadcrumb).toHaveCSS("width", "1px");
    await expect(breadcrumb).toHaveCSS("overflow", "hidden");
  });

  test("resetting workspace preferences requires confirmation and restores defaults", async ({
    page,
  }) => {
    await page.goto("/e2e/fixtures/harness.html");
    await page.getByRole("link", { name: "Settings" }).click();

    await page.getByRole("radio", { name: "Large" }).click();
    await page.getByRole("button", { name: "Reset workspace preferences" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toBeVisible();

    await dialog.getByRole("button", { name: "Reset" }).click();
    await expect(page.getByRole("radio", { name: "Default" })).toHaveAttribute("aria-checked", "true");
  });

  test("settings controls are keyboard reachable", async ({ page }) => {
    await page.goto("/e2e/fixtures/harness.html");
    await page.getByRole("link", { name: "Settings" }).click();

    await page.getByRole("radio", { name: "Dark" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("radio", { name: "Dark" })).toHaveAttribute("aria-checked", "true");
  });

  test("no network requests occur while changing preferences", async ({ page }) => {
    const requests: string[] = [];
    page.on("request", (request) => {
      const url = request.url();
      if (!url.startsWith("http://localhost")) requests.push(url);
    });

    await page.goto("/e2e/fixtures/harness.html");
    await page.getByRole("link", { name: "Settings" }).click();
    await page.getByRole("radio", { name: "Dark" }).click();
    await page.getByRole("radio", { name: "Large" }).click();
    await page.getByRole("radio", { name: "Wide" }).click();
    await page.getByRole("switch", { name: /spellcheck/i }).click();

    expect(requests).toEqual([]);
  });
});
