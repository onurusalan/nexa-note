//! Offline audio transcription (voice-first continuation session): a thin,
//! typed Rust layer over the native Swift Speech bridge
//! (`native/SpeechBridge.swift`, compiled and linked in by `build.rs`).
//! Every recognition request requires on-device recognition — there is no
//! code path anywhere in this module, or in the Swift bridge it calls,
//! that can fall back to network recognition. See
//! docs/NATIVE_SPEECH_BRIDGE.md and docs/OFFLINE_AUDIO_TRANSCRIPTION.md.
//!
//! Live dictation is a separate, unimplemented feature — nothing in this
//! module streams partial results or stays open across multiple
//! utterances; `transcribe_file_sync` processes one already-finalized
//! audio file and returns.

use rusqlite::{params, OptionalExtension};
use serde::Serialize;
use std::collections::HashMap;
use std::ffi::{CStr, CString};
use std::os::raw::c_char;
use std::path::Path;
use std::sync::Mutex as StdMutex;
use tauri::AppHandle;

use crate::attachments::resolve_attachment_path;
use crate::db::{now_iso, DbState};

// Safety: each of these is a pure, stateless, thread-safe C function
// implemented in `native/SpeechBridge.swift` — see that file's own doc
// comments for the exact ownership/blocking contract of each.
extern "C" {
    fn speech_free_string(ptr: *mut c_char);
    fn speech_authorization_status() -> i32;
    fn speech_request_authorization() -> i32;
    fn speech_supports_on_device(locale_identifier: *const c_char) -> i32;
    fn speech_transcribe_file_sync(
        file_path: *const c_char,
        locale_identifier: *const c_char,
        operation_id: *const c_char,
    ) -> *mut c_char;
    fn speech_cancel_transcription(operation_id: *const c_char) -> i32;
}

#[derive(Serialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AuthStatus {
    NotDetermined,
    Denied,
    Restricted,
    Authorized,
}

fn decode_auth_status(code: i32) -> AuthStatus {
    match code {
        0 => AuthStatus::NotDetermined,
        2 => AuthStatus::Restricted,
        3 => AuthStatus::Authorized,
        // 1 (Denied) and any unrecognized code both fail closed as Denied
        // — never optimistically treat an unexpected value as authorized.
        _ => AuthStatus::Denied,
    }
}

/// Abstraction over the native Speech engine so the command layer's own
/// logic (attachment resolution, on-device pre-flight, DB read/write) can
/// be unit-tested with a deterministic fake — see the `tests` module —
/// without ever touching the real Speech framework or a real audio file.
/// `NativeSpeechEngine` (the production implementation, calling straight
/// into the FFI declarations above) is the only implementation used by
/// the actual `#[tauri::command]`s.
pub(crate) trait SpeechEngine: Send + Sync {
    fn authorization_status(&self) -> AuthStatus;
    fn request_authorization(&self) -> AuthStatus;
    /// `None` means "no recognizer exists for this locale at all" —
    /// distinct from `Some(false)` ("exists but is network-only").
    fn supports_on_device(&self, locale: &str) -> Option<bool>;
    /// `None` on any failure (see `SpeechBridge.swift`'s doc comment —
    /// deliberately not further subdivided at this layer; callers run
    /// `supports_on_device` first to give a specific message before ever
    /// attempting transcription). Also `None` if cancelled via `cancel`
    /// with the same `operation_id` while this call is in flight.
    fn transcribe_file(&self, path: &Path, locale: &str, operation_id: &str) -> Option<String>;
    /// Best-effort: cancels the in-flight `transcribe_file` call
    /// registered under `operation_id`, if any. `false` means there was
    /// nothing to cancel (already finished, or an unknown id) — never
    /// an error condition.
    fn cancel(&self, operation_id: &str) -> bool;
}

pub(crate) struct NativeSpeechEngine;

impl SpeechEngine for NativeSpeechEngine {
    fn authorization_status(&self) -> AuthStatus {
        decode_auth_status(unsafe { speech_authorization_status() })
    }

    fn request_authorization(&self) -> AuthStatus {
        decode_auth_status(unsafe { speech_request_authorization() })
    }

    fn supports_on_device(&self, locale: &str) -> Option<bool> {
        let c_locale = CString::new(locale).ok()?;
        match unsafe { speech_supports_on_device(c_locale.as_ptr()) } {
            1 => Some(true),
            0 => Some(false),
            _ => None,
        }
    }

    fn transcribe_file(&self, path: &Path, locale: &str, operation_id: &str) -> Option<String> {
        let c_path = CString::new(path.to_str()?).ok()?;
        let c_locale = CString::new(locale).ok()?;
        let c_operation_id = CString::new(operation_id).ok()?;
        let result_ptr = unsafe {
            speech_transcribe_file_sync(c_path.as_ptr(), c_locale.as_ptr(), c_operation_id.as_ptr())
        };
        if result_ptr.is_null() {
            return None;
        }
        // Safety: `speech_transcribe_file_sync` returns a `strdup`'d
        // string per its documented ownership contract — copy it into an
        // owned Rust `String` immediately, then free the C original
        // exactly once, on every path (including a UTF-8 validation
        // failure, which should never happen for `strdup`'d UTF-8 input
        // but is handled defensively rather than assumed).
        let text = unsafe { CStr::from_ptr(result_ptr) }
            .to_string_lossy()
            .into_owned();
        unsafe { speech_free_string(result_ptr) };
        Some(text)
    }

    fn cancel(&self, operation_id: &str) -> bool {
        let Ok(c_operation_id) = CString::new(operation_id) else {
            return false;
        };
        unsafe { speech_cancel_transcription(c_operation_id.as_ptr()) == 1 }
    }
}

/// Tracks attachment ids with a transcription currently in flight, and
/// the operation id each one is running under (so `cancel_transcription`
/// can look up which native task to cancel). **This is the fix for the
/// real, code-verifiable crash-adjacent bug found in an earlier
/// session**: `transcribe_audio_attachment_with` previously held
/// `DbState`'s single shared SQLite `Mutex` for its *entire* duration —
/// including the interactive (potentially unbounded, prior to that
/// session's fix) permission-dialog wait and up to 300s of on-device
/// recognition. Since every other DB-touching command in the app
/// (autosave, page loads, backups, ...) shares that same mutex, a user
/// who did anything else in the app during that window would have
/// every such action hang until transcription finished — a real app
/// freeze a user would very plausibly describe as "the app crashed" or
/// force-quit, even though no memory-safety fault occurred. Fixed by
/// never holding the DB lock across the native call (see
/// `transcribe_audio_attachment_with` below) and using this separate,
/// lightweight, per-attachment guard instead — so at most one
/// transcription runs per attachment at a time, without blocking
/// unrelated DB work. See docs/TRANSCRIPTION_CRASH_ANALYSIS.md.
#[derive(Debug, Clone)]
struct InFlightEntry {
    operation_id: String,
    /// Set by `cancel_transcription` once it successfully asks the
    /// native task to cancel — lets `transcribe_audio_attachment_with`
    /// distinguish "the user cancelled this" from an ordinary
    /// recognition failure when `transcribe_file` returns `None`, so the
    /// UI can show an accurate "Cancelled" state rather than "Failed".
    cancel_requested: bool,
}

#[derive(Default)]
pub struct SpeechState(StdMutex<HashMap<String, InFlightEntry>>);

#[derive(Debug)]
struct InFlightGuard<'a> {
    map: &'a StdMutex<HashMap<String, InFlightEntry>>,
    attachment_id: String,
}
impl<'a> InFlightGuard<'a> {
    /// Registers `attachment_id` as in-flight under a freshly generated
    /// operation id, returning both the guard (which removes the entry
    /// on drop, on every exit path — success, error, or panic) and the
    /// operation id to pass to the native call.
    fn acquire(
        map: &'a StdMutex<HashMap<String, InFlightEntry>>,
        attachment_id: &str,
    ) -> Result<(Self, String), String> {
        let mut guard = map.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        if guard.contains_key(attachment_id) {
            return Err("transcription_already_in_progress".to_string());
        }
        let operation_id = uuid::Uuid::new_v4().to_string();
        guard.insert(
            attachment_id.to_string(),
            InFlightEntry {
                operation_id: operation_id.clone(),
                cancel_requested: false,
            },
        );
        drop(guard);
        Ok((
            InFlightGuard {
                map,
                attachment_id: attachment_id.to_string(),
            },
            operation_id,
        ))
    }

    /// Whether `cancel_transcription` was called for this attachment
    /// before this guard dropped.
    fn was_cancel_requested(&self) -> bool {
        self.map
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .get(&self.attachment_id)
            .map(|entry| entry.cancel_requested)
            .unwrap_or(false)
    }
}
impl Drop for InFlightGuard<'_> {
    fn drop(&mut self) {
        let mut guard = self
            .map
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        guard.remove(&self.attachment_id);
    }
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SpeechSupportDto {
    pub language_code: String,
    pub supported: bool,
    pub auth_status: AuthStatus,
}

/// Pre-flight check: does this Mac's recognizer for `language_code`
/// support on-device recognition, and what's the current authorization
/// state? The frontend calls this before ever showing a "Transcribe"
/// action as enabled — see docs/OFFLINE_AUDIO_TRANSCRIPTION.md
/// "Transcription Entry Points".
#[tauri::command]
pub fn check_speech_support(language_code: String) -> Result<SpeechSupportDto, String> {
    check_speech_support_with(&NativeSpeechEngine, language_code)
}

fn check_speech_support_with(
    engine: &dyn SpeechEngine,
    language_code: String,
) -> Result<SpeechSupportDto, String> {
    let supported = engine.supports_on_device(&language_code).unwrap_or(false);
    Ok(SpeechSupportDto {
        language_code,
        supported,
        auth_status: engine.authorization_status(),
    })
}

/// Requests Speech authorization if not already determined. Blocks on a
/// native semaphore while the OS shows its permission dialog — Tauri's
/// own command dispatch already runs synchronous commands off the main
/// thread (the same pattern `backup::create_backup` already relies on),
/// so this does not freeze the UI.
#[tauri::command]
pub fn request_speech_authorization() -> Result<AuthStatus, String> {
    Ok(NativeSpeechEngine.request_authorization())
}

#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptDto {
    pub id: String,
    pub attachment_id: String,
    pub page_id: String,
    pub language_code: String,
    pub text: String,
    pub status: String,
    pub source: String,
    pub engine: String,
    pub is_user_edited: bool,
    pub created_at: String,
    pub updated_at: String,
    pub completed_at: Option<String>,
}

fn row_to_transcript_dto(row: &rusqlite::Row) -> rusqlite::Result<TranscriptDto> {
    Ok(TranscriptDto {
        id: row.get("id")?,
        attachment_id: row.get("attachment_id")?,
        page_id: row.get("page_id")?,
        language_code: row.get("language_code")?,
        text: row.get("text")?,
        status: row.get("status")?,
        source: row.get("source")?,
        engine: row.get("engine")?,
        is_user_edited: row.get::<_, i64>("is_user_edited")? != 0,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
        completed_at: row.get("completed_at")?,
    })
}

const ENGINE_NAME: &str = "apple_speech_on_device";

/// Transcribes an already-imported audio attachment. `attachment_id` is
/// resolved server-side (never a caller-supplied path — same pattern as
/// `reveal_attachment_in_finder`); the attachment row's own `kind` must
/// be `'audio'`. Overwrites any existing transcript for this attachment
/// **unless** it has `is_user_edited = 1`, in which case this returns
/// `transcript_user_edited_conflict` and does nothing — see
/// docs/OFFLINE_AUDIO_TRANSCRIPTION.md "Retranscription Protection" for
/// why a silent overwrite of edited text was rejected as a design.
#[tauri::command]
pub fn transcribe_audio_attachment(
    app: AppHandle,
    db_state: tauri::State<DbState>,
    speech_state: tauri::State<SpeechState>,
    attachment_id: String,
    language_code: String,
) -> Result<TranscriptDto, String> {
    transcribe_audio_attachment_with(
        &NativeSpeechEngine,
        &app,
        &db_state,
        &speech_state,
        attachment_id,
        language_code,
    )
}

#[derive(Debug)]
struct AttachmentAudioRow {
    page_id: String,
    kind: String,
}

fn fetch_attachment_audio_row(
    conn: &rusqlite::Connection,
    attachment_id: &str,
) -> Result<Option<AttachmentAudioRow>, String> {
    conn.query_row(
        "SELECT page_id, kind FROM attachments WHERE id = ?1",
        params![attachment_id],
        |row| {
            Ok(AttachmentAudioRow {
                page_id: row.get(0)?,
                kind: row.get(1)?,
            })
        },
    )
    .optional()
    .map_err(|_| "database_query_failure".to_string())
}

/// Everything up through the pre-flight checks and the DB read/write is
/// pure DB logic with no `AppHandle` dependency — split out from
/// `transcribe_audio_attachment_with` so it's unit-testable against a
/// plain in-memory `rusqlite::Connection` (see the `tests` module below)
/// without needing a real Tauri app context. Only the file path
/// resolution and the actual native call happen outside this function.
fn preflight_and_check_conflict(
    conn: &rusqlite::Connection,
    attachment_id: &str,
) -> Result<AttachmentAudioRow, String> {
    let attachment = fetch_attachment_audio_row(conn, attachment_id)?
        .ok_or_else(|| "attachment_not_found".to_string())?;
    if attachment.kind != "audio" {
        return Err("attachment_not_audio".to_string());
    }

    let existing_is_edited: Option<i64> = conn
        .query_row(
            "SELECT is_user_edited FROM audio_transcripts WHERE attachment_id = ?1",
            params![attachment_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|_| "database_query_failure".to_string())?;
    if existing_is_edited == Some(1) {
        return Err("transcript_user_edited_conflict".to_string());
    }

    Ok(attachment)
}

fn check_authorization(engine: &dyn SpeechEngine, language_code: &str) -> Result<(), String> {
    if engine.supports_on_device(language_code) != Some(true) {
        return Err("offline_recognition_unavailable".to_string());
    }
    match engine.authorization_status() {
        AuthStatus::Authorized => Ok(()),
        AuthStatus::NotDetermined => {
            if engine.request_authorization() != AuthStatus::Authorized {
                Err("speech_permission_denied".to_string())
            } else {
                Ok(())
            }
        }
        AuthStatus::Denied | AuthStatus::Restricted => Err("speech_permission_denied".to_string()),
    }
}

/// Upserts a finished transcription result and returns the stored row.
/// Also DB-only/`AppHandle`-free, for the same testability reason as
/// `preflight_and_check_conflict`.
fn upsert_transcript(
    conn: &rusqlite::Connection,
    attachment: &AttachmentAudioRow,
    attachment_id: &str,
    language_code: &str,
    text: &str,
) -> Result<TranscriptDto, String> {
    let now = now_iso();
    let source = "imported_audio"; // see docs/OFFLINE_AUDIO_TRANSCRIPTION.md "Source Field" for why recorded vs. imported isn't distinguished at this layer
    let existing_id: Option<String> = conn
        .query_row(
            "SELECT id FROM audio_transcripts WHERE attachment_id = ?1",
            params![attachment_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|_| "database_query_failure".to_string())?;

    let id = match existing_id {
        Some(id) => {
            conn.execute(
                "UPDATE audio_transcripts SET language_code = ?1, text = ?2, status = 'ready', engine = ?3, is_user_edited = 0, updated_at = ?4, completed_at = ?4 WHERE id = ?5",
                params![language_code, text, ENGINE_NAME, now, id],
            )
            .map_err(|_| "database_write_failure".to_string())?;
            id
        }
        None => {
            let id = uuid::Uuid::new_v4().to_string();
            conn.execute(
                "INSERT INTO audio_transcripts (id, attachment_id, page_id, language_code, text, status, source, engine, is_user_edited, created_at, updated_at, completed_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, 'ready', ?6, ?7, 0, ?8, ?8, ?8)",
                params![id, attachment_id, attachment.page_id, language_code, text, source, ENGINE_NAME, now],
            )
            .map_err(|_| "database_write_failure".to_string())?;
            id
        }
    };

    conn.query_row(
        "SELECT * FROM audio_transcripts WHERE id = ?1",
        params![id],
        row_to_transcript_dto,
    )
    .map_err(|_| "database_query_failure".to_string())
}

fn transcribe_audio_attachment_with(
    engine: &dyn SpeechEngine,
    app: &AppHandle,
    db_state: &tauri::State<DbState>,
    speech_state: &tauri::State<SpeechState>,
    attachment_id: String,
    language_code: String,
) -> Result<TranscriptDto, String> {
    // Prevents two concurrent transcriptions of the same attachment (the
    // UI already disables the action while `processing`, but this is a
    // real server-side invariant, not just a UI nicety — see
    // `SpeechState`'s doc comment). `operation_id` is handed to the
    // native call so a later `cancel_transcription` (from a different
    // Rust thread) can cancel this exact task.
    let (in_flight, operation_id) = InFlightGuard::acquire(&speech_state.0, &attachment_id)?;

    // Phase 1: pre-flight + conflict check. The DB lock is held only for
    // this brief read, then dropped before anything that can block for a
    // long or unbounded time.
    let attachment = {
        let conn = db_state
            .0
            .lock()
            .map_err(|_| "database_lock_failure".to_string())?;
        preflight_and_check_conflict(&conn, &attachment_id)?
    };

    // Phase 2: authorization (may show an interactive permission dialog)
    // and the actual native on-device recognition (bounded, but still up
    // to several minutes for long recordings) — deliberately run with NO
    // database lock held. `DbState`'s connection is shared by every other
    // DB-touching command in the app (autosave, page loads, backups,
    // ...); holding it here previously froze the rest of the app for this
    // entire window — see `SpeechState`'s doc comment and
    // docs/TRANSCRIPTION_CRASH_ANALYSIS.md.
    check_authorization(engine, &language_code)?;
    let path = resolve_attachment_path(app, &attachment_id)?;
    let text = match engine.transcribe_file(&path, &language_code, &operation_id) {
        Some(text) => text,
        None if in_flight.was_cancel_requested() => {
            return Err("transcription_cancelled".to_string())
        }
        None => return Err("transcription_failed".to_string()),
    };

    // Phase 3: re-acquire the lock only for the final write, and
    // re-validate the conflict condition — the transcript could have been
    // edited by the user (or deleted, or the attachment replaced) while
    // this transcription was running in the window above. Never trust
    // the `attachment`/conflict state read in Phase 1 as still current.
    let conn = db_state
        .0
        .lock()
        .map_err(|_| "database_lock_failure".to_string())?;
    preflight_and_check_conflict(&conn, &attachment_id)?;
    upsert_transcript(&conn, &attachment, &attachment_id, &language_code, &text)
}

/// Cancels an in-flight transcription for `attachment_id`, if one is
/// running. A no-op (not an error) if nothing is in flight — the UI
/// only ever shows a Cancel button while `processing`, but a request
/// racing the operation's own natural completion is a normal, harmless
/// outcome, not a failure worth surfacing.
#[tauri::command]
pub fn cancel_transcription(
    speech_state: tauri::State<SpeechState>,
    attachment_id: String,
) -> Result<(), String> {
    cancel_transcription_with(&NativeSpeechEngine, speech_state.inner(), attachment_id)
}

/// Takes a plain `&SpeechState` (not `&tauri::State<SpeechState>`) so
/// this is unit-testable without a real Tauri app context — same
/// reasoning as `preflight_and_check_conflict`.
fn cancel_transcription_with(
    engine: &dyn SpeechEngine,
    speech_state: &SpeechState,
    attachment_id: String,
) -> Result<(), String> {
    let mut guard = speech_state
        .0
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let Some(entry) = guard.get_mut(&attachment_id) else {
        return Ok(()); // nothing in flight — harmless no-op
    };
    entry.cancel_requested = true;
    let operation_id = entry.operation_id.clone();
    drop(guard);
    engine.cancel(&operation_id);
    Ok(())
}

#[tauri::command]
pub fn get_transcript_for_attachment(
    db_state: tauri::State<DbState>,
    attachment_id: String,
) -> Result<Option<TranscriptDto>, String> {
    let conn = db_state
        .0
        .lock()
        .map_err(|_| "database_lock_failure".to_string())?;
    conn.query_row(
        "SELECT * FROM audio_transcripts WHERE attachment_id = ?1",
        params![attachment_id],
        row_to_transcript_dto,
    )
    .optional()
    .map_err(|_| "database_query_failure".to_string())
}

/// Marks a transcript as user-edited — once set, `transcribe_audio_attachment`
/// refuses to silently overwrite it (see that command's doc comment).
#[tauri::command]
pub fn update_transcript_text(
    db_state: tauri::State<DbState>,
    transcript_id: String,
    text: String,
) -> Result<TranscriptDto, String> {
    let conn = db_state
        .0
        .lock()
        .map_err(|_| "database_lock_failure".to_string())?;
    let now = now_iso();
    let updated = conn
        .execute(
            "UPDATE audio_transcripts SET text = ?1, is_user_edited = 1, updated_at = ?2 WHERE id = ?3",
            params![text, now, transcript_id],
        )
        .map_err(|_| "database_write_failure".to_string())?;
    if updated == 0 {
        return Err("transcript_not_found".to_string());
    }
    conn.query_row(
        "SELECT * FROM audio_transcripts WHERE id = ?1",
        params![transcript_id],
        row_to_transcript_dto,
    )
    .map_err(|_| "database_query_failure".to_string())
}

#[tauri::command]
pub fn delete_transcript(
    db_state: tauri::State<DbState>,
    transcript_id: String,
) -> Result<(), String> {
    let conn = db_state
        .0
        .lock()
        .map_err(|_| "database_lock_failure".to_string())?;
    conn.execute(
        "DELETE FROM audio_transcripts WHERE id = ?1",
        params![transcript_id],
    )
    .map_err(|_| "database_write_failure".to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex as StdMutex;

    /// A fully deterministic fake `SpeechEngine` — no real Speech
    /// framework call ever happens in these tests. Configurable per test
    /// via the constructor fields.
    struct FakeSpeechEngine {
        on_device: Option<bool>,
        auth: StdMutex<AuthStatus>,
        transcript: Option<String>,
        #[allow(dead_code)]
        cancelled_operation_ids: StdMutex<Vec<String>>,
    }
    impl Default for FakeSpeechEngine {
        fn default() -> Self {
            FakeSpeechEngine {
                on_device: Some(true),
                auth: StdMutex::new(AuthStatus::Authorized),
                transcript: Some("hello".to_string()),
                cancelled_operation_ids: StdMutex::new(Vec::new()),
            }
        }
    }
    impl SpeechEngine for FakeSpeechEngine {
        fn authorization_status(&self) -> AuthStatus {
            *self.auth.lock().unwrap()
        }
        fn request_authorization(&self) -> AuthStatus {
            *self.auth.lock().unwrap() = AuthStatus::Authorized;
            AuthStatus::Authorized
        }
        fn supports_on_device(&self, _locale: &str) -> Option<bool> {
            self.on_device
        }
        fn transcribe_file(
            &self,
            _path: &Path,
            _locale: &str,
            _operation_id: &str,
        ) -> Option<String> {
            self.transcript.clone()
        }
        fn cancel(&self, operation_id: &str) -> bool {
            self.cancelled_operation_ids
                .lock()
                .unwrap()
                .push(operation_id.to_string());
            true
        }
    }

    #[test]
    fn reports_unsupported_when_locale_has_no_on_device_recognizer() {
        let engine = FakeSpeechEngine {
            on_device: Some(false),
            auth: StdMutex::new(AuthStatus::Authorized),
            transcript: None,
            cancelled_operation_ids: StdMutex::new(Vec::new()),
        };
        let result = check_speech_support_with(&engine, "xx-XX".to_string()).unwrap();
        assert!(!result.supported);
    }

    #[test]
    fn reports_unsupported_when_no_recognizer_exists_for_the_locale_at_all() {
        let engine = FakeSpeechEngine {
            on_device: None,
            auth: StdMutex::new(AuthStatus::NotDetermined),
            transcript: None,
            cancelled_operation_ids: StdMutex::new(Vec::new()),
        };
        let result = check_speech_support_with(&engine, "zz-ZZ".to_string()).unwrap();
        assert!(!result.supported);
    }

    #[test]
    fn reports_supported_for_a_real_on_device_locale() {
        let engine = FakeSpeechEngine {
            on_device: Some(true),
            auth: StdMutex::new(AuthStatus::Authorized),
            transcript: None,
            cancelled_operation_ids: StdMutex::new(Vec::new()),
        };
        let result = check_speech_support_with(&engine, "en-US".to_string()).unwrap();
        assert!(result.supported);
        assert_eq!(result.auth_status, AuthStatus::Authorized);
    }

    #[test]
    fn decode_auth_status_fails_closed_on_an_unrecognized_code() {
        assert_eq!(decode_auth_status(99), AuthStatus::Denied);
        assert_eq!(decode_auth_status(-1), AuthStatus::Denied);
    }

    #[test]
    fn decode_auth_status_maps_every_known_code() {
        assert_eq!(decode_auth_status(0), AuthStatus::NotDetermined);
        assert_eq!(decode_auth_status(1), AuthStatus::Denied);
        assert_eq!(decode_auth_status(2), AuthStatus::Restricted);
        assert_eq!(decode_auth_status(3), AuthStatus::Authorized);
    }

    /// A minimal in-memory schema (not the full migration) — just enough
    /// of `attachments`/`audio_transcripts` for the DB-only functions
    /// under test here. `preflight_and_check_conflict`/`upsert_transcript`
    /// deliberately don't take an `AppHandle`, so they can be exercised
    /// against a plain `rusqlite::Connection` without a real Tauri app.
    fn test_conn() -> rusqlite::Connection {
        let conn = rusqlite::Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE attachments (id TEXT PRIMARY KEY, page_id TEXT NOT NULL, kind TEXT NOT NULL);
             CREATE TABLE audio_transcripts (
               id TEXT PRIMARY KEY,
               attachment_id TEXT NOT NULL UNIQUE,
               page_id TEXT NOT NULL,
               language_code TEXT NOT NULL,
               text TEXT NOT NULL,
               status TEXT NOT NULL,
               source TEXT NOT NULL,
               engine TEXT NOT NULL,
               is_user_edited INTEGER NOT NULL DEFAULT 0,
               created_at TEXT NOT NULL,
               updated_at TEXT NOT NULL,
               completed_at TEXT NULL
             );",
        )
        .unwrap();
        conn
    }

    #[test]
    fn preflight_reports_attachment_not_found_for_an_unknown_id() {
        let conn = test_conn();
        let result = preflight_and_check_conflict(&conn, "missing-id");
        assert_eq!(result.unwrap_err(), "attachment_not_found");
    }

    #[test]
    fn preflight_reports_attachment_not_audio_for_a_non_audio_kind() {
        let conn = test_conn();
        conn.execute(
            "INSERT INTO attachments (id, page_id, kind) VALUES ('a1', 'p1', 'image')",
            [],
        )
        .unwrap();
        let result = preflight_and_check_conflict(&conn, "a1");
        assert_eq!(result.unwrap_err(), "attachment_not_audio");
    }

    #[test]
    fn preflight_reports_conflict_when_an_existing_transcript_was_user_edited() {
        let conn = test_conn();
        conn.execute(
            "INSERT INTO attachments (id, page_id, kind) VALUES ('a1', 'p1', 'audio')",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO audio_transcripts (id, attachment_id, page_id, language_code, text, status, source, engine, is_user_edited, created_at, updated_at, completed_at)
             VALUES ('t1', 'a1', 'p1', 'en-US', 'edited text', 'ready', 'imported_audio', 'apple_speech_on_device', 1, 'now', 'now', 'now')",
            [],
        )
        .unwrap();
        let result = preflight_and_check_conflict(&conn, "a1");
        assert_eq!(result.unwrap_err(), "transcript_user_edited_conflict");
    }

    #[test]
    fn preflight_allows_retranscription_when_the_existing_transcript_was_not_edited() {
        let conn = test_conn();
        conn.execute(
            "INSERT INTO attachments (id, page_id, kind) VALUES ('a1', 'p1', 'audio')",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO audio_transcripts (id, attachment_id, page_id, language_code, text, status, source, engine, is_user_edited, created_at, updated_at, completed_at)
             VALUES ('t1', 'a1', 'p1', 'en-US', 'machine text', 'ready', 'imported_audio', 'apple_speech_on_device', 0, 'now', 'now', 'now')",
            [],
        )
        .unwrap();
        let attachment = preflight_and_check_conflict(&conn, "a1").unwrap();
        assert_eq!(attachment.page_id, "p1");
    }

    #[test]
    fn check_authorization_rejects_a_locale_with_no_on_device_recognizer() {
        let engine = FakeSpeechEngine {
            on_device: Some(false),
            auth: StdMutex::new(AuthStatus::Authorized),
            transcript: None,
            cancelled_operation_ids: StdMutex::new(Vec::new()),
        };
        assert_eq!(
            check_authorization(&engine, "xx-XX").unwrap_err(),
            "offline_recognition_unavailable"
        );
    }

    #[test]
    fn check_authorization_prompts_when_not_yet_determined_and_succeeds_if_granted() {
        let engine = FakeSpeechEngine {
            on_device: Some(true),
            auth: StdMutex::new(AuthStatus::NotDetermined),
            transcript: None,
            cancelled_operation_ids: StdMutex::new(Vec::new()),
        };
        assert!(check_authorization(&engine, "en-US").is_ok());
        assert_eq!(engine.authorization_status(), AuthStatus::Authorized);
    }

    #[test]
    fn check_authorization_rejects_when_denied() {
        let engine = FakeSpeechEngine {
            on_device: Some(true),
            auth: StdMutex::new(AuthStatus::Denied),
            transcript: None,
            cancelled_operation_ids: StdMutex::new(Vec::new()),
        };
        assert_eq!(
            check_authorization(&engine, "en-US").unwrap_err(),
            "speech_permission_denied"
        );
    }

    #[test]
    fn upsert_transcript_inserts_a_new_row_and_then_updates_it_in_place() {
        let conn = test_conn();
        conn.execute(
            "INSERT INTO attachments (id, page_id, kind) VALUES ('a1', 'p1', 'audio')",
            [],
        )
        .unwrap();
        let attachment = AttachmentAudioRow {
            page_id: "p1".to_string(),
            kind: "audio".to_string(),
        };

        let first = upsert_transcript(&conn, &attachment, "a1", "en-US", "hello world").unwrap();
        assert_eq!(first.text, "hello world");
        assert!(!first.is_user_edited);

        let second =
            upsert_transcript(&conn, &attachment, "a1", "en-US", "hello world again").unwrap();
        assert_eq!(
            second.id, first.id,
            "retranscribing the same attachment must update, not duplicate, the row"
        );
        assert_eq!(second.text, "hello world again");

        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM audio_transcripts", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 1);
    }

    #[test]
    fn in_flight_guard_rejects_a_second_acquire_for_the_same_attachment() {
        let state = SpeechState::default();
        let first = InFlightGuard::acquire(&state.0, "a1").unwrap();
        let second = InFlightGuard::acquire(&state.0, "a1");
        assert_eq!(
            second.unwrap_err(),
            "transcription_already_in_progress",
            "a second transcription request for the same attachment while one is running must be rejected, not silently allowed to race the first"
        );
        drop(first);
        // Released after the first guard drops — proves this is a
        // per-attachment lock, not a permanently stuck flag.
        assert!(InFlightGuard::acquire(&state.0, "a1").is_ok());
    }

    #[test]
    fn in_flight_guard_allows_different_attachments_to_transcribe_concurrently() {
        let state = SpeechState::default();
        let _a = InFlightGuard::acquire(&state.0, "a1").unwrap();
        let b = InFlightGuard::acquire(&state.0, "a2");
        assert!(
            b.is_ok(),
            "the in-flight guard must be scoped per attachment id, not a single global lock \
             (unlike BackupState's single-operation lock — different attachments are unrelated work)"
        );
    }

    #[test]
    fn cancel_transcription_with_marks_the_entry_and_calls_engine_cancel() {
        let state = SpeechState::default();
        let (guard, operation_id) = InFlightGuard::acquire(&state.0, "a1").unwrap();
        let engine = FakeSpeechEngine::default();

        assert!(!guard.was_cancel_requested());
        cancel_transcription_with(&engine, &state, "a1".to_string()).unwrap();

        assert!(
            guard.was_cancel_requested(),
            "cancel_transcription_with must mark the in-flight entry as cancelled so \
             transcribe_audio_attachment_with can distinguish Cancelled from Failed"
        );
        assert_eq!(
            engine.cancelled_operation_ids.lock().unwrap().as_slice(),
            &[operation_id],
            "must call the engine's real cancel() with the exact operation id the native task was registered under"
        );
    }

    #[test]
    fn cancel_transcription_with_is_a_harmless_noop_when_nothing_is_in_flight() {
        let state = SpeechState::default();
        let engine = FakeSpeechEngine::default();
        let result = cancel_transcription_with(&engine, &state, "unknown-attachment".to_string());
        assert!(result.is_ok());
        assert!(
            engine.cancelled_operation_ids.lock().unwrap().is_empty(),
            "must not call engine.cancel() when there was nothing to cancel"
        );
    }

    #[test]
    fn was_cancel_requested_is_false_until_a_cancel_is_recorded() {
        let state = SpeechState::default();
        let (guard, _operation_id) = InFlightGuard::acquire(&state.0, "a1").unwrap();
        assert!(!guard.was_cancel_requested());
    }

    #[test]
    fn preflight_reports_conflict_when_the_transcript_was_edited_after_transcription_started() {
        // Simulates the real race this session's restructuring fixes:
        // `transcribe_audio_attachment_with` no longer holds the DB lock
        // during the (long/unbounded) native call, so between its Phase 1
        // pre-flight read and its Phase 3 final write, a user could have
        // edited the transcript via `update_transcript_text`. Phase 3 must
        // re-run `preflight_and_check_conflict` and catch this — verified
        // here directly against the DB rather than trusting the
        // Phase-1-era `attachment` value.
        let conn = test_conn();
        conn.execute(
            "INSERT INTO attachments (id, page_id, kind) VALUES ('a1', 'p1', 'audio')",
            [],
        )
        .unwrap();

        // Phase 1: no existing transcript yet — pre-flight succeeds.
        let attachment = preflight_and_check_conflict(&conn, "a1").unwrap();

        // ...simulated concurrent user edit landing while "transcription"
        // (nothing, in this test — just simulating the time window) is
        // in progress: a transcript now exists and is marked edited.
        conn.execute(
            "INSERT INTO audio_transcripts (id, attachment_id, page_id, language_code, text, status, source, engine, is_user_edited, created_at, updated_at, completed_at)
             VALUES ('t1', 'a1', 'p1', 'en-US', 'user edited this mid-flight', 'ready', 'imported_audio', 'apple_speech_on_device', 1, 'now', 'now', 'now')",
            [],
        )
        .unwrap();

        // Phase 3: re-checking before the final write must now reject —
        // upsert_transcript must never be reached with stale Phase-1 state.
        let result = preflight_and_check_conflict(&conn, "a1");
        assert_eq!(result.unwrap_err(), "transcript_user_edited_conflict");
        let _ = attachment; // Phase-1 value deliberately not reused for the write in this scenario.
    }
}
