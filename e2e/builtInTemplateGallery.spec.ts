import { test, expect } from "@playwright/test";

/**
 * Real-browser (WebKit) coverage for the built-in whiteboard template
 * gallery (20 templates) and its search/category filter — see
 * docs/WHITEBOARD_TEMPLATE_GALLERY.md for the Phase 9 gallery
 * redesign this spec was updated for. See
 * `src/lib/whiteboard/__tests__/templates.test.ts` for the exact
 * per-template data assertions (unique ids/elements, positive
 * dimensions) — this suite only exercises the real UI.
 *
 * **Counting by `listitem`, not `button`, since Phase 9**: each
 * built-in template card now has a real "Use {title} template" button
 * *and* a separate "Preview" button (plus, for a user template, a
 * management overflow) — `templateList.getByRole("button")`'s count
 * no longer equals the template count. `getByRole("listitem")` does,
 * regardless of how many actions a future phase adds to each card.
 */

test.describe("built-in template gallery search and category filter", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/e2e/fixtures/harness.html#/whiteboards");
    await page.getByRole("button", { name: /new from template/i }).click();
    await expect(page.getByRole("heading", { name: "New from template" })).toBeVisible();
  });

  test("shows all 20 templates by default, with a category label on each", async ({ page }) => {
    const templateList = page.getByRole("list", { name: "Whiteboard templates" });
    await expect(templateList.getByRole("listitem")).toHaveCount(20);
    await expect(templateList).toContainText("Planning");
    await expect(templateList).toContainText("Business");
  });

  test("search filters the list by title", async ({ page }) => {
    // "roadmap" alone also matches Product Planning's real keyword
    // metadata (a genuine, richer-search improvement, not a bug) — the
    // full title narrows to exactly Project Roadmap.
    await page.getByLabel("Search built-in templates").fill("project roadmap");
    const templateList = page.getByRole("list", { name: "Whiteboard templates" });
    await expect(templateList.getByRole("listitem")).toHaveCount(1);
    await expect(templateList).toContainText("Project Roadmap");
  });

  test("category filter narrows the list, and combining it with search can produce zero matches", async ({
    page,
  }) => {
    await page.getByRole("radio", { name: "Education", exact: true }).click();
    const templateList = page.getByRole("list", { name: "Whiteboard templates" });
    await expect(templateList.getByRole("listitem")).toHaveCount(1);
    await expect(templateList).toContainText("Study Plan");

    await page.getByLabel("Search built-in templates").fill("kanban");
    await expect(page.getByText("No templates match your search.")).toBeVisible();
  });

  test("selecting a filtered template still creates a real whiteboard from it", async ({ page }) => {
    await page.getByLabel("Search built-in templates").fill("eisenhower");
    await page.getByRole("button", { name: /use eisenhower matrix template/i }).click();

    await expect(page.getByRole("heading", { name: "New from template" })).toHaveCount(0);
    await expect(page).toHaveURL(/#\/whiteboards\//);
    await expect(page.getByText("Eisenhower Matrix", { exact: true })).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("Drawing canvas")).toBeVisible({ timeout: 10000 });
  });
});
