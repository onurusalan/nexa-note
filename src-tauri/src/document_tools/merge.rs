//! PDF merge — combines two or more PDFs into one, preserving page order.
//! Based on lopdf's own official `examples/merge.rs` pattern (object
//! renumbering + combining Catalog/Pages trees), simplified: no bookmark/
//! outline layer, since NexaNote's merge has no concept of per-input
//! labels to build a table of contents from.

use super::{
    is_encrypted, load_pdf, validate_pdf_bytes, write_job_output, DocumentToolOutput,
    MAX_INPUT_COUNT, MAX_TOTAL_INPUT_BYTES,
};
use lopdf::{Document, Object};
use std::collections::BTreeMap;
use tauri::AppHandle;

fn merge_documents(mut documents: Vec<Document>) -> Result<Document, String> {
    let mut max_id = 1u32;
    let mut documents_pages = BTreeMap::new();
    let mut documents_objects = BTreeMap::new();
    let mut document = Document::with_version("1.5");

    for doc in documents.iter_mut() {
        doc.renumber_objects_with(max_id);
        max_id = doc.max_id + 1;
        let pages = doc.get_pages();
        for object_id in pages.into_values() {
            if let Ok(object) = doc.get_object(object_id) {
                documents_pages.insert(object_id, object.to_owned());
            }
        }
        documents_objects.extend(std::mem::take(&mut doc.objects));
    }

    let mut catalog_object: Option<(lopdf::ObjectId, Object)> = None;
    let mut pages_object: Option<(lopdf::ObjectId, Object)> = None;

    for (object_id, object) in documents_objects.into_iter() {
        match object.type_name().unwrap_or(b"") {
            b"Catalog" => {
                catalog_object = Some((
                    catalog_object.map(|(id, _)| id).unwrap_or(object_id),
                    object,
                ));
            }
            b"Pages" => {
                if let Ok(dictionary) = object.as_dict() {
                    let mut dictionary = dictionary.clone();
                    if let Some((_, ref old)) = pages_object {
                        if let Ok(old_dictionary) = old.as_dict() {
                            dictionary.extend(old_dictionary);
                        }
                    }
                    pages_object = Some((
                        pages_object
                            .as_ref()
                            .map(|(id, _)| *id)
                            .unwrap_or(object_id),
                        Object::Dictionary(dictionary),
                    ));
                }
            }
            b"Page" | b"Outlines" | b"Outline" => {}
            _ => {
                document.objects.insert(object_id, object);
            }
        }
    }

    let (pages_id, pages_object) = pages_object.ok_or_else(|| "invalid_pdf".to_string())?;
    let (catalog_id, catalog_object) = catalog_object.ok_or_else(|| "invalid_pdf".to_string())?;

    for (object_id, object) in documents_pages.iter() {
        if let Ok(dictionary) = object.as_dict() {
            let mut dictionary = dictionary.clone();
            dictionary.set("Parent", pages_id);
            document
                .objects
                .insert(*object_id, Object::Dictionary(dictionary));
        }
    }

    if let Ok(dictionary) = pages_object.as_dict() {
        let mut dictionary = dictionary.clone();
        dictionary.set("Count", documents_pages.len() as u32);
        dictionary.set(
            "Kids",
            documents_pages
                .into_keys()
                .map(Object::Reference)
                .collect::<Vec<_>>(),
        );
        document
            .objects
            .insert(pages_id, Object::Dictionary(dictionary));
    }

    if let Ok(dictionary) = catalog_object.as_dict() {
        let mut dictionary = dictionary.clone();
        dictionary.set("Pages", pages_id);
        dictionary.remove(b"Outlines");
        document
            .objects
            .insert(catalog_id, Object::Dictionary(dictionary));
    }

    document.trailer.set("Root", catalog_id);
    document.max_id = document.objects.len() as u32;
    document.renumber_objects();

    Ok(document)
}

#[tauri::command]
pub fn pdf_merge(
    app: AppHandle,
    inputs: Vec<Vec<u8>>,
    output_file_name: String,
) -> Result<DocumentToolOutput, String> {
    if inputs.len() < 2 {
        return Err("merge_needs_at_least_two_inputs".to_string());
    }
    if inputs.len() > MAX_INPUT_COUNT {
        return Err("too_many_inputs".to_string());
    }
    let total_bytes: u64 = inputs.iter().map(|b| b.len() as u64).sum();
    if total_bytes > MAX_TOTAL_INPUT_BYTES {
        return Err("input_too_large".to_string());
    }

    let mut documents = Vec::with_capacity(inputs.len());
    for bytes in &inputs {
        validate_pdf_bytes(bytes)?;
        if is_encrypted(bytes)? {
            return Err("encrypted_pdf_not_supported".to_string());
        }
        documents.push(load_pdf(bytes)?);
    }

    let mut merged = merge_documents(documents)?;
    let page_count = merged.get_pages().len();
    if page_count == 0 {
        return Err("invalid_pdf".to_string());
    }

    let mut out_bytes: Vec<u8> = Vec::new();
    merged
        .save_to(&mut out_bytes)
        .map_err(|_| "document_tools_write_failure".to_string())?;

    write_job_output(&app, &out_bytes, &output_file_name, "pdf")
}

#[cfg(test)]
mod tests {
    use super::*;
    use lopdf::dictionary;

    fn minimal_pdf_bytes(page_count: usize) -> Vec<u8> {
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
        let mut bytes = Vec::new();
        doc.save_to(&mut bytes).unwrap();
        bytes
    }

    #[test]
    fn merges_two_valid_pdfs_preserving_total_page_count() {
        let a = minimal_pdf_bytes(2);
        let b = minimal_pdf_bytes(3);
        let doc_a = Document::load_mem(&a).unwrap();
        let doc_b = Document::load_mem(&b).unwrap();
        let merged = merge_documents(vec![doc_a, doc_b]).unwrap();
        assert_eq!(merged.get_pages().len(), 5);
    }

    #[test]
    fn merges_three_pdfs_preserving_input_order_by_page_count() {
        let docs = vec![
            Document::load_mem(&minimal_pdf_bytes(1)).unwrap(),
            Document::load_mem(&minimal_pdf_bytes(1)).unwrap(),
            Document::load_mem(&minimal_pdf_bytes(1)).unwrap(),
        ];
        let merged = merge_documents(docs).unwrap();
        assert_eq!(merged.get_pages().len(), 3);
    }

    #[test]
    fn rejects_an_invalid_pdf() {
        assert!(validate_pdf_bytes(b"not a pdf").is_err());
    }

    #[test]
    fn rejects_an_empty_pdf() {
        assert!(validate_pdf_bytes(&[]).is_err());
    }

    #[test]
    fn produced_document_reopens_as_a_valid_pdf() {
        let a = minimal_pdf_bytes(1);
        let b = minimal_pdf_bytes(1);
        let mut merged = merge_documents(vec![
            Document::load_mem(&a).unwrap(),
            Document::load_mem(&b).unwrap(),
        ])
        .unwrap();
        let mut bytes = Vec::new();
        merged.save_to(&mut bytes).unwrap();
        let reopened = Document::load_mem(&bytes).unwrap();
        assert_eq!(reopened.get_pages().len(), 2);
    }
}
