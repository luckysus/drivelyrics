export const SYNC_STEP_MS = 250; // = the settings slider's step
export const SYNC_LIMIT_MS = 3_000; // = the server's range (PreferencesUpdate.sync_offset_ms)
/** One song's own timing (= the server's TrackOffsetUpdate range): a lyrics file can be
 *  off by a whole intro, far more than a device's latency. */
export const TRACK_SYNC_LIMIT_MS = 30_000;
export const ALIGN_ROUND_MS = 50;

const clamp = (ms: number, limit: number) => Math.max(-limit, Math.min(limit, ms));

/** The offset after one more step (±1), kept in the server's range. */
export function stepOffset(ms: number, direction: 1 | -1, limit = SYNC_LIMIT_MS): number {
  return clamp(ms + direction * SYNC_STEP_MS, limit);
}

/**
 * "Align" (owner 2026-12-13): the reader tapped `cueMs`'s line as the one being sung at
 * `progressMs` (the playback position as LyricsView computes it, before any offset).
 * The song's own offset that makes that line start right now, on top of the global one
 * (effective = global + song, positive = earlier): cue − position − global, rounded to
 * 50 ms and kept in range.
 */
export function alignOffset(cueMs: number, progressMs: number, globalMs: number): number {
  const ms = Math.round((cueMs - progressMs - globalMs) / ALIGN_ROUND_MS) * ALIGN_ROUND_MS;
  return clamp(ms, TRACK_SYNC_LIMIT_MS) || 0; // no −0
}

/** "+0.5 s", "−0.25 s", "+0.85 s", "0 s" (a real minus sign; one decimal unless
 *  hundredths are needed — quarters, or an aligned 50 ms value). */
export function formatOffset(ms: number): string {
  if (ms === 0) return "0 s";
  const s = Math.abs(ms) / 1000;
  return `${ms > 0 ? "+" : "−"}${Math.abs(ms) % 100 ? s.toFixed(2) : s.toFixed(1)} s`;
}
