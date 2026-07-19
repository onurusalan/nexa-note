//! Text-focused PDF to DOCX — extracts real selectable text, page by
//! page, and writes a genuinely valid, editable `.docx` via a small
//! hand-built OOXML writer (the same `zip`-crate-based technique
//! `libreoffice.rs`'s self-test already uses and proved works with a
//! real LibreOffice open/convert round-trip) — **no new dependency**,
//! deliberately: this session already rejected one dependency
//! (`printpdf`) for unnecessary weight, and the OOXML this tool needs
//! to produce (paragraphs, page breaks) is simple enough that a
//! full-featured DOCX-generation crate would be strictly more than
//! what's needed. See docs/PDF_TO_DOCX.md.
//!
//! **Explicitly not attempted**: perfect layout, fonts, tables, images,
//! forms, or annotations — this tool's entire purpose is recovering
//! *editable text*, not reproducing appearance. The label
//! "PDF to editable DOCX — text focused" must always accompany this
//! feature in the UI.

use super::{
    load_pdf, sanitize_output_stem, validate_pdf_bytes, write_job_output, DocumentToolOutput,
};
use lopdf::Document;

fn escape_xml(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

/// One paragraph's worth of OOXML for a single line of extracted text.
fn paragraph_xml(line: &str) -> String {
    format!(
        "<w:p><w:r><w:t xml:space=\"preserve\">{}</w:t></w:r></w:p>",
        escape_xml(line)
    )
}

const PAGE_BREAK_XML: &str = "<w:p><w:r><w:br w:type=\"page\"/></w:r></w:p>";

/// Builds `word/document.xml`'s body from one page's raw extracted
/// text — split into lines (extract_text already inserts real line
/// breaks from the content stream's own text-positioning operators),
/// each becoming its own paragraph. Blank lines are skipped so the
/// output isn't dominated by empty paragraphs.
fn page_text_to_paragraphs(text: &str) -> String {
    text.lines()
        .map(|line| line.trim_end())
        .filter(|line| !line.is_empty())
        .map(paragraph_xml)
        .collect::<Vec<_>>()
        .join("")
}

fn build_docx(pages_text: &[String]) -> Result<Vec<u8>, String> {
    use std::io::Write;
    use zip::write::SimpleFileOptions;
    use zip::{CompressionMethod, ZipWriter};

    let mut body = String::new();
    for (index, page_text) in pages_text.iter().enumerate() {
        if index > 0 {
            body.push_str(PAGE_BREAK_XML);
        }
        body.push_str(&page_text_to_paragraphs(page_text));
    }
    // A real document must have at least one paragraph, even an empty
    // one — an entirely empty <w:body> is technically still valid, but
    // an explicit empty paragraph is friendlier to editors expecting a
    // cursor position.
    if body.is_empty() {
        body.push_str("<w:p/>");
    }

    let document_xml = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n\
<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\">\
<w:body>{body}<w:sectPr/></w:body></w:document>"
    );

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
            .write_all(document_xml.as_bytes())
            .map_err(|_| "document_tools_write_failure".to_string())?;

        writer
            .finish()
            .map_err(|_| "document_tools_write_failure".to_string())?;
    }

    // Validate before returning: a real ZIP that really opens, with the
    // parts a DOCX reader requires actually present.
    let cursor = std::io::Cursor::new(&buffer);
    let mut archive =
        zip::ZipArchive::new(cursor).map_err(|_| "document_tools_write_failure".to_string())?;
    let names: Vec<String> = (0..archive.len())
        .map(|i| archive.by_index(i).map(|f| f.name().to_string()))
        .collect::<Result<_, _>>()
        .map_err(|_| "document_tools_write_failure".to_string())?;
    for required in ["[Content_Types].xml", "_rels/.rels", "word/document.xml"] {
        if !names.iter().any(|n| n == required) {
            return Err("document_tools_write_failure".to_string());
        }
    }

    Ok(buffer)
}

#[derive(serde::Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum PdfToDocxResult {
    Converted { output: DocumentToolOutput },
    ScannedPdfDetected,
}

#[tauri::command]
pub fn pdf_to_docx(
    app: tauri::AppHandle,
    bytes: Vec<u8>,
    output_file_name: String,
) -> Result<PdfToDocxResult, String> {
    validate_pdf_bytes(&bytes)?;
    if super::is_encrypted(&bytes)? {
        return Err("encrypted_pdf_not_supported".to_string());
    }
    let doc = load_pdf(&bytes)?;
    let page_numbers: Vec<u32> = doc.get_pages().keys().copied().collect();
    if page_numbers.is_empty() {
        return Err("invalid_pdf".to_string());
    }

    let pages_text: Vec<String> = page_numbers
        .iter()
        .map(|&page| doc.extract_text(&[page]).unwrap_or_default())
        .collect();

    let has_any_text = pages_text.iter().any(|t| !t.trim().is_empty());
    if !has_any_text {
        return Ok(PdfToDocxResult::ScannedPdfDetected);
    }

    let docx_bytes = build_docx(&pages_text)?;
    let file_name = format!("{}.docx", sanitize_output_stem(&output_file_name));
    let output = write_job_output(&app, &docx_bytes, &file_name, "docx")?;
    Ok(PdfToDocxResult::Converted { output })
}

/// Real, bounded per-page selectable-text density — reused by the
/// frontend's own "this PDF appears scanned" preview warning (shown
/// *before* conversion, not just as a post-hoc result) via a separate,
/// lighter command so a huge PDF isn't fully converted just to preview
/// this.
#[tauri::command]
pub fn pdf_scanned_page_summary(bytes: Vec<u8>) -> Result<(u32, u32), String> {
    validate_pdf_bytes(&bytes)?;
    if super::is_encrypted(&bytes)? {
        return Err("encrypted_pdf_not_supported".to_string());
    }
    let doc: Document = load_pdf(&bytes)?;
    let page_numbers: Vec<u32> = doc.get_pages().keys().copied().collect();
    let total = page_numbers.len() as u32;
    let with_text = page_numbers
        .iter()
        .filter(|&&page| {
            doc.extract_text(&[page])
                .map(|t| !t.trim().is_empty())
                .unwrap_or(false)
        })
        .count() as u32;
    Ok((with_text, total))
}

#[cfg(test)]
mod tests {
    use super::*;
    use lopdf::{dictionary, Object};

    fn pdf_with_pages(pages: &[Option<&str>]) -> Vec<u8> {
        let mut doc = Document::with_version("1.5");
        let mut kids = Vec::new();
        let pages_id = doc.new_object_id();
        for text in pages {
            let mut page_dict = dictionary! {
                "Type" => "Page",
                "Parent" => pages_id,
                "MediaBox" => vec![0.into(), 0.into(), 595.into(), 842.into()],
            };
            if let Some(text) = text {
                let font_id = doc.add_object(dictionary! {
                    "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Helvetica",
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
            Object::Dictionary(dictionary! { "Type" => "Pages", "Kids" => kids.clone(), "Count" => kids.len() as u32 }),
        );
        let catalog_id = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => pages_id });
        doc.trailer.set("Root", catalog_id);
        doc.max_id = doc.objects.len() as u32;
        let mut bytes = Vec::new();
        doc.save_to(&mut bytes).unwrap();
        bytes
    }

    #[test]
    fn escapes_xml_special_characters() {
        assert_eq!(
            escape_xml("A & B < C > \"D\""),
            "A &amp; B &lt; C &gt; &quot;D&quot;"
        );
    }

    #[test]
    fn builds_a_valid_docx_with_required_parts() {
        let bytes = build_docx(&["Hello World".to_string()]).unwrap();
        assert_eq!(&bytes[0..4], b"PK\x03\x04");
        let cursor = std::io::Cursor::new(&bytes);
        let mut archive = zip::ZipArchive::new(cursor).unwrap();
        let names: Vec<String> = (0..archive.len())
            .map(|i| archive.by_index(i).unwrap().name().to_string())
            .collect();
        assert!(names.contains(&"word/document.xml".to_string()));
    }

    #[test]
    fn embeds_real_extracted_text_in_document_xml() {
        let bytes = build_docx(&["Hello NexaNote".to_string()]).unwrap();
        let cursor = std::io::Cursor::new(&bytes);
        let mut archive = zip::ZipArchive::new(cursor).unwrap();
        let mut doc_xml = String::new();
        std::io::Read::read_to_string(
            &mut archive.by_name("word/document.xml").unwrap(),
            &mut doc_xml,
        )
        .unwrap();
        assert!(doc_xml.contains("Hello NexaNote"));
    }

    #[test]
    fn inserts_a_page_break_between_pages() {
        let bytes = build_docx(&["Page one".to_string(), "Page two".to_string()]).unwrap();
        let cursor = std::io::Cursor::new(&bytes);
        let mut archive = zip::ZipArchive::new(cursor).unwrap();
        let mut doc_xml = String::new();
        std::io::Read::read_to_string(
            &mut archive.by_name("word/document.xml").unwrap(),
            &mut doc_xml,
        )
        .unwrap();
        assert!(doc_xml.contains("w:type=\"page\""));
    }

    #[test]
    fn converts_a_real_pdf_with_text() {
        let bytes = pdf_with_pages(&[Some("Hello"), Some("World")]);
        let pages_text: Vec<String> = {
            let doc = Document::load_mem(&bytes).unwrap();
            doc.get_pages()
                .keys()
                .map(|&p| doc.extract_text(&[p]).unwrap_or_default())
                .collect()
        };
        assert!(pages_text.iter().any(|t| t.contains("Hello")));
        let docx = build_docx(&pages_text).unwrap();
        assert_eq!(&docx[0..4], b"PK\x03\x04");
    }

    #[test]
    fn detects_a_scanned_pdf_with_no_selectable_text() {
        let bytes = pdf_with_pages(&[None, None]);
        let doc = Document::load_mem(&bytes).unwrap();
        let has_text = doc.get_pages().keys().any(|&p| {
            doc.extract_text(&[p])
                .map(|t| !t.trim().is_empty())
                .unwrap_or(false)
        });
        assert!(!has_text);
    }

    #[test]
    fn rejects_invalid_pdf_bytes() {
        assert!(validate_pdf_bytes(b"not a pdf").is_err());
    }
}
