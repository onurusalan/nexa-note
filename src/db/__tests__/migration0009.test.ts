import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NodeSqliteDriver } from "../testing/nodeSqliteDriver";
import { applySafetyPragmas } from "../pragmas";
import { runMigrations } from "../migrationRunner";
import { migrations } from "../migrations";

/**
 * Migration 0009 adds a nullable `thumbnail_data_url` column to
 * `whiteboards` — a plain `ADD COLUMN`, no table rebuild needed. See
 * docs/WHITEBOARD_ARCHITECTURE.md "Thumbnails".
 */
describe("migration 0009: whiteboard_thumbnails", () => {
  let dir: string;
  let driver: NodeSqliteDriver;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "nexanote-migration0009-test-"));
    driver = new NodeSqliteDriver(join(dir, "test.db"));
  });

  afterEach(async () => {
    await driver.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const now = "2026-01-01T00:00:00.000Z";

  it("applies cleanly, and existing whiteboard rows default the new column to NULL", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    await driver.execute(
      `INSERT INTO whiteboards (id, title, scene_json, scene_hash, is_favorite, is_template, template_category, created_at, updated_at, trashed_at)
       VALUES ('w1', 'Untitled', '{"elements":[]}', 'hash', 0, 0, NULL, ?, ?, NULL)`,
      [now, now],
    );
    const rows = await driver.select<{ thumbnail_data_url: string | null }>(
      "SELECT thumbnail_data_url FROM whiteboards WHERE id = 'w1'",
    );
    expect(rows).toEqual([{ thumbnail_data_url: null }]);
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

  it("accepts and returns a stored thumbnail data URL", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    await driver.execute(
      `INSERT INTO whiteboards (id, title, scene_json, scene_hash, is_favorite, is_template, template_category, created_at, updated_at, trashed_at)
       VALUES ('w2', 'Untitled', '{"elements":[]}', 'hash', 0, 0, NULL, ?, ?, NULL)`,
      [now, now],
    );
    await driver.execute("UPDATE whiteboards SET thumbnail_data_url = ? WHERE id = 'w2'", [
      "data:image/png;base64,AAAA",
    ]);
    const rows = await driver.select<{ thumbnail_data_url: string | null }>(
      "SELECT thumbnail_data_url FROM whiteboards WHERE id = 'w2'",
    );
    expect(rows).toEqual([{ thumbnail_data_url: "data:image/png;base64,AAAA" }]);
  });
});
