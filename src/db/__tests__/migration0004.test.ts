import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NodeSqliteDriver } from "../testing/nodeSqliteDriver";
import { applySafetyPragmas } from "../pragmas";
import { runMigrations } from "../migrationRunner";
import { migrations } from "../migrations";
import { migration0001Init } from "../migrations/0001_init";
import { migration0003Attachments } from "../migrations/0003_attachments";
import { migration0004GeneralizeAttachments } from "../migrations/0004_generalize_attachments";
import { MigrationError } from "../migrationError";

/**
 * Migration 0004 rebuilds the Phase 2C1 image-only `attachments` table to
 * also hold `pdf`/`generic_file` rows (SQLite has no `ALTER TABLE ... ADD
 * CONSTRAINT`, so widening the `mime_type` CHECK and making
 * `width`/`height` nullable requires the standard rebuild pattern — see
 * that migration's own doc comment). These tests specifically exercise
 * upgrading a database that already has real Phase 2C1 image rows in it,
 * not just a fresh install.
 */
describe("migration 0004: generalize attachments", () => {
  let dir: string;
  let driver: NodeSqliteDriver;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "nexanote-migration0004-test-"));
    driver = new NodeSqliteDriver(join(dir, "test.db"));
  });

  afterEach(async () => {
    await driver.close();
    rmSync(dir, { recursive: true, force: true });
  });

  async function seedPageAndImage(id: string, sha256: string) {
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
    await driver.execute(
      `INSERT INTO attachments (id, page_id, original_name, relative_path, mime_type, size_bytes, sha256, width, height, created_at, updated_at, detached_at)
       VALUES (?, ?, 'photo.png', ?, 'image/png', 12345, ?, 800, 600, ?, ?, NULL)`,
      [`${id}-attachment`, id, `attachments/images/${sha256.slice(0, 2)}/${sha256.slice(2, 4)}/${sha256}.png`, sha256, now, now],
    );
  }

  it("upgrades from migration 0003 preserving existing image rows exactly", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, [migration0001Init, migration0003Attachments]);

    const pageId = "11111111-1111-4111-8111-111111111111";
    const sha256 = "a".repeat(64);
    await seedPageAndImage(pageId, sha256);

    await runMigrations(driver, [migration0001Init, migration0003Attachments, migration0004GeneralizeAttachments]);

    const rows = await driver.select<Record<string, unknown>>("SELECT * FROM attachments");
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.id).toBe(`${pageId}-attachment`);
    expect(row.page_id).toBe(pageId);
    expect(row.kind).toBe("image");
    expect(row.original_name).toBe("photo.png");
    expect(row.mime_type).toBe("image/png");
    expect(row.size_bytes).toBe(12345);
    expect(row.sha256).toBe(sha256);
    expect(row.width).toBe(800);
    expect(row.height).toBe(600);
    expect(row.page_count).toBeNull();
  });

  it("preserves the attachment-to-page foreign key relationship after upgrade", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, [migration0001Init, migration0003Attachments]);
    const pageId = "22222222-2222-4222-8222-222222222222";
    await seedPageAndImage(pageId, "b".repeat(64));
    await runMigrations(driver, [migration0001Init, migration0003Attachments, migration0004GeneralizeAttachments]);

    const joined = await driver.select<{ title: string }>(
      "SELECT pages.title AS title FROM attachments JOIN pages ON pages.id = attachments.page_id",
    );
    expect(joined).toEqual([{ title: "Page" }]);
  });

  it("accepts a new PDF row with nullable width/height and a page_count", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    const pageId = "33333333-3333-4333-8333-333333333333";
    const now = "2026-01-01T00:00:00.000Z";
    await driver.execute(
      `INSERT INTO pages (id, parent_id, title, icon, position, is_trashed, trashed_at, created_at, updated_at)
       VALUES (?, NULL, 'Page', NULL, 0, 0, NULL, ?, ?)`,
      [pageId, now, now],
    );
    await driver.execute(
      `INSERT INTO page_contents (page_id, schema_version, content_json, plain_text, updated_at) VALUES (?, 1, '[]', '', ?)`,
      [pageId, now],
    );

    await expect(
      driver.execute(
        `INSERT INTO attachments (id, page_id, kind, original_name, relative_path, mime_type, size_bytes, sha256, width, height, page_count, created_at, updated_at, detached_at)
         VALUES (?, ?, 'pdf', 'doc.pdf', 'attachments/pdf/aa/bb/hash.pdf', 'application/pdf', 5000, ?, NULL, NULL, 3, ?, ?, NULL)`,
        [`${pageId}-pdf`, pageId, "c".repeat(64), now, now],
      ),
    ).resolves.toBeDefined();
  });

  it("accepts a new generic_file row with nullable width/height/page_count", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    const pageId = "44444444-4444-4444-8444-444444444444";
    const now = "2026-01-01T00:00:00.000Z";
    await driver.execute(
      `INSERT INTO pages (id, parent_id, title, icon, position, is_trashed, trashed_at, created_at, updated_at)
       VALUES (?, NULL, 'Page', NULL, 0, 0, NULL, ?, ?)`,
      [pageId, now, now],
    );
    await driver.execute(
      `INSERT INTO page_contents (page_id, schema_version, content_json, plain_text, updated_at) VALUES (?, 1, '[]', '', ?)`,
      [pageId, now],
    );

    await expect(
      driver.execute(
        `INSERT INTO attachments (id, page_id, kind, original_name, relative_path, mime_type, size_bytes, sha256, width, height, page_count, created_at, updated_at, detached_at)
         VALUES (?, ?, 'generic_file', 'notes.txt', 'attachments/files/aa/bb/hash.txt', 'text/plain', 20, ?, NULL, NULL, NULL, ?, ?, NULL)`,
        [`${pageId}-file`, pageId, "d".repeat(64), now, now],
      ),
    ).resolves.toBeDefined();
  });

  it("rejects an invalid kind", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    const pageId = "55555555-5555-4555-8555-555555555555";
    const now = "2026-01-01T00:00:00.000Z";
    await driver.execute(
      `INSERT INTO pages (id, parent_id, title, icon, position, is_trashed, trashed_at, created_at, updated_at)
       VALUES (?, NULL, 'Page', NULL, 0, 0, NULL, ?, ?)`,
      [pageId, now, now],
    );
    await driver.execute(
      `INSERT INTO page_contents (page_id, schema_version, content_json, plain_text, updated_at) VALUES (?, 1, '[]', '', ?)`,
      [pageId, now],
    );

    await expect(
      driver.execute(
        `INSERT INTO attachments (id, page_id, kind, original_name, relative_path, mime_type, size_bytes, sha256, width, height, page_count, created_at, updated_at, detached_at)
         VALUES (?, ?, 'video', 'clip.mp4', 'attachments/files/aa/bb/hash.mp4', 'text/plain', 20, ?, NULL, NULL, NULL, ?, ?, NULL)`,
        [`${pageId}-bad`, pageId, "e".repeat(64), now, now],
      ),
    ).rejects.toThrow();
  });

  it("rejects a negative size", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    const pageId = "66666666-6666-4666-8666-666666666666";
    const now = "2026-01-01T00:00:00.000Z";
    await driver.execute(
      `INSERT INTO pages (id, parent_id, title, icon, position, is_trashed, trashed_at, created_at, updated_at)
       VALUES (?, NULL, 'Page', NULL, 0, 0, NULL, ?, ?)`,
      [pageId, now, now],
    );
    await driver.execute(
      `INSERT INTO page_contents (page_id, schema_version, content_json, plain_text, updated_at) VALUES (?, 1, '[]', '', ?)`,
      [pageId, now],
    );

    await expect(
      driver.execute(
        `INSERT INTO attachments (id, page_id, kind, original_name, relative_path, mime_type, size_bytes, sha256, width, height, page_count, created_at, updated_at, detached_at)
         VALUES (?, ?, 'generic_file', 'notes.txt', 'attachments/files/aa/bb/hash.txt', 'text/plain', -1, ?, NULL, NULL, NULL, ?, ?, NULL)`,
        [`${pageId}-neg`, pageId, "f".repeat(64), now, now],
      ),
    ).rejects.toThrow();
  });

  it("rejects an invalid page_count", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    const pageId = "77777777-7777-4777-8777-777777777777";
    const now = "2026-01-01T00:00:00.000Z";
    await driver.execute(
      `INSERT INTO pages (id, parent_id, title, icon, position, is_trashed, trashed_at, created_at, updated_at)
       VALUES (?, NULL, 'Page', NULL, 0, 0, NULL, ?, ?)`,
      [pageId, now, now],
    );
    await driver.execute(
      `INSERT INTO page_contents (page_id, schema_version, content_json, plain_text, updated_at) VALUES (?, 1, '[]', '', ?)`,
      [pageId, now],
    );

    await expect(
      driver.execute(
        `INSERT INTO attachments (id, page_id, kind, original_name, relative_path, mime_type, size_bytes, sha256, width, height, page_count, created_at, updated_at, detached_at)
         VALUES (?, ?, 'pdf', 'doc.pdf', 'attachments/pdf/aa/bb/hash.pdf', 'application/pdf', 20, ?, NULL, NULL, 0, ?, ?, NULL)`,
        [`${pageId}-badcount`, pageId, "1".repeat(64), now, now],
      ),
    ).rejects.toThrow();
  });

  it("rejects an image row missing width or height (combined CHECK)", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    const pageId = "88888888-8888-4888-8888-888888888888";
    const now = "2026-01-01T00:00:00.000Z";
    await driver.execute(
      `INSERT INTO pages (id, parent_id, title, icon, position, is_trashed, trashed_at, created_at, updated_at)
       VALUES (?, NULL, 'Page', NULL, 0, 0, NULL, ?, ?)`,
      [pageId, now, now],
    );
    await driver.execute(
      `INSERT INTO page_contents (page_id, schema_version, content_json, plain_text, updated_at) VALUES (?, 1, '[]', '', ?)`,
      [pageId, now],
    );

    await expect(
      driver.execute(
        `INSERT INTO attachments (id, page_id, kind, original_name, relative_path, mime_type, size_bytes, sha256, width, height, page_count, created_at, updated_at, detached_at)
         VALUES (?, ?, 'image', 'photo.png', 'attachments/images/aa/bb/hash.png', 'image/png', 20, ?, NULL, NULL, NULL, ?, ?, NULL)`,
        [`${pageId}-badimg`, pageId, "2".repeat(64), now, now],
      ),
    ).rejects.toThrow();
  });

  it("rejects a non-image row that supplies width/height (combined CHECK)", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    const pageId = "99999999-9999-4999-8999-999999999999";
    const now = "2026-01-01T00:00:00.000Z";
    await driver.execute(
      `INSERT INTO pages (id, parent_id, title, icon, position, is_trashed, trashed_at, created_at, updated_at)
       VALUES (?, NULL, 'Page', NULL, 0, 0, NULL, ?, ?)`,
      [pageId, now, now],
    );
    await driver.execute(
      `INSERT INTO page_contents (page_id, schema_version, content_json, plain_text, updated_at) VALUES (?, 1, '[]', '', ?)`,
      [pageId, now],
    );

    await expect(
      driver.execute(
        `INSERT INTO attachments (id, page_id, kind, original_name, relative_path, mime_type, size_bytes, sha256, width, height, page_count, created_at, updated_at, detached_at)
         VALUES (?, ?, 'generic_file', 'notes.txt', 'attachments/files/aa/bb/hash.txt', 'text/plain', 20, ?, 100, 100, NULL, ?, ?, NULL)`,
        [`${pageId}-badfile`, pageId, "3".repeat(64), now, now],
      ),
    ).rejects.toThrow();
  });

  it("creates the idx_attachments_kind index", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    const indexes = await driver.select<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'index' ORDER BY name",
    );
    expect(indexes.map((i) => i.name)).toContain("idx_attachments_kind");
  });

  it("running the full migration set twice is safe (idempotent)", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    await expect(runMigrations(driver, migrations)).resolves.toBeUndefined();
    const applied = await driver.select<{ version: number }>("SELECT version FROM schema_migrations");
    expect(applied.map((r) => r.version)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });

  it("a forced failure inside migration 0004 rolls back and leaves the old attachments table intact", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, [migration0001Init, migration0003Attachments]);
    const pageId = "10101010-1010-4101-8101-101010101010";
    const sha256 = "4".repeat(64);
    await seedPageAndImage(pageId, sha256);

    const brokenMigration0004 = {
      version: 4,
      name: "generalize_attachments",
      up: [...(migration0004GeneralizeAttachments.up as readonly string[]), "THIS IS NOT VALID SQL"],
    };

    await expect(
      runMigrations(driver, [migration0001Init, migration0003Attachments, brokenMigration0004]),
    ).rejects.toThrow(MigrationError);

    // The rebuild's intermediate DROP/RENAME must have rolled back too —
    // the original Phase 2C1 attachments table (no `kind` column) must
    // still be exactly as it was, with its data intact.
    const columns = await driver.select<{ name: string }>("PRAGMA table_info(attachments)");
    expect(columns.map((c) => c.name)).not.toContain("kind");
    const rows = await driver.select<{ id: string }>("SELECT id FROM attachments");
    expect(rows).toEqual([{ id: `${pageId}-attachment` }]);

    const appliedVersions = await driver.select<{ version: number }>(
      "SELECT version FROM schema_migrations",
    );
    expect(appliedVersions.map((r) => r.version)).toEqual([1, 3]);
  });
});
