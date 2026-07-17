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
