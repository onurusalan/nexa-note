// NexaNote native Speech bridge (voice-first continuation session).
//
// A narrow, typed C-callable surface over Apple's on-device Speech
// framework — never network recognition. Compiled by `src-tauri/build.rs`
// via `swiftc` into a static library and linked directly into the Rust
// binary; see `src-tauri/src/speech.rs` for the Rust-side FFI wrapper and
// the only place these functions are called from. See
// docs/NATIVE_SPEECH_BRIDGE.md for the full architecture writeup,
// including exactly what was and wasn't verified this session.
//
// Every recognition request in this file sets
// `requiresOnDeviceRecognition = true` unconditionally — there is no
// code path in this file that can fall back to network recognition, by
// construction, not by configuration.

import Foundation
import Speech

/// C-string ownership convention for every function below that returns a
/// `UnsafeMutablePointer<CChar>?`: the returned pointer (when non-nil) was
/// allocated with `strdup` and MUST be freed by the caller via
/// `speech_free_string`, exactly once. A `nil` return means "no string to
/// free" — callers must check for `nil` before calling `speech_free_string`.
@_cdecl("speech_free_string")
public func speechFreeString(_ ptr: UnsafeMutablePointer<CChar>?) {
    guard let ptr = ptr else { return }
    free(ptr)
}

/// Authorization status, as a small closed integer enum mirrored exactly
/// in `src-tauri/src/speech.rs`'s `AuthStatus` — never exposed as a raw
/// `SFSpeechRecognizerAuthorizationStatus` across the FFI boundary.
@_cdecl("speech_authorization_status")
public func speechAuthorizationStatus() -> Int32 {
    switch SFSpeechRecognizer.authorizationStatus() {
    case .notDetermined: return 0
    case .denied: return 1
    case .restricted: return 2
    case .authorized: return 3
    @unknown default: return 1 // treat unknown as denied — never assume access
    }
}

/// Requests Speech authorization if not already determined, blocking the
/// calling thread until the user (or the OS, for restricted/pre-decided
/// cases) responds. Rust always calls this from a spawned blocking task
/// (`tokio::task::spawn_blocking` or an OS thread), never the async
/// runtime's own worker threads — see `speech.rs`. Returns the same
/// `AuthStatus` encoding as `speech_authorization_status`.
@_cdecl("speech_request_authorization")
public func speechRequestAuthorization() -> Int32 {
    let semaphore = DispatchSemaphore(value: 0)
    var result: SFSpeechRecognizerAuthorizationStatus = .notDetermined
    SFSpeechRecognizer.requestAuthorization { status in
        result = status
        semaphore.signal()
    }
    semaphore.wait()
    switch result {
    case .notDetermined: return 0
    case .denied: return 1
    case .restricted: return 2
    case .authorized: return 3
    @unknown default: return 1
    }
}

/// `1` if this Mac's recognizer for `localeIdentifier` (a BCP-47 tag like
/// `"en-US"` or `"tr-TR"`) both exists and reports
/// `supportsOnDeviceRecognition`; `0` for a genuinely unsupported locale;
/// `-1` if `localeIdentifier` isn't valid UTF-8 or no recognizer exists
/// for it at all (a different failure mode from "exists but network-only",
/// deliberately distinguished so the caller can show an accurate message).
@_cdecl("speech_supports_on_device")
public func speechSupportsOnDevice(_ localeIdentifier: UnsafePointer<CChar>?) -> Int32 {
    guard let localeIdentifier = localeIdentifier,
          let localeStr = String(validatingUTF8: localeIdentifier) else {
        return -1
    }
    let locale = Locale(identifier: localeStr)
    guard let recognizer = SFSpeechRecognizer(locale: locale) else {
        return -1
    }
    return recognizer.supportsOnDeviceRecognition ? 1 : 0
}

/// Synchronously transcribes a local audio file, blocking the calling
/// thread until Speech reports a final result or an error — a deliberate
/// simplicity/safety tradeoff over a callback-based async bridge (see
/// docs/NATIVE_SPEECH_BRIDGE.md "Why Synchronous"). Requires on-device
/// recognition explicitly (`request.requiresOnDeviceRecognition = true`);
/// if the locale or file makes that impossible, Speech itself fails the
/// request rather than silently using network recognition — there is no
/// code path here that would retry without that flag.
///
/// Returns a `strdup`'d UTF-8 C string (the recognized text, possibly
/// empty for silent audio) that the caller must free with
/// `speech_free_string`, or `nil` on any failure (invalid arguments,
/// unsupported locale, unreadable/corrupt file, recognition error,
/// cancellation). This function deliberately does not distinguish error
/// causes at the FFI boundary — see `speech_supports_on_device` for the
/// pre-flight check callers should run first to give a specific,
/// accurate user-facing message before ever attempting transcription.
@_cdecl("speech_transcribe_file_sync")
public func speechTranscribeFileSync(
    _ filePath: UnsafePointer<CChar>?,
    _ localeIdentifier: UnsafePointer<CChar>?
) -> UnsafeMutablePointer<CChar>? {
    guard let filePath = filePath, let pathStr = String(validatingUTF8: filePath),
          let localeIdentifier = localeIdentifier, let localeStr = String(validatingUTF8: localeIdentifier) else {
        return nil
    }
    let locale = Locale(identifier: localeStr)
    guard let recognizer = SFSpeechRecognizer(locale: locale), recognizer.isAvailable else {
        return nil
    }
    guard recognizer.supportsOnDeviceRecognition else {
        return nil
    }

    let fileURL = URL(fileURLWithPath: pathStr)
    let request = SFSpeechURLRecognitionRequest(url: fileURL)
    request.requiresOnDeviceRecognition = true
    request.shouldReportPartialResults = false

    let semaphore = DispatchSemaphore(value: 0)
    var finalText: String?
    var didFinish = false

    let task = recognizer.recognitionTask(with: request) { result, error in
        if let result = result, result.isFinal {
            finalText = result.bestTranscription.formattedString
            didFinish = true
            semaphore.signal()
        } else if error != nil {
            didFinish = true
            semaphore.signal()
        }
    }

    // Bounded wait: real long-form recognition still completes well
    // within this on typical note-length recordings; a hang here would
    // otherwise block the calling thread forever. See
    // docs/NATIVE_SPEECH_BRIDGE.md "Long-Audio Behavior" for the
    // documented duration limit this is paired with at the Rust layer.
    let waitResult = semaphore.wait(timeout: .now() + 300)
    if waitResult == .timedOut {
        task.cancel()
        return nil
    }
    guard didFinish, let text = finalText else {
        return nil
    }
    return strdup(text)
}
