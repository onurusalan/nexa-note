import { InvalidAttachmentUriError } from "../domain/errors";

/**
 * Stable, filesystem-independent reference to an attachment, stored in
 * `page_contents.content_json` (an image block's `url` prop) — never a
 * resolvable local URL, path, or blob/data URI. See
 * docs/ATTACHMENT_ARCHITECTURE.md "Attachment URI Design" for the full
 * rationale: this format is stable across restarts/reinstalls/usernames,
 * trivially validated, and structurally incapable of arbitrary filesystem
 * access (it carries only a UUID — the actual on-disk path is looked up
 * through the attachment repository, never derived from the URI itself).
 */
const ATTACHMENT_URI_PREFIX = "nexanote://attachment/";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function createAttachmentUri(attachmentId: string): string {
  if (!UUID_PATTERN.test(attachmentId)) {
    throw new InvalidAttachmentUriError(attachmentId);
  }
  return `${ATTACHMENT_URI_PREFIX}${attachmentId.toLowerCase()}`;
}

/**
 * Extracts the attachment UUID from a `nexanote://attachment/<uuid>` URI,
 * or `null` if `value` isn't a well-formed attachment URI. Deliberately
 * strict — rejects anything beyond exactly `<prefix><uuid>`: extra path
 * segments, query strings, fragments, and non-UUID content are all
 * treated as malformed rather than tolerantly parsed, since this value
 * ultimately gates a filesystem lookup (see
 * `src/repositories/attachmentRepository.ts`).
 */
export function parseAttachmentUri(value: string): string | null {
  if (typeof value !== "string" || !value.startsWith(ATTACHMENT_URI_PREFIX)) return null;
  const rest = value.slice(ATTACHMENT_URI_PREFIX.length);
  if (rest.length === 0) return null;
  if (rest.includes("/") || rest.includes("?") || rest.includes("#")) return null;
  if (!UUID_PATTERN.test(rest)) return null;
  return rest.toLowerCase();
}

export function isAttachmentUri(value: unknown): value is string {
  return typeof value === "string" && parseAttachmentUri(value) !== null;
}
