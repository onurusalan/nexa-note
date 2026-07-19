//! Images to PDF — combines one or more JPEG/PNG/WebP images into a
//! single PDF, one image per page, via direct `lopdf` object
//! construction (no `printpdf` — see docs/DEPENDENCIES.md for why that
//! dependency was rejected).
//!
//! Each image becomes a PDF `Image` XObject on its own page. At
//! `quality == "lossless"`, every image (regardless of original format)
//! is embedded as raw RGB8 samples with no filter set, then
//! `Document::compress()` (called once before saving) FlateDecodes it —
//! genuinely lossless, at the cost of PNG/WebP inputs losing whatever
//! compression they already had. At any other quality, every image is
//! re-encoded as a fresh baseline JPEG at that quality and embedded with
//! `/Filter /DCTDecode` — `lopdf`'s own `Stream::compress` only touches
//! streams that don't already have a `/Filter`, so these are left
//! untouched by that same `compress()` call, never double-compressed.

use super::{write_job_output, DocumentToolOutput};
use image::GenericImageView;
use lopdf::{dictionary, Document, Object, Stream};
use tauri::AppHandle;

const MAX_IMAGE_SIZE_BYTES: u64 = 25 * 1024 * 1024; // mirrors attachments.rs
const MAX_DIMENSION: u32 = 20_000; // mirrors attachments.rs
const MAX_TOTAL_PIXELS: u64 = 100_000_000; // mirrors attachments.rs
const MAX_IMAGE_COUNT: usize = 200;

const A4_PT: (f64, f64) = (595.0, 842.0);
const LETTER_PT: (f64, f64) = (612.0, 792.0);
/// Treats 96 image pixels as 1 inch (a common "CSS pixel" assumption) when
/// deriving a page size directly from an image's own dimensions — not a
/// real embedded-DPI read (most images carry none reliably), a documented
/// simplification.
const AUTO_PAGE_DPI: f64 = 96.0;
const PT_PER_INCH: f64 = 72.0;

#[derive(serde::Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PageSizeOption {
    Auto,
    A4,
    Letter,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum OrientationOption {
    Auto,
    Portrait,
    Landscape,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum FitOption {
    Contain,
    Fill,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum QualityOption {
    Lossless,
    High,
    Medium,
    Low,
}

impl QualityOption {
    fn jpeg_quality(&self) -> Option<u8> {
        match self {
            QualityOption::Lossless => None,
            QualityOption::High => Some(90),
            QualityOption::Medium => Some(70),
            QualityOption::Low => Some(50),
        }
    }
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImagesToPdfOptions {
    pub page_size: PageSizeOption,
    pub orientation: OrientationOption,
    pub fit: FitOption,
    pub quality: QualityOption,
}

fn validate_and_decode(bytes: &[u8]) -> Result<image::DynamicImage, String> {
    if bytes.is_empty() {
        return Err("invalid_image".to_string());
    }
    if bytes.len() as u64 > MAX_IMAGE_SIZE_BYTES {
        return Err("image_too_large".to_string());
    }
    let format = image::guess_format(bytes).map_err(|_| "unsupported_image_type".to_string())?;
    if !matches!(
        format,
        image::ImageFormat::Png | image::ImageFormat::Jpeg | image::ImageFormat::WebP
    ) {
        return Err("unsupported_image_type".to_string());
    }
    let decoded = image::load_from_memory_with_format(bytes, format)
        .map_err(|_| "invalid_image".to_string())?;
    let (width, height) = decoded.dimensions();
    if width == 0 || height == 0 || width > MAX_DIMENSION || height > MAX_DIMENSION {
        return Err("invalid_image".to_string());
    }
    if (width as u64) * (height as u64) > MAX_TOTAL_PIXELS {
        return Err("invalid_image".to_string());
    }
    Ok(decoded)
}

/// Page size in points, oriented per `orientation` — `Auto` orientation
/// on a fixed page size (A4/Letter) keeps that size's own default
/// (portrait) unless the image itself is wider than tall, in which case
/// the page is swapped to landscape to match.
fn page_size_points(
    page_size: &PageSizeOption,
    orientation: &OrientationOption,
    image_w: u32,
    image_h: u32,
) -> (f64, f64) {
    let base = match page_size {
        PageSizeOption::Auto => (
            image_w as f64 * PT_PER_INCH / AUTO_PAGE_DPI,
            image_h as f64 * PT_PER_INCH / AUTO_PAGE_DPI,
        ),
        PageSizeOption::A4 => A4_PT,
        PageSizeOption::Letter => LETTER_PT,
    };
    let image_is_landscape = image_w > image_h;
    match orientation {
        OrientationOption::Portrait => (base.0.min(base.1), base.0.max(base.1)),
        OrientationOption::Landscape => (base.0.max(base.1), base.0.min(base.1)),
        OrientationOption::Auto => {
            if matches!(page_size, PageSizeOption::Auto) {
                base
            } else if image_is_landscape {
                (base.0.max(base.1), base.0.min(base.1))
            } else {
                (base.0.min(base.1), base.0.max(base.1))
            }
        }
    }
}

/// Placement (x, y, width, height in points) of the image within the
/// page, per `fit`: `Contain` scales uniformly to fit fully inside the
/// page (centered, letterboxed); `Fill` stretches non-uniformly to
/// exactly cover the page (may distort aspect ratio — a documented
/// trade-off of the simple two-option model this tool exposes).
fn fit_placement(
    fit: &FitOption,
    page_w: f64,
    page_h: f64,
    image_w: u32,
    image_h: u32,
) -> (f64, f64, f64, f64) {
    match fit {
        FitOption::Fill => (0.0, 0.0, page_w, page_h),
        FitOption::Contain => {
            let scale = (page_w / image_w as f64).min(page_h / image_h as f64);
            let w = image_w as f64 * scale;
            let h = image_h as f64 * scale;
            ((page_w - w) / 2.0, (page_h - h) / 2.0, w, h)
        }
    }
}

fn build_image_stream(
    decoded: &image::DynamicImage,
    quality: &QualityOption,
) -> Result<(Stream, u32, u32), String> {
    let (width, height) = decoded.dimensions();
    match quality.jpeg_quality() {
        None => {
            // Lossless: raw RGB8 samples, no filter — `Document::compress()`
            // FlateDecodes this later.
            let rgb = decoded.to_rgb8();
            let dict = dictionary! {
                "Type" => "XObject",
                "Subtype" => "Image",
                "Width" => width as i64,
                "Height" => height as i64,
                "ColorSpace" => "DeviceRGB",
                "BitsPerComponent" => 8,
            };
            Ok((Stream::new(dict, rgb.into_raw()), width, height))
        }
        Some(jpeg_quality) => {
            // Already a JPEG and re-encoding wasn't requested to change
            // anything material beyond quality — but decoding then
            // re-encoding is simplest & safest (guarantees a clean
            // baseline JPEG stream regardless of the original encoder).
            let mut jpeg_bytes: Vec<u8> = Vec::new();
            let rgb = decoded.to_rgb8();
            {
                let mut encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(
                    &mut jpeg_bytes,
                    jpeg_quality,
                );
                encoder
                    .encode(rgb.as_raw(), width, height, image::ExtendedColorType::Rgb8)
                    .map_err(|_| "invalid_image".to_string())?;
            }
            let dict = dictionary! {
                "Type" => "XObject",
                "Subtype" => "Image",
                "Width" => width as i64,
                "Height" => height as i64,
                "ColorSpace" => "DeviceRGB",
                "BitsPerComponent" => 8,
                "Filter" => "DCTDecode",
            };
            Ok((Stream::new(dict, jpeg_bytes), width, height))
        }
    }
}

#[tauri::command]
pub fn images_to_pdf(
    app: AppHandle,
    images: Vec<Vec<u8>>,
    options: ImagesToPdfOptions,
    output_file_name: String,
) -> Result<DocumentToolOutput, String> {
    if images.is_empty() {
        return Err("no_images_selected".to_string());
    }
    if images.len() > MAX_IMAGE_COUNT {
        return Err("too_many_inputs".to_string());
    }

    let mut doc = Document::with_version("1.5");
    let pages_id = doc.new_object_id();
    let mut kids = Vec::with_capacity(images.len());

    for image_bytes in &images {
        let decoded = validate_and_decode(image_bytes)?;
        let (image_w, image_h) = decoded.dimensions();
        let (stream, _, _) = build_image_stream(&decoded, &options.quality)?;
        let image_id = doc.add_object(Object::Stream(stream));

        let (page_w, page_h) =
            page_size_points(&options.page_size, &options.orientation, image_w, image_h);
        let (x, y, w, h) = fit_placement(&options.fit, page_w, page_h, image_w, image_h);

        let resources_id = doc.add_object(dictionary! {
            "XObject" => dictionary! { "Im0" => image_id },
        });
        let content = format!("q {w:.2} 0 0 {h:.2} {x:.2} {y:.2} cm /Im0 Do Q");
        let content_id = doc.add_object(Stream::new(dictionary! {}, content.into_bytes()));

        let page_id = doc.add_object(dictionary! {
            "Type" => "Page",
            "Parent" => pages_id,
            "MediaBox" => vec![0.into(), 0.into(), page_w.into(), page_h.into()],
            "Resources" => resources_id,
            "Contents" => content_id,
        });
        kids.push(Object::Reference(page_id));
    }

    doc.objects.insert(
        pages_id,
        Object::Dictionary(dictionary! {
            "Type" => "Pages",
            "Kids" => kids.clone(),
            "Count" => kids.len() as u32,
        }),
    );
    let catalog_id = doc.add_object(dictionary! {
        "Type" => "Catalog",
        "Pages" => pages_id,
    });
    doc.trailer.set("Root", catalog_id);
    doc.max_id = doc.objects.len() as u32;
    doc.compress();

    let mut out_bytes = Vec::new();
    doc.save_to(&mut out_bytes)
        .map_err(|_| "document_tools_write_failure".to_string())?;
    write_job_output(&app, &out_bytes, &output_file_name, "pdf")
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageBuffer, Rgb};
    use std::io::Cursor;

    fn encode_png(width: u32, height: u32) -> Vec<u8> {
        let img = ImageBuffer::from_fn(width, height, |x, y| {
            Rgb([((x * 7) % 255) as u8, ((y * 3) % 255) as u8, 128])
        });
        let mut bytes = Vec::new();
        img.write_to(&mut Cursor::new(&mut bytes), image::ImageFormat::Png)
            .unwrap();
        bytes
    }

    fn encode_jpeg(width: u32, height: u32) -> Vec<u8> {
        let img = ImageBuffer::from_fn(width, height, |x, y| {
            Rgb([((x * 5) % 255) as u8, ((y * 2) % 255) as u8, 64])
        });
        let mut bytes = Vec::new();
        img.write_to(&mut Cursor::new(&mut bytes), image::ImageFormat::Jpeg)
            .unwrap();
        bytes
    }

    #[test]
    fn rejects_empty_input() {
        assert!(validate_and_decode(&[]).is_err());
    }

    #[test]
    fn decodes_a_valid_png() {
        let bytes = encode_png(20, 10);
        let decoded = validate_and_decode(&bytes).unwrap();
        assert_eq!(decoded.dimensions(), (20, 10));
    }

    #[test]
    fn decodes_a_valid_jpeg() {
        let bytes = encode_jpeg(16, 16);
        assert!(validate_and_decode(&bytes).is_ok());
    }

    #[test]
    fn rejects_non_image_bytes() {
        assert!(validate_and_decode(b"not an image").is_err());
    }

    #[test]
    fn page_size_auto_derives_from_image_dimensions() {
        let (w, h) = page_size_points(&PageSizeOption::Auto, &OrientationOption::Auto, 960, 480);
        assert!((w - 720.0).abs() < 0.01); // 960px / 96dpi * 72pt
        assert!((h - 360.0).abs() < 0.01);
    }

    #[test]
    fn page_size_a4_portrait() {
        let (w, h) = page_size_points(&PageSizeOption::A4, &OrientationOption::Portrait, 100, 100);
        assert_eq!((w, h), A4_PT);
    }

    #[test]
    fn page_size_a4_landscape_swaps_dimensions() {
        let (w, h) = page_size_points(&PageSizeOption::A4, &OrientationOption::Landscape, 100, 100);
        assert_eq!((w, h), (A4_PT.1, A4_PT.0));
    }

    #[test]
    fn contain_fit_centers_and_preserves_aspect_ratio() {
        let (x, y, w, h) = fit_placement(&FitOption::Contain, 200.0, 100.0, 100, 100);
        assert!((w - h).abs() < 0.01); // square image stays square
        assert!(x > 0.0); // centered horizontally within the wider page
        assert_eq!(y, 0.0);
    }

    #[test]
    fn fill_fit_stretches_to_exact_page_size() {
        let (x, y, w, h) = fit_placement(&FitOption::Fill, 200.0, 100.0, 50, 50);
        assert_eq!((x, y, w, h), (0.0, 0.0, 200.0, 100.0));
    }

    #[test]
    fn produces_a_valid_pdf_with_one_page_per_image() {
        let mut doc = Document::with_version("1.5");
        let pages_id = doc.new_object_id();
        let mut kids = Vec::new();
        for bytes in [encode_png(10, 10), encode_jpeg(10, 10)] {
            let decoded = validate_and_decode(&bytes).unwrap();
            let (stream, _, _) = build_image_stream(&decoded, &QualityOption::Lossless).unwrap();
            let image_id = doc.add_object(Object::Stream(stream));
            let resources_id =
                doc.add_object(dictionary! { "XObject" => dictionary! { "Im0" => image_id } });
            let content_id = doc.add_object(Stream::new(dictionary! {}, b"q Q".to_vec()));
            let page_id = doc.add_object(dictionary! {
                "Type" => "Page",
                "Parent" => pages_id,
                "MediaBox" => vec![0.into(), 0.into(), 100.into(), 100.into()],
                "Resources" => resources_id,
                "Contents" => content_id,
            });
            kids.push(Object::Reference(page_id));
        }
        doc.objects.insert(
            pages_id,
            Object::Dictionary(dictionary! { "Type" => "Pages", "Kids" => kids.clone(), "Count" => kids.len() as u32 }),
        );
        let catalog_id = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => pages_id });
        doc.trailer.set("Root", catalog_id);
        doc.max_id = doc.objects.len() as u32;
        doc.compress();
        let mut bytes = Vec::new();
        doc.save_to(&mut bytes).unwrap();
        let reopened = Document::load_mem(&bytes).unwrap();
        assert_eq!(reopened.get_pages().len(), 2);
    }
}
