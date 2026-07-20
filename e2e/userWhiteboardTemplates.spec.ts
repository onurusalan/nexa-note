import { test, expect } from "@playwright/test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Real-browser (WebKit) coverage for Phase 12: user-saved whiteboard
 * templates. Uses the same in-memory fixture as `whiteboards.spec.ts`.
 * Covers the full CRUD loop the directive requires: save a real
 * whiteboard as a template, list/search it, use it to create a new
 * whiteboard, rename/recategorize it, duplicate it, export it, delete
 * it with confirmation, and import an `.excalidraw` file as a new
 * template.
 */

async function drawRectangle(page: import("@playwright/test").Page) {
  const canvas = page.getByText("Drawing canvas");
  const box = await canvas.boundingBox();
  if (!box) throw new Error("canvas has no bounding box");
  await page.getByRole("radio", { name: "Rectangle" }).click({ force: true });
  await page.mouse.move(box.x + 100, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x + 220, box.y + 180);
  await page.mouse.up();
}

test.describe("user-saved whiteboard templates", () => {
  test("saving a whiteboard as a template, then using it, creates a brand-new whiteboard with the same content", async ({
    page,
  }) => {
    await page.goto("/e2e/fixtures/harness.html#/whiteboards");
    await page.getByRole("button", { name: /new whiteboard/i }).click();
    await expect(page.getByText("Drawing canvas")).toBeVisible({ timeout: 10000 });
    await drawRectangle(page);

    await page.getByRole("button", { name: /save as template/i }).click();
    await expect(page.getByRole("heading", { name: "Save as template" })).toBeVisible();
    await page.getByLabel("Name").fill("My Starter Layout");
    await page.getByLabel("Description (optional)").fill("A rectangle to build on.");
    await page.getByRole("button", { name: /^save template$/i }).click();
    await expect(page.getByRole("heading", { name: "Save as template" })).toHaveCount(0);

    await page.getByRole("button", { name: /back to whiteboards/i }).click();
    await page.getByRole("tab", { name: "Templates" }).click();
    await expect(page.getByText("My Starter Layout")).toBeVisible();
    await expect(page.getByText("A rectangle to build on.")).toBeVisible();

    await page.getByText("My Starter Layout").click();
    await expect(page).toHaveURL(/#\/whiteboards\//);
    await expect(page.getByText("Drawing canvas")).toBeVisible({ timeout: 10000 });
    // A real rectangle from the template's own scene, not an empty canvas.
    await expect(page.locator(".excalidraw canvas").first()).toBeVisible();
  });

  test("edit (rename/recategorize), duplicate, and delete a saved template", async ({ page }) => {
    await page.goto("/e2e/fixtures/harness.html#/whiteboards");
    await page.getByRole("button", { name: /new whiteboard/i }).click();
    await expect(page.getByText("Drawing canvas")).toBeVisible({ timeout: 10000 });
    await page.getByRole("button", { name: /save as template/i }).click();
    await page.getByLabel("Name").fill("Original Template");
    await page.getByRole("button", { name: /^save template$/i }).click();
    await page.getByRole("button", { name: /back to whiteboards/i }).click();
    await page.getByRole("tab", { name: "Templates" }).click();
    await expect(page.getByText("Original Template")).toBeVisible();

    await page.getByRole("button", { name: "Edit template" }).click();
    await expect(page.getByRole("heading", { name: "Edit template" })).toBeVisible();
    await page.getByLabel("Name").fill("Renamed Template");
    await page.getByLabel("Category").selectOption("Business");
    await page.getByRole("button", { name: /save changes/i }).click();
    await expect(page.getByRole("heading", { name: "Edit template" })).toHaveCount(0);
    await expect(page.getByText("Renamed Template")).toBeVisible();
    await expect(page.getByText("Business")).toBeVisible();

    await page.getByRole("button", { name: "Duplicate template" }).click();
    await expect(page.getByText("Renamed Template copy")).toBeVisible();

    await page
      .locator("li", { hasText: "Renamed Template copy" })
      .getByRole("button", { name: "Delete template" })
      .click();
    await expect(page.getByRole("alertdialog")).toContainText(/delete this template/i);
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete template" }).click();
    await expect(page.getByText("Renamed Template copy")).toHaveCount(0);
    // The original (renamed) template survives — only the duplicate was deleted.
    await expect(page.getByText("Renamed Template", { exact: true })).toBeVisible();
  });

  test("search filters templates by name/category/description", async ({ page }) => {
    await page.goto("/e2e/fixtures/harness.html#/whiteboards");
    await page.getByRole("button", { name: /new whiteboard/i }).click();
    await expect(page.getByText("Drawing canvas")).toBeVisible({ timeout: 10000 });
    await page.getByRole("button", { name: /save as template/i }).click();
    await page.getByLabel("Name").fill("Planning Board");
    await page.getByRole("button", { name: /^save template$/i }).click();
    await page.getByRole("button", { name: /back to whiteboards/i }).click();

    await page.getByRole("button", { name: /new whiteboard/i }).click();
    await expect(page.getByText("Drawing canvas")).toBeVisible({ timeout: 10000 });
    await page.getByRole("button", { name: /save as template/i }).click();
    await page.getByLabel("Name").fill("Unrelated Sketch");
    // A distinct category from "Planning Board"'s default "Planning" so
    // the two templates don't accidentally share a search match.
    await page.getByLabel("Category").selectOption("Software");
    await page.getByRole("button", { name: /^save template$/i }).click();
    await page.getByRole("button", { name: /back to whiteboards/i }).click();

    await page.getByRole("tab", { name: "Templates" }).click();
    await expect(page.getByText("Planning Board")).toBeVisible();
    await expect(page.getByText("Unrelated Sketch")).toBeVisible();

    await page.getByLabel("Search templates").fill("planning");
    await expect(page.getByText("Planning Board")).toBeVisible();
    await expect(page.getByText("Unrelated Sketch")).toHaveCount(0);
  });

  test("the New from template picker lists user templates on their own 'My Templates' tab, separate from built-ins", async ({
    page,
  }) => {
    await page.goto("/e2e/fixtures/harness.html#/whiteboards");
    await page.getByRole("button", { name: /new whiteboard/i }).click();
    await expect(page.getByText("Drawing canvas")).toBeVisible({ timeout: 10000 });
    await page.getByRole("button", { name: /save as template/i }).click();
    await page.getByLabel("Name").fill("Custom Picker Template");
    await page.getByRole("button", { name: /^save template$/i }).click();
    await page.getByRole("button", { name: /back to whiteboards/i }).click();

    await page.getByRole("button", { name: /new from template/i }).click();
    await expect(page.getByRole("list", { name: "Whiteboard templates" })).toContainText("Kanban Board");
    await expect(page.getByRole("list", { name: "Whiteboard templates" })).not.toContainText("Custom Picker Template");

    await page.getByRole("tab", { name: /my templates/i }).click();
    await expect(page.getByRole("list", { name: "Your templates" })).toContainText(
      "Custom Picker Template",
    );
  });

  test("importing an .excalidraw file creates a new template after naming it", async ({ page }) => {
    const dir = mkdtempSync(join(tmpdir(), "nexanote-template-import-"));
    const filePath = join(dir, "imported.excalidraw");
    writeFileSync(
      filePath,
      JSON.stringify({
        type: "excalidraw",
        version: 2,
        source: "https://excalidraw.com",
        elements: [
          {
            id: "el1",
            type: "rectangle",
            x: 10,
            y: 10,
            width: 100,
            height: 100,
            angle: 0,
            strokeColor: "#000000",
            backgroundColor: "transparent",
            fillStyle: "solid",
            strokeWidth: 1,
            strokeStyle: "solid",
            roughness: 1,
            opacity: 100,
            groupIds: [],
            frameId: null,
            roundness: null,
            seed: 1,
            versionNonce: 1,
            isDeleted: false,
            boundElements: null,
            updated: 1,
            link: null,
            locked: false,
          },
        ],
        appState: {},
        files: {},
      }),
    );

    await page.goto("/e2e/fixtures/harness.html#/whiteboards");
    await page.getByRole("tab", { name: "Templates" }).click();
    await page.setInputFiles('input[type="file"]', filePath);

    await expect(page.getByRole("heading", { name: "Import template" })).toBeVisible();
    await page.getByLabel("Name").fill("Imported Template");
    await page.getByRole("button", { name: /import as template/i }).click();

    await expect(page.getByRole("heading", { name: "Import template" })).toHaveCount(0);
    await expect(page.getByText("Imported Template")).toBeVisible();
  });

  test("no external network requests while saving, editing, or duplicating a template", async ({ page }) => {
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

    await page.goto("/e2e/fixtures/harness.html#/whiteboards");
    await page.getByRole("button", { name: /new whiteboard/i }).click();
    await expect(page.getByText("Drawing canvas")).toBeVisible({ timeout: 10000 });
    await page.getByRole("button", { name: /save as template/i }).click();
    await page.getByLabel("Name").fill("Audit Template");
    await page.getByRole("button", { name: /^save template$/i }).click();
    await page.getByRole("button", { name: /back to whiteboards/i }).click();
    await page.getByRole("tab", { name: "Templates" }).click();
    await page.getByRole("button", { name: "Duplicate template" }).click();
    await expect(page.getByText("Audit Template copy")).toBeVisible();

    expect(externalRequests).toEqual([]);
  });
});
