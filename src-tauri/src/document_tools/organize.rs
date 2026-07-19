//! PDF page organizer — reorders, rotates, and/or deletes pages in a
//! single input PDF, producing one new output. Non-destructive: the
//! source bytes are never touched, only read.

use super::{load_pdf, validate_pdf_bytes, write_job_output, DocumentToolOutput};
use lopdf::{dictionary, Document, Object, ObjectId};
use std::collections::BTreeMap;
use tauri::AppHandle;

/// One surviving page in the final output, in final order.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrganizePage {
    /// 1-indexed page number in the *source* document.
    pub source_page: u32,
    /// Additional rotation to add to whatever the page's own `/Rotate`
    /// entry already is, in degrees — must be a multiple of 90.
    pub rotate_by: i64,
}

fn build_organized_document(source: &Document, pages: &[OrganizePage]) -> Result<Document, String> {
    if pages.is_empty() {
        return Err("no_pages_selected".to_string());
    }
    let source_pages = source.get_pages();
    let mut new_doc = Document::with_version("1.5");
    let pages_id = new_doc.new_object_id();
    let mut kids = Vec::with_capacity(pages.len());

    for page in pages {
        if page.rotate_by % 90 != 0 {
            return Err("invalid_rotation".to_string());
        }
        let object_id: ObjectId = *source_pages
            .get(&page.source_page)
            .ok_or_else(|| "page_out_of_range".to_string())?;
        let object = source
            .get_object(object_id)
            .map_err(|_| "invalid_pdf".to_string())?;
        let dictionary = object.as_dict().map_err(|_| "invalid_pdf".to_string())?;
        let mut dictionary = dictionary.clone();
        dictionary.set("Parent", pages_id);

        let current_rotation = dictionary
            .get(b"Rotate")
            .and_then(|o| o.as_i64())
            .unwrap_or(0);
        let next_rotation = ((current_rotation + page.rotate_by) % 360 + 360) % 360;
        dictionary.set("Rotate", next_rotation);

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

#[tauri::command]
pub fn pdf_organize(
    app: AppHandle,
    bytes: Vec<u8>,
    pages: Vec<OrganizePage>,
    output_file_name: String,
) -> Result<DocumentToolOutput, String> {
    validate_pdf_bytes(&bytes)?;
    if super::is_encrypted(&bytes)? {
        return Err("encrypted_pdf_not_supported".to_string());
    }
    let source = load_pdf(&bytes)?;
    let mut organized = build_organized_document(&source, &pages)?;
    let mut out_bytes = Vec::new();
    organized
        .save_to(&mut out_bytes)
        .map_err(|_| "document_tools_write_failure".to_string())?;
    write_job_output(&app, &out_bytes, &output_file_name, "pdf")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn multipage_pdf(page_count: usize) -> Document {
        let mut doc = Document::with_version("1.5");
        let mut kids = Vec::new();
        let pages_id = doc.new_object_id();
        for _ in 0..page_count {
            let page_id = doc.add_object(dictionary! {
                "Type" => "Page",
                "Parent" => pages_id,
                "MediaBox" => vec![0.into(), 0.into(), 595.into(), 842.into()],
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

    fn page(source_page: u32, rotate_by: i64) -> OrganizePage {
        OrganizePage {
            source_page,
            rotate_by,
        }
    }

    #[test]
    fn reorders_pages() {
        let doc = multipage_pdf(3);
        let organized =
            build_organized_document(&doc, &[page(3, 0), page(1, 0), page(2, 0)]).unwrap();
        assert_eq!(organized.get_pages().len(), 3);
    }

    #[test]
    fn rotates_a_page() {
        let doc = multipage_pdf(1);
        let organized = build_organized_document(&doc, &[page(1, 90)]).unwrap();
        let (_, page_id) = organized.get_pages().into_iter().next().unwrap();
        let dict = organized.get_dictionary(page_id).unwrap();
        assert_eq!(dict.get(b"Rotate").unwrap().as_i64().unwrap(), 90);
    }

    #[test]
    fn accumulates_rotation_modulo_360() {
        let doc = multipage_pdf(1);
        let organized = build_organized_document(&doc, &[page(1, 450)]).unwrap();
        let (_, page_id) = organized.get_pages().into_iter().next().unwrap();
        let dict = organized.get_dictionary(page_id).unwrap();
        assert_eq!(dict.get(b"Rotate").unwrap().as_i64().unwrap(), 90);
    }

    #[test]
    fn deletes_pages_not_included() {
        let doc = multipage_pdf(5);
        let organized = build_organized_document(&doc, &[page(2, 0), page(4, 0)]).unwrap();
        assert_eq!(organized.get_pages().len(), 2);
    }

    #[test]
    fn rejects_an_empty_page_list_all_deleted() {
        let doc = multipage_pdf(3);
        assert!(build_organized_document(&doc, &[]).is_err());
    }

    #[test]
    fn rejects_a_non_multiple_of_90_rotation() {
        let doc = multipage_pdf(1);
        assert!(build_organized_document(&doc, &[page(1, 45)]).is_err());
    }

    #[test]
    fn rejects_an_out_of_range_page() {
        let doc = multipage_pdf(2);
        assert!(build_organized_document(&doc, &[page(9, 0)]).is_err());
    }

    #[test]
    fn combined_reorder_rotate_and_delete_reopens_correctly() {
        let doc = multipage_pdf(4);
        let mut organized = build_organized_document(&doc, &[page(4, 180), page(1, 90)]).unwrap();
        let mut bytes = Vec::new();
        organized.save_to(&mut bytes).unwrap();
        let reopened = Document::load_mem(&bytes).unwrap();
        assert_eq!(reopened.get_pages().len(), 2);
    }

    #[test]
    fn source_document_is_never_mutated() {
        let doc = multipage_pdf(3);
        let original_count = doc.objects.len();
        let _ = build_organized_document(&doc, &[page(1, 90), page(2, 0)]).unwrap();
        assert_eq!(doc.objects.len(), original_count);
    }
}
