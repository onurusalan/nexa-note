/**
 * Enforces "one active audio block playing at a time" (see
 * docs/AUDIO_NOTES_ARCHITECTURE.md "One-Active-Audio Policy") across
 * every mounted audio block on a page. A module-level singleton, not a
 * React context: audio blocks mount/unmount independently as BlockNote
 * re-renders, and playback coordination needs to survive that without
 * every block needing to know about its siblings.
 */

let currentlyPlaying: HTMLAudioElement | null = null;

/** Call when a given `<audio>` element starts playing — pauses whatever else was playing. */
export function notifyAudioStarted(element: HTMLAudioElement): void {
  if (currentlyPlaying && currentlyPlaying !== element && !currentlyPlaying.paused) {
    currentlyPlaying.pause();
  }
  currentlyPlaying = element;
}

/** Call when a given element pauses/ends/unmounts, so it stops being treated as "the active one." */
export function notifyAudioStopped(element: HTMLAudioElement): void {
  if (currentlyPlaying === element) {
    currentlyPlaying = null;
  }
}

/** Pauses whatever is currently playing — used before starting a recording or dictation session, both of which need exclusive microphone-adjacent attention. */
export function pauseActiveAudio(): void {
  if (currentlyPlaying && !currentlyPlaying.paused) {
    currentlyPlaying.pause();
  }
}

/** Test-only reset — the module-level singleton would otherwise leak playing-element references across unrelated test cases in the same file. */
export function resetAudioPlaybackCoordinatorForTests(): void {
  currentlyPlaying = null;
}
