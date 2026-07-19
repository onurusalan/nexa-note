//! LibreOffice detection — safe, read-only discovery of a local
//! LibreOffice install at a known macOS application path, never a
//! caller-supplied path (there is no argument to this command at all).
//! No installation, no Homebrew, no download, no sudo — this module
//! only ever *looks*, never modifies anything outside a throwaway
//! temporary directory it creates and removes itself for the self-test.

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;

/// The only path this module will ever execute — a fixed, known macOS
/// application bundle location. Never influenced by any argument from
/// the frontend.
const KNOWN_SOFFICE_PATH: &str = "/Applications/LibreOffice.app/Contents/MacOS/soffice";
const VERSION_TIMEOUT: Duration = Duration::from_secs(10);
const SELF_TEST_TIMEOUT: Duration = Duration::from_secs(30);

#[derive(Serialize, Clone, PartialEq, Eq, Debug)]
#[serde(rename_all = "snake_case")]
pub enum LibreOfficeStatus {
    /// Found, launched `--version` successfully, and (if requested) the
    /// self-test conversion round-tripped a real DOCX to a real PDF.
    Ready,
    /// Not present at the known path.
    Unavailable,
    /// Present, but `--version` failed or its output couldn't be parsed
    /// as a supported version.
    UnsupportedVersion,
    /// Present and versioned, but the self-test conversion failed.
    SelfTestFailed,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibreOfficeInfo {
    pub status: LibreOfficeStatus,
    pub version: Option<String>,
}

/// Resolves the known LibreOffice executable path, verifying it's a
/// regular file that canonicalizes to somewhere still inside
/// `/Applications/LibreOffice.app` (defense against a symlink escape,
/// even though this path is a hardcoded constant, not user input).
fn resolve_soffice_path() -> Option<PathBuf> {
    let candidate = Path::new(KNOWN_SOFFICE_PATH);
    if !candidate.is_file() {
        return None;
    }
    let canonical = std::fs::canonicalize(candidate).ok()?;
    let app_root = std::fs::canonicalize("/Applications/LibreOffice.app").ok()?;
    if !canonical.starts_with(&app_root) {
        return None;
    }
    Some(canonical)
}

fn run_with_timeout(mut command: Command, timeout: Duration) -> Option<std::process::Output> {
    use std::sync::mpsc;
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let output = command.output();
        let _ = tx.send(output);
    });
    rx.recv_timeout(timeout).ok()?.ok()
}

fn parse_version(stdout: &[u8]) -> Option<String> {
    let text = String::from_utf8_lossy(stdout);
    // Real `soffice --version` output looks like "LibreOffice 7.6.4.1 ...".
    text.split_whitespace()
        .find(|token| token.chars().next().is_some_and(|c| c.is_ascii_digit()))
        .map(|s| s.to_string())
}

/// A minimal, genuinely valid DOCX — just enough for LibreOffice to
/// open and convert: `[Content_Types].xml`, `_rels/.rels`, and
/// `word/document.xml` with one paragraph of real text. Built with the
/// `zip` crate already a dependency (`CompressionMethod::Stored` needs
/// no codec feature).
fn build_minimal_docx() -> Result<Vec<u8>, String> {
    use std::io::Write;
    use zip::write::SimpleFileOptions;
    use zip::{CompressionMethod, ZipWriter};

    let mut buffer = Vec::new();
    {
        let cursor = std::io::Cursor::new(&mut buffer);
        let mut writer = ZipWriter::new(cursor);
        let options = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);

        writer
            .start_file("[Content_Types].xml", options)
            .map_err(|_| "document_tools_write_failure".to_string())?;
        writer
            .write_all(
                br#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>"#,
            )
            .map_err(|_| "document_tools_write_failure".to_string())?;

        writer
            .start_file("_rels/.rels", options)
            .map_err(|_| "document_tools_write_failure".to_string())?;
        writer
            .write_all(
                br#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>"#,
            )
            .map_err(|_| "document_tools_write_failure".to_string())?;

        writer
            .start_file("word/document.xml", options)
            .map_err(|_| "document_tools_write_failure".to_string())?;
        writer
            .write_all(
                br#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:r><w:t>NexaNote LibreOffice self-test</w:t></w:r></w:p>
  </w:body>
</w:document>"#,
            )
            .map_err(|_| "document_tools_write_failure".to_string())?;

        writer
            .finish()
            .map_err(|_| "document_tools_write_failure".to_string())?;
    }
    Ok(buffer)
}

/// Runs a real, disposable conversion: writes the minimal DOCX above to
/// a fresh temp directory, invokes `soffice --headless --convert-to pdf`
/// with an isolated `-env:UserInstallation` profile (so it never
/// touches the real user's LibreOffice profile), and verifies the
/// output is a real, non-empty, `%PDF-`-signed file — then removes the
/// entire temp directory regardless of outcome.
fn run_self_test(soffice_path: &Path) -> bool {
    let temp_dir =
        std::env::temp_dir().join(format!("nexanote-lo-selftest-{}", uuid::Uuid::new_v4()));
    let profile_dir = temp_dir.join("profile");
    let result = (|| -> Option<bool> {
        std::fs::create_dir_all(&temp_dir).ok()?;
        std::fs::create_dir_all(&profile_dir).ok()?;
        let docx_bytes = build_minimal_docx().ok()?;
        let docx_path = temp_dir.join("selftest.docx");
        std::fs::write(&docx_path, docx_bytes).ok()?;

        let mut command = Command::new(soffice_path);
        command
            .arg("--headless")
            .arg("--norestore")
            .arg(format!(
                "-env:UserInstallation=file://{}",
                profile_dir.display()
            ))
            .arg("--convert-to")
            .arg("pdf")
            .arg("--outdir")
            .arg(&temp_dir)
            .arg(&docx_path)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());

        run_with_timeout(command, SELF_TEST_TIMEOUT)?;

        let pdf_path = temp_dir.join("selftest.pdf");
        let pdf_bytes = std::fs::read(&pdf_path).ok()?;
        Some(pdf_bytes.len() > 5 && &pdf_bytes[0..5] == b"%PDF-")
    })();

    let _ = std::fs::remove_dir_all(&temp_dir);
    result.unwrap_or(false)
}

#[tauri::command]
pub fn check_libreoffice_availability(run_self_test_flag: bool) -> LibreOfficeInfo {
    let Some(path) = resolve_soffice_path() else {
        return LibreOfficeInfo {
            status: LibreOfficeStatus::Unavailable,
            version: None,
        };
    };

    let mut version_command = Command::new(&path);
    version_command
        .arg("--version")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    let Some(output) = run_with_timeout(version_command, VERSION_TIMEOUT) else {
        return LibreOfficeInfo {
            status: LibreOfficeStatus::UnsupportedVersion,
            version: None,
        };
    };
    let Some(version) = parse_version(&output.stdout) else {
        return LibreOfficeInfo {
            status: LibreOfficeStatus::UnsupportedVersion,
            version: None,
        };
    };

    if run_self_test_flag && !run_self_test(&path) {
        return LibreOfficeInfo {
            status: LibreOfficeStatus::SelfTestFailed,
            version: Some(version),
        };
    }

    LibreOfficeInfo {
        status: LibreOfficeStatus::Ready,
        version: Some(version),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_a_real_version_string() {
        let stdout = b"LibreOffice 7.6.4.1 40(Build:1)\n";
        assert_eq!(parse_version(stdout), Some("7.6.4.1".to_string()));
    }

    #[test]
    fn returns_none_for_unparseable_output() {
        assert_eq!(parse_version(b"garbage output with no version"), None);
    }

    #[test]
    fn builds_a_real_docx_zip_with_required_parts() {
        let bytes = build_minimal_docx().unwrap();
        // A real ZIP local file header signature.
        assert_eq!(&bytes[0..4], b"PK\x03\x04");
        let cursor = std::io::Cursor::new(&bytes);
        let mut archive = zip::ZipArchive::new(cursor).unwrap();
        let names: Vec<String> = (0..archive.len())
            .map(|i| archive.by_index(i).unwrap().name().to_string())
            .collect();
        assert!(names.contains(&"word/document.xml".to_string()));
        assert!(names.contains(&"_rels/.rels".to_string()));
        assert!(names.contains(&"[Content_Types].xml".to_string()));
    }

    #[test]
    fn reports_unavailable_when_not_installed_at_the_known_path() {
        // On this development machine LibreOffice is confirmed absent
        // (see docs/SESSION_HANDOFF.md) — this real, not mocked, check
        // documents that finding directly in a test.
        if resolve_soffice_path().is_none() {
            let info = check_libreoffice_availability(false);
            assert_eq!(info.status, LibreOfficeStatus::Unavailable);
            assert!(info.version.is_none());
        }
    }
}
