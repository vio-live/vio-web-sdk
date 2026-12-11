/**
 * What a first-time reader of a reel that covers the screen is shown, once
 * (Angelo, 2026-12-10): that a finger moves to the next video, that the row
 * of products slides to more of them, and that a card opens its product.
 * And, on the product page a card opened, that «Legg i handlekurv» puts it in
 * the cart (Angelo, 2026-12-11). `<vio-reel>` draws the first three and the
 * product page the fourth (its `cart-hint`); this file only remembers — and
 * reads Vio's switch.
 *
 * Once per browser: a mark in localStorage, nothing about the reader. Where
 * the storage fails (Safari's private mode, a browser that blocks it, a full
 * one), once per page view.
 */

/** The ones the reel draws over its video, in the order they are shown: between videos, along the row of products, on a card. */
export type ReelScreenHint = 'swipe' | 'row' | 'product'
/** …and the one on the add-to-cart button of the product page a card opened. */
export type ReelHint = ReelScreenHint | 'cart'

/** Its own name, apart from the experiences the reel keeps under `vio.reel.` (core/experience.ts). */
export const reelHintKey = (hint: ReelHint): string => `vio.reel-hint.${hint}`

/** What this page view has shown, or knows the browser has. */
const seenHere = new Set<ReelHint>()

export function reelHintSeen(hint: ReelHint): boolean {
  if (seenHere.has(hint)) return true
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem(reelHintKey(hint))) {
      seenHere.add(hint)
      return true
    }
  } catch {
    /* no storage here: this page view is what there is */
  }
  return false
}

export function markReelHintSeen(hint: ReelHint): void {
  seenHere.add(hint)
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(reelHintKey(hint), '1')
  } catch {
    /* remembered for this page view */
  }
}

/** A new page view (tests). */
export function resetReelHints(): void {
  seenHere.clear()
}

/**
 * Vio's switch (Angelo, 2026-12-10: «que se pueda activar y desactivar desde
 * vio»): a reel whose document says `player.hints === false` shows none.
 * Absent, `true` or anything else: shown — only an explicit `false` turns
 * them off, like the player's other settings.
 *
 * Read from the document as it comes, whatever its type says: the type and
 * the reading of `player` are `core/experience.ts`'s.
 */
export function reelHintsOn(doc: unknown): boolean {
  if (!doc || typeof doc !== 'object') return true
  const player = (doc as { player?: unknown }).player
  if (!player || typeof player !== 'object') return true
  return (player as { hints?: unknown }).hints !== false
}
