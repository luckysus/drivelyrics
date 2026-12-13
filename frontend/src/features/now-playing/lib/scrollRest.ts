/**
 * When a manual scroll of following lyrics comes to rest (a drag let go and its glide
 * ended, or a wheel at rest): is the line playing now still on screen? If it is, the
 * view snaps back to it after 5 s as before; if the reader scrolled it out of sight,
 * nothing moves by itself and a "Back to now" button offers the way back (owner,
 * 2026-12-13).
 *
 * "Playing now" is the clock's line at the moment of rest, not the highlight frozen at
 * the start of the scroll: what matters is where the song is. "On screen" is the
 * line's centre within the viewport less IN_VIEW_EDGE at the top and the bottom — the
 * viewport's mask fades the outer 20% to transparent, and past half of that fade a line
 * no longer reads as there.
 */
export const IN_VIEW_EDGE = 0.1;

export type LinePlace = "in" | "above" | "below";

/**
 * Where a line sits relative to the visible part of the viewport. The track's untransformed
 * top is at the viewport's vertical centre (`.lyrics-track { top: 50% }`), so the line's
 * centre is at `viewportHeight / 2 + trackOffset + lineCenterInTrack` from the top.
 */
export function linePlace(lineCenterInTrack: number, trackOffset: number, viewportHeight: number): LinePlace {
  const y = viewportHeight / 2 + trackOffset + lineCenterInTrack;
  if (y < viewportHeight * IN_VIEW_EDGE) return "above";
  if (y > viewportHeight * (1 - IN_VIEW_EDGE)) return "below";
  return "in";
}
