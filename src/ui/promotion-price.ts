/**
 * The brand's promotion on a product (ADR-0044), as the cards and the
 * product page show it: a small badge with its title and the price with it,
 * the price before struck through beside it — like the brand's own web.
 *
 * Only shown: the product's `price.*`, what goes in the cart and what
 * analytics report stay the list price. Commerce applies the promotion in the
 * cart when its conditions are met (units, amount), and says so there.
 *
 * Live is checked on every render (`[startsAt, endsAt)` by this browser's
 * clock), so a page left open drops the badge when the promotion ends; a
 * timer redraws the element at that moment (`PromotionTimer`).
 */

import { css, html, type ReactiveController, type ReactiveControllerHost } from 'lit'
import { Vio } from '../core/client.js'
import { formatPrice, type SponsorPromotion } from '../core/types.js'
import { isPromotionNotOver, msUntilPromotionChange, promotionPrices } from '../core/promotions.js'
import type { CampaignHint } from '../core/slots.js'
import { DISCOUNT_TEXT, priceWithPromotion } from './discount-texts.js'

/** What a product shows with its brand's promotion: the promotion, the price with it and the price struck through. */
export interface ProductPromotionView {
  promotion: SponsorPromotion
  price: number
  before: number
  currency?: string
}

/** Which product, at what list price, and in which selling context (the campaign whose channel sells it). */
export interface ProductPromotionInput {
  sponsorId: number | string | null | undefined
  productId: number | string | null | undefined
  /** The list price of one unit, taxes included — `price.amount_incl_taxes ?? price.amount`. */
  unitPrice: number
  /** The shop's own «før-pris», when it has one. */
  compareAt?: number | null
  currency?: string
  campaignId?: CampaignHint
  now?: number
  /** Units bought at once (the product page's quantity). Its `maxQuantity` hides nothing: it is how many units it discounts. */
  quantity?: number
}

/**
 * The promotion a product shows now and its prices — `null` when it has
 * none, has no price, or the page's `Vio` is from a bundle without
 * promotions (`Vio.livePromotion`).
 */
export function productPromotionView(input: ProductPromotionInput): ProductPromotionView | null {
  if (!(Number(input.unitPrice) > 0)) return null
  const facade = Vio as unknown as { livePromotion?: typeof Vio.livePromotion }
  if (typeof facade.livePromotion !== 'function') return null
  const promotion = facade.livePromotion.call(Vio, input.sponsorId, input.productId, {
    ...(input.campaignId !== undefined ? { campaignId: input.campaignId } : {}),
    ...(input.currency ? { currency: input.currency } : {}),
    ...(input.now !== undefined ? { now: input.now } : {}),
    ...(input.quantity !== undefined ? { quantity: input.quantity } : {}),
  })
  if (!promotion) return null
  const { price, before } = promotionPrices(promotion, input.unitPrice, input.compareAt)
  if (!(before > price)) return null
  return { promotion, price, before, ...(input.currency ? { currency: input.currency } : {}) }
}

/** `background` / `color` of the brand's badge colours (bootstrap `badge`, checked), or '' for the SDK's style. */
export function badgeStyle(badge: { background: string; text: string } | null | undefined): string {
  return badge ? `background:${badge.background};color:${badge.text}` : ''
}

/** The badge: the promotion's title, read out as «Kampanje PARTY25» — in the brand's colours when it has them. */
export function renderPromotionBadge(view: ProductPromotionView) {
  return html`<span class="promo-badge" part="promotion-badge" style=${badgeStyle(view.promotion.badge)}
    ><span class="promo-vh">${DISCOUNT_TEXT.promotionBadge} </span>${view.promotion.title}</span
  >`
}

/**
 * The price with the promotion, then the price before struck through
 * («Kampanjepris 899 Kr  Ordinær pris 1 199 Kr»). `withTitle`: which
 * promotion gives it, after the price («899 Kr med PROMO25»), as a card says it.
 */
export function renderPromotionPrice(view: ProductPromotionView, currency?: string, opts: { withTitle?: boolean } = {}) {
  const money = view.currency || currency
  return html`<span class="promo-price-now" part="promotion-price"
      ><span class="promo-vh">${DISCOUNT_TEXT.promotionPrice} </span>${formatPrice(view.price, money)}</span
    >${opts.withTitle && view.promotion.title
      ? html` <span class="price-with-promotion" part="price-with-promotion">${priceWithPromotion(view.promotion.title)}</span>`
      : ''}
    <s class="promo-price-before" part="promotion-price-before"
      ><span class="promo-vh">${DISCOUNT_TEXT.listPrice} </span>${formatPrice(view.before, money)}</s
    >`
}

/**
 * Redraws its element when one of its product's promotions starts or ends —
 * `arm()` after every render with what it showed; cleared when the element
 * leaves the page.
 */
export class PromotionTimer implements ReactiveController {
  private timer: ReturnType<typeof setTimeout> | undefined

  constructor(private readonly host: ReactiveControllerHost) {
    host.addController(this)
  }

  arm(
    sponsorId: number | string | null | undefined,
    productId: number | string | null | undefined,
    ctx: { campaignId?: CampaignHint } = {},
  ): void {
    this.clear()
    const facade = Vio as unknown as { sponsorPromotions?: typeof Vio.sponsorPromotions }
    if (typeof facade.sponsorPromotions !== 'function' || !sponsorId || !productId) return
    const list = facade.sponsorPromotions.call(Vio, sponsorId, ctx)
    const ms = msUntilPromotionChange(list, productId)
    if (ms === null) return
    // A little after the instant itself, so the check on render sees it passed.
    this.timer = setTimeout(() => {
      this.timer = undefined
      this.host.requestUpdate()
    }, ms + 50)
  }

  clear(): void {
    if (this.timer !== undefined) clearTimeout(this.timer)
    this.timer = undefined
  }

  hostDisconnected(): void {
    this.clear()
  }
}

/** Styles of the badge and the prices; add to the component's own. */
export const promotionPriceStyles = css`
  .promo-badge {
    display: inline-block;
    padding: 3px 8px;
    border-radius: var(--vio-promo-badge-radius, 2px);
    background: var(--vio-promo-badge-bg, var(--vio-color-accent, #c14a3b));
    color: var(--vio-promo-badge-color, #fff);
    font-family: var(--vio-font-sans, inherit);
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.04em;
    line-height: 1.2;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .promo-price-now { color: var(--vio-promo-price-color, inherit); }
  .price-with-promotion {
    font-size: 0.75em;
    font-weight: 600;
    white-space: nowrap;
    color: var(--vio-promo-price-color, var(--vio-color-accent, #c14a3b));
  }
  .promo-price-before {
    margin-left: 8px;
    font-size: 0.85em;
    font-weight: 400;
    color: var(--vio-color-text-tertiary, #999);
    text-decoration: line-through;
    white-space: nowrap;
  }
  /* Read out, not shown. */
  .promo-vh {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    padding: 0;
    overflow: hidden;
    clip: rect(0 0 0 0);
    clip-path: inset(50%);
    white-space: nowrap;
    border: 0;
  }
`

/**
 * The brand of a sponsor's cart has a promotion that is not over (on the
 * cart's channel when it has one): a discounted line of a cart without a code
 * is its promotion, before the cart is read again (`cartDiscountIsPromotion`).
 */
export function brandHasPromotions(cart: { sponsorId: number; channelId?: string } | null | undefined): boolean {
  if (!cart) return false
  try {
    const facade = Vio as unknown as { sponsorPromotions?: typeof Vio.sponsorPromotions }
    if (typeof facade.sponsorPromotions !== 'function') return false
    const ctx = cart.channelId ? { channelId: cart.channelId, retired: true } : {}
    const now = Date.now()
    return facade.sponsorPromotions.call(Vio, cart.sponsorId, ctx).some((p) => isPromotionNotOver(p, now))
  } catch {
    return false
  }
}

/**
 * The countries the brand's promotions that are not over are for (their
 * `markets`, on the cart's channel when it has one) — what a payment refused
 * for the market names. `[]` when not known, or when one is for every market.
 */
export function brandPromotionMarkets(
  cart: { sponsorId: number; channelId?: string } | null | undefined,
  kind?: 'percentage' | 'free_shipping',
): string[] {
  if (!cart) return []
  try {
    const facade = Vio as unknown as { sponsorPromotions?: typeof Vio.sponsorPromotions }
    if (typeof facade.sponsorPromotions !== 'function') return []
    const ctx = cart.channelId ? { channelId: cart.channelId, retired: true } : {}
    const now = Date.now()
    const live = facade.sponsorPromotions
      .call(Vio, cart.sponsorId, ctx)
      .filter((p) => isPromotionNotOver(p, now) && (!kind || (p.kind ?? 'percentage') === kind))
    if (live.some((p) => !Array.isArray(p.markets))) return []
    return [...new Set(live.flatMap((p) => p.markets ?? []))]
  } catch {
    return []
  }
}

/**
 * The bootstrap's promotion behind a cart's hint or applied promotion (the
 * same id), on the cart's channel: its badge colours and its products.
 * `null` when the bootstrap does not list it.
 */
export function brandPromotionById(
  cart: { sponsorId: number; channelId?: string } | null | undefined,
  id: string | null | undefined,
): SponsorPromotion | null {
  if (!cart || !id) return null
  try {
    const facade = Vio as unknown as { sponsorPromotions?: typeof Vio.sponsorPromotions }
    if (typeof facade.sponsorPromotions !== 'function') return null
    const ctx = cart.channelId ? { channelId: cart.channelId, retired: true } : {}
    return facade.sponsorPromotions.call(Vio, cart.sponsorId, ctx).find((p) => p.id === id) ?? null
  } catch {
    return null
  }
}

/**
 * What a payment refused for the market says (ADR-0044/0045): free shipping's
 * words («Gratis frakt gjelder bare for …») when the cart's discount is only
 * free shipping, the promotion's otherwise — with the countries of that kind
 * of the brand's promotions, when the page knows them.
 */
export function marketRefusalContext(
  cart: { sponsorId: number; channelId?: string; promotions?: ReadonlyArray<unknown>; shippingDiscounts?: ReadonlyArray<unknown>; items?: ReadonlyArray<{ promotionId?: string }> } | null | undefined,
): { markets: string[]; freeShipping: boolean } {
  const freeShipping =
    !!cart &&
    (cart.shippingDiscounts?.length ?? 0) > 0 &&
    !(cart.promotions?.length ?? 0) &&
    !(cart.items ?? []).some((i) => !!i?.promotionId)
  return { markets: brandPromotionMarkets(cart, freeShipping ? 'free_shipping' : 'percentage'), freeShipping }
}

