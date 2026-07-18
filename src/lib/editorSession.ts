/**
 * A random id generated once per application/renderer session, used only
 * to coordinate recovery-draft writes (see
 * docs/BACKUP_AND_RECOVERY.md "Editor Session Handling") — never a user
 * identity, never persisted as page content, never sent anywhere. Its only
 * job is letting the Rust-side recovery commands reject a write from a
 * session older than the one that already wrote the current draft, so a
 * stale background tab/window can't clobber a newer session's recovery
 * data.
 */
let cachedSessionId: string | null = null;

export function getEditorSessionId(): string {
  if (cachedSessionId === null) {
    cachedSessionId = crypto.randomUUID();
  }
  return cachedSessionId;
}

/** Test-only: forces a fresh session id on the next {@link getEditorSessionId} call. */
export function resetEditorSessionIdForTests(): void {
  cachedSessionId = null;
}
