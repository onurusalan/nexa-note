//! Local attachment storage: images (Phase 2C1), PDFs and generic files
//! (Phase B). All actual filesystem I/O for attachments happens here, in
//! Rust, instead of through any `fs:*`/`dialog:*` capability granted to the
//! frontend — the frontend has zero filesystem permission scope for
//! attachments. Every import source (BlockNote's own upload panel, drag-
//! and-drop, clipboard paste) delivers a browser `File`/`Blob`; the
//! frontend reads its bytes with the standard `File.arrayBuffer()` Web API
//! and hands them to `import_attachment_from_bytes` below, which is a
//! plain Rust function (not gated by the ACL permission system the way
//! JS-invoked plugin calls are) doing the validate/hash/store work with
//! the same trust level as the rest of the application. See
//! docs/ATTACHMENT_ARCHITECTURE.md "Filesystem Access Model" and
//! docs/PDF_ARCHITECTURE.md for the full rationale.

use image::GenericImageView;
use rusqlite::{params, OptionalExtension};
use serde::Serialize;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

use crate::db::DbState;

/// 25 MB — see docs/ATTACHMENT_ARCHITECTURE.md "Size and Dimension Limits".
const MAX_IMAGE_SIZE_BYTES: u64 = 25 * 1024 * 1024;
const MAX_DIMENSION: u32 = 20_000;
/// A generous but bounded cap independent of width/height limits alone,
/// so a pathological e.g. 20000x20000 1-bit-deep image can't slip through
/// on dimensions while still being enormous in decoded memory.
const MAX_TOTAL_PIXELS: u64 = 100_000_000;
/// 150 MB — see docs/PDF_ARCHITECTURE.md "Size Limits".
const MAX_PDF_SIZE_BYTES: u64 = 150 * 1024 * 1024;
/// 100 MB — see docs/PDF_ARCHITECTURE.md "Size Limits".
const MAX_GENERIC_FILE_SIZE_BYTES: u64 = 100 * 1024 * 1024;
/// 500 MB — see docs/AUDIO_NOTES_ARCHITECTURE.md "Recording and Import Limits".
const MAX_AUDIO_SIZE_BYTES: u64 = 500 * 1024 * 1024;

#[derive(Serialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AttachmentKind {
    Image,
    Pdf,
    GenericFile,
    Audio,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentImportResult {
    pub kind: AttachmentKind,
    pub relative_path: String,
    pub mime_type: String,
    pub size_bytes: u64,
    pub sha256: String,
    /// Populated only for `kind: "image"`; `null` for every other kind.
    pub width: Option<u32>,
    /// Populated only for `kind: "image"`; `null` for every other kind.
    pub height: Option<u32>,
    /// Populated only for `kind: "audio"`, and even then only when reliably
    /// known (exact for WAV via its header, `null` for M4A — see
    /// `store_audio`'s doc comment).
    pub duration_ms: Option<u64>,
    pub audio_codec: Option<String>,
    pub sample_rate_hz: Option<u32>,
    pub channel_count: Option<u32>,
    pub original_name: Option<String>,
}

fn hex_encode(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{:02x}", b)).collect()
}

pub(crate) fn app_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map_err(|_| "attachment_permission_failure".to_string())
}

fn attachments_root(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app_data_dir(app)?.join("attachments"))
}

pub(crate) fn sha256_hex(bytes: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hex_encode(&hasher.finalize())
}

/// Writes `bytes` to a random staging file under `<root>/staging`, then
/// atomically finalizes it into `<kind_dir>/<hash[0:2]>/<hash[2:4]>/<hash>.<ext>`
/// — shared by every attachment kind (Phase 2C1 originally had this inlined
/// for images only; Phase B factors it out so PDFs and generic files reuse
/// the identical staging-then-finalize/dedup guarantees). Identical bytes
/// always resolve to the identical final path, so a second import of the
/// same content reuses the file on disk instead of duplicating it; the
/// staging copy is discarded in that case. Returns the path relative to
/// `root`'s parent (i.e. starting with `attachments/...`).
fn finalize_into(
    root: &Path,
    kind_dir_name: &str,
    hash_hex: &str,
    ext: &str,
    bytes: &[u8],
) -> Result<String, String> {
    let staging = root.join("staging");
    fs::create_dir_all(&staging).map_err(|_| "attachment_write_failure".to_string())?;

    let staging_path = staging.join(format!("{}.tmp", uuid::Uuid::new_v4()));
    {
        let mut file =
            fs::File::create(&staging_path).map_err(|_| "attachment_write_failure".to_string())?;
        if let Err(_err) = file.write_all(bytes) {
            let _ = fs::remove_file(&staging_path);
            return Err("attachment_write_failure".to_string());
        }
        let _ = file.sync_all();
    }

    let prefix1 = &hash_hex[0..2];
    let prefix2 = &hash_hex[2..4];
    let final_dir = root.join(kind_dir_name).join(prefix1).join(prefix2);
    if fs::create_dir_all(&final_dir).is_err() {
        let _ = fs::remove_file(&staging_path);
        return Err("attachment_write_failure".to_string());
    }
    let final_path = final_dir.join(format!("{}.{}", hash_hex, ext));

    if final_path.exists() {
        // Deduplication: identical bytes are already stored under this
        // hash. Discard the redundant staging copy rather than overwrite.
        let _ = fs::remove_file(&staging_path);
    } else if fs::rename(&staging_path, &final_path).is_err() {
        let _ = fs::remove_file(&staging_path);
        return Err("attachment_write_failure".to_string());
    }

    Ok(format!(
        "attachments/{}/{}/{}/{}.{}",
        kind_dir_name, prefix1, prefix2, hash_hex, ext
    ))
}

/// Validates real file content (not extension, not any caller-supplied
/// MIME) via `image`'s format sniff + full decode, computes the SHA-256 of
/// the exact bytes, and writes them into the hash-sharded attachment tree.
fn store_image(
    root: &Path,
    bytes: &[u8],
    original_name: Option<String>,
) -> Result<AttachmentImportResult, String> {
    if bytes.len() as u64 > MAX_IMAGE_SIZE_BYTES {
        return Err("image_too_large".to_string());
    }

    let format = image::guess_format(bytes).map_err(|_| "unsupported_image_type".to_string())?;
    let (mime_type, ext) = match format {
        image::ImageFormat::Png => ("image/png", "png"),
        image::ImageFormat::Jpeg => ("image/jpeg", "jpg"),
        image::ImageFormat::Gif => ("image/gif", "gif"),
        image::ImageFormat::WebP => ("image/webp", "webp"),
        _ => return Err("unsupported_image_type".to_string()),
    };

    // A full decode (not just a magic-number sniff) confirms the bytes are
    // a genuinely valid, renderable image and yields real dimensions.
    let decoded = image::load_from_memory_with_format(bytes, format)
        .map_err(|_| "invalid_image".to_string())?;
    let (width, height) = decoded.dimensions();
    if width == 0 || height == 0 || width > MAX_DIMENSION || height > MAX_DIMENSION {
        return Err("invalid_image".to_string());
    }
    if (width as u64) * (height as u64) > MAX_TOTAL_PIXELS {
        return Err("invalid_image".to_string());
    }

    let hash_hex = sha256_hex(bytes);
    let relative_path = finalize_into(root, "images", &hash_hex, ext, bytes)?;

    Ok(AttachmentImportResult {
        kind: AttachmentKind::Image,
        relative_path,
        mime_type: mime_type.to_string(),
        size_bytes: bytes.len() as u64,
        sha256: hash_hex,
        width: Some(width),
        height: Some(height),
        duration_ms: None,
        audio_codec: None,
        sample_rate_hz: None,
        channel_count: None,
        original_name,
    })
}

/// Validates a `%PDF-` signature and size limit. Deep structural validation
/// (can PDF.js actually parse and render it) deliberately happens on the
/// frontend, not here — see docs/PDF_ARCHITECTURE.md "PDF Validation" for
/// why building a full PDF parser into the Rust layer is out of proportion
/// for this phase; a file that passes this signature check but turns out
/// to be malformed surfaces as a `PdfLoadError` in the viewer, not silently
/// accepted as valid.
fn store_pdf(
    root: &Path,
    bytes: &[u8],
    original_name: Option<String>,
) -> Result<AttachmentImportResult, String> {
    if bytes.len() as u64 > MAX_PDF_SIZE_BYTES {
        return Err("pdf_too_large".to_string());
    }
    if bytes.len() < 5 || &bytes[0..5] != b"%PDF-" {
        return Err("invalid_pdf".to_string());
    }

    let hash_hex = sha256_hex(bytes);
    let relative_path = finalize_into(root, "pdf", &hash_hex, "pdf", bytes)?;

    Ok(AttachmentImportResult {
        kind: AttachmentKind::Pdf,
        relative_path,
        mime_type: "application/pdf".to_string(),
        size_bytes: bytes.len() as u64,
        sha256: hash_hex,
        width: None,
        height: None,
        duration_ms: None,
        audio_codec: None,
        sample_rate_hz: None,
        channel_count: None,
        original_name,
    })
}

/// Signature-based rejection of common dangerous binary formats. This is
/// defense-in-depth against a renamed executable/installer being attached
/// as a "document", not a general malware scanner — see
/// docs/SECURITY.md "Safe File Import".
fn reject_dangerous_binary(bytes: &[u8]) -> Result<(), String> {
    const MACHO_MAGICS: [[u8; 4]; 6] = [
        [0xFE, 0xED, 0xFA, 0xCE],
        [0xCE, 0xFA, 0xED, 0xFE],
        [0xFE, 0xED, 0xFA, 0xCF],
        [0xCF, 0xFA, 0xED, 0xFE],
        [0xCA, 0xFE, 0xBA, 0xBE],
        [0xBE, 0xBA, 0xFE, 0xCA],
    ];
    if bytes.len() >= 4 && MACHO_MAGICS.iter().any(|m| m == &bytes[0..4]) {
        return Err("unsupported_file_type".to_string()); // Mach-O executable/fat binary
    }
    if bytes.len() >= 2 && &bytes[0..2] == b"MZ" {
        return Err("unsupported_file_type".to_string()); // PE / Windows executable
    }
    if bytes.len() >= 4 && bytes[0..4] == [0x7f, b'E', b'L', b'F'] {
        return Err("unsupported_file_type".to_string()); // ELF
    }
    if bytes.len() >= 4 && &bytes[0..4] == b"xar!" {
        return Err("unsupported_file_type".to_string()); // macOS .pkg installer (XAR)
    }
    // ISO 9660: "CD001" standard identifier at byte offset 32769 (32 KiB
    // system area + 1-byte volume descriptor type).
    if bytes.len() > 32774 && &bytes[32769..32774] == b"CD001" {
        return Err("unsupported_file_type".to_string());
    }
    // Apple Disk Image (UDIF) trailer: "koly" appears in the last 512 bytes.
    if bytes.len() >= 512 {
        let tail = &bytes[bytes.len() - 512..];
        if tail.windows(4).any(|w| w == b"koly") {
            return Err("unsupported_file_type".to_string());
        }
    }
    Ok(())
}

fn file_extension(original_name: Option<&str>) -> Option<String> {
    original_name
        .and_then(|name| name.rsplit('.').next())
        .filter(|ext| !ext.is_empty())
        .map(|ext| ext.to_lowercase())
}

/// A file with no NUL bytes that decodes as valid UTF-8 — a conservative
/// binary-vs-text heuristic, not a full encoding-detection library. See
/// docs/PDF_ARCHITECTURE.md "Generic File Validation".
fn looks_like_text(bytes: &[u8]) -> bool {
    !bytes.contains(&0u8) && std::str::from_utf8(bytes).is_ok()
}

/// Distinguishes DOCX/XLSX/PPTX from a plain ZIP by required internal
/// entry-name prefixes (`word/`, `xl/`, `ppt/`) rather than trusting the
/// claimed extension alone — an arbitrary ZIP renamed `.docx` is stored as
/// `application/zip` instead. Reads only the ZIP central directory (entry
/// names), never decompresses entry contents.
fn detect_zip_based(bytes: &[u8]) -> Result<(&'static str, &'static str), String> {
    let cursor = std::io::Cursor::new(bytes);
    let archive = zip::ZipArchive::new(cursor).map_err(|_| "unsupported_file_type".to_string())?;
    let names: Vec<&str> = archive.file_names().collect();
    if names.iter().any(|n| n.starts_with("word/")) {
        return Ok((
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "docx",
        ));
    }
    if names.iter().any(|n| n.starts_with("xl/")) {
        return Ok((
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "xlsx",
        ));
    }
    if names.iter().any(|n| n.starts_with("ppt/")) {
        return Ok((
            "application/vnd.openxmlformats-officedocument.presentationml.presentation",
            "pptx",
        ));
    }
    Ok(("application/zip", "zip"))
}

/// Validates and stores a generic (non-image, non-PDF) file against the
/// conservative allow-list in docs/PDF_ARCHITECTURE.md "Supported Generic
/// File Formats": txt/md/csv/json (text, decoded and checked, not
/// binary), zip/docx/xlsx/pptx (ZIP-container, distinguished by internal
/// entries). Everything else — including any file whose content matches a
/// known dangerous binary signature — is rejected.
fn store_generic_file(
    root: &Path,
    bytes: &[u8],
    original_name: Option<String>,
) -> Result<AttachmentImportResult, String> {
    if bytes.len() as u64 > MAX_GENERIC_FILE_SIZE_BYTES {
        return Err("file_too_large".to_string());
    }
    reject_dangerous_binary(bytes)?;

    let (mime_type, ext) = if bytes.len() >= 4 && &bytes[0..4] == b"PK\x03\x04" {
        detect_zip_based(bytes)?
    } else {
        match file_extension(original_name.as_deref()).as_deref() {
            Some("txt") if looks_like_text(bytes) => ("text/plain", "txt"),
            Some("md") if looks_like_text(bytes) => ("text/markdown", "md"),
            Some("csv") if looks_like_text(bytes) => ("text/csv", "csv"),
            // JSON attachment is storage, not editor validation — a `.json`
            // file is accepted as text without requiring it to parse as
            // valid JSON (deliberate — see docs/PDF_ARCHITECTURE.md).
            Some("json") if looks_like_text(bytes) => ("application/json", "json"),
            _ => return Err("unsupported_file_type".to_string()),
        }
    };

    let hash_hex = sha256_hex(bytes);
    let relative_path = finalize_into(root, "files", &hash_hex, ext, bytes)?;

    Ok(AttachmentImportResult {
        kind: AttachmentKind::GenericFile,
        relative_path,
        mime_type: mime_type.to_string(),
        size_bytes: bytes.len() as u64,
        sha256: hash_hex,
        width: None,
        height: None,
        duration_ms: None,
        audio_codec: None,
        sample_rate_hz: None,
        channel_count: None,
        original_name,
    })
}

/// WAV `fmt ` chunk metadata, read by walking RIFF sub-chunks starting at
/// byte 12 (right after the 12-byte `RIFF....WAVE` header) — see
/// `store_audio`'s doc comment for why only WAV gets this and M4A doesn't.
struct WavMetadata {
    channel_count: u16,
    sample_rate_hz: u32,
    byte_rate: u32,
    data_size: Option<u32>,
}

fn parse_wav_metadata(bytes: &[u8]) -> Option<WavMetadata> {
    let mut channel_count = None;
    let mut sample_rate_hz = None;
    let mut byte_rate = None;
    let mut data_size = None;

    let mut offset = 12usize;
    while offset + 8 <= bytes.len() {
        let chunk_id = &bytes[offset..offset + 4];
        let chunk_size = u32::from_le_bytes(bytes[offset + 4..offset + 8].try_into().ok()?);
        if chunk_id == b"fmt " && offset + 8 + 16 <= bytes.len() {
            channel_count = Some(u16::from_le_bytes(
                bytes[offset + 10..offset + 12].try_into().ok()?,
            ));
            sample_rate_hz = Some(u32::from_le_bytes(
                bytes[offset + 12..offset + 16].try_into().ok()?,
            ));
            byte_rate = Some(u32::from_le_bytes(
                bytes[offset + 16..offset + 20].try_into().ok()?,
            ));
        } else if chunk_id == b"data" {
            data_size = Some(chunk_size);
        }
        // RIFF chunks are word-aligned: an odd-sized chunk has one pad byte.
        offset += 8 + chunk_size as usize + (chunk_size as usize % 2);
    }

    Some(WavMetadata {
        channel_count: channel_count?,
        sample_rate_hz: sample_rate_hz?,
        byte_rate: byte_rate?,
        data_size,
    })
}

/// Validates a WAV (`RIFF....WAVE`) or M4A/MP4 (`....ftyp`, `.` = any 4
/// bytes — the box-size field) audio container signature and size limit.
/// See docs/AUDIO_NOTES_ARCHITECTURE.md "Supported Audio Formats" for why
/// MP3 is not accepted.
///
/// WAV's `fmt ` chunk gives exact `sample_rate_hz`/`channel_count`, and
/// combined with the `data` chunk's byte size and the header's own byte
/// rate, an exact `duration_ms` — all read directly from the
/// uncompressed-PCM header with no external dependency. M4A's actual
/// audio parameters live inside nested MPEG-4 boxes (`moov`/`trak`/
/// `mdia`/`mdhd`, etc.) that would need a real parser to read reliably;
/// rather than approximate or guess, every M4A metadata field is left
/// `null` — see the module-level "Known Limitations" note in
/// docs/AUDIO_NOTES_ARCHITECTURE.md.
fn store_audio(
    root: &Path,
    bytes: &[u8],
    original_name: Option<String>,
) -> Result<AttachmentImportResult, String> {
    if bytes.len() as u64 > MAX_AUDIO_SIZE_BYTES {
        return Err("audio_too_large".to_string());
    }

    let is_wav = bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WAVE";
    let is_m4a = bytes.len() >= 8 && &bytes[4..8] == b"ftyp";
    if !is_wav && !is_m4a {
        return Err("unsupported_audio_type".to_string());
    }

    let (mime_type, ext, audio_codec, sample_rate_hz, channel_count, duration_ms) = if is_wav {
        let meta = parse_wav_metadata(bytes).ok_or_else(|| "invalid_audio".to_string())?;
        let duration_ms = match meta.data_size {
            Some(data_size) if meta.byte_rate > 0 => {
                Some((data_size as u64 * 1000) / meta.byte_rate as u64)
            }
            _ => None,
        };
        (
            "audio/wav",
            "wav",
            Some("pcm".to_string()),
            Some(meta.sample_rate_hz),
            Some(meta.channel_count as u32),
            duration_ms,
        )
    } else {
        ("audio/mp4", "m4a", None, None, None, None)
    };

    let hash_hex = sha256_hex(bytes);
    let relative_path = finalize_into(root, "audio", &hash_hex, ext, bytes)?;

    Ok(AttachmentImportResult {
        kind: AttachmentKind::Audio,
        relative_path,
        mime_type: mime_type.to_string(),
        size_bytes: bytes.len() as u64,
        sha256: hash_hex,
        width: None,
        height: None,
        duration_ms,
        audio_codec,
        sample_rate_hz,
        channel_count,
        original_name,
    })
}

/// Core dispatch: real content sniffing decides the attachment kind, never
/// the claimed extension or browser-reported MIME type. Takes a plain
/// `attachments_root: &Path` rather than an `AppHandle` so this logic is
/// unit-testable against a real temp directory with no Tauri runtime
/// needed — the `#[tauri::command]` wrapper below is the only place that
/// resolves the real app data directory.
fn store_attachment_bytes_in(
    attachments_root: &Path,
    bytes: Vec<u8>,
    original_name: Option<String>,
) -> Result<AttachmentImportResult, String> {
    if bytes.is_empty() {
        return Err("invalid_file".to_string());
    }

    if image::guess_format(&bytes).is_ok() {
        return store_image(attachments_root, &bytes, original_name);
    }
    if bytes.starts_with(b"%PDF-") {
        return store_pdf(attachments_root, &bytes, original_name);
    }
    let is_wav = bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WAVE";
    let is_m4a = bytes.len() >= 8 && &bytes[4..8] == b"ftyp";
    if is_wav || is_m4a {
        return store_audio(attachments_root, &bytes, original_name);
    }
    store_generic_file(attachments_root, &bytes, original_name)
}

/// Imports raw file bytes delivered directly over IPC — the single unified
/// entry point for every import source and every attachment kind (image,
/// PDF, generic file). See docs/ATTACHMENT_ARCHITECTURE.md "Import
/// Pipeline" and docs/PDF_ARCHITECTURE.md.
#[tauri::command]
pub fn import_attachment_from_bytes(
    app: AppHandle,
    bytes: Vec<u8>,
    original_name: Option<String>,
) -> Result<AttachmentImportResult, String> {
    store_attachment_bytes_in(&attachments_root(&app)?, bytes, original_name)
}

/// Attachment row shape needed to resolve a stable UUID into a physical
/// path — deliberately minimal (not the full attachment DTO), queried
/// directly against the same connection `src-tauri/src/db.rs` manages.
struct AttachmentPathRow {
    relative_path: String,
}

fn lookup_attachment_relative_path(state: &DbState, attachment_id: &str) -> Result<String, String> {
    // A malformed UUID is rejected the same way an unknown one is — the
    // caller learns nothing about *why* a lookup failed beyond "not
    // usable," which avoids leaking whether a given string merely fails to
    // parse or genuinely doesn't exist in the table.
    let conn = state
        .0
        .lock()
        .map_err(|_| "database_lock_failure".to_string())?;
    let row: Option<AttachmentPathRow> = conn
        .query_row(
            "SELECT relative_path FROM attachments WHERE id = ?1",
            params![attachment_id],
            |r| {
                Ok(AttachmentPathRow {
                    relative_path: r.get(0)?,
                })
            },
        )
        .optional()
        .map_err(|_| "database_query_failure".to_string())?;
    row.map(|r| r.relative_path)
        .ok_or_else(|| "attachment_not_found".to_string())
}

/// Joins `app_data_dir`/`relative_path` and independently re-verifies the
/// canonicalized result stays inside `attachments_root` before returning
/// it — pure and unit-testable (no `AppHandle`/database needed), covering
/// the actual security-relevant logic: a corrupted or maliciously crafted
/// `relative_path` (e.g. containing `../..`) is rejected even though the
/// only real producer (`store_attachment_bytes_in` above) never emits one.
pub(crate) fn verify_path_within_root(
    attachments_root: &Path,
    app_data_dir: &Path,
    relative_path: &str,
) -> Result<PathBuf, String> {
    let candidate = app_data_dir.join(relative_path);
    let canonical_root =
        fs::canonicalize(attachments_root).map_err(|_| "attachment_missing_on_disk".to_string())?;
    let canonical_candidate =
        fs::canonicalize(&candidate).map_err(|_| "attachment_missing_on_disk".to_string())?;
    if !canonical_candidate.starts_with(&canonical_root) {
        return Err("invalid_attachment_uri".to_string());
    }
    Ok(canonical_candidate)
}

/// Resolves `attachment_id` to a canonicalized on-disk path — shared by
/// `reveal_attachment_in_finder`/`open_attachment_external` below (and,
/// since the voice-first continuation session, `speech::transcribe_audio`),
/// all of which accept only a stable attachment UUID, never a
/// caller-supplied path (the whole point of the Phase B "generalize
/// existing image reveal logic" requirement — see
/// docs/PDF_ARCHITECTURE.md "Open Externally").
pub(crate) fn resolve_attachment_path(
    app: &AppHandle,
    attachment_id: &str,
) -> Result<PathBuf, String> {
    let state = app
        .try_state::<DbState>()
        .ok_or_else(|| "database_connection_failure".to_string())?;
    let relative_path = lookup_attachment_relative_path(&state, attachment_id)?;
    verify_path_within_root(&attachments_root(app)?, &app_data_dir(app)?, &relative_path)
}

/// Reveals a stored attachment (image, PDF, or generic file) in Finder.
/// Input is a stable attachment UUID only — the relative path is looked up
/// server-side through the database, never trusted from the caller.
#[tauri::command]
pub fn reveal_attachment_in_finder(app: AppHandle, attachment_id: String) -> Result<(), String> {
    let path = resolve_attachment_path(&app, &attachment_id)?;

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg("-R")
            .arg(&path)
            .spawn()
            .map_err(|_| "attachment_permission_failure".to_string())?;
    }
    #[cfg(not(target_os = "macos"))]
    {
        return Err("attachment_permission_failure".to_string());
    }

    Ok(())
}

/// Opens a stored attachment with the system's default application for its
/// type. Input is a stable attachment UUID only, resolved the same way as
/// `reveal_attachment_in_finder` above.
#[tauri::command]
pub fn open_attachment_external(app: AppHandle, attachment_id: String) -> Result<(), String> {
    let path = resolve_attachment_path(&app, &attachment_id)?;

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&path)
            .spawn()
            .map_err(|_| "attachment_permission_failure".to_string())?;
    }
    #[cfg(not(target_os = "macos"))]
    {
        return Err("attachment_permission_failure".to_string());
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageBuffer, Rgba};
    use std::io::Cursor;

    /// A fresh, unique temp directory per test, cleaned up on drop.
    struct TempRoot(PathBuf);
    impl TempRoot {
        fn new() -> Self {
            let dir =
                std::env::temp_dir().join(format!("nexanote-attach-test-{}", uuid::Uuid::new_v4()));
            fs::create_dir_all(&dir).unwrap();
            TempRoot(dir)
        }
        fn path(&self) -> &std::path::Path {
            &self.0
        }
    }
    impl Drop for TempRoot {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn encode(format: image::ImageFormat) -> Vec<u8> {
        let img: ImageBuffer<Rgba<u8>, Vec<u8>> = ImageBuffer::from_fn(4, 4, |x, y| {
            Rgba([(x * 40) as u8, (y * 40) as u8, 100, 255])
        });
        let mut bytes = Vec::new();
        if format == image::ImageFormat::Jpeg {
            // JPEG has no alpha channel.
            image::DynamicImage::ImageRgba8(img)
                .to_rgb8()
                .write_to(&mut Cursor::new(&mut bytes), format)
                .unwrap();
        } else {
            img.write_to(&mut Cursor::new(&mut bytes), format).unwrap();
        }
        bytes
    }

    fn minimal_pdf_bytes(page_count: usize) -> Vec<u8> {
        // A hand-rolled, minimal-but-real single/multi-page PDF: valid
        // enough for signature validation and for PDF.js to load in
        // Playwright tests, without depending on an external PDF
        // generation tool at test/build time.
        let mut pages_obj = String::new();
        let mut kids = String::new();
        let first_object = 3;
        for i in 0..page_count {
            let obj_num = first_object + i;
            kids.push_str(&format!("{} 0 R ", obj_num));
            pages_obj.push_str(&format!(
                "{} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>\nendobj\n",
                obj_num
            ));
        }
        let body = format!(
            "%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [{}] /Count {} >>\nendobj\n{}trailer\n<< /Root 1 0 R >>\n%%EOF",
            kids.trim(),
            page_count,
            pages_obj
        );
        body.into_bytes()
    }

    #[test]
    fn imports_a_valid_png() {
        let root = TempRoot::new();
        let result =
            store_attachment_bytes_in(root.path(), encode(image::ImageFormat::Png), None).unwrap();
        assert_eq!(result.kind, AttachmentKind::Image);
        assert_eq!(result.mime_type, "image/png");
        assert_eq!(result.width, Some(4));
        assert_eq!(result.height, Some(4));
        assert_eq!(result.sha256.len(), 64);
        assert!(root
            .path()
            .join(result.relative_path.replace("attachments/", ""))
            .exists());
    }

    #[test]
    fn imports_a_valid_jpeg() {
        let root = TempRoot::new();
        let result =
            store_attachment_bytes_in(root.path(), encode(image::ImageFormat::Jpeg), None).unwrap();
        assert_eq!(result.mime_type, "image/jpeg");
    }

    #[test]
    fn imports_a_valid_gif() {
        let root = TempRoot::new();
        let result =
            store_attachment_bytes_in(root.path(), encode(image::ImageFormat::Gif), None).unwrap();
        assert_eq!(result.mime_type, "image/gif");
    }

    #[test]
    fn imports_a_valid_webp() {
        let root = TempRoot::new();
        let result =
            store_attachment_bytes_in(root.path(), encode(image::ImageFormat::WebP), None).unwrap();
        assert_eq!(result.mime_type, "image/webp");
    }

    #[test]
    fn rejects_an_empty_file() {
        let root = TempRoot::new();
        let err = store_attachment_bytes_in(root.path(), vec![], None).unwrap_err();
        assert_eq!(err, "invalid_file");
    }

    #[test]
    fn rejects_an_oversized_image() {
        let root = TempRoot::new();
        // A real PNG signature followed by enough padding to exceed the
        // image size cap — `guess_format` only inspects the header, so this
        // is correctly routed into the image branch before being rejected
        // on size.
        let mut bytes = b"\x89PNG\r\n\x1a\n".to_vec();
        bytes.resize((MAX_IMAGE_SIZE_BYTES + 1) as usize, 0u8);
        let err = store_attachment_bytes_in(root.path(), bytes, None).unwrap_err();
        assert_eq!(err, "image_too_large");
    }

    #[test]
    fn rejects_content_that_is_not_a_real_image_regardless_of_claimed_name() {
        let root = TempRoot::new();
        let bytes = b"this is not an image, just text pretending to be one".to_vec();
        let err =
            store_attachment_bytes_in(root.path(), bytes, Some("totally-a-photo.png".to_string()))
                .unwrap_err();
        // Not recognized as an image (no valid magic bytes), not a PDF, and
        // `.png` isn't in the generic text allow-list — correctly rejected
        // as an unsupported file type rather than silently accepted as
        // either an image or a generic file.
        assert_eq!(err, "unsupported_file_type");
    }

    #[test]
    fn rejects_truncated_png_that_has_a_valid_magic_number_but_wont_decode() {
        let root = TempRoot::new();
        let mut bytes = encode(image::ImageFormat::Png);
        bytes.truncate(20); // keep the PNG signature, drop the rest
        let err = store_attachment_bytes_in(root.path(), bytes, None).unwrap_err();
        assert_eq!(err, "invalid_image");
    }

    #[test]
    fn computes_the_real_sha256_of_the_bytes() {
        let root = TempRoot::new();
        let bytes = encode(image::ImageFormat::Png);
        let expected = sha256_hex(&bytes);

        let result = store_attachment_bytes_in(root.path(), bytes, None).unwrap();
        assert_eq!(result.sha256, expected);
    }

    #[test]
    fn relative_path_is_hash_sharded_and_contains_no_original_filename() {
        let root = TempRoot::new();
        let result = store_attachment_bytes_in(
            root.path(),
            encode(image::ImageFormat::Png),
            Some("my-private-vacation-photo.png".to_string()),
        )
        .unwrap();
        assert!(result.relative_path.starts_with("attachments/images/"));
        assert!(!result.relative_path.contains("my-private-vacation-photo"));
        let hash = &result.sha256;
        assert!(result.relative_path.contains(&hash[0..2]));
        assert!(result.relative_path.contains(&hash[2..4]));
    }

    #[test]
    fn preserves_original_filename_only_as_returned_metadata() {
        let root = TempRoot::new();
        let result = store_attachment_bytes_in(
            root.path(),
            encode(image::ImageFormat::Png),
            Some("vacation.png".to_string()),
        )
        .unwrap();
        assert_eq!(result.original_name.as_deref(), Some("vacation.png"));
    }

    #[test]
    fn duplicate_bytes_reuse_the_same_physical_path_and_leave_no_extra_staging_file() {
        let root = TempRoot::new();
        let bytes = encode(image::ImageFormat::Png);

        let first = store_attachment_bytes_in(root.path(), bytes.clone(), None).unwrap();
        let second = store_attachment_bytes_in(root.path(), bytes, None).unwrap();

        assert_eq!(first.relative_path, second.relative_path);
        assert_eq!(first.sha256, second.sha256);

        let staging_dir_path = root.path().join("staging");
        let leftover: Vec<_> = fs::read_dir(&staging_dir_path).unwrap().collect();
        assert!(
            leftover.is_empty(),
            "staging directory should be empty after successful imports"
        );
    }

    #[test]
    fn does_not_remove_unrelated_existing_files_in_the_images_root() {
        let root = TempRoot::new();
        let sentinel = root.path().join("do-not-touch.txt");
        fs::write(&sentinel, b"unrelated file").unwrap();

        store_attachment_bytes_in(root.path(), encode(image::ImageFormat::Png), None).unwrap();

        assert!(sentinel.exists());
    }

    #[test]
    fn different_images_produce_different_relative_paths() {
        let root = TempRoot::new();
        let a =
            store_attachment_bytes_in(root.path(), encode(image::ImageFormat::Png), None).unwrap();
        let different: ImageBuffer<Rgba<u8>, Vec<u8>> =
            ImageBuffer::from_fn(4, 4, |_, _| Rgba([9, 9, 9, 255]));
        let mut different_bytes = Vec::new();
        different
            .write_to(
                &mut Cursor::new(&mut different_bytes),
                image::ImageFormat::Png,
            )
            .unwrap();
        let b = store_attachment_bytes_in(root.path(), different_bytes, None).unwrap();

        assert_ne!(a.relative_path, b.relative_path);
    }

    // -- PDF -----------------------------------------------------------

    #[test]
    fn imports_a_valid_pdf() {
        let root = TempRoot::new();
        let result = store_attachment_bytes_in(
            root.path(),
            minimal_pdf_bytes(1),
            Some("doc.pdf".to_string()),
        )
        .unwrap();
        assert_eq!(result.kind, AttachmentKind::Pdf);
        assert_eq!(result.mime_type, "application/pdf");
        assert!(result.width.is_none());
        assert!(result.height.is_none());
        assert!(result.relative_path.starts_with("attachments/pdf/"));
    }

    #[test]
    fn rejects_a_pdf_with_an_invalid_signature() {
        let root = TempRoot::new();
        let err = store_attachment_bytes_in(root.path(), b"%PDx-not-really".to_vec(), None);
        // No recognized signature at all (not image, not PDF, not zip, no
        // extension hint) falls through to unsupported generic file.
        assert!(err.is_err());
    }

    #[test]
    fn rejects_a_truncated_pdf_signature() {
        let root = TempRoot::new();
        let err = store_attachment_bytes_in(root.path(), b"%PDF".to_vec(), None);
        assert!(err.is_err());
    }

    #[test]
    fn rejects_an_oversized_pdf() {
        let root = TempRoot::new();
        let mut bytes = b"%PDF-1.4\n".to_vec();
        bytes.resize((MAX_PDF_SIZE_BYTES + 1) as usize, b' ');
        let err = store_attachment_bytes_in(root.path(), bytes, None).unwrap_err();
        assert_eq!(err, "pdf_too_large");
    }

    #[test]
    fn duplicate_pdf_bytes_are_deduplicated() {
        let root = TempRoot::new();
        let bytes = minimal_pdf_bytes(2);
        let first = store_attachment_bytes_in(root.path(), bytes.clone(), None).unwrap();
        let second = store_attachment_bytes_in(root.path(), bytes, None).unwrap();
        assert_eq!(first.relative_path, second.relative_path);
    }

    // -- Generic files ---------------------------------------------------

    #[test]
    fn imports_a_valid_txt_file() {
        let root = TempRoot::new();
        let result = store_attachment_bytes_in(
            root.path(),
            b"hello world".to_vec(),
            Some("notes.txt".to_string()),
        )
        .unwrap();
        assert_eq!(result.kind, AttachmentKind::GenericFile);
        assert_eq!(result.mime_type, "text/plain");
        assert!(result.relative_path.starts_with("attachments/files/"));
    }

    #[test]
    fn imports_a_valid_markdown_file() {
        let root = TempRoot::new();
        let result = store_attachment_bytes_in(
            root.path(),
            b"# Title\n\nBody".to_vec(),
            Some("readme.md".to_string()),
        )
        .unwrap();
        assert_eq!(result.mime_type, "text/markdown");
    }

    #[test]
    fn imports_a_valid_csv_file() {
        let root = TempRoot::new();
        let result = store_attachment_bytes_in(
            root.path(),
            b"a,b,c\n1,2,3".to_vec(),
            Some("data.csv".to_string()),
        )
        .unwrap();
        assert_eq!(result.mime_type, "text/csv");
    }

    #[test]
    fn imports_a_json_file_without_requiring_it_to_be_valid_json() {
        let root = TempRoot::new();
        // Deliberately not valid JSON — attachment is storage, not editor
        // validation (see docs/PDF_ARCHITECTURE.md).
        let result = store_attachment_bytes_in(
            root.path(),
            b"{not actually valid json".to_vec(),
            Some("config.json".to_string()),
        )
        .unwrap();
        assert_eq!(result.mime_type, "application/json");
    }

    #[test]
    fn rejects_a_binary_file_claiming_a_text_extension() {
        let root = TempRoot::new();
        let bytes: Vec<u8> = vec![0, 159, 146, 150, 0, 1, 2, 3];
        let err = store_attachment_bytes_in(root.path(), bytes, Some("fake.txt".to_string()))
            .unwrap_err();
        assert_eq!(err, "unsupported_file_type");
    }

    #[test]
    fn rejects_a_file_with_no_recognized_extension_or_signature() {
        let root = TempRoot::new();
        let err = store_attachment_bytes_in(
            root.path(),
            b"just some bytes".to_vec(),
            Some("mystery.xyz".to_string()),
        )
        .unwrap_err();
        assert_eq!(err, "unsupported_file_type");
    }

    #[test]
    fn rejects_an_oversized_generic_file() {
        let root = TempRoot::new();
        let bytes = vec![b'a'; (MAX_GENERIC_FILE_SIZE_BYTES + 1) as usize];
        let err =
            store_attachment_bytes_in(root.path(), bytes, Some("big.txt".to_string())).unwrap_err();
        assert_eq!(err, "file_too_large");
    }

    #[test]
    fn rejects_a_mach_o_executable_disguised_as_a_document() {
        let root = TempRoot::new();
        let mut bytes = vec![0xFEu8, 0xEDu8, 0xFAu8, 0xCFu8];
        bytes.extend_from_slice(&[0u8; 32]);
        let err = store_attachment_bytes_in(root.path(), bytes, Some("resume.txt".to_string()))
            .unwrap_err();
        assert_eq!(err, "unsupported_file_type");
    }

    #[test]
    fn rejects_a_windows_executable_disguised_as_a_document() {
        let root = TempRoot::new();
        let mut bytes = b"MZ".to_vec();
        bytes.extend_from_slice(&[0u8; 32]);
        let err = store_attachment_bytes_in(root.path(), bytes, Some("invoice.txt".to_string()))
            .unwrap_err();
        assert_eq!(err, "unsupported_file_type");
    }

    #[test]
    fn rejects_an_elf_executable_disguised_as_a_document() {
        let root = TempRoot::new();
        let mut bytes = vec![0x7f, b'E', b'L', b'F'];
        bytes.extend_from_slice(&[0u8; 32]);
        let err = store_attachment_bytes_in(root.path(), bytes, Some("script.txt".to_string()))
            .unwrap_err();
        assert_eq!(err, "unsupported_file_type");
    }

    #[test]
    fn rejects_an_unrecognized_zip_that_is_not_a_valid_archive() {
        let root = TempRoot::new();
        // Correct local-file-header signature but truncated/corrupt body.
        let bytes = b"PK\x03\x04garbagegarbagegarbage".to_vec();
        let err = store_attachment_bytes_in(root.path(), bytes, Some("broken.zip".to_string()))
            .unwrap_err();
        assert_eq!(err, "unsupported_file_type");
    }

    // -- Attachment UUID lookup -------------------------------------------

    fn temp_db_with_attachment(relative_path: &str) -> (TempRoot, DbState, String) {
        let root = TempRoot::new();
        let db_path = root.path().join("test.sqlite");
        let conn = rusqlite::Connection::open(&db_path).unwrap();
        conn.execute_batch(
            "CREATE TABLE attachments (
                id TEXT PRIMARY KEY,
                relative_path TEXT NOT NULL
            );",
        )
        .unwrap();
        let id = uuid::Uuid::new_v4().to_string();
        conn.execute(
            "INSERT INTO attachments (id, relative_path) VALUES (?1, ?2)",
            rusqlite::params![id, relative_path],
        )
        .unwrap();
        (root, DbState(std::sync::Mutex::new(conn)), id)
    }

    #[test]
    fn lookup_attachment_relative_path_finds_an_existing_row() {
        let (_root, state, id) = temp_db_with_attachment("attachments/files/ab/cd/hash.txt");
        let path = lookup_attachment_relative_path(&state, &id).unwrap();
        assert_eq!(path, "attachments/files/ab/cd/hash.txt");
    }

    #[test]
    fn lookup_attachment_relative_path_rejects_an_unknown_id() {
        let (_root, state, _id) = temp_db_with_attachment("attachments/files/ab/cd/hash.txt");
        let err = lookup_attachment_relative_path(&state, "00000000-0000-0000-0000-000000000000")
            .unwrap_err();
        assert_eq!(err, "attachment_not_found");
    }

    #[test]
    fn lookup_attachment_relative_path_rejects_a_malformed_id_the_same_way_as_unknown() {
        let (_root, state, _id) = temp_db_with_attachment("attachments/files/ab/cd/hash.txt");
        let err = lookup_attachment_relative_path(&state, "not-a-uuid-at-all").unwrap_err();
        assert_eq!(err, "attachment_not_found");
    }

    // -- Path resolution security ----------------------------------------

    #[test]
    fn verify_path_within_root_accepts_a_genuine_attachment_path() {
        let root = TempRoot::new();
        let attachments_root = root.path().join("attachments");
        let result =
            store_attachment_bytes_in(&attachments_root, encode(image::ImageFormat::Png), None)
                .unwrap();
        let resolved =
            verify_path_within_root(&attachments_root, root.path(), &result.relative_path).unwrap();
        assert!(resolved.starts_with(fs::canonicalize(&attachments_root).unwrap()));
    }

    #[test]
    fn verify_path_within_root_rejects_traversal_outside_the_attachments_root() {
        let root = TempRoot::new();
        let attachments_root = root.path().join("attachments");
        fs::create_dir_all(&attachments_root).unwrap();
        // A sibling file outside the attachments root that a `../` value
        // would otherwise be able to reach.
        let secret = root.path().join("secret.txt");
        fs::write(&secret, b"do not touch").unwrap();

        let err =
            verify_path_within_root(&attachments_root, root.path(), "attachments/../secret.txt")
                .unwrap_err();
        assert_eq!(err, "invalid_attachment_uri");
    }

    #[test]
    fn verify_path_within_root_rejects_a_relative_path_that_does_not_exist_on_disk() {
        let root = TempRoot::new();
        let attachments_root = root.path().join("attachments");
        fs::create_dir_all(&attachments_root).unwrap();
        let err = verify_path_within_root(&attachments_root, root.path(), "attachments/nope.png")
            .unwrap_err();
        assert_eq!(err, "attachment_missing_on_disk");
    }

    #[test]
    fn different_generic_files_produce_different_relative_paths() {
        let root = TempRoot::new();
        let a = store_attachment_bytes_in(root.path(), b"content A".to_vec(), Some("a.txt".into()))
            .unwrap();
        let b = store_attachment_bytes_in(root.path(), b"content B".to_vec(), Some("b.txt".into()))
            .unwrap();
        assert_ne!(a.relative_path, b.relative_path);
    }

    /// A minimal, real, decodable 16-bit PCM mono WAV file: exactly the
    /// standard 44-byte header (RIFF/WAVE + `fmt ` + `data`) followed by
    /// `sample_count` zeroed samples — enough for `parse_wav_metadata` to
    /// read real sample-rate/channel/duration values, not a hand-waved fake.
    fn minimal_wav_bytes(sample_rate_hz: u32, channels: u16, sample_count: u32) -> Vec<u8> {
        let bits_per_sample: u16 = 16;
        let block_align = channels * (bits_per_sample / 8);
        let byte_rate = sample_rate_hz * block_align as u32;
        let data_size = sample_count * block_align as u32;
        let riff_size = 36 + data_size;

        let mut bytes = Vec::new();
        bytes.extend_from_slice(b"RIFF");
        bytes.extend_from_slice(&riff_size.to_le_bytes());
        bytes.extend_from_slice(b"WAVE");
        bytes.extend_from_slice(b"fmt ");
        bytes.extend_from_slice(&16u32.to_le_bytes()); // fmt chunk size (PCM)
        bytes.extend_from_slice(&1u16.to_le_bytes()); // audio format = PCM
        bytes.extend_from_slice(&channels.to_le_bytes());
        bytes.extend_from_slice(&sample_rate_hz.to_le_bytes());
        bytes.extend_from_slice(&byte_rate.to_le_bytes());
        bytes.extend_from_slice(&block_align.to_le_bytes());
        bytes.extend_from_slice(&bits_per_sample.to_le_bytes());
        bytes.extend_from_slice(b"data");
        bytes.extend_from_slice(&data_size.to_le_bytes());
        bytes.extend(std::iter::repeat_n(0u8, data_size as usize));
        bytes
    }

    /// A minimal M4A/MP4 container signature: a 12-byte `ftyp` box (8-byte
    /// box header + a 4-byte major-brand payload) — enough to pass the
    /// `is_m4a` signature check `store_audio` actually uses. Real M4A files
    /// have much more after this; `store_audio` deliberately never parses
    /// further (see its doc comment), so this minimal box is a faithful
    /// test of exactly what the import path checks.
    fn minimal_m4a_bytes() -> Vec<u8> {
        let mut bytes = Vec::new();
        bytes.extend_from_slice(&12u32.to_be_bytes()); // box size
        bytes.extend_from_slice(b"ftyp");
        bytes.extend_from_slice(b"M4A "); // major brand
        bytes
    }

    #[test]
    fn imports_a_valid_wav_with_exact_duration_and_metadata() {
        let root = TempRoot::new();
        // 44100 Hz, mono, 1 second of audio -> exactly 44100 samples.
        let bytes = minimal_wav_bytes(44_100, 1, 44_100);
        let result =
            store_attachment_bytes_in(root.path(), bytes, Some("note.wav".into())).unwrap();
        assert_eq!(result.kind, AttachmentKind::Audio);
        assert_eq!(result.mime_type, "audio/wav");
        assert_eq!(result.sample_rate_hz, Some(44_100));
        assert_eq!(result.channel_count, Some(1));
        assert_eq!(result.duration_ms, Some(1000));
        assert_eq!(result.audio_codec, Some("pcm".to_string()));
        assert!(root
            .path()
            .join(result.relative_path.replace("attachments/", ""))
            .exists());
    }

    #[test]
    fn imports_a_valid_stereo_wav() {
        let root = TempRoot::new();
        let bytes = minimal_wav_bytes(22_050, 2, 11_025); // 0.5s stereo
        let result = store_attachment_bytes_in(root.path(), bytes, None).unwrap();
        assert_eq!(result.channel_count, Some(2));
        assert_eq!(result.duration_ms, Some(500));
    }

    #[test]
    fn imports_a_valid_m4a_with_null_metadata() {
        let root = TempRoot::new();
        let result =
            store_attachment_bytes_in(root.path(), minimal_m4a_bytes(), Some("voice.m4a".into()))
                .unwrap();
        assert_eq!(result.kind, AttachmentKind::Audio);
        assert_eq!(result.mime_type, "audio/mp4");
        // Deliberately null — see `store_audio`'s doc comment.
        assert_eq!(result.duration_ms, None);
        assert_eq!(result.sample_rate_hz, None);
        assert_eq!(result.channel_count, None);
        assert_eq!(result.audio_codec, None);
    }

    #[test]
    fn rejects_audio_with_a_riff_header_but_no_wave_signature() {
        let root = TempRoot::new();
        let mut bytes = Vec::new();
        bytes.extend_from_slice(b"RIFF");
        bytes.extend_from_slice(&0u32.to_le_bytes());
        bytes.extend_from_slice(b"AVI "); // not WAVE
        let err = store_attachment_bytes_in(root.path(), bytes, None).unwrap_err();
        assert_eq!(err, "unsupported_file_type"); // falls through to the generic-file path, which also rejects it
    }

    #[test]
    fn rejects_a_wav_with_a_truncated_fmt_chunk() {
        let root = TempRoot::new();
        let mut bytes = Vec::new();
        bytes.extend_from_slice(b"RIFF");
        bytes.extend_from_slice(&20u32.to_le_bytes());
        bytes.extend_from_slice(b"WAVE");
        bytes.extend_from_slice(b"fmt "); // chunk id present but no chunk body follows
        let err = store_attachment_bytes_in(root.path(), bytes, None).unwrap_err();
        assert_eq!(err, "invalid_audio");
    }

    #[test]
    fn rejects_an_oversized_audio_file() {
        let root = TempRoot::new();
        // A real WAV signature/header so the size check (not the signature
        // check) is what's actually being exercised.
        let mut bytes = minimal_wav_bytes(8_000, 1, 1);
        bytes.resize((MAX_AUDIO_SIZE_BYTES + 1) as usize, 0);
        let err = store_attachment_bytes_in(root.path(), bytes, None).unwrap_err();
        assert_eq!(err, "audio_too_large");
    }

    #[test]
    fn duplicate_wav_bytes_are_deduplicated() {
        let root = TempRoot::new();
        let bytes = minimal_wav_bytes(16_000, 1, 16_000);
        let a =
            store_attachment_bytes_in(root.path(), bytes.clone(), Some("a.wav".into())).unwrap();
        let b = store_attachment_bytes_in(root.path(), bytes, Some("b.wav".into())).unwrap();
        assert_eq!(a.relative_path, b.relative_path);
        assert_eq!(a.sha256, b.sha256);
    }

    #[test]
    fn different_audio_files_produce_different_relative_paths() {
        let root = TempRoot::new();
        let a = store_attachment_bytes_in(root.path(), minimal_wav_bytes(8_000, 1, 8_000), None)
            .unwrap();
        let b = store_attachment_bytes_in(root.path(), minimal_wav_bytes(8_000, 1, 16_000), None)
            .unwrap();
        assert_ne!(a.relative_path, b.relative_path);
    }

    #[test]
    fn audio_relative_path_is_hash_sharded_and_contains_no_original_filename() {
        let root = TempRoot::new();
        let result = store_attachment_bytes_in(
            root.path(),
            minimal_wav_bytes(8_000, 1, 8_000),
            Some("my secret recording.wav".into()),
        )
        .unwrap();
        assert!(result.relative_path.starts_with("attachments/audio/"));
        assert!(!result.relative_path.contains("secret"));
    }
}
