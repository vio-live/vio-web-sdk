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

import type { SponsorPromotion } from './types.js'
import type { CartPromotion, CartPromotionHint } from './cart/types.js'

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
    const percentage = percentageOf(p.percentage)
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
    if (productIds.length === 0) continue
    const minQuantity = num(p.minQuantity)
    const maxQuantity = num(p.maxQuantity)
    const sub = p.minSubtotal as { amount?: unknown; currency?: unknown } | null | undefined
    const subAmount = num(sub?.amount)
    const subCurrency = text(sub?.currency).toUpperCase()
    const markets = Array.isArray(p.markets)
      ? p.markets.map((m) => text(m).toUpperCase()).filter(Boolean)
      : null
    out.push({
      id,
      title,
      percentage,
      startsAt,
      endsAt: endsAt || null,
      minQuantity: minQuantity !== undefined && minQuantity > 0 ? Math.floor(minQuantity) : null,
      maxQuantity: maxQuantity !== undefined && maxQuantity > 0 ? Math.floor(maxQuantity) : null,
      minSubtotal: subAmount !== undefined && subAmount > 0 && subCurrency ? { amount: subAmount, currency: subCurrency } : null,
      markets,
      productIds,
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
  /** Units bought at once (the product page's quantity): above the promotion's `maxQuantity` it is not shown. */
  quantity?: number
}

/**
 * Whether Commerce would apply the promotion to a cart of this market and
 * currency, for this many units (ADR-0044 → shopcart). `markets: []` is
 * nowhere; `null` every market.
 */
function appliesIn(promotion: SponsorPromotion, ctx: PromotionContext): boolean {
  if (Array.isArray(promotion.markets)) {
    if (promotion.markets.length === 0) return false
    const country = text(ctx.country).toUpperCase()
    if (country && !promotion.markets.includes(country)) return false
  }
  const currency = text(ctx.currency).toUpperCase()
  if (promotion.minSubtotal && currency && promotion.minSubtotal.currency !== currency) return false
  const quantity = num(ctx.quantity)
  if (quantity !== undefined && promotion.maxQuantity && quantity > promotion.maxQuantity) return false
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
    if (!p || !Array.isArray(p.productIds) || !p.productIds.includes(id)) continue
    if (!isPromotionLive(p, now) || !appliesIn(p, ctx)) continue
    if (!best || p.percentage > best.percentage) best = p
  }
  return best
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

/** What a purchase lacks to get a promotion (`met`: nothing), and whether it buys more units than it takes. */
export interface PromotionCheck {
  met: boolean
  itemsMissing: number
  amountMissing: number
  overMax: boolean
}

/**
 * Whether these lines — the brand's cart as it is plus what is about to be
 * bought — meet the promotion's conditions, counted as Commerce counts them
 * (ADR-0044 → shopcart): the lines of its products (`productIds`), their
 * units against `minQuantity` (at least one) and `maxQuantity`, their list
 * prices in the minimum's currency against `minSubtotal`. A line in another
 * currency counts no amount. What the page knows of the products is the
 * channel's products the promotion is for: an estimate of Commerce's own
 * check, which decides in the cart.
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
  return { met: itemsMissing === 0 && amountMissing <= 0 && !overMax, itemsMissing, amountMissing, overMax }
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
    const items = num(h.items_missing)
    const amount = num(h.amount_missing)
    const saving = num(h.potential_saving)
    const currency = text(h.currency_code).toUpperCase()
    const endsAt = text(h.ends_at)
    out.push({
      id,
      title: text(h.title),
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

/**
 * The hint a brand's lines show: the one that saves the most (the brand's
 * own web does the same), among those that still lack something and have
 * not ended. `null` when none.
 */
export function bestPromotionHint(
  hints: ReadonlyArray<CartPromotionHint> | null | undefined,
  now: number = Date.now(),
): CartPromotionHint | null {
  let best: CartPromotionHint | null = null
  for (const h of hints ?? []) {
    if (!h || !(h.itemsMissing > 0 || h.amountMissing > 0)) continue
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
 * What the brand's cart will cost once Commerce applies the promotion to it —
 * for a purchase that meets it, before Commerce has said (ADR-0044): each
 * line of the promotion's products at the promotion's price per unit, rounded
 * to the øre as Commerce rounds it (`promotionUnitPrice`) — or what Commerce
 * already takes off that line when that is more (per line the larger of a
 * code and a promotion wins; a line the promotion is on already keeps the
 * server's own amount) — and every other line at what it costs now. `null`
 * when the lines are not all in one currency: no total rather than a wrong one.
 */
export function promotionCartTotal(
  lines: ReadonlyArray<PromotionCartLine>,
  promotion: Pick<SponsorPromotion, 'productIds' | 'percentage'>,
  currency?: string,
): number | null {
  const money = text(currency).toUpperCase()
  const ids = Array.isArray(promotion.productIds) ? promotion.productIds : []
  let totalMinor = 0
  for (const line of lines) {
    const lineCurrency = text(line?.currency).toUpperCase()
    if (money && lineCurrency && lineCurrency !== money) return null
    const qty = num(line?.quantity) ?? 0
    const unit = num(line?.unitPrice) ?? 0
    if (!(qty > 0) || !(unit > 0)) continue
    const listMinor = Math.round(unit * 100) * qty
    const hadMinor = Math.min(listMinor, Math.max(0, Math.round((num(line.discount) ?? 0) * 100)))
    let offMinor = hadMinor
    if (ids.includes(Number(line.productId))) {
      const perUnitOff = Math.round(unit * 100) - Math.round(promotionUnitPrice(unit, promotion.percentage) * 100)
      offMinor = Math.max(hadMinor, perUnitOff * qty)
    }
    totalMinor += listMinor - offMinor
  }
  return totalMinor / 100
}
