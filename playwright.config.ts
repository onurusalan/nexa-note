import { defineConfig, devices } from "@playwright/test";

/**
 * Browser-level test config (added Phase 2B). WebKit only — Tauri's macOS
 * window is a WKWebView, so WebKit is the closest available engine to what
 * end users actually run; Chromium/Firefox are not installed for this
 * project. Only `e2e/**` is picked up here; unit/component/integration
 * tests remain on Vitest (`npm run test`) — see docs/TESTING_STRATEGY.md
 * "Browser-Level Test Strategy" for the split rationale.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  fullyParallel: true,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:1430",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "webkit",
      use: { ...devices["Desktop Safari"] },
    },
  ],
  webServer: {
    command: "npm run dev -- --port 1430 --strictPort",
    url: "http://localhost:1430/e2e/fixtures/harness.html",
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
