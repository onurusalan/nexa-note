//! Page to PDF — renders a NexaNote page (already flattened into a
//! structured "draw plan" client-side, since the block model and
//! attachment-resolution logic already live in TypeScript — see
//! `src/lib/pageExport/pdfDrawPlan.ts`) into a real, local, multi-page
//! PDF via direct `lopdf` object construction — the same approach
//! `images_to_pdf.rs` already established, extended with real text
//! layout (word wrap, page breaks, headings, lists, quotes, code
//! blocks, tables, links, images, whiteboard snapshots).
//!
//! No `printpdf` (see docs/DEPENDENCIES.md), no browser print dialog,
//! no screenshot: every glyph position is computed here from real
//! character-width metrics and drawn as PDF text-showing operators.
//!
//! **Known, documented limitation**: text is drawn using the PDF
//! standard-14 fonts (Helvetica/Helvetica-Bold/Helvetica-Oblique/
//! Courier) with WinAnsiEncoding — no font is embedded. This keeps the
//! implementation dependency-free (no TrueType parsing/subsetting) but
//! means glyphs outside WinAnsiEncoding cannot be drawn. Turkish
//! dotless ı/İ and ş/ğ (and their capitals) are not in WinAnsiEncoding
//! and are substituted with their closest ASCII form (ı→i, İ→I, ş→s,
//! Ş→S, ğ→g, Ğ→G) rather than rendered incorrectly or omitted; ç/ö/ü
//! (and capitals) *are* representable in WinAnsiEncoding and render
//! correctly. See docs/PAGE_TO_PDF_EXPORT.md "Known Limitations".
//! Character-width metrics are the standard, widely-reproduced Adobe
//! Core 14 AFM values for ASCII 32-126; characters outside that range
//! use an approximate fallback width (slightly less precise wrapping,
//! never incorrect rendering).

use super::{write_job_output, DocumentToolOutput};
use image::GenericImageView;
use lopdf::{dictionary, Document, Object, ObjectId, Stream};
use tauri::AppHandle;

const A4_PT: (f64, f64) = (595.0, 842.0);
const LETTER_PT: (f64, f64) = (612.0, 792.0);
const MARGIN: f64 = 56.0;
const BASE_FONT_SIZE: f64 = 11.0;
const LINE_HEIGHT_FACTOR: f64 = 1.35;
const MAX_OPS: usize = 20_000;
const MAX_IMAGE_BYTES: usize = 25 * 1024 * 1024;

#[derive(serde::Deserialize, Clone, Copy)]
#[serde(rename_all = "kebab-case")]
pub enum PdfPageSize {
    A4,
    Letter,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageToPdfOptions {
    pub page_size: PdfPageSize,
}

#[derive(serde::Deserialize, Clone)]
pub struct Run {
    pub text: String,
    #[serde(default)]
    pub bold: bool,
    #[serde(default)]
    pub italic: bool,
    #[serde(default)]
    pub code: bool,
    #[serde(default)]
    pub link: Option<String>,
}

#[derive(serde::Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum DrawOp {
    Heading {
        level: u8,
        runs: Vec<Run>,
    },
    Paragraph {
        runs: Vec<Run>,
    },
    Bullet {
        depth: u8,
        runs: Vec<Run>,
    },
    Numbered {
        depth: u8,
        number: u32,
        runs: Vec<Run>,
    },
    Checklist {
        depth: u8,
        checked: bool,
        runs: Vec<Run>,
    },
    Quote {
        runs: Vec<Run>,
    },
    Code {
        lines: Vec<String>,
    },
    Table {
        rows: Vec<Vec<Vec<Run>>>,
    },
    Divider,
    Image {
        bytes: Vec<u8>,
    },
    Reference {
        label: String,
    },
}

#[derive(Clone, Copy, PartialEq)]
enum FontKind {
    Regular,
    Bold,
    Italic,
    Mono,
}

impl FontKind {
    fn resource_name(self) -> &'static str {
        match self {
            FontKind::Regular => "F1",
            FontKind::Bold => "F2",
            FontKind::Italic => "F3",
            FontKind::Mono => "F4",
        }
    }
}

/// Standard Adobe Core-14 Helvetica AFM widths (per 1000 em units), ASCII
/// 32-126 — the same widely-reproduced public metric values used by
/// every non-Adobe PDF library (ReportLab, PDFBox, TCPDF, ...).
const HELVETICA_WIDTHS: [u16; 95] = [
    278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556,
    556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667,
    611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667,
    667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500,
    222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];

const HELVETICA_BOLD_WIDTHS: [u16; 95] = [
    278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556,
    556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667,
    611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667,
    667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556,
    278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
];

/// Approximate width for a glyph this metrics table doesn't have exact
/// data for (anything outside ASCII 32-126, e.g. ç/ö/ü) — close to an
/// average lowercase-letter width; slightly less precise wrapping, never
/// incorrect rendering (the glyph itself is still drawn correctly).
const FALLBACK_WIDTH: u16 = 556;
const FALLBACK_WIDTH_BOLD: u16 = 611;
const COURIER_WIDTH: u16 = 600;

fn glyph_width(c: char, font: FontKind) -> f64 {
    let units = if font == FontKind::Mono {
        COURIER_WIDTH
    } else if (32..=126).contains(&(c as u32)) {
        let index = c as usize - 32;
        match font {
            FontKind::Bold => HELVETICA_BOLD_WIDTHS[index],
            _ => HELVETICA_WIDTHS[index],
        }
    } else if font == FontKind::Bold {
        FALLBACK_WIDTH_BOLD
    } else {
        FALLBACK_WIDTH
    };
    units as f64 / 1000.0
}

/// Maps a Unicode char to a WinAnsiEncoding byte. Turkish letters not in
/// WinAnsiEncoding are substituted with their closest ASCII form; any
/// other unrepresentable char becomes `?` — never silently dropped or
/// left as raw UTF-8 bytes (which would corrupt the PDF string).
fn char_to_winansi(c: char) -> u8 {
    match c {
        'ı' => b'i',
        'İ' => b'I',
        'ş' => b's',
        'Ş' => b'S',
        'ğ' => b'g',
        'Ğ' => b'G',
        // WinAnsiEncoding (cp1252) remaps its 0x80-0x9F byte range to a
        // set of printable symbols at *different* Unicode codepoints —
        // the generic "Unicode codepoint == byte value" passthrough
        // below only holds for 0x20-0x7F and 0xA0-0xFF, so every one of
        // these needs its own explicit mapping (found via a real
        // generated PDF's bullet glyph rendering as "?" instead of "•"
        // — see docs/PAGE_TO_PDF_EXPORT.md "Known Limitations").
        '\u{2022}' => 0x95, // •
        '\u{2013}' => 0x96, // –
        '\u{2014}' => 0x97, // —
        '\u{2018}' => 0x91, // '
        '\u{2019}' => 0x92, // '
        '\u{201C}' => 0x93, // "
        '\u{201D}' => 0x94, // "
        '\u{2026}' => 0x85, // …
        '\u{2122}' => 0x99, // ™
        c if (c as u32) <= 0xFF && !(0x80..=0x9F).contains(&(c as u32)) => c as u8,
        _ => b'?',
    }
}

fn to_winansi_bytes(text: &str) -> Vec<u8> {
    text.chars().map(char_to_winansi).collect()
}

fn text_width(text: &str, size: f64, font: FontKind) -> f64 {
    text.chars().map(|c| glyph_width(c, font)).sum::<f64>() * size
}

fn escape_pdf_string(bytes: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(bytes.len());
    for &b in bytes {
        if b == b'(' || b == b')' || b == b'\\' {
            out.push(b'\\');
        }
        out.push(b);
    }
    out
}

struct Segment {
    text: String,
    font: FontKind,
    color: (f64, f64, f64),
    underline: bool,
    link: Option<String>,
}

fn font_for_run(run: &Run) -> FontKind {
    if run.code {
        FontKind::Mono
    } else if run.bold {
        FontKind::Bold
    } else if run.italic {
        FontKind::Italic
    } else {
        FontKind::Regular
    }
}

/// Wraps a sequence of styled runs into lines that fit `max_width`,
/// splitting on whitespace (a word never straddles two lines unless it
/// alone exceeds `max_width`, in which case it's placed on its own line
/// rather than looping forever).
fn wrap_runs(runs: &[Run], size: f64, max_width: f64) -> Vec<Vec<Segment>> {
    let mut lines: Vec<Vec<Segment>> = vec![Vec::new()];
    let mut current_width = 0.0;

    for run in runs {
        let font = font_for_run(run);
        let color = if run.link.is_some() {
            (0.10, 0.30, 0.85)
        } else {
            (0.0, 0.0, 0.0)
        };
        let words = run.text.split_inclusive(' ');
        for word in words {
            let word_width = text_width(word, size, font);
            if current_width + word_width > max_width && current_width > 0.0 {
                lines.push(Vec::new());
                current_width = 0.0;
            }
            current_width += word_width;
            lines.last_mut().unwrap().push(Segment {
                text: word.to_string(),
                font,
                color,
                underline: run.link.is_some(),
                link: run.link.clone(),
            });
        }
    }
    if lines.len() > 1 && lines.last().map(|l| l.is_empty()).unwrap_or(false) {
        lines.pop();
    }
    lines
}

struct LinkRect {
    uri: String,
    x0: f64,
    y0: f64,
    x1: f64,
    y1: f64,
}

struct PageBuilder {
    page_w: f64,
    page_h: f64,
    /// Raw content-stream bytes — deliberately `Vec<u8>`, not `String`.
    /// WinAnsi-encoded text (see `to_winansi_bytes`) is not valid UTF-8
    /// on its own (e.g. the bullet byte `0x95`); routing it through a
    /// Rust `String` (as an earlier version of this code did, via
    /// `String::from_utf8_lossy`) silently replaced every such byte
    /// with the 3-byte UTF-8 replacement-character sequence, corrupting
    /// the PDF's text-showing operators. Found via a real generated
    /// PDF's bullet glyph rendering as mojibake — see
    /// docs/PAGE_TO_PDF_EXPORT.md "Known Limitations".
    content: Vec<u8>,
    y: f64,
    links: Vec<LinkRect>,
    op_count: usize,
}

impl PageBuilder {
    fn new(page_w: f64, page_h: f64) -> Self {
        Self {
            page_w,
            page_h,
            content: Vec::new(),
            y: page_h - MARGIN,
            links: Vec::new(),
            op_count: 0,
        }
    }

    fn has_room(&self, needed: f64) -> bool {
        self.y - needed >= MARGIN
    }

    fn push_ascii(&mut self, text: &str) {
        self.content.extend_from_slice(text.as_bytes());
    }

    fn draw_line(&mut self, segments: &[Segment], x0: f64, size: f64) {
        let mut x = x0;
        let line_top = self.y;
        for seg in segments {
            if seg.text.trim().is_empty() && seg.link.is_none() {
                x += text_width(&seg.text, size, seg.font);
                continue;
            }
            let bytes = to_winansi_bytes(&seg.text);
            let escaped = escape_pdf_string(&bytes);
            self.push_ascii(&format!(
                "q {:.3} {:.3} {:.3} rg BT /{} {:.2} Tf 1 0 0 1 {:.2} {:.2} Tm (",
                seg.color.0,
                seg.color.1,
                seg.color.2,
                seg.font.resource_name(),
                size,
                x,
                self.y,
            ));
            self.content.extend_from_slice(&escaped);
            self.push_ascii(") Tj ET Q\n");
            let width = text_width(&seg.text, size, seg.font);
            if seg.underline {
                let underline_y = self.y - 1.5;
                self.push_ascii(&format!(
                    "q {:.3} {:.3} {:.3} RG {:.2} w {:.2} {:.2} m {:.2} {:.2} l S Q\n",
                    seg.color.0,
                    seg.color.1,
                    seg.color.2,
                    0.6,
                    x,
                    underline_y,
                    x + width,
                    underline_y,
                ));
            }
            if let Some(uri) = &seg.link {
                self.links.push(LinkRect {
                    uri: uri.clone(),
                    x0: x,
                    y0: self.y - 2.0,
                    x1: x + width,
                    y1: line_top + size * 0.85,
                });
            }
            x += width;
            self.op_count += 1;
        }
    }

    fn fill_rect(&mut self, x: f64, y: f64, w: f64, h: f64, color: (f64, f64, f64)) {
        self.push_ascii(&format!(
            "q {:.3} {:.3} {:.3} rg {:.2} {:.2} {:.2} {:.2} re f Q\n",
            color.0, color.1, color.2, x, y, w, h,
        ));
        self.op_count += 1;
    }

    fn stroke_rect(&mut self, x: f64, y: f64, w: f64, h: f64) {
        self.push_ascii(&format!(
            "q 0.7 0.7 0.7 RG 0.75 w {:.2} {:.2} {:.2} {:.2} re S Q\n",
            x, y, w, h,
        ));
        self.op_count += 1;
    }

    fn stroke_line(&mut self, x0: f64, y0: f64, x1: f64, y1: f64) {
        self.push_ascii(&format!(
            "q 0.7 0.7 0.7 RG 0.75 w {:.2} {:.2} m {:.2} {:.2} l S Q\n",
            x0, y0, x1, y1,
        ));
        self.op_count += 1;
    }
}

/// Draws a run of wrapped text at the given indent, advancing `page.y`
/// and starting a fresh page (via `new_page`) whenever the next line
/// would overflow the bottom margin.
fn draw_wrapped(
    pages: &mut Vec<PageBuilder>,
    page_w: f64,
    page_h: f64,
    lines: &[Vec<Segment>],
    indent: f64,
    size: f64,
) -> Result<(), String> {
    let line_height = size * LINE_HEIGHT_FACTOR;
    for line in lines {
        if !pages.last().unwrap().has_room(line_height) {
            pages.push(PageBuilder::new(page_w, page_h));
        }
        let page = pages.last_mut().unwrap();
        if page.op_count > MAX_OPS {
            return Err("page_too_complex".to_string());
        }
        page.draw_line(line, MARGIN + indent, size);
        page.y -= line_height;
    }
    Ok(())
}

fn ensure_room(pages: &mut Vec<PageBuilder>, page_w: f64, page_h: f64, needed: f64) {
    if !pages.last().unwrap().has_room(needed) {
        pages.push(PageBuilder::new(page_w, page_h));
    }
}

fn draw_prefix_line(
    pages: &mut Vec<PageBuilder>,
    page_w: f64,
    page_h: f64,
    prefix: &str,
    runs: &[Run],
    indent: f64,
) -> Result<(), String> {
    let width = page_w - 2.0 * MARGIN - indent;
    let lines = wrap_runs(runs, BASE_FONT_SIZE, width - 20.0);
    let line_height = BASE_FONT_SIZE * LINE_HEIGHT_FACTOR;
    ensure_room(pages, page_w, page_h, line_height);
    let page = pages.last_mut().unwrap();
    let prefix_bytes = escape_pdf_string(&to_winansi_bytes(prefix));
    page.push_ascii(&format!(
        "q 0 0 0 rg BT /F1 {:.2} Tf 1 0 0 1 {:.2} {:.2} Tm (",
        BASE_FONT_SIZE,
        MARGIN + indent,
        page.y,
    ));
    page.content.extend_from_slice(&prefix_bytes);
    page.push_ascii(") Tj ET Q\n");
    if let Some(first) = lines.first() {
        page.draw_line(first, MARGIN + indent + 20.0, BASE_FONT_SIZE);
    }
    page.y -= line_height;
    for rest in lines.iter().skip(1) {
        if !pages.last().unwrap().has_room(line_height) {
            pages.push(PageBuilder::new(page_w, page_h));
        }
        let page = pages.last_mut().unwrap();
        page.draw_line(rest, MARGIN + indent + 20.0, BASE_FONT_SIZE);
        page.y -= line_height;
    }
    Ok(())
}

fn heading_size(level: u8) -> f64 {
    match level {
        1 => 22.0,
        2 => 18.0,
        3 => 15.0,
        _ => 13.0,
    }
}

fn build_image_stream(bytes: &[u8]) -> Result<(Stream, f64, f64), String> {
    if bytes.len() > MAX_IMAGE_BYTES {
        return Err("image_too_large".to_string());
    }
    let decoded = image::load_from_memory(bytes).map_err(|_| "invalid_image".to_string())?;
    let (w, h) = decoded.dimensions();
    if w == 0 || h == 0 {
        return Err("invalid_image".to_string());
    }
    let rgb = decoded.to_rgb8();
    let dict = dictionary! {
        "Type" => "XObject",
        "Subtype" => "Image",
        "Width" => w as i64,
        "Height" => h as i64,
        "ColorSpace" => "DeviceRGB",
        "BitsPerComponent" => 8,
    };
    Ok((Stream::new(dict, rgb.into_raw()), w as f64, h as f64))
}

/// Draws an image XObject, scaled to fit the content width while
/// preserving aspect ratio, starting a fresh page if it wouldn't fit on
/// what remains of the current one. Returns the object id so the caller
/// can register it once in every page's `/Resources` that draws it.
fn place_image(
    doc: &mut Document,
    pages: &mut Vec<PageBuilder>,
    page_w: f64,
    page_h: f64,
    image_refs: &mut Vec<(usize, String, ObjectId)>,
    bytes: &[u8],
) -> Result<(), String> {
    let (stream, iw, ih) = build_image_stream(bytes)?;
    let image_id = doc.add_object(Object::Stream(stream));
    let max_w = page_w - 2.0 * MARGIN;
    let max_h = page_h - 2.0 * MARGIN;
    let scale = (max_w / iw).min(1.0);
    let mut w = iw * scale;
    let mut h = ih * scale;
    if h > max_h {
        let shrink = max_h / h;
        w *= shrink;
        h *= shrink;
    }
    ensure_room(pages, page_w, page_h, h);
    let page_index = pages.len() - 1;
    let page = pages.last_mut().unwrap();
    let x = MARGIN;
    let y = page.y - h;
    let name = format!("Im{}", image_refs.len());
    page.push_ascii(&format!(
        "q {:.2} 0 0 {:.2} {:.2} {:.2} cm /{} Do Q\n",
        w, h, x, y, name
    ));
    page.y -= h + 8.0;
    image_refs.push((page_index, name, image_id));
    Ok(())
}

fn page_size_points(size: PdfPageSize) -> (f64, f64) {
    match size {
        PdfPageSize::A4 => A4_PT,
        PdfPageSize::Letter => LETTER_PT,
    }
}

pub fn render_page_to_pdf(
    title: &str,
    ops: &[DrawOp],
    options: &PageToPdfOptions,
) -> Result<Vec<u8>, String> {
    let (page_w, page_h) = page_size_points(options.page_size);
    let mut pages: Vec<PageBuilder> = vec![PageBuilder::new(page_w, page_h)];
    let mut doc = Document::with_version("1.5");
    let mut image_refs: Vec<(usize, String, ObjectId)> = Vec::new();

    // Title, drawn once at the very top of the first page.
    {
        let title_lines = wrap_runs(
            &[Run {
                text: title.to_string(),
                bold: true,
                italic: false,
                code: false,
                link: None,
            }],
            24.0,
            page_w - 2.0 * MARGIN,
        );
        draw_wrapped(&mut pages, page_w, page_h, &title_lines, 0.0, 24.0)?;
        pages.last_mut().unwrap().y -= 10.0;
    }

    for op in ops {
        match op {
            DrawOp::Heading { level, runs } => {
                let size = heading_size(*level);
                let bold_runs: Vec<Run> = runs
                    .iter()
                    .map(|r| Run {
                        bold: true,
                        ..r.clone()
                    })
                    .collect();
                let lines = wrap_runs(&bold_runs, size, page_w - 2.0 * MARGIN);
                ensure_room(&mut pages, page_w, page_h, size * LINE_HEIGHT_FACTOR + 8.0);
                pages.last_mut().unwrap().y -= 6.0;
                draw_wrapped(&mut pages, page_w, page_h, &lines, 0.0, size)?;
                pages.last_mut().unwrap().y -= 4.0;
            }
            DrawOp::Paragraph { runs } => {
                let lines = wrap_runs(runs, BASE_FONT_SIZE, page_w - 2.0 * MARGIN);
                draw_wrapped(&mut pages, page_w, page_h, &lines, 0.0, BASE_FONT_SIZE)?;
                pages.last_mut().unwrap().y -= 6.0;
            }
            DrawOp::Bullet { depth, runs } => {
                let indent = (*depth as f64) * 18.0;
                draw_prefix_line(&mut pages, page_w, page_h, "\u{2022}", runs, indent)?;
            }
            DrawOp::Numbered {
                depth,
                number,
                runs,
            } => {
                let indent = (*depth as f64) * 18.0;
                draw_prefix_line(
                    &mut pages,
                    page_w,
                    page_h,
                    &format!("{number}."),
                    runs,
                    indent,
                )?;
            }
            DrawOp::Checklist {
                depth,
                checked,
                runs,
            } => {
                let indent = (*depth as f64) * 18.0;
                let prefix = if *checked { "[x]" } else { "[ ]" };
                draw_prefix_line(&mut pages, page_w, page_h, prefix, runs, indent)?;
            }
            DrawOp::Quote { runs } => {
                let indent = 18.0;
                let italic_runs: Vec<Run> = runs
                    .iter()
                    .map(|r| Run {
                        italic: true,
                        ..r.clone()
                    })
                    .collect();
                let lines = wrap_runs(&italic_runs, BASE_FONT_SIZE, page_w - 2.0 * MARGIN - indent);
                let line_height = BASE_FONT_SIZE * LINE_HEIGHT_FACTOR;
                let block_height = line_height * lines.len().max(1) as f64;
                ensure_room(&mut pages, page_w, page_h, block_height);
                let bar_top = pages.last().unwrap().y + 2.0;
                let page_index = pages.len() - 1;
                draw_wrapped(&mut pages, page_w, page_h, &lines, indent, BASE_FONT_SIZE)?;
                let bar_bottom = pages.last().unwrap().y;
                if let Some(page) = pages.get_mut(page_index) {
                    page.fill_rect(
                        MARGIN,
                        bar_bottom,
                        2.5,
                        bar_top - bar_bottom,
                        (0.6, 0.6, 0.6),
                    );
                }
                pages.last_mut().unwrap().y -= 6.0;
            }
            DrawOp::Code { lines } => {
                let size = 10.0;
                let line_height = size * LINE_HEIGHT_FACTOR;
                let padding = 8.0;
                let block_height = line_height * lines.len().max(1) as f64 + padding * 2.0;
                ensure_room(&mut pages, page_w, page_h, block_height);
                let top = pages.last().unwrap().y;
                let page = pages.last_mut().unwrap();
                page.fill_rect(
                    MARGIN,
                    top - block_height,
                    page_w - 2.0 * MARGIN,
                    block_height,
                    (0.94, 0.94, 0.94),
                );
                page.y -= padding;
                for line in lines {
                    if !pages.last().unwrap().has_room(line_height) {
                        pages.push(PageBuilder::new(page_w, page_h));
                    }
                    let page = pages.last_mut().unwrap();
                    // `draw_line` itself performs the WinAnsi conversion
                    // (via `to_winansi_bytes` inside its own body) — the
                    // segment's `text` field is the original Unicode
                    // string, not pre-converted. An earlier version of
                    // this code converted it here *and* let `draw_line`
                    // convert it again, silently double-encoding any
                    // byte >= 0x80 (the same bug class the bullet-glyph
                    // fix above addresses) — see
                    // docs/PAGE_TO_PDF_EXPORT.md "Known Limitations".
                    page.draw_line(
                        &[Segment {
                            text: line.clone(),
                            font: FontKind::Mono,
                            color: (0.0, 0.0, 0.0),
                            underline: false,
                            link: None,
                        }],
                        MARGIN + padding,
                        size,
                    );
                    page.y -= line_height;
                }
                pages.last_mut().unwrap().y -= padding + 6.0;
            }
            DrawOp::Divider => {
                ensure_room(&mut pages, page_w, page_h, 20.0);
                let page = pages.last_mut().unwrap();
                let y = page.y - 6.0;
                page.stroke_line(MARGIN, y, page_w - MARGIN, y);
                page.y -= 20.0;
            }
            DrawOp::Table { rows } => {
                if rows.is_empty() {
                    continue;
                }
                let column_count = rows.iter().map(|r| r.len()).max().unwrap_or(1).max(1);
                let table_width = page_w - 2.0 * MARGIN;
                let col_width = table_width / column_count as f64;
                let cell_padding = 4.0;
                let cell_size = 9.5;
                let line_height = cell_size * LINE_HEIGHT_FACTOR;

                for row in rows {
                    let wrapped_cells: Vec<Vec<Vec<Segment>>> = row
                        .iter()
                        .map(|cell| wrap_runs(cell, cell_size, col_width - 2.0 * cell_padding))
                        .collect();
                    let row_lines = wrapped_cells
                        .iter()
                        .map(|c| c.len())
                        .max()
                        .unwrap_or(1)
                        .max(1);
                    let row_height = row_lines as f64 * line_height + 2.0 * cell_padding;
                    ensure_room(&mut pages, page_w, page_h, row_height);
                    let top = pages.last().unwrap().y;
                    for (col_index, cell_lines) in wrapped_cells.iter().enumerate() {
                        let x = MARGIN + col_index as f64 * col_width;
                        let page = pages.last_mut().unwrap();
                        page.stroke_rect(x, top - row_height, col_width, row_height);
                        page.y = top - cell_padding - cell_size;
                        for line in cell_lines {
                            page.draw_line(line, x + cell_padding, cell_size);
                            page.y -= line_height;
                        }
                    }
                    pages.last_mut().unwrap().y = top - row_height;
                }
                pages.last_mut().unwrap().y -= 8.0;
            }
            DrawOp::Image { bytes } => {
                place_image(&mut doc, &mut pages, page_w, page_h, &mut image_refs, bytes)?;
            }
            DrawOp::Reference { label } => {
                let runs = vec![Run {
                    text: label.clone(),
                    bold: false,
                    italic: true,
                    code: false,
                    link: None,
                }];
                let lines = wrap_runs(&runs, BASE_FONT_SIZE, page_w - 2.0 * MARGIN);
                draw_wrapped(&mut pages, page_w, page_h, &lines, 0.0, BASE_FONT_SIZE)?;
                pages.last_mut().unwrap().y -= 6.0;
            }
        }
    }

    // Fonts — the standard-14 set, referenced by every page's Resources.
    let font_regular = doc.add_object(dictionary! {
        "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Helvetica", "Encoding" => "WinAnsiEncoding",
    });
    let font_bold = doc.add_object(dictionary! {
        "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Helvetica-Bold", "Encoding" => "WinAnsiEncoding",
    });
    let font_italic = doc.add_object(dictionary! {
        "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Helvetica-Oblique", "Encoding" => "WinAnsiEncoding",
    });
    let font_mono = doc.add_object(dictionary! {
        "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Courier", "Encoding" => "WinAnsiEncoding",
    });

    let pages_id = doc.new_object_id();
    let mut kids = Vec::with_capacity(pages.len());
    for (index, page) in pages.into_iter().enumerate() {
        let mut resources = dictionary! {
            "Font" => dictionary! {
                "F1" => font_regular,
                "F2" => font_bold,
                "F3" => font_italic,
                "F4" => font_mono,
            },
        };
        let page_images: Vec<&(usize, String, ObjectId)> =
            image_refs.iter().filter(|(p, _, _)| *p == index).collect();
        if !page_images.is_empty() {
            let mut xobjects = lopdf::Dictionary::new();
            for (_, name, id) in &page_images {
                xobjects.set(name.clone(), Object::Reference(*id));
            }
            resources.set("XObject", Object::Dictionary(xobjects));
        }
        let resources_id = doc.add_object(resources);
        let content_id = doc.add_object(Stream::new(dictionary! {}, page.content));

        let mut page_dict = dictionary! {
            "Type" => "Page",
            "Parent" => pages_id,
            "MediaBox" => vec![0.into(), 0.into(), page.page_w.into(), page.page_h.into()],
            "Resources" => resources_id,
            "Contents" => content_id,
        };
        if !page.links.is_empty() {
            let annots: Vec<Object> = page
                .links
                .iter()
                .map(|link| {
                    Object::Dictionary(dictionary! {
                        "Type" => "Annot",
                        "Subtype" => "Link",
                        "Rect" => vec![link.x0.into(), link.y0.into(), link.x1.into(), link.y1.into()],
                        "Border" => vec![0.into(), 0.into(), 0.into()],
                        "A" => dictionary! {
                            "Type" => "Action",
                            "S" => "URI",
                            "URI" => Object::string_literal(link.uri.clone()),
                        },
                    })
                })
                .collect();
            page_dict.set("Annots", annots);
        }
        let page_id = doc.add_object(page_dict);
        kids.push(Object::Reference(page_id));
    }

    if kids.is_empty() {
        let resources_id = doc.add_object(dictionary! {
            "Font" => dictionary! { "F1" => font_regular, "F2" => font_bold, "F3" => font_italic, "F4" => font_mono },
        });
        let content_id = doc.add_object(Stream::new(dictionary! {}, Vec::new()));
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
    Ok(out_bytes)
}

#[tauri::command]
pub fn page_to_pdf(
    app: AppHandle,
    title: String,
    ops: Vec<DrawOp>,
    options: PageToPdfOptions,
    output_file_name: String,
) -> Result<DocumentToolOutput, String> {
    if ops.len() > MAX_OPS {
        return Err("page_too_complex".to_string());
    }
    let bytes = render_page_to_pdf(&title, &ops, &options)?;
    write_job_output(&app, &bytes, &output_file_name, "pdf")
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

    fn reopen(bytes: &[u8]) -> Document {
        Document::load_mem(bytes).expect("generated PDF should reopen")
    }

    #[test]
    fn produces_a_real_pdf_that_reopens_with_expected_page_count() {
        let ops = vec![
            DrawOp::Heading {
                level: 1,
                runs: vec![run("Introduction")],
            },
            DrawOp::Paragraph {
                runs: vec![run("Hello world, this is a real paragraph.")],
            },
        ];
        let bytes = render_page_to_pdf(
            "My Page",
            &ops,
            &PageToPdfOptions {
                page_size: PdfPageSize::A4,
            },
        )
        .unwrap();
        assert!(bytes.starts_with(b"%PDF-"));
        let doc = reopen(&bytes);
        assert_eq!(doc.get_pages().len(), 1);
    }

    #[test]
    fn an_empty_page_still_produces_one_valid_page() {
        let bytes = render_page_to_pdf(
            "Empty",
            &[],
            &PageToPdfOptions {
                page_size: PdfPageSize::A4,
            },
        )
        .unwrap();
        let doc = reopen(&bytes);
        assert_eq!(doc.get_pages().len(), 1);
    }

    #[test]
    fn long_content_flows_onto_a_second_page() {
        let mut ops = Vec::new();
        for i in 0..120 {
            ops.push(DrawOp::Paragraph {
                runs: vec![run(&format!(
                    "This is paragraph number {i} with some real text in it."
                ))],
            });
        }
        let bytes = render_page_to_pdf(
            "Long Page",
            &ops,
            &PageToPdfOptions {
                page_size: PdfPageSize::A4,
            },
        )
        .unwrap();
        let doc = reopen(&bytes);
        assert!(doc.get_pages().len() >= 2);
    }

    #[test]
    fn letter_page_size_uses_the_right_media_box() {
        let bytes = render_page_to_pdf(
            "Letter",
            &[DrawOp::Paragraph {
                runs: vec![run("hi")],
            }],
            &PageToPdfOptions {
                page_size: PdfPageSize::Letter,
            },
        )
        .unwrap();
        let doc = reopen(&bytes);
        let (_, page_id) = doc.get_pages().into_iter().next().unwrap();
        let page_dict = doc.get_dictionary(page_id).unwrap();
        let media_box = page_dict.get(b"MediaBox").unwrap().as_array().unwrap();
        let w = media_box[2].as_float().unwrap();
        assert!((w - LETTER_PT.0 as f32).abs() < 1.0);
    }

    #[test]
    fn a_table_and_a_code_block_render_without_error_and_reopen() {
        let ops = vec![
            DrawOp::Table {
                rows: vec![
                    vec![vec![run("Name")], vec![run("Value")]],
                    vec![vec![run("alpha")], vec![run("1")]],
                ],
            },
            DrawOp::Code {
                lines: vec!["fn main() {}".to_string(), "// a comment".to_string()],
            },
        ];
        let bytes = render_page_to_pdf(
            "Table And Code",
            &ops,
            &PageToPdfOptions {
                page_size: PdfPageSize::A4,
            },
        )
        .unwrap();
        let doc = reopen(&bytes);
        assert_eq!(doc.get_pages().len(), 1);
    }

    #[test]
    fn a_link_run_produces_a_real_annotation() {
        let ops = vec![DrawOp::Paragraph {
            runs: vec![Run {
                text: "click here".to_string(),
                bold: false,
                italic: false,
                code: false,
                link: Some("https://example.com".to_string()),
            }],
        }];
        let bytes = render_page_to_pdf(
            "Link Page",
            &ops,
            &PageToPdfOptions {
                page_size: PdfPageSize::A4,
            },
        )
        .unwrap();
        let doc = reopen(&bytes);
        let (_, page_id) = doc.get_pages().into_iter().next().unwrap();
        let page_dict = doc.get_dictionary(page_id).unwrap();
        assert!(page_dict.get(b"Annots").is_ok());
    }

    #[test]
    fn an_embedded_image_produces_a_real_xobject_and_reopens() {
        use image::{ImageBuffer, Rgb};
        use std::io::Cursor;
        let img = ImageBuffer::from_fn(20, 10, |x, y| Rgb([(x * 5) as u8, (y * 5) as u8, 0]));
        let mut png_bytes = Vec::new();
        img.write_to(&mut Cursor::new(&mut png_bytes), image::ImageFormat::Png)
            .unwrap();

        let ops = vec![DrawOp::Image { bytes: png_bytes }];
        let bytes = render_page_to_pdf(
            "Image Page",
            &ops,
            &PageToPdfOptions {
                page_size: PdfPageSize::A4,
            },
        )
        .unwrap();
        let doc = reopen(&bytes);
        assert_eq!(doc.get_pages().len(), 1);
    }

    #[test]
    fn turkish_specific_letters_are_substituted_with_ascii_and_never_corrupt_the_pdf() {
        let ops = vec![DrawOp::Paragraph {
            runs: vec![run("İstanbul'da ışık ve şeker güzel çalışmak")],
        }];
        let bytes = render_page_to_pdf(
            "Türkçe",
            &ops,
            &PageToPdfOptions {
                page_size: PdfPageSize::A4,
            },
        )
        .unwrap();
        assert!(bytes.starts_with(b"%PDF-"));
        let doc = reopen(&bytes);
        assert_eq!(doc.get_pages().len(), 1);
    }

    #[test]
    fn char_to_winansi_substitutes_turkish_specific_letters() {
        assert_eq!(char_to_winansi('ı'), b'i');
        assert_eq!(char_to_winansi('İ'), b'I');
        assert_eq!(char_to_winansi('ş'), b's');
        assert_eq!(char_to_winansi('Ş'), b'S');
        assert_eq!(char_to_winansi('ğ'), b'g');
        assert_eq!(char_to_winansi('Ğ'), b'G');
    }

    #[test]
    fn char_to_winansi_keeps_latin1_representable_turkish_letters() {
        assert_eq!(char_to_winansi('ç'), 0xE7);
        assert_eq!(char_to_winansi('ö'), 0xF6);
        assert_eq!(char_to_winansi('ü'), 0xFC);
    }

    #[test]
    fn char_to_winansi_maps_the_bullet_used_by_prefix_lines_to_its_real_cp1252_byte() {
        // Real bug found via a generated PDF's bullet glyph rendering as
        // "?" — U+2022 (•) is not itself <= 0xFF, so it fell through to
        // the generic passthrough and then to the `?` fallback.
        assert_eq!(char_to_winansi('\u{2022}'), 0x95);
    }

    #[test]
    fn escape_pdf_string_escapes_parentheses_and_backslashes() {
        let escaped = escape_pdf_string(b"a(b)c\\d");
        assert_eq!(escaped, b"a\\(b\\)c\\\\d".to_vec());
    }

    #[test]
    fn wrap_runs_never_produces_a_line_wider_than_the_max_width_for_multi_word_text() {
        let runs = vec![run("this is a reasonably long sentence that should wrap")];
        let lines = wrap_runs(&runs, 12.0, 100.0);
        assert!(lines.len() > 1);
        for line in &lines {
            let width: f64 = line.iter().map(|s| text_width(&s.text, 12.0, s.font)).sum();
            assert!(width <= 100.0 + 1.0);
        }
    }

    #[test]
    fn oversized_image_is_rejected() {
        let bytes = vec![0u8; MAX_IMAGE_BYTES + 1];
        assert!(build_image_stream(&bytes).is_err());
    }

    #[test]
    fn invalid_image_bytes_are_rejected() {
        assert!(build_image_stream(b"not an image").is_err());
    }
}
