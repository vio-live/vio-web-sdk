/**
 * The brand's own automatic promotions (ADR-0044).
 *
 * A brand on Shopify runs promotions its web applies by itself — no code
 * typed: «PARTY25», 25 % off the marked products for two of them and at
 * least 699 kr. Commerce reads the live ones from the brand's shop and
 * applies them in the cart, on the server, like a discount code: per unit, at
 * the list price, in øre; per line the larger of a code and a promotion wins.
 *
 * The page hears of them twice:
 * - the bootstrap, per selling block (`commerce.promotions`): which products
 *   of the channel a promotion is for and when it is live — the cards and the
 *   product detail show its badge and the price with it;
 * - the cart (`promotions`, `promotion_hints`, `price.promotion_id`): what a
 *   promotion saves the cart now, and what the cart lacks to get one.
 *
 * Nothing here changes a price the cart or analytics use: a product's
 * `price.*` stays the list price; the promotion's price is only shown.
 *
 * Pure; never throws on a malformed bootstrap or answer.
 */

import type { Product, PromotionBadge, PromotionKind, SponsorPromotion } from './types.js'
import type { CartPromotion, CartPromotionHint, CartShippingDiscount } from './cart/types.js'

const num = (value: unknown): number | undefined => {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

/** A promotion id as the SDK keeps it: a string (Shopify ids overflow nothing as text); `undefined` for nothing. */
export function promotionIdOf(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  const id = text(value)
  return id || undefined
}

/** The kind of a promotion: `free_shipping`, else `percentage` (the default, and anything unknown). */
export function promotionKindOf(value: unknown): PromotionKind {
  return text(value).toLowerCase() === 'free_shipping' ? 'free_shipping' : 'percentage'
}

/**
 * A colour from a badge as CSS can take it without anything else coming
 * with it: `#rgb`, `#rrggbb` (with or without `#`, alpha too) or a colour
 * name. `undefined` for anything else — it never reaches a style.
 */
export function badgeColorOf(value: unknown): string | undefined {
  const c = text(value)
  if (/^#?[0-9a-f]{3,4}$|^#?[0-9a-f]{6}$|^#?[0-9a-f]{8}$/i.test(c)) return c.startsWith('#') ? c : `#${c}`
  if (/^[a-z]{3,24}$/i.test(c)) return c.toLowerCase()
  return undefined
}

/** A promotion's badge (`badge: { background, text }`), both colours checked; null when it has none usable. */
export function promotionBadgeOf(raw: unknown): PromotionBadge | null {
  if (!raw || typeof raw !== 'object') return null
  const b = raw as { background?: unknown; text?: unknown }
  const background = badgeColorOf(b.background)
  const color = badgeColorOf(b.text)
  return background && color ? { background, text: color } : null
}

/** A percentage Commerce applies: above 0, at most 90. */
function percentageOf(value: unknown): number | undefined {
  const n = num(value)
  return n !== undefined && n > 0 && n <= 90 ? n : undefined
}

function instantOf(value: unknown): number | undefined {
  const s = text(value)
  if (!s) return undefined
  const t = Date.parse(s)
  return Number.isFinite(t) ? t : undefined
}

// ── The bootstrap: `commerce.promotions` ────────────────────────────────────

/**
 * The promotions of a selling block (`commerce.promotions`), each checked:
 * an id, a title, a percentage of 1–90, a start that parses and an end that
 * parses and is after it — or no end at all (`null`: an open-ended discount
 * in the shop) — and the products as positive integers. One that is not all
 * that is dropped — a badge is never shown on a guess. `markets: []` is kept
 * as it is: nowhere (as the campaigns service and shopcart read it); `null`
 * or absent is every market. `[]` for anything that is not a list.
 */
export function sponsorPromotionsOf(raw: unknown): SponsorPromotion[] {
  if (!Array.isArray(raw)) return []
  const out: SponsorPromotion[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const p = entry as Record<string, unknown>
    const id = promotionIdOf(p.id)
    const title = text(p.title)
    const kind = promotionKindOf(p.kind)
    const percentage = kind === 'free_shipping' ? 0 : percentageOf(p.percentage)
    const startsAt = text(p.startsAt)
    const endsAt = text(p.endsAt)
    const start = instantOf(startsAt)
    const end = instantOf(endsAt)
    // An end that is there must parse and come after the start; none at all is open-ended.
    const endOk = endsAt === '' ? p.endsAt === null || p.endsAt === undefined : end !== undefined && end > (start ?? Infinity)
    if (!id || !title || percentage === undefined || start === undefined || !endOk) continue
    const productIds = Array.isArray(p.productIds)
      ? [...new Set(p.productIds.map((x) => num(x)).filter((x): x is number => x !== undefined && Number.isInteger(x) && x > 0))]
      : []
    // Free shipping may be for the whole cart; a percentage is always for products.
    if (productIds.length === 0 && kind !== 'free_shipping') continue
    const minQuantity = num(p.minQuantity)
    const maxQuantity = num(p.maxQuantity)
    const sub = p.minSubtotal as { amount?: unknown; currency?: unknown } | null | undefined
    const subAmount = num(sub?.amount)
    const subCurrency = text(sub?.currency).toUpperCase()
    const markets = Array.isArray(p.markets)
      ? p.markets.map((m) => text(m).toUpperCase()).filter(Boolean)
      : null
    const maxShip = p.maxShippingPrice as { amount?: unknown; currency?: unknown } | null | undefined
    const maxShipAmount = num(maxShip?.amount)
    const maxShipCurrency = text(maxShip?.currency).toUpperCase()
    const badge = promotionBadgeOf(p.badge)
    out.push({
      id,
      title,
      ...(kind === 'free_shipping' ? { kind } : {}),
      percentage,
      startsAt,
      endsAt: endsAt || null,
      minQuantity: minQuantity !== undefined && minQuantity > 0 ? Math.floor(minQuantity) : null,
      maxQuantity: maxQuantity !== undefined && maxQuantity > 0 ? Math.floor(maxQuantity) : null,
      minSubtotal: subAmount !== undefined && subAmount > 0 && subCurrency ? { amount: subAmount, currency: subCurrency } : null,
      markets,
      productIds,
      ...(kind === 'free_shipping'
        ? { maxShippingPrice: maxShipAmount !== undefined && maxShipAmount >= 0 && maxShipCurrency ? { amount: maxShipAmount, currency: maxShipCurrency } : null }
        : {}),
      ...(badge ? { badge } : {}),
    })
  }
  return out
}

/** No end: `endsAt` null, absent or empty — an open-ended discount in the shop. */
function openEnded(endsAt: unknown): boolean {
  return endsAt === null || endsAt === undefined || (typeof endsAt === 'string' && endsAt.trim() === '')
}

/**
 * Live now: `startsAt ≤ now < endsAt` (by this browser's clock), or from
 * `startsAt` on when it has no end. An instant that does not parse is never live.
 */
export function isPromotionLive(promotion: Pick<SponsorPromotion, 'startsAt' | 'endsAt'>, now: number = Date.now()): boolean {
  const start = instantOf(promotion?.startsAt)
  if (start === undefined || start > now) return false
  if (openEnded(promotion?.endsAt)) return true
  const end = instantOf(promotion?.endsAt)
  return end !== undefined && now < end
}

/** Not over yet (`now < endsAt`, or no end): it may still be applied — what decides whether the cart asks Commerce about promotions. */
export function isPromotionNotOver(promotion: Pick<SponsorPromotion, 'endsAt'>, now: number = Date.now()): boolean {
  if (openEnded(promotion?.endsAt)) return true
  const end = instantOf(promotion?.endsAt)
  return end !== undefined && now < end
}

/** Where (and in what money) the promotion is looked at: the page's market and the product's currency. */
export interface PromotionContext {
  now?: number
  /** The page's country (ISO); a promotion for other markets does not apply here. */
  country?: string
  /** The product's currency; a promotion whose minimum is in another one is not applied by Commerce. */
  currency?: string
  /**
   * Units bought at once (the product page's quantity). Accepted, and no
   * longer hides anything: a promotion's `maxQuantity` is how many units it
   * discounts, the cheapest first — more units still get it on that many
   * (shopcart, 2026-12).
   */
  quantity?: number
}

/**
 * Whether Commerce would apply the promotion to a cart of this market and
 * currency (ADR-0044 → shopcart). `markets: []` is nowhere; `null` every
 * market. However many units: its `maxQuantity` only says how many of them
 * it discounts.
 */
function appliesIn(promotion: SponsorPromotion, ctx: PromotionContext): boolean {
  if (Array.isArray(promotion.markets)) {
    if (promotion.markets.length === 0) return false
    const country = text(ctx.country).toUpperCase()
    if (country && !promotion.markets.includes(country)) return false
  }
  const currency = text(ctx.currency).toUpperCase()
  if (promotion.minSubtotal && currency && promotion.minSubtotal.currency !== currency) return false
  return true
}

/**
 * The promotion a product shows now: among the block's promotions, the live
 * ones (`isPromotionLive`) for this product, for the page's market and the
 * product's currency — the one with the largest percentage (Commerce gives
 * each line its best one). `null` when none.
 */
export function livePromotionFor(
  promotions: ReadonlyArray<SponsorPromotion> | null | undefined,
  productId: number | string | null | undefined,
  ctx: PromotionContext = {},
): SponsorPromotion | null {
  const id = num(productId)
  if (id === undefined || !Array.isArray(promotions)) return null
  const now = ctx.now ?? Date.now()
  let best: SponsorPromotion | null = null
  for (const p of promotions) {
    // Free shipping is the cart's: no badge, no price on a product.
    if (!p || p.kind === 'free_shipping' || !Array.isArray(p.productIds) || !p.productIds.includes(id)) continue
    if (!isPromotionLive(p, now) || !appliesIn(p, ctx)) continue
    if (!best || p.percentage > best.percentage) best = p
  }
  return best
}

/**
 * The brand's promotions live now for the page's market and currency — what
 * a campaign banner shows (`<vio-promotion-banner>`): the percentages first,
 * largest first, then free shipping.
 */
export function livePromotionsOf(
  promotions: ReadonlyArray<SponsorPromotion> | null | undefined,
  ctx: PromotionContext = {},
): SponsorPromotion[] {
  if (!Array.isArray(promotions)) return []
  const now = ctx.now ?? Date.now()
  return promotions
    .filter((p) => !!p && isPromotionLive(p, now) && appliesIn(p, ctx))
    .sort((a, b) => (a.kind === 'free_shipping' ? 1 : 0) - (b.kind === 'free_shipping' ? 1 : 0) || b.percentage - a.percentage)
}

/** Milliseconds until any of these promotions starts or ends (a banner redraws then); null when none is due within a timer's reach. */
export function msUntilAnyPromotionChange(
  promotions: ReadonlyArray<SponsorPromotion> | null | undefined,
  now: number = Date.now(),
): number | null {
  let next: number | null = null
  for (const p of promotions ?? []) {
    for (const at of [instantOf(p?.startsAt), instantOf(p?.endsAt)]) {
      if (at !== undefined && at > now && (next === null || at < next)) next = at
    }
  }
  if (next === null) return null
  const ms = next - now
  return ms <= 2_147_000_000 ? ms : null
}

/**
 * How far before `endsAt` the last day is read: a promotion that ends in the
 * small hours belongs to the day before, as the brand says it (Shopify ends
 * PARTY25 at 02:00 Oslo on the 7th; villoid.no says «t.o.m. 06.12»).
 */
export const PROMOTION_LAST_DAY_SHIFT_MS = 6 * 60 * 60 * 1000

/**
 * The last day a promotion is on, as a shopper in Norway reads it («06.12»):
 * the Oslo date six hours before `endsAt` — an end at midnight or in the
 * small hours is the day before; one at 23:59 or at midday keeps its own day.
 * `null` without an end.
 */
export function promotionLastDay(endsAt: string | null | undefined): string | null {
  const end = instantOf(endsAt)
  if (end === undefined) return null
  try {
    const parts = new Intl.DateTimeFormat('nb-NO', { timeZone: 'Europe/Oslo', day: 'numeric', month: 'numeric' }).formatToParts(
      new Date(end - PROMOTION_LAST_DAY_SHIFT_MS),
    )
    const day = parts.find((x) => x.type === 'day')?.value
    const month = parts.find((x) => x.type === 'month')?.value
    if (!day || !month) return null
    return `${day.padStart(2, '0')}.${month.padStart(2, '0')}`
  } catch {
    return null
  }
}

/**
 * Milliseconds until the next moment a product's badge changes: a promotion
 * of it starts or ends. `null` when nothing is due (or not within ~24 days —
 * a timer's limit; the badge is checked again on every render anyway).
 */
export function msUntilPromotionChange(
  promotions: ReadonlyArray<SponsorPromotion> | null | undefined,
  productId: number | string | null | undefined,
  now: number = Date.now(),
): number | null {
  const id = num(productId)
  if (id === undefined || !Array.isArray(promotions)) return null
  let next: number | null = null
  for (const p of promotions) {
    if (!p || !Array.isArray(p.productIds) || !p.productIds.includes(id)) continue
    for (const at of [instantOf(p.startsAt), instantOf(p.endsAt)]) {
      if (at !== undefined && at > now && (next === null || at < next)) next = at
    }
  }
  if (next === null) return null
  const ms = next - now
  return ms <= 2_147_000_000 ? ms : null
}

/** A line as the promotion's conditions count it: its product, units and list price of one unit. */
export interface PromotionLine {
  productId: number
  quantity: number
  /** List price of one unit, taxes included. */
  unitPrice: number
  currency?: string
}

/** What a purchase lacks to get a promotion (`met`: nothing), and whether it buys more units than it discounts. */
export interface PromotionCheck {
  met: boolean
  itemsMissing: number
  amountMissing: number
  /** More units of its products than its `maxQuantity`: the dearest of them go at list price. Not a condition. */
  overMax: boolean
}

/**
 * Whether these lines — the brand's cart as it is plus what is about to be
 * bought — meet the promotion's conditions, counted as Commerce counts them
 * (ADR-0044 → shopcart): the lines of its products (`productIds`), their
 * units against `minQuantity` (at least one), their list prices in the
 * minimum's currency against `minSubtotal`. A line in another currency
 * counts no amount. `maxQuantity` is no condition: over it the promotion is
 * still met, on that many units, the cheapest first (`overMax` says so).
 * What the page knows of the products is the channel's products the
 * promotion is for: an estimate of Commerce's own check, which decides in
 * the cart.
 */
export function promotionConditionsMet(
  promotion: Pick<SponsorPromotion, 'productIds' | 'minQuantity' | 'maxQuantity' | 'minSubtotal'>,
  lines: ReadonlyArray<PromotionLine>,
): PromotionCheck {
  const ids = Array.isArray(promotion.productIds) ? promotion.productIds : []
  const currency = promotion.minSubtotal?.currency
  let units = 0
  let amount = 0
  for (const line of lines) {
    const qty = num(line?.quantity) ?? 0
    if (!(qty > 0) || !ids.includes(Number(line.productId))) continue
    units += qty
    const unit = num(line.unitPrice) ?? 0
    if (!currency || !line.currency || text(line.currency).toUpperCase() === currency) amount += unit * qty
  }
  const itemsMissing = Math.max(0, Math.max(1, promotion.minQuantity ?? 1) - units)
  const amountMissing = promotion.minSubtotal ? Math.max(0, Math.round((promotion.minSubtotal.amount - amount) * 100) / 100) : 0
  const overMax = !!promotion.maxQuantity && units > promotion.maxQuantity
  return { met: itemsMissing === 0 && amountMissing <= 0, itemsMissing, amountMissing, overMax }
}

/**
 * What one unit costs with the promotion, as Commerce works it out: the unit
 * price in øre, the percentage of it rounded to the øre, taken off
 * (shopcart `cart-discounts.ts`). Major units.
 */
export function promotionUnitPrice(listUnitPrice: number, percentage: number): number {
  const unit = num(listUnitPrice)
  const pct = num(percentage)
  if (unit === undefined || !(unit > 0)) return 0
  if (pct === undefined || !(pct > 0)) return unit
  const grossMinor = Math.round(unit * 100)
  const offMinor = Math.round((grossMinor * Math.min(pct, 100)) / 100)
  return Math.max(0, grossMinor - offMinor) / 100
}

/**
 * The prices a product shows with a promotion: what it costs with it
 * (`price`), and the price struck through beside it (`before`) — the shop's
 * own «før-pris» when it has one above the list price, else the list price.
 */
export function promotionPrices(
  promotion: Pick<SponsorPromotion, 'percentage'>,
  listUnitPrice: number,
  compareAt?: number | null,
): { price: number; before: number } {
  const list = num(listUnitPrice) ?? 0
  const compare = num(compareAt)
  return {
    price: promotionUnitPrice(list, promotion.percentage),
    before: compare !== undefined && compare > list ? compare : list,
  }
}

// ── The cart: `promotions`, `promotion_hints`, `price.promotion_id` ─────────

/** The promotions a cart or checkout answer says were applied (`promotions[]`, snake_case). `[]` for anything else. */
export function cartPromotionsOf(raw: unknown): CartPromotion[] {
  if (!Array.isArray(raw)) return []
  const out: CartPromotion[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const p = entry as Record<string, unknown>
    const id = promotionIdOf(p.id)
    if (!id || out.some((x) => x.id === id)) continue
    const saving = num(p.saving)
    const currency = text(p.currency_code).toUpperCase()
    const endsAt = text(p.ends_at)
    out.push({
      id,
      title: text(p.title),
      percentage: num(p.percentage) ?? 0,
      saving: saving !== undefined && saving > 0 ? Math.round(saving * 100) / 100 : 0,
      ...(currency ? { currency } : {}),
      ...(endsAt ? { endsAt } : {}),
    })
  }
  return out
}

/** The promotions a cart answer says it is close to (`promotion_hints[]`, snake_case). `[]` for anything else. */
export function promotionHintsOf(raw: unknown): CartPromotionHint[] {
  if (!Array.isArray(raw)) return []
  const out: CartPromotionHint[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const h = entry as Record<string, unknown>
    const id = promotionIdOf(h.id)
    if (!id || out.some((x) => x.id === id)) continue
    // A percentage hint without a percentage says nothing to unlock.
    if (promotionKindOf(h.kind) !== 'free_shipping' && !((num(h.percentage) ?? 0) > 0)) continue
    const items = num(h.items_missing)
    const amount = num(h.amount_missing)
    const saving = num(h.potential_saving)
    const currency = text(h.currency_code).toUpperCase()
    const endsAt = text(h.ends_at)
    out.push({
      id,
      title: text(h.title),
      kind: promotionKindOf(h.kind),
      percentage: num(h.percentage) ?? 0,
      itemsMissing: items !== undefined && items > 0 ? Math.ceil(items) : 0,
      amountMissing: amount !== undefined ? Math.round(amount * 100) / 100 : 0,
      potentialSaving: saving !== undefined && saving > 0 ? Math.round(saving * 100) / 100 : 0,
      ...(currency ? { currency } : {}),
      ...(endsAt ? { endsAt } : {}),
    })
  }
  return out
}

/** Where a shipping discount comes from: `PROMOTION`, `CAMPAIGN` (ADR-0051), else `CODE` (as before both). */
function shippingDiscountSourceOf(value: unknown): CartShippingDiscount['source'] {
  const source = text(value).toUpperCase()
  return source === 'PROMOTION' || source === 'CAMPAIGN' ? source : 'CODE'
}

/** What a cart or checkout answer says takes the shipping off (`shipping_discounts[]`, snake_case). `[]` for anything else. */
export function shippingDiscountsOf(raw: unknown): CartShippingDiscount[] {
  if (!Array.isArray(raw)) return []
  const out: CartShippingDiscount[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const d = entry as Record<string, unknown>
    const amount = num(d.amount)
    if (amount === undefined || !(amount > 0)) continue
    const source = shippingDiscountSourceOf(d.source)
    // The campaign's free shipping (ADR-0051) has no code: it is never shown as one.
    const code = source === 'CAMPAIGN' ? '' : text(d.code)
    const promotionId = promotionIdOf(d.promotion_id)
    const title = text(d.title)
    const currency = text(d.currency_code).toUpperCase()
    out.push({
      source,
      ...(code ? { code } : {}),
      ...(promotionId ? { promotionId } : {}),
      ...(title ? { title } : {}),
      amount: Math.round(amount * 100) / 100,
      ...(currency ? { currency } : {}),
    })
  }
  return out
}

/**
 * What a shipping discount is called on the row: a code's code — none for a
 * campaign's code, whose text the page never shows (just «Gratis», never its
 * description) — or a promotion's title. None for the campaign's free
 * shipping (ADR-0051): just «Gratis».
 */
export function shippingDiscountLabel(discount: Pick<CartShippingDiscount, 'source' | 'code' | 'title'>): string {
  if (discount.source === 'CAMPAIGN') return ''
  return (discount.source === 'PROMOTION' ? discount.title || discount.code : discount.code) || ''
}

/**
 * The hint a brand's lines show: the one that saves the most (the brand's
 * own web does the same), among those that still lack something and have
 * not ended — of one `kind` when given. `null` when none.
 */
export function bestPromotionHint(
  hints: ReadonlyArray<CartPromotionHint> | null | undefined,
  now: number = Date.now(),
  kind?: CartPromotionHint['kind'],
): CartPromotionHint | null {
  let best: CartPromotionHint | null = null
  for (const h of hints ?? []) {
    if (!h || !(h.itemsMissing > 0 || h.amountMissing > 0)) continue
    if (kind && (h.kind ?? 'percentage') !== kind) continue
    if (h.endsAt && !isPromotionNotOver({ endsAt: h.endsAt }, now)) continue
    if (!best || h.potentialSaving > best.potentialSaving) best = h
  }
  return best
}

/** The part of a cart the discount rows are worked out from. */
export interface DiscountedCartLike {
  items?: ReadonlyArray<{ discount?: number; promotionId?: string; unitPrice?: number; quantity?: number }> | null
  discountCode?: string
  discountSource?: string
  promotions?: ReadonlyArray<CartPromotion> | null
}

/** One row of what a cart's discounts take off: a code's, or a promotion's (its id and title, when known). */
export type DiscountPart =
  | { kind: 'code'; amount: number; code?: string }
  | { kind: 'promotion'; amount: number; promotionId?: string; title?: string }

const cents = (amount: number): number => Math.round(amount * 100) / 100

/**
 * What a cart's discounts take off, by where each comes from — the lines say
 * it: a line with `promotionId` is that promotion's; one without is the
 * code's when the cart carries a code; a discounted line that names neither
 * on a cart with exactly one applied promotion and no code is that
 * promotion's (a cart answer that did not say `promotion_id` — a mutation's —
 * while the promotion is on); any other is the code's, as before promotions.
 * Codes first, then the promotions in the order the cart lists them.
 */
export function cartDiscountParts(cart: DiscountedCartLike | null | undefined): DiscountPart[] {
  if (!cart) return []
  const carriesCode = !!cart.discountCode || cart.discountSource === 'CAMPAIGN'
  const applied = Array.isArray(cart.promotions) ? cart.promotions : []
  const soleApplied = !carriesCode && applied.length === 1 ? applied[0]!.id : undefined
  let code = 0
  const byPromotion = new Map<string, number>()
  for (const line of cart.items ?? []) {
    const unit = num(line?.unitPrice)
    const qty = num(line?.quantity)
    let off = num(line?.discount) ?? 0
    if (!(off > 0)) continue
    if (unit !== undefined && qty !== undefined) off = Math.min(off, Math.max(0, unit * qty))
    const promotionId = line.promotionId ?? soleApplied
    if (promotionId) byPromotion.set(promotionId, (byPromotion.get(promotionId) ?? 0) + off)
    else code += off
  }
  const parts: DiscountPart[] = []
  if (cents(code) > 0) parts.push({ kind: 'code', amount: cents(code), ...(cart.discountCode ? { code: cart.discountCode } : {}) })
  const order = [...applied.map((p) => p.id), ...[...byPromotion.keys()].filter((id) => !applied.some((p) => p.id === id))]
  for (const id of order) {
    const amount = cents(byPromotion.get(id) ?? 0)
    if (!(amount > 0)) continue
    const title = applied.find((p) => p.id === id)?.title
    parts.push({ kind: 'promotion', amount, promotionId: id, ...(title ? { title } : {}) })
  }
  return parts
}

/**
 * The rows of several carts (the drawer shows every brand's) as one list: the
 * codes' amounts added up in one row — with the code when every cart says the
 * same one, as the «Rabatt» row always did — and each promotion's added up
 * by its id.
 */
export function mergeDiscountParts(lists: ReadonlyArray<ReadonlyArray<DiscountPart>>): DiscountPart[] {
  let code = 0
  const codes = new Set<string>()
  const promotions = new Map<string, { amount: number; title?: string }>()
  for (const parts of lists) {
    for (const part of parts) {
      if (part.kind === 'code') {
        code += part.amount
        codes.add(part.code ?? '')
        continue
      }
      const key = part.promotionId ?? part.title ?? ''
      const known = promotions.get(key)
      promotions.set(key, { amount: (known?.amount ?? 0) + part.amount, title: known?.title ?? part.title })
    }
  }
  const out: DiscountPart[] = []
  if (cents(code) > 0) {
    const only = codes.size === 1 ? [...codes][0] : ''
    out.push({ kind: 'code', amount: cents(code), ...(only ? { code: only } : {}) })
  }
  for (const [key, { amount, title }] of promotions) {
    if (cents(amount) > 0) out.push({ kind: 'promotion', amount: cents(amount), ...(key ? { promotionId: key } : {}), ...(title ? { title } : {}) })
  }
  return out
}

/** A line of the cart a promotion's total is estimated for: what PromotionLine has, plus what Commerce already takes off it. */
export interface PromotionCartLine extends PromotionLine {
  /** What Commerce already takes off the whole line (a code's, or the promotion's once applied); 0 or absent without. */
  discount?: number
}

/**
 * How many units of each line (by position) a promotion discounts: every
 * unit of its products' lines, or — with a `maxQuantity` — that many of
 * them, the cheapest first, as Commerce hands them out (shopcart
 * `promotionAllotment`). Units of the same price go in the lines' order.
 */
export function promotionUnitsOf(
  lines: ReadonlyArray<PromotionLine>,
  promotion: Pick<SponsorPromotion, 'productIds'> & Partial<Pick<SponsorPromotion, 'maxQuantity'>>,
): number[] {
  const ids = Array.isArray(promotion.productIds) ? promotion.productIds : []
  const max = num(promotion.maxQuantity)
  let left = max !== undefined && max >= 1 ? Math.floor(max) : Infinity
  const units = lines.map(() => 0)
  const order = lines
    .map((line, index) => ({
      index,
      productId: Number(line?.productId),
      qty: Math.floor(num(line?.quantity) ?? 0),
      unitMinor: Math.round((num(line?.unitPrice) ?? 0) * 100),
    }))
    .filter((line) => line.qty > 0 && line.unitMinor > 0 && ids.includes(line.productId))
    .sort((a, b) => a.unitMinor - b.unitMinor || a.index - b.index)
  for (const line of order) {
    if (left <= 0) break
    const taken = Math.min(line.qty, left)
    units[line.index] = taken
    left -= taken
  }
  return units
}

/**
 * What the brand's cart will cost once Commerce applies the promotion to it —
 * for a purchase that meets it, before Commerce has said (ADR-0044): the
 * units of the promotion's products it discounts (`promotionUnitsOf`: all,
 * or the cheapest up to its `maxQuantity`) at the promotion's price per unit,
 * rounded to the øre as Commerce rounds it (`promotionUnitPrice`) — or what
 * Commerce already takes off that line when that is more (per line the
 * larger of a code and a promotion wins; a line the promotion is on already
 * keeps the server's own amount) — and every other unit at what it costs
 * now. `null` when the lines are not all in one currency: no total rather
 * than a wrong one.
 */
export function promotionCartTotal(
  lines: ReadonlyArray<PromotionCartLine>,
  promotion: Pick<SponsorPromotion, 'productIds' | 'percentage'> & Partial<Pick<SponsorPromotion, 'maxQuantity'>>,
  currency?: string,
): number | null {
  const money = text(currency).toUpperCase()
  const units = promotionUnitsOf(lines, promotion)
  let totalMinor = 0
  for (const [index, line] of lines.entries()) {
    const lineCurrency = text(line?.currency).toUpperCase()
    if (money && lineCurrency && lineCurrency !== money) return null
    const qty = num(line?.quantity) ?? 0
    const unit = num(line?.unitPrice) ?? 0
    if (!(qty > 0) || !(unit > 0)) continue
    const listMinor = Math.round(unit * 100) * qty
    const hadMinor = Math.min(listMinor, Math.max(0, Math.round((num(line.discount) ?? 0) * 100)))
    let offMinor = hadMinor
    if (units[index]! > 0) {
      const perUnitOff = Math.round(unit * 100) - Math.round(promotionUnitPrice(unit, promotion.percentage) * 100)
      offMinor = Math.max(hadMinor, perUnitOff * units[index]!)
    }
    totalMinor += listMinor - offMinor
  }
  return totalMinor / 100
}

/**
 * The hints a brand's lines show: the best percentage one and the best
 * free-shipping one (ADR-0045), in that order.
 */
export function promotionHintsToShow(
  hints: ReadonlyArray<CartPromotionHint> | null | undefined,
  now: number = Date.now(),
): CartPromotionHint[] {
  return [bestPromotionHint(hints, now, 'percentage'), bestPromotionHint(hints, now, 'free_shipping')].filter(
    (h): h is CartPromotionHint => !!h,
  )
}

/** The list price of one unit of a product, taxes included (the first variant's when the product has none). */
function productUnitPrice(product: Product): number {
  const price = product?.price ?? product?.variants?.[0]?.price
  return num(price?.amount_incl_taxes) ?? num(price?.amount) ?? 0
}

/** Units that can be sold: the product's, or any of its variants'. Unknown (null) counts as none. */
function inStock(product: Product): boolean {
  if ((num(product?.quantity) ?? 0) > 0) return true
  return Array.isArray(product?.variants) && product.variants.some((v) => (num(v?.quantity) ?? 0) > 0)
}

/**
 * Up to `limit` products to suggest under a brand's hint, like the brand's
 * own cart block (ADR-0045): of `products` (the channel's, already on the
 * page), those of the promotion (`productIds`; any, for free shipping without
 * products), in stock, with a price, not in the cart. With an amount missing,
 * the cheapest that reach it first, then the dearest of the rest (the
 * closest to it); with only units missing, the cheapest. `[]` when none.
 */
export function pickUnlockSuggestions(
  products: ReadonlyArray<Product>,
  opts: {
    productIds: ReadonlyArray<number>
    /** Product ids already in the cart. */
    inCart: ReadonlyArray<number>
    amountMissing: number
    limit?: number
    /** Only products in this currency (the cart's). */
    currency?: string
  },
): Product[] {
  const limit = opts.limit ?? 3
  const ids = new Set(opts.productIds.map(Number))
  const inCart = new Set(opts.inCart.map(Number))
  const money = text(opts.currency).toUpperCase()
  const seen = new Set<number>()
  const candidates: Array<{ product: Product; price: number }> = []
  for (const product of products) {
    const id = Number(product?.id)
    if (!Number.isFinite(id) || seen.has(id) || inCart.has(id)) continue
    if (ids.size > 0 && !ids.has(id)) continue
    const price = productUnitPrice(product)
    if (!(price > 0) || !inStock(product)) continue
    const currency = text(product.price?.currency_code).toUpperCase()
    if (money && currency && currency !== money) continue
    seen.add(id)
    candidates.push({ product, price })
  }
  const missing = num(opts.amountMissing) ?? 0
  if (!(missing > 0)) return candidates.sort((a, b) => a.price - b.price).slice(0, limit).map((c) => c.product)
  const reach = candidates.filter((c) => c.price >= missing).sort((a, b) => a.price - b.price)
  const rest = candidates.filter((c) => c.price < missing).sort((a, b) => b.price - a.price)
  return [...reach, ...rest].slice(0, limit).map((c) => c.product)
}
