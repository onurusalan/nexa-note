//! Phase 2C1: local image attachment storage.
//!
//! All actual filesystem I/O for attachments happens here, in Rust,
//! instead of through any `fs:*`/`dialog:*` capability granted to the
//! frontend — the frontend has zero filesystem permission scope for
//! attachments. Every import source (BlockNote's own upload panel, drag-
//! and-drop, clipboard paste) delivers a browser `File`/`Blob`; the
//! frontend reads its bytes with the standard `File.arrayBuffer()` Web API
//! and hands them to `import_attachment_from_bytes` below, which is a
//! plain Rust function (not gated by the ACL permission system the way
//! JS-invoked plugin calls are) doing the validate/hash/store work with
//! the same trust level as the rest of the application. See
//! docs/ATTACHMENT_ARCHITECTURE.md "Filesystem Access Model" for the full
//! rationale.

use image::GenericImageView;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs;
use std::io::Write;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

/// 25 MB — see docs/ATTACHMENT_ARCHITECTURE.md "Size and Dimension Limits".
const MAX_FILE_SIZE_BYTES: u64 = 25 * 1024 * 1024;
const MAX_DIMENSION: u32 = 20_000;
/// A generous but bounded cap independent of width/height limits alone,
/// so a pathological e.g. 20000x20000 1-bit-deep image can't slip through
/// on dimensions while still being enormous in decoded memory.
const MAX_TOTAL_PIXELS: u64 = 100_000_000;

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentImportResult {
    pub relative_path: String,
    pub mime_type: String,
    pub size_bytes: u64,
    pub sha256: String,
    pub width: u32,
    pub height: u32,
    pub original_name: Option<String>,
}

fn hex_encode(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{:02x}", b)).collect()
}

fn app_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map_err(|_| "attachment_permission_failure".to_string())
}

fn attachments_root(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app_data_dir(app)?.join("attachments"))
}

fn images_root(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(attachments_root(app)?.join("images"))
}

/// Validates real file content (not extension, not any caller-supplied
/// MIME) via `image`'s format sniff + full decode, computes the SHA-256 of
/// the exact bytes, and writes them into the hash-sharded attachment tree
/// under `images_root` (`<images_root>/<hash[0:2]>/<hash[2:4]>/<hash>.<ext>`),
/// writing to a random staging file first and only finalizing (rename)
/// after the full write succeeds — see docs/ATTACHMENT_ARCHITECTURE.md
/// "Import Pipeline". Identical bytes always resolve to the identical
/// final path, so a second import of the same image reuses the file on
/// disk instead of duplicating it; the staging copy is discarded in that
/// case.
///
/// Takes a plain `images_root: &Path` rather than an `AppHandle` so this
/// core logic is unit-testable against a real temp directory with no
/// Tauri runtime/mocking needed — see the `tests` module below. The
/// `#[tauri::command]` wrapper (`import_attachment_from_bytes`) is the
/// only place that resolves the real app data directory.
fn store_image_bytes_in(
    images_root: &std::path::Path,
    bytes: Vec<u8>,
    original_name: Option<String>,
) -> Result<AttachmentImportResult, String> {
    if bytes.is_empty() {
        return Err("invalid_image".to_string());
    }
    if bytes.len() as u64 > MAX_FILE_SIZE_BYTES {
        return Err("image_too_large".to_string());
    }

    let format = image::guess_format(&bytes).map_err(|_| "unsupported_image_type".to_string())?;
    let (mime_type, ext) = match format {
        image::ImageFormat::Png => ("image/png", "png"),
        image::ImageFormat::Jpeg => ("image/jpeg", "jpg"),
        image::ImageFormat::Gif => ("image/gif", "gif"),
        image::ImageFormat::WebP => ("image/webp", "webp"),
        _ => return Err("unsupported_image_type".to_string()),
    };

    // A full decode (not just a magic-number sniff) confirms the bytes are
    // a genuinely valid, renderable image and yields real dimensions.
    let decoded = image::load_from_memory_with_format(&bytes, format)
        .map_err(|_| "invalid_image".to_string())?;
    let (width, height) = decoded.dimensions();
    if width == 0 || height == 0 || width > MAX_DIMENSION || height > MAX_DIMENSION {
        return Err("invalid_image".to_string());
    }
    if (width as u64) * (height as u64) > MAX_TOTAL_PIXELS {
        return Err("invalid_image".to_string());
    }

    let mut hasher = Sha256::new();
    hasher.update(&bytes);
    let hash_hex = hex_encode(&hasher.finalize());

    let staging = images_root.join("staging");
    fs::create_dir_all(&staging).map_err(|_| "attachment_write_failure".to_string())?;

    let staging_path = staging.join(format!("{}.tmp", uuid::Uuid::new_v4()));
    {
        let mut file =
            fs::File::create(&staging_path).map_err(|_| "attachment_write_failure".to_string())?;
        if let Err(_err) = file.write_all(&bytes) {
            let _ = fs::remove_file(&staging_path);
            return Err("attachment_write_failure".to_string());
        }
        let _ = file.sync_all();
    }

    let prefix1 = &hash_hex[0..2];
    let prefix2 = &hash_hex[2..4];
    let final_dir = images_root.join(prefix1).join(prefix2);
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

    let relative_path = format!(
        "attachments/images/{}/{}/{}.{}",
        prefix1, prefix2, hash_hex, ext
    );

    Ok(AttachmentImportResult {
        relative_path,
        mime_type: mime_type.to_string(),
        size_bytes: bytes.len() as u64,
        sha256: hash_hex,
        width,
        height,
        original_name,
    })
}

/// Imports raw image bytes delivered directly over IPC. This is the single
/// unified entry point for every import source (BlockNote's own upload
/// panel — a standard `<input type="file">`, which WKWebView delegates to
/// the real native macOS Open panel, so no separate Tauri dialog plugin is
/// needed — drag-and-drop, and clipboard paste): all three deliver a
/// browser `File`/`Blob` in JS with no on-disk path to canonicalize, so
/// bytes are read in JS (`file.arrayBuffer()`) and handed to Rust directly.
/// See docs/ATTACHMENT_ARCHITECTURE.md "Import Pipeline".
#[tauri::command]
pub fn import_attachment_from_bytes(
    app: AppHandle,
    bytes: Vec<u8>,
    original_name: Option<String>,
) -> Result<AttachmentImportResult, String> {
    store_image_bytes_in(&images_root(&app)?, bytes, original_name)
}

/// Reveals a stored attachment in Finder. `relative_path` must be a value
/// this application itself produced (the caller's contract — see
/// `src/lib/attachments/attachmentService.ts` — is to only ever pass a
/// `relative_path` just read back from the attachment repository, never a
/// value parsed directly out of page content JSON); this command
/// additionally re-validates independently that the resolved path stays
/// inside the attachments root before doing anything with it, so a
/// corrupted or unexpected value is rejected rather than trusted.
#[tauri::command]
pub fn reveal_attachment_in_finder(app: AppHandle, relative_path: String) -> Result<(), String> {
    let root = attachments_root(&app)?;
    let candidate = app_data_dir(&app)?.join(&relative_path);
    let canonical_root =
        fs::canonicalize(&root).map_err(|_| "attachment_missing_on_disk".to_string())?;
    let canonical_candidate =
        fs::canonicalize(&candidate).map_err(|_| "attachment_missing_on_disk".to_string())?;
    if !canonical_candidate.starts_with(&canonical_root) {
        return Err("invalid_attachment_uri".to_string());
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg("-R")
            .arg(&canonical_candidate)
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

    #[test]
    fn imports_a_valid_png() {
        let root = TempRoot::new();
        let result =
            store_image_bytes_in(root.path(), encode(image::ImageFormat::Png), None).unwrap();
        assert_eq!(result.mime_type, "image/png");
        assert_eq!(result.width, 4);
        assert_eq!(result.height, 4);
        assert_eq!(result.sha256.len(), 64);
        assert!(root
            .path()
            .join(result.relative_path.replace("attachments/images/", ""))
            .exists());
    }

    #[test]
    fn imports_a_valid_jpeg() {
        let root = TempRoot::new();
        let result =
            store_image_bytes_in(root.path(), encode(image::ImageFormat::Jpeg), None).unwrap();
        assert_eq!(result.mime_type, "image/jpeg");
    }

    #[test]
    fn imports_a_valid_gif() {
        let root = TempRoot::new();
        let result =
            store_image_bytes_in(root.path(), encode(image::ImageFormat::Gif), None).unwrap();
        assert_eq!(result.mime_type, "image/gif");
    }

    #[test]
    fn imports_a_valid_webp() {
        let root = TempRoot::new();
        let result =
            store_image_bytes_in(root.path(), encode(image::ImageFormat::WebP), None).unwrap();
        assert_eq!(result.mime_type, "image/webp");
    }

    #[test]
    fn rejects_an_empty_file() {
        let root = TempRoot::new();
        let err = store_image_bytes_in(root.path(), vec![], None).unwrap_err();
        assert_eq!(err, "invalid_image");
    }

    #[test]
    fn rejects_oversized_input() {
        let root = TempRoot::new();
        let bytes = vec![0u8; (MAX_FILE_SIZE_BYTES + 1) as usize];
        let err = store_image_bytes_in(root.path(), bytes, None).unwrap_err();
        assert_eq!(err, "image_too_large");
    }

    #[test]
    fn rejects_content_that_is_not_a_real_image_regardless_of_claimed_name() {
        let root = TempRoot::new();
        let bytes = b"this is not an image, just text pretending to be one".to_vec();
        let err = store_image_bytes_in(root.path(), bytes, Some("totally-a-photo.png".to_string()))
            .unwrap_err();
        assert_eq!(err, "unsupported_image_type");
    }

    #[test]
    fn rejects_truncated_png_that_has_a_valid_magic_number_but_wont_decode() {
        let root = TempRoot::new();
        let mut bytes = encode(image::ImageFormat::Png);
        bytes.truncate(20); // keep the PNG signature, drop the rest
        let err = store_image_bytes_in(root.path(), bytes, None).unwrap_err();
        assert_eq!(err, "invalid_image");
    }

    #[test]
    fn computes_the_real_sha256_of_the_bytes() {
        let root = TempRoot::new();
        let bytes = encode(image::ImageFormat::Png);
        let mut hasher = Sha256::new();
        hasher.update(&bytes);
        let expected = hex_encode(&hasher.finalize());

        let result = store_image_bytes_in(root.path(), bytes, None).unwrap();
        assert_eq!(result.sha256, expected);
    }

    #[test]
    fn relative_path_is_hash_sharded_and_contains_no_original_filename() {
        let root = TempRoot::new();
        let result = store_image_bytes_in(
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
        let result = store_image_bytes_in(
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

        let first = store_image_bytes_in(root.path(), bytes.clone(), None).unwrap();
        let second = store_image_bytes_in(root.path(), bytes, None).unwrap();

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

        store_image_bytes_in(root.path(), encode(image::ImageFormat::Png), None).unwrap();

        assert!(sentinel.exists());
    }

    #[test]
    fn different_images_produce_different_relative_paths() {
        let root = TempRoot::new();
        let a = store_image_bytes_in(root.path(), encode(image::ImageFormat::Png), None).unwrap();
        let different: ImageBuffer<Rgba<u8>, Vec<u8>> =
            ImageBuffer::from_fn(4, 4, |_, _| Rgba([9, 9, 9, 255]));
        let mut different_bytes = Vec::new();
        different
            .write_to(
                &mut Cursor::new(&mut different_bytes),
                image::ImageFormat::Png,
            )
            .unwrap();
        let b = store_image_bytes_in(root.path(), different_bytes, None).unwrap();

        assert_ne!(a.relative_path, b.relative_path);
    }
}
