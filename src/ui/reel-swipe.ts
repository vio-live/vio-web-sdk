/**
 * The finger's part of `<vio-reel>` when it covers the screen: the video
 * follows the finger up or down, and on release it goes on to the next one,
 * back to the previous one, or returns to where it was. Pure — the element
 * moves the DOM.
 *
 * The numbers are the ones the first publisher's own reel settled on
 * (Mote & Livsstil, 2026-12): a fifth of the screen is enough, and so is a
 * quick flick.
 */

/** How far the finger moves before the gesture is read as vertical or horizontal. */
export const REEL_AXIS_LOCK_PX = 8
/** Released past this share of the height: the video changes. */
export const REEL_COMMIT_RATIO = 0.22
/** Released faster than this (px/ms), after at least `REEL_FLICK_MIN_PX`: the video changes too. */
export const REEL_FLICK_VELOCITY = 0.45
export const REEL_FLICK_MIN_PX = 24
/** How long the video takes to settle after the release. */
export const REEL_SETTLE_MS = 300
/** A finger that moved less than this was tapping: the browser's own slop, more or less. */
export const REEL_TAP_SLOP_PX = 16
/** For this long after a swipe lets go, a click on a card is the end of the swipe, not a tap. */
export const REEL_SWIPE_CLICK_MS = 350

/**
 * Where the video is drawn for a finger `dy` away from where it started. With
 * no video on that side it resists and stops — a reel's videos are a ring,
 * so the element always has one on each side when there are several.
 */
export function reelDragOffset(dy: number, height: number, canPrev: boolean, canNext: boolean): number {
  if (!Number.isFinite(dy) || !(height > 0)) return 0
  const blocked = (dy > 0 && !canPrev) || (dy < 0 && !canNext)
  if (!blocked) return Math.max(-height, Math.min(height, dy))
  return Math.sign(dy) * Math.min(height * 0.12, Math.abs(dy) * 0.3)
}

export type ReelSettle = 'next' | 'prev' | 'cancel'

/** What a released drag does: `velocity` is the finger's speed at the release (px/ms, signed like `dy`). */
export function reelSettle(dy: number, velocity: number, height: number, canPrev: boolean, canNext: boolean): ReelSettle {
  if (!(height > 0) || !Number.isFinite(dy)) return 'cancel'
  const fast = Math.abs(velocity) >= REEL_FLICK_VELOCITY
  const far = Math.abs(dy) >= height * REEL_COMMIT_RATIO
  const flick = fast && Math.abs(dy) >= REEL_FLICK_MIN_PX
  // A finger that turned back before letting go takes the gesture back.
  const sameWay = !fast || Math.sign(velocity) === Math.sign(dy)
  if (!(far || flick) || !sameWay) return 'cancel'
  if (dy < 0 && canNext) return 'next'
  if (dy > 0 && canPrev) return 'prev'
  return 'cancel'
}
