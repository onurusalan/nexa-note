import { describe, expect, test } from "vitest";
import { detectSearchCapabilities } from "../searchCapabilities";
import { NodeSqliteDriver } from "../../../db/testing/nodeSqliteDriver";
import { BetterSqliteDriver } from "../../../db/testing/betterSqliteDriver";

describe("detectSearchCapabilities", () => {
  test("reports fts5Available: true against a real FTS5-capable SQLite build (better-sqlite3 — the same libsqlite3-sys FTS5 build this app's production sqlx-sqlite driver shares, see betterSqliteDriver.ts)", async () => {
    const driver = new BetterSqliteDriver(":memory:");
    try {
      const capabilities = await detectSearchCapabilities(driver);
      expect(capabilities.fts5Available).toBe(true);
      expect(capabilities.tokenizer).toBe("unicode61 remove_diacritics 2");
      expect(capabilities.sqliteVersion).toMatch(/^\d+\.\d+\.\d+$/);
      expect(capabilities.detail).toContain("FTS5");
    } finally {
      await driver.close();
    }
  });

  test("reports fts5Available: false against node:sqlite (genuinely compiled without FTS5 at this Node version) — the real, honest 'unavailable' path, not simulated", async () => {
    const driver = new NodeSqliteDriver(":memory:");
    try {
      const capabilities = await detectSearchCapabilities(driver);
      expect(capabilities.fts5Available).toBe(false);
      expect(capabilities.tokenizer).toBeNull();
      expect(capabilities.detail).not.toContain("FTS5 support");
    } finally {
      await driver.close();
    }
  });

  test("never throws — a closed/unreadable driver reports unavailable instead of propagating an error", async () => {
    const driver = new BetterSqliteDriver(":memory:");
    await driver.close();
    const capabilities = await detectSearchCapabilities(driver);
    expect(capabilities.fts5Available).toBe(false);
    expect(capabilities.detail.length).toBeGreaterThan(0);
  });

  test("is read-only — never creates, alters, or drops any table", async () => {
    const driver = new BetterSqliteDriver(":memory:");
    try {
      const before = await driver.select<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'");
      await detectSearchCapabilities(driver);
      const after = await driver.select<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'");
      expect(after).toEqual(before);
    } finally {
      await driver.close();
    }
  });
});
