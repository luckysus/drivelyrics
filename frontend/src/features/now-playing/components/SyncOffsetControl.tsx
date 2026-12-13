import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "../../../i18n";
import type { LyricLine } from "../types";
import { formatOffset, stepOffset, SYNC_LIMIT_MS, TRACK_SYNC_LIMIT_MS } from "../lib/syncOffset";

const HIDE_MS = 4_000; // after the last tap
const ALIGN_HIDE_MS = 15_000; // aligning waits for a line to be sung

/** Set while "Align" is on: what a tap on a lyrics line does (NowPlayingScreen hands
 *  LyricsView one stable `onLineTap` that calls it, so aligning re-renders nothing else). */
export type AlignTapRef = React.MutableRefObject<((line: LyricLine) => void) | null>;

/**
 * Lyrics timing on the lyrics screen itself (owner 2026-11-27; until then only in the
 * settings dialog): a stopwatch in the header opens a capsule under it — −, the offset,
 * +, Align, Reset — that hides 4 s after the last tap. "+" = lines change earlier, the
 * preference's own sign. Each tap goes through `onGlobalChange`/`onSongChange` at once
 * (the lyrics move on LyricsView's next tick); the parent saves it debounced.
 *
 * Two offsets (owner 2026-12-13): the global one (`global`, the device's latency, ±3 s)
 * and this song's own (`song`, ±30 s), added together. "Align" waits for a tap on the
 * line being sung — `alignTo` turns it into the song's offset — then leaves align mode.
 * ± change the song's offset once it has one (or while aligning), else the global; the
 * caption says which. Reset clears whichever is shown ("Clear for this song").
 *
 * The open state and the hide timer live here, so opening, closing and hiding re-render
 * this component only — not NowPlayingScreen, not LyricsView. Shown/hidden by a class:
 * opacity + transform (NowPlayingScreen.css).
 */
export function SyncOffsetControl({
  global,
  song,
  onGlobalChange,
  onSongChange,
  alignTapRef,
  alignTo,
}: {
  global: number;
  song: number;
  onGlobalChange: (ms: number) => void;
  onSongChange: (ms: number) => void;
  alignTapRef: AlignTapRef;
  /** This song's offset that makes `line` start now, or null when the position isn't known. */
  alignTo: (line: LyricLine) => number | null;
}) {
  const { t } = useI18n();
  const s = t.app.timing;
  const [open, setOpen] = useState(false);
  const [aligning, setAligning] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const rootRef = useRef<HTMLSpanElement>(null);

  const close = useCallback(() => {
    window.clearTimeout(timer.current);
    setOpen(false);
    setAligning(false);
  }, []);
  const holdOpen = useCallback((ms = HIDE_MS) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(close, ms);
  }, [close]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  // A tap anywhere else closes it (the lyrics' own tap still does what it does) — except,
  // while aligning, on the lyrics: that tap (or a scroll to find the line) is the answer.
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (rootRef.current?.contains(e.target as Node)) return;
      if (aligning && (e.target as Element).closest?.(".lyrics-viewport")) holdOpen(ALIGN_HIDE_MS);
      else close();
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [open, aligning, close, holdOpen]);

  // While aligning, a tap on a line sets this song's offset, then align mode ends and the
  // capsule shows the result for the usual 4 s.
  const alignToRef = useRef(alignTo);
  alignToRef.current = alignTo;
  const onSongChangeRef = useRef(onSongChange);
  onSongChangeRef.current = onSongChange;
  useEffect(() => {
    if (!aligning) return;
    alignTapRef.current = (line) => {
      const ms = alignToRef.current(line);
      if (ms !== null) onSongChangeRef.current(ms);
      setAligning(false);
      holdOpen();
    };
    return () => {
      alignTapRef.current = null;
    };
  }, [aligning, alignTapRef, holdOpen]);

  const toggle = () => {
    if (open) close();
    else {
      setOpen(true);
      holdOpen();
    }
  };
  const toggleAlign = () => {
    setAligning(!aligning);
    holdOpen(aligning ? HIDE_MS : ALIGN_HIDE_MS);
  };

  const songMode = song !== 0 || aligning;
  const value = songMode ? song : global;
  const limit = songMode ? TRACK_SYNC_LIMIT_MS : SYNC_LIMIT_MS;
  const set = (next: number) => {
    holdOpen(aligning ? ALIGN_HIDE_MS : HIDE_MS); // every tap restarts the timer
    if (next === value) return;
    if (songMode) onSongChange(next);
    else onGlobalChange(next);
  };

  const effective = global + song;
  const effectiveText = formatOffset(effective);
  const text = formatOffset(value);
  const direction = value === 0 ? s.onTime : value > 0 ? s.earlier : s.later;
  return (
    <span ref={rootRef} className="timing">
      <button
        className={`timing-button${effective !== 0 ? " set" : ""}${open ? " open" : ""}`}
        onClick={toggle}
        aria-label={s.label}
        aria-expanded={open}
        title={effective === 0 ? s.label : `${s.label}: ${effectiveText}`}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <circle cx="12" cy="13.5" r="7.5" />
          <path d="M10 2.5h4M12 2.5V6M12 13.5l3-3M19 6.5l1.5-1.5" />
        </svg>
        {effective !== 0 ? <span className="timing-value">{effectiveText}</span> : null}
      </button>
      <span className={`timing-capsule${open ? " show" : ""}${aligning ? " aligning" : ""}`} role="group" aria-label={s.label} aria-hidden={!open}>
        <span className="timing-row">
          <button className="timing-step" onClick={() => set(stepOffset(value, -1, limit))} aria-label={songMode ? s.stepLaterSong : s.stepLater} disabled={!open || value <= -limit}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden>
              <path d="M5 12h14" />
            </svg>
          </button>
          <span className="timing-readout" aria-live="polite">
            <span className="timing-num">{text}</span>
            <span className="timing-cap">
              <span className={`timing-scope${songMode ? " song" : ""}`}>{songMode ? s.thisSong : s.allSongs}</span> · {direction}
            </span>
          </span>
          <button className="timing-step" onClick={() => set(stepOffset(value, 1, limit))} aria-label={songMode ? s.stepEarlierSong : s.stepEarlier} disabled={!open || value >= limit}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden>
              <path d="M5 12h14M12 5v14" />
            </svg>
          </button>
        </span>
        <span className="timing-sep" aria-hidden />
        <span className="timing-row">
          {aligning ? (
            <span className="timing-hint">{s.alignHint}</span>
          ) : null}
          <button className={`timing-action${aligning ? " on" : ""}`} onClick={toggleAlign} disabled={!open} aria-pressed={aligning}>
            {aligning ? null : (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M4 7h16M4 12h10M4 17h16" />
                <path d="M19 9.5l-3 2.5 3 2.5" />
              </svg>
            )}
            <span>{aligning ? s.cancel : s.align}</span>
          </button>
          {aligning ? null : (
            <button className="timing-action" onClick={() => set(0)} disabled={!open || value === 0}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M4 12a8 8 0 1 0 2.34-5.66" />
                <path d="M4 4v5h5" />
              </svg>
              <span>{songMode ? s.clearSong : s.reset}</span>
            </button>
          )}
        </span>
      </span>
    </span>
  );
}
