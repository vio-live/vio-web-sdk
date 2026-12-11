/**
 * <vio-cart> — slide-in cart drawer, reactively bound to `Vio.cart`.
 *
 * Subscribes to CartManager's `change` events on connect; auto-renders
 * the current multi-sponsor state. «Til kassen» dispatches `vio:checkout-open`
 * for the host to open <vio-checkout>; Apple Pay pays the whole cart
 * in-drawer; Vipps pays the sponsor's whole cart with Vipps Express
 * (`vipps-cart-payment="checkout"` opens the checkout instead); the Klarna
 * button dispatches `vio:checkout-open` (express).
 *
 * For the visual demo without `Vio.init`, the CartManager works standalone
 * (state is purely local + localStorage).
 */

import { lineThumbnail } from '../line-thumbnail.js'
import { VioTokens } from '../tokens.js'
import { LitElement, css, html } from 'lit'
import { property, state } from 'lit/decorators.js'
import { ensureVippsButton } from '../../core/checkout/payments/vipps-button.js'
import { beginPaymentRedirect, type PaymentRedirectHandle } from '../payment-redirect.js'
import { resolveVippsCartPayment } from '../vipps-cart-payment.js'
import { Vio } from '../../core/client.js'
import { formatPrice } from '../../core/types.js'
import { shippingPickedAtCheckout } from '../../core/shipping-at-checkout.js'
import { buyerRefOf, type PaymentSuccessResult } from '../../core/analytics/analytics-manager.js'
import type { CartChangeDetail } from '../../core/cart/cart-manager.js'
import type { SponsorCartState } from '../../core/cart/types.js'
import { isMethodEnabled, isEmbeddedMethod, normalizeMethodName } from '../../core/checkout/method-taxonomy.js'
import { paymentMarksStyles, renderPaymentMarks } from '../payment-marks.js'
import { DialogFocus } from '../dialog-focus.js'
import { BottomSheet } from '../bottom-sheet.js'
import { SoftEntrance } from '../soft-entrance.js'
import { resolveSponsorIdentity, sponsorDetail } from '../sponsor-identity.js'
import { highlightsStyles, renderHighlights } from '../highlights.js'
import { trackCtaClicks } from '../cta.js'
import type { CtaInput } from '../../core/analytics/cta.js'
import { lineOrigins } from '../../core/cart/cart-manager.js'
import { cartDiscountTotal, cartNetTotal, isGiftLine, isGiftOnlyCart } from '../../core/cart/discount.js'
import { discountReasonOfError } from '../../core/cart/discount-code.js'
import { lineSaving, lowestPriceTotals, showsLowestPrice, shownSaving, withLowestPrice, type LowestPriceTotals } from '../lowest-price-cart.js'
import {
  discountPartRow,
  discountStyles,
  cartCarriesCode,
  cartCarriesDiscount,
  cartDiscountIsPromotion,
  methodTakesDiscounts,
  promotionHintStyles,
  renderDiscountDeadEnd,
  renderLinePrice,
  renderPromotionChip,
  renderPromotionHint,
  renderPromotionLinePrice,
  renderVippsOnlyNote,
  shippingDiscountView,
  vippsOnlyStyles,
  type OfferedMethod,
} from '../discount.js'
import { cartDiscountParts, mergeDiscountParts, promotionHintsToShow } from '../../core/promotions.js'
import { brandHasPromotions, brandPromotionById, marketRefusalContext } from '../promotion-price.js'
import { onlyVariantId, promotionSuggestionStyles, renderPromotionSuggestions, suggestionsFor } from '../promotion-suggestions.js'
import type { Product } from '../../core/types.js'
import { DISCOUNT_TEXT, discountPaymentText } from '../discount-texts.js'
import { DiscountField, discountFieldStyles } from '../discount-field.js'
import {
  GIFT_ICON,
  codePills,
  discountListEntries,
  discountListStyles,
  discountPills,
  pillKey,
  renderDiscountList,
  renderDiscountPills,
  renderSavingsRow,
  youSaveOf,
  type DiscountPill,
} from '../discount-list.js'
import { promotionHintLead } from '../discount-texts.js'

/** Stripe wordmark, inlined so the published article needs no asset path. */
const STRIPE_LOGO_SRC =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg width="360" height="150" viewBox="0 0 360 150" fill="none" xmlns="http://www.w3.org/2000/svg"><path fill-rule="evenodd" clip-rule="evenodd" d="M360 77.4001C360 51.8001 347.6 31.6001 323.9 31.6001C300.1 31.6001 285.7 51.8001 285.7 77.2001C285.7 107.3 302.7 122.5 327.1 122.5C339 122.5 348 119.8 354.8 116V96.0001C348 99.4001 340.2 101.5 330.3 101.5C320.6 101.5 312 98.1001 310.9 86.3001H359.8C359.8 85.0001 360 79.8001 360 77.4001ZM310.6 67.9001C310.6 56.6001 317.5 51.9001 323.8 51.9001C329.9 51.9001 336.4 56.6001 336.4 67.9001H310.6Z" fill="#533AFD"/><path fill-rule="evenodd" clip-rule="evenodd" d="M247.1 31.6001C237.3 31.6001 231 36.2001 227.5 39.4001L226.2 33.2001H204.2V149.8L229.2 144.5L229.3 116.2C232.9 118.8 238.2 122.5 247 122.5C264.9 122.5 281.2 108.1 281.2 76.4001C281.1 47.4001 264.6 31.6001 247.1 31.6001ZM241.1 100.5C235.2 100.5 231.7 98.4001 229.3 95.8001L229.2 58.7001C231.8 55.8001 235.4 53.8001 241.1 53.8001C250.2 53.8001 256.5 64.0001 256.5 77.1001C256.5 90.5001 250.3 100.5 241.1 100.5Z" fill="#533AFD"/><path fill-rule="evenodd" clip-rule="evenodd" d="M169.8 25.7L194.9 20.3V0L169.8 5.3V25.7Z" fill="#533AFD"/><path d="M194.9 33.3H169.8V120.8H194.9V33.3Z" fill="#533AFD"/><path fill-rule="evenodd" clip-rule="evenodd" d="M142.9 40.7L141.3 33.3H119.7V120.8H144.7V61.5C150.6 53.8 160.6 55.2 163.7 56.3V33.3C160.5 32.1 148.8 29.9 142.9 40.7Z" fill="#533AFD"/><path fill-rule="evenodd" clip-rule="evenodd" d="M92.8999 11.6001L68.4999 16.8001L68.3999 96.9001C68.3999 111.7 79.4999 122.6 94.2999 122.6C102.5 122.6 108.5 121.1 111.8 119.3V99.0001C108.6 100.3 92.7999 104.9 92.7999 90.1001V54.6001H111.8V33.3001H92.7999L92.8999 11.6001Z" fill="#533AFD"/><path fill-rule="evenodd" clip-rule="evenodd" d="M25.3 58.7001C25.3 54.8001 28.5 53.3001 33.8 53.3001C41.4 53.3001 51 55.6001 58.6 59.7001V36.2001C50.3 32.9001 42.1 31.6001 33.8 31.6001C13.5 31.6001 0 42.2001 0 59.9001C0 87.5001 38 83.1001 38 95.0001C38 99.6001 34 101.1 28.4 101.1C20.1 101.1 9.5 97.7001 1.1 93.1001V116.9C10.4 120.9 19.8 122.6 28.4 122.6C49.2 122.6 63.5 112.3 63.5 94.4001C63.4 64.6001 25.3 69.9001 25.3 58.7001Z" fill="#533AFD"/></svg>',
  )

/** A backend shipping rate's price (tax included when given) in `currency`, or null. */
function ratePrice(rate: unknown, currency: string): number | null {
  const price = (rate as { price?: { amount?: number; amount_incl_taxes?: number | null; currency_code?: string } } | null)?.price
  if (!price) return null
  const amount = typeof price.amount_incl_taxes === 'number' ? price.amount_incl_taxes : price.amount
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) return null
  if (price.currency_code && currency && price.currency_code.toUpperCase() !== currency.toUpperCase()) return null
  return amount
}

/**
 * One cart's shipping from its lines (shipping is per supplier, and a
 * sponsor's cart is one supplier): the rate chosen on a line, else the
 * cheapest offered. null when no line says.
 */
function cartShipping(
  items: ReadonlyArray<{ shipping?: unknown; availableShippings?: unknown[] }>,
  currency: string,
): number | null {
  for (const item of items) {
    const chosen = ratePrice(item.shipping, currency)
    if (chosen !== null) return chosen
  }
  for (const item of items) {
    const offered = (item.availableShippings ?? [])
      .map((r) => ratePrice(r, currency))
      .filter((p): p is number => p !== null)
    if (offered.length > 0) return Math.min(...offered)
  }
  return null
}

/**
 * Whether the cart's shipping price is only a «from»: no rate chosen yet and
 * more than one offered (the shopper picks it in Vipps or in the checkout).
 */
function cartShippingIsFrom(items: ReadonlyArray<{ shipping?: unknown; availableShippings?: unknown[] }>, currency: string): boolean {
  if (items.some((item) => ratePrice(item.shipping, currency) !== null)) return false
  return items.some(
    (item) => (item.availableShippings ?? []).filter((r) => ratePrice(r, currency) !== null).length > 1,
  )
}

/**
 * Whether a code's free shipping leaves EVERY delivery the shopper can still
 * pick for this cart at 0 — so its shipping is exactly 0, not a «from».
 *
 * Commerce frees a delivery per option, up to the free shipping's cap: the
 * one the cart has, or, before one is chosen, every option the cap covers
 * (Vipps Express offers those at 0, the dearer ones at their price). The
 * cart is not told the cap: only what the free shipping takes off now — the
 * chosen delivery, or the cheapest option before one is chosen. So it is
 * sure only when every option it is offered (each line's `availableShippings`
 * and its chosen `shipping`) costs at most that: none dearer is left. An
 * option of unknown price, or none listed, is not sure.
 */
function codeFreesEveryOption(
  items: ReadonlyArray<{ shipping?: unknown; availableShippings?: unknown[] }>,
  shippingDiscounts: ReadonlyArray<{ source?: string; amount?: number; currency?: string }> | undefined,
  currency: string,
): boolean {
  const byCode = (shippingDiscounts ?? []).filter(
    (d) => d?.source === 'CODE' && (!d.currency || !currency || d.currency.toUpperCase() === currency.toUpperCase()),
  )
  if (byCode.length === 0) return false
  const off = byCode.reduce((sum, d) => sum + (Number(d.amount) || 0), 0)
  const options = items.flatMap((item) => [...(item.shipping ? [item.shipping] : []), ...(item.availableShippings ?? [])])
  if (options.length === 0) return false
  return options.every((rate) => {
    const price = ratePrice(rate, currency)
    return price !== null && price <= off + 0.005
  })
}

/** The code the carts carry, as their answers say it: its text, `''` for a campaign's, `undefined` without one. */
function codeOnCarts(carts: ReadonlyArray<{ discountCode?: string; discountSource?: string }>): string | undefined {
  for (const cart of carts) {
    if (cart.discountCode) return cart.discountCode
    if (cart.discountSource === 'CAMPAIGN') return ''
  }
  return undefined
}

/**
 * What comes softly into a cart that is already open (../soft-entrance.ts).
 * Rows open to their height and fade in: a line and the gift a code gives,
 * what a promotion still asks for, «Dine rabatter», a discount, saving or
 * shipping row, a notice, the brand's promises. Marks only fade in: a pill
 * beside the others, a line's new price, the buttons to pay (they take the
 * place of the grey box that waited for them).
 */
const CART_ENTERING_ROWS = [
  '.item',
  '.item-note',
  '.promo-hint',
  '.promo-suggestion',
  '.discount-list',
  '.discount-entry',
  '.discount-error',
  '.discount-pill-error',
  '.discount-row',
  '.savings-row',
  '.shipping-row',
  '.shipping-hint',
  '.total-row',
  '.cart-notice',
  '.vipps-only-note',
  '.discount-dead-end',
  '.highlights',
  '.payment-marks',
].join(', ')
const CART_ENTERING_MARKS = [
  '.discount-pill',
  '.promo-chip',
  '.list-price',
  '.net-price',
  '.promo-net-price',
  '.checkout-btn',
  '.applepay-btn',
  '.stripe-btn',
  '.klarna-btn',
  '.vipps-btn',
  '.vipps-btn-official',
].join(', ')

export class VioCart extends LitElement {
  /** Drawer visibility. Reflects to attribute for `:host([open])`. */
  @property({ type: Boolean, reflect: true }) open = false
  @property({ type: String }) heading = 'Handlekurv'
  @property({ type: String, attribute: 'empty-label' }) emptyLabel = 'Handlekurven er tom'
  @property({ type: String, attribute: 'subtotal-label' }) subtotalLabel = 'Sum'
  /**
   * What the Vipps button does: `express` (default) — Vipps Express for the
   * sponsor's whole cart, straight to the app — or `checkout` — our checkout
   * with Vipps preselected (`vio:checkout-open`, as in 0.31–0.34). Unset =
   * the theme's `vippsCartPayment` (`--vio-vipps-cart-payment`).
   */
  @property({ type: String, attribute: 'vipps-cart-payment' }) vippsCartPayment = ''

  @state() private carts: Map<number, SponsorCartState> = new Map()
  @state() private itemCount = 0
  /** True when Apple Pay is usable (Safari + device + Stripe configured). */
  @state() private applePayAvailable = false
  /** Payment method names enabled for the sponsor (backend-configured).
   * null = not loaded yet → all buttons render; [] = none enabled. */
  @state() private availableMethods: string[] | null = null
  /** The same methods with their config — whether each takes a discount code (`discounts`). */
  @state() private offeredMethodInfo: OfferedMethod[] | null = null
  /** The «Fjern» of the discount none of the ways to pay takes: in flight, or the last one failed. */
  @state() private discountRemoval: 'removing' | 'failed' | null = null
  /** The × of a pill of «Dine rabatter» in flight (`pillKey`), one at a time. */
  @state() private pillRemoving: string | null = null
  /** The last pill's × could not take its code off. */
  @state() private pillRemoveFailed = false
  /** Asking for the brand's methods: a neutral placeholder instead of every method's button (see methodEnabled). */
  @state() private methodsLoading = false
  /**
   * The design's own values where the page keeps the SDK's token — set on
   * the drawer as cart variables: the greys of the brand over the lines and
   * of the struck prices (`--vio-color-text-tertiary`), the grey of «Sum»,
   * «Rabatt», «Frakt», «Dine rabatter» and a gift's note
   * (`--vio-color-text-secondary`), the brand's letter-spacing
   * (`--vio-tracking-label`) and the quantity buttons' border
   * (`--vio-color-border`). A token the page themed (`applyVioTheme`, its own
   * CSS) gets nothing set over it, so the page's value shows. Read when the
   * drawer opens.
   */
  @state() private designDefaults = ''
  @state() private vippsOfficial = false
  /** A Vipps payment is being started from here: one at a time. */
  private vippsStarting = false
  /**
   * Why Vipps would not start the payment, when it is about the cart's
   * discount code (a gift with two units, a code that ended…): said here, on
   * the cart it is about, instead of opening the checkout.
   */
  @state() private paymentNotice: string | null = null
  /** Whether the method lookup has been attempted — see boundOnCartChange. */
  private paymentMethodsAttempted = false
  /** Set after an Apple Pay express purchase — switches the drawer to the
   * confirmation screen (so the rest of the cart/checkout is not shown). */
  @state() private confirmedOrder: {
    items: Array<{
      brand?: string
      name: string
      quantity: number
      unitPrice: number
      compareAtPrice?: number
      currency: string
    }>
    total: number
    currency: string
  } | null = null

  /** Pre-resolved Apple Pay handle; `show()` fires the sheet synchronously. */
  private applePayHandle: { available: boolean; show: () => Promise<unknown> } | null = null
  /** Cart total Apple Pay was last prepared for (avoids redundant prep). */
  private preparedTotal = -1
  /** In-flight guard for loadAvailablePaymentMethods. */
  private loadingPaymentMethods = false
  /** Keyboard and focus while open: Escape closes, Tab stays inside, focus returns to the opener. */
  private readonly dialogFocus = new DialogFocus({
    host: this,
    container: () => this.renderRoot.querySelector<HTMLElement>('.drawer'),
    close: () => this.close(),
  })
  /** Phones: the page behind is locked, and the sheet closes by pulling the bar or the header down. */
  private readonly bottomSheet = new BottomSheet({
    host: this,
    sheet: () => this.renderRoot.querySelector<HTMLElement>('.drawer'),
    backdrop: () => this.renderRoot.querySelector<HTMLElement>('.backdrop'),
    dragZones: '.handle, .header',
    scroller: () => this.renderRoot.querySelector<HTMLElement>('.body'),
    close: () => this.close(),
  })
  /**
   * What comes into the open cart comes in softly (Angelo, 2026-12-11: «que
   * entre con un fade in, porque ahora como que salta»): a line — the gift a
   * code gives —, «Dine rabatter», a discount or shipping row, a notice open
   * to their height and fade in; a pill beside the others, a line's new
   * price and the buttons to pay only fade in (../soft-entrance.ts).
   */
  private readonly entrance = new SoftEntrance({
    root: () => this.renderRoot,
    rows: CART_ENTERING_ROWS,
    marks: CART_ENTERING_MARKS,
  })

  /**
   * The «Rabattkode» field (wherever discount codes are on for the page —
   * `discountFieldEnabled`): one for the drawer, about every cart in it, over
   * the totals and the buttons that pay, because a code is validated before
   * paying. The drawer is drawn again on every cart change, and the field
   * with it.
   */
  private readonly discountField = new DiscountField({
    host: this,
    sponsorIds: () => [...this.carts.values()].filter((c) => c.items.length > 0).map((c) => c.sponsorId),
    followsCart: true,
    appliedInList: true,
  })

  private boundOnCartChange = (e: Event): void => {
    const detail = (e as CustomEvent<CartChangeDetail>).detail
    this.carts = detail.cartsBySponsor
    this.itemCount = detail.itemCount
    // Cart changes fire often, so ask ONCE. The condition is "not attempted",
    // not "availableMethods is null": null also means "asked and failed", and
    // retrying on every cart mutation turns one bad response into a refetch
    // per click for the rest of the session.
    if (!this.paymentMethodsAttempted) {
      this.paymentMethodsAttempted = true
      void this.loadAvailablePaymentMethods()
    }
  }

  static override styles = [
    css`
    :host { display: contents; }

    .backdrop {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.4);
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.25s ease;
      z-index: 998;
    }
    :host([open]) .backdrop { opacity: 1; pointer-events: auto; }

    .drawer {
      position: fixed;
      top: 0;
      right: 0;
      bottom: 0;
      width: min(var(--vio-cart-width, 440px), 100%);
      background: var(--vio-color-surface, #fff);
      transform: translateX(100%);
      transition: transform 0.3s cubic-bezier(0.32, 0.72, 0, 1);
      display: flex;
      flex-direction: column;
      font-family: var(--vio-font-sans, -apple-system, sans-serif);
      color: var(--vio-color-text, #0a0a0a);
      z-index: 999;
      box-shadow: -8px 0 24px rgba(0, 0, 0, 0.06);
    }
    :host([open]) .drawer { transform: translateX(0); }
    /* Focus lands on the drawer itself only as a fallback — no ring for it. */
    .drawer:focus { outline: none; }

    .handle { display: none; }

    /* Mobile: bottom sheet (slide up, rounded top, drag handle). It starts
       78 px from the top, as the design has it; on a short screen (a phone on
       its side) 12% of the height, so the lines keep their room. */
    @media (max-width: 600px) {
      .drawer {
        top: min(78px, 12vh);
        right: 0;
        left: 0;
        bottom: 0;
        width: 100%;
        border-radius: var(--vio-radius-xl, 16px) var(--vio-radius-xl, 16px) 0 0;
        transform: translateY(100%);
        box-shadow: 0 -8px 24px rgba(0, 0, 0, 0.08);
        overscroll-behavior: contain;
      }
      :host([open]) .drawer { transform: translateY(0); }
      /* Pulled down to close (bottom-sheet.ts): the browser must not take the gesture for a scroll. */
      .handle, .header { touch-action: none; }
      .handle {
        display: flex;
        justify-content: center;
        padding: 9px 0 0;
      }
      .handle::before {
        content: '';
        width: 36px;
        height: 4px;
        background: var(--vio-color-border, #e5e5e5);
        border-radius: var(--vio-radius-sm, 2px);
      }
    }

    /* 60 px, under the handle on a phone; the close button a 44 px target. */
    .header {
      box-sizing: border-box;
      min-height: 60px;
      padding: 4px 10px 4px var(--vio-space-lg, 24px);
      border-bottom: 1px solid var(--vio-color-border, #e5e5e5);
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .heading {
      font-family: var(--vio-font-serif, Georgia, serif);
      font-size: 22px;
      font-weight: 400;
      margin: 0;
    }
    .close {
      flex: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 44px;
      height: 44px;
      background: none;
      border: none;
      cursor: pointer;
      font-size: 28px;
      line-height: 1;
      padding: 0;
      color: var(--vio-color-text, #0a0a0a);
      font-family: inherit;
    }
    .close:hover { color: var(--vio-color-text-secondary, #666); }

    .body {
      flex: 1;
      overflow-y: auto;
    }

    /* No room under the last line: its own padding is the space to the next brand or to the summary. */
    .sponsor-group {
      padding: var(--vio-space-md, 16px) var(--vio-space-lg, 24px) 0;
      border-bottom: 1px solid var(--vio-color-border, #e5e5e5);
    }
    .sponsor-group:last-child { border-bottom: none; }
    .sponsor-label {
      font-size: 10px;
      text-transform: uppercase;
      letter-spacing: var(--vio-cart-brand-tracking, var(--vio-tracking-label, 0.14em));
      color: var(--vio-cart-brand-color, var(--vio-color-text-tertiary, #5f5f5f));
      font-weight: 600;
      line-height: 1.2;
      /* 6 px under it, then the line's 12: 18 px to the first line. */
      margin: 0 0 6px;
    }

    .item {
      display: grid;
      grid-template-columns: 72px 1fr;
      gap: var(--vio-space-md, 16px);
      padding: 12px 0;
      border-bottom: 1px solid var(--vio-color-border, #e5e5e5);
    }
    .item:last-child { border-bottom: none; }
    .item-image {
      aspect-ratio: 1;
      background: var(--vio-color-surface-muted, #f2f2f2);
      overflow: hidden;
    }
    .item-image img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .item-brand {
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: var(--vio-tracking-label, 0.1em);
      color: var(--vio-color-text-secondary, #666);
      font-weight: 500;
    }
    .item-name {
      font-size: 13px;
      margin: 4px 0;
      font-weight: 400;
      line-height: 1.3;
    }
    .item-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-top: var(--vio-space-sm, 8px);
    }
    .item-qty {
      display: flex;
      align-items: center;
      gap: 6px;
      color: var(--vio-color-text-secondary, #666);
      font-size: 12px;
    }
    .qty-btn {
      width: 28px;
      height: 28px;
      border: 1px solid var(--vio-cart-qty-border, var(--vio-color-border, #d6d6d6));
      background: #fff;
      border-radius: var(--vio-radius-sm, 2px);
      cursor: pointer;
      font-size: 12px;
      color: var(--vio-color-text, #0a0a0a);
      line-height: 1;
      padding: 0;
      font-family: inherit;
    }
    .qty-btn:hover { border-color: var(--vio-color-text, #0a0a0a); }
    .item-price { font-size: 14px; font-weight: 700; }
    /* The price before, struck through, on a line and in «Frakt»: the design's
       grey unless the page themed its tertiary colour (designDefaults). */
    .item .list-price { color: var(--vio-cart-before-color, var(--vio-color-text-tertiary, #6b6b6b)); }
    .shipping-row .shipping-before { color: var(--vio-cart-before-color, var(--vio-color-text-tertiary, #6b6b6b)); }
    /* A line the code gives away: «GAVE» over its name, what it is under it, no steppers. */
    .gift-badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 3px 7px;
      border-radius: var(--vio-radius-sm, 2px);
      background: var(--vio-gift-badge-bg, #8f7318);
      color: var(--vio-gift-badge-color, #fff);
      font-size: 9px;
      font-weight: 700;
      letter-spacing: 0.12em;
      line-height: 1;
    }
    .gift-badge svg { width: 10px; height: 10px; }
    /* Photo, what it is, and its price in a column of its own on the right,
       in the middle of the line's height. The name wraps as it needs. */
    .item.is-gift {
      grid-template-columns: 72px 1fr auto;
      padding: 12px 0 16px;
    }
    .gift-text {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      min-width: 0;
    }
    .item.is-gift .item-name { font-size: 13px; line-height: 1.35; margin: 5px 0 8px; }
    .gift-meta { font-size: 11px; line-height: 1.3; color: var(--vio-cart-label-color, var(--vio-color-text-secondary, #5f5f5f)); }
    .gift-price {
      align-self: center;
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 4px;
      line-height: 1.2;
    }
    .item.is-gift .list-price { font-size: 11px; font-weight: 400; }
    .item.is-gift .net-price { font-size: 14px; font-weight: 700; color: var(--vio-saving-color, #2f6b2f); }
    .gift-fix { display: flex; align-items: center; gap: 6px; margin-top: 6px; }

    .empty {
      padding: 80px var(--vio-space-lg, 24px);
      text-align: center;
      color: var(--vio-color-text-secondary, #666);
      font-size: 14px;
    }

    /* Always present: the express buttons below are shortcuts, not the only
       way out of the cart. Without this a channel offering only an embedded
       checkout (Kustom, Qliro, Walley) had no button at all. */
    .checkout-btn {
      width: 100%;
      padding: 14px;
      margin-bottom: var(--vio-space-sm, 8px);
      background: var(--vio-color-text, #0a0a0a);
      color: var(--vio-color-text-on-primary, #fff);
      border: none;
      border-radius: var(--vio-radius-md, 4px);
      font-family: var(--vio-font-sans, inherit);
      font-size: var(--vio-size-sm, 14px);
      font-weight: 600;
      cursor: pointer;
    }
    .checkout-btn:hover { opacity: 0.9; }
    .checkout-btn:disabled { opacity: 0.5; cursor: not-allowed; }
    /* Where the express buttons go while the brand's methods load. */
    .methods-pending {
      height: 48px;
      margin-bottom: 10px;
      border-radius: var(--vio-radius-lg, 8px);
      background: var(--vio-color-surface-muted, #f1f1f1);
    }
    /* What the cart comes to — discounts, «Delsum», «Frakt», «Totalt» — and the
       brand's promises sit right under the lines and scroll with them; only the
       ways to pay stay fixed at the bottom, so the last thing in the sheet is
       the payment button (Angelo, 2026-12-04: with everything in the fixed
       footer the lines got a sliver of the sheet on a phone). */
    .summary {
      padding: 16px var(--vio-space-lg, 24px) 20px;
    }
    .summary .discount-list.is-pills .discount-list-heading {
      color: var(--vio-cart-label-color, var(--vio-color-text-secondary, #5f5f5f));
    }
    .footer {
      flex-shrink: 0;
      padding: var(--vio-space-md, 16px) var(--vio-space-lg, 24px);
      border-top: 1px solid var(--vio-color-border, #e5e5e5);
      background: var(--vio-color-surface, #fff);
    }
    .subtotal-row {
      display: flex;
      justify-content: space-between;
      margin-bottom: var(--vio-space-md, 16px);
      font-size: 13px;
    }
    /* «Sum», «Rabatt», «Frakt»: 13 px in the design's grey (designDefaults); «Sum»'s amount 14 px. */
    .subtotal-label { color: var(--vio-cart-label-color, var(--vio-color-text-secondary, #5f5f5f)); }
    .shipping-row,
    .total-row {
      display: flex;
      justify-content: space-between;
      margin: calc(var(--vio-space-md, 16px) * -0.5) 0 var(--vio-space-md, 16px);
      font-size: 13px;
    }
    /* «Totalt»: under a line, bigger than the rows over it. */
    .total-row {
      align-items: baseline;
      margin-top: 14px;
      padding-top: 12px;
      border-top: 1px solid var(--vio-cart-total-border, #ececec);
    }
    .total-label { font-size: 15px; font-weight: 600; }
    .total-value { font-size: 17px; font-weight: 700; }
    /* Where the shipping method is chosen: in Vipps, or in the checkout. */
    .shipping-hint {
      margin: calc(var(--vio-space-md, 16px) * -0.5) 0 var(--vio-space-md, 16px);
      font-size: 12px;
      color: var(--vio-color-text-secondary, #666);
    }
    .subtotal-value { font-weight: 700; font-size: 14px; }
    /* What the discount code takes off, between «Sum» and «Frakt». */
    .discount-row {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      margin: calc(var(--vio-space-md, 16px) * -0.5) 0 var(--vio-space-md, 16px);
      font-size: 13px;
    }
    .discount-row .subtotal-label { overflow-wrap: anywhere; }
    /* Under a gift line with more than its one unit, and over the buttons when the cart cannot be paid for. */
    .item-note,
    .cart-notice {
      margin: 6px 0 0;
      font-size: 12px;
      line-height: 1.35;
      color: var(--vio-color-text-secondary, #666);
    }
    .cart-notice { margin: 0 0 var(--vio-space-md, 16px); font-size: 13px; color: var(--vio-color-text, #0a0a0a); }
    .qty-btn:disabled { opacity: 0.35; cursor: not-allowed; }
    .qty-btn:disabled:hover { border-color: var(--vio-cart-qty-border, var(--vio-color-border, #d6d6d6)); }

    /* Apple Pay express — pay the whole cart directly. */
    .applepay-btn {
      width: 100%;
      padding: 15px;
      margin-bottom: 10px;
      background: #000;
      color: #fff;
      border: none;
      border-radius: var(--vio-radius-lg, 8px);
      font-size: 19px;
      font-weight: 500;
      line-height: 1;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      transition: opacity 0.15s;
    }
    .applepay-btn:hover { opacity: 0.86; }
    .applepay-btn .ap-logo { width: 20px; height: 20px; }
    /* Klarna express — pink brand button, same express row as Apple Pay. */
    .klarna-btn {
      width: 100%;
      padding: 15px;
      margin-bottom: 10px;
      background: #ffb3c7;
      color: #0a0a0a;
      border: none;
      border-radius: var(--vio-radius-lg, 8px);
      font-size: 16px;
      font-weight: 600;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      font-family: var(--vio-font-sans, -apple-system, sans-serif);
      transition: background 0.15s;
    }
    .klarna-btn:hover { background: #ffa1ba; }
    .klarna-btn .klarna-logo { height: 15px; width: auto; display: inline-block; }
    /* Vipps — brand orange button, same express row. */
    .vipps-btn {
      width: 100%;
      padding: 15px;
      margin-bottom: 10px;
      background: #ff5b24;
      color: #fff;
      border: none;
      border-radius: var(--vio-radius-lg, 8px);
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: var(--vio-font-sans, -apple-system, sans-serif);
      transition: background 0.15s;
    }
    .vipps-btn:hover { background: #ec4f1c; }
    .vipps-btn-official { display: block; width: 100%; margin-bottom: 10px; cursor: pointer; }
    .vipps-btn .vipps-logo {
      font-size: 20px;
      font-weight: 800;
      letter-spacing: -0.02em;
      line-height: 1;
    }
    /* Stripe — brand blurple button, same express row. */
    .stripe-btn {
      width: 100%;
      padding: 15px;
      margin-bottom: 10px;
      background: #635bff;
      color: #fff;
      border: none;
      border-radius: var(--vio-radius-lg, 8px);
      font-size: 16px;
      font-weight: 600;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      font-family: var(--vio-font-sans, -apple-system, sans-serif);
      transition: background 0.15s;
    }
    .stripe-btn:hover { background: #5248ff; }
    .stripe-btn .stripe-logo { height: 20px; width: auto; display: inline-block; filter: brightness(0) invert(1); }

    /* In-drawer confirmation after Apple Pay (nothing else is shown). */
    .confirm {
      padding: 56px var(--vio-space-lg, 24px) 40px;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
    }
    .confirm-check {
      width: 64px;
      height: 64px;
      border-radius: 50%;
      background: #0a8a3f;
      color: #fff;
      font-size: 34px;
      display: flex;
      align-items: center;
      justify-content: center;
      margin-bottom: 20px;
    }
    .confirm h3 {
      font-family: var(--vio-font-serif, Georgia, serif);
      font-size: 24px;
      font-weight: 400;
      margin: 0 0 8px;
    }
    .confirm p {
      color: var(--vio-color-text-secondary, #666);
      font-size: 14px;
      margin: 0 0 24px;
    }
    .confirm-summary {
      width: 100%;
      border-top: 1px solid var(--vio-color-border, #e5e5e5);
      padding-top: 16px;
      margin-bottom: 28px;
      text-align: left;
    }
    .order-row {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      font-size: 14px;
      margin-bottom: 10px;
      color: var(--vio-color-text, #0a0a0a);
    }
    .order-row.total {
      border-top: 1px solid var(--vio-color-border, #e5e5e5);
      padding-top: 12px;
      margin-top: 4px;
      font-weight: 700;
    }
    .confirm-close {
      width: 100%;
      padding: 16px;
      background: var(--vio-color-text, #0a0a0a);
      color: #fff;
      border: none;
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: var(--vio-tracking-label, 0.1em);
      cursor: pointer;
      font-weight: 600;
      font-family: var(--vio-font-sans, -apple-system, sans-serif);
    }
    .confirm-close:hover { background: #222; }
  `,
    highlightsStyles('cart'),
    discountStyles,
    promotionHintStyles,
    promotionSuggestionStyles,
    discountFieldStyles,
    discountListStyles,
    paymentMarksStyles,
    vippsOnlyStyles,
  ]

  override connectedCallback(): void {
    super.connectedCallback()
    void this.loadVippsButton()
    // Seed initial state from manager.
    this.carts = Vio.cart.getAllCarts()
    this.itemCount = Vio.cart.itemCount
    Vio.cart.addEventListener('change', this.boundOnCartChange)
    void this.loadAvailablePaymentMethods()
    this.stopCtaClicks?.()
    this.stopCtaClicks = trackCtaClicks(this, 'cart', this.ctaContext)
  }

  override disconnectedCallback(): void {
    this.stopCtaClicks?.()
    this.stopCtaClicks = null
    Vio.cart.removeEventListener('change', this.boundOnCartChange)
    this.bottomSheet.disconnect()
    this.entrance.disconnect()
    super.disconnectedCallback()
  }

  close(): void { this.open = false }

  /** Stops reporting the taps on the buttons (`vio:cta-click`). */
  private stopCtaClicks: (() => void) | null = null

  /**
   * What a tap on a button of the cart says (`vio:cta-click`): a line's
   * buttons name its product, variant and sponsor, and where its most recent
   * units came from (campaign, slot, article); the footer's buttons name the
   * sponsor they pay (Vipps: the one it pays; the others: the first).
   */
  private ctaContext = (_cta: string, button: Element | null): Partial<CtaInput> => {
    const lineId = button?.getAttribute('data-vio-cta-line')
    if (lineId) {
      for (const cart of this.carts.values()) {
        const item = cart.items.find((i) => i.id === lineId)
        if (!item) continue
        const origin = [...lineOrigins(item)].reverse().find((o) => o.campaignId !== undefined || o.slot || o.contentId)
        return {
          productId: item.productId,
          productVariantId: item.variantId,
          sponsorId: item.sponsorId,
          campaignId: origin?.campaignId,
          slot: origin?.slot,
          contentId: origin?.contentId,
        }
      }
      return {}
    }
    const sponsorId = _cta === 'vipps' ? this.vippsSponsorId() : [...this.carts.keys()][0]
    return { sponsorId }
  }
  show(): void {
    // `vio:open-cart` es un COMANDO ("abrí el carrito") y varios hosts lo
    // escuchan para llamar a este show() — Vev entre ellos. Si show()
    // reemitiera el mismo evento siempre, se arma un lazo: comando → show →
    // comando → … Cada vuelta disparaba un `view_cart` (24.172 en 12
    // sesiones el 2026-09-07 en staging, ~2.000 por sesión).
    //
    // Notificar solo en la TRANSICIÓN cerrado→abierto rompe el lazo: la
    // segunda vuelta encuentra `open` en true y no reemite.
    const wasClosed = !this.open
    this.open = true
    if (wasClosed) {
      // Hook de analytics/host — `view_cart` en cualquier host, no solo Vev.
      this.dispatchEvent(
        new CustomEvent('vio:open-cart', { bubbles: true, composed: true }),
      )
    }
    void this.loadAvailablePaymentMethods()
  }

  /** Which payment buttons to render — backend-configured per sponsor.
   * Falls back to showing everything if the query fails or none is set. */
  private async loadAvailablePaymentMethods(): Promise<void> {
    if (this.loadingPaymentMethods) return
    this.loadingPaymentMethods = true
    const firstSponsorId =
      [...this.carts.keys()][0] ??
      (globalThis as { __VIO_SPONSOR_ID__?: number }).__VIO_SPONSOR_ID__
    if (firstSponsorId === undefined) {
      this.loadingPaymentMethods = false
      return
    }
    this.methodsLoading = true
    try {
      const methods = (await Vio.checkout.getAvailablePaymentMethods(firstSponsorId)) as
        | Array<{ name: string } & OfferedMethod>
        | unknown
      if (Array.isArray(methods)) {
        this.availableMethods = methods.map((m) => m.name)
        this.offeredMethodInfo = methods
      } else {
        this.availableMethods = null
        this.offeredMethodInfo = null
      }
    } catch (err) {
      if (typeof console !== 'undefined') {
        console.warn('[VioCart] Failed to load payment methods:', err)
      }
      // Unknown (not "none") — render everything rather than nothing.
      this.availableMethods = null
      this.offeredMethodInfo = null
    } finally {
      this.loadingPaymentMethods = false
      this.methodsLoading = false
    }
  }

  override willUpdate(changed: Map<string, unknown>): void {
    super.willUpdate?.(changed)
    if (changed.has('open') && this.open) this.designDefaults = this.readDesignDefaults()
  }

  /** `designDefaults`: each design value whose token the page did not theme. */
  private readDesignDefaults(): string {
    let style: CSSStyleDeclaration
    try {
      style = getComputedStyle(this)
    } catch {
      return ''
    }
    const kept = (token: string, sdkDefault: string) => {
      const value = style.getPropertyValue(token).trim().toLowerCase()
      return value === '' || value === sdkDefault.toLowerCase()
    }
    const set: string[] = []
    if (kept('--vio-color-text-tertiary', VioTokens.color.text.tertiary)) {
      set.push('--vio-cart-brand-color: #5f5f5f', '--vio-cart-before-color: #6b6b6b')
    }
    if (kept('--vio-color-text-secondary', VioTokens.color.text.secondary)) set.push('--vio-cart-label-color: #5f5f5f')
    if (kept('--vio-tracking-label', VioTokens.tracking.label)) set.push('--vio-cart-brand-tracking: 0.14em')
    if (kept('--vio-color-border', VioTokens.color.border.subtle)) set.push('--vio-cart-qty-border: #d6d6d6')
    return set.join('; ')
  }

  /** The methods are on their way and none is known yet. */
  private get methodsPending(): boolean {
    return this.methodsLoading && this.availableMethods === null
  }

  /**
   * Backend names arrive as e.g. "Apple Pay" — compare letters only. While
   * the list loads, no method's button is drawn: «unknown = all» painted
   * Stripe and Klarna for a Vipps-only brand until it came.
   */
  private methodEnabled(...names: string[]): boolean {
    if (this.methodsPending) return false
    return isMethodEnabled(this.availableMethods, ...names)
  }

  override updated(changed: Map<string, unknown>): void {
    if (changed.has('open')) {
      this.dialogFocus.update(this.open)
      this.bottomSheet.update(this.open)
    }
    this.entrance.update(this.open)
    // Fresh open → drop any previous confirmation, force an Apple Pay re-prep.
    if (changed.has('open') && this.open) {
      this.confirmedOrder = null
      this.paymentNotice = null
      this.preparedTotal = -1
      // The lines on screen are the server's: a line another tab added, a
      // cart another tab paid. Asked on every opening — the `change` it
      // emits redraws the lines (CartManager.refreshFromServer).
      for (const cart of this.carts.values()) {
        if (cart.cartId) void Vio.cart.refreshFromServer(cart.sponsorId)
      }
    }
    // (Re)prepare Apple Pay whenever the open cart's total changes.
    if (this.open && this.itemCount > 0) {
      const total = this.totalAcrossSponsors
      if (total !== this.preparedTotal) {
        this.preparedTotal = total
        void this.refreshApplePay(total)
      }
    }
  }

  /** Pre-resolve the Apple Pay sheet for the current cart total. */
  private async refreshApplePay(total: number): Promise<void> {
    if (total <= 0) {
      this.applePayHandle = null
      this.applePayAvailable = false
      return
    }
    try {
      const handle = await Vio.checkout.prepareApplePayExpress(total, this.primaryCurrency)
      // A newer prep may have superseded this one while awaiting.
      if (this.preparedTotal !== total) return
      this.applePayHandle = handle
      this.applePayAvailable = handle.available
    } catch {
      this.applePayHandle = null
      this.applePayAvailable = false
    }
  }

  /** Apple Pay express — pay the whole cart, then show the confirmation. */
  private onApplePay(): void {
    const handle = this.applePayHandle
    if (!handle || !handle.available || !this.payable) return
    // A discount code on the cart: only the methods that take discounts charge what Commerce works out.
    if (this.discountOff('apple-pay')) return
    // Snapshot items + total BEFORE clearing the cart (confirmation needs them).
    const snapshot = this.buildConfirmation()
    // Who the order is with, while the cart still names it — only when one
    // sponsor's cart is paid (the event carries no sponsorId otherwise).
    const sponsorIds = [...this.carts.keys()]
    const sponsor = sponsorIds.length === 1 ? sponsorDetail(sponsorIds[0]) : {}
    // Fire the sheet synchronously inside the tap (Apple gesture rule); handle
    // the result asynchronously.
    void handle.show().then((result) => {
      if (!result) return // user cancelled / failed — keep the cart as-is
      this.confirmedOrder = snapshot
      for (const sponsorId of [...this.carts.keys()]) {
        Vio.cart.clearSponsorCart(sponsorId)
      }
      // The buyer reference came with the backend's confirmation
      // (`result.confirmation.buyerRef`); hoisted so the host reads one key.
      const buyerRef = buyerRefOf({ result: result as unknown as PaymentSuccessResult })
      this.dispatchEvent(
        new CustomEvent('vio:payment-success', {
          bubbles: true,
          composed: true,
          detail: { method: 'apple-pay', result, ...(buyerRef ? { buyerRef } : {}), ...sponsor },
        }),
      )
    })
  }

  private buildConfirmation(): NonNullable<VioCart['confirmedOrder']> {
    const items: NonNullable<VioCart['confirmedOrder']>['items'] = []
    for (const cart of this.carts.values()) {
      for (const it of cart.items) {
        items.push({
          brand: it.brand,
          name: it.name,
          quantity: it.quantity,
          unitPrice: it.unitPrice,
          ...(it.compareAtPrice !== undefined ? { compareAtPrice: it.compareAtPrice } : {}),
          currency: it.currency,
        })
      }
    }
    return { items, total: this.totalAcrossSponsors, currency: this.primaryCurrency }
  }

  private closeConfirmation(): void {
    this.confirmedOrder = null
    this.close()
  }

  /** Klarna express — opens the side-drawer Klarna checkout for the whole cart,
   * skipping the address form (leveringsadresse) and method picker
   * (betalingsmetode). The host's checkout-open handler closes this cart and
   * opens <vio-checkout> in express mode with Klarna preselected. */
  private onKlarnaExpress(): void {
    if (!this.payable || this.discountOff('klarna')) return
    const firstSponsorId = [...this.carts.keys()][0]
    if (firstSponsorId === undefined) return
    this.dispatchEvent(
      new CustomEvent('vio:checkout-open', {
        bubbles: true,
        composed: true,
        detail: { sponsorId: firstSponsorId, paymentMethod: 'klarna', express: true, ...sponsorDetail(firstSponsorId) },
      }),
    )
  }

  /**
   * Open the checkout without preselecting a method.
   *
   * The footer used to be express-only — Apple Pay, Stripe, Klarna, Vipps —
   * so a channel offering just an embedded checkout (Kustom, Qliro, Walley)
   * had NO button at all and the cart was a dead end. Even with an express
   * method present the others were unreachable from here.
   */
  private onCheckout(): void {
    if (!this.payable) return
    this.paymentNotice = null
    const firstSponsorId = [...this.carts.keys()][0]
    if (firstSponsorId === undefined) return
    this.dispatchEvent(
      new CustomEvent('vio:checkout-open', {
        bubbles: true,
        composed: true,
        detail: { sponsorId: firstSponsorId, express: false, ...sponsorDetail(firstSponsorId) },
      }),
    )
  }

  /**
   * Vipps from the cart (2026-10-29: «el botón negro va con el nuestro y el
   * botón de Vipps paga el carrito entero»): Vipps Express for the sponsor's
   * WHOLE cart — the same Express as the detail's «Kjøp nå med Vipps»: the
   * hand-over overlay, `vio:payment-redirect-*` with source `'cart'`, the
   * return and its confirmation. «Til kassen» is the way into our checkout.
   * When the brand has Express off, or this cart cannot have it (several
   * suppliers, no rate), the checkout opens with Vipps preselected.
   *
   * `vipps-cart-payment="checkout"` keeps the 0.31–0.34 behaviour: the
   * checkout opens with Vipps preselected, the standard payment.
   */
  private onVipps(): void {
    if (!this.payable) return
    this.paymentNotice = null
    if (resolveVippsCartPayment(this, this.vippsCartPayment) === 'checkout') {
      const firstSponsorId = [...this.carts.keys()][0]
      if (firstSponsorId === undefined) return
      this.openCheckoutWithVipps(firstSponsorId)
      return
    }
    if (this.vippsStarting) return
    const sponsorId = this.vippsSponsorId()
    if (sponsorId === undefined) return
    this.vippsStarting = true
    // «Legger til gave …» while the SDK readies the page code's gift, when one
    // is still to be added (the cart usually shows it already).
    const redirect = beginPaymentRedirect(
      { method: 'vipps', sponsorId, source: 'cart' },
      { status: Vio.cart.discountGiftExpected(sponsorId) ? DISCOUNT_TEXT.preparingGift : undefined },
    )
    void this.startVippsExpressOrCheckout(sponsorId, redirect).finally(() => {
      this.vippsStarting = false
    })
  }

  /**
   * The one sponsor whose cart the Vipps button pays: the first with
   * something to pay for. Express is built on THAT sponsor's backend cart
   * only — another sponsor's lines are never in it.
   */
  private vippsSponsorId(): number | undefined {
    for (const cart of this.carts.values()) {
      // What its lines cost, a discount code counted: a cart of a gift alone is nothing to pay for.
      if (cart.items.length > 0 && cartNetTotal(cart.items) > 0) return cart.sponsorId
    }
    return undefined
  }

  private async startVippsExpressOrCheckout(sponsorId: number, redirect: PaymentRedirectHandle): Promise<void> {
    let fallback = true
    try {
      // A +/− a moment ago may still be syncing: Vipps must get the cart it produced.
      await Vio.cart.waitForCartMutations(sponsorId)
      // The seller may have switched Express off on its Vipps row: then the
      // button is an ordinary way into the checkout, with Vipps preselected.
      if (!(await Vio.checkout.getVippsExpressEnabled(sponsorId))) {
        redirect.abort('express-off')
      } else {
        const res = await Vio.checkout.startVippsExpress(sponsorId)
        // A redirect is on its way; anything else opens the checkout.
        fallback = !res?.payment_url
        if (fallback) redirect.abort('not-started')
      }
    } catch (err) {
      if (typeof console !== 'undefined') {
        console.warn('[VioCart] Vipps Express not started:', err)
      }
      redirect.fail(err instanceof Error ? err.message : String(err))
      // Refused because of the cart's discount code: the reason is said here,
      // where the cart can be put right (it is being read again from the
      // server) — the checkout would only refuse the same payment.
      const reason = discountReasonOfError(err)
      if (reason) {
        // The payment refused was Vipps' own: «betal med Vipps» is not the way out.
        const cart = this.carts.get(sponsorId)
        this.paymentNotice = discountPaymentText(reason, {
          promotion: cartDiscountIsPromotion(cart, brandHasPromotions(cart)),
          vippsOnly: false,
          ...marketRefusalContext(cart),
        })
        return
      }
    }
    if (!fallback) return
    this.openCheckoutWithVipps(sponsorId)
  }

  /** Our checkout with Vipps preselected: the host opens it on `vio:checkout-open`. */
  private openCheckoutWithVipps(sponsorId: number): void {
    this.dispatchEvent(
      new CustomEvent('vio:checkout-open', {
        bubbles: true,
        composed: true,
        detail: { sponsorId, paymentMethod: 'vipps', express: false, ...sponsorDetail(sponsorId) },
      }),
    )
  }

  /** Vipps' own button when its script answers; our orange one otherwise. */
  private async loadVippsButton(): Promise<void> {
    this.vippsOfficial = await ensureVippsButton()
  }

  /** Stripe — opens the checkout with Stripe preselected. */
  private onStripe(): void {
    if (!this.payable || this.discountOff('stripe')) return
    const firstSponsorId = [...this.carts.keys()][0]
    if (firstSponsorId === undefined) return
    this.dispatchEvent(
      new CustomEvent('vio:checkout-open', {
        bubbles: true,
        composed: true,
        detail: { sponsorId: firstSponsorId, paymentMethod: 'stripe', express: false, ...sponsorDetail(firstSponsorId) },
      }),
    )
  }

  /** The name over a sponsor's lines: the brand's display name by the one rule, else what the cart kept. */
  private sponsorLabel(cart: { sponsorId: number; sponsorName?: string }): string {
    return resolveSponsorIdentity(cart.sponsorId)?.name || cart.sponsorName || ''
  }

  /** Something to pay for: lines, and a total above 0. No button opens a checkout or a payment otherwise. */
  private get payable(): boolean {
    return this.itemCount > 0 && this.payableTotal > 0
  }

  /** The lines at their list prices: the «Sum» (and what Apple Pay is prepared for — discount codes are for Vipps). */
  private get totalAcrossSponsors(): number {
    let sum = 0
    for (const cart of this.carts.values()) {
      for (const item of cart.items) sum += item.unitPrice * item.quantity
    }
    return sum
  }

  /**
   * A cart in the drawer carries a discount code — whatever its source, the
   * campaign's included: only the ways to pay that take discounts can pay
   * (the others would charge list prices — `renderVippsOnlyNote`).
   */
  private get discountOnCart(): boolean {
    for (const cart of this.carts.values()) {
      if (cart.items.length > 0 && cartCarriesDiscount(cart)) return true
    }
    return false
  }

  /** A cart in the drawer carries a discount CODE (its own or its campaign's) — what «Fjern» can take off. */
  private get codeOnCart(): boolean {
    for (const cart of this.carts.values()) {
      if (cart.items.length > 0 && cartCarriesCode(cart)) return true
    }
    return false
  }

  /** The discounts in the drawer are only brands' promotions (no code anywhere): the note says «kampanjerabatt». */
  private get discountIsPromotion(): boolean {
    if (this.codeOnCart) return false
    for (const cart of this.carts.values()) {
      if (cart.items.length > 0 && cartDiscountIsPromotion(cart, brandHasPromotions(cart))) return true
    }
    return false
  }

  /** A way to pay the carts' discount code turns off: one that does not take discounts (its `discounts` config), while a code is on. */
  private discountOff(method: string): boolean {
    return this.discountOnCart && !methodTakesDiscounts(method, this.offeredMethodInfo)
  }

  /** The express ways to pay the drawer shows now. */
  private shownMethods(): string[] {
    return [
      ...(this.methodEnabled('apple-pay') && this.applePayAvailable ? ['apple-pay'] : []),
      ...(this.methodEnabled('stripe') ? ['stripe'] : []),
      ...(this.methodEnabled('klarna') ? ['klarna'] : []),
      ...(this.methodEnabled('vipps') ? ['vipps'] : []),
    ]
  }

  /** «Fjern» of the discount none of the ways to pay takes: it comes off the carts, and every way to pay is back. */
  private onRemoveDeadEndDiscount = async (): Promise<void> => {
    if (this.discountRemoval === 'removing') return
    this.discountRemoval = 'removing'
    try {
      const result = await Vio.cart.removeDiscountCode()
      this.discountRemoval = result.removed || !Vio.cart.hasDiscountCode() ? null : 'failed'
    } catch {
      this.discountRemoval = 'failed'
    }
  }

  /**
   * Under the ways to pay, with a code on a cart: none of them takes it —
   * «Fjern» in place of a dead end; some do not — the note saying which. A
   * brand's promotion cannot be removed: only the note («Med kampanjerabatt
   * …»).
   */
  private renderDiscountMethodNote() {
    if (!this.discountOnCart) return ''
    const shown = this.shownMethods()
    if (this.codeOnCart && shown.length > 0 && shown.every((m) => this.discountOff(m))) {
      return renderDiscountDeadEnd({
        removing: this.discountRemoval === 'removing',
        failed: this.discountRemoval === 'failed',
        onRemove: this.onRemoveDeadEndDiscount,
      })
    }
    return shown.some((m) => this.discountOff(m))
      ? renderVippsOnlyNote({ promotion: this.discountIsPromotion, offered: this.offeredMethodInfo })
      : ''
  }

  /** What the carts' discount codes take off their lines; 0 without one. */
  private get discountAcrossSponsors(): number {
    let sum = 0
    for (const cart of this.carts.values()) sum += cartDiscountTotal(cart.items)
    return sum
  }

  /** What the lines cost: list prices less discounts — what «Totalt» and the Vipps payment start from. */
  private get payableTotal(): number {
    let sum = 0
    for (const cart of this.carts.values()) sum += cartNetTotal(cart.items)
    return sum
  }

  /**
   * Shipping across the carts, from what the server cart says of its lines:
   * the rate chosen for them, else the cheapest one offered (the one the
   * checkout preselects). null when some cart has no known rate — the footer
   * says it is worked out in the checkout then.
   */
  /**
   * Whether a cart's delivery is picked inside the checkout — its brand is
   * paid only with ways whose widget picks it, as Kustom's
   * (`shippingPickedAtCheckout`). Its rate in Vio is then only a placeholder:
   * no price and no total with it before the checkout.
   */
  private shippingPickedAtCheckoutOf(cart: { sponsorId: number; channelId?: string }): boolean {
    try {
      const block = Vio.sponsorCommerce(cart.sponsorId, cart.channelId ? { channelId: cart.channelId, retired: true } : {})
      return shippingPickedAtCheckout(block?.commerce)
    } catch {
      return false
    }
  }

  private get shippingAcrossSponsors(): number | null {
    let sum = 0
    let any = false
    for (const cart of this.carts.values()) {
      if (cart.items.length === 0) continue
      if (this.shippingPickedAtCheckoutOf(cart)) return null
      const rate = cartShipping(cart.items, cart.currency)
      if (rate === null) return null
      sum += rate
      any = true
    }
    return any ? sum : null
  }

  private get primaryCurrency(): string {
    for (const cart of this.carts.values()) return cart.currency
    return 'NOK'
  }

  // A delta on the manager's live quantity, not a target computed from this
  // render's snapshot: two clicks before Lit re-renders used to ask for the
  // same quantity twice (Alan, 2026-10-15).
  private onIncrement(item: { id: string; sponsorId: number }): void {
    Vio.cart.adjustQuantity(item.id, item.sponsorId, +1)
  }

  private onDecrement(item: { id: string; sponsorId: number }): void {
    Vio.cart.adjustQuantity(item.id, item.sponsorId, -1)
  }

  private onRemove(item: { id: string; sponsorId: number }): void {
    Vio.cart.removeItem(item.id, item.sponsorId)
  }

  override render() {
    const isEmpty = this.itemCount === 0
    const sponsorCarts = [...this.carts.values()].filter((c) => c.items.length > 0)
    // A brand that shows its lowest price: its lines priced from it, as in a cart of its own
    // (lowest-price-cart.ts) — beside another brand too; that brand's lines as always.
    const lowestLines = this.lowestPriceLines(sponsorCarts)
    const priced = (item: SponsorCartState['items'][number]) => lowestLines.get(item)?.line ?? item
    // The rows under the lines as such a brand's own cart has them: only when every brand in it shows it.
    const lowest = this.lowestPriceView(sponsorCarts, lowestLines)

    return html`
      <div class="backdrop" data-vio-cta="close" data-vio-cta-label="" @click=${this.close}></div>
      <aside class="drawer" role="dialog" aria-modal="true" aria-label=${this.heading} tabindex="-1" style=${this.designDefaults}>
        <div class="handle" data-vio-cta="close" data-vio-cta-label="" @click=${this.close} aria-hidden="true"></div>
        <div class="header">
          <h2 class="heading">${this.confirmedOrder ? 'Takk!' : this.heading}</h2>
          <button class="close" data-vio-cta="close" @click=${this.close} aria-label="Lukk">×</button>
        </div>

        ${this.confirmedOrder
          ? this.renderConfirmation()
          : isEmpty
          ? html`<div class="empty">${this.emptyLabel}</div>`
          : html`
              <div class="body">
                ${sponsorCarts.map(
                  (cart) => html`
                    <div class="sponsor-group">
                      ${this.sponsorLabel(cart)
                        ? html`<div class="sponsor-label">${this.sponsorLabel(cart)}</div>`
                        : ''}
                      ${this.renderPromotionHints(cart)}
                      ${cart.items.map((item) =>
                        isGiftLine(item) && !this.isPromotionLine(cart, item)
                          ? this.renderGiftLine(item, priced(item))
                          : html`
                          <div class="item">
                            <div class="item-image">
                              ${item.imageUrl ? lineThumbnail(item, item.name) : ''}
                            </div>
                            <div>
                              <div class="item-brand">${item.brand}</div>
                              <div class="item-name">${item.name}</div>
                              ${this.isPromotionLine(cart, item)
                                ? renderPromotionChip(
                                    this.promotionTitleOf(cart, item),
                                    item,
                                    cart.currency,
                                    lowestLines.has(item)
                                      ? lineSaving(priced(item), lowest ? lowest.totals.whole : lowestLines.get(item)!.whole)
                                      : undefined,
                                  )
                                : ''}
                              <div class="item-row">
                                <span class="item-qty">
                                  <button
                                    class="qty-btn"
                                    data-vio-cta="quantity_minus"
                                    data-vio-cta-line=${item.id}
                                    @click=${() => this.onDecrement(item)}
                                    aria-label="Reduser"
                                  >
                                    −
                                  </button>
                                  ${item.quantity}
                                  <button
                                    class="qty-btn"
                                    data-vio-cta="quantity_plus"
                                    data-vio-cta-line=${item.id}
                                    @click=${() => this.onIncrement(item)}
                                    aria-label="Øk"
                                    ?disabled=${isGiftLine(item)}
                                    title=${isGiftLine(item) ? DISCOUNT_TEXT.giftMaxOneShort : ''}
                                  >
                                    +
                                  </button>
                                  <button
                                    class="qty-btn"
                                    data-vio-cta="remove"
                                    data-vio-cta-line=${item.id}
                                    @click=${() => this.onRemove(item)}
                                    aria-label="Fjern"
                                    style="margin-left: 8px;"
                                  >
                                    ×
                                  </button>
                                </span>
                                <span class="item-price">${this.isPromotionLine(cart, item)
                                  ? renderPromotionLinePrice(priced(item))
                                  : renderLinePrice(priced(item))}</span>
                              </div>
                              ${isGiftLine(item) && item.quantity > 1
                                ? html`<p class="item-note" part="cart-gift-note" role="status">${DISCOUNT_TEXT.giftMaxOne}</p>`
                                : ''}
                            </div>
                          </div>
                        `,
                      )}
                    </div>
                  `,
                )}
                <div class="summary" part="cart-summary">
                  ${this.renderDiscountList(!lowest)}
                  ${this.discountField.render()}
                  <div class="subtotal-row">
                    <span class="subtotal-label">${lowest ? DISCOUNT_TEXT.goodsRow : this.subtotalLabel}</span>
                    <span class="subtotal-value">
                      ${formatPrice(lowest ? lowest.totals.goods : this.totalAcrossSponsors, this.primaryCurrency)}
                    </span>
                  </div>
                  ${lowest ? this.renderLowestPriceDiscountRow(lowest.totals) : this.renderDiscountRow()}
                  ${this.renderShippingRows(!lowest)}
                  ${this.renderBrandHighlights()}
                </div>
              </div>
              <div class="footer">
                ${this.renderCartNotice()}
                ${this.vippsOnly || this.methodsPending
                  ? ''
                  : html`<button
                      class="checkout-btn"
                      data-vio-cta="checkout"
                      @click=${this.onCheckout}
                      ?disabled=${!this.payable}
                      aria-label="Til kassen"
                    >
                      Til kassen
                    </button>`}
                ${this.methodsPending
                  ? html`<div class="methods-pending" role="status" aria-label="Laster betalingsmåter"></div>`
                  : ''}
                ${this.methodEnabled('apple-pay') && this.applePayAvailable
                  ? html`
                      <button
                        class="applepay-btn"
                        data-vio-cta="apple_pay"
                        @click=${this.onApplePay}
                        ?disabled=${this.discountOff('apple-pay')}
                        ?data-discount-off=${this.discountOff('apple-pay')}
                        aria-label="Betal med Apple Pay"
                      >
                        <svg class="ap-logo" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09l.01-.01zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z"/></svg>
                        Apple Pay
                      </button>
                    `
                  : ''}
                ${this.methodEnabled('stripe')
                  ? html`
                      <button
                        class="stripe-btn"
                        data-vio-cta="stripe"
                        @click=${this.onStripe}
                        ?disabled=${this.discountOff('stripe')}
                        ?data-discount-off=${this.discountOff('stripe')}
                        aria-label="Betal med Stripe"
                      >
                        <img class="stripe-logo" src=${STRIPE_LOGO_SRC} alt="Stripe" />
                      </button>
                    `
                  : ''}
                ${this.methodEnabled('klarna')
                  ? html`
                      <button
                        class="klarna-btn"
                        data-vio-cta="klarna"
                        @click=${this.onKlarnaExpress}
                        ?disabled=${this.discountOff('klarna')}
                        ?data-discount-off=${this.discountOff('klarna')}
                        aria-label="Betal med Klarna"
                      >
                        Kjøp med
                        <img
                          class="klarna-logo"
                          src="https://x.klarnacdn.net/payment-method/assets/badges/generic/klarna.svg"
                          alt="Klarna"
                        />
                      </button>
                    `
                  : ''}
                ${this.renderDiscountMethodNote()}
                ${this.methodEnabled('vipps')
                  ? this.vippsOfficial
                    ? html`
                        <vipps-mobilepay-button
                          class="vipps-btn-official"
                          brand="vipps"
                          language="no"
                          verb="pay"
                          variant="primary"
                          rounded="true"
                          stretched="true"
                          role="button"
                          aria-label="Betal med Vipps"
                          data-vio-cta="vipps"
                          @click=${this.onVipps}
                        ></vipps-mobilepay-button>
                      `
                    : html`
                        <button
                          class="vipps-btn"
                          data-vio-cta="vipps"
                          @click=${this.onVipps}
                          aria-label="Betal med Vipps"
                        >
                          <span class="vipps-logo">vipps</span>
                        </button>
                      `
                  : ''}
                ${renderPaymentMarks(this.availableMethods)}
              </div>
            `}
      </aside>
    `
  }

  /**
   * The selling brand's promises under what the cart comes to, as in the product
   * detail (one article = one brand: the cart's brand). Hidden with the theme's
   * `cartHighlightsDisplay: 'none'`; nothing when the brand has none.
   */
  private renderBrandHighlights() {
    const sponsorId = [...this.carts.keys()].find((id) => (this.carts.get(id)?.items.length ?? 0) > 0)
    if (sponsorId === undefined) return ''
    return renderHighlights(resolveSponsorIdentity(sponsorId)?.highlights ?? [])
  }

  /**
   * A line the brand's promotion takes something off: its chip under the
   * name, and one unit's price struck through → with the promotion (the
   * brand's own cart). A line that names no promotion counts when the cart
   * has exactly one applied and no code (`cartDiscountParts`' rule).
   */
  private isPromotionLine(cart: SponsorCartState, item: { discount?: number; promotionId?: string; unitPrice: number; quantity: number }): boolean {
    if (!((item.discount ?? 0) > 0) || isGiftLine(item)) return false
    if (item.promotionId) return true
    return !cart.discountCode && cart.discountSource !== 'CAMPAIGN' && (cart.promotions?.length ?? 0) === 1
  }

  private promotionTitleOf(cart: SponsorCartState, item: { promotionId?: string }): string | undefined {
    const id = item.promotionId ?? (cart.promotions?.length === 1 ? cart.promotions[0]!.id : undefined)
    return cart.promotions?.find((p) => p.id === id)?.title
  }

  /**
   * What a brand's lines still lack (ADR-0044/0045): the best percentage hint
   * and the best free-shipping one, each pill in the brand's badge colours;
   * under the first, products that would unlock it.
   */
  private renderPromotionHints(cart: SponsorCartState) {
    return promotionHintsToShow(cart.promotionHints).map((hint, index) => {
      const promotion = brandPromotionById(cart, hint.id)
      const onALine = cart.items.some((i) => i.promotionId === hint.id && (i.discount ?? 0) > 0)
      const suggestions = index === 0 ? suggestionsFor(cart, hint, promotion) : []
      return renderPromotionHint(hint, cart.currency, {
        badge: promotion?.badge,
        onALine,
        pill: false,
        after: renderPromotionSuggestions(suggestions, {
          hint,
          promotion,
          currency: cart.currency,
          onAdd: (product) => this.addSuggestion(cart.sponsorId, product),
          onChoose: (product) => this.chooseSuggestion(cart.sponsorId, product),
        }),
      })
    })
  }

  /** «Legg til» of a suggestion: one unit in the brand's cart (its lines and the promotion are read again after). */
  private addSuggestion(sponsorId: number, product: Product): void {
    const variantId = onlyVariantId(product)
    Vio.cart.addProduct({ product, sponsorId, quantity: 1, ...(variantId !== undefined ? { variantId } : {}) })
    this.dispatchEvent(
      new CustomEvent('vio:added-to-cart', {
        bubbles: true,
        composed: true,
        detail: { productId: product.id, sponsorId, quantity: 1, ...(variantId !== undefined ? { variantId } : {}) },
      }),
    )
  }

  /** «Velg» of a suggestion with sizes: its page opens (`vio:product-click`) and the drawer closes. */
  private chooseSuggestion(sponsorId: number, product: Product): void {
    this.close()
    this.dispatchEvent(
      new CustomEvent('vio:product-click', {
        bubbles: true,
        composed: true,
        detail: { productId: String(product.id), sponsorId: String(sponsorId), brand: product.brand ?? '', name: product.title },
      }),
    )
  }

  /** «Frakt» (the chosen or cheapest rate) and «Totalt» with it; «Beregnes i kassen» when unknown. */
  private renderShippingRows(savings = true) {
    const rate = this.shippingAcrossSponsors
    // A «from» price until a rate is chosen among several — the shopper picks
    // it in Vipps or in the next step, and the note says so.
    const from = rate !== null && rate > 0 && [...this.carts.values()].some(
      (cart) => cart.items.length > 0 && cartShippingIsFrom(cart.items, cart.currency),
    )
    // What takes the shipping off (ADR-0045) — for a known rate: the price
    // before struck through and «Gratis (KODE)» when it covers it. An unknown
    // rate stays «Beregnes i kassen». A «from» price takes it off too: before
    // a rate is chosen, shopcart judges the free shipping against the
    // cheapest one and its amount is what comes off that one, so the «from»
    // price and the «from» total are that rate less it — what «Dine rabatter»
    // and «Du sparer» already count. The «fra» stays on the total: the rate,
    // and whether a cap covers a dearer one, is chosen in Vipps.
    const discounted = shippingDiscountView(
      rate,
      [...this.carts.values()].filter((c) => c.items.length > 0).flatMap((c) => c.shippingDiscounts ?? []),
      this.primaryCurrency,
    )
    const shipping = discounted ? discounted.after : rate
    const fra = from ? 'fra ' : ''
    // Every delivery left to pick costs 0 after the code: the total is what is paid — no «fra», nothing to pick.
    const exact = shipping !== null && shipping <= 0 && this.codeFreesEveryCartsShipping()
    return html`
      <div class="shipping-row" part="cart-shipping">
        <span class="subtotal-label">Frakt</span>
        <span>${discounted
          ? html`${discounted.before ? html`<s class="shipping-before">${fra}${discounted.before}</s>` : ''}${discounted.after > 0 ? fra : ''}${discounted.value}`
          : shipping === null
          ? 'Beregnes i kassen'
          : shipping <= 0
            ? 'Gratis'
            : `${fra}${formatPrice(shipping, this.primaryCurrency)}`}</span>
      </div>
      ${savings ? this.renderSavings() : ''}
      ${shipping !== null
        ? html`<div class="total-row" part="cart-total">
            <span class="total-label">Totalt</span>
            <span class="total-value">${exact ? '' : fra}${formatPrice(this.payableTotal + shipping, this.primaryCurrency)}</span>
          </div>`
        : this.discountAcrossSponsors > 0
          ? // «Sum» is the list prices: with a discount, what the lines cost is said too.
            html`<div class="total-row" part="cart-total">
              <span class="total-label">${DISCOUNT_TEXT.totalBeforeShipping}</span>
              <span class="total-value">${formatPrice(this.payableTotal, this.primaryCurrency)}</span>
            </div>`
          : ''}
      ${exact ? '' : html`<p class="shipping-hint" part="cart-shipping-hint">${this.shippingHint()}</p>`}
    `
  }

  /**
   * Where the shopper picks the delivery: in the checkout when no cart has
   * Vipps to pick it in; only in Vipps when every brand takes only Vipps;
   * else in either.
   */
  private shippingHint(): string {
    if (this.everyCartPicksShippingAtCheckout()) return 'Frakt velger du i kassen.'
    if (this.vippsOnly) return 'Frakt velger du i Vipps.'
    return 'Frakt velger du i Vipps eller i neste steg.'
  }

  /** On every cart with lines, a code's free shipping leaves every delivery still to pick at 0 (`codeFreesEveryOption`). */
  private codeFreesEveryCartsShipping(): boolean {
    const carts = this.cartsWithLines()
    return carts.length > 0 && carts.every((cart) => codeFreesEveryOption(cart.items, cart.shippingDiscounts, cart.currency || this.primaryCurrency))
  }

  /** Every cart with lines has its delivery picked in the checkout (no Vipps to pick it in). */
  private everyCartPicksShippingAtCheckout(): boolean {
    const carts = [...this.carts.values()].filter((cart) => cart.items.length > 0)
    return carts.length > 0 && carts.every((cart) => this.shippingPickedAtCheckoutOf(cart))
  }

  /** The carts with lines. */
  private cartsWithLines(): SponsorCartState[] {
    return [...this.carts.values()].filter((c) => c.items.length > 0)
  }

  /**
   * «Dine rabatter»: the brand's promotions that apply, the code on the cart
   * (with its «Fjern»), a free shipping and the promotions still locked —
   * together, over the totals.
   */
  private renderDiscountList(amounts = true) {
    const carts = this.cartsWithLines()
    if (carts.length === 0) return ''
    const parts = mergeDiscountParts(carts.map((c) => cartDiscountParts(c)))
    const percentages = new Map<string, number | null | undefined>()
    for (const cart of carts) for (const p of cart.promotions ?? []) percentages.set(p.id, p.percentage)
    const shippingDiscounts = carts.flatMap((c) => c.shippingDiscounts ?? [])
    const current = this.discountField.currentCode() ?? codeOnCarts(carts)
    const code = current === undefined ? null : { label: current || this.campaignCodeLabel(shippingDiscounts) }
    const locked = carts.flatMap((cart) =>
      promotionHintsToShow(cart.promotionHints).map((hint) => ({
        title: hint.title,
        lead: promotionHintLead(hint, formatPrice(Math.max(0, hint.amountMissing), hint.currency || cart.currency)) ?? '',
      })),
    )
    // A gateway that lists the codes one by one: pills, each code's with its ×.
    if (carts.some((cart) => Array.isArray(cart.appliedCodes))) return this.renderDiscountPills(carts, parts, locked, amounts)
    const entries = discountListEntries({ parts, percentages, code, shippingDiscounts, locked, currency: this.primaryCurrency, amounts })
    return renderDiscountList(entries, { onRemove: this.discountField.removeCode, removing: this.discountField.isRemoving() })
  }

  /**
   * «Dine rabatter» as pills: the promotions that apply, the pills of each
   * code of each cart (`applied_codes`, `codePills`: two for a code that
   * takes money off or gives a gift AND frees the shipping) — their × takes
   * off only that code — and the free shippings of the brand's promotion and
   * of the campaign; the locked promotions under them. A cart whose code the
   * list does not name (yet): one pill for it, without a × — a pill never
   * takes the whole discount off; the field's «Fjern» does.
   */
  private renderDiscountPills(
    carts: ReadonlyArray<SponsorCartState>,
    parts: ReturnType<typeof mergeDiscountParts>,
    locked: ReadonlyArray<{ title: string; lead: string }>,
    amounts: boolean,
  ) {
    const codes: DiscountPill[] = []
    for (const cart of carts) {
      const shipping = cart.shippingDiscounts ?? []
      const currency = cart.currency || this.primaryCurrency
      const campaignLabel = this.campaignCodeLabel(shipping)
      const codeShipping = shipping.filter((d) => d?.source === 'CODE')
      if (cart.appliedCodes?.length) {
        for (const code of cart.appliedCodes) {
          codes.push(...codePills(code, { sponsorId: cart.sponsorId, shippingDiscounts: shipping, campaignLabel, currency, amounts }))
        }
        // A code's free shipping no code of the list says is its own: shown, not the shopper's to take off alone.
        if (codeShipping.length > 0 && !cart.appliedCodes.some((code) => code.freeShipping)) {
          const off = codeShipping.reduce((sum, d) => sum + (Number(d.amount) || 0), 0)
          codes.push({ kind: 'shipping', title: DISCOUNT_TEXT.freeShipping, value: amounts && off > 0 ? `−${formatPrice(off, currency)}` : '' })
        }
      } else if (cartCarriesCode(cart)) {
        const goods = cartDiscountParts(cart).filter((p) => p.kind === 'code').reduce((sum, p) => sum + p.amount, 0)
        const off = Math.round((goods + codeShipping.reduce((sum, d) => sum + (Number(d.amount) || 0), 0)) * 100) / 100
        const onlyShipping = codeShipping.length > 0 && !(goods > 0)
        codes.push({
          kind: onlyShipping ? 'shipping' : 'code',
          title: onlyShipping ? DISCOUNT_TEXT.freeShipping : cart.discountCode || campaignLabel,
          value: amounts && off > 0 ? `−${formatPrice(off, currency)}` : '',
        })
      }
    }
    const pills = discountPills({
      parts,
      codes,
      shippingDiscounts: carts.flatMap((c) => c.shippingDiscounts ?? []),
      currency: this.primaryCurrency,
      amounts,
    })
    const lockedEntries = discountListEntries({ parts: [], locked, currency: this.primaryCurrency, amounts })
    return renderDiscountPills(pills, lockedEntries, {
      onRemove: this.onRemovePill,
      removing: (pill) => !!pill.remove && this.pillRemoving === pillKey(pill.remove),
      busy: this.pillRemoving !== null || this.discountField.isRemoving(),
      error: this.pillRemoveFailed ? DISCOUNT_TEXT.fieldRemoveFailed : undefined,
    })
  }

  /** A pill's ×: only its code comes off, by its ref — never the cart's whole discount; a code's two pills go together. */
  private onRemovePill = async (pill: DiscountPill): Promise<void> => {
    const remove = pill.remove
    if (!remove?.ref || this.pillRemoving !== null || this.discountField.isRemoving()) return
    this.pillRemoving = pillKey(remove)
    this.pillRemoveFailed = false
    try {
      const result = await Vio.cart.removeAppliedCode(remove.sponsorId, remove.ref)
      this.pillRemoveFailed = !result.removed
    } catch {
      this.pillRemoveFailed = true
    } finally {
      this.pillRemoving = null
    }
  }

  /**
   * A line the code gives away: «GAVE» over its name, «Følger med kjøpet
   * ditt · 1 stk» under it and its price struck through, then «Gratis». No
   * steppers and no × — its pill's × in «Dine rabatter» takes it off with its
   * code. With more than its one unit, «−» stays, and the line says why.
   */
  private renderGiftLine(item: SponsorCartState['items'][number], priced: SponsorCartState['items'][number]) {
    return html`
      <div class="item is-gift" part="cart-gift-line">
        <div class="item-image">${item.imageUrl ? lineThumbnail(item, item.name) : ''}</div>
        <div class="gift-text">
          <span class="gift-badge" part="cart-gift-badge">${GIFT_ICON}${DISCOUNT_TEXT.giftBadge}</span>
          <div class="item-name">${item.name}</div>
          <span class="gift-meta" part="cart-gift-meta">${DISCOUNT_TEXT.giftLineNote} · ${item.quantity} ${DISCOUNT_TEXT.units}</span>
          ${item.quantity > 1
            ? html`<div class="gift-fix">
                  <button
                    class="qty-btn"
                    data-vio-cta="quantity_minus"
                    data-vio-cta-line=${item.id}
                    @click=${() => this.onDecrement(item)}
                    aria-label="Reduser"
                  >
                    −
                  </button>
                </div>
                <p class="item-note" part="cart-gift-note" role="status">${DISCOUNT_TEXT.giftMaxOne}</p>`
            : ''}
        </div>
        <span class="item-price gift-price">${renderLinePrice(priced)}</span>
      </div>
    `
  }

  /**
   * Every brand in the cart takes only Vipps: its button is the way to pay,
   * and «Til kassen» is not drawn. The drawer's brand by the methods it was
   * told (`availableMethods`), any other by its selling block; a brand whose
   * methods are not known keeps «Til kassen». While the drawer's brand's
   * methods are on their way it is not drawn either (`methodsPending`): it
   * would show for a moment and go on a brand that only takes Vipps.
   */
  private get vippsOnly(): boolean {
    const carts = this.cartsWithLines()
    if (carts.length === 0) return false
    const drawerSponsor = [...this.carts.keys()][0]
    return carts.every((cart) => {
      const methods = cart.sponsorId === drawerSponsor ? this.availableMethods : this.bootstrapMethodsOf(cart)
      return Array.isArray(methods) && methods.length > 0 && methods.every((m) => normalizeMethodName(m) === 'vipps')
    })
  }

  /** The ways to pay a cart's selling block lists, by name; null when not known. */
  private bootstrapMethodsOf(cart: SponsorCartState): string[] | null {
    try {
      const block = Vio.sponsorCommerce(cart.sponsorId, cart.channelId ? { channelId: cart.channelId, retired: true } : {})
      const listed = (block?.commerce as { paymentMethods?: unknown } | null | undefined)?.paymentMethods
      if (!Array.isArray(listed)) return null
      return listed.map((m) => (typeof m === 'string' ? m : String((m as { name?: unknown } | null)?.name ?? '')))
    } catch {
      return null
    }
  }

  /** A campaign's code is not shown: its free shipping's own title when it says one, else «Kampanjekode». */
  private campaignCodeLabel(shippingDiscounts: ReadonlyArray<{ source?: string; title?: string | null }>): string {
    const titled = shippingDiscounts.find((d) => d?.source === 'CODE' && d.title && d.title !== DISCOUNT_TEXT.freeShipping)
    return titled?.title || DISCOUNT_TEXT.campaignCode
  }

  /**
   * The lines of every brand that shows its lowest price of the last 30
   * days, priced as its own cart prices them (lowest-price-cart.ts): the
   * lowest price struck through, not the «før-pris» — whatever other brand
   * is in the cart. `whole`: that brand's prices are whole kroner (what a
   * line saves is said rounded). Other brands' lines are not in it: drawn as
   * always.
   */
  private lowestPriceLines(
    carts: ReadonlyArray<SponsorCartState>,
  ): Map<object, { line: SponsorCartState['items'][number]; whole: boolean }> {
    const out = new Map<object, { line: SponsorCartState['items'][number]; whole: boolean }>()
    for (const cart of carts) {
      if (!showsLowestPrice(cart.sponsorId, this.lowestPriceContext(cart))) continue
      const lines = cart.items.map((item) => [item, withLowestPrice(item, cart.sponsorId, this.lowestPriceContext(cart))] as const)
      const whole = lowestPriceTotals(lines.map(([, line]) => line)).whole
      for (const [item, line] of lines) out.set(item, { line, whole })
    }
    return out
  }

  /**
   * The rows under the lines as a brand that shows its lowest price has them
   * («Varer», «Rabatt» with all the lines save, no «Du sparer») — when every
   * brand in the cart shows it (one article is one brand); `null` otherwise:
   * the rows as always.
   */
  private lowestPriceView(
    carts: ReadonlyArray<SponsorCartState>,
    lines: ReadonlyMap<object, { line: SponsorCartState['items'][number] }>,
  ): { totals: LowestPriceTotals } | null {
    if (carts.length === 0) return null
    if (!carts.every((cart) => cart.items.every((item) => lines.has(item)))) return null
    return { totals: lowestPriceTotals(carts.flatMap((cart) => cart.items.map((item) => lines.get(item)!.line))) }
  }

  /** Where a brand's price display is read from: its channel, when the cart knows it. */
  private lowestPriceContext(cart: SponsorCartState): { channelId?: string; retired?: boolean } {
    return cart.channelId ? { channelId: cart.channelId, retired: true } : {}
  }

  /** «Rabatt −691 Kr»: all the lines save, from their lowest prices; nothing when nothing. */
  private renderLowestPriceDiscountRow(totals: LowestPriceTotals) {
    if (!(totals.discount > 0)) return ''
    return html`<div class="discount-row" part="cart-discount">
      <span class="subtotal-label">${DISCOUNT_TEXT.discountRow}</span>
      <span>−${formatPrice(shownSaving(totals.discount, totals.whole), this.primaryCurrency)}</span>
    </div>`
  }

  /**
   * «Du sparer»: what every line strikes less what it charges — priced as it
   * is drawn (a brand that shows its lowest price: from it, as its chip says)
   * — and every brand's free shipping (`youSaveOf`).
   */
  private renderSavings() {
    const carts = this.cartsWithLines()
    const lowestLines = this.lowestPriceLines(carts)
    const saved = youSaveOf(
      carts.map((cart) => ({
        items: cart.items.map((item) => lowestLines.get(item)?.line ?? item),
        shippingDiscounts: cart.shippingDiscounts,
        whole: cart.items.some((item) => lowestLines.get(item)?.whole === true),
      })),
    )
    return renderSavingsRow(saved, this.primaryCurrency)
  }

  /**
   * «Rabatt (KODE)  −52 Kr» — what the discount code takes off the lines —
   * and «Kampanje (PARTY25)  −300 Kr» for each brand promotion (ADR-0044);
   * nothing without either. The code's row names the code when every cart
   * with one carries the same.
   */
  private renderDiscountRow() {
    if (!(this.discountAcrossSponsors > 0)) return ''
    const parts = mergeDiscountParts(
      [...this.carts.values()].filter((c) => c.items.length > 0).map((c) => cartDiscountParts(c)),
    )
    // Each one is named in «Dine rabatter»: several are one row here.
    if (parts.length > 1) {
      const total = parts.reduce((sum, part) => sum + part.amount, 0)
      return html`<div class="discount-row" part="cart-discount">
        <span class="subtotal-label">${DISCOUNT_TEXT.discountsTotal}</span>
        <span>−${formatPrice(Math.round(total * 100) / 100, this.primaryCurrency)}</span>
      </div>`
    }
    return parts.map((part) => {
      const row = discountPartRow(part, this.primaryCurrency)
      return html`<div class="discount-row" part=${part.kind === 'promotion' ? 'cart-discount cart-promotion' : 'cart-discount'}>
        <span class="subtotal-label">${row.label}</span>
        <span>${row.value}</span>
      </div>`
    })
  }

  /**
   * Why the cart cannot be paid for as it is, over the buttons: Vipps refused
   * the payment because of the discount code, or the cart holds only the
   * code's gift (nothing to pay for — the buttons are off).
   */
  private renderCartNotice() {
    const items = [...this.carts.values()].flatMap((c) => c.items)
    const text = this.paymentNotice ?? (!this.payable && isGiftOnlyCart(items) ? DISCOUNT_TEXT.giftOnly : null)
    if (!text) return ''
    return html`<p class="cart-notice" part="cart-notice" role="alert">${text}</p>`
  }

  private renderConfirmation() {
    const o = this.confirmedOrder
    if (!o) return html``
    return html`
      <div class="confirm">
        <div class="confirm-check" aria-hidden="true">✓</div>
        <h3>Takk for handelen!</h3>
        <p>Betaling med Apple Pay er bekreftet.</p>
        <div class="confirm-summary">
          ${o.items.map(
            (it) => html`
              <div class="order-row">
                <span>${it.brand ? `${it.brand} ` : ''}${it.name} ×${it.quantity}</span>
                <span>${renderLinePrice(it)}</span>
              </div>
            `,
          )}
          <div class="order-row total">
            <span>Totalt</span>
            <span>${formatPrice(o.total, o.currency)}</span>
          </div>
        </div>
        <button class="confirm-close" data-vio-cta="close" @click=${this.closeConfirmation}>Lukk</button>
      </div>
    `
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'vio-cart': VioCart
  }
}
