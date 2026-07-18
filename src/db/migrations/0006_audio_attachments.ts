import type { Migration } from "./types";

/**
 * Phase (voice-first session): generalizes `attachments` again — same
 * SQLite table-rebuild pattern migration 0004 used to add `pdf`/
 * `generic_file` — to add `kind = 'audio'`, its MIME types, and optional
 * audio-only metadata (`duration_ms`, `audio_codec`, `sample_rate_hz`,
 * `channel_count`). See docs/AUDIO_NOTES_ARCHITECTURE.md.
 *
 * Preserved exactly for every existing row: every column migration 0004
 * already had. New rows only ever populate the new columns for
 * `kind = 'audio'`; every existing image/PDF/generic-file row gets
 * `duration_ms/audio_codec/sample_rate_hz/channel_count = NULL`.
 *
 * `duration_ms` is populated only when reliably known — for a `.wav` file,
 * computed exactly from its header; for `.m4a`/`.mp3`, left `NULL` rather
 * than approximated, since a real container/frame parse was judged out of
 * proportion for this phase (mirrors the existing `page_count` PDF
 * precedent in migration 0004's own doc comment: a value intentionally
 * left for a future phase rather than faked). `audio_codec`/
 * `sample_rate_hz`/`channel_count` are similarly best-effort: populated
 * only when the container's own header exposes them cheaply (WAV's `fmt `
 * chunk), `NULL` otherwise. UI code must treat all four as optional
 * display metadata, never as validated invariants to branch safety-critical
 * logic on.
 *
 * Also creates `audio_transcripts` — deliberately empty in this phase
 * (offline on-device transcription was investigated but requires a
 * dedicated native Speech-framework bridge outside this session's
 * verifiable scope, see docs/AUDIO_NOTES_ARCHITECTURE.md "Transcription
 * Status") but the table is added now, additively, so a future phase
 * implementing transcription needs no further migration for the storage
 * shape itself. `attachment_id` is `UNIQUE` — at most one transcript per
 * audio attachment, matching the "keep it simple" retranscription policy
 * in the architecture doc (replace-in-place, no separate revision table
 * yet).
 */
export const migration0006AudioAttachments: Migration = {
  version: 6,
  name: "audio_attachments",
  up: [
    `CREATE TABLE attachments_new (
      id TEXT PRIMARY KEY,
      page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('image', 'pdf', 'generic_file', 'audio')),
      original_name TEXT NOT NULL,
      relative_path TEXT NOT NULL,
      mime_type TEXT NOT NULL CHECK (mime_type IN (
        'image/png', 'image/jpeg', 'image/webp', 'image/gif',
        'application/pdf',
        'text/plain', 'text/markdown', 'application/json', 'text/csv', 'application/zip',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'audio/mp4', 'audio/wav'
      )),
      size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
      sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
      width INTEGER NULL CHECK (width IS NULL OR width > 0),
      height INTEGER NULL CHECK (height IS NULL OR height > 0),
      page_count INTEGER NULL CHECK (page_count IS NULL OR page_count > 0),
      duration_ms INTEGER NULL CHECK (duration_ms IS NULL OR duration_ms >= 0),
      audio_codec TEXT NULL,
      sample_rate_hz INTEGER NULL CHECK (sample_rate_hz IS NULL OR sample_rate_hz > 0),
      channel_count INTEGER NULL CHECK (channel_count IS NULL OR channel_count > 0),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      detached_at TEXT NULL,
      CHECK (
        (kind = 'image' AND width IS NOT NULL AND height IS NOT NULL)
        OR (kind != 'image' AND width IS NULL AND height IS NULL)
      ),
      CHECK (
        kind = 'audio'
        OR (duration_ms IS NULL AND audio_codec IS NULL AND sample_rate_hz IS NULL AND channel_count IS NULL)
      )
    )`,
    `INSERT INTO attachments_new
       (id, page_id, kind, original_name, relative_path, mime_type, size_bytes, sha256, width, height, page_count, duration_ms, audio_codec, sample_rate_hz, channel_count, created_at, updated_at, detached_at)
     SELECT
       id, page_id, kind, original_name, relative_path, mime_type, size_bytes, sha256, width, height, page_count, NULL, NULL, NULL, NULL, created_at, updated_at, detached_at
     FROM attachments`,
    `DROP TABLE attachments`,
    `ALTER TABLE attachments_new RENAME TO attachments`,
    `CREATE INDEX idx_attachments_page_id ON attachments(page_id)`,
    `CREATE INDEX idx_attachments_sha256 ON attachments(sha256)`,
    `CREATE INDEX idx_attachments_relative_path ON attachments(relative_path)`,
    `CREATE INDEX idx_attachments_kind ON attachments(kind)`,
    // Deliberately empty in this phase — see this migration's doc comment
    // "Transcription Status". `attachment_id` has no `ON DELETE CASCADE`
    // to `pages` directly (it cascades transitively through `attachments`,
    // which already cascades from `pages`), and is `UNIQUE` since only one
    // current transcript is kept per audio attachment.
    `CREATE TABLE audio_transcripts (
      id TEXT PRIMARY KEY,
      attachment_id TEXT NOT NULL UNIQUE REFERENCES attachments(id) ON DELETE CASCADE,
      page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
      language_code TEXT NOT NULL,
      text TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending', 'processing', 'ready', 'failed', 'cancelled')),
      source TEXT NOT NULL CHECK (source IN ('recorded_audio', 'imported_audio')),
      engine TEXT NOT NULL,
      is_user_edited INTEGER NOT NULL DEFAULT 0 CHECK (is_user_edited IN (0, 1)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      completed_at TEXT NULL
    )`,
    `CREATE INDEX idx_audio_transcripts_attachment_id ON audio_transcripts(attachment_id)`,
    `CREATE INDEX idx_audio_transcripts_page_id ON audio_transcripts(page_id)`,
  ],
};
