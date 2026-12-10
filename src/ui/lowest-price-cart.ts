/**
 * The cart, the checkout's summary and the receipt of a brand that shows its
 * lowest price of the last 30 days (`priceDisplay.showLowest`, ADR-0046), as
 * the brand's own cart shows them (Angelo, 2026-12-09):
 *
 * - each line: its lowest price struck through, not its «før-pris»
 *   (`lineWithLowestPrice`), then what it costs;
 * - the promotion's chip on a line: all the line saves, counted from that
 *   lowest price — not only what the promotion takes off;
 * - under the lines: «Varer» (the lines at the prices struck through),
 *   «Rabatt» (all they save: the cut from the lowest price, the promotions
 *   and the code together), «Frakt» and «Totalt». No «Du sparer», and
 *   «Dine rabatter» names the discounts without their amounts, so no other
 *   figure stands next to «Rabatt».
 *
 * A shop whose prices are whole kroner shows what is saved rounded to the
 * krone, as its web does (`whole`); what each line costs and what is charged
 * stay exact. Off for every other brand: the cart is as it always was.
 *
 * Never throws.
 */

import { Vio } from '../core/client.js'
import type { SponsorCommerceContext } from '../core/sponsor-identity.js'
import { lineBeforeTotal, lineSavings, lineWithLowestPrice, type SavingsLine } from '../core/cart/savings.js'

type LookupContext = SponsorCommerceContext & { retired?: boolean }

/** Whether the brand's price display shows its lowest price of the last 30 days. */
export function showsLowestPrice(sponsorId: number | null | undefined, ctx: LookupContext = {}): boolean {
  try {
    const facade = Vio as unknown as { priceDisplay?: typeof Vio.priceDisplay }
    if (typeof facade.priceDisplay !== 'function' || !sponsorId) return false
    return facade.priceDisplay.call(Vio, sponsorId, ctx)?.showLowest === true
  } catch {
    return false
  }
}

/**
 * The lowest price of a product as the page has it (the CDN snapshot, or a
 * product the SDK loaded): for a line that does not carry it — read back from
 * the server, or a receipt read from the checkout. `undefined` when unknown.
 */
export function pageLowestPrice(
  sponsorId: number | null | undefined,
  productId: number | string | null | undefined,
  ctx: LookupContext = {},
): number | undefined {
  try {
    const facade = Vio as unknown as { channelProducts?: typeof Vio.channelProducts }
    if (typeof facade.channelProducts !== 'function' || !sponsorId || productId == null) return undefined
    const id = Number(productId)
    const product = facade.channelProducts.call(Vio, sponsorId, ctx)?.find((p) => Number(p.id) === id)
    const lowest = Number(product?.lowest_price)
    return Number.isFinite(lowest) && lowest > 0 ? lowest : undefined
  } catch {
    return undefined
  }
}

/** A line priced from its lowest price: its own, else the page's (`pageLowestPrice`). */
export function withLowestPrice<T extends SavingsLine & { productId?: number | string | null }>(
  line: T,
  sponsorId: number | null | undefined,
  ctx: LookupContext = {},
): T {
  const own = Number(line?.lowestPrice)
  const lowest = Number.isFinite(own) && own > 0 ? own : pageLowestPrice(sponsorId, line?.productId, ctx)
  return lineWithLowestPrice(line, lowest)
}

const isWhole = (n: unknown): boolean => {
  const v = Number(n)
  return Number.isFinite(v) && Math.abs(v - Math.round(v)) < 0.005
}

/** What the rows under the lines say: the lines at their struck prices, and all they save. */
export interface LowestPriceTotals {
  /** «Varer»: the lines at the prices struck through (their list price when nothing is). */
  goods: number
  /** «Rabatt»: all the lines save; 0 when nothing. */
  discount: number
  /** Every price is whole kroner: what is saved is shown rounded to the krone. */
  whole: boolean
}

/** The rows under lines already priced with `withLowestPrice`. */
export function lowestPriceTotals(lines: ReadonlyArray<SavingsLine>): LowestPriceTotals {
  const list = Array.isArray(lines) ? lines : []
  const goods = list.reduce((sum, line) => sum + lineBeforeTotal(line), 0)
  const discount = list.reduce((sum, line) => sum + lineSavings(line), 0)
  const whole = list.every((line) => isWhole(line.unitPrice) && (line.compareAtPrice === undefined || isWhole(line.compareAtPrice)))
  return { goods: Math.round(goods * 100) / 100, discount: Math.round(discount * 100) / 100, whole }
}

/** A saved amount as the shop shows it: rounded to the krone when its prices are whole kroner. */
export function shownSaving(amount: number, whole: boolean): number {
  return whole && Number.isFinite(amount) ? Math.round(amount) : amount
}

/** What a line saves, as its chip shows it (rounded with `whole`). */
export function lineSaving(line: SavingsLine, whole: boolean): number {
  return shownSaving(lineSavings(line), whole)
}
