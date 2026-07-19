/**
 * Maps Rust `document_tools` commands' plain string error codes (see
 * `src-tauri/src/document_tools/`) to safe, user-facing messages — never
 * surfaced verbatim, mirroring `attachmentService.ts`'s `mapImportError`.
 */
export function mapDocumentToolError(raw: unknown): string {
  const code = typeof raw === "string" ? raw : String(raw);
  switch (code) {
    case "invalid_pdf":
      return "That file isn't a valid PDF.";
    case "pdf_too_large":
      return "That PDF is too large to process.";
    case "input_too_large":
      return "These files together are too large to process at once.";
    case "too_many_inputs":
      return "Too many files selected at once.";
    case "merge_needs_at_least_two_inputs":
      return "Select at least two PDFs to merge.";
    case "encrypted_pdf_not_supported":
      return "This PDF is password-protected and can't be processed yet.";
    case "no_pages_selected":
      return "Select at least one page.";
    case "page_out_of_range":
      return "One of the selected pages doesn't exist in this PDF.";
    case "invalid_rotation":
      return "Rotation must be in 90-degree steps.";
    case "document_tools_write_failure":
      return "Couldn't write the output file.";
    case "invalid_output_reference":
    case "document_tools_permission_failure":
      return "Couldn't open that output file.";
    default:
      return "Something went wrong while processing this file.";
  }
}
