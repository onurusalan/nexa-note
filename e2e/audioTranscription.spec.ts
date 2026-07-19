import { test, expect, type Page } from "@playwright/test";

/**
 * Real-browser (WebKit) coverage for the "Transcribe audio" UI flow (see
 * docs/OFFLINE_AUDIO_TRANSCRIPTION.md). The real native Apple Speech
 * bridge is never used here — `TranscriptRepository` is replaced with
 * `createInMemoryTranscriptRepository` (see
 * `e2e/fixtures/inMemoryTranscriptRepository.ts`), a fully deterministic
 * fake, so this suite exercises the real state machine
 * (`useTranscription`) and the real review-panel/insert UI against a
 * real browser engine, but never claims to exercise real on-device
 * recognition — that's Rust/Swift-only, covered separately by
 * `src-tauri/src/speech.rs`'s own test suite and by manual verification
 * documented in docs/SESSION_HANDOFF.md.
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
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRateHz, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, "data");
  view.setUint32(40, dataSize, true);
  return new Uint8Array(buffer);
}

const FAKE_AUDIO_BYTES = buildMinimalWavBytes(8000, 1, 800);

async function installFakeMediaRecorder(page: Page) {
  await page.addInitScript((bytes) => {
    class FakeMediaStreamTrack {
      stop() {}
    }
    class FakeMediaStream {
      private tracks = [new FakeMediaStreamTrack()];
      getTracks() {
        return this.tracks;
      }
    }
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: async () => new FakeMediaStream() },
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
        const blob = new Blob([new Uint8Array(bytes)], { type: "audio/wav" });
        this.ondataavailable?.({ data: blob });
        this.onstop?.();
      }
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).MediaRecorder = FakeMediaRecorder;
  }, Array.from(FAKE_AUDIO_BYTES));
}

async function recordAndSaveAudioBlock(page: Page) {
  await page.click("[contenteditable=true]");
  await page.keyboard.type("/audio");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: /record audio note/i }).click();
  await page.getByRole("button", { name: /start recording/i }).click();
  await page.waitForTimeout(150);
  await page.getByRole("button", { name: /^stop$/i }).click();
  await page.getByRole("button", { name: /save to page/i }).click();
  await expect(page.locator("audio").first()).toBeAttached();
}

test.beforeEach(async ({ page }) => {
  await installFakeMediaRecorder(page);
});

test("transcribing an audio block shows a review panel, and Insert below adds the text to the page", async ({
  page,
}) => {
  await page.goto("/e2e/fixtures/harness.html");
  await page.waitForSelector("[contenteditable=true]");
  await recordAndSaveAudioBlock(page);

  await page.getByRole("button", { name: /toggle transcription panel/i }).click();
  await expect(page.getByRole("button", { name: /^transcribe audio$/i })).toBeVisible();
  await page.getByRole("button", { name: /^transcribe audio$/i }).click();

  await expect(page.getByRole("group", { name: /transcript review/i })).toBeVisible();
  await expect(page.getByLabel(/transcript text/i)).toHaveValue(
    "This is a simulated on-device transcript.",
  );

  await page.getByRole("button", { name: /insert below/i }).click();

  await expect(
    page
      .locator("[data-testid=blocknote-editor]")
      .getByRole("paragraph")
      .filter({ hasText: "This is a simulated on-device transcript." }),
  ).toBeVisible();
});

test("editing a transcript and saving marks it as edited", async ({ page }) => {
  await page.goto("/e2e/fixtures/harness.html");
  await page.waitForSelector("[contenteditable=true]");
  await recordAndSaveAudioBlock(page);

  await page.getByRole("button", { name: /toggle transcription panel/i }).click();
  await page.getByRole("button", { name: /^transcribe audio$/i }).click();
  await expect(page.getByRole("group", { name: /transcript review/i })).toBeVisible();

  const textarea = page.getByLabel(/transcript text/i);
  await textarea.fill("A corrected transcript.");
  await page.getByRole("button", { name: /^save$/i }).click();

  await expect(page.getByText("Edited")).toBeVisible();
});

test("no external network requests occur while transcribing", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (!url.startsWith("http://localhost") && !url.startsWith("blob:") && !url.startsWith("data:")) {
      requests.push(url);
    }
  });

  await page.goto("/e2e/fixtures/harness.html");
  await page.waitForSelector("[contenteditable=true]");
  await recordAndSaveAudioBlock(page);
  await page.getByRole("button", { name: /toggle transcription panel/i }).click();
  await page.getByRole("button", { name: /^transcribe audio$/i }).click();
  await expect(page.getByRole("group", { name: /transcript review/i })).toBeVisible();

  expect(requests).toEqual([]);
});

test("shows an unsupported message when the language has no on-device recognizer", async ({ page }) => {
  await page.goto("/e2e/fixtures/harness.html?transcriptionUnsupported=1");
  await page.waitForSelector("[contenteditable=true]");
  await recordAndSaveAudioBlock(page);

  await page.getByRole("button", { name: /toggle transcription panel/i }).click();

  await expect(page.getByText(/on-device speech recognition isn't available/i)).toBeVisible();
  await expect(page.getByRole("button", { name: /^transcribe audio$/i })).toHaveCount(0);
});

test("cancelling an in-progress transcription returns to the ready state without a transcript", async ({
  page,
}) => {
  await page.goto("/e2e/fixtures/harness.html?transcribeDelayMs=60000");
  await page.waitForSelector("[contenteditable=true]");
  await recordAndSaveAudioBlock(page);

  await page.getByRole("button", { name: /toggle transcription panel/i }).click();
  await page.getByRole("button", { name: /^transcribe audio$/i }).click();

  await expect(page.getByText(/transcribing on-device/i)).toBeVisible();
  await page.getByRole("button", { name: /^cancel$/i }).click();

  await expect(page.getByRole("button", { name: /^transcribe audio$/i })).toBeVisible();
  await expect(page.getByRole("group", { name: /transcript review/i })).toHaveCount(0);
});
