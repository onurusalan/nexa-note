import type { Migration } from "./types";
import { migration0001Init } from "./0001_init";
import { migration0002PageContentTouchTrigger } from "./0002_page_content_touch_trigger";
import { migration0003Attachments } from "./0003_attachments";
import { migration0004GeneralizeAttachments } from "./0004_generalize_attachments";
import { migration0005PageVersions } from "./0005_page_versions";
import { migration0006AudioAttachments } from "./0006_audio_attachments";
import { migration0007Whiteboards } from "./0007_whiteboards";
import { migration0008WhiteboardFiles } from "./0008_whiteboard_files";
import { migration0009WhiteboardThumbnails } from "./0009_whiteboard_thumbnails";
import { migration0010WhiteboardTemplateDescription } from "./0010_whiteboard_template_description";
import { migration0011SearchFts5 } from "./0011_search_fts5";

/**
 * All migrations, in the order they must be considered by the runner.
 * The runner re-sorts by `version` and rejects duplicate version numbers
 * defensively, but this array is the canonical source of truth and should
 * be kept in ascending order.
 *
 * To add a schema change: append a new `NNNN_description.ts` migration file
 * exporting a `Migration`, and add it here. Never edit an already-applied
 * migration's `up` statements after it has shipped — add a new migration
 * instead.
 */
export const migrations: readonly Migration[] = [
  migration0001Init,
  migration0002PageContentTouchTrigger,
  migration0003Attachments,
  migration0004GeneralizeAttachments,
  migration0005PageVersions,
  migration0006AudioAttachments,
  migration0007Whiteboards,
  migration0008WhiteboardFiles,
  migration0009WhiteboardThumbnails,
  migration0010WhiteboardTemplateDescription,
  migration0011SearchFts5,
];
