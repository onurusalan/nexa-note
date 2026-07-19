mod attachments;
mod backup;
mod db;
mod document_tools;
mod speech;

use std::sync::Mutex;
use tauri::Manager;

// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_sql::Builder::default().build())
        .setup(|app| {
            // Phase A: dedicated transactional connection for multi-statement
            // page mutations — see src/db.rs for why this is separate from
            // the SQL plugin's own connection pool.
            let conn = db::open_connection(app.handle())?;
            app.manage(db::DbState(Mutex::new(conn)));
            app.manage(backup::BackupState::default());
            app.manage(speech::SpeechState::default());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            greet,
            attachments::import_attachment_from_bytes,
            attachments::reveal_attachment_in_finder,
            attachments::open_attachment_external,
            db::create_page_with_content,
            db::restore_page_cascade,
            db::save_page_content_versioned,
            db::create_manual_version,
            db::restore_page_version,
            db::restore_recovery_draft,
            backup::create_backup,
            backup::list_backups,
            backup::verify_backup,
            backup::reveal_backup_in_finder,
            backup::delete_backup,
            speech::check_speech_support,
            speech::request_speech_authorization,
            speech::transcribe_audio_attachment,
            speech::cancel_transcription,
            speech::get_transcript_for_attachment,
            speech::update_transcript_text,
            speech::delete_transcript,
            document_tools::reveal_document_tool_output,
            document_tools::open_document_tool_output,
            document_tools::pdf_quick_info,
            document_tools::merge::pdf_merge,
            document_tools::split::pdf_split,
            document_tools::organize::pdf_organize,
            document_tools::images_to_pdf::images_to_pdf,
            document_tools::page_to_pdf::page_to_pdf,
            document_tools::page_to_docx::page_to_docx,
            document_tools::save_document_tool_outputs,
            document_tools::metadata::pdf_inspect,
            document_tools::libreoffice::check_libreoffice_availability,
            document_tools::pdf_to_docx::pdf_to_docx,
            document_tools::pdf_to_docx::pdf_scanned_page_summary,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
