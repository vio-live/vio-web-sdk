/**
 * The price before and after, as the brand's own web shows it (ADR-0046) —
 * switched on per brand in Vio (`commerce.priceDisplay` in the bootstrap),
 * off by default: without it the cards and the product page show prices as
 * they always did.
 *
 * With it, on a product:
 * - the main price: the live promotion's price when there is one, else the
 *   sale price — in the promotion's red when it is reduced;
 * - «Opprinnelig: <s>veiledende</s> −X %» when the product's compare-at price
 *   is above the main price (X = round((main / compare-at − 1) × 100), or the
 *   difference in kroner with `saveType: 'amount'`);
 * - «Siste laveste pris: <s>laveste</s> −Y %» with `showLowest`, when the
 *   product shows a reduced price (the promotion's or its compare-at), it
 *   has its lowest price of the last 30 days (`lowest_price`), it is not the
 *   compare-at price and the difference does not round to 0 — struck through
 *   only when it is above the main price (at or under it, it is shown as it
 *   is, with the signed difference: «+5 %»). A product not reduced shows no
 *   such line, as the brand's web (Villoid, 2026-12-04);
 * - a shop whose prices are whole kroner (the sale price has no øre) shows
 *   every amount rounded to the krone, as its web does («854 kr» for a 25 %
 *   promotion on 1 139 kr, which charges 854,25): `whole`, with
 *   `displayAmount`. The percentages are worked out from the exact amounts;
 * - an info button with «Varens veiledende pris og vår laveste pris siste 30
 *   dager» (the two are the same) or «Varens veiledende pris», with `infoNote`.
 *
 * The labels are the brand's (the configuration); the SDK's defaults are in
 * ui/discount-texts.ts. Showing a struck price is a claim to the shopper: the
 * reference prices are the brand's own data, which Vio reproduces.
 *
 * Pure; never throws.
 */

/** `commerce.priceDisplay` of a selling block, checked; `null` when off. */
export interface PriceDisplayConfig {
  originalLabel?: string
  showLowest: boolean
  lowestLabel?: string
  saveType: 'percent' | 'amount'
  infoNote: boolean
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

const num = (value: unknown): number | undefined => {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined
}

/** The brand's configuration when it is switched on (`enabled: true`); `null` otherwise — today's prices. */
export function priceDisplayOf(raw: unknown): PriceDisplayConfig | null {
  if (!raw || typeof raw !== 'object') return null
  const c = raw as Record<string, unknown>
  if (c.enabled !== true) return null
  const originalLabel = text(c.originalLabel).slice(0, 60)
  const lowestLabel = text(c.lowestLabel).slice(0, 60)
  return {
    ...(originalLabel ? { originalLabel } : {}),
    showLowest: c.showLowest === true,
    ...(lowestLabel ? { lowestLabel } : {}),
    saveType: text(c.saveType) === 'amount' ? 'amount' : 'percent',
    infoNote: c.infoNote === true,
  }
}

/** One line under the main price: the reference price struck through, and how far the main price is from it. */
export interface PriceReference {
  price: number
  /** As a signed percentage (−25) or amount (−300), by the brand's `saveType`. */
  off: number
  saveType: 'percent' | 'amount'
  /** Struck through: only a reference price above the main price (a lowest price at or under it is shown as it is). */
  struck: boolean
}

/** What a product shows with the brand's price display. */
export interface PriceDisplayView {
  main: number
  /** The main price is below what the product is sold at, or below its compare-at price: shown in red. */
  reduced: boolean
  original?: PriceReference
  lowest?: PriceReference
  /** `infoNote`: which note the info button opens. */
  note?: 'both' | 'original'
  /** The shop's prices are whole kroner: the amounts are shown rounded to the krone (`displayAmount`). */
  whole?: boolean
  /** The main price is the live promotion's: a card says which one gives it («839 Kr med PROMO25»). */
  promotion?: boolean
}

/**
 * An amount as the product shows it: rounded to the krone when the shop's
 * prices are whole kroner (`view.whole`, half up: 1 191,75 → 1 192), else as
 * it is. Only for showing; the cart charges the exact amount.
 */
export function displayAmount(view: Pick<PriceDisplayView, 'whole'>, amount: number): number {
  return view.whole && Number.isFinite(amount) ? Math.round(amount) : amount
}

const cents = (n: number): number => Math.round(n * 100) / 100

function reference(main: number, ref: number, saveType: 'percent' | 'amount'): PriceReference {
  const off = saveType === 'amount' ? cents(main - ref) : Math.round((main / ref - 1) * 100)
  return { price: ref, off, saveType, struck: ref > main }
}

/**
 * The prices a product shows with the brand's configuration: `unitPrice` its
 * sale price, `promotionPrice` its live promotion's when it has one,
 * `compareAt` its compare-at price («veiledende»), `lowest` its lowest price
 * of the last 30 days. `null` without a configuration or a price.
 */
export function priceDisplayView(
  config: PriceDisplayConfig | null | undefined,
  prices: { unitPrice: number; promotionPrice?: number | null; compareAt?: number | null; lowest?: number | null },
): PriceDisplayView | null {
  const unit = num(prices.unitPrice)
  if (!config || unit === undefined || !(unit > 0)) return null
  const promo = num(prices.promotionPrice)
  const main = promo !== undefined && promo > 0 && promo < unit ? promo : unit
  const compareAt = num(prices.compareAt)
  const lowest = num(prices.lowest)
  const view: PriceDisplayView = { main, reduced: main < unit }
  if (main < unit && main === promo) view.promotion = true
  if (Number.isInteger(unit)) view.whole = true
  if (compareAt !== undefined && compareAt > main) {
    view.original = reference(main, compareAt, config.saveType)
    view.reduced = true
  }
  if (config.showLowest && view.reduced && lowest !== undefined && lowest > 0 && cents(lowest) !== cents(compareAt ?? NaN)) {
    // As the brand's theme: no line when the difference rounds to nothing.
    const line = reference(main, lowest, config.saveType)
    if (line.off !== 0) view.lowest = line
  }
  if (config.infoNote && (view.original || view.lowest)) {
    view.note = lowest !== undefined && compareAt !== undefined && cents(lowest) === cents(compareAt) ? 'both' : 'original'
  }
  return view
}
