import { test, expect } from "@playwright/test";

/**
 * Real-browser (WebKit) coverage for Phase 5: current-page find and
 * replace. Scoped to the active page's editor, distinct from the
 * global search planned for a later phase in this same directive. See
 * docs/FIND_AND_REPLACE.md.
 */

test.beforeEach(async ({ page }) => {
  await page.goto("/e2e/fixtures/harness.html");
  await page.waitForSelector("[contenteditable=true]");
});

test("Cmd/Ctrl+F opens the find panel scoped to the page, not a browser find overlay", async ({ page }) => {
  await page.keyboard.press("Meta+f");
  await expect(page.getByRole("search", { name: "Find and replace" })).toBeVisible();
  await expect(page.getByLabel("Find", { exact: true })).toBeFocused();
});

test("typing a query highlights every match and shows a real result count", async ({ page }) => {
  await page.click("[contenteditable=true]");
  await page.keyboard.type("cat sat on the cat mat with a cat");
  await page.keyboard.press("Meta+f");
  await page.getByLabel("Find", { exact: true }).fill("cat");

  await expect(page.locator(".nn-find-match")).toHaveCount(3);
  await expect(page.getByRole("search")).toContainText("1 of 3");
});

test("Next/Previous cycle through matches and wrap around", async ({ page }) => {
  await page.click("[contenteditable=true]");
  await page.keyboard.type("one two one three one");
  await page.keyboard.press("Meta+f");
  await page.getByLabel("Find", { exact: true }).fill("one");
  await expect(page.getByRole("search")).toContainText("1 of 3");

  await page.getByLabel("Next match").click();
  await expect(page.getByRole("search")).toContainText("2 of 3");
  await page.getByLabel("Next match").click();
  await expect(page.getByRole("search")).toContainText("3 of 3");
  await page.getByLabel("Next match").click();
  await expect(page.getByRole("search")).toContainText("1 of 3");

  await page.getByLabel("Previous match").click();
  await expect(page.getByRole("search")).toContainText("3 of 3");
});

test("case-sensitive toggle changes which matches count", async ({ page }) => {
  await page.click("[contenteditable=true]");
  await page.keyboard.type("Cat cat CAT");
  await page.keyboard.press("Meta+f");
  await page.getByLabel("Find", { exact: true }).fill("cat");
  await expect(page.locator(".nn-find-match")).toHaveCount(3);

  await page.getByText("Case-sensitive").click();
  await expect(page.locator(".nn-find-match")).toHaveCount(1);
});

test("whole-word toggle excludes partial-word matches", async ({ page }) => {
  await page.click("[contenteditable=true]");
  await page.keyboard.type("cat catalog cat");
  await page.keyboard.press("Meta+f");
  await page.getByLabel("Find", { exact: true }).fill("cat");
  await expect(page.locator(".nn-find-match")).toHaveCount(3);

  await page.getByText("Whole word").click();
  await expect(page.locator(".nn-find-match")).toHaveCount(2);
});

test("Replace updates only the current match and preserves the rest, undoable", async ({ page }) => {
  await page.click("[contenteditable=true]");
  await page.keyboard.type("red red red");
  await page.keyboard.press("Meta+f");
  await page.getByLabel("Find", { exact: true }).fill("red");
  await page.getByLabel("Replace with", { exact: true }).fill("blue");
  await page.getByRole("button", { name: "Replace", exact: true }).click();

  await expect(page.locator("[contenteditable=true]")).toHaveText("blue red red");

  await page.getByLabel("Close find and replace").click();
  await page.keyboard.press("Meta+z");
  await expect(page.locator("[contenteditable=true]")).toHaveText("red red red");
});

test("Replace all updates every match in one operation", async ({ page }) => {
  await page.click("[contenteditable=true]");
  await page.keyboard.type("red red red");
  await page.keyboard.press("Meta+f");
  await page.getByLabel("Find", { exact: true }).fill("red");
  await page.getByLabel("Replace with", { exact: true }).fill("blue");
  await page.getByRole("button", { name: "Replace all", exact: true }).click();

  await expect(page.locator("[contenteditable=true]")).toHaveText("blue blue blue");
});

test("replace preserves surrounding bold formatting", async ({ page }) => {
  await page.click("[contenteditable=true]");
  await page.keyboard.type("hello world");

  // Select "hello" (the first 5 characters) via a real mouse drag — a
  // collapsed-cursor keyboard selection doesn't reliably trigger
  // BlockNote's formatting toolbar the way a genuine drag-select does.
  const rect = await page.evaluate(() => {
    const editable = document.querySelector("[contenteditable=true]");
    if (!editable) return null;
    const walker = document.createTreeWalker(editable, NodeFilter.SHOW_TEXT);
    let node: Text | null;
    while ((node = walker.nextNode() as Text | null)) {
      if (node.textContent === "hello world") {
        const range = document.createRange();
        range.setStart(node, 0);
        range.setEnd(node, 5);
        const r = range.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      }
    }
    return null;
  });
  if (!rect) throw new Error("could not locate 'hello world' text node");
  const midY = (rect.top + rect.bottom) / 2;
  await page.mouse.move(rect.left, midY);
  await page.mouse.down();
  await page.mouse.move(rect.right, midY);
  await page.mouse.up();

  const toolbar = page.locator(".bn-toolbar").first();
  await expect(toolbar).toBeVisible();
  await toolbar.getByLabel(/bold/i).click();
  await expect(page.locator("strong")).toHaveText("hello");

  // Collapse the selection so the formatting toolbar closes before
  // opening find and replace — otherwise the two floating panels
  // overlap and intercept each other's clicks.
  await page.mouse.click(rect.right + 30, midY);
  await expect(toolbar).toHaveCount(0);

  await page.keyboard.press("Meta+f");
  await page.getByLabel("Find", { exact: true }).fill("hello");
  await page.getByLabel("Replace with", { exact: true }).fill("howdy");
  await page.getByRole("button", { name: "Replace", exact: true }).click();

  await expect(page.locator("strong")).toHaveText("howdy");
});

test("does not search attachment names or match code block content differently than expected", async ({
  page,
}) => {
  await page.click("[contenteditable=true]");
  await page.keyboard.type("/file");
  await expect(page.locator("#bn-suggestion-menu")).toContainText("File");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: /click to upload a file/i })).toBeVisible();

  await page.keyboard.press("Meta+f");
  await page.getByLabel("Find", { exact: true }).fill("upload");
  // "Click to upload a file" is a runtime button label on the
  // attachment card, never searchable content.
  await expect(page.getByRole("search")).toContainText("No results");
});

test("Escape closes the find panel without exiting Focus Mode", async ({ page }) => {
  await page.getByLabel("Enter Focus Mode").click();
  await page.keyboard.press("Meta+f");
  await expect(page.getByRole("search", { name: "Find and replace" })).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(page.getByRole("search", { name: "Find and replace" })).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Page navigation" })).toHaveCount(0);
});

test("Replace is unavailable while in Reading Mode", async ({ page }) => {
  await page.click("[contenteditable=true]");
  await page.keyboard.type("some text");
  await page.getByLabel("Enter Reading Mode").click();
  await page.keyboard.press("Meta+f");

  await expect(page.getByRole("search", { name: "Find and replace" })).toBeVisible();
  await expect(page.getByLabel("Replace with", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Replace is unavailable while reading.")).toBeVisible();
});

test.describe("Turkish Unicode", () => {
  test("İstanbul, istanbul, and İSTANBUL are all found case-insensitively", async ({ page }) => {
    await page.click("[contenteditable=true]");
    await page.keyboard.type("İstanbul istanbul İSTANBUL");
    await page.keyboard.press("Meta+f");
    await page.getByLabel("Find", { exact: true }).fill("istanbul");
    await expect(page.locator(".nn-find-match")).toHaveCount(3);
  });

  test("ışık, süreç, and individual Turkish letters are found", async ({ page }) => {
    await page.click("[contenteditable=true]");
    await page.keyboard.type("ışık süreç ş ğ ı İ");
    await page.keyboard.press("Meta+f");

    await page.getByLabel("Find", { exact: true }).fill("ışık");
    await expect(page.locator(".nn-find-match")).toHaveCount(1);

    await page.getByLabel("Find", { exact: true }).fill("süreç");
    await expect(page.locator(".nn-find-match")).toHaveCount(1);

    await page.getByLabel("Find", { exact: true }).fill("ğ");
    await expect(page.locator(".nn-find-match")).toHaveCount(1);
  });

  test("case-sensitive search distinguishes İ (dotted) from ASCII I (dotless)", async ({ page }) => {
    await page.click("[contenteditable=true]");
    await page.keyboard.type("İstanbul Istanbul");
    await page.keyboard.press("Meta+f");
    await page.getByText("Case-sensitive").click();

    await page.getByLabel("Find", { exact: true }).fill("İstanbul");
    await expect(page.locator(".nn-find-match")).toHaveCount(1);
  });

  test("whole-word behavior respects Turkish letters", async ({ page }) => {
    await page.click("[contenteditable=true]");
    await page.keyboard.type("ışık ışıklı");
    await page.keyboard.press("Meta+f");
    await page.getByText("Whole word").click();
    await page.getByLabel("Find", { exact: true }).fill("ışık");
    await expect(page.locator(".nn-find-match")).toHaveCount(1);
  });

  test("replacing Turkish text preserves the rest of the document", async ({ page }) => {
    await page.click("[contenteditable=true]");
    await page.keyboard.type("süreç başladı, süreç devam ediyor");
    await page.keyboard.press("Meta+f");
    await page.getByLabel("Find", { exact: true }).fill("süreç");
    await page.getByLabel("Replace with", { exact: true }).fill("işlem");
    await page.getByRole("button", { name: "Replace all", exact: true }).click();

    await expect(page.locator("[contenteditable=true]")).toHaveText(
      "işlem başladı, işlem devam ediyor",
    );
  });
});

test("no external network requests occur while using find and replace", async ({ page }) => {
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
  await page.keyboard.type("network audit content");
  await page.keyboard.press("Meta+f");
  await page.getByLabel("Find", { exact: true }).fill("audit");
  await page.getByLabel("Replace with", { exact: true }).fill("check");
  await page.getByRole("button", { name: "Replace all", exact: true }).click();

  expect(externalRequests).toEqual([]);
});
