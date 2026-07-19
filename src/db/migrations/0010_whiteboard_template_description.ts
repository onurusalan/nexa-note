import type { Migration } from "./types";

/**
 * User-saved whiteboard templates (Phase 12) reuse `whiteboards.is_template`/
 * `template_category`, already reserved by migration 0007 but unused until
 * now — this migration only adds the one field they were missing: a
 * free-text description shown in the template picker/manager alongside the
 * existing `title`/`template_category`. Nullable `ADD COLUMN`, no table
 * rebuild needed — same precedent as migration 0009's
 * `thumbnail_data_url`. See docs/USER_WHITEBOARD_TEMPLATES.md.
 */
export const migration0010WhiteboardTemplateDescription: Migration = {
  version: 10,
  name: "whiteboard_template_description",
  up: [`ALTER TABLE whiteboards ADD COLUMN template_description TEXT NULL`],
};
