import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NodeSqliteDriver } from "../testing/nodeSqliteDriver";
import { applySafetyPragmas } from "../pragmas";
import { runMigrations } from "../migrationRunner";
import { migrations } from "../migrations";

/**
 * Migration 0010 adds a nullable `template_description` column to
 * `whiteboards` — a plain `ADD COLUMN`, no table rebuild needed. See
 * docs/USER_WHITEBOARD_TEMPLATES.md.
 */
describe("migration 0010: whiteboard_template_description", () => {
  let dir: string;
  let driver: NodeSqliteDriver;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "nexanote-migration0010-test-"));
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
    const rows = await driver.select<{ template_description: string | null }>(
      "SELECT template_description FROM whiteboards WHERE id = 'w1'",
    );
    expect(rows).toEqual([{ template_description: null }]);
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

  it("accepts and returns a stored template description on a template row", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    await driver.execute(
      `INSERT INTO whiteboards (id, title, scene_json, scene_hash, is_favorite, is_template, template_category, template_description, created_at, updated_at, trashed_at)
       VALUES ('t1', 'My Template', '{"elements":[]}', 'hash', 0, 1, 'Planning', 'A real description', ?, ?, NULL)`,
      [now, now],
    );
    const rows = await driver.select<{ template_description: string | null }>(
      "SELECT template_description FROM whiteboards WHERE id = 't1'",
    );
    expect(rows).toEqual([{ template_description: "A real description" }]);
  });

  it("runs PRAGMA integrity_check and foreign_key_check clean after applying", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    const integrity = await driver.select<{ integrity_check: string }>("PRAGMA integrity_check");
    expect(integrity).toEqual([{ integrity_check: "ok" }]);
    const fkCheck = await driver.select<unknown>("PRAGMA foreign_key_check");
    expect(fkCheck).toEqual([]);
  });
});
