/**
 * What the first-time hints have in common: their clock and their finger.
 *
 * The reel draws three of them over its video (vio-reel.ts) and the product
 * page draws one over «Legg i handlekurv» (vio-product-detail.ts, `cart-hint`).
 * Both follow the same rules, so they are written once — here, in a file of
 * its own that neither element's code has to load the other's for.
 *
 * Nothing is kept here: who has seen what is ./reel-hints.ts.
 */
import { html } from 'lit'

/** How long a hint stays on screen. */
export const HINT_MS = 3500
/** The pause before one comes up: the screen at rest, nothing under a finger. */
export const HINT_REST_MS = 800
/**
 * The same pause for the hint on «Legg i handlekurv»: shorter, because a
 * reader who has just got to the button presses it within a second — a hint
 * that waits as long as the reel's comes when it is no longer needed.
 */
export const CART_HINT_REST_MS = 300
/**
 * A hint is seen once the reader had it in front of them this long (or did
 * what it shows while it showed). One taken away sooner comes back after the
 * pause — `HINT_TRIES` times at most, so it never nags.
 */
export const HINT_SEEN_MS = 1500
export const HINT_TRIES = 3

/** The hand every hint draws, its finger pointing up. */
export const hintFinger = html`<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14V4.75a1.75 1.75 0 0 1 3.5 0V11" /><path d="M12.5 10.25a1.6 1.6 0 0 1 3.2 0V12" /><path d="M15.7 11.25a1.55 1.55 0 0 1 3.1 0V15a6 6 0 0 1-6 6h-1.3a5.2 5.2 0 0 1-4.1-2l-2.6-3.4a1.5 1.5 0 0 1 2.3-1.9L9 15.6" /></svg>`
