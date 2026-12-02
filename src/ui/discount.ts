/**
 * How a lower price shows in the cart, the checkout's summary and the
 * receipt — shared, so the three say the same thing the same way:
 *
 * - a line that costs less than it did — the shop's own price cut (its
 *   «før-pris») or the discount code: the price before struck through, then
 *   what it costs — «Gratis» when the code gives it away;
 * - a «Rabatt» row with what the code takes off, between «Sum» (the list
 *   prices) and «Totalt» (what is paid), so the rows add up.
 *
 * The price before and the price now, on the line, is all that is said of a
 * price cut: no «Du sparer» row adds them up (Angelo, 2026-11-26).
 *
 * A line with neither is printed exactly as before.
 */
import { css, html } from 'lit'
import { formatPrice } from '../core/types.js'
import { isGiftLine, lineNetTotal } from '../core/cart/discount.js'
import { lineBeforeTotal, lineSavings } from '../core/cart/savings.js'
import type { CartPromotion, CartPromotionHint } from '../core/cart/types.js'
import type { DiscountPart } from '../core/promotions.js'
import {
  DISCOUNT_TEXT,
  discountOnlyNote,
  discountRowLabel,
  promotionHintLead,
  promotionPillText,
  promotionRowLabel,
} from './discount-texts.js'

/** The part of a line its price is drawn from. */
export interface PricedLine {
  unitPrice: number
  quantity: number
  discount?: number
  /** What one unit cost before the shop's own price cut; counts only when above `unitPrice`. */
  compareAtPrice?: number
  currency?: string
}

/**
 * The price of a line. When it costs what it always did: `unitPrice ×
 * quantity`, as it always was (a plain string). When it costs less — the
 * shop cut its price (`compareAtPrice`) or the discount code takes something
 * off: the price before struck through (said «Ordinær pris …» to a screen
 * reader) and what the line costs — «Gratis» for a gift.
 */
export function renderLinePrice(line: PricedLine, fallbackCurrency?: string) {
  const currency = line.currency || fallbackCurrency
  if (!(lineSavings(line) > 0)) return formatPrice(line.unitPrice * line.quantity, currency)
  const before = formatPrice(lineBeforeTotal(line), currency)
  const net = isGiftLine(line) ? DISCOUNT_TEXT.free : formatPrice(lineNetTotal(line), currency)
  return html`<span class="list-price" part="line-list-price"><span class="vh">${DISCOUNT_TEXT.listPrice} </span><s>${before}</s></span>
    <span class="net-price" part="line-net-price">${net}</span>`
}

/** What a «Rabatt» row says: its label (with the code, when known) and its amount, as a minus. */
export function discountRow(amount: number, currency?: string, code?: string | null): { label: string; value: string } {
  return { label: discountRowLabel(code), value: `−${formatPrice(amount, currency)}` }
}

/**
 * With a discount code on the cart, only the ways to pay that take discounts
 * can pay (Vipps, for now). Commerce works out the discounted amount for
 * those; the others work theirs out of the list prices, so they would show —
 * and charge — a total Commerce did not. Their buttons stay where they are,
 * off (`?disabled` + `data-discount-off`, styled by `vippsOnlyStyles`), with
 * a note under them; when the code comes off they are back. A method name is
 * the backend's (`Vipps`, `Apple Pay`) or the SDK's (`vipps`, `apple-pay`):
 * letters only, any case.
 */
export function isVippsMethod(method: string | null | undefined): boolean {
  return methodLetters(method) === 'vipps'
}

function methodLetters(method: unknown): string {
  return String(method ?? '').toLowerCase().replace(/[^a-z]/g, '')
}

/** The part of a cart that says which discount it carries. */
export interface DiscountCarrier {
  discountCode?: string
  discountSource?: string
  promotions?: ReadonlyArray<CartPromotion> | null
  items?: ReadonlyArray<{ discount?: number; promotionId?: string }> | null
}

/** A cart carries a discount CODE: its own (shown), or its campaign's (`discountSource: 'CAMPAIGN'` — never shown, nor known to the page). */
export function cartCarriesCode(cart: DiscountCarrier | null | undefined): boolean {
  return !!cart && (!!cart.discountCode || cart.discountSource === 'CAMPAIGN')
}

/**
 * A cart carries a discount — what decides that only the ways to pay that
 * take discounts may pay for it: a code (`cartCarriesCode`), the brand's
 * automatic promotion applied by Commerce (`promotions`, ADR-0044), or a line
 * Commerce answered with a discount (a promotion that went on with the last
 * change, before the cart is read again — whatever takes something off a
 * line, the other ways would charge the list price).
 */
export function cartCarriesDiscount(cart: DiscountCarrier | null | undefined): boolean {
  if (!cart) return false
  if (cartCarriesCode(cart)) return true
  if (Array.isArray(cart.promotions) && cart.promotions.length > 0) return true
  return Array.isArray(cart.items) && cart.items.some((i) => Number(i?.discount) > 0)
}

/**
 * The discount a cart carries is only the brand's promotion — no code: the
 * notes and errors say «kampanjerabatt», and nothing offers to remove it.
 * Known from the cart's `promotions` or a line's `promotionId`; a discounted
 * line that names neither counts too when the brand has live promotions
 * (`brandHasPromotions`: the answer to the change that unlocked it, before
 * the cart is read again).
 */
export function cartDiscountIsPromotion(cart: DiscountCarrier | null | undefined, brandHasPromotions = false): boolean {
  if (!cart || cartCarriesCode(cart)) return false
  if (Array.isArray(cart.promotions) && cart.promotions.length > 0) return true
  const items = Array.isArray(cart.items) ? cart.items : []
  if (items.some((i) => !!i?.promotionId && Number(i?.discount) > 0)) return true
  return brandHasPromotions && items.some((i) => Number(i?.discount) > 0)
}

/** A way to pay as Commerce offers it (`Vio.checkout.getAvailablePaymentMethods`): its name and its config. */
export interface OfferedMethod {
  name?: string | null
  config?: ReadonlyArray<{ name?: string | null; value?: unknown } | null> | null
}

/**
 * Whether a way to pay takes a discount code: what its own config says
 * (`discounts`: `true` / `false`, as Commerce offers it); for a method whose
 * config does not say — or before the list is known — Vipps does and the
 * others do not.
 */
export function methodTakesDiscounts(method: string | null | undefined, offered?: ReadonlyArray<OfferedMethod> | null): boolean {
  const id = methodLetters(method)
  const found = Array.isArray(offered) ? offered.find((m) => methodLetters(m?.name) === id) : undefined
  const configs: NonNullable<OfferedMethod['config']> = Array.isArray(found?.config) ? found!.config! : []
  const flag = configs.find((c) => c?.name === 'discounts')?.value
  if (flag === true || flag === 'true') return true
  if (flag === false || flag === 'false') return false
  return isVippsMethod(method)
}

/**
 * The ways to pay on offer that take discounts are Vipps alone — what the
 * promotion's note and errors name. Before the list is known (or when it
 * does not say), Vipps is the one that does (`methodTakesDiscounts`).
 */
export function discountTakersAreVippsOnly(offered?: ReadonlyArray<OfferedMethod> | null): boolean {
  if (!Array.isArray(offered) || offered.length === 0) return true
  const takers = offered.filter((m) => methodTakesDiscounts(m?.name, offered))
  return takers.length > 0 && takers.every((m) => isVippsMethod(m?.name))
}

/**
 * The note under the ways to pay that a discount turned off: the code's
 * («Med rabattkode …»), or the promotion's («Med kampanjerabatt kan du bare
 * betale med Vipps.» — or the general one when more ways than Vipps take it)
 * for a cart whose discount is only the brand's promotion.
 */
export function renderVippsOnlyNote(ctx: { promotion?: boolean; offered?: ReadonlyArray<OfferedMethod> | null } = {}) {
  const text = discountOnlyNote({ promotion: ctx.promotion, vippsOnly: discountTakersAreVippsOnly(ctx.offered) })
  return html`<p class="vipps-only-note" part="vipps-only-note" role="note">${text}</p>`
}

/** One row of what a cart's discounts take off: «Rabatt (KODE)» or «Kampanje (TITTEL)», and the amount as a minus. */
export function discountPartRow(part: DiscountPart, currency?: string): { label: string; value: string } {
  const label = part.kind === 'code' ? discountRowLabel(part.code) : promotionRowLabel(part.title)
  return { label, value: `−${formatPrice(part.amount, currency)}` }
}

/**
 * What a brand's lines still lack to unlock its promotion, as its own web
 * shows it: a pill with a drawn padlock, the promotion and what it would
 * save («PARTY25 · Spar 300 Kr»), and the sentence of what to add
 * (`promotionHintLead`). Nothing for a hint that lacks nothing.
 */
export function renderPromotionHint(hint: CartPromotionHint | null | undefined, fallbackCurrency?: string) {
  if (!hint) return ''
  const currency = hint.currency || fallbackCurrency
  const lead = promotionHintLead(hint, formatPrice(Math.max(0, hint.amountMissing), currency))
  if (!lead) return ''
  const saving = hint.potentialSaving > 0 ? formatPrice(hint.potentialSaving, currency) : ''
  return html`<div class="promo-hint" part="promotion-hint" role="status">
    <span class="promo-pill" part="promotion-pill"
      ><svg class="promo-lock" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"
        ><rect x="5" y="11" width="14" height="10" rx="2"></rect><path d="M8 11V8a4 4 0 0 1 8 0v3"></path></svg
      >${promotionPillText(hint.title, saving)}</span
    >
    <p class="promo-lead" part="promotion-lead">${lead}</p>
  </div>`
}

/** Styles of the promotion's hint (pill and sentence); add to the component's own. */
export const promotionHintStyles = css`
  .promo-hint {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
    margin: 0 0 var(--vio-space-md, 16px);
  }
  .promo-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    border-radius: 999px;
    background: var(--vio-promo-pill-bg, var(--vio-color-surface-muted, #f2f2f2));
    color: var(--vio-promo-pill-color, var(--vio-color-text, #0a0a0a));
    font-size: 12px;
    font-weight: 600;
    line-height: 1.3;
  }
  .promo-lock { width: 13px; height: 13px; flex: 0 0 auto; }
  .promo-lead {
    margin: 0;
    font-size: 13px;
    line-height: 1.35;
    color: var(--vio-color-text-secondary, #666);
  }
`

/**
 * None of the ways to pay on offer takes the discount on the cart: instead
 * of a row of buttons that are all off, it says so and offers «Fjern» — the
 * discount comes off and every way to pay is back. `failed`: the last
 * attempt to take it off did not.
 */
export function renderDiscountDeadEnd(opts: { removing: boolean; failed?: boolean; onRemove: () => void }) {
  return html`<div class="discount-dead-end" part="discount-dead-end" role="note">
    <p class="vipps-only-note">${DISCOUNT_TEXT.noDiscountMethod}</p>
    <button
      type="button"
      class="discount-dead-end-remove"
      part="discount-dead-end-remove"
      data-vio-cta="discount_remove"
      data-vio-cta-label=${DISCOUNT_TEXT.fieldRemove}
      aria-label=${DISCOUNT_TEXT.discountRemoveLabel}
      ?disabled=${opts.removing}
      @click=${opts.onRemove}
    >
      ${opts.removing ? DISCOUNT_TEXT.fieldRemoving : DISCOUNT_TEXT.fieldRemove}
    </button>
    ${opts.failed ? html`<p class="discount-error" role="alert">${DISCOUNT_TEXT.fieldRemoveFailed}</p>` : ''}
  </div>`
}

/** A way to pay a discount code turned off, and its note; add to the component's styles. */
export const vippsOnlyStyles = css`
  [data-discount-off] {
    opacity: 0.4 !important;
    cursor: not-allowed !important;
    filter: grayscale(1);
  }
  .vipps-only-note,
  .gift-in-cart-note {
    margin: 8px 0;
    font-size: 13px;
    line-height: 1.35;
    color: var(--vio-color-text-secondary, #666);
    text-align: center;
  }
  .discount-dead-end {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    margin: 8px 0;
  }
  .discount-dead-end-remove {
    height: 40px;
    padding: 0 16px;
    border: 1px solid var(--vio-color-text, #0a0a0a);
    border-radius: var(--vio-radius-md, 4px);
    background: transparent;
    color: var(--vio-color-text, #0a0a0a);
    font-family: inherit;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
  }
  .discount-dead-end-remove:disabled { opacity: 0.45; cursor: not-allowed; }
  .discount-dead-end .discount-error {
    margin: 0;
    font-size: 12px;
    color: var(--vio-color-accent, #c14a3b);
  }
`

/** Styles of the pieces above; add to the component's own. */
export const discountStyles = css`
  /* The price before, over what the line costs: two prices side by side
     squeeze the product's name on a phone. */
  .list-price {
    display: block;
    margin-bottom: 1px;
    font-size: 0.9em;
    font-weight: 400;
    color: var(--vio-color-text-tertiary, #999);
    white-space: nowrap;
    text-align: right;
  }
  .list-price s { text-decoration: line-through; }
  .net-price {
    display: block;
    white-space: nowrap;
    text-align: right;
  }
  /* Read out, not shown. */
  .vh {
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
