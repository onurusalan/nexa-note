use std::env;
use std::path::PathBuf;
use std::process::Command;

/// Compiles `native/SpeechBridge.swift` into a static library with
/// `swiftc` and links it (plus the Apple frameworks it depends on)
/// directly into this crate — see docs/NATIVE_SPEECH_BRIDGE.md. Only
/// runs on macOS; the Speech framework doesn't exist elsewhere, and this
/// project only ever targets macOS (see `tauri.conf.json`).
///
/// `swiftc` only requires Xcode Command Line Tools, not full Xcode —
/// verified this session (see docs/NATIVE_SPEECH_BRIDGE.md "Toolchain
/// Verification"). If `swiftc` is genuinely unavailable, the build fails
/// loudly here with a clear message rather than silently producing a
/// binary with a missing symbol at link time.
fn build_speech_bridge() {
    let out_dir = PathBuf::from(env::var("OUT_DIR").unwrap());
    let swift_source = "native/SpeechBridge.swift";
    println!("cargo:rerun-if-changed={swift_source}");

    let lib_path = out_dir.join("libspeechbridge.a");
    let status = Command::new("swiftc")
        .args([
            "-emit-library",
            "-static",
            "-parse-as-library",
            "-module-name",
            "SpeechBridge",
            "-O",
        ])
        .arg("-o")
        .arg(&lib_path)
        .arg(swift_source)
        .status()
        .expect(
            "failed to invoke `swiftc` — Xcode Command Line Tools are required to build \
             NexaNote's native Speech bridge (run `xcode-select --install`)",
        );
    assert!(status.success(), "swiftc failed to compile {swift_source}");

    println!("cargo:rustc-link-search=native={}", out_dir.display());
    println!("cargo:rustc-link-lib=static=speechbridge");
    println!("cargo:rustc-link-lib=framework=Speech");
    println!("cargo:rustc-link-lib=framework=Foundation");
    println!("cargo:rustc-link-lib=framework=AVFoundation");
    println!("cargo:rustc-link-search=native=/usr/lib/swift");
}

fn main() {
    if cfg!(target_os = "macos") {
        build_speech_bridge();
    }
    tauri_build::build()
}
