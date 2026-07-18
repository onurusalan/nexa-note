import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NodeSqliteDriver } from "../testing/nodeSqliteDriver";
import { applySafetyPragmas } from "../pragmas";
import { runMigrations } from "../migrationRunner";
import { migrations } from "../migrations";
import { MigrationError } from "../migrationError";

describe("migrationRunner", () => {
  let dir: string;
  let driver: NodeSqliteDriver;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "nexanote-migration-test-"));
    driver = new NodeSqliteDriver(join(dir, "test.db"));
  });

  afterEach(async () => {
    await driver.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("applies all migrations to a fresh database", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);

    const tables = await driver.select<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
    );
    const tableNames = tables.map((t) => t.name);
    expect(tableNames).toContain("pages");
    expect(tableNames).toContain("page_contents");
    expect(tableNames).toContain("favorites");
    expect(tableNames).toContain("recent_pages");
    expect(tableNames).toContain("schema_migrations");
  });

  it("records applied migrations in schema_migrations", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);

    const applied = await driver.select<{ version: number; name: string }>(
      "SELECT version, name FROM schema_migrations ORDER BY version",
    );
    expect(applied).toEqual(
      migrations.map((m) => ({ version: m.version, name: m.name })),
    );
  });

  it("is idempotent: running twice does not error or double-apply", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    await expect(runMigrations(driver, migrations)).resolves.toBeUndefined();

    const applied = await driver.select<{ version: number }>(
      "SELECT version FROM schema_migrations",
    );
    expect(applied).toHaveLength(migrations.length);
  });

  it("enables foreign key enforcement", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);

    const rows = await driver.select<{ foreign_keys: number }>("PRAGMA foreign_keys");
    expect(rows[0]?.foreign_keys).toBe(1);
  });

  it("creates the expected indexes", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);

    const indexes = await driver.select<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'index' ORDER BY name",
    );
    const indexNames = indexes.map((i) => i.name);
    expect(indexNames).toContain("idx_pages_parent_id");
    expect(indexNames).toContain("idx_pages_is_trashed");
    expect(indexNames).toContain("idx_pages_parent_position");
    expect(indexNames).toContain("idx_favorites_position");
    expect(indexNames).toContain("idx_recent_pages_visited_at");
    expect(indexNames).toContain("idx_attachments_kind");
  });

  it("rejects duplicate migration version numbers", async () => {
    await applySafetyPragmas(driver);
    const duplicated = [
      { version: 1, name: "a", up: ["CREATE TABLE a (id TEXT PRIMARY KEY)"] },
      { version: 1, name: "b", up: ["CREATE TABLE b (id TEXT PRIMARY KEY)"] },
    ];
    await expect(runMigrations(driver, duplicated)).rejects.toThrow(MigrationError);
  });

  it("surfaces a failing migration as a visible MigrationError and does not record it", async () => {
    await applySafetyPragmas(driver);
    const broken = [{ version: 1, name: "broken", up: ["THIS IS NOT VALID SQL"] }];
    await expect(runMigrations(driver, broken)).rejects.toThrow(MigrationError);

    const applied = await driver.select<{ version: number }>(
      "SELECT version FROM schema_migrations",
    );
    expect(applied).toHaveLength(0);
  });
});
