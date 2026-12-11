/**
 * «Dine rabatter» in the cart: every discount the cart has, together, in one
 * place over the totals — the brand's promotions that apply, the code on the
 * cart (with its «Fjern»), a free shipping, and the promotions still locked
 * with what they lack — and «Du sparer», what all of them save. In a soft
 * green, so what the shopper gets reads at a glance and none of it looks like
 * a field still to fill in.
 *
 * With a gateway that lists the cart's codes one by one (`applied_codes`)
 * they are pills in a wrap — one per code, each with its × that takes off
 * only that one, and the promotions and free shippings that apply, without
 * one (`discountPills`, `renderDiscountPills`). Without it, rows, as before.
 *
 * Pure: the entries are worked out from the carts' answers
 * (`discountListEntries`), the cart element draws them (`renderDiscountList`).
 */

import { css, html, nothing } from 'lit'
import type { DiscountPart } from '../core/promotions.js'
import type { CartAppliedCode, CartGift, CartShippingDiscount } from '../core/cart/types.js'
import { appliedCodeSaving } from '../core/cart/applied-codes.js'
import { isGiftLine, lineDiscount } from '../core/cart/discount.js'
import { lineCompareAt } from '../core/cart/savings.js'
import { formatPrice } from '../core/types.js'
import { DISCOUNT_TEXT, percentText } from './discount-texts.js'

/** One row of the list. */
export interface DiscountListEntry {
  kind: 'promotion' | 'code' | 'shipping' | 'locked'
  title: string
  /** Under the title: what it is («25 % rabatt», «Gratis frakt», «Rabattkode») or, locked, what it lacks. */
  detail: string
  /** What it takes off («−1 067 Kr»); empty when nothing is known yet (a free shipping before a delivery is chosen). */
  value: string
  /** The code's row: it has a «Fjern». */
  removable?: boolean
}

export interface DiscountListInput {
  /** What the carts' discounts take off, merged (`mergeDiscountParts`). */
  parts: ReadonlyArray<DiscountPart>
  /** The promotions' percentages by id, for the detail («25 % rabatt»). */
  percentages?: ReadonlyMap<string, number | null | undefined>
  /** The code on the carts: its text, or what a campaign's is called; null without one. */
  code?: { label: string } | null
  /** The carts' free shippings (`shipping_discounts`). */
  shippingDiscounts?: ReadonlyArray<CartShippingDiscount>
  /** The promotions still locked: their title and what they lack («Legg til én vare til for å låse opp 25 % rabatt.»). */
  locked?: ReadonlyArray<{ title: string; lead: string }>
  currency?: string
  /**
   * `false`: the rows name the discounts without what they take off — a brand
   * that shows its lowest price says it all in «Rabatt» (lowest-price-cart.ts).
   */
  amounts?: boolean
}

const cents = (n: number): number => Math.round(n * 100) / 100
const minus = (amount: number, currency?: string): string => `−${formatPrice(amount, currency)}`
const amountOf = (d: CartShippingDiscount): number => Math.max(0, Number(d?.amount) || 0)

/**
 * The rows, in the order they show: the promotions that apply, the code, the
 * free shippings of the brand's promotion and of the campaign, the locked ones.
 */
export function discountListEntries(input: DiscountListInput): DiscountListEntry[] {
  const entries = listEntries(input)
  return input.amounts === false ? entries.map((entry) => ({ ...entry, value: '' })) : entries
}

function listEntries(input: DiscountListInput): DiscountListEntry[] {
  const { currency } = input
  const shipping = Array.isArray(input.shippingDiscounts) ? input.shippingDiscounts : []
  const entries: DiscountListEntry[] = []
  for (const part of input.parts) {
    if (part.kind !== 'promotion' || !(part.amount > 0)) continue
    const percentage = part.promotionId ? input.percentages?.get(part.promotionId) : undefined
    entries.push({
      kind: 'promotion',
      title: part.title || DISCOUNT_TEXT.promotionRow,
      detail: Number(percentage) > 0 ? `${percentText(Number(percentage))} ${DISCOUNT_TEXT.discountWord}` : DISCOUNT_TEXT.promotionRow,
      value: minus(part.amount, currency),
    })
  }
  if (input.code) {
    const codeAmount = cents(input.parts.filter((p) => p.kind === 'code').reduce((sum, p) => sum + p.amount, 0))
    const codeShipping = shipping.filter((d) => d?.source === 'CODE')
    const off = cents(codeAmount + codeShipping.reduce((sum, d) => sum + amountOf(d), 0))
    entries.push({
      kind: 'code',
      title: input.code.label,
      detail: codeShipping.length > 0 && !(codeAmount > 0) ? DISCOUNT_TEXT.freeShipping : DISCOUNT_TEXT.fieldLabel,
      value: off > 0 ? minus(off, currency) : '',
      removable: true,
    })
  }
  for (const d of shipping) {
    if (d?.source !== 'PROMOTION' && d?.source !== 'CAMPAIGN') continue
    entries.push({
      kind: 'shipping',
      // The campaign's free shipping (ADR-0051) has no code nor name: «Gratis frakt», never a code, no «Fjern».
      title: d.source === 'CAMPAIGN' ? DISCOUNT_TEXT.freeShipping : d.title || DISCOUNT_TEXT.freeShipping,
      detail: DISCOUNT_TEXT.freeShipping,
      value: amountOf(d) > 0 ? minus(amountOf(d), d.currency || currency) : '',
    })
  }
  for (const hint of input.locked ?? []) {
    if (!hint.lead) continue
    entries.push({ kind: 'locked', title: hint.title, detail: hint.lead, value: '' })
  }
  return entries
}

/** One pill of «Dine rabatter» (a gateway that lists the codes one by one). */
export interface DiscountPill {
  /** `gift`: a code that gives a product away; `shipping`: a free shipping; `code`: a code that takes money off; `promotion`: the brand's own. */
  kind: 'promotion' | 'gift' | 'shipping' | 'code'
  title: string
  /** What it takes off («−179 Kr»); empty when not known, or not shown (a brand that shows its lowest price). */
  value: string
  /**
   * Its ×: the cart it is on and the code's ref — only that code comes off.
   * Absent: no × — not the shopper's to take off here (a promotion, the
   * campaign's free shipping, a code the cart does not list one by one).
   */
  remove?: { sponsorId: number; ref: string; label: string }
}

/** What tells one pill's × from another's (its removal in flight, its failure). */
export function pillKey(remove: NonNullable<DiscountPill['remove']>): string {
  return `${remove.sponsorId}:${remove.ref}`
}

/**
 * The pill of one code of a cart, from what Commerce says of it: «Gratis
 * gave» for a code that gives a product away, else «Gratis frakt» for the
 * code whose free shipping the cart's is, else its text when the shopper may
 * see it — or `campaignLabel` — with what it takes off: the goods (a gift's
 * value included) and, the code whose free shipping it is, the shipping (the
 * cart's `CODE` entry of `shipping_discounts`).
 */
export function codePill(
  code: CartAppliedCode,
  ctx: {
    sponsorId: number
    shippingDiscounts?: ReadonlyArray<CartShippingDiscount> | null
    /** What a code whose text is not shown is called («Kampanjekode»). */
    campaignLabel: string
    currency?: string
    amounts?: boolean
  },
): DiscountPill {
  const off = appliedCodeSaving(code, ctx.shippingDiscounts)
  const value = ctx.amounts !== false && off > 0 ? minus(off, ctx.currency) : ''
  const sponsorId = ctx.sponsorId
  if (code.giftProductIds.length > 0) {
    return { kind: 'gift', title: DISCOUNT_TEXT.giftPill, value, remove: { sponsorId, ref: code.ref, label: DISCOUNT_TEXT.removeGiftLabel } }
  }
  if (code.freeShipping) {
    return { kind: 'shipping', title: DISCOUNT_TEXT.freeShipping, value, remove: { sponsorId, ref: code.ref, label: DISCOUNT_TEXT.removeShippingLabel } }
  }
  return {
    kind: 'code',
    title: code.code || ctx.campaignLabel,
    value,
    remove: { sponsorId, ref: code.ref, label: code.code ? `${DISCOUNT_TEXT.fieldRemoveLabel} ${code.code}` : DISCOUNT_TEXT.fieldRemoveLabel },
  }
}

/**
 * The pills, in the order they show: the promotions that apply, the codes
 * (`codes`, one pill each, worked out per cart), the free shippings of the
 * brand's promotion and of the campaign.
 */
export function discountPills(input: {
  parts: ReadonlyArray<DiscountPart>
  codes: ReadonlyArray<DiscountPill>
  shippingDiscounts?: ReadonlyArray<CartShippingDiscount>
  currency?: string
  amounts?: boolean
}): DiscountPill[] {
  const amounts = input.amounts !== false
  const pills: DiscountPill[] = []
  for (const part of input.parts) {
    if (part.kind !== 'promotion' || !(part.amount > 0)) continue
    pills.push({ kind: 'promotion', title: part.title || DISCOUNT_TEXT.promotionRow, value: amounts ? minus(part.amount, input.currency) : '' })
  }
  pills.push(...input.codes)
  for (const d of Array.isArray(input.shippingDiscounts) ? input.shippingDiscounts : []) {
    if (d?.source !== 'PROMOTION' && d?.source !== 'CAMPAIGN') continue
    pills.push({ kind: 'shipping', title: DISCOUNT_TEXT.freeShipping, value: amounts && amountOf(d) > 0 ? minus(amountOf(d), d.currency || input.currency) : '' })
  }
  return pills
}

/** A cart line as «Du sparer» reads it. */
export interface SavingLine {
  productId?: number
  unitPrice: number
  quantity: number
  /** What the codes, the campaign or the brand's promotion take off the line (all its units). */
  discount?: number
  /** One unit's «før-pris»; counts only above `unitPrice`. */
  compareAtPrice?: number
}

/** The products a cart's codes give away: its applied codes' and the gifts the SDK put in. */
export function giftProductsOf(cart: { appliedCodes?: ReadonlyArray<CartAppliedCode> | null; gifts?: ReadonlyArray<CartGift> | null } | null | undefined): number[] {
  const ids = new Set<number>()
  for (const code of Array.isArray(cart?.appliedCodes) ? cart!.appliedCodes : []) for (const id of code?.giftProductIds ?? []) ids.add(id)
  for (const gift of Array.isArray(cart?.gifts) ? cart!.gifts : []) if (gift && !gift.declined) ids.add(gift.productId)
  return [...ids]
}

/**
 * The units of a line that are given away: every one of a gift line (its
 * discount is its whole price); on a line of a product a code gives away, the
 * units its discount pays in full (the shopper kept a paid one beside the
 * gift); none on any other line — a code that takes half off two units gives
 * none away.
 */
export function giftUnitsOf(line: SavingLine, giftProducts: ReadonlyArray<number> = []): number {
  const quantity = Math.max(0, Math.floor(Number(line?.quantity) || 0))
  if (isGiftLine(line)) return quantity
  const unit = Number(line?.unitPrice) || 0
  if (!(unit > 0) || line?.productId === undefined || !giftProducts.includes(line.productId)) return 0
  return Math.min(quantity, Math.floor((lineDiscount(line) + 0.005) / unit))
}

/**
 * «Du sparer» (Angelo, 2026-12-11): all the shopper saves, as the design
 * counts it —
 *
 * - the shop's own price cut on the units that are paid for: (før-pris −
 *   price) × those units, only where the før-pris is above the price. The
 *   price is the one before any code, so what a code takes off is never
 *   counted as a cut as well;
 * - every discount on the lines — codes, the campaign, the brand's
 *   promotions, gifts. A unit given away counts once, its value here, never
 *   its før-pris on top;
 * - the shipping saved, as the shipping row strikes it (`shippingSaved`).
 *
 * 0 without any: the row is not drawn.
 */
export function youSaveOf(input: { lines: ReadonlyArray<SavingLine>; giftProducts?: ReadonlyArray<number>; shippingSaved?: number }): number {
  let saved = 0
  for (const line of input.lines ?? []) {
    const cut = lineCompareAt(line) - (Number(line?.unitPrice) || 0)
    const paid = Math.max(0, Math.floor(Number(line?.quantity) || 0) - giftUnitsOf(line, input.giftProducts))
    if (cut > 0) saved += cut * paid
    saved += lineDiscount(line)
  }
  const shipping = Number(input.shippingSaved) || 0
  return cents(saved + (shipping > 0 ? shipping : 0))
}

const ICONS = {
  check: html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="m8 12 3 3 5-6"></path></svg>`,
  tag: html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"></path><circle cx="7.5" cy="7.5" r="1.5"></circle></svg>`,
  truck: html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 6h11v10H3z"></path><path d="M14 9h4l3 3v4h-7"></path><circle cx="7" cy="17" r="2"></circle><circle cx="17" cy="17" r="2"></circle></svg>`,
  lock: html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"></rect><path d="M8 11V8a4 4 0 0 1 8 0v3"></path></svg>`,
}

/** The pills' icons (thinner, smaller): a gift, a truck, a tag, a tick, and the ×. */
const PILL_ICONS = {
  gift: html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11h18v10H3z"></path><path d="M2 7h20v4H2z"></path><path d="M12 7v14"></path><path d="M12 7c-2-4-6-4-6-1.5S9 7 12 7c3 0 6-1 6-1.5S14 3 12 7z"></path></svg>`,
  truck: html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 6h12v10H2z"></path><path d="M14 9h4l4 4v3h-8z"></path><circle cx="6" cy="17.5" r="1.8"></circle><circle cx="18" cy="17.5" r="1.8"></circle></svg>`,
  tag: html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"></path><circle cx="7.5" cy="7.5" r="1.5"></circle></svg>`,
  check: html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10"></path></svg>`,
  close: html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg>`,
}

/** The gift's icon, for the badge over a gift line. */
export const GIFT_ICON = PILL_ICONS.gift

const PILL_ICON: Record<DiscountPill['kind'], keyof typeof PILL_ICONS> = { gift: 'gift', shipping: 'truck', code: 'tag', promotion: 'check' }

/** The list, or nothing without rows. `onRemove`: the code's «Fjern»; `removing`: it is being taken off. */
export function renderDiscountList(entries: ReadonlyArray<DiscountListEntry>, opts: { onRemove?: () => void; removing?: boolean } = {}) {
  if (entries.length === 0) return nothing
  return html`<div class="discount-list" part="discount-list" role="group" aria-label=${DISCOUNT_TEXT.discountListLabel}>
    <p class="discount-list-heading" part="discount-list-heading">${DISCOUNT_TEXT.discountListLabel}</p>
    ${entries.map((entry) => {
      const icon = entry.kind === 'locked' ? ICONS.lock : entry.kind === 'shipping' || (entry.kind === 'code' && entry.detail === DISCOUNT_TEXT.freeShipping) ? ICONS.truck : entry.kind === 'code' ? ICONS.tag : ICONS.check
      return html`<div class="discount-entry is-${entry.kind}" part=${`discount-entry discount-${entry.kind}`}>
        <span class="discount-entry-icon">${icon}</span>
        <span class="discount-entry-text">
          <span class=${entry.kind === 'code' ? 'discount-entry-title discount-code' : 'discount-entry-title'} part="discount-entry-title">${entry.title}</span>
          <span class="discount-entry-detail" part="discount-entry-detail">${entry.detail}</span>
        </span>
        ${entry.value ? html`<span class="discount-entry-value" part="discount-entry-value">${entry.value}</span>` : ''}
        ${entry.removable && opts.onRemove
          ? html`<button
              type="button"
              class="discount-entry-remove discount-remove"
              part="discount-remove"
              data-vio-cta="discount_remove"
              data-vio-cta-label=${DISCOUNT_TEXT.fieldRemove}
              aria-label=${DISCOUNT_TEXT.fieldRemoveLabel}
              ?disabled=${!!opts.removing}
              @click=${opts.onRemove}
            >${opts.removing ? DISCOUNT_TEXT.fieldRemoving : DISCOUNT_TEXT.fieldRemove}</button>`
          : ''}
      </div>`
    })}
  </div>`
}

/**
 * «Dine rabatter» as pills: one per discount that applies, each code's with
 * its ×; under them the promotions still locked, as rows. Without a pill
 * but with locked ones: «Ingen aktive rabatter» in their place. Nothing at
 * all without either. `removing(pill)`: its code is being taken off;
 * `busy`: a code is (every × waits); `error`: what to say under them.
 */
export function renderDiscountPills(
  pills: ReadonlyArray<DiscountPill>,
  locked: ReadonlyArray<DiscountListEntry>,
  opts: { onRemove?: (pill: DiscountPill) => void; removing?: (pill: DiscountPill) => boolean; busy?: boolean; error?: string } = {},
) {
  if (pills.length === 0 && locked.length === 0) return nothing
  return html`<div class="discount-list is-pills" part="discount-list" role="group" aria-label=${DISCOUNT_TEXT.discountListLabel}>
    <p class="discount-list-heading" part="discount-list-heading">${DISCOUNT_TEXT.discountListLabel}</p>
    ${pills.length > 0
      ? html`<ul class="discount-pills" part="discount-pills">
          ${pills.map((pill) => {
            const removing = !!opts.removing?.(pill)
            const removable = !!pill.remove && !!opts.onRemove
            return html`<li
              class=${`discount-pill is-${pill.kind}${removable ? ' has-remove' : ''}${removing ? ' is-removing' : ''}`}
              part=${`discount-pill discount-pill-${pill.kind}`}
            >
              <span class="discount-pill-icon">${PILL_ICONS[PILL_ICON[pill.kind]]}</span>
              <span class=${pill.kind === 'code' ? 'discount-pill-title discount-code' : 'discount-pill-title'} part="discount-pill-title">${pill.title}</span>
              ${pill.value ? html`<span class="discount-pill-value" part="discount-pill-value">${pill.value}</span>` : ''}
              ${removable
                ? html`<button
                    type="button"
                    class="discount-pill-remove"
                    part="discount-pill-remove"
                    data-vio-cta="discount_remove"
                    data-vio-cta-label=${pill.remove!.label}
                    aria-label=${pill.remove!.label}
                    aria-busy=${removing ? 'true' : 'false'}
                    ?disabled=${removing || !!opts.busy}
                    @click=${() => opts.onRemove!(pill)}
                  >${PILL_ICONS.close}</button>`
                : ''}
            </li>`
          })}
        </ul>`
      : html`<p class="discount-none" part="discount-none">${DISCOUNT_TEXT.noDiscounts}</p>`}
    ${locked.map(
      (entry) => html`<div class="discount-entry is-locked" part="discount-entry discount-locked">
        <span class="discount-entry-icon">${ICONS.lock}</span>
        <span class="discount-entry-text">
          <span class="discount-entry-title" part="discount-entry-title">${entry.title}</span>
          <span class="discount-entry-detail" part="discount-entry-detail">${entry.detail}</span>
        </span>
      </div>`,
    )}
    ${opts.error ? html`<p class="discount-pill-error" part="discount-error" role="alert">${opts.error}</p>` : ''}
  </div>`
}

/**
 * On the product page, under the price: the free shipping the brand's cart
 * already has from a code, as the cart names it — the code when the cart may
 * show it («FRIFRAKT · Gratis frakt»), else just «Gratis frakt» — or from
 * the campaign (ADR-0051), just «Gratis frakt».
 */
export function renderFreeShippingNote(code: string | null) {
  return html`<div class="free-shipping-note" part="free-shipping" role="status">
    <span class="discount-entry-icon">${ICONS.truck}</span>
    ${code
      ? html`<span class="free-shipping-code">${code}</span> <span class="free-shipping-detail">${DISCOUNT_TEXT.freeShipping}</span>`
      : html`<span class="free-shipping-code">${DISCOUNT_TEXT.freeShipping}</span>`}
  </div>`
}

/** Its styles, in the soft green of «Dine rabatter» (same variables). */
export const freeShippingNoteStyles = css`
  .free-shipping-note {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 8px;
    padding: 10px 12px;
    border-radius: var(--vio-radius-md, 4px);
    background: var(--vio-discount-bg, #f3f8ee);
    border: 1px solid var(--vio-discount-border, #dcebc8);
    color: var(--vio-discount-color, #3b6d11);
    font-size: 13px;
    line-height: 1.4;
  }
  .free-shipping-note .discount-entry-icon { display: inline-flex; flex: 0 0 auto; }
  .free-shipping-note .discount-entry-icon svg { width: 18px; height: 18px; }
  .free-shipping-code { font-weight: 700; color: var(--vio-discount-strong, #27500a); overflow-wrap: anywhere; }
`

/** «Du sparer 1 106 Kr» — a plain green row between «Frakt» and «Totalt» — or nothing when nothing is saved. */
export function renderSavingsRow(savings: number, currency?: string) {
  if (!(savings > 0)) return nothing
  return html`<div class="savings-row" part="cart-savings">
    <span class="savings-label">${DISCOUNT_TEXT.youSave}</span>
    <span class="savings-value">${formatPrice(savings, currency)}</span>
  </div>`
}

/**
 * Its styles; add to the cart's own. The soft green is themable:
 * `--vio-discount-bg`, `--vio-discount-border`, `--vio-discount-color`,
 * `--vio-discount-strong`; the pills on their own with
 * `--vio-discount-pill-bg`, `--vio-discount-pill-border` and
 * `--vio-discount-pill-color`, and «Du sparer» with `--vio-saving-color`.
 */
export const discountListStyles = css`
  .discount-list { margin: 0 0 var(--vio-space-md, 16px); }
  .discount-list-heading {
    margin: 0 0 6px;
    font-size: 12px;
    color: var(--vio-color-text-secondary, #666);
  }
  .discount-entry {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 10px;
    margin: 0 0 6px;
    border-radius: var(--vio-radius-md, 6px);
    background: var(--vio-discount-bg, #f3f8ee);
    border: 1px solid var(--vio-discount-border, #dcebc8);
    color: var(--vio-discount-color, #3b6d11);
    font-size: 14px;
  }
  .discount-entry.is-locked {
    background: transparent;
    border: 1px dashed var(--vio-color-border, #d4d4d4);
    color: var(--vio-color-text-secondary, #666);
  }
  .discount-entry-icon { display: inline-flex; flex: 0 0 auto; }
  .discount-entry-icon svg { width: 18px; height: 18px; }
  .discount-entry-text { display: flex; flex-direction: column; flex: 1; min-width: 0; }
  .discount-entry-title { font-weight: 600; color: var(--vio-discount-strong, #27500a); overflow-wrap: anywhere; }
  .discount-entry.is-locked .discount-entry-title { color: var(--vio-color-text, #0a0a0a); }
  .discount-entry-detail { font-size: 12px; }
  .discount-entry-value { font-weight: 600; white-space: nowrap; color: var(--vio-discount-strong, #27500a); }
  .discount-entry-remove {
    flex: 0 0 auto;
    padding: 4px 0 4px 6px;
    border: 0;
    background: transparent;
    color: inherit;
    font-family: inherit;
    font-size: 13px;
    text-decoration: underline;
    cursor: pointer;
  }
  .discount-entry-remove:disabled { opacity: 0.45; cursor: not-allowed; }
  .discount-list.is-pills .discount-list-heading {
    margin: 0 0 8px;
    color: var(--vio-color-text-secondary, #5f5f5f);
  }
  .discount-pills {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .discount-pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    box-sizing: border-box;
    height: 22px;
    max-width: 100%;
    padding: 0 8px;
    border-radius: 999px;
    background: var(--vio-discount-pill-bg, #f1f6ec);
    border: 1px solid var(--vio-discount-pill-border, #cfe0c3);
    color: var(--vio-discount-pill-color, #2d4b33);
    font-size: 10px;
    line-height: 1;
    white-space: nowrap;
  }
  .discount-pill.has-remove { padding-right: 1px; }
  .discount-pill.is-removing { opacity: 0.55; }
  .discount-pill-icon { display: inline-flex; flex: 0 0 auto; }
  .discount-pill-icon svg { width: 10px; height: 10px; }
  .discount-pill-title { font-weight: 600; overflow: hidden; text-overflow: ellipsis; }
  .discount-pill-value { font-weight: 500; }
  .discount-pill-remove {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: 0 0 auto;
    width: 20px;
    height: 20px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: inherit;
    cursor: pointer;
  }
  .discount-pill-remove svg { width: 8px; height: 8px; }
  .discount-pill-remove:hover:not(:disabled) { background: rgba(45, 75, 51, 0.1); }
  .discount-pill-remove:focus-visible { outline: 2px solid currentColor; outline-offset: -2px; }
  .discount-pill-remove:disabled { opacity: 0.45; cursor: not-allowed; }
  .discount-none {
    margin: 0;
    font-size: 12px;
    color: var(--vio-color-text-secondary, #6b6b6b);
  }
  .discount-list.is-pills .discount-entry.is-locked { margin: 8px 0 0; }
  .discount-pill-error {
    margin: 6px 0 0;
    font-size: 12px;
    color: var(--vio-color-error, #b42318);
  }
  .savings-row {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    margin: -4px 0 0;
    font-size: 13px;
    font-weight: 600;
    color: var(--vio-saving-color, #2f6b2f);
  }
`
