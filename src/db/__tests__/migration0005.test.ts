import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NodeSqliteDriver } from "../testing/nodeSqliteDriver";
import { applySafetyPragmas } from "../pragmas";
import { runMigrations } from "../migrationRunner";
import { migrations } from "../migrations";

/**
 * Migration 0005 is purely additive (three new tables, no changes to any
 * existing table), so unlike 0004 these tests focus on: applying cleanly
 * on top of an existing populated database (0001-0004), the exact CHECK
 * constraints on each new table, and required indexes — not row
 * preservation, since nothing existing is touched.
 */
describe("migration 0005: page_versions, page_recovery_drafts, backup_records", () => {
  let dir: string;
  let driver: NodeSqliteDriver;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "nexanote-migration0005-test-"));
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
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('page_versions', 'page_recovery_drafts', 'backup_records')",
    );
    expect(tables.map((t) => t.name).sort()).toEqual([
      "backup_records",
      "page_recovery_drafts",
      "page_versions",
    ]);
  });

  it("upgrades from migration 0004 preserving existing pages and content", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations.slice(0, 4)); // through 0004
    const pageId = "11111111-1111-4111-8111-111111111111";
    await seedPage(pageId);

    await runMigrations(driver, migrations); // through 0005

    const pages = await driver.select<{ id: string }>("SELECT id FROM pages");
    expect(pages).toEqual([{ id: pageId }]);
    const content = await driver.select<{ content_json: string }>(
      "SELECT content_json FROM page_contents WHERE page_id = ?",
      [pageId],
    );
    expect(content[0]?.content_json).toBe("[]");
  });

  it("accepts a valid page_versions row and cascades on page delete", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    const pageId = "11111111-1111-4111-8111-111111111111";
    await seedPage(pageId);
    const now = "2026-01-01T00:00:00.000Z";
    await driver.execute(
      `INSERT INTO page_versions (id, page_id, title, content_json, content_schema_version, content_hash, source, label, created_at, created_by_action)
       VALUES ('v1', ?, 'Title', '[]', 1, ?, 'manual', 'Before test', ?, NULL)`,
      [pageId, "a".repeat(64), now],
    );
    const rows = await driver.select<{ id: string }>("SELECT id FROM page_versions WHERE page_id = ?", [
      pageId,
    ]);
    expect(rows).toHaveLength(1);

    // pages(id) ON DELETE CASCADE — deleting the page removes its versions too.
    await driver.execute("DELETE FROM pages WHERE id = ?", [pageId]);
    const after = await driver.select<{ id: string }>("SELECT id FROM page_versions WHERE page_id = ?", [
      pageId,
    ]);
    expect(after).toHaveLength(0);
  });

  it("rejects an invalid page_versions source", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    const pageId = "11111111-1111-4111-8111-111111111111";
    await seedPage(pageId);
    const now = "2026-01-01T00:00:00.000Z";
    await expect(
      driver.execute(
        `INSERT INTO page_versions (id, page_id, title, content_json, content_schema_version, content_hash, source, label, created_at, created_by_action)
         VALUES ('v1', ?, 'Title', '[]', 1, ?, 'bogus_source', NULL, ?, NULL)`,
        [pageId, "a".repeat(64), now],
      ),
    ).rejects.toThrow();
  });

  it("rejects a page_versions label over the length limit", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    const pageId = "11111111-1111-4111-8111-111111111111";
    await seedPage(pageId);
    const now = "2026-01-01T00:00:00.000Z";
    await expect(
      driver.execute(
        `INSERT INTO page_versions (id, page_id, title, content_json, content_schema_version, content_hash, source, label, created_at, created_by_action)
         VALUES ('v1', ?, 'Title', '[]', 1, ?, 'manual', ?, ?, NULL)`,
        [pageId, "a".repeat(64), "x".repeat(121), now],
      ),
    ).rejects.toThrow();
  });

  it("rejects a content_hash that isn't 64 hex characters", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    const pageId = "11111111-1111-4111-8111-111111111111";
    await seedPage(pageId);
    const now = "2026-01-01T00:00:00.000Z";
    await expect(
      driver.execute(
        `INSERT INTO page_versions (id, page_id, title, content_json, content_schema_version, content_hash, source, label, created_at, created_by_action)
         VALUES ('v1', ?, 'Title', '[]', 1, 'too-short', 'manual', NULL, ?, NULL)`,
        [pageId, now],
      ),
    ).rejects.toThrow();
  });

  it("accepts a valid page_recovery_drafts row, one per page (PK)", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    const pageId = "11111111-1111-4111-8111-111111111111";
    await seedPage(pageId);
    const now = "2026-01-01T00:00:00.000Z";
    await driver.execute(
      `INSERT INTO page_recovery_drafts (page_id, title, content_json, content_schema_version, content_hash, editor_session_id, updated_at, base_saved_hash)
       VALUES (?, 'Draft', '[]', 1, ?, 'session-1', ?, NULL)`,
      [pageId, "b".repeat(64), now],
    );
    // Upsert (REPLACE) keeps exactly one row per page.
    await driver.execute(
      `INSERT OR REPLACE INTO page_recovery_drafts (page_id, title, content_json, content_schema_version, content_hash, editor_session_id, updated_at, base_saved_hash)
       VALUES (?, 'Draft 2', '[]', 1, ?, 'session-1', ?, NULL)`,
      [pageId, "c".repeat(64), now],
    );
    const rows = await driver.select<{ title: string }>(
      "SELECT title FROM page_recovery_drafts WHERE page_id = ?",
      [pageId],
    );
    expect(rows).toEqual([{ title: "Draft 2" }]);
  });

  it("accepts a valid backup_records row and rejects an invalid status", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    const now = "2026-01-01T00:00:00.000Z";
    await driver.execute(
      `INSERT INTO backup_records (id, relative_path, status, database_sha256, archive_sha256, size_bytes, schema_version, page_count, attachment_count, created_at, verified_at, failure_reason_code, trigger)
       VALUES ('b1', 'backups/2026-01-01-b1.nexabackup', 'ready', ?, ?, 1024, 5, 3, 2, ?, ?, NULL, 'manual')`,
      ["a".repeat(64), "b".repeat(64), now, now],
    );
    const rows = await driver.select<{ id: string }>("SELECT id FROM backup_records");
    expect(rows).toHaveLength(1);

    await expect(
      driver.execute(
        `INSERT INTO backup_records (id, relative_path, status, database_sha256, archive_sha256, size_bytes, schema_version, page_count, attachment_count, created_at, verified_at, failure_reason_code, trigger)
         VALUES ('b2', 'backups/x.nexabackup', 'bogus_status', ?, NULL, 1024, 5, 0, 0, ?, NULL, NULL, 'manual')`,
        ["a".repeat(64), now],
      ),
    ).rejects.toThrow();
  });

  it("rejects a negative backup size", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    const now = "2026-01-01T00:00:00.000Z";
    await expect(
      driver.execute(
        `INSERT INTO backup_records (id, relative_path, status, database_sha256, archive_sha256, size_bytes, schema_version, page_count, attachment_count, created_at, verified_at, failure_reason_code, trigger)
         VALUES ('b1', 'backups/x.nexabackup', 'ready', ?, NULL, -1, 5, 0, 0, ?, NULL, NULL, 'manual')`,
        ["a".repeat(64), now],
      ),
    ).rejects.toThrow();
  });

  it("rejects an invalid backup trigger", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    const now = "2026-01-01T00:00:00.000Z";
    await expect(
      driver.execute(
        `INSERT INTO backup_records (id, relative_path, status, database_sha256, archive_sha256, size_bytes, schema_version, page_count, attachment_count, created_at, verified_at, failure_reason_code, trigger)
         VALUES ('b1', 'backups/x.nexabackup', 'ready', ?, NULL, 0, 5, 0, 0, ?, NULL, NULL, 'bogus_trigger')`,
        ["a".repeat(64), now],
      ),
    ).rejects.toThrow();
  });

  it("required indexes exist", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    const indexes = await driver.select<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name IN ('page_versions', 'backup_records')",
    );
    const names = indexes.map((i) => i.name);
    expect(names).toContain("idx_page_versions_page_id_created_at");
    expect(names).toContain("idx_page_versions_page_id_source");
    expect(names).toContain("idx_backup_records_created_at");
    expect(names).toContain("idx_backup_records_status");
  });

  it("running migrations twice is safe (idempotent)", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    await expect(runMigrations(driver, migrations)).resolves.not.toThrow();
  });

  it("database integrity and foreign-key checks pass after migration", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    const integrity = await driver.select<{ integrity_check: string }>("PRAGMA integrity_check");
    expect(integrity[0]?.integrity_check).toBe("ok");
    const fkViolations = await driver.select<Record<string, unknown>>("PRAGMA foreign_key_check");
    expect(fkViolations).toHaveLength(0);
  });
});
