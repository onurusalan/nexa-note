import { test, expect } from "@playwright/test";

/**
 * Real-browser (WebKit) coverage for Phase 13: the expanded built-in
 * whiteboard template gallery (20 templates) and the search/category
 * filter added to `TemplatePickerDialog.tsx` once the gallery grew past
 * a single skimmable list. See `src/lib/whiteboard/__tests__/templates.test.ts`
 * for the exact per-template data assertions (unique ids/elements,
 * positive dimensions) — this suite only exercises the real UI.
 */

test.describe("built-in template gallery search and category filter", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/e2e/fixtures/harness.html#/whiteboards");
    await page.getByRole("button", { name: /new from template/i }).click();
    await expect(page.getByRole("heading", { name: "New from template" })).toBeVisible();
  });

  test("shows all 20 templates by default, with a category label on each", async ({ page }) => {
    const templateList = page.getByRole("list", { name: "Whiteboard templates" });
    await expect(templateList.getByRole("button")).toHaveCount(20);
    await expect(templateList).toContainText("Planning");
    await expect(templateList).toContainText("Business");
  });

  test("search filters the list by title", async ({ page }) => {
    await page.getByLabel("Search built-in templates").fill("roadmap");
    const templateList = page.getByRole("list", { name: "Whiteboard templates" });
    await expect(templateList.getByRole("button")).toHaveCount(1);
    await expect(templateList).toContainText("Project Roadmap");
  });

  test("category filter narrows the list, and combining it with search can produce zero matches", async ({
    page,
  }) => {
    await page.getByLabel("Filter by category").selectOption("Education");
    const templateList = page.getByRole("list", { name: "Whiteboard templates" });
    await expect(templateList.getByRole("button")).toHaveCount(1);
    await expect(templateList).toContainText("Study Plan");

    await page.getByLabel("Search built-in templates").fill("kanban");
    await expect(page.getByText("No templates match your search.")).toBeVisible();
  });

  test("selecting a filtered template still creates a real whiteboard from it", async ({ page }) => {
    await page.getByLabel("Search built-in templates").fill("eisenhower");
    await page.getByRole("button", { name: /eisenhower matrix/i }).click();

    await expect(page.getByRole("heading", { name: "New from template" })).toHaveCount(0);
    await expect(page).toHaveURL(/#\/whiteboards\//);
    await expect(page.getByText("Eisenhower Matrix", { exact: true })).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("Drawing canvas")).toBeVisible({ timeout: 10000 });
  });
});
