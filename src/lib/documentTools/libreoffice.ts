import { invoke } from "@tauri-apps/api/core";

export type LibreOfficeStatus = "ready" | "unavailable" | "unsupported_version" | "self_test_failed";

export interface LibreOfficeInfo {
  status: LibreOfficeStatus;
  version: string | null;
}

/**
 * Checks for a local LibreOffice install at a known macOS path — never
 * a caller-supplied path (see `src-tauri/src/document_tools/libreoffice.rs`).
 * `runSelfTest` additionally exercises a real, disposable DOCX-to-PDF
 * conversion before reporting `"ready"`.
 */
export async function checkLibreOfficeAvailability(runSelfTest: boolean): Promise<LibreOfficeInfo> {
  return invoke<LibreOfficeInfo>("check_libreoffice_availability", {
    runSelfTestFlag: runSelfTest,
  });
}

export function libreOfficeStatusLabel(info: LibreOfficeInfo): string {
  switch (info.status) {
    case "ready":
      return info.version ? `LibreOffice ${info.version} detected` : "LibreOffice detected";
    case "unavailable":
      return "LibreOffice not found on this device";
    case "unsupported_version":
      return "LibreOffice was found, but its version couldn't be verified";
    case "self_test_failed":
      return "LibreOffice was found, but a real test conversion failed";
    default:
      return "LibreOffice status unknown";
  }
}
