import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

/**
 * Static regression test for `src-tauri/capabilities/default.json`.
 *
 * This does NOT replace real runtime verification — Tauri capability/ACL
 * enforcement only happens inside the actual Tauri runtime (IPC layer),
 * which this Node-based test cannot exercise (see docs/ARCHITECTURE.md
 * "Runtime Diagnostics" for why the Phase 1A→1C Node SQLite repository
 * tests never caught a capability misconfiguration, and how this was
 * actually verified for the Phase 1 hotfix investigation: three levels of
 * real-runtime write probes through the actual `tauri dev` process,
 * including a fresh/first-run app data directory). What this test *does*
 * catch is a regression where someone edits the capability JSON and
 * accidentally removes or misspells a required permission, or points it
 * at the wrong window — a mistake `npm run tauri build` alone would not
 * necessarily surface as a build failure.
 */
const currentDir = dirname(fileURLToPath(import.meta.url));
const capabilityPath = resolve(currentDir, "../../../src-tauri/capabilities/default.json");

interface CapabilityFile {
  identifier: string;
  windows: string[];
  permissions: string[];
}

function readCapability(): CapabilityFile {
  return JSON.parse(readFileSync(capabilityPath, "utf-8")) as CapabilityFile;
}

describe("Tauri main-window capability configuration", () => {
  it("targets the main application window", () => {
    const capability = readCapability();
    expect(capability.windows).toContain("main");
  });

  it("grants the SQL plugin's default (read/load/close) permission set", () => {
    const capability = readCapability();
    expect(capability.permissions).toContain("sql:default");
  });

  it("grants sql:allow-execute (required for INSERT/UPDATE/DELETE and migrations)", () => {
    const capability = readCapability();
    expect(capability.permissions).toContain("sql:allow-execute");
  });

  it("grants core:default (required for the app's own custom commands and window APIs)", () => {
    const capability = readCapability();
    expect(capability.permissions).toContain("core:default");
  });

  it("does not grant unrelated broad filesystem, shell, network, or process permissions", () => {
    const capability = readCapability();
    const broadPatterns = [/^fs:/, /^shell:/, /^http:/, /^process:/, /^os:/];
    const unexpected = capability.permissions.filter((permission) =>
      broadPatterns.some((pattern) => pattern.test(permission)),
    );
    expect(unexpected).toEqual([]);
  });

  it("has no duplicate permission entries", () => {
    const capability = readCapability();
    const unique = new Set(capability.permissions);
    expect(unique.size).toBe(capability.permissions.length);
  });
});
