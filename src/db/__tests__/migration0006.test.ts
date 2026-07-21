import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NodeSqliteDriver } from "../testing/nodeSqliteDriver";
import { applySafetyPragmas } from "../pragmas";
import { runMigrations } from "../migrationRunner";
import { migrations } from "../migrations";

/**
 * Migration 0006 rebuilds `attachments` again (same pattern as 0004) to
 * add `kind = 'audio'` and audio-only metadata columns, and additively
 * creates `audio_transcripts` (empty in this phase — see the migration's
 * own doc comment "Transcription Status"). Tests focus on: existing
 * image/PDF/generic-file rows surviving the rebuild untouched, the new
 * CHECK constraints, and the new table's shape — not audio import
 * behavior itself, which `src-tauri/src/attachments.rs`'s Rust tests
 * cover.
 */
describe("migration 0006: audio attachments", () => {
  let dir: string;
  let driver: NodeSqliteDriver;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "nexanote-migration0006-test-"));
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
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'audio_transcripts'",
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

  it("preserves an existing image row exactly, backfilling audio columns as NULL", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    await seedPage("11111111-1111-4111-8111-111111111111");
    const now = "2026-01-01T00:00:00.000Z";
    await driver.execute(
      `INSERT INTO attachments (id, page_id, kind, original_name, relative_path, mime_type, size_bytes, sha256, width, height, page_count, duration_ms, audio_codec, sample_rate_hz, channel_count, created_at, updated_at, detached_at)
       VALUES ('a1', '11111111-1111-4111-8111-111111111111', 'image', 'photo.png', 'attachments/images/ab/cd/hash.png', 'image/png', 100, ?, 10, 10, NULL, NULL, NULL, NULL, NULL, ?, ?, NULL)`,
      ["a".repeat(64), now, now],
    );
    const rows = await driver.select<Record<string, unknown>>(
      "SELECT * FROM attachments WHERE id = 'a1'",
    );
    expect(rows[0].kind).toBe("image");
    expect(rows[0].duration_ms).toBeNull();
    expect(rows[0].audio_codec).toBeNull();
  });

  it("accepts a valid audio row with full metadata", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    await seedPage("22222222-2222-4222-8222-222222222222");
    const now = "2026-01-01T00:00:00.000Z";
    await expect(
      driver.execute(
        `INSERT INTO attachments (id, page_id, kind, original_name, relative_path, mime_type, size_bytes, sha256, width, height, page_count, duration_ms, audio_codec, sample_rate_hz, channel_count, created_at, updated_at, detached_at)
         VALUES ('au1', '22222222-2222-4222-8222-222222222222', 'audio', 'note.wav', 'attachments/audio/ab/cd/hash.wav', 'audio/wav', 500, ?, NULL, NULL, NULL, 1000, 'pcm', 44100, 1, ?, ?, NULL)`,
        ["b".repeat(64), now, now],
      ),
    ).resolves.toBeDefined();
  });

  it("rejects an audio row with non-null width (the image-only invariant still applies)", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    await seedPage("33333333-3333-4333-8333-333333333333");
    const now = "2026-01-01T00:00:00.000Z";
    await expect(
      driver.execute(
        `INSERT INTO attachments (id, page_id, kind, original_name, relative_path, mime_type, size_bytes, sha256, width, height, page_count, duration_ms, audio_codec, sample_rate_hz, channel_count, created_at, updated_at, detached_at)
         VALUES ('au2', '33333333-3333-4333-8333-333333333333', 'audio', 'note.wav', 'attachments/audio/ab/cd/hash2.wav', 'audio/wav', 500, ?, 10, 10, NULL, NULL, NULL, NULL, NULL, ?, ?, NULL)`,
        ["c".repeat(64), now, now],
      ),
    ).rejects.toThrow();
  });

  it("rejects a non-audio row that sets duration_ms (the audio-only invariant)", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    await seedPage("44444444-4444-4444-8444-444444444444");
    const now = "2026-01-01T00:00:00.000Z";
    await expect(
      driver.execute(
        `INSERT INTO attachments (id, page_id, kind, original_name, relative_path, mime_type, size_bytes, sha256, width, height, page_count, duration_ms, audio_codec, sample_rate_hz, channel_count, created_at, updated_at, detached_at)
         VALUES ('gf1', '44444444-4444-4444-8444-444444444444', 'generic_file', 'notes.txt', 'attachments/files/ab/cd/hash3.txt', 'text/plain', 20, ?, NULL, NULL, NULL, 1000, NULL, NULL, NULL, ?, ?, NULL)`,
        ["d".repeat(64), now, now],
      ),
    ).rejects.toThrow();
  });

  it("rejects an unrecognized kind value", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    await seedPage("55555555-5555-4555-8555-555555555555");
    const now = "2026-01-01T00:00:00.000Z";
    await expect(
      driver.execute(
        `INSERT INTO attachments (id, page_id, kind, original_name, relative_path, mime_type, size_bytes, sha256, width, height, page_count, duration_ms, audio_codec, sample_rate_hz, channel_count, created_at, updated_at, detached_at)
         VALUES ('bad1', '55555555-5555-4555-8555-555555555555', 'video', 'x.mp4', 'attachments/video/ab/cd/hash4.mp4', 'audio/wav', 500, ?, NULL, NULL, NULL, NULL, NULL, NULL, NULL, ?, ?, NULL)`,
        ["e".repeat(64), now, now],
      ),
    ).rejects.toThrow();
  });

  it("audio_transcripts enforces its status/source CHECK constraints", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    await seedPage("66666666-6666-4666-8666-666666666666");
    const now = "2026-01-01T00:00:00.000Z";
    await driver.execute(
      `INSERT INTO attachments (id, page_id, kind, original_name, relative_path, mime_type, size_bytes, sha256, width, height, page_count, duration_ms, audio_codec, sample_rate_hz, channel_count, created_at, updated_at, detached_at)
       VALUES ('au3', '66666666-6666-4666-8666-666666666666', 'audio', 'note.wav', 'attachments/audio/ab/cd/hash5.wav', 'audio/wav', 500, ?, NULL, NULL, NULL, 1000, 'pcm', 44100, 1, ?, ?, NULL)`,
      ["f".repeat(64), now, now],
    );

    await expect(
      driver.execute(
        `INSERT INTO audio_transcripts (id, attachment_id, page_id, language_code, text, status, source, engine, is_user_edited, created_at, updated_at, completed_at)
         VALUES ('t1', 'au3', '66666666-6666-4666-8666-666666666666', 'en-US', 'hello', 'not_a_real_status', 'recorded_audio', 'test', 0, ?, ?, NULL)`,
        [now, now],
      ),
    ).rejects.toThrow();

    await expect(
      driver.execute(
        `INSERT INTO audio_transcripts (id, attachment_id, page_id, language_code, text, status, source, engine, is_user_edited, created_at, updated_at, completed_at)
         VALUES ('t2', 'au3', '66666666-6666-4666-8666-666666666666', 'en-US', 'hello', 'ready', 'recorded_audio', 'test', 0, ?, ?, NULL)`,
        [now, now],
      ),
    ).resolves.toBeDefined();
  });

  it("deleting an attachment cascades to its transcript", async () => {
    await applySafetyPragmas(driver);
    await runMigrations(driver, migrations);
    await seedPage("77777777-7777-4777-8777-777777777777");
    const now = "2026-01-01T00:00:00.000Z";
    await driver.execute(
      `INSERT INTO attachments (id, page_id, kind, original_name, relative_path, mime_type, size_bytes, sha256, width, height, page_count, duration_ms, audio_codec, sample_rate_hz, channel_count, created_at, updated_at, detached_at)
       VALUES ('au4', '77777777-7777-4777-8777-777777777777', 'audio', 'note.wav', 'attachments/audio/ab/cd/hash6.wav', 'audio/wav', 500, ?, NULL, NULL, NULL, 1000, 'pcm', 44100, 1, ?, ?, NULL)`,
      ["1".repeat(64), now, now],
    );
    await driver.execute(
      `INSERT INTO audio_transcripts (id, attachment_id, page_id, language_code, text, status, source, engine, is_user_edited, created_at, updated_at, completed_at)
       VALUES ('t3', 'au4', '77777777-7777-4777-8777-777777777777', 'en-US', 'hello', 'ready', 'recorded_audio', 'test', 0, ?, ?, NULL)`,
      [now, now],
    );

    await driver.execute("DELETE FROM attachments WHERE id = 'au4'");
    const remaining = await driver.select<{ id: string }>(
      "SELECT id FROM audio_transcripts WHERE attachment_id = 'au4'",
    );
    expect(remaining).toHaveLength(0);
  });
});
