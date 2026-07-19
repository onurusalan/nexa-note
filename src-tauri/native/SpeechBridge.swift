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

/// Thread-safe registry mapping a caller-supplied operation id to the
/// in-flight `SFSpeechRecognitionTask` it corresponds to — lets
/// `speech_cancel_transcription` (called from a *different* Rust thread
/// than the one blocked inside `speech_transcribe_file_sync`) cancel a
/// specific real native task. `SFSpeechRecognitionTask.cancel()` itself
/// is documented safe to call from any thread. See
/// docs/TRANSCRIPTION_CRASH_ANALYSIS.md "Interactive Cancellation".
private final class TaskRegistry {
    static let shared = TaskRegistry()
    private let lock = NSLock()
    private var tasks: [String: SFSpeechRecognitionTask] = [:]

    func register(_ operationId: String, _ task: SFSpeechRecognitionTask) {
        lock.lock()
        defer { lock.unlock() }
        tasks[operationId] = task
    }

    func unregister(_ operationId: String) {
        lock.lock()
        defer { lock.unlock() }
        tasks.removeValue(forKey: operationId)
    }

    /// Returns `true` if a matching in-flight task was found and asked
    /// to cancel. `false` means either the id is unknown or the
    /// operation already finished — both are "nothing to cancel", not
    /// an error.
    func cancel(_ operationId: String) -> Bool {
        lock.lock()
        let task = tasks[operationId]
        lock.unlock()
        guard let task = task else { return false }
        task.cancel()
        return true
    }
}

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
/// Bounded (not unbounded) even though this waits on an interactive OS
/// permission dialog — a user who never responds must still eventually
/// get a typed result back rather than tie up this call forever. Chosen
/// generously (10 minutes) so a genuinely slow human response isn't cut
/// off, while still guaranteeing termination. `NotDetermined` (code 0)
/// on timeout, matching "no decision was made" rather than fabricating
/// `denied`.
@_cdecl("speech_request_authorization")
public func speechRequestAuthorization() -> Int32 {
    autoreleasepool {
        let semaphore = DispatchSemaphore(value: 0)
        // Guards against `requestAuthorization`'s completion handler
        // firing more than once — not documented to happen, but costs
        // nothing to guard defensively, and a double `signal()` on a
        // semaphore nobody is `wait()`-ing on anymore is otherwise a
        // silent, hard-to-diagnose state leak.
        let resultLock = NSLock()
        var result: SFSpeechRecognizerAuthorizationStatus = .notDetermined
        var delivered = false
        SFSpeechRecognizer.requestAuthorization { status in
            resultLock.lock()
            defer { resultLock.unlock() }
            guard !delivered else { return }
            delivered = true
            result = status
            semaphore.signal()
        }
        let waitResult = semaphore.wait(timeout: .now() + 600)
        resultLock.lock()
        let finalResult = result
        let finalDelivered = delivered
        resultLock.unlock()
        if waitResult == .timedOut || !finalDelivered {
            return 0 // notDetermined — never fabricate authorized/denied on a timeout
        }
        switch finalResult {
        case .notDetermined: return 0
        case .denied: return 1
        case .restricted: return 2
        case .authorized: return 3
        @unknown default: return 1
        }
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
/// `operationId` is a caller-generated (Rust-side, per-call) opaque
/// string used only to look up this call's task in `TaskRegistry` for
/// cancellation — never persisted, never shown to the user, never
/// reused across calls.
@_cdecl("speech_transcribe_file_sync")
public func speechTranscribeFileSync(
    _ filePath: UnsafePointer<CChar>?,
    _ localeIdentifier: UnsafePointer<CChar>?,
    _ operationId: UnsafePointer<CChar>?
) -> UnsafeMutablePointer<CChar>? {
    // `@_cdecl` functions are called from an arbitrary Rust-spawned OS
    // thread, not a GCD-managed or Cocoa-registered one — wrapping the
    // whole body in an explicit autorelease pool ensures Foundation/Speech
    // objects created here (NSString bridging, SFTranscription, the
    // recognizer/request/task themselves) are drained deterministically
    // rather than relying on an autorelease pool this thread was never
    // guaranteed to have. See docs/TRANSCRIPTION_CRASH_ANALYSIS.md.
    autoreleasepool {
        guard let filePath = filePath, let pathStr = String(validatingUTF8: filePath),
              let localeIdentifier = localeIdentifier, let localeStr = String(validatingUTF8: localeIdentifier),
              let operationId = operationId, let operationIdStr = String(validatingUTF8: operationId) else {
            return nil
        }

        // Fail fast on a missing file rather than ever handing a
        // possibly-invalid URL to `SFSpeechURLRecognitionRequest` — the
        // Rust caller has always already resolved this path via the
        // attachment table, but validating again here means a stale
        // path (file deleted/moved between resolution and this call)
        // reliably returns `nil` instead of relying on however Speech
        // itself handles a bad URL internally.
        guard FileManager.default.fileExists(atPath: pathStr) else {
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
        // `resultLock` guards every variable the completion handler
        // writes, and — critically — ensures the semaphore is signalled
        // at most once. `resultHandler` is not documented to fire more
        // than once when `shouldReportPartialResults = false`, but
        // treating that as a hard guarantee was the previous version of
        // this file's real, verifiable-by-code-audit bug: a duplicate
        // signal that happens to arrive *after* the wait below has
        // already timed out and this function has already returned is
        // harmless on its own, but if it ever arrived concurrently with
        // the first signal, both threads reading/writing `finalText`/
        // `didFinish` unsynchronized would be a genuine data race. Also
        // guards the case where the handler is invoked once with a
        // final result and again with a (redundant) error.
        let resultLock = NSLock()
        var finalText: String?
        var didFinish = false
        var delivered = false

        let task = recognizer.recognitionTask(with: request) { result, error in
            resultLock.lock()
            defer { resultLock.unlock() }
            guard !delivered else { return }
            if let result = result, result.isFinal {
                finalText = result.bestTranscription.formattedString
                didFinish = true
                delivered = true
                semaphore.signal()
            } else if error != nil {
                didFinish = true
                delivered = true
                semaphore.signal()
            }
        }

        // Registered only for the duration of this call, so
        // `speech_cancel_transcription` (called concurrently from a
        // different Rust thread) can reach this exact task — always
        // unregistered before returning, on every exit path, so a
        // cancel call after this function has already returned is a
        // harmless no-op ("nothing to cancel") rather than acting on a
        // stale/reused id.
        TaskRegistry.shared.register(operationIdStr, task)
        defer { TaskRegistry.shared.unregister(operationIdStr) }

        // Bounded wait: real long-form recognition still completes well
        // within this on typical note-length recordings; a hang here
        // would otherwise block the calling thread forever. See
        // docs/NATIVE_SPEECH_BRIDGE.md "Long-Audio Behavior" for the
        // documented duration limit this is paired with at the Rust
        // layer. A user-initiated cancel (via `speech_cancel_transcription`)
        // calls `task.cancel()` directly, which triggers this same
        // `resultHandler` with an error — so it also unblocks this wait
        // well before the 300s bound, through the exact same code path
        // as any other recognition error.
        let waitResult = semaphore.wait(timeout: .now() + 300)
        if waitResult == .timedOut {
            task.cancel()
            return nil
        }

        resultLock.lock()
        let text = didFinish ? finalText : nil
        resultLock.unlock()

        guard let text = text else {
            return nil
        }
        return strdup(text)
    }
}

/// Cancels an in-flight transcription started with the given
/// `operationId`, if one is still running. Returns `1` if a matching
/// task was found and cancelled, `0` if there was nothing to cancel
/// (already finished, timed out, or an unknown id) — both are treated
/// as "no in-progress transcription" by the Rust caller, never an error
/// worth surfacing to the user.
@_cdecl("speech_cancel_transcription")
public func speechCancelTranscription(_ operationId: UnsafePointer<CChar>?) -> Int32 {
    guard let operationId = operationId, let operationIdStr = String(validatingUTF8: operationId) else {
        return 0
    }
    return TaskRegistry.shared.cancel(operationIdStr) ? 1 : 0
}
