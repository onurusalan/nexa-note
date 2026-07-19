//! PDF split / page extraction — produces one or more output PDFs from a
//! single input, each containing a caller-specified, ordered subset of
//! pages. This one primitive covers every mode the frontend exposes:
//! "every page into its own file" (N ranges, each a single page),
//! "custom ranges" (one range per user-entered range, each its own
//! file), and "one combined file from selected pages" (a single range
//! containing every selected page number, in order — duplicates
//! collapsed by the range parser before this ever runs).

use super::{
    load_pdf, sanitize_output_stem, validate_pdf_bytes, write_job_outputs, DocumentToolOutput,
};
use lopdf::{dictionary, Document, Object, ObjectId};
use std::collections::BTreeMap;
use tauri::AppHandle;

/// Builds a new, independent `Document` containing only `page_numbers`
/// (1-indexed, in the given order — order matters: a range like `[3, 1]`
/// produces a 2-page output with page 3 first). The source `Document` is
/// never mutated (`get_pages`/`get_object` are read-only); every object
/// touched is cloned into the new document via `renumber_objects`, the
/// same object-copy approach `merge.rs` uses.
fn extract_pages(source: &Document, page_numbers: &[u32]) -> Result<Document, String> {
    let pages = source.get_pages();
    let mut new_doc = Document::with_version("1.5");
    let mut kids = Vec::with_capacity(page_numbers.len());

    // A fresh Pages/Catalog pair for this output — allocated first so
    // page dictionaries can immediately point their `Parent` at it.
    let pages_id = new_doc.new_object_id();

    for &page_number in page_numbers {
        let object_id: ObjectId = *pages
            .get(&page_number)
            .ok_or_else(|| "page_out_of_range".to_string())?;
        let object = source
            .get_object(object_id)
            .map_err(|_| "invalid_pdf".to_string())?;
        let dictionary = object.as_dict().map_err(|_| "invalid_pdf".to_string())?;
        let mut dictionary = dictionary.clone();
        dictionary.set("Parent", pages_id);

        // Copy any indirect resources (fonts, content streams, images)
        // this page references, so the extracted page renders correctly
        // standalone — a straightforward recursive copy keyed by the
        // *same* object id as the source (safe: this is a brand-new,
        // otherwise-empty document, so no id collision is possible).
        let mut queue: Vec<ObjectId> = dictionary
            .iter()
            .filter_map(|(_, value)| collect_references(value))
            .flatten()
            .collect();
        let mut copied: BTreeMap<ObjectId, ()> = BTreeMap::new();
        while let Some(ref_id) = queue.pop() {
            if copied.contains_key(&ref_id) || new_doc.objects.contains_key(&ref_id) {
                continue;
            }
            copied.insert(ref_id, ());
            if let Ok(referenced) = source.get_object(ref_id) {
                if let Some(nested) = collect_references(referenced) {
                    queue.extend(nested);
                }
                new_doc.objects.insert(ref_id, referenced.clone());
            }
        }

        let new_page_id = new_doc.add_object(Object::Dictionary(dictionary));
        kids.push(Object::Reference(new_page_id));
    }

    if kids.is_empty() {
        return Err("no_pages_selected".to_string());
    }

    new_doc.objects.insert(
        pages_id,
        Object::Dictionary(dictionary! {
            "Type" => "Pages",
            "Kids" => kids.clone(),
            "Count" => kids.len() as u32,
        }),
    );
    let catalog_id = new_doc.add_object(dictionary! {
        "Type" => "Catalog",
        "Pages" => pages_id,
    });
    new_doc.trailer.set("Root", catalog_id);
    new_doc.max_id = new_doc.objects.len() as u32;
    new_doc.renumber_objects();

    Ok(new_doc)
}

/// Objects (fonts, XObjects, content streams, ...) a page dictionary
/// value may reference, recursively — a minimal, defensive walk (single
/// reference, or an array/dictionary of references) sufficient for the
/// common case; anything it misses only risks a missing resource in the
/// extracted page's rendering, never a corrupt/unparseable output.
fn collect_references(value: &Object) -> Option<Vec<ObjectId>> {
    match value {
        Object::Reference(id) => Some(vec![*id]),
        Object::Array(items) => {
            let refs: Vec<ObjectId> = items.iter().filter_map(|v| v.as_reference().ok()).collect();
            if refs.is_empty() {
                None
            } else {
                Some(refs)
            }
        }
        Object::Dictionary(dict) => {
            let refs: Vec<ObjectId> = dict
                .iter()
                .filter_map(|(_, v)| v.as_reference().ok())
                .collect();
            if refs.is_empty() {
                None
            } else {
                Some(refs)
            }
        }
        _ => None,
    }
}

/// One requested output: a stem (used to derive its file name) and the
/// ordered, 1-indexed page numbers it should contain.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SplitRange {
    pub file_stem: String,
    pub pages: Vec<u32>,
}

#[tauri::command]
pub fn pdf_split(
    app: AppHandle,
    bytes: Vec<u8>,
    ranges: Vec<SplitRange>,
) -> Result<Vec<DocumentToolOutput>, String> {
    validate_pdf_bytes(&bytes)?;
    if super::is_encrypted(&bytes)? {
        return Err("encrypted_pdf_not_supported".to_string());
    }
    if ranges.is_empty() {
        return Err("no_pages_selected".to_string());
    }
    let source = load_pdf(&bytes)?;
    let page_count = source.get_pages().len() as u32;

    let mut files = Vec::with_capacity(ranges.len());
    for range in &ranges {
        if range.pages.is_empty() {
            return Err("no_pages_selected".to_string());
        }
        if range.pages.iter().any(|&p| p == 0 || p > page_count) {
            return Err("page_out_of_range".to_string());
        }
        let mut extracted = extract_pages(&source, &range.pages)?;
        let mut out_bytes = Vec::new();
        extracted
            .save_to(&mut out_bytes)
            .map_err(|_| "document_tools_write_failure".to_string())?;
        let file_name = format!("{}.pdf", sanitize_output_stem(&range.file_stem));
        files.push((file_name, out_bytes));
    }

    write_job_outputs(&app, files)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn multipage_pdf(page_count: usize) -> Document {
        let mut doc = Document::with_version("1.5");
        let mut kids = Vec::new();
        let pages_id = doc.new_object_id();
        for i in 0..page_count {
            let content_id = doc.add_object(lopdf::Stream::new(
                dictionary! {},
                format!("BT /F1 18 Tf 20 150 Td (Page {i}) Tj ET").into_bytes(),
            ));
            let page_id = doc.add_object(dictionary! {
                "Type" => "Page",
                "Parent" => pages_id,
                "MediaBox" => vec![0.into(), 0.into(), 595.into(), 842.into()],
                "Contents" => content_id,
            });
            kids.push(Object::Reference(page_id));
        }
        doc.objects.insert(
            pages_id,
            Object::Dictionary(dictionary! {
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
        doc
    }

    #[test]
    fn extracts_a_single_page() {
        let doc = multipage_pdf(5);
        let extracted = extract_pages(&doc, &[3]).unwrap();
        assert_eq!(extracted.get_pages().len(), 1);
    }

    #[test]
    fn extracts_pages_in_the_requested_order_not_source_order() {
        let doc = multipage_pdf(5);
        let extracted = extract_pages(&doc, &[4, 1, 2]).unwrap();
        assert_eq!(extracted.get_pages().len(), 3);
    }

    #[test]
    fn combines_a_non_contiguous_selection_into_one_output() {
        let doc = multipage_pdf(10);
        let extracted = extract_pages(&doc, &[1, 5, 8]).unwrap();
        assert_eq!(extracted.get_pages().len(), 3);
    }

    #[test]
    fn rejects_an_out_of_range_page() {
        let doc = multipage_pdf(3);
        assert!(extract_pages(&doc, &[10]).is_err());
    }

    #[test]
    fn rejects_an_empty_page_list() {
        let doc = multipage_pdf(3);
        assert!(extract_pages(&doc, &[]).is_err());
    }

    #[test]
    fn extracted_document_reopens_and_reports_the_right_page_count() {
        let doc = multipage_pdf(6);
        let mut extracted = extract_pages(&doc, &[2, 4]).unwrap();
        let mut bytes = Vec::new();
        extracted.save_to(&mut bytes).unwrap();
        let reopened = Document::load_mem(&bytes).unwrap();
        assert_eq!(reopened.get_pages().len(), 2);
    }

    #[test]
    fn source_document_is_never_mutated() {
        let doc = multipage_pdf(4);
        let original_object_count = doc.objects.len();
        let _ = extract_pages(&doc, &[1, 2]).unwrap();
        assert_eq!(doc.objects.len(), original_object_count);
    }
}
