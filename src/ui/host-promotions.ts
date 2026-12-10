/**
 * The brand's promotions on a host's own markup (ADR-0047 §4) — cards the
 * host renders itself (Replit's server-rendered `.seo-product-card`), and the
 * campaign banner — with no code on the page beyond a few attributes:
 *
 * - any element with `data-vio-product-id` and `data-vio-sponsor-id` (and,
 *   optionally, `data-vio-campaign-id`; else the nearest
 *   `[data-vio-campaign]`, else the page's campaign) gets, for a live
 *   promotion of that brand that includes the product, its badge (inside
 *   `[data-vio-badge-slot]` when the card has one, else first in the card)
 *   and the promotion's price — or the brand's price before and after
 *   (ADR-0046) — inside `[data-vio-price]`, in place of what the server
 *   rendered. With nothing to show the server's content stays, and it comes
 *   back when the promotion ends.
 * - `[data-vio-campaign="<id>"]` gets one `<vio-promotion-banner>` as its first
 *   child when that campaign's brand has `commerce.promotionBanner`, while a
 *   promotion of it is live.
 *
 * The prices come from the products the page already has (the CDN snapshot,
 * or loaded by the SDK); else from `data-vio-price-amount` /
 * `data-vio-compare-at-amount` / `data-vio-lowest-price-amount` on the card;
 * else only the badge is shown. Cards added later are decorated as they come
 * (a `MutationObserver`). Idempotent. Nothing at all — not even the
 * bootstrap — when no element has the attributes. Never throws.
 */

import { Vio } from '../core/client.js'
import { Configuration } from '../core/configuration.js'
import { formatPrice, getGlobalCountryCode, type Product, type Sponsor, type SponsorPromotion } from '../core/types.js'
import { livePromotionsOf, msUntilAnyPromotionChange, promotionPrices } from '../core/promotions.js'
import { displayAmount, priceDisplayView } from '../core/price-display.js'
import { DISCOUNT_TEXT, priceOffText, priceWithPromotion } from './discount-texts.js'

const CARD = '[data-vio-product-id][data-vio-sponsor-id]'
const CAMPAIGN = '[data-vio-campaign]'
const GENERATED = 'data-vio-generated'

/** What the server rendered inside a card's `[data-vio-price]`, kept to put back. */
const serverPrices = new WeakMap<Element, string>()
/** What a card shows now, so the same is not drawn twice. */
const shown = new WeakMap<Element, string>()

let started = false
let observer: MutationObserver | null = null
let timer: ReturnType<typeof setTimeout> | undefined
let scheduled = false
let bootstrapAsked = false
let snapshotWait: Promise<void> | null = null

const num = (value: string | null | undefined): number | null => {
  if (value === null || value === undefined || value.trim() === '') return null
  const n = Number(value.replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

/** The campaign a card or container belongs to: its own, the nearest `[data-vio-campaign]`, else none (the page's). */
function campaignOf(el: Element): number | undefined {
  const own = num(el.getAttribute('data-vio-campaign-id'))
  if (own !== null && own > 0) return own
  const near = num(el.closest(CAMPAIGN)?.getAttribute('data-vio-campaign') ?? null)
  return near !== null && near > 0 ? near : undefined
}

/** A card's product as the page has it (snapshot, or loaded), else what its attributes say. */
function pricesOf(el: Element, sponsorId: number, productId: number, campaignId: number | undefined) {
  const facade = Vio as unknown as { channelProducts?: typeof Vio.channelProducts }
  let product: Product | undefined
  try {
    product = facade.channelProducts?.call(Vio, sponsorId, campaignId !== undefined ? { campaignId } : {})?.find((p) => Number(p.id) === productId)
  } catch {
    product = undefined
  }
  if (product?.price) {
    const price = product.price
    return {
      unitPrice: Number(price.amount_incl_taxes ?? price.amount) || 0,
      compareAt: price.compare_at_incl_taxes ?? price.compare_at ?? null,
      lowest: product.lowest_price ?? null,
      currency: price.currency_code || undefined,
    }
  }
  const unitPrice = num(el.getAttribute('data-vio-price-amount'))
  if (unitPrice === null || !(unitPrice > 0)) return null
  return {
    unitPrice,
    compareAt: num(el.getAttribute('data-vio-compare-at-amount')),
    lowest: num(el.getAttribute('data-vio-lowest-price-amount')),
    currency: el.getAttribute('data-vio-price-currency') || undefined,
  }
}

function badgeElement(promotion: SponsorPromotion): HTMLElement {
  const badge = document.createElement('span')
  badge.setAttribute(GENERATED, 'badge')
  badge.className = 'vio-promo-badge'
  badge.setAttribute('aria-label', `${DISCOUNT_TEXT.promotionBadge} ${promotion.title}`)
  badge.textContent = promotion.title
  const colors = promotion.badge
  badge.style.cssText = [
    'display:inline-block',
    'padding:3px 8px',
    'border-radius:var(--vio-promo-badge-radius,2px)',
    `background:${colors ? colors.background : 'var(--vio-promo-badge-bg,var(--vio-color-accent,#c14a3b))'}`,
    `color:${colors ? colors.text : 'var(--vio-promo-badge-color,#fff)'}`,
    'font-size:11px',
    'font-weight:700',
    'line-height:1.2',
    'letter-spacing:.04em',
    'text-transform:uppercase',
    'white-space:nowrap',
  ].join(';')
  return badge
}

function span(className: string, text: string, style = ''): HTMLElement {
  const el = document.createElement('span')
  el.className = className
  el.textContent = text
  if (style) el.style.cssText = style
  return el
}

const RED = 'color:var(--vio-promo-price-color,var(--vio-color-accent,#c14a3b))'

/** After a price that is the promotion's: which one gives it («839 Kr med PROMO25»). */
function withPromotion(promotion: SponsorPromotion): HTMLElement {
  return span('vio-price-with', priceWithPromotion(promotion.title), `${RED};font-size:.75em;font-weight:600;white-space:nowrap`)
}

/** The price block for a card: the brand's before-and-after, or the promotion's price with the price before struck. */
function priceNodes(
  sponsorId: number,
  campaignId: number | undefined,
  promotion: SponsorPromotion | null,
  prices: NonNullable<ReturnType<typeof pricesOf>>,
): HTMLElement | null {
  const facade = Vio as unknown as { priceDisplay?: typeof Vio.priceDisplay }
  const config = facade.priceDisplay?.call(Vio, sponsorId, campaignId !== undefined ? { campaignId } : {}) ?? null
  const promo = promotion ? promotionPrices(promotion, prices.unitPrice, prices.compareAt) : null
  const wrap = document.createElement('span')
  wrap.setAttribute(GENERATED, 'price')
  wrap.className = 'vio-promo-prices'
  if (config) {
    const view = priceDisplayView(config, {
      unitPrice: prices.unitPrice,
      promotionPrice: promo?.price ?? null,
      compareAt: prices.compareAt,
      lowest: prices.lowest,
    })
    if (!view || (!view.reduced && !view.original && !view.lowest)) return null
    wrap.appendChild(span('vio-price-main', formatPrice(displayAmount(view, view.main), prices.currency), view.reduced ? RED : ''))
    if (view.promotion && promotion?.title) {
      wrap.append(' ')
      wrap.appendChild(withPromotion(promotion))
    }
    const line = (label: string, ref: NonNullable<typeof view.original>) => {
      const row = document.createElement('span')
      row.className = 'vio-price-ref'
      row.style.cssText = 'display:block;font-size:.8em;font-weight:400'
      row.append(`${label}: `)
      const price = formatPrice(displayAmount(view, ref.price), prices.currency)
      if (ref.struck) {
        const s = document.createElement('s')
        s.textContent = price
        row.appendChild(s)
      } else {
        row.append(price)
      }
      row.append(` ${priceOffText(ref, ref.saveType === 'amount' ? formatPrice(displayAmount(view, Math.abs(ref.off)), prices.currency) : undefined)}`)
      if (view.note) row.title = view.note === 'both' ? DISCOUNT_TEXT.priceNoteBoth : DISCOUNT_TEXT.priceNoteOriginal
      wrap.appendChild(row)
    }
    if (view.original) line(config.originalLabel || DISCOUNT_TEXT.priceOriginal, view.original)
    if (view.lowest) line(config.lowestLabel || DISCOUNT_TEXT.priceLowest, view.lowest)
    return wrap
  }
  if (!promo || !(promo.before > promo.price)) return null
  wrap.appendChild(span('vio-promo-price', formatPrice(promo.price, prices.currency), RED))
  if (promotion?.title) {
    wrap.append(' ')
    wrap.appendChild(withPromotion(promotion))
  }
  wrap.append(' ')
  const before = document.createElement('s')
  before.className = 'vio-promo-before'
  before.textContent = formatPrice(promo.before, prices.currency)
  wrap.appendChild(before)
  return wrap
}

/** A card back to what the server rendered: its price, no badge. */
function restoreCard(card: Element): void {
  card.querySelectorAll(`[${GENERATED}="badge"]`).forEach((n) => n.remove())
  const slot = card.querySelector('[data-vio-price]')
  if (slot && serverPrices.has(slot)) {
    slot.innerHTML = serverPrices.get(slot)!
    serverPrices.delete(slot)
  }
  shown.delete(card)
}

/** One card, as its brand's promotion and price display say now. */
export function decorateCard(card: Element): void {
  try {
    const productId = num(card.getAttribute('data-vio-product-id'))
    const sponsorId = num(card.getAttribute('data-vio-sponsor-id'))
    if (productId === null || sponsorId === null) return
    const campaignId = campaignOf(card)
    const prices = pricesOf(card, sponsorId, productId, campaignId)
    const facade = Vio as unknown as { livePromotion?: typeof Vio.livePromotion }
    const promotion =
      facade.livePromotion?.call(Vio, sponsorId, productId, {
        ...(campaignId !== undefined ? { campaignId } : {}),
        ...(prices?.currency ? { currency: prices.currency } : {}),
      }) ?? null
    const slot = card.querySelector('[data-vio-price]')
    const price = prices && slot ? priceNodes(sponsorId, campaignId, promotion, prices) : null
    const key = JSON.stringify([promotion?.id ?? null, promotion?.badge ?? null, price?.outerHTML ?? null])
    if (shown.get(card) === key) return
    restoreCard(card)
    if (!promotion && !price) return
    if (promotion) {
      const badgeSlot = card.querySelector('[data-vio-badge-slot]')
      if (badgeSlot) badgeSlot.appendChild(badgeElement(promotion))
      else card.insertBefore(badgeElement(promotion), card.firstChild)
    }
    if (price && slot) {
      serverPrices.set(slot, slot.innerHTML)
      slot.replaceChildren(price)
    }
    shown.set(card, key)
  } catch {
    /* the host's card as the server rendered it */
  }
}

/** The sponsors of a campaign in the bootstrap (its primary first). */
function campaignSponsors(campaignId: number): Sponsor[] {
  const boot = Vio.bootstrapCache
  if (!boot) return []
  const out: Sponsor[] = []
  const entry = (boot.campaigns ?? []).find((c) => Number(c?.id) === campaignId)
  if (entry) {
    if (entry.primarySponsor) out.push(entry.primarySponsor)
    out.push(...(entry.secondarySponsors ?? []))
  }
  if (out.length === 0 && Number(boot.campaign?.id) === campaignId) {
    if (boot.primarySponsor) out.push(boot.primarySponsor)
    out.push(...(boot.secondarySponsors ?? []))
  }
  return out
}

/** One campaign container: its banner when the brand asks for one and a promotion of it is live; none otherwise. */
export function decorateCampaign(container: Element): void {
  try {
    const campaignId = num(container.getAttribute('data-vio-campaign'))
    if (campaignId === null || !(campaignId > 0)) return
    const sponsor = campaignSponsors(campaignId).find(
      (s) => (s?.commerce as { promotionBanner?: unknown } | undefined)?.promotionBanner === true,
    )
    const existing = container.querySelector(`:scope > vio-promotion-banner[${GENERATED}]`)
    const facade = Vio as unknown as { sponsorPromotions?: typeof Vio.sponsorPromotions }
    const live = sponsor
      ? livePromotionsOf(facade.sponsorPromotions?.call(Vio, sponsor.id, { campaignId }) ?? [], { country: getGlobalCountryCode() })
      : []
    if (!sponsor || live.length === 0) {
      existing?.remove()
      return
    }
    if (existing && existing.getAttribute('sponsor-id') === String(sponsor.id)) return
    existing?.remove()
    const banner = document.createElement('vio-promotion-banner')
    banner.setAttribute(GENERATED, 'banner')
    banner.setAttribute('sponsor-id', String(sponsor.id))
    banner.setAttribute('campaign-id', String(campaignId))
    container.insertBefore(banner, container.firstChild)
  } catch {
    /* no banner */
  }
}

/** Every card and campaign container on the page, and the timer for the next start or end of a promotion. */
export function decorateHostPage(root: ParentNode = document): void {
  if (typeof document === 'undefined') return
  const cards = [...root.querySelectorAll(CARD)]
  const containers = [...root.querySelectorAll(CAMPAIGN)]
  if (cards.length === 0 && containers.length === 0) return
  // The promotions are in the bootstrap: decorated once it is here.
  if (!Vio.bootstrapCache) {
    if (bootstrapAsked) return
    bootstrapAsked = true
    const ready = Configuration.isInitialized ? Promise.resolve() : Configuration.whenReady()
    void ready
      .then(() => Vio.bootstrap())
      .then(
        () => schedule(),
        () => {
          bootstrapAsked = false
        },
      )
    return
  }
  cards.forEach(decorateCard)
  containers.forEach(decorateCampaign)
  armTimer(cards, containers)
  if (cards.length > 0) redrawWhenSnapshotSettles()
}

/**
 * The cards' prices come from the CDN snapshot's products. Drawn while it is
 * still loading — its `vio:snapshot` event comes a few microtasks before it can
 * be read, and the bootstrap may answer first — the cards would keep the
 * server's price with the badge on top (QA, 2026-12-03): one more pass when it
 * settles.
 */
function redrawWhenSnapshotSettles(): void {
  if (snapshotWait) return
  const facade = Vio as unknown as { whenSnapshotSettles?: () => Promise<void> | null }
  const pending = typeof facade.whenSnapshotSettles === 'function' ? facade.whenSnapshotSettles.call(Vio) : null
  if (!pending) return
  snapshotWait = pending.then(() => {
    snapshotWait = null
    schedule()
  })
}

/** A redraw at the next start or end of a promotion of the brands on the page. */
function armTimer(cards: Element[], containers: Element[]): void {
  if (timer !== undefined) clearTimeout(timer)
  timer = undefined
  const facade = Vio as unknown as { sponsorPromotions?: typeof Vio.sponsorPromotions }
  if (typeof facade.sponsorPromotions !== 'function') return
  const sponsors = new Set<number>()
  for (const card of cards) {
    const id = num(card.getAttribute('data-vio-sponsor-id'))
    if (id !== null) sponsors.add(id)
  }
  for (const container of containers) {
    const id = num(container.getAttribute('data-vio-campaign'))
    if (id !== null) campaignSponsors(id).forEach((s) => sponsors.add(Number(s.id)))
  }
  const all = [...sponsors].flatMap((id) => facade.sponsorPromotions!.call(Vio, id, {}))
  const ms = msUntilAnyPromotionChange(all)
  if (ms !== null) timer = setTimeout(() => schedule(), ms + 50)
}

/** One pass for a burst of changes. */
function schedule(): void {
  if (scheduled) return
  scheduled = true
  queueMicrotask(() => {
    scheduled = false
    decorateHostPage()
  })
}

/** Whether a mutation touches a card or a campaign container (or adds one). */
function relevant(records: MutationRecord[]): boolean {
  for (const r of records) {
    if (r.type === 'attributes') return true
    for (const node of r.addedNodes) {
      if (node.nodeType !== 1) continue
      const el = node as Element
      // Our own banner and badge do not count.
      if (el.hasAttribute(GENERATED)) continue
      if (el.matches(`${CARD}, ${CAMPAIGN}`) || el.querySelector(`${CARD}, ${CAMPAIGN}`)) return true
    }
  }
  return false
}

/**
 * Start decorating the host's markup (once per page): now, on every card or
 * campaign container added or re-attributed later, when the CDN snapshot
 * arrives (prices) and at the next start or end of a promotion. Returns a
 * stop function (tests). Called when the SDK's elements are registered.
 */
export function startHostPromotions(): () => void {
  if (started || typeof document === 'undefined' || typeof MutationObserver === 'undefined') return () => {}
  started = true
  const onSnapshot = () => schedule()
  if (typeof window !== 'undefined') window.addEventListener('vio:snapshot', onSnapshot)
  observer = new MutationObserver((records) => {
    if (relevant(records)) schedule()
  })
  const begin = () => {
    observer?.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-vio-product-id', 'data-vio-sponsor-id', 'data-vio-campaign', 'data-vio-campaign-id'],
    })
    decorateHostPage()
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', begin, { once: true })
  else begin()
  return () => {
    observer?.disconnect()
    observer = null
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
    if (typeof window !== 'undefined') window.removeEventListener('vio:snapshot', onSnapshot)
    started = false
    bootstrapAsked = false
    snapshotWait = null
  }
}
