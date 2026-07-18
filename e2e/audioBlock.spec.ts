import { test, expect, type Page } from "@playwright/test";

/**
 * Real-browser (WebKit) coverage for local audio recording/import/
 * playback (see docs/AUDIO_NOTES_ARCHITECTURE.md). The real microphone
 * is never used in this automated suite — `getUserMedia`/`MediaRecorder`
 * are replaced with deterministic fakes via `page.addInitScript`, run
 * before the app's own scripts, so `useAudioRecorder` exercises its real
 * state machine and real `MediaRecorder` interaction surface (start/stop/
 * ondataavailable/onstop/onerror) against a fake that behaves like the
 * genuine Web API, not a mocked-out React hook. Manual verification with
 * a real microphone against the packaged Tauri app is documented
 * separately in docs/SESSION_HANDOFF.md — this suite is deliberately not
 * a substitute claim of that.
 */

/**
 * A genuinely valid, genuinely decodable minimal WAV file (0.1s of PCM
 * silence at 8000 Hz mono) — not just a signature stub. Earlier attempts
 * used a 12-byte fake `ftyp` box that satisfied `sniffAudio`'s signature
 * check but wasn't real audio; WebKit's actual `<audio>` element would
 * then asynchronously fail to decode it and fire a real `error` event,
 * racing the (successful) attachment-metadata resolution and producing a
 * genuinely flaky test — a real, reproducible finding, not a test
 * artifact to paper over (see docs/AUDIO_NOTES_ARCHITECTURE.md "Testing
 * Notes" for the full account and why the fix was distinguishing a
 * "missing" vs "unsupported/corrupt" block state in the component
 * itself, not just fixing this fixture). WAV/PCM was chosen because it's
 * both trivial to construct correctly and universally decodable by a
 * real browser, unlike a hand-rolled M4A/AAC container would be.
 */
function buildMinimalWavBytes(sampleRateHz: number, channels: number, sampleCount: number): Uint8Array {
  const bitsPerSample = 16;
  const blockAlign = channels * (bitsPerSample / 8);
  const byteRate = sampleRateHz * blockAlign;
  const dataSize = sampleCount * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
  };
  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRateHz, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, "data");
  view.setUint32(40, dataSize, true);
  // Remaining bytes are already zero-initialized (silence).
  return new Uint8Array(buffer);
}

const FAKE_AUDIO_BYTES = buildMinimalWavBytes(8000, 1, 800); // 0.1s

async function installFakeMediaRecorder(page: Page, mode: "success" | "permission_denied" | "no_device" = "success") {
  await page.addInitScript(
    ({ bytes, mode }) => {
      class FakeMediaStreamTrack {
        stopped = false;
        stop() {
          this.stopped = true;
        }
      }
      class FakeMediaStream {
        private tracks = [new FakeMediaStreamTrack()];
        getTracks() {
          return this.tracks;
        }
      }
      // `navigator.mediaDevices` is a getter-only accessor on the real
      // prototype in WebKit — plain assignment silently no-ops instead of
      // throwing, which is exactly the kind of failure that would have
      // made this whole fixture quietly test nothing. `defineProperty`
      // actually replaces it.
      Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: {
          getUserMedia: async () => {
            if (mode === "permission_denied") {
              const err = new Error("denied");
              err.name = "NotAllowedError";
              throw err;
            }
            if (mode === "no_device") {
              const err = new Error("no device");
              err.name = "NotFoundError";
              throw err;
            }
            return new FakeMediaStream();
          },
        },
      });

      class FakeMediaRecorder {
        static isTypeSupported(type: string) {
          return type === "audio/mp4";
        }
        state: "inactive" | "recording" = "inactive";
        ondataavailable: ((event: { data: Blob }) => void) | null = null;
        onstop: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor(
          public stream: unknown,
          public options: { mimeType: string },
        ) {}
        start() {
          this.state = "recording";
        }
        stop() {
          this.state = "inactive";
          // The Blob's declared type intentionally reflects the *actual*
          // bytes (real WAV, see FAKE_AUDIO_BYTES above), not
          // `this.options.mimeType` ("audio/mp4", reported by
          // `isTypeSupported` purely so production's `pickSupportedMimeType`
          // proceeds normally, matching what a real MediaRecorder would
          // realistically negotiate) — a real MediaRecorder's output bytes
          // always match its own declared type; only this fake's test-only
          // substitution of realistic-but-fake bytes creates this split.
          const blob = new Blob([new Uint8Array(bytes)], { type: "audio/wav" });
          this.ondataavailable?.({ data: blob });
          this.onstop?.();
        }
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (window as any).MediaRecorder = FakeMediaRecorder;
    },
    { bytes: Array.from(FAKE_AUDIO_BYTES), mode },
  );
}

test.beforeEach(async ({ page }) => {
  await installFakeMediaRecorder(page);
  await page.goto("/e2e/fixtures/harness.html");
  await page.waitForSelector("[contenteditable=true]");
});

test("slash menu inserts an audio block with Record and Import options", async ({ page }) => {
  await page.click("[contenteditable=true]");
  await page.keyboard.type("/audio");

  const menu = page.locator("#bn-suggestion-menu");
  await expect(menu).toBeVisible();
  await expect(menu.locator('[role="option"]').first()).toContainText(/audio/i);
  await page.keyboard.press("Enter");

  await expect(page.getByRole("button", { name: /record audio note/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /import audio file/i })).toBeVisible();
});

test("recording, previewing, and saving a voice note inserts a playable audio block", async ({ page }) => {
  await page.click("[contenteditable=true]");
  await page.keyboard.type("/audio");
  await page.keyboard.press("Enter");

  await page.getByRole("button", { name: /record audio note/i }).click();
  await page.getByRole("button", { name: /start recording/i }).click();

  await expect(page.getByText(/recording…/i)).toBeVisible();
  await page.waitForTimeout(300); // let the elapsed timer tick at least once

  await page.getByRole("button", { name: /^stop$/i }).click();
  await expect(page.getByRole("button", { name: /save to page/i })).toBeVisible();

  await page.getByRole("button", { name: /save to page/i }).click();

  await expect(page.locator("audio").first()).toBeAttached();
  await expect(page.getByRole("button", { name: /^play$/i })).toBeVisible();
});

test("discarding a preview never inserts an audio block", async ({ page }) => {
  await page.click("[contenteditable=true]");
  await page.keyboard.type("/audio");
  await page.keyboard.press("Enter");

  await page.getByRole("button", { name: /record audio note/i }).click();
  await page.getByRole("button", { name: /start recording/i }).click();
  await page.getByRole("button", { name: /^stop$/i }).click();
  await expect(page.getByRole("button", { name: /discard/i })).toBeVisible();

  await page.getByRole("button", { name: /discard/i }).click();

  // Discard resets the recorder itself back to "ready to record" — the
  // panel stays open (only its own Cancel/Close buttons close it), so the
  // real assertion is that nothing was ever saved as a block.
  await expect(page.getByRole("button", { name: /start recording/i })).toBeVisible();
  await expect(page.locator("audio")).toHaveCount(0);
});

test("a denied microphone permission shows a safe message and never inserts a block", async ({ page }) => {
  // Overrides this test's fake for a denied-permission scenario.
  await installFakeMediaRecorder(page, "permission_denied");
  await page.goto("/e2e/fixtures/harness.html");
  await page.waitForSelector("[contenteditable=true]");
  await page.click("[contenteditable=true]");
  await page.keyboard.type("/audio");
  await page.keyboard.press("Enter");

  await page.getByRole("button", { name: /record audio note/i }).click();
  await page.getByRole("button", { name: /start recording/i }).click();

  await expect(page.getByRole("alert")).toContainText(/microphone access was denied/i);
  await expect(page.locator("audio")).toHaveCount(0);
});

test("no external network requests occur while recording and saving an audio note", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (!url.startsWith("http://localhost") && !url.startsWith("blob:") && !url.startsWith("data:")) {
      requests.push(url);
    }
  });

  await page.click("[contenteditable=true]");
  await page.keyboard.type("/audio");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: /record audio note/i }).click();
  await page.getByRole("button", { name: /start recording/i }).click();
  await page.waitForTimeout(150);
  await page.getByRole("button", { name: /^stop$/i }).click();
  await page.getByRole("button", { name: /save to page/i }).click();
  await expect(page.locator("audio").first()).toBeAttached();

  expect(requests).toEqual([]);
});
