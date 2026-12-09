/**
 * «Dine rabatter» in the cart: every discount the cart has, together, in one
 * place over the totals — the brand's promotions that apply, the code on the
 * cart (with its «Fjern»), a free shipping, and the promotions still locked
 * with what they lack — and «Du sparer», what all of them save. In a soft
 * green, so what the shopper gets reads at a glance and none of it looks like
 * a field still to fill in.
 *
 * Pure: the entries are worked out from the carts' answers
 * (`discountListEntries`), the cart element draws them (`renderDiscountList`).
 */

import { css, html, nothing } from 'lit'
import type { DiscountPart } from '../core/promotions.js'
import type { CartShippingDiscount } from '../core/cart/types.js'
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

/** «Du sparer»: what the discounts and the free shipping take off together; 0 without any. */
export function savingsOf(parts: ReadonlyArray<DiscountPart>, shippingDiscounts?: ReadonlyArray<CartShippingDiscount> | null): number {
  const goods = parts.reduce((sum, p) => sum + (p.amount > 0 ? p.amount : 0), 0)
  const shipping = (Array.isArray(shippingDiscounts) ? shippingDiscounts : []).reduce((sum, d) => sum + amountOf(d), 0)
  return cents(goods + shipping)
}

const ICONS = {
  check: html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="m8 12 3 3 5-6"></path></svg>`,
  tag: html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"></path><circle cx="7.5" cy="7.5" r="1.5"></circle></svg>`,
  truck: html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 6h11v10H3z"></path><path d="M14 9h4l3 3v4h-7"></path><circle cx="7" cy="17" r="2"></circle><circle cx="17" cy="17" r="2"></circle></svg>`,
  lock: html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"></rect><path d="M8 11V8a4 4 0 0 1 8 0v3"></path></svg>`,
}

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

/** «Du sparer 1 106 Kr», or nothing when nothing is saved. */
export function renderSavingsRow(savings: number, currency?: string) {
  if (!(savings > 0)) return nothing
  return html`<div class="savings-row" part="cart-savings">
    <span>${DISCOUNT_TEXT.youSave}</span>
    <span class="savings-value">${formatPrice(savings, currency)}</span>
  </div>`
}

/**
 * Its styles; add to the cart's own. The soft green is themable:
 * `--vio-discount-bg`, `--vio-discount-border`, `--vio-discount-color`,
 * `--vio-discount-strong`.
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
  .savings-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin: 8px 0;
    padding: 10px 12px;
    border-radius: var(--vio-radius-md, 6px);
    background: var(--vio-discount-bg, #f3f8ee);
    border: 1px solid var(--vio-discount-border, #dcebc8);
    color: var(--vio-discount-color, #3b6d11);
    font-weight: 600;
  }
  .savings-value { font-size: 18px; color: var(--vio-discount-strong, #27500a); }
`
