import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NodeSqliteDriver } from "../testing/nodeSqliteDriver";
import { applySafetyPragmas } from "../pragmas";
import { runMigrations } from "../migrationRunner";
import { migrations } from "../migrations";

/**
 * Migration 0007 adds `whiteboards`, `whiteboard_revisions`, and
 * `page_whiteboards` — additive only, no existing table touched. Tests
 * focus on the new tables' own shape/constraints/cascades, not
 * whiteboard feature behavior (covered by repository/component tests).
 */
describe("migration 0007: whiteboards", () => {
  let dir: string;
  let driver: NodeSqliteDriver;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "nexanote-migration0007-test-"));
    driver = new NodeSqliteDriver(join(dir, "test.db"));
  });

  afterEach(async () => {
    await driver.close();
    rmSync(dir, { recursive: true, force: true });
  });

  async function seedPage(id: string) {
    const now = "2026-01-01T00:00:00.000Z";
    await driver.execute(
      `INSERT INTO pages (id, parent_id, title, icon, position, is_trashed, trashed_at, created_at, updated_at)
       VALUES (?, NULL, 'Page', NULL, 0, 0, NULL, ?, ?)`,
      [id, now, now],
    );
    await driver.execute(
      `INSERT INTO page_contents (page_id, schema_version, content_json, plain_text, updated_at)
       VALUES (?, 1, '[]', '', ?)`,
      [id, now],
    );
  }

  it("applies cleanly to a fresh database through all migrations", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    const tables = await driver.select<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('whiteboards', 'whiteboard_revisions', 'page_whiteboards')",
    );
    expect(tables).toHaveLength(3);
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

  it("accepts a valid whiteboard row", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    const now = "2026-01-01T00:00:00.000Z";
    await expect(
      driver.execute(
        `INSERT INTO whiteboards (id, title, scene_json, scene_hash, is_favorite, is_template, template_category, created_at, updated_at, trashed_at)
         VALUES ('w1', 'Untitled Whiteboard', '{"elements":[]}', 'hash1', 0, 0, NULL, ?, ?, NULL)`,
        [now, now],
      ),
    ).resolves.toBeDefined();
  });

  it("rejects an is_favorite value outside 0/1", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    const now = "2026-01-01T00:00:00.000Z";
    await expect(
      driver.execute(
        `INSERT INTO whiteboards (id, title, scene_json, scene_hash, is_favorite, is_template, template_category, created_at, updated_at, trashed_at)
         VALUES ('w2', 'Untitled', '{"elements":[]}', 'hash2', 2, 0, NULL, ?, ?, NULL)`,
        [now, now],
      ),
    ).rejects.toThrow();
  });

  it("enforces whiteboard_revisions' source CHECK constraint", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    const now = "2026-01-01T00:00:00.000Z";
    await driver.execute(
      `INSERT INTO whiteboards (id, title, scene_json, scene_hash, is_favorite, is_template, template_category, created_at, updated_at, trashed_at)
       VALUES ('w3', 'Untitled', '{"elements":[]}', 'hash3', 0, 0, NULL, ?, ?, NULL)`,
      [now, now],
    );
    await expect(
      driver.execute(
        `INSERT INTO whiteboard_revisions (id, whiteboard_id, scene_json, scene_hash, source, label, created_at)
         VALUES ('r1', 'w3', '{"elements":[]}', 'hash3', 'not_a_real_source', NULL, ?)`,
        [now],
      ),
    ).rejects.toThrow();

    await expect(
      driver.execute(
        `INSERT INTO whiteboard_revisions (id, whiteboard_id, scene_json, scene_hash, source, label, created_at)
         VALUES ('r2', 'w3', '{"elements":[]}', 'hash3', 'automatic', NULL, ?)`,
        [now],
      ),
    ).resolves.toBeDefined();
  });

  it("deleting a whiteboard cascades to its revisions", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    const now = "2026-01-01T00:00:00.000Z";
    await driver.execute(
      `INSERT INTO whiteboards (id, title, scene_json, scene_hash, is_favorite, is_template, template_category, created_at, updated_at, trashed_at)
       VALUES ('w4', 'Untitled', '{"elements":[]}', 'hash4', 0, 0, NULL, ?, ?, NULL)`,
      [now, now],
    );
    await driver.execute(
      `INSERT INTO whiteboard_revisions (id, whiteboard_id, scene_json, scene_hash, source, label, created_at)
       VALUES ('r3', 'w4', '{"elements":[]}', 'hash4', 'manual', 'v1', ?)`,
      [now],
    );

    await driver.execute("DELETE FROM whiteboards WHERE id = 'w4'");
    const remaining = await driver.select<{ id: string }>(
      "SELECT id FROM whiteboard_revisions WHERE whiteboard_id = 'w4'",
    );
    expect(remaining).toHaveLength(0);
  });

  it("links an embedded whiteboard block to a page via page_whiteboards, cascading on page delete", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    await seedPage("11111111-1111-4111-8111-111111111111");
    const now = "2026-01-01T00:00:00.000Z";
    await driver.execute(
      `INSERT INTO whiteboards (id, title, scene_json, scene_hash, is_favorite, is_template, template_category, created_at, updated_at, trashed_at)
       VALUES ('w5', 'Untitled', '{"elements":[]}', 'hash5', 0, 0, NULL, ?, ?, NULL)`,
      [now, now],
    );
    await driver.execute(
      `INSERT INTO page_whiteboards (page_id, block_id, whiteboard_id, created_at)
       VALUES ('11111111-1111-4111-8111-111111111111', 'block-1', 'w5', ?)`,
      [now],
    );

    await driver.execute("DELETE FROM pages WHERE id = '11111111-1111-4111-8111-111111111111'");
    const remaining = await driver.select<{ page_id: string }>(
      "SELECT page_id FROM page_whiteboards WHERE whiteboard_id = 'w5'",
    );
    expect(remaining).toHaveLength(0);
  });

  it("rejects a page_whiteboards row referencing an unknown whiteboard id", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    await seedPage("22222222-2222-4222-8222-222222222222");
    const now = "2026-01-01T00:00:00.000Z";
    await expect(
      driver.execute(
        `INSERT INTO page_whiteboards (page_id, block_id, whiteboard_id, created_at)
         VALUES ('22222222-2222-4222-8222-222222222222', 'block-2', 'unknown-whiteboard', ?)`,
        [now],
      ),
    ).rejects.toThrow();
  });
});
