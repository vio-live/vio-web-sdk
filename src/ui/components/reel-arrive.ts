/**
 * What sits around a reel's video arrives with it (Angelo, 2026-12-10: «los
 * vídeos cargan bien, pero como que lo demás tarda … que sea más smooth, y un
 * fade in»). Measured on a phone profile that day, with the next video already
 * readied ahead:
 *   · a card's photo was only asked for when its card was drawn — on arrival at
 *     a video — and landed 0.2–0.4 s after it; until then the card showed the
 *     PREVIOUS video's product (the same `<img>` with another `src`);
 *   · the bar had no room of its own: when it came (the first frame) the cards
 *     jumped 32 px up, and on a video without frames yet they dropped and rose;
 *   · the cards' text waited for the reel's own answer from the catalogue even
 *     when the page already had those products (the article's own cards);
 *   · everything appeared at once, or popped in piece by piece — and a video
 *     without a frame of its own yet (the first of a reel, one the reader got
 *     to before it was readied) cut from black, or from its poster, to itself.
 * So: the photos the reader is about to see are downloaded and decoded ahead
 * (`warmPhotos`), a card's photo never stands in for another's (`photoIn`),
 * the cards start from what the page already has (`productsAtHand`), the bar
 * keeps its room, the parts come in with a short fade, and such a video comes
 * in through its poster (`reelArriveStyles`).
 *
 * Nothing here asks the catalogue for anything, sends an event or delays a
 * tap: the parts take the reader's finger while they come in.
 */

import { css } from 'lit'
import type { Product } from '../../core/types.js'

/** How long a part takes to come in (ms). `reelArriveStyles` reads the same number. */
export const REEL_ARRIVE_MS = 220

// ── Photos ahead ────────────────────────────────────────────────────────────

/** The most photos held at once; past it the oldest are let go. */
export const REEL_WARM_MAX = 48

/** The photos held, by address, oldest first. Held so the browser keeps what it decoded. */
const warm = new Map<string, HTMLImageElement>()

/**
 * Photos the reel is about to show — the cards of the video on screen that are
 * past the row's edge, the cards and the avatar of the video the reader goes
 * on to — downloaded and decoded before they are drawn. Each once. Small files
 * (a card's photo is a few kB); whether to ask at all is the reel's call
 * (`lean`: never for a reader who saves data). Never throws.
 */
export function warmPhotos(urls: Iterable<string | null | undefined>): void {
  if (typeof Image !== 'function') return
  for (const url of urls) {
    if (!url) continue
    const held = warm.get(url)
    if (held) {
      // Wanted again: the last to be let go.
      warm.delete(url)
      warm.set(url, held)
      continue
    }
    try {
      const img = new Image()
      img.decoding = 'async'
      // One that did not load is forgotten: the card asks for it itself, and it may be warmed again.
      img.addEventListener('error', () => warm.delete(url), { once: true })
      img.src = url
      const decoded = typeof img.decode === 'function' ? img.decode() : null
      if (decoded && typeof decoded.catch === 'function') decoded.catch(() => undefined)
      warm.set(url, img)
    } catch {
      /* a head start, never an error */
    }
  }
  while (warm.size > REEL_WARM_MAX) warm.delete(warm.keys().next().value as string)
}

/** The photos held now, oldest first. */
export function warmedPhotos(): string[] {
  return [...warm.keys()]
}

/** Tests only: let them all go. */
export function resetWarmPhotos(): void {
  warm.clear()
}

// ── A photo comes in ────────────────────────────────────────────────────────

/**
 * For an `<img>` of the reel (lit's `ref`): a photo the browser already has is
 * shown with whatever holds it (`data-in="now"`); one still on its way stays
 * clear and comes in when it lands (`data-in=""`, the styles fade it). The
 * `<img>` itself is one per photo (`keyed` by its address), so a card never
 * shows the product that was there before while its own downloads.
 */
export function photoIn(el: Element | undefined): void {
  const img = el as HTMLImageElement | undefined
  if (!img || img.dataset.in !== undefined) return
  if (img.complete && img.naturalWidth > 0) {
    img.dataset.in = 'now'
    return
  }
  img.addEventListener(
    'load',
    () => {
      img.dataset.in = ''
    },
    { once: true },
  )
}

/** `@error` of a picture that is only an extra (the poster drawn over a video): one that does not load is not shown at all. */
export function hideBroken(ev: Event): void {
  const img = ev.currentTarget as HTMLElement | null
  if (img?.style) img.style.display = 'none'
}

// ── Products the page already has ───────────────────────────────────────────

/**
 * The reel's products among those the page already holds (`Vio.channelProducts`:
 * what the article's own cards or the CDN snapshot loaded for the same channel
 * on this page load), with a price in the reel's currency. Its cards start from
 * them instead of from placeholders; the reel's own answer takes their place
 * when it comes. Asks for nothing. Never throws.
 */
export function productsAtHand(
  known: ReadonlyArray<Product> | null | undefined,
  ids: Iterable<number>,
  currency: string | null | undefined,
): Map<number, Product> {
  const out = new Map<number, Product>()
  try {
    if (!Array.isArray(known) || !known.length) return out
    const wanted = new Set<number>()
    for (const id of ids) wanted.add(Number(id))
    const code = String(currency ?? '').trim().toUpperCase()
    for (const p of known) {
      const id = Number((p as { id?: unknown } | null)?.id)
      if (!wanted.has(id) || out.has(id)) continue
      const price = p.price
      if (!price || !(Number(price.amount_incl_taxes ?? price.amount) > 0)) continue
      // Another currency's price is not this reel's: the card waits for its own.
      if (code && String(price.currency_code ?? '').trim().toUpperCase() !== code) continue
      out.set(id, p)
    }
  } catch {
    /* the cards wait for the reel's own answer, as before */
  }
  return out
}

// ── The parts come in ───────────────────────────────────────────────────────

/**
 * The surface carries `data-arrive`, `a` or `b`, and it changes every time
 * another video (or another experience) takes the place: two keyframes of the
 * same fade under two names, so the change starts it again without any part
 * being drawn anew (a button keeps the reader's focus).
 */
export type ReelArrival = 'a' | 'b'
export const nextArrival = (now: ReelArrival): ReelArrival => (now === 'a' ? 'b' : 'a')

/**
 * The fade, and the room the bar keeps.
 *   · Whose video it is, its cards and its bar come in each time another video
 *     takes the place; in the feed — where everything left with the video the
 *     reader slid away — the frame's own parts too (the shades, the buttons,
 *     the count). Each part fades by itself, never through a parent: a parent
 *     that is not opaque would take the blur from the parts over the video.
 *   · What lands after its card — the name and the price when the catalogue
 *     answers, a tag, «I videoen nå» — comes in where it lands.
 *   · A reader who asked for less motion gets none of it: the parts are there.
 * Only opacity (and a few pixels' rise for the cards): nothing here takes a
 * touch from what is under it, or keeps one from the part itself.
 */
export const reelArriveStyles = css`
  /* The bar's room while the bar is not there (no frame yet, or a video that failed): the cards never move for it. */
  .seek-space { height: calc(24px + max(8px, env(safe-area-inset-bottom))); pointer-events: none; }
  /* The poster over a video that has no frame of its own yet: it sits exactly on the video (same fit), and lets the video through when it plays. */
  .veil { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: var(--vio-reel-video-fit, cover); pointer-events: none; }
  .veil.gone { opacity: 0; }
  /* A photo is clear until it has landed. */
  .card .img img, .logo img { opacity: 0; }
  .card .img img[data-in], .logo img[data-in] { opacity: 1; }
  @keyframes vio-reel-in-a { from { opacity: 0; } }
  @keyframes vio-reel-in-b { from { opacity: 0; } }
  @keyframes vio-reel-rise-a { from { opacity: 0; transform: translateY(6px); } }
  @keyframes vio-reel-rise-b { from { opacity: 0; transform: translateY(6px); } }
  @media (prefers-reduced-motion: no-preference) {
    .card .img img[data-in=""], .logo img[data-in=""] { transition: opacity 220ms ease-out; }
    .veil.gone { transition: opacity 220ms ease-out; }
    /* The frame's own parts: when the view is drawn… */
    .shade-top, .blur-top, .blur-bottom, .ctrl, .pos { animation: vio-reel-in-a 220ms ease-out backwards; }
    /* …and, in the feed, each time the strip comes to rest on another video. */
    :host([data-expanded]) .surface[data-arrive="b"] .shade-top,
    :host([data-expanded]) .surface[data-arrive="b"] .blur-top,
    :host([data-expanded]) .surface[data-arrive="b"] .blur-bottom,
    :host([data-expanded]) .surface[data-arrive="b"] .ctrl,
    :host([data-expanded]) .surface[data-arrive="b"] .pos { animation-name: vio-reel-in-b; }
    /* The video's own parts: each time another video takes the place. */
    .head, .seek { animation: vio-reel-in-a 220ms ease-out backwards; }
    .carousel { animation: vio-reel-rise-a 220ms ease-out backwards; }
    .surface[data-arrive="b"] .head, .surface[data-arrive="b"] .seek { animation-name: vio-reel-in-b; }
    .surface[data-arrive="b"] .carousel { animation-name: vio-reel-rise-b; }
    /* What lands after its card. */
    .card .b, .card .prices, .card .sale, .card .free, .card .now, .card:not(.loading) .n { animation: vio-reel-in-a 220ms ease-out backwards; }
  }
`
