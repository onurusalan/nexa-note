//! PDF metadata inspector — real Info-dictionary fields, page count,
//! encryption state, selectable-text presence, and a page-dimensions
//! summary, without ever touching or exposing an absolute filesystem
//! path (the frontend already only ever hands this bytes, never a
//! path, consistent with every other `document_tools` command).

use super::{load_pdf, validate_pdf_bytes};

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfInfoDto {
    pub page_count: u32,
    pub version: String,
    pub title: Option<String>,
    pub author: Option<String>,
    pub subject: Option<String>,
    pub keywords: Option<String>,
    pub creator: Option<String>,
    pub producer: Option<String>,
    pub creation_date: Option<String>,
    pub modification_date: Option<String>,
    pub encrypted: bool,
    /// `None` when the document is encrypted (no page tree can be
    /// walked without a password, so this can't be determined).
    pub has_selectable_text: Option<bool>,
    /// `(width_pt, height_pt)` of the first page, and whether every
    /// other page shares that exact size — `None` when encrypted.
    pub first_page_size: Option<(f64, f64)>,
    pub uniform_page_size: Option<bool>,
}

fn page_size_points(doc: &lopdf::Document, page_id: lopdf::ObjectId) -> Option<(f64, f64)> {
    let dict = doc.get_dictionary(page_id).ok()?;
    let media_box = dict.get(b"MediaBox").ok()?.as_array().ok()?;
    if media_box.len() != 4 {
        return None;
    }
    let coords: Vec<f64> = media_box
        .iter()
        .filter_map(|o| {
            o.as_float()
                .ok()
                .map(|f| f as f64)
                .or_else(|| o.as_i64().ok().map(|i| i as f64))
        })
        .collect();
    if coords.len() != 4 {
        return None;
    }
    let width = (coords[2] - coords[0]).abs();
    let height = (coords[3] - coords[1]).abs();
    Some((width, height))
}

#[tauri::command]
pub fn pdf_inspect(bytes: Vec<u8>) -> Result<PdfInfoDto, String> {
    validate_pdf_bytes(&bytes)?;
    let metadata =
        lopdf::Document::load_metadata_mem(&bytes).map_err(|_| "invalid_pdf".to_string())?;

    if metadata.encrypted {
        return Ok(PdfInfoDto {
            page_count: metadata.page_count,
            version: metadata.version,
            title: metadata.title,
            author: metadata.author,
            subject: metadata.subject,
            keywords: metadata.keywords,
            creator: metadata.creator,
            producer: metadata.producer,
            creation_date: metadata.creation_date,
            modification_date: metadata.modification_date,
            encrypted: true,
            has_selectable_text: None,
            first_page_size: None,
            uniform_page_size: None,
        });
    }

    // Not encrypted — safe to do a full parse for page dimensions and a
    // real (bounded) selectable-text sample.
    let doc = load_pdf(&bytes)?;
    let pages = doc.get_pages();
    let mut sizes = pages.values().filter_map(|&id| page_size_points(&doc, id));
    let first_page_size = sizes.next();
    let uniform_page_size = first_page_size.map(|first| {
        doc.get_pages()
            .values()
            .filter_map(|&id| page_size_points(&doc, id))
            .all(|size| (size.0 - first.0).abs() < 1.0 && (size.1 - first.1).abs() < 1.0)
    });

    // Sample at most the first 3 pages for a real (not fabricated)
    // selectable-text signal — enough to distinguish a text PDF from a
    // scanned/image-only one without a potentially expensive full-document
    // extraction on a huge PDF.
    let sample_pages: Vec<u32> = pages.keys().take(3).copied().collect();
    let has_selectable_text = doc
        .extract_text(&sample_pages)
        .map(|text| !text.trim().is_empty())
        .unwrap_or(false);

    Ok(PdfInfoDto {
        page_count: metadata.page_count,
        version: metadata.version,
        title: metadata.title,
        author: metadata.author,
        subject: metadata.subject,
        keywords: metadata.keywords,
        creator: metadata.creator,
        producer: metadata.producer,
        creation_date: metadata.creation_date,
        modification_date: metadata.modification_date,
        encrypted: false,
        has_selectable_text: Some(has_selectable_text),
        first_page_size,
        uniform_page_size,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use lopdf::{dictionary, Document, Object};

    fn pdf_with_text(page_count: usize, text: Option<&str>) -> Vec<u8> {
        let mut doc = Document::with_version("1.5");
        let mut kids = Vec::new();
        let pages_id = doc.new_object_id();
        for _ in 0..page_count {
            let mut page_dict = dictionary! {
                "Type" => "Page",
                "Parent" => pages_id,
                "MediaBox" => vec![0.into(), 0.into(), 595.into(), 842.into()],
            };
            if let Some(text) = text {
                let font_id = doc.add_object(dictionary! {
                    "Type" => "Font",
                    "Subtype" => "Type1",
                    "BaseFont" => "Helvetica",
                });
                let resources_id =
                    doc.add_object(dictionary! { "Font" => dictionary! { "F1" => font_id } });
                let content = format!("BT /F1 12 Tf 10 10 Td ({text}) Tj ET");
                let content_id =
                    doc.add_object(lopdf::Stream::new(dictionary! {}, content.into_bytes()));
                page_dict.set("Resources", resources_id);
                page_dict.set("Contents", content_id);
            }
            let page_id = doc.add_object(page_dict);
            kids.push(Object::Reference(page_id));
        }
        doc.objects.insert(
            pages_id,
            Object::Dictionary(
                dictionary! { "Type" => "Pages", "Kids" => kids, "Count" => page_count as u32 },
            ),
        );
        let catalog_id = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => pages_id });
        doc.trailer.set("Root", catalog_id);
        doc.max_id = doc.objects.len() as u32;
        let mut bytes = Vec::new();
        doc.save_to(&mut bytes).unwrap();
        bytes
    }

    #[test]
    fn reports_real_page_count_and_version() {
        let bytes = pdf_with_text(3, None);
        let info = pdf_inspect(bytes).unwrap();
        assert_eq!(info.page_count, 3);
        assert_eq!(info.version, "1.5");
        assert!(!info.encrypted);
    }

    #[test]
    fn detects_selectable_text() {
        let bytes = pdf_with_text(1, Some("Hello NexaNote"));
        let info = pdf_inspect(bytes).unwrap();
        assert_eq!(info.has_selectable_text, Some(true));
    }

    #[test]
    fn detects_absence_of_selectable_text() {
        let bytes = pdf_with_text(1, None);
        let info = pdf_inspect(bytes).unwrap();
        assert_eq!(info.has_selectable_text, Some(false));
    }

    #[test]
    fn reports_page_dimensions() {
        let bytes = pdf_with_text(1, None);
        let info = pdf_inspect(bytes).unwrap();
        let (w, h) = info.first_page_size.unwrap();
        assert!((w - 595.0).abs() < 0.01);
        assert!((h - 842.0).abs() < 0.01);
        assert_eq!(info.uniform_page_size, Some(true));
    }

    #[test]
    fn rejects_invalid_bytes() {
        assert!(pdf_inspect(b"not a pdf".to_vec()).is_err());
    }
}
