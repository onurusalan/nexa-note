//! Page to DOCX — renders the same structured draw plan
//! `page_to_pdf.rs` consumes (`src/lib/pageExport/pdfDrawPlan.ts` is
//! genuinely format-agnostic: "heading"/"paragraph"/"bullet"/etc. ops,
//! never anything PDF-specific) into a real, valid, editable `.docx`
//! via the same hand-built OOXML/`zip`-crate technique
//! `pdf_to_docx.rs` already established — no new dependency.
//!
//! **Honest, documented limitations** (same spirit as `pdf_to_docx.rs`'s
//! own "text-focused, not pixel-perfect" label): list markers (bullets,
//! numbers, checkboxes) are literal text prefixes, not native Word
//! numbering (`numbering.xml` + `w:numPr`) — visually correct, but not
//! a "real" auto-renumbering Word list if edited afterward. Headings
//! are bold/larger direct run formatting, not named paragraph styles
//! (no `styles.xml` is written) — visually distinguishable, but not
//! selectable as "Heading 1" in Word's style picker. Tables use even
//! column widths. See docs/PAGE_TO_DOCX_EXPORT.md.

use super::page_to_pdf::{DrawOp, Run};
use super::{write_job_output, DocumentToolOutput};
use image::GenericImageView;

const EMU_PER_PIXEL_AT_96_DPI: i64 = 9525;
const MAX_CONTENT_WIDTH_EMU: i64 = 5_486_400; // 6 inches
const TWIPS_PER_INDENT_LEVEL: i64 = 360; // 0.25 inch per nesting level
const MAX_IMAGE_BYTES: usize = 25 * 1024 * 1024;
const MAX_OPS: usize = 20_000;

fn escape_xml(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

struct Relationship {
    id: String,
    kind: &'static str,
    target: String,
    external: bool,
}

struct MediaFile {
    file_name: String,
    bytes: Vec<u8>,
}

/// Accumulates real, valid content while walking the draw plan —
/// document body XML, `word/_rels/document.xml.rels` relationships
/// (hyperlinks and images share one relationship id space, scoped to
/// this one part, distinct from the package-level `_rels/.rels`), and
/// `word/media/*` files for every embedded image.
struct DocxBuilder {
    body: String,
    relationships: Vec<Relationship>,
    media: Vec<MediaFile>,
}

impl DocxBuilder {
    fn new() -> Self {
        Self {
            body: String::new(),
            relationships: Vec::new(),
            media: Vec::new(),
        }
    }

    fn next_rid(&self) -> String {
        format!("rId{}", self.relationships.len() + 1)
    }

    fn add_hyperlink_relationship(&mut self, url: &str) -> String {
        let id = self.next_rid();
        self.relationships.push(Relationship {
            id: id.clone(),
            kind: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink",
            target: url.to_string(),
            external: true,
        });
        id
    }

    fn add_image_relationship(&mut self, bytes: &[u8]) -> Result<(String, i64, i64), String> {
        if bytes.len() > MAX_IMAGE_BYTES {
            return Err("image_too_large".to_string());
        }
        let decoded = image::load_from_memory(bytes).map_err(|_| "invalid_image".to_string())?;
        let (w, h) = decoded.dimensions();
        if w == 0 || h == 0 {
            return Err("invalid_image".to_string());
        }
        let png_bytes = {
            let mut out = Vec::new();
            decoded
                .write_to(&mut std::io::Cursor::new(&mut out), image::ImageFormat::Png)
                .map_err(|_| "invalid_image".to_string())?;
            out
        };
        let index = self.media.len() + 1;
        let file_name = format!("image{index}.png");
        self.media.push(MediaFile {
            file_name: file_name.clone(),
            bytes: png_bytes,
        });

        let id = self.next_rid();
        self.relationships.push(Relationship {
            id: id.clone(),
            kind: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image",
            target: format!("media/{file_name}"),
            external: false,
        });

        let mut width_emu = w as i64 * EMU_PER_PIXEL_AT_96_DPI;
        let mut height_emu = h as i64 * EMU_PER_PIXEL_AT_96_DPI;
        if width_emu > MAX_CONTENT_WIDTH_EMU {
            let scale = MAX_CONTENT_WIDTH_EMU as f64 / width_emu as f64;
            width_emu = MAX_CONTENT_WIDTH_EMU;
            height_emu = (height_emu as f64 * scale) as i64;
        }
        Ok((id, width_emu, height_emu))
    }

    fn push_runs_xml(&mut self, runs: &[Run], bold_override: bool) {
        for run in runs {
            let bold = run.bold || bold_override;
            let mut rpr = String::new();
            if bold {
                rpr.push_str("<w:b/>");
            }
            if run.italic {
                rpr.push_str("<w:i/>");
            }
            if run.code {
                rpr.push_str("<w:rFonts w:ascii=\"Courier New\" w:hAnsi=\"Courier New\"/>");
            }
            if let Some(url) = &run.link {
                rpr.push_str("<w:color w:val=\"1155CC\"/><w:u w:val=\"single\"/>");
                let rid = self.add_hyperlink_relationship(url);
                self.body.push_str(&format!(
                    "<w:hyperlink r:id=\"{rid}\"><w:r><w:rPr>{rpr}</w:rPr><w:t xml:space=\"preserve\">{}</w:t></w:r></w:hyperlink>",
                    escape_xml(&run.text),
                ));
            } else {
                self.body.push_str(&format!(
                    "<w:r><w:rPr>{rpr}</w:rPr><w:t xml:space=\"preserve\">{}</w:t></w:r>",
                    escape_xml(&run.text),
                ));
            }
        }
    }

    fn push_paragraph(
        &mut self,
        runs: &[Run],
        indent_twips: i64,
        bold_override: bool,
        shading: Option<&str>,
    ) {
        let mut ppr = String::new();
        if indent_twips > 0 {
            ppr.push_str(&format!("<w:ind w:left=\"{indent_twips}\"/>"));
        }
        if let Some(color) = shading {
            ppr.push_str(&format!("<w:shd w:val=\"clear\" w:fill=\"{color}\"/>"));
        }
        self.body.push_str(&format!("<w:p><w:pPr>{ppr}</w:pPr>"));
        if runs.is_empty() {
            self.body.push_str("<w:r><w:t/></w:r>");
        } else {
            self.push_runs_xml(runs, bold_override);
        }
        self.body.push_str("</w:p>");
    }

    fn push_heading(&mut self, level: u8, runs: &[Run]) {
        let size_half_points = match level {
            1 => "44",
            2 => "36",
            3 => "30",
            _ => "26",
        };
        self.body
            .push_str("<w:p><w:pPr><w:spacing w:before=\"240\" w:after=\"120\"/></w:pPr>");
        for run in runs {
            self.body.push_str(&format!(
                "<w:r><w:rPr><w:b/><w:sz w:val=\"{size_half_points}\"/></w:rPr><w:t xml:space=\"preserve\">{}</w:t></w:r>",
                escape_xml(&run.text),
            ));
        }
        self.body.push_str("</w:p>");
    }

    fn push_image(&mut self, bytes: &[u8]) -> Result<(), String> {
        let (rid, width_emu, height_emu) = self.add_image_relationship(bytes)?;
        self.body.push_str(&format!(
            "<w:p><w:r><w:drawing><wp:inline distT=\"0\" distB=\"0\" distL=\"0\" distR=\"0\">\
<wp:extent cx=\"{width_emu}\" cy=\"{height_emu}\"/>\
<wp:docPr id=\"1\" name=\"Image\"/>\
<a:graphic xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\">\
<a:graphicData uri=\"http://schemas.openxmlformats.org/drawingml/2006/picture\">\
<pic:pic xmlns:pic=\"http://schemas.openxmlformats.org/drawingml/2006/picture\">\
<pic:nvPicPr><pic:cNvPr id=\"1\" name=\"Image\"/><pic:cNvPicPr/></pic:nvPicPr>\
<pic:blipFill><a:blip r:embed=\"{rid}\"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>\
<pic:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"{width_emu}\" cy=\"{height_emu}\"/></a:xfrm>\
<a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom></pic:spPr>\
</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>"
        ));
        Ok(())
    }

    fn push_table(&mut self, rows: &[Vec<Vec<Run>>]) {
        if rows.is_empty() {
            return;
        }
        let column_count = rows.iter().map(|r| r.len()).max().unwrap_or(1).max(1);
        let col_width = MAX_CONTENT_WIDTH_EMU / 635 / column_count as i64; // EMU -> twips (1 twip = 635 EMU), then split
        self.body.push_str("<w:tbl><w:tblPr><w:tblBorders>");
        for edge in ["top", "left", "bottom", "right", "insideH", "insideV"] {
            self.body.push_str(&format!(
                "<w:{edge} w:val=\"single\" w:sz=\"4\" w:color=\"999999\"/>"
            ));
        }
        self.body.push_str("</w:tblBorders></w:tblPr><w:tblGrid>");
        for _ in 0..column_count {
            self.body
                .push_str(&format!("<w:gridCol w:w=\"{col_width}\"/>"));
        }
        self.body.push_str("</w:tblGrid>");
        for (row_index, row) in rows.iter().enumerate() {
            self.body.push_str("<w:tr>");
            for cell in row {
                self.body.push_str(&format!(
                    "<w:tc><w:tcPr><w:tcW w:w=\"{col_width}\" w:type=\"dxa\"/></w:tcPr>"
                ));
                self.push_paragraph(cell, 0, row_index == 0, None);
                self.body.push_str("</w:tc>");
            }
            self.body.push_str("</w:tr>");
        }
        self.body.push_str("</w:tbl>");
    }
}

fn draw_op(builder: &mut DocxBuilder, op: &DrawOp) -> Result<(), String> {
    match op {
        DrawOp::Heading { level, runs } => builder.push_heading(*level, runs),
        DrawOp::Paragraph { runs } => builder.push_paragraph(runs, 0, false, None),
        DrawOp::Bullet { depth, runs } => {
            let mut prefixed = vec![Run {
                text: "\u{2022} ".to_string(),
                bold: false,
                italic: false,
                code: false,
                link: None,
            }];
            prefixed.extend_from_slice(runs);
            builder.push_paragraph(
                &prefixed,
                (*depth as i64 + 1) * TWIPS_PER_INDENT_LEVEL,
                false,
                None,
            );
        }
        DrawOp::Numbered {
            depth,
            number,
            runs,
        } => {
            let mut prefixed = vec![Run {
                text: format!("{number}. "),
                bold: false,
                italic: false,
                code: false,
                link: None,
            }];
            prefixed.extend_from_slice(runs);
            builder.push_paragraph(
                &prefixed,
                (*depth as i64 + 1) * TWIPS_PER_INDENT_LEVEL,
                false,
                None,
            );
        }
        DrawOp::Checklist {
            depth,
            checked,
            runs,
        } => {
            let marker = if *checked { "\u{2611} " } else { "\u{2610} " };
            let mut prefixed = vec![Run {
                text: marker.to_string(),
                bold: false,
                italic: false,
                code: false,
                link: None,
            }];
            prefixed.extend_from_slice(runs);
            builder.push_paragraph(
                &prefixed,
                (*depth as i64 + 1) * TWIPS_PER_INDENT_LEVEL,
                false,
                None,
            );
        }
        DrawOp::Quote { runs } => {
            let italic_runs: Vec<Run> = runs
                .iter()
                .map(|r| Run {
                    italic: true,
                    ..r.clone()
                })
                .collect();
            builder.push_paragraph(&italic_runs, TWIPS_PER_INDENT_LEVEL, false, None);
        }
        DrawOp::Code { lines } => {
            for line in lines {
                let run = Run {
                    text: line.clone(),
                    bold: false,
                    italic: false,
                    code: true,
                    link: None,
                };
                builder.push_paragraph(&[run], 0, false, Some("F0F0F0"));
            }
        }
        DrawOp::Table { rows } => builder.push_table(rows),
        DrawOp::Divider => {
            builder.push_paragraph(
                &[Run {
                    text: "\u{2014}\u{2014}\u{2014}\u{2014}\u{2014}\u{2014}\u{2014}\u{2014}"
                        .to_string(),
                    bold: false,
                    italic: false,
                    code: false,
                    link: None,
                }],
                0,
                false,
                None,
            );
        }
        DrawOp::Image { bytes } => builder.push_image(bytes)?,
        DrawOp::Reference { label } => {
            let run = Run {
                text: label.clone(),
                bold: false,
                italic: true,
                code: false,
                link: None,
            };
            builder.push_paragraph(&[run], 0, false, None);
        }
    }
    Ok(())
}

fn content_types_xml(has_images: bool) -> String {
    let image_default = if has_images {
        r#"<Default Extension="png" ContentType="image/png"/>"#
    } else {
        ""
    };
    format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  {image_default}
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>"#
    )
}

const PACKAGE_RELS_XML: &str = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>"#;

fn document_rels_xml(relationships: &[Relationship]) -> String {
    let entries: String = relationships
        .iter()
        .map(|rel| {
            let mode = if rel.external {
                " TargetMode=\"External\""
            } else {
                ""
            };
            format!(
                "<Relationship Id=\"{}\" Type=\"{}\" Target=\"{}\"{}/>",
                rel.id,
                rel.kind,
                escape_xml(&rel.target),
                mode,
            )
        })
        .collect();
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n\
<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">{entries}</Relationships>"
    )
}

pub fn render_page_to_docx(title: &str, ops: &[DrawOp]) -> Result<Vec<u8>, String> {
    use std::io::Write;
    use zip::write::SimpleFileOptions;
    use zip::{CompressionMethod, ZipWriter};

    let mut builder = DocxBuilder::new();
    builder.push_heading(
        1,
        &[Run {
            text: title.to_string(),
            bold: false,
            italic: false,
            code: false,
            link: None,
        }],
    );
    for op in ops {
        draw_op(&mut builder, op)?;
    }
    if builder.body.is_empty() {
        builder.body.push_str("<w:p/>");
    }

    let document_xml = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n\
<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\" \
xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\" \
xmlns:wp=\"http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing\">\
<w:body>{}<w:sectPr/></w:body></w:document>",
        builder.body,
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
            .write_all(content_types_xml(!builder.media.is_empty()).as_bytes())
            .map_err(|_| "document_tools_write_failure".to_string())?;

        writer
            .start_file("_rels/.rels", options)
            .map_err(|_| "document_tools_write_failure".to_string())?;
        writer
            .write_all(PACKAGE_RELS_XML.as_bytes())
            .map_err(|_| "document_tools_write_failure".to_string())?;

        writer
            .start_file("word/document.xml", options)
            .map_err(|_| "document_tools_write_failure".to_string())?;
        writer
            .write_all(document_xml.as_bytes())
            .map_err(|_| "document_tools_write_failure".to_string())?;

        if !builder.relationships.is_empty() {
            writer
                .start_file("word/_rels/document.xml.rels", options)
                .map_err(|_| "document_tools_write_failure".to_string())?;
            writer
                .write_all(document_rels_xml(&builder.relationships).as_bytes())
                .map_err(|_| "document_tools_write_failure".to_string())?;
        }

        for media in &builder.media {
            writer
                .start_file(format!("word/media/{}", media.file_name), options)
                .map_err(|_| "document_tools_write_failure".to_string())?;
            writer
                .write_all(&media.bytes)
                .map_err(|_| "document_tools_write_failure".to_string())?;
        }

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

#[tauri::command]
pub fn page_to_docx(
    app: tauri::AppHandle,
    title: String,
    ops: Vec<DrawOp>,
    output_file_name: String,
) -> Result<DocumentToolOutput, String> {
    if ops.len() > MAX_OPS {
        return Err("page_too_complex".to_string());
    }
    let bytes = render_page_to_docx(&title, &ops)?;
    write_job_output(&app, &bytes, &output_file_name, "docx")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(text: &str) -> Run {
        Run {
            text: text.to_string(),
            bold: false,
            italic: false,
            code: false,
            link: None,
        }
    }

    fn reopen(bytes: &[u8]) -> zip::ZipArchive<std::io::Cursor<&[u8]>> {
        zip::ZipArchive::new(std::io::Cursor::new(bytes))
            .expect("generated DOCX should reopen as a real ZIP")
    }

    fn read_part(archive: &mut zip::ZipArchive<std::io::Cursor<&[u8]>>, name: &str) -> String {
        use std::io::Read;
        let mut file = archive.by_name(name).unwrap();
        let mut contents = String::new();
        file.read_to_string(&mut contents).unwrap();
        contents
    }

    #[test]
    fn produces_a_real_docx_with_the_required_parts() {
        let ops = vec![
            DrawOp::Heading {
                level: 1,
                runs: vec![run("Introduction")],
            },
            DrawOp::Paragraph {
                runs: vec![run("Hello world.")],
            },
        ];
        let bytes = render_page_to_docx("My Page", &ops).unwrap();
        let mut archive = reopen(&bytes);
        assert!(archive.by_name("[Content_Types].xml").is_ok());
        assert!(archive.by_name("_rels/.rels").is_ok());
        let doc_xml = read_part(&mut archive, "word/document.xml");
        assert!(doc_xml.contains("Introduction"));
        assert!(doc_xml.contains("Hello world."));
    }

    #[test]
    fn an_empty_page_still_produces_a_valid_docx() {
        let bytes = render_page_to_docx("Empty", &[]).unwrap();
        let archive = reopen(&bytes);
        assert!(archive.len() >= 3);
    }

    #[test]
    fn a_numbered_list_uses_its_real_incrementing_number_as_literal_text() {
        let ops = vec![
            DrawOp::Numbered {
                depth: 0,
                number: 1,
                runs: vec![run("first")],
            },
            DrawOp::Numbered {
                depth: 0,
                number: 2,
                runs: vec![run("second")],
            },
        ];
        let bytes = render_page_to_docx("Numbered", &ops).unwrap();
        let mut archive = reopen(&bytes);
        let doc_xml = read_part(&mut archive, "word/document.xml");
        assert!(doc_xml.contains("1. "));
        assert!(doc_xml.contains("2. "));
    }

    #[test]
    fn a_checklist_item_renders_the_correct_checkbox_glyph() {
        let checked = vec![DrawOp::Checklist {
            depth: 0,
            checked: true,
            runs: vec![run("done")],
        }];
        let bytes = render_page_to_docx("Checklist", &checked).unwrap();
        let mut archive = reopen(&bytes);
        let doc_xml = read_part(&mut archive, "word/document.xml");
        assert!(doc_xml.contains('\u{2611}'));
    }

    #[test]
    fn a_link_run_produces_a_real_hyperlink_relationship() {
        let ops = vec![DrawOp::Paragraph {
            runs: vec![Run {
                text: "click here".to_string(),
                bold: false,
                italic: false,
                code: false,
                link: Some("https://example.com".to_string()),
            }],
        }];
        let bytes = render_page_to_docx("Link Page", &ops).unwrap();
        let mut archive = reopen(&bytes);
        let doc_xml = read_part(&mut archive, "word/document.xml");
        assert!(doc_xml.contains("w:hyperlink"));
        let rels_xml = read_part(&mut archive, "word/_rels/document.xml.rels");
        assert!(rels_xml.contains("https://example.com"));
        assert!(rels_xml.contains("TargetMode=\"External\""));
    }

    #[test]
    fn a_table_produces_a_real_tbl_element_with_every_row() {
        let ops = vec![DrawOp::Table {
            rows: vec![
                vec![vec![run("Name")], vec![run("Value")]],
                vec![vec![run("alpha")], vec![run("1")]],
            ],
        }];
        let bytes = render_page_to_docx("Table Page", &ops).unwrap();
        let mut archive = reopen(&bytes);
        let doc_xml = read_part(&mut archive, "word/document.xml");
        assert!(doc_xml.contains("w:tbl"));
        assert!(doc_xml.contains("Name"));
        assert!(doc_xml.contains("alpha"));
    }

    #[test]
    fn an_embedded_image_produces_a_real_media_part_and_relationship() {
        use image::{ImageBuffer, Rgb};
        let img = ImageBuffer::from_fn(20, 10, |x, y| Rgb([(x * 5) as u8, (y * 5) as u8, 0]));
        let mut png_bytes = Vec::new();
        img.write_to(
            &mut std::io::Cursor::new(&mut png_bytes),
            image::ImageFormat::Png,
        )
        .unwrap();

        let ops = vec![DrawOp::Image { bytes: png_bytes }];
        let bytes = render_page_to_docx("Image Page", &ops).unwrap();
        let mut archive = reopen(&bytes);
        assert!(archive.by_name("word/media/image1.png").is_ok());
        let doc_xml = read_part(&mut archive, "word/document.xml");
        assert!(doc_xml.contains("w:drawing"));
        let content_types = read_part(&mut archive, "[Content_Types].xml");
        assert!(content_types.contains("image/png"));
    }

    #[test]
    fn turkish_text_is_preserved_exactly_no_ascii_substitution() {
        // Unlike PDF export (WinAnsiEncoding, no font embedded), DOCX
        // text is plain UTF-8 XML content — full Unicode, no
        // substitution needed or performed.
        // No apostrophe here — `escape_xml` legitimately (and harmlessly)
        // rewrites `'` to `&apos;` in text content, which would make a
        // literal substring match fail without being a real bug.
        let ops = vec![DrawOp::Paragraph {
            runs: vec![run("İstanbul ışık ve şeker güzel çalışmak")],
        }];
        let bytes = render_page_to_docx("Türkçe", &ops).unwrap();
        let mut archive = reopen(&bytes);
        let doc_xml = read_part(&mut archive, "word/document.xml");
        assert!(doc_xml.contains("İstanbul ışık ve şeker güzel çalışmak"));
    }

    #[test]
    fn xml_special_characters_in_text_are_escaped() {
        let ops = vec![DrawOp::Paragraph {
            runs: vec![run("<script>alert('x')</script> & \"quotes\"")],
        }];
        let bytes = render_page_to_docx("Escaping", &ops).unwrap();
        let mut archive = reopen(&bytes);
        let doc_xml = read_part(&mut archive, "word/document.xml");
        assert!(!doc_xml.contains("<script>"));
        assert!(doc_xml.contains("&lt;script&gt;"));
        assert!(doc_xml.contains("&amp;"));
    }

    #[test]
    fn oversized_image_is_rejected() {
        let bytes = vec![0u8; MAX_IMAGE_BYTES + 1];
        let ops = vec![DrawOp::Image { bytes }];
        assert!(render_page_to_docx("Oversized", &ops).is_err());
    }

    #[test]
    fn invalid_image_bytes_are_rejected() {
        let ops = vec![DrawOp::Image {
            bytes: b"not an image".to_vec(),
        }];
        assert!(render_page_to_docx("Invalid", &ops).is_err());
    }

    #[test]
    fn a_code_block_uses_a_monospace_font_and_shaded_background() {
        let ops = vec![DrawOp::Code {
            lines: vec!["fn main() {}".to_string()],
        }];
        let bytes = render_page_to_docx("Code", &ops).unwrap();
        let mut archive = reopen(&bytes);
        let doc_xml = read_part(&mut archive, "word/document.xml");
        assert!(doc_xml.contains("Courier New"));
        assert!(doc_xml.contains("w:shd"));
    }
}
