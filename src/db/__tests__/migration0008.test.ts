import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NodeSqliteDriver } from "../testing/nodeSqliteDriver";
import { applySafetyPragmas } from "../pragmas";
import { runMigrations } from "../migrationRunner";
import { migrations } from "../migrations";

/**
 * Migration 0008 adds `whiteboard_files` — additive only, no existing
 * table touched. See docs/WHITEBOARD_ARCHITECTURE.md "Local Images".
 */
describe("migration 0008: whiteboard_files", () => {
  let dir: string;
  let driver: NodeSqliteDriver;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "nexanote-migration0008-test-"));
    driver = new NodeSqliteDriver(join(dir, "test.db"));
  });

  afterEach(async () => {
    await driver.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const now = "2026-01-01T00:00:00.000Z";

  async function seedWhiteboard(id: string) {
    await driver.execute(
      `INSERT INTO whiteboards (id, title, scene_json, scene_hash, is_favorite, is_template, template_category, created_at, updated_at, trashed_at)
       VALUES (?, 'Untitled', '{"elements":[]}', 'hash', 0, 0, NULL, ?, ?, NULL)`,
      [id, now, now],
    );
  }

  it("applies cleanly to a fresh database through all migrations", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    const tables = await driver.select<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'whiteboard_files'",
    );
    expect(tables).toHaveLength(1);
  });

  it("is idempotent: running the full migration set twice does not error or double-apply", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    await expect(runMigrations(driver, migrations)).resolves.toBeUndefined();
    const applied = await driver.select<{ version: number }>(
      "SELECT version FROM schema_migrations ORDER BY version",
    );
    expect(applied.map((r) => r.version)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });

  it("accepts a valid whiteboard_files row", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    await seedWhiteboard("w1");
    await expect(
      driver.execute(
        `INSERT INTO whiteboard_files (whiteboard_id, file_id, relative_path, mime_type, size_bytes, sha256, width, height, created_at)
         VALUES ('w1', 'file-1', 'images/ab/cdefg.png', 'image/png', 1234, '${"a".repeat(64)}', 100, 200, ?)`,
        [now],
      ),
    ).resolves.toBeDefined();
  });

  it("rejects an unsupported mime_type", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    await seedWhiteboard("w2");
    await expect(
      driver.execute(
        `INSERT INTO whiteboard_files (whiteboard_id, file_id, relative_path, mime_type, size_bytes, sha256, width, height, created_at)
         VALUES ('w2', 'file-1', 'images/ab/cdefg.svg', 'image/svg+xml', 1234, '${"a".repeat(64)}', 100, 200, ?)`,
        [now],
      ),
    ).rejects.toThrow();
  });

  it("rejects a row referencing an unknown whiteboard id", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    await expect(
      driver.execute(
        `INSERT INTO whiteboard_files (whiteboard_id, file_id, relative_path, mime_type, size_bytes, sha256, width, height, created_at)
         VALUES ('unknown-whiteboard', 'file-1', 'images/ab/cdefg.png', 'image/png', 1234, '${"a".repeat(64)}', 100, 200, ?)`,
        [now],
      ),
    ).rejects.toThrow();
  });

  it("deleting a whiteboard cascades to its files", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    await seedWhiteboard("w3");
    await driver.execute(
      `INSERT INTO whiteboard_files (whiteboard_id, file_id, relative_path, mime_type, size_bytes, sha256, width, height, created_at)
       VALUES ('w3', 'file-1', 'images/ab/cdefg.png', 'image/png', 1234, '${"a".repeat(64)}', 100, 200, ?)`,
      [now],
    );
    await driver.execute("DELETE FROM whiteboards WHERE id = 'w3'");
    const remaining = await driver.select<{ file_id: string }>(
      "SELECT file_id FROM whiteboard_files WHERE whiteboard_id = 'w3'",
    );
    expect(remaining).toHaveLength(0);
  });

  it("allows two different whiteboards to reference the same physical file (dedup) without a primary-key collision", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    await seedWhiteboard("w4");
    await seedWhiteboard("w5");
    const sameHash = "b".repeat(64);
    await expect(
      driver.execute(
        `INSERT INTO whiteboard_files (whiteboard_id, file_id, relative_path, mime_type, size_bytes, sha256, width, height, created_at)
         VALUES ('w4', 'file-1', 'images/ab/shared.png', 'image/png', 1234, ?, 100, 200, ?)`,
        [sameHash, now],
      ),
    ).resolves.toBeDefined();
    await expect(
      driver.execute(
        `INSERT INTO whiteboard_files (whiteboard_id, file_id, relative_path, mime_type, size_bytes, sha256, width, height, created_at)
         VALUES ('w5', 'file-1', 'images/ab/shared.png', 'image/png', 1234, ?, 100, 200, ?)`,
        [sameHash, now],
      ),
    ).resolves.toBeDefined();
  });
});
