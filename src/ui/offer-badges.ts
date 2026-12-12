/**
 * What a campaign offers, as the reel says it over the video and the product
 * page over the photo (design «Player – mobil» / «Produktark», 2026-12-11):
 *
 * - a stack of labels: how much lower the price is («−25%»), «Gratis frakt»
 *   and «Kjøp nå og få gave» — the gift's label alone, or with the gift's
 *   product under it (design «Player – variant gave med produkt», 2026-12-12):
 *   its photo, its name, its price struck and «Gratis»;
 * - the countdown to the campaign's end, «Kampanjen slutter om», in days,
 *   hours, minutes and seconds.
 *
 * Templates, their styles and the clock that keeps a drawn countdown right;
 * what is true of the campaign is `core/campaign-offer.ts`.
 *
 * The host component adds `offerBadgeStyles` to its styles and places the
 * pieces: `.offer-badges` is a column (`--vio-offer-align`: `flex-start` on
 * the photo, `flex-end` on the video). The percentage is in the red a lowered
 * price has (`--vio-promo-price-color`; `--vio-offer-accent` sets it apart).
 */
import { css, html, nothing, svg, type ReactiveController, type ReactiveControllerHost, type TemplateResult } from 'lit'
import { timeLeftUntil, type TimeLeft } from '../core/campaign-offer.js'

/** The texts, in bokmål; the labels are set in capitals by their style. */
export const OFFER_TEXT = {
  freeShipping: 'Gratis frakt',
  gift: 'Kjøp nå og få gave',
  /** What the gift costs the shopper, beside its struck price. */
  giftFree: 'Gratis',
  /** Read out before the percentage: «Rabatt 25 %». */
  percentSpoken: 'Rabatt',
  endsIn: 'Kampanjen slutter om',
  days: 'Dager',
  hours: 'Timer',
  minutes: 'Min',
  seconds: 'Sek',
} as const

/** What the stack says: each label only when it is true. */
export interface OfferBadges {
  /** How much lower the price is, a whole percentage (`percentOff`); null/0: no label. */
  percent?: number | null
  freeShipping?: boolean
  gift?: boolean
  /** The gift's product, drawn under the gift's label; null/absent or without a name: the label alone. */
  giftProduct?: OfferGiftProduct | null
}

/** The product a gift is, as the label shows it. */
export interface OfferGiftProduct {
  name: string
  /** Its photo; none: the name and the price alone. */
  imageUrl?: string | null
  /** What it costs when bought, as text («179 Kr»): struck. None: «Gratis» alone. */
  price?: string | null
}

/** Whether the stack has anything to say. */
export function hasOfferBadges(badges: OfferBadges | null | undefined): boolean {
  return !!badges && (!!badges.percent || !!badges.freeShipping || !!badges.gift)
}

const GIFT_ICON = svg`<svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11h18v10H3z"></path><path d="M2 7h20v4H2z"></path><path d="M12 7v14"></path><path d="M12 7c-2-4-6-4-6-1.5S9 7 12 7c3 0 6-1 6-1.5S14 3 12 7z"></path></svg>`

/** The stack of labels; nothing when none is true. */
export function renderOfferBadges(badges: OfferBadges | null | undefined): TemplateResult | typeof nothing {
  if (!badges || !hasOfferBadges(badges)) return nothing
  const percent = Number(badges.percent)
  return html`
    <div class="offer-badges">
      ${percent > 0
        ? html`<span class="offer-badge percent" data-offer="percent"><span class="offer-vh">${OFFER_TEXT.percentSpoken} </span>−${Math.round(percent)}%</span>`
        : nothing}
      ${badges.freeShipping ? html`<span class="offer-badge free" data-offer="free-shipping">${OFFER_TEXT.freeShipping}</span>` : nothing}
      ${badges.gift ? renderGift(badges.giftProduct) : nothing}
    </div>
  `
}

/** A photo that did not load leaves its place: the name and the price move in. */
const dropPhoto = (ev: Event): void => {
  ;(ev.target as HTMLElement | null)?.remove()
}

/** The gift's label — alone, or as the head of a card that shows the product the gift is. */
function renderGift(product: OfferGiftProduct | null | undefined): TemplateResult {
  const label = html`<span class="offer-badge gift" data-offer="gift">${GIFT_ICON}${OFFER_TEXT.gift}</span>`
  const name = (product?.name ?? '').trim()
  if (!product || !name) return label
  return html`
    <div class="offer-gift">
      ${label}
      <div class="og-product" data-offer="gift-product">
        ${product.imageUrl ? html`<img class="og-img" src=${product.imageUrl} alt="" decoding="async" @error=${dropPhoto} />` : nothing}
        <span class="og-text">
          <span class="og-name">${name}</span>
          <span class="og-price">${product.price ? html`<s class="og-was">${product.price}</s> ` : nothing}<span class="og-free">${OFFER_TEXT.giftFree}</span></span>
        </span>
      </div>
    </div>
  `
}

const two = (n: number): string => String(Math.max(0, Math.floor(n))).padStart(2, '0')

const UNITS = ['days', 'hours', 'minutes', 'seconds'] as const

/** What a screen reader says of the countdown: to the minute, so it is not read again each second. */
function spoken(left: TimeLeft): string {
  return `${OFFER_TEXT.endsIn} ${left.days} dager, ${left.hours} timer og ${left.minutes} minutter`
}

/**
 * The countdown as it stands at `left` (`OfferClock.left`); nothing without
 * one. `tone`: `light` on the video (white figures' boxes on a dark plate),
 * `dark` on the product page (black boxes, no plate). The figures are written
 * again each second by the host's `OfferClock`.
 */
export function renderCountdown(left: TimeLeft | null | undefined, tone: 'light' | 'dark' = 'light'): TemplateResult | typeof nothing {
  if (!left) return nothing
  return html`
    <div class="offer-countdown ${tone}" role="timer" aria-live="off" aria-label=${spoken(left)}>
      <span class="oc-label" aria-hidden="true">${OFFER_TEXT.endsIn}</span>
      <span class="oc-units" aria-hidden="true">
        ${UNITS.map(
          (unit) => html`<span class="oc-unit"><span class="oc-n" data-unit=${unit} .textContent=${two(left[unit])}></span><span class="oc-u">${OFFER_TEXT[unit]}</span></span>`,
        )}
      </span>
    </div>
  `
}

/** Where a host draws: its render root. */
type ClockHost = ReactiveControllerHost & { renderRoot?: ParentNode | null }

/**
 * Keeps a host's countdowns right. The host sets `end` when it draws (the
 * campaign's end, or null) and draws `renderCountdown(clock.left, …)`; each
 * second the clock writes the figures of every countdown in the host's render
 * root — the host is not drawn again — and asks for one more draw when the
 * time is up, so the countdown goes.
 */
export class OfferClock implements ReactiveController {
  private timer: ReturnType<typeof setInterval> | undefined
  private endsAt: string | null = null
  private connected = false

  constructor(private readonly host: ClockHost) {
    host.addController(this)
  }

  /** The instant to count down to; null for none. */
  set end(endsAt: string | null | undefined) {
    const next = endsAt || null
    if (next === this.endsAt) return
    this.endsAt = next
    this.sync()
  }

  get end(): string | null {
    return this.endsAt
  }

  /** What is left now; null when there is nothing to show (`timeLeftUntil`). */
  get left(): TimeLeft | null {
    return timeLeftUntil(this.endsAt)
  }

  hostConnected(): void {
    this.connected = true
    this.sync()
  }

  hostDisconnected(): void {
    this.connected = false
    this.stop()
  }

  private sync(): void {
    if (this.connected && this.left) {
      if (this.timer === undefined) this.timer = setInterval(this.tick, 1000)
    } else this.stop()
  }

  private stop(): void {
    if (this.timer !== undefined) clearInterval(this.timer)
    this.timer = undefined
  }

  private readonly tick = (): void => {
    const left = this.left
    if (!left) {
      this.stop()
      this.host.requestUpdate()
      return
    }
    try {
      const root = this.host.renderRoot
      if (!root) return
      root.querySelectorAll('.offer-countdown').forEach((face) => {
        for (const unit of UNITS) {
          const figure = face.querySelector(`[data-unit="${unit}"]`)
          const text = two(left[unit])
          if (figure && figure.textContent !== text) figure.textContent = text
        }
        const label = spoken(left)
        if (face.getAttribute('aria-label') !== label) face.setAttribute('aria-label', label)
      })
    } catch {
      /* a countdown that cannot be written keeps its last figures */
    }
  }
}

/** The styles of the stack and of the countdown, for the host component's `static styles`. */
export const offerBadgeStyles = css`
  .offer-badges { display: flex; flex-direction: column; align-items: var(--vio-offer-align, flex-start); gap: 6px; pointer-events: none; }
  .offer-badge {
    display: inline-flex; align-items: center; gap: 5px; box-sizing: border-box; max-width: 100%;
    padding: 5px 8px; font-family: var(--vio-font-sans, Inter, system-ui, sans-serif);
    font-size: 9px; font-weight: 700; line-height: 1.25; letter-spacing: .12em; text-transform: uppercase; white-space: nowrap;
    box-shadow: 0 1px 4px rgba(0, 0, 0, var(--vio-offer-shadow, .25));
  }
  .offer-badge svg { flex: none; }
  .offer-badge.percent { padding: 5px 9px; font-size: 12px; letter-spacing: .04em; background: var(--vio-offer-accent, var(--vio-promo-price-color, #c40000)); color: #fff; }
  .offer-badge.free { background: #e8efe6; color: #2d4b33; }
  .offer-badge.gift { background: #fff; color: #1a1a1a; }

  /* The gift with its product: the label is the head, in the percentage's colour, of a white card. */
  .offer-gift { display: flex; flex-direction: column; align-items: stretch; box-sizing: border-box; width: 186px; max-width: 100%; box-shadow: 0 1px 4px rgba(0, 0, 0, var(--vio-offer-shadow, .25)); }
  .offer-gift .offer-badge.gift { max-width: none; background: var(--vio-offer-accent, var(--vio-promo-price-color, #c40000)); color: #fff; box-shadow: none; }
  .og-product { display: flex; align-items: center; gap: 8px; box-sizing: border-box; padding: 6px; background: #fff; color: #1a1a1a; font-family: var(--vio-font-sans, Inter, system-ui, sans-serif); text-align: left; }
  .og-img { flex: none; width: 38px; height: 38px; object-fit: cover; background: #f4f2ee; }
  .og-text { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
  .og-name { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; font-size: 10.5px; font-weight: 500; line-height: 1.25; overflow-wrap: anywhere; }
  .og-price { font-size: 9px; line-height: 1.25; white-space: nowrap; }
  .og-was { margin-right: 4px; color: #777; text-decoration: line-through; }
  .og-free { font-weight: 700; letter-spacing: .1em; text-transform: uppercase; color: #2d6a34; }
  .offer-vh { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); clip-path: inset(50%); white-space: nowrap; }

  .offer-countdown { display: inline-flex; flex-direction: column; box-sizing: border-box; font-family: var(--vio-font-sans, Inter, system-ui, sans-serif); pointer-events: none; }
  .offer-countdown .oc-label { font-size: 8px; font-weight: 600; line-height: 1.25; text-transform: uppercase; white-space: nowrap; }
  .offer-countdown .oc-units { display: flex; }
  .offer-countdown .oc-unit { display: flex; flex-direction: column; align-items: center; gap: 2px; }
  .offer-countdown .oc-n { display: block; text-align: center; padding: 3px 0; font-weight: 700; line-height: 1.2; font-variant-numeric: tabular-nums; }
  .offer-countdown .oc-u { font-size: 7px; font-weight: 600; line-height: 1.2; text-transform: uppercase; }

  /* On the video: white boxes on a dark plate. */
  .offer-countdown.light { align-items: center; gap: 5px; padding: 8px 10px 7px; background: rgba(20, 18, 14, .72); box-shadow: 0 1px 4px rgba(0, 0, 0, .25); }
  .offer-countdown.light .oc-label { letter-spacing: .18em; color: rgba(255, 255, 255, .88); }
  .offer-countdown.light .oc-units { gap: 4px; }
  .offer-countdown.light .oc-unit, .offer-countdown.light .oc-n { width: 30px; }
  .offer-countdown.light .oc-n { background: #fff; color: #1a1a1a; font-size: 15px; }
  .offer-countdown.light .oc-u { letter-spacing: .1em; color: rgba(255, 255, 255, .8); }

  /* On the product page: black boxes, no plate, set to the end of its row. */
  .offer-countdown.dark { align-items: flex-end; gap: 4px; }
  .offer-countdown.dark .oc-label { letter-spacing: .16em; color: #555; }
  .offer-countdown.dark .oc-units { gap: 3px; }
  .offer-countdown.dark .oc-unit, .offer-countdown.dark .oc-n { width: 27px; }
  .offer-countdown.dark .oc-n { background: #111; color: #fff; font-size: 13px; }
  .offer-countdown.dark .oc-u { letter-spacing: .08em; color: #555; }
`
