import "@testing-library/jest-dom/vitest";
import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

// Vitest doesn't inject Jest-style globals by default, so
// @testing-library/react's automatic afterEach(cleanup) registration never
// fires — without this, DOM from one test's render() carries over into the
// next test in the same file. Register it explicitly instead.
afterEach(() => {
  cleanup();
});

/**
 * jsdom implements no real layout engine, so it doesn't have
 * `document.elementsFromPoint` (used by BlockNote/ProseMirror's side-menu
 * hover tracking, which listens for `mousemove` on `document` for the
 * lifetime of any mounted editor). Without this, an editor left mounted
 * from a prior test's incomplete cleanup — or a stray synthetic mousemove
 * bubbling up during an unrelated test — throws and fails that unrelated
 * test. This is a narrow, browser-API-boundary polyfill only: it returns
 * an empty hit-test result, never fakes real layout/rendering behavior,
 * and content-load/save logic is tested through real (non-polyfilled)
 * repository and controller tests instead. See docs/TESTING_STRATEGY.md
 * "BlockNote under jsdom".
 */
if (typeof document !== "undefined" && typeof document.elementsFromPoint !== "function") {
  document.elementsFromPoint = () => [];
}
