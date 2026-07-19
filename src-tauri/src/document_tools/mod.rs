//! Local Document Tools: PDF merge/split/organize/images-to-PDF/metadata.
//! See docs/DOCUMENT_TOOLS_ARCHITECTURE.md.
//!
//! Architecture note: every operation is bytes-in / bytes-out over Tauri
//! IPC, mirroring `attachments.rs`'s `import_attachment_from_bytes` —
//! input files are read client-side via the browser's own `<input
//! type="file">` (already used everywhere else in this app) and handed to
//! Rust as `Vec<u8>`, never a caller-supplied path. This sidesteps an
//! entire category of path-traversal/arbitrary-file-access risk (there is
//! no "give me this path" command at all) at the cost of holding whole
//! files in memory — an acceptable trade-off given the existing 150 MB
//! `MAX_PDF_SIZE_BYTES` ceiling already used for PDF attachments.
//!
//! The one thing bytes-in/bytes-out can't give the UI is a real "Reveal
//! in Finder"/"Open output" — for that, a job's *output* is written to a
//! dedicated sandboxed directory (`$APPDATA/document_tools_output/<job
//! id>/<file name>`, never the attachments tables — these are ephemeral
//! job artifacts, not user attachments) and only its already-validated
//! relative path is round-tripped back to the frontend, exactly the
//! `verify_path_within_root` defense-in-depth pattern
//! `attachments.rs::resolve_attachment_path` already uses.

pub mod images_to_pdf;
pub mod libreoffice;
pub mod merge;
pub mod metadata;
pub mod organize;
pub mod page_to_docx;
pub mod page_to_pdf;
pub mod pdf_to_docx;
pub mod split;

use crate::attachments::{app_data_dir, verify_path_within_root};
use serde::Serialize;
use std::fs;
use std::path::PathBuf;
use tauri::AppHandle;

/// Mirrors `attachments.rs`'s own `MAX_PDF_SIZE_BYTES` — the same ceiling
/// already applied to a single PDF attachment, reused here rather than
/// inventing a second number to keep in sync.
pub const MAX_PDF_SIZE_BYTES: u64 = 150 * 1024 * 1024;
/// A merge/organize operation may combine several inputs; bounds total
/// memory rather than only per-file size.
pub const MAX_TOTAL_INPUT_BYTES: u64 = 400 * 1024 * 1024;
pub const MAX_INPUT_COUNT: usize = 100;

fn document_tools_root(app: &AppHandle) -> Result<PathBuf, String> {
    let root = app_data_dir(app)?.join("document_tools_output");
    fs::create_dir_all(&root).map_err(|_| "document_tools_write_failure".to_string())?;
    Ok(root)
}

/// A safe, extension-preserving file name derived from a caller-supplied
/// hint — never trusted verbatim (must not escape the job's own
/// directory, must not be empty).
fn sanitize_file_name(hint: &str, fallback_ext: &str) -> String {
    let cleaned: String = hint
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '-' || c == '_' || c == '.' || c == ' ' {
                c
            } else {
                '-'
            }
        })
        .collect();
    let trimmed = cleaned.trim().trim_start_matches('.').to_string();
    if trimmed.is_empty() {
        format!("output.{fallback_ext}")
    } else if trimmed.contains('.') {
        trimmed
    } else {
        format!("{trimmed}.{fallback_ext}")
    }
}

/// Same sanitization as `sanitize_file_name`, but for a caller-supplied
/// *stem* the caller itself will append a fixed extension to (e.g.
/// `split.rs`'s `{stem}.pdf`) — no fallback extension guessing needed.
pub(crate) fn sanitize_output_stem(hint: &str) -> String {
    let cleaned: String = hint
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '-' || c == '_' || c == ' ' {
                c
            } else {
                '-'
            }
        })
        .collect();
    let trimmed = cleaned.trim().to_string();
    if trimmed.is_empty() {
        "output".to_string()
    } else {
        trimmed
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentToolOutput {
    pub relative_path: String,
    pub file_name: String,
    pub size_bytes: u64,
}

/// Writes one job's output bytes to a fresh, unique subdirectory under
/// `document_tools_output` and returns its relative path — the only
/// thing round-tripped back to the frontend and, later, back into
/// `reveal_document_tool_output`/`open_document_tool_output`.
pub(crate) fn write_job_output(
    app: &AppHandle,
    bytes: &[u8],
    file_name_hint: &str,
    fallback_ext: &str,
) -> Result<DocumentToolOutput, String> {
    let file_name = sanitize_file_name(file_name_hint, fallback_ext);
    let mut outputs = write_job_outputs(app, vec![(file_name, bytes.to_vec())])?;
    Ok(outputs.remove(0))
}

/// Writes every `(file name, bytes)` pair into one *shared* fresh job
/// directory under `document_tools_output` (used by tools that produce
/// several outputs from a single operation, e.g. PDF split producing one
/// file per page/range) — each write is still temp-then-rename atomic,
/// but they share one job id/directory so "Reveal in Finder" on any one
/// of them shows the whole batch together. `file_name` must already be
/// fully sanitized by the caller (every caller in this module goes
/// through `sanitize_file_name`/`sanitize_output_stem` first) — this
/// function only writes, it does not re-derive an extension.
pub(crate) fn write_job_outputs(
    app: &AppHandle,
    files: Vec<(String, Vec<u8>)>,
) -> Result<Vec<DocumentToolOutput>, String> {
    let root = document_tools_root(app)?;
    let job_id = uuid::Uuid::new_v4().to_string();
    let job_dir = root.join(&job_id);
    fs::create_dir_all(&job_dir).map_err(|_| "document_tools_write_failure".to_string())?;

    let mut outputs = Vec::with_capacity(files.len());
    for (file_name, bytes) in files {
        let final_path = job_dir.join(&file_name);
        let temp_path = job_dir.join(format!("{file_name}.tmp"));
        fs::write(&temp_path, &bytes).map_err(|_| "document_tools_write_failure".to_string())?;
        fs::rename(&temp_path, &final_path)
            .map_err(|_| "document_tools_write_failure".to_string())?;
        outputs.push(DocumentToolOutput {
            relative_path: format!("document_tools_output/{job_id}/{file_name}"),
            file_name,
            size_bytes: bytes.len() as u64,
        });
    }
    Ok(outputs)
}

fn resolve_output_path(app: &AppHandle, relative_path: &str) -> Result<PathBuf, String> {
    if !relative_path.starts_with("document_tools_output/") {
        return Err("invalid_output_reference".to_string());
    }
    verify_path_within_root(
        &document_tools_root(app)?,
        &app_data_dir(app)?,
        relative_path,
    )
}

/// Reveals a job's output file in Finder. Input is the relative path this
/// module itself returned from a prior operation — never a caller-chosen
/// arbitrary path (validated against the `document_tools_output` root
/// regardless).
#[tauri::command]
pub fn reveal_document_tool_output(app: AppHandle, relative_path: String) -> Result<(), String> {
    let path = resolve_output_path(&app, &relative_path)?;
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg("-R")
            .arg(&path)
            .spawn()
            .map_err(|_| "document_tools_permission_failure".to_string())?;
    }
    #[cfg(not(target_os = "macos"))]
    {
        return Err("document_tools_permission_failure".to_string());
    }
    Ok(())
}

/// Opens a job's output file with the system default application.
#[tauri::command]
pub fn open_document_tool_output(app: AppHandle, relative_path: String) -> Result<(), String> {
    let path = resolve_output_path(&app, &relative_path)?;
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&path)
            .spawn()
            .map_err(|_| "document_tools_permission_failure".to_string())?;
    }
    #[cfg(not(target_os = "macos"))]
    {
        return Err("document_tools_permission_failure".to_string());
    }
    Ok(())
}

/// One already-finished output file (name + bytes) a tool computed
/// entirely client-side (e.g. PDF-to-Images, which renders via PDF.js
/// in the browser — no PDF-parsing Rust command needed at all) and
/// only needs written to `document_tools_output`.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NamedFileBytes {
    pub file_name: String,
    pub bytes: Vec<u8>,
}

/// Generic "write these already-computed files as one job" command —
/// reused by any tool whose real work (parsing, rendering, encoding)
/// already happened client-side, so this only needs the shared
/// sandboxed-output/atomic-write machinery every other tool already
/// gets, without a bespoke per-tool Rust command.
#[tauri::command]
pub fn save_document_tool_outputs(
    app: AppHandle,
    files: Vec<NamedFileBytes>,
) -> Result<Vec<DocumentToolOutput>, String> {
    if files.is_empty() {
        return Err("no_files_to_save".to_string());
    }
    let named: Vec<(String, Vec<u8>)> = files
        .into_iter()
        .map(|f| (sanitize_file_name(&f.file_name, "png"), f.bytes))
        .collect();
    write_job_outputs(&app, named)
}

pub(crate) fn validate_pdf_bytes(bytes: &[u8]) -> Result<(), String> {
    if bytes.is_empty() {
        return Err("invalid_pdf".to_string());
    }
    if bytes.len() as u64 > MAX_PDF_SIZE_BYTES {
        return Err("pdf_too_large".to_string());
    }
    if bytes.len() < 5 || &bytes[0..5] != b"%PDF-" {
        return Err("invalid_pdf".to_string());
    }
    Ok(())
}

pub(crate) fn load_pdf(bytes: &[u8]) -> Result<lopdf::Document, String> {
    validate_pdf_bytes(bytes)?;
    lopdf::Document::load_mem(bytes).map_err(|_| "invalid_pdf".to_string())
}

/// Real page-count check, not a rendering step — cheap enough to call
/// before every operation to surface `encrypted_pdf`/`invalid_pdf` up
/// front, per every phase's own validation requirement.
pub(crate) fn is_encrypted(bytes: &[u8]) -> Result<bool, String> {
    validate_pdf_bytes(bytes)?;
    let metadata =
        lopdf::Document::load_metadata_mem(bytes).map_err(|_| "invalid_pdf".to_string())?;
    Ok(metadata.encrypted)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfQuickInfo {
    pub page_count: u32,
    pub encrypted: bool,
}

/// A cheap `(page count, encrypted)` read — used by every tool's own
/// file-summary display (e.g. PDF Merge listing each selected file's page
/// count/encryption status before the user commits to an operation) via
/// `lopdf::Document::load_metadata_mem`, which never builds the full page
/// tree the way `load_pdf`/`Document::load_mem` does. The full metadata
/// inspector (title/author/etc.) is a separate, later command.
#[tauri::command]
pub fn pdf_quick_info(bytes: Vec<u8>) -> Result<PdfQuickInfo, String> {
    validate_pdf_bytes(&bytes)?;
    let metadata =
        lopdf::Document::load_metadata_mem(&bytes).map_err(|_| "invalid_pdf".to_string())?;
    Ok(PdfQuickInfo {
        page_count: metadata.page_count,
        encrypted: metadata.encrypted,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use lopdf::dictionary;

    fn minimal_pdf_bytes(page_count: usize) -> Vec<u8> {
        let mut doc = lopdf::Document::with_version("1.5");
        let mut kids = Vec::new();
        let pages_id = doc.new_object_id();
        for _ in 0..page_count {
            let page_id = doc.add_object(dictionary! {
                "Type" => "Page",
                "Parent" => pages_id,
                "MediaBox" => vec![0.into(), 0.into(), 595.into(), 842.into()],
            });
            kids.push(lopdf::Object::Reference(page_id));
        }
        doc.objects.insert(
            pages_id,
            lopdf::Object::Dictionary(dictionary! {
                "Type" => "Pages",
                "Kids" => kids,
                "Count" => page_count as u32,
            }),
        );
        let catalog_id = doc.add_object(dictionary! {
            "Type" => "Catalog",
            "Pages" => pages_id,
        });
        doc.trailer.set("Root", catalog_id);
        doc.max_id = doc.objects.len() as u32;
        let mut bytes = Vec::new();
        doc.save_to(&mut bytes).unwrap();
        bytes
    }

    #[test]
    fn validate_pdf_bytes_rejects_empty() {
        assert!(validate_pdf_bytes(&[]).is_err());
    }

    #[test]
    fn validate_pdf_bytes_rejects_wrong_signature() {
        assert!(validate_pdf_bytes(b"definitely not a pdf").is_err());
    }

    #[test]
    fn validate_pdf_bytes_accepts_a_real_pdf() {
        assert!(validate_pdf_bytes(&minimal_pdf_bytes(1)).is_ok());
    }

    #[test]
    fn is_encrypted_is_false_for_a_plain_pdf() {
        assert!(!is_encrypted(&minimal_pdf_bytes(1)).unwrap());
    }

    #[test]
    fn pdf_quick_info_reports_the_real_page_count() {
        let info = pdf_quick_info(minimal_pdf_bytes(4)).unwrap();
        assert_eq!(info.page_count, 4);
        assert!(!info.encrypted);
    }

    #[test]
    fn pdf_quick_info_rejects_a_non_pdf() {
        assert!(pdf_quick_info(b"nope".to_vec()).is_err());
    }

    #[test]
    fn sanitize_file_name_falls_back_when_empty() {
        assert_eq!(sanitize_file_name("", "pdf"), "output.pdf");
    }

    #[test]
    fn sanitize_file_name_appends_extension_when_missing() {
        assert_eq!(
            sanitize_file_name("my-merged-file", "pdf"),
            "my-merged-file.pdf"
        );
    }

    #[test]
    fn sanitize_file_name_strips_path_separators() {
        // Path separators are stripped entirely, so a `..` sequence
        // becomes an ordinary — if odd-looking — single filename
        // component, never a distinct ".." path segment; `PathBuf::join`
        // only special-cases ".."/"." when they appear as their own
        // component between separators, so no separator surviving is the
        // actual security property (verified below), not literal
        // absence of the two-character substring "..".
        let sanitized = sanitize_file_name("../../etc/passwd", "pdf");
        assert!(!sanitized.contains('/'));
        assert!(!sanitized.contains('\\'));
        let job_dir = std::path::Path::new("/app-data/document_tools_output/some-job-id");
        let resolved = job_dir.join(&sanitized);
        assert!(resolved.starts_with(job_dir));
    }
}
