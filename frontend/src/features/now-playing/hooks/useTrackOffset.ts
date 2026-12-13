import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../../lib/api";
import type { Schema } from "../../../lib/schema";

const SAVE_DEBOUNCE_MS = 600; // = the global offset's (NowPlayingScreen)

type Change = { trackId: string; ms: number; generation: number };

/**
 * The reader's own lyrics timing for the track on screen (owner 2026-12-13), on top of
 * the global `sync_offset_ms`. `serverMs` is what came with the track's lyrics
 * (`LyricsResponse.track_offset_ms`); a change applies at once and is saved once the taps
 * stop, like the global's (usePreferences' debounce): one PUT 0.6 s after the last tap.
 * A change not yet confirmed stays on top of `serverMs`; once saved, `onSaved` writes it
 * into the cached lyrics so the track coming back later starts with it.
 *
 * `forget(trackId)`: the server dropped this track's offset (a manual pick does, owner
 * 2026-12-13) — the optimistic value and a pending save go too. A save already on its way
 * when that happened may land after the pick's delete, so it is followed by a clear.
 */
export function useTrackOffset(trackId: string | null, serverMs: number, onSaved: (trackId: string, ms: number) => void) {
  const [local, setLocal] = useState<{ trackId: string; ms: number } | null>(null);
  const pending = useRef<Change | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const generations = useRef(new Map<string, number>()); // bumped by forget()
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;

  const put = useCallback((change: Change) => {
    const body: Schema<"TrackOffsetUpdate"> = { track_id: change.trackId, offset_ms: change.ms };
    api<Schema<"TrackOffsetResponse">>("/api/preferences/track-offset", { method: "PUT", json: body })
      .then((saved) => {
        if ((generations.current.get(change.trackId) ?? 0) === change.generation) onSavedRef.current(saved.track_id, saved.offset_ms);
        else if (change.ms !== 0) put({ ...change, ms: 0 }); // forgotten meanwhile: undo what may have landed after the delete
      })
      .catch(() => undefined); // stays applied on this screen; the next change tries again
  }, []);

  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    const change = pending.current;
    pending.current = null;
    if (change) put(change);
  }, [put]);
  // A track change or leaving the screen still saves the last tap.
  useEffect(() => flush, [flush, trackId]);

  const set = useCallback(
    (ms: number) => {
      if (!trackId) return;
      setLocal({ trackId, ms });
      pending.current = { trackId, ms, generation: generations.current.get(trackId) ?? 0 };
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(flush, SAVE_DEBOUNCE_MS);
    },
    [trackId, flush],
  );

  const forget = useCallback((id: string) => {
    generations.current.set(id, (generations.current.get(id) ?? 0) + 1);
    if (pending.current?.trackId === id) {
      window.clearTimeout(timer.current);
      pending.current = null;
    }
    setLocal((current) => (current?.trackId === id ? null : current));
  }, []);

  const value = local && local.trackId === trackId ? local.ms : serverMs;
  return [value, set, forget] as const;
}
