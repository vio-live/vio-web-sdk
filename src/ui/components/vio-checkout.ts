/**
 * <vio-checkout> — full-screen native checkout overlay, reactively bound
 * to `Vio.checkout` (CheckoutManager).
 *
 * Subscribes to checkout state on connect, renders address form + payment
 * method buttons + order summary. Apple Pay is auto-detected via Stripe
 * Payment Request — button is hidden when unavailable (e.g. Chrome on
 * non-Apple device, or no Stripe key configured).
 */

import { lineThumbnail } from '../line-thumbnail.js'
import { LitElement, css, html, nothing } from 'lit'
import { property, state } from 'lit/decorators.js'
import { ensureVippsButton } from '../../core/checkout/payments/vipps-button.js'
import { beginPaymentRedirect, returnCancelled } from '../payment-redirect.js'
import { Vio } from '../../core/client.js'
import { Configuration } from '../../core/configuration.js'
import { formatPrice, formatShippingPrice, getGlobalCountryCode, getGlobalCurrency } from '../../core/types.js'
import {
  buyerRefOf,
  type PaymentSuccessDetail,
  type PaymentSuccessResult,
} from '../../core/analytics/analytics-manager.js'
import { gatewayHasBuyerRef } from '../../core/api/cart-queries.js'
import type { CartLineItem } from '../../core/cart/types.js'
import type {
  CheckoutChangeDetail,
  KlarnaPaymentsHandle,
  KlarnaShippingOption,
} from '../../core/checkout/checkout-manager.js'
import type {
  CheckoutAddress,
  CheckoutState,
  PaymentMethod,
} from '../../core/checkout/types.js'
import {
  isMethodEnabled,
  isEmbeddedMethod,
  isFormFirstWidgetMethod,
  collectsOwnAddress,
} from '../../core/checkout/method-taxonomy.js'
import { KUSTOM_RETURN_QUERY_KEYS, kustomReturnOutcome } from '../../core/checkout/payments/kustom.js'
import {
  nexiReturnPaymentId,
  readNexiPending,
  type NexiShippingUpdate,
} from '../../core/checkout/payments/nexi.js'
import {
  ADYEN_RETURN_METHOD,
  ADYEN_RETURN_QUERY_KEYS,
  AdyenOriginError,
  adyenReturnOutcome,
  adyenReturnParams,
  type AdyenPayment,
  type AdyenSession,
} from '../../core/checkout/payments/adyen.js'
import type { StripeElementHandle } from '../../core/checkout/payments/stripe-embedded.js'
import { isValidPhone } from '../../core/checkout/phone.js'
import { storageGet } from '../../core/safe-storage.js'
import { DialogFocus } from '../dialog-focus.js'
import { trackCtaClicks } from '../cta.js'
import type { CtaInput } from '../../core/analytics/cta.js'
import { BottomSheet } from '../bottom-sheet.js'
import { SoftEntrance } from '../soft-entrance.js'
import { errorText, friendlyPaymentError, paymentErrorText, withoutOtherMethodHint, CART_PAID_MESSAGE, CART_CHANGED_WHILE_PAYING_MESSAGE } from '../checkout-errors.js'
import { isCheckoutSuperseded } from '../../core/checkout/checkout-manager.js'
import { isGiftOnlyCart } from '../../core/cart/discount.js'
import { discountReasonOfError } from '../../core/cart/discount-code.js'
import {
  cartCarriesDiscount,
  cartDiscountIsPromotion,
  discountPartRow,
  discountRow,
  discountStyles,
  discountTakersAreVippsOnly,
  isVippsMethod,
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
import { DISCOUNT_TEXT, discountPaymentText, freeShippingLabel, promotionMarketText, promotionRowLabel } from '../discount-texts.js'
import { cartDiscountParts, promotionHintsToShow } from '../../core/promotions.js'
import { brandHasPromotions, brandPromotionById, marketRefusalContext } from '../promotion-price.js'
import { DiscountField, discountFieldStyles } from '../discount-field.js'
import { receiptFromCheckout } from '../../core/checkout/checkout-receipt.js'
import { lineSaving, lowestPriceTotals, showsLowestPrice, shownSaving, withLowestPrice, type LowestPriceTotals } from '../lowest-price-cart.js'
import { checkoutSponsorOf, rememberedCheckoutSponsor, type CheckoutSponsor } from '../../core/sponsor-identity.js'
import {
  renderSponsorMark,
  resolveSponsorIdentity,
  sponsorDetail,
  usableLogo,
  whenBootstrapped,
} from '../sponsor-identity.js'

/** Stripe wordmark, inlined so the published article needs no asset path.
 * (Duplicated in vio-cart.ts — tiny constant, avoids a shared-module dance.) */
const STRIPE_LOGO_SRC =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg width="360" height="150" viewBox="0 0 360 150" fill="none" xmlns="http://www.w3.org/2000/svg"><path fill-rule="evenodd" clip-rule="evenodd" d="M360 77.4001C360 51.8001 347.6 31.6001 323.9 31.6001C300.1 31.6001 285.7 51.8001 285.7 77.2001C285.7 107.3 302.7 122.5 327.1 122.5C339 122.5 348 119.8 354.8 116V96.0001C348 99.4001 340.2 101.5 330.3 101.5C320.6 101.5 312 98.1001 310.9 86.3001H359.8C359.8 85.0001 360 79.8001 360 77.4001ZM310.6 67.9001C310.6 56.6001 317.5 51.9001 323.8 51.9001C329.9 51.9001 336.4 56.6001 336.4 67.9001H310.6Z" fill="#533AFD"/><path fill-rule="evenodd" clip-rule="evenodd" d="M247.1 31.6001C237.3 31.6001 231 36.2001 227.5 39.4001L226.2 33.2001H204.2V149.8L229.2 144.5L229.3 116.2C232.9 118.8 238.2 122.5 247 122.5C264.9 122.5 281.2 108.1 281.2 76.4001C281.1 47.4001 264.6 31.6001 247.1 31.6001ZM241.1 100.5C235.2 100.5 231.7 98.4001 229.3 95.8001L229.2 58.7001C231.8 55.8001 235.4 53.8001 241.1 53.8001C250.2 53.8001 256.5 64.0001 256.5 77.1001C256.5 90.5001 250.3 100.5 241.1 100.5Z" fill="#533AFD"/><path fill-rule="evenodd" clip-rule="evenodd" d="M169.8 25.7L194.9 20.3V0L169.8 5.3V25.7Z" fill="#533AFD"/><path d="M194.9 33.3H169.8V120.8H194.9V33.3Z" fill="#533AFD"/><path fill-rule="evenodd" clip-rule="evenodd" d="M142.9 40.7L141.3 33.3H119.7V120.8H144.7V61.5C150.6 53.8 160.6 55.2 163.7 56.3V33.3C160.5 32.1 148.8 29.9 142.9 40.7Z" fill="#533AFD"/><path fill-rule="evenodd" clip-rule="evenodd" d="M92.8999 11.6001L68.4999 16.8001L68.3999 96.9001C68.3999 111.7 79.4999 122.6 94.2999 122.6C102.5 122.6 108.5 121.1 111.8 119.3V99.0001C108.6 100.3 92.7999 104.9 92.7999 90.1001V54.6001H111.8V33.3001H92.7999L92.8999 11.6001Z" fill="#533AFD"/><path fill-rule="evenodd" clip-rule="evenodd" d="M25.3 58.7001C25.3 54.8001 28.5 53.3001 33.8 53.3001C41.4 53.3001 51 55.6001 58.6 59.7001V36.2001C50.3 32.9001 42.1 31.6001 33.8 31.6001C13.5 31.6001 0 42.2001 0 59.9001C0 87.5001 38 83.1001 38 95.0001C38 99.6001 34 101.1 28.4 101.1C20.1 101.1 9.5 97.7001 1.1 93.1001V116.9C10.4 120.9 19.8 122.6 28.4 122.6C49.2 122.6 63.5 112.3 63.5 94.4001C63.4 64.6001 25.3 69.9001 25.3 58.7001Z" fill="#533AFD"/></svg>',
  )

/**
 * The shopper gave up waiting for Vipps. Honest about the one case left: a
 * payment approved in Vipps afterwards still becomes an order.
 */
const VIPPS_WAIT_CANCELLED_MESSAGE =
  'Betalingen ble ikke fullført. Handlekurven er uendret, så du kan prøve igjen. Godkjenner du betalingen i Vipps likevel, får du ordrebekreftelse på e-post.'

/** Said when a pay button is pressed on a cart with nothing to pay for. */
const EMPTY_CART_MESSAGE = 'Handlekurven er tom.'

/** The commerce API refused the key (401, «Authentication failed»), not the request itself. */
function isKeyRefused(err: unknown): boolean {
  const message = String((err as { message?: unknown } | null)?.message ?? err ?? '')
  return /authenticat|unauthori[sz]ed|\b401\b/i.test(message)
}
/** Said when the chosen delivery could not be saved on the cart before a hosted payment. */
const SHIPPING_NOT_SAVED_MESSAGE = 'Kunne ikke lagre fraktmetoden. Prøv igjen.'

/**
 * What comes softly into a checkout that is already open (../soft-entrance.ts).
 * Rows open to their height and fade in: a line of the order (the gift a code
 * gives), a row of the summary (a discount), what a promotion still asks
 * for, the shipping options, a notice or an error. Marks only fade in: the
 * ways to pay (they take the place of the spinner), a line's new price, the
 * brand in the top bar. Never a payment provider's own frame, nor the
 * screens that replace the checkout (verifying, the receipt).
 */
const CHECKOUT_ENTERING_ROWS = [
  '.order-line',
  '.order-row',
  '.promo-hint',
  '.promo-suggestion',
  '.summary-note',
  '.discount-error',
  '.field-error',
  '.payment-notice',
  '.payment-error',
  '.vipps-only-note',
  '.discount-dead-end',
  '.ship-block',
  '.ship-opt',
  '.nexi-ship',
].join(', ')
const CHECKOUT_ENTERING_MARKS = ['.payment-grid', '.payment-btn', '.promo-chip', '.list-price', '.net-price', '.promo-net-price', '.topbar-sponsor'].join(', ')
const CHECKOUT_NOT_ENTERING = '.klarna-widget, .provider-receipt, .confirmation, .verifying'

export class VioCheckout extends LitElement {
  @property({ type: Boolean, reflect: true }) open = false
  @property({ type: String }) heading = 'Kasse'
  @property({ type: String, attribute: 'shipping-label' })
  shippingLabel = 'Beregnes ved kasse'
  /** Express mode — render only the Klarna widget (no address form / method grid). */
  @property({ type: Boolean, reflect: true }) express = false

  @state() private checkoutState: CheckoutState | null = null
  @state() private items: CartLineItem[] = []
  @state() private applePayAvailable = false
  @state() private applePayInProgress = false
  @state() private klarnaAvailable = false
  @state() private orderConfirmed = false
  /**
   * The embedded provider whose OWN receipt is on screen after a completed
   * purchase (Qliro, Walley). Set instead of `orderConfirmed`: when the
   * provider renders a receipt, that is the one the shopper sees, not ours
   * (Angelo, 2026-09-15). See showProviderReceipt.
   */
  @state() private providerReceipt: 'qliro' | 'walley' | 'kustom' | null = null
  @state() private confirmedMethod: PaymentMethod | null = null
  @state() private paymentError: string | null = null
  /** Neutral (non-error) status line: "verifying payment…" / "still processing". */
  @state() private paymentNotice: string | null = null
  /**
   * Back from a payment page and asking whether it was paid. While set, the
   * drawer shows only this — never the checkout behind it: a form you can
   * type into, and a "Betal" you can press, for a purchase that may already
   * be paid (Angelo, 2026-10-08; Vipps can take two minutes to answer).
   */
  @state() private verifyingReturn: string | null = null
  /**
   * The wait for Vipps can be given up (2026-11-03, Angelo): a shopper who
   * closed the Vipps app without approving or cancelling left the payment
   * CREATED, and the screen kept loading until our polling ran out. «Avbryt»
   * ends the wait and brings the checkout back, cart untouched.
   */
  @state() private vippsWaitCancellable = false
  private vippsWaitCancelled = false
  private wakeVippsPoll: (() => void) | null = null
  /** The checkout whose confirmation is on screen — see fillOrderNumber. */
  private confirmedCheckoutId: string | null = null
  /**
   * Whose order is being confirmed (or verified, back from a payment page):
   * the CHECKOUT's sponsor — from the return URL (`vio_sponsor`,
   * `checkout_id`) or the state it was paid in — and how it was named before
   * the cart was cleared. The header and the confirmation name it; never the
   * page's attribution. See checkoutSponsorIdentity.
   */
  @state() private orderSponsor: { sponsorId: number; checkoutId?: string; snapshot?: CheckoutSponsor } | null = null
  /** The bootstrap that names the checkout's sponsor was asked for (once per checkout) — see watchSponsorBootstrap. */
  private sponsorBootstrapAsked = false
  /** Snapshot of the placed order, for the confirmation screen. */
  @state() private confirmedOrder: {
    items: CartLineItem[]
    currency: string
    total: number
    /** The Vio order number, digits only (#4497) — never the checkout's
     *  uuid, which is no order number. Often arrives a moment after the
     *  confirmation: see fillOrderNumber. */
    orderId?: string
    /** The shipping charged, when there was one. */
    shipping?: { name: string; price: number }
    /** What a discount code took off the lines, and the code — a purchase read from its checkout (Vipps). */
    discount?: { amount: number; code?: string }
    /** What each brand promotion took off, with its title — a purchase read from its checkout (ADR-0044). */
    promotions?: Array<{ amount: number; title?: string }>
    /** What a code or promotion took off the shipping, and its name (ADR-0045). */
    shippingDiscount?: { amount: number; label?: string }
    /** The provider's own reference for the payment (e.g. Nexi's paymentId). */
    providerRef?: { label: string; value: string }
    /** "Visa •••• 4847", once the provider says. */
    paidWith?: string
    /** Where the receipt goes. */
    email?: string
  } | null = null

  /** Active Klarna Payments widget handle + the subtotal it was mounted for. */
  private klarnaHandle: KlarnaPaymentsHandle | null = null
  private klarnaMountedAmount: number | null = null
  private klarnaMountedShipping: string | null = null
  private klarnaMounting = false
  /** Categories offered by the active Klarna session + the selected one. */
  @state() private klarnaCategories: KlarnaPaymentsHandle['categories'] = []
  @state() private klarnaSelectedCat = ''
  @state() private klarnaAuthorizing = false
  /** Chosen shipping option id (express flow) — drives the Klarna order total. */
  @state() private selectedShipping = ''
  /** Real per-supplier shippings from the backend. */
  @state() private availableShippingsList: KlarnaShippingOption[] = []
  /** Payment method names enabled for the sponsor (backend-configured).
   * null = not loaded yet → all buttons render; [] = none enabled. */
  @state() private availableMethods: string[] | null = null
  /** The same methods with their config — whether each takes a discount code (`discounts`). */
  @state() private offeredMethodInfo: OfferedMethod[] | null = null
  /** The «Fjern» of the discount none of the ways to pay takes: in flight, or the last one failed. */
  @state() private discountRemoval: 'removing' | 'failed' | null = null
  @state() private vippsOfficial = false
  @state() private kustomMounting = false
  /** The widget is being told about a cart change (suspend → sync → resume). */
  @state() private kustomSyncing = false
  /** What the widget shows: the rate picked inside it and its total (major). */
  @state() private kustomShipping: { name?: string; price?: number } | null = null
  @state() private kustomTotal: number | null = null
  @state() private kustomNotice: string | null = null
  /** The cart the mounted Kustom order describes — see kustomCartKey. */
  private kustomMountedKey: string | null = null
  private kustomMountedOrderId: string | null = null
  /** The checkout session (see embedSession) each embedded widget's order belongs to. */
  private kustomMountedFor: string | null = null
  private qliroMountedFor: string | null = null
  private walleyMountedFor: string | null = null
  private nexiMountedFor: string | null = null
  @state() private qliroMounting = false
  private qliroMountedOrderId: string | null = null
  @state() private walleyMounting = false
  private walleyMountedOrderId: string | null = null
  @state() private nexiMounting = false
  private nexiMountedOrderId: string | null = null
  /** What Nexi's shipping re-pricing last said, shown under the widget. */
  @state() private nexiShippingNotice: string | null = null
  /** Nexi's last re-pricing: the rate on the payment and the ones to pick from. */
  @state() private nexiShipping: NexiShippingUpdate | null = null
  /** A picked rate is being pushed to the payment. */
  @state() private nexiPicking = false
  /** The Nexi payment to resume on the next mount — set only by the ?paymentId= return. */
  private nexiResumePaymentId: string | null = null
  @state() private adyenMounting = false
  /**
   * The shopper ASKED for the payment step (chose the method, or pressed the
   * panel's button). Adyen needs our form first, so nothing creates a session
   * while they are still typing: a session is a photo of a finished form.
   */
  @state() private adyenRequested = false
  /** Drop-in is on screen. */
  @state() private adyenMounted = false
  /** The form, the shipping or the cart changed under a mounted session. */
  @state() private adyenStale = false
  /** Paid or pending in this opening: never offer to pay again. */
  @state() private adyenSettled = false
  /** The checkout session (see embedSession) and the purchase the mounted photo is of. */
  private adyenMountedFor: string | null = null
  private adyenMountedKey: string | null = null
  /**
   * Which Stripe this channel offers: `native` pays with Stripe's Payment
   * Element on THIS page, `link` sends the shopper to a page hosted by
   * Stripe. It travels in the method's config and is resolved with the
   * method list; null means "not known yet", and the pay button asks.
   */
  @state() private stripeMode: 'native' | 'link' | null = null
  /** The shopper asked for the payment step (see adyenRequested). */
  @state() private stripeRequested = false
  @state() private stripeMounting = false
  /** The Payment Element is on screen. */
  @state() private stripeMounted = false
  /** The form, the shipping or the cart changed under a mounted Element. */
  @state() private stripeStale = false
  /** Paid or pending in this opening: never offer to pay again. */
  @state() private stripeSettled = false
  /** Stripe is confirming right now — one press, not two. */
  @state() private stripePaying = false
  /** Stripe has PAINTED its form: until then the panel says it is loading. */
  @state() private stripeReady = false
  private stripeMountedFor: string | null = null
  private stripeMountedKey: string | null = null
  /** The checkout the mounted PaymentIntent pays for. */
  private stripeCheckoutId: string | null = null
  private stripeElement: StripeElementHandle | null = null
  /**
   * The shipping the customer picked INSIDE the Qliro widget, as Qliro
   * reports it. Qliro owns that choice in the modes where it shows a picker,
   * so while Qliro is the method the summary follows it instead of our own
   * preselected rate. Null until Qliro reports one — in `Vio rate as an order
   * line` it never does, and our rate is the one Qliro charges.
   */
  @state() private qliroShipping: { ref?: string; price?: number } | null = null
  /**
   * Set while this page load is showing the outcome of an embedded checkout's
   * confirmation redirect (Kustom, Qliro, Walley). While set, nothing may start
   * a new payment.
   *
   * The return handler selects the method so the panel has something to show,
   * and only THEN asks the provider whether the order was paid. Selecting is a
   * state change; the render it schedules runs `updated()` → `mount*IfNeeded()`
   * long before the provider answers, and in a fresh page load there is no
   * mounted order to stop it — so every return created a new backend checkout
   * and a new provider order for a cart that had just been paid. Not a race
   * that needs a slow network: a microtask always beats a round trip.
   * Reproduced in `vio-checkout.return.dom.test.ts` before this existed.
   *
   * Cleared when the checkout closes: reopening it is a fresh checkout.
   */
  private returningFrom: PaymentMethod | null = null
  /** Redirecting to the Stripe / Vipps hosted page. */
  @state() private stripeLoading = false
  @state() private vippsLoading = false
  @state() private form: CheckoutAddress = {
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    address: '',
    postalCode: '',
    city: '',
  }
  /** In-flight guard for loadAvailablePaymentMethods. */
  private loadingPaymentMethods = false
  /**
   * The «Rabattkode» field of the summary (wherever discount codes are on for
   * the page — `discountFieldEnabled`), about the cart this checkout pays. It
   * follows the cart: a code that goes on or comes off — here, in the cart's
   * own field, or by the page — draws the summary again.
   */
  private readonly discountField = new DiscountField({
    host: this,
    sponsorIds: () => (this.checkoutState?.sponsorId ? [this.checkoutState.sponsorId] : []),
  })
  /**
   * Keyboard and focus while open: Escape closes — not while a payment is
   * in flight — Tab stays inside, focus returns to the opener.
   */
  private readonly dialogFocus = new DialogFocus({
    host: this,
    container: () => this.renderRoot.querySelector<HTMLElement>('.modal'),
    close: () => this.close(),
    canClose: () => !this.paymentInFlight,
  })
  /** Phones: the page behind is locked, and the sheet closes by pulling the bar or the top bar down — not mid-payment. */
  private readonly bottomSheet = new BottomSheet({
    host: this,
    sheet: () => this.renderRoot.querySelector<HTMLElement>('.modal'),
    backdrop: () => this.renderRoot.querySelector<HTMLElement>('.backdrop'),
    dragZones: '.handle, .topbar',
    close: () => this.close(),
    canClose: () => !this.paymentInFlight,
  })
  /**
   * What comes into the open checkout comes in softly, as in the cart
   * (Angelo, 2026-12-11; ../soft-entrance.ts): a line of the order — the gift
   * —, a discount row, the shipping options, a notice or an error open to
   * their height and fade in; the ways to pay and a line's new price only
   * fade in. Never a payment provider's own frame, nor the screens that
   * replace the whole checkout.
   */
  private readonly entrance = new SoftEntrance({
    root: () => this.renderRoot,
    rows: CHECKOUT_ENTERING_ROWS,
    marks: CHECKOUT_ENTERING_MARKS,
    skip: CHECKOUT_NOT_ENTERING,
  })
  /** A payment is being started or confirmed right now: the overlay must not close under it. */
  private get paymentInFlight(): boolean {
    return (
      this.stripePaying ||
      this.stripeLoading ||
      this.vippsLoading ||
      this.klarnaAuthorizing ||
      this.applePayInProgress
    )
  }
  /**
   * Whether a load has COMPLETED, either way. `availableMethods === null`
   * cannot tell "not asked yet" from "asked and failed", and rendering every
   * button while we still do not know shows methods the channel may not have
   * enabled — a shopper can click one that is not there.
   */
  @state() private paymentMethodsResolved = false
  /** Guards `autoSelectSoleMethod` to ONE attempt per opening — see there. */
  private autoSelectAttempted = false
  /** In-flight + attempted guards for loadAvailableShippings (change events
   * fire per keystroke — without these, typing an address hammers the API). */
  private loadingShippings = false
  private shippingsAttempted = false
  /**
   * The cart's products cannot ship together (see `someLineShipsOnItsOwn`).
   * While set, no payment can start and the payment step says why.
   */
  @state() private shippingBlocked = false
  /** The opening whose shippings have been answered for — see
   * `shippingsSettled`. */
  @state() private shippingsReadyFor: string | null = null

  private boundOnQliroEvent = (e: Event): void => {
    const event = (e as CustomEvent<any>).detail
    if (!event) return
    if (event.type === 'shipping-price-changed' && typeof event.price === 'number') {
      this.qliroShipping = { ...(this.qliroShipping ?? {}), price: event.price }
    } else if (event.type === 'shipping-changed') {
      const shipping = event.shipping ?? {}
      const ref = shipping.method ?? shipping.merchantReference ?? shipping.MerchantReference
      const price =
        typeof shipping.price === 'number'
          ? shipping.price
          : this.availableShippingsList.find((o) => o.id === String(ref))?.priceMajor
      this.qliroShipping = {
        ...(this.qliroShipping ?? {}),
        ...(ref != null ? { ref: String(ref) } : {}),
        ...(typeof price === 'number' ? { price } : {}),
      }
    }
  }

  private boundOnCheckoutChange = (e: Event): void => {
    const detail = (e as CustomEvent<CheckoutChangeDetail>).detail
    const prevSponsorId = this.checkoutState?.sponsorId
    const sponsorChanged = !prevSponsorId || prevSponsorId !== detail.state?.sponsorId
    this.checkoutState = detail.state
    this.items = Vio.checkout.items
    // Re-check vendor availability when the sponsor changes (state changes fire
    // on every selection — refetching each time hammers the backend).
    //
    // The condition is "not resolved yet", NOT "availableMethods is null":
    // null also means "asked and failed", and `setAddress` emits on every
    // KEYSTROKE in the address form. One transient failure of the methods
    // lookup used to turn every subsequent keypress into a full refresh of
    // methods, shippings, Apple Pay and Klarna — for the rest of the session.
    // Same hammering shape as the mount loop of 2026-09-08, one layer up.
    if (this.checkoutState) {
      if (sponsorChanged || !this.paymentMethodsResolved) {
        // A different sponsor is a different channel: what it offers has to be
        // asked again, so the previous answer stops counting as resolved.
        if (sponsorChanged) this.paymentMethodsResolved = false
        void this.refreshApplePay()
        void this.refreshKlarna()
        void this.loadAvailablePaymentMethods()
        void this.loadAvailableShippings()
      } else if (!this.shippingsAttempted) {
        void this.loadAvailableShippings()
      }
    } else {
      this.applePayAvailable = false
      this.klarnaAvailable = false
      this.orderConfirmed = false
      this.providerReceipt = null
      this.confirmedMethod = null
      this.confirmedOrder = null
      this.paymentError = null
      this.paymentNotice = null
      this.verifyingReturn = null
      this.confirmedCheckoutId = null
      this.orderSponsor = null
      this.sponsorBootstrapAsked = false
      this.express = false
      this.availableMethods = null
      this.offeredMethodInfo = null
      this.paymentMethodsResolved = false
      this.autoSelectAttempted = false
      this.returningFrom = null
      // The next opening asks again: the cart may have changed meanwhile.
      this.shippingBlocked = false
      this.unmountKlarna()
      // The embedded widgets go with the checkout they were opened for, as
      // "Endre" already does. Kept, the "already mounted" guard reused them on
      // the next open — with the order they were created for: Alan
      // (2026-09-14) closed with the X, changed the cart, reopened, and Qliro
      // still asked for the old total. Paying there charges the old cart.
      this.unmountKustom()
      this.unmountQliro()
      this.unmountWalley()
      this.unmountNexi()
      this.unmountAdyen()
      this.adyenSettled = false
      this.unmountStripe()
      this.stripeSettled = false
    }
  }

  private boundOnPaymentComplete = (e: Event): void => {
    const detail = (
      e as CustomEvent<{ method: string; state?: { sponsorId: number }; result: unknown }>
    ).detail
    // Klarna (after server order creation) and Apple Pay (after the sheet
    // authorizes) both reach the same confirmation drawer. Other methods
    // (Vipps/Card) confirm via the plain CTA, not this event.
    if (detail.method !== 'klarna' && detail.method !== 'apple-pay') return
    const sponsorId = detail.state?.sponsorId ?? this.checkoutState?.sponsorId
    if (sponsorId == null) return
    this.confirmOrder(detail.method as PaymentMethod, sponsorId, detail.result)
  }

  private boundOnPaymentError = (e: Event): void => {
    const detail = (e as CustomEvent<{ method: string; error: string }>).detail
    if (typeof console !== 'undefined') {
      console.warn('[VioCheckout] payment-error:', detail.method, detail.error)
    }
    // Klarna's own reason stays on screen while that flow is being
    // stabilised (see the manager). The others — Apple Pay's sheet failing
    // to start — get the shopper's sentence; the raw text is above.
    this.paymentError =
      detail.method === 'klarna'
        ? `Klarna-betalingen kunne ikke fullføres: ${detail.error}`
        : friendlyPaymentError(detail.error, detail.method)
    // A redirect failure lands with the overlay closed — open it so the error
    // is visible rather than silently dropping the user on the home page.
    this.open = true
  }

  static override styles = [
    css`
    :host { display: contents; }
    .backdrop {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.5);
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.25s ease;
      z-index: 999;
    }
    :host([open]) .backdrop { opacity: 1; pointer-events: auto; }

    .modal {
      position: fixed;
      inset: 0;
      background: var(--vio-color-surface, #fff);
      transform: translateY(100%);
      transition: transform 0.35s cubic-bezier(0.32, 0.72, 0, 1);
      display: flex;
      flex-direction: column;
      font-family: var(--vio-font-sans, -apple-system, sans-serif);
      color: var(--vio-color-text, #0a0a0a);
      z-index: 1000;
      overflow-y: auto;
    }
    :host([open]) .modal { transform: translateY(0); }
    /* Focus lands on the panel itself only as a fallback — no ring for it. */
    .modal:focus { outline: none; }

    /* Confirmation drawer — compact bottom sheet, not the full-screen overlay. */
    .modal.as-drawer {
      inset: auto 0 0 0;
      height: auto;
      max-height: 88vh;
      max-width: 460px;
      margin: 0 auto;
      border-radius: var(--vio-radius-xl, 16px) var(--vio-radius-xl, 16px) 0 0;
      box-shadow: 0 -8px 32px rgba(0, 0, 0, 0.18);
    }
    .modal.as-drawer .handle {
      display: flex;
      justify-content: center;
      padding: 10px 0 4px;
      flex-shrink: 0;
    }
    .modal.as-drawer .handle::before {
      content: '';
      width: 40px;
      height: 4px;
      background: var(--vio-color-border, #e5e5e5);
      border-radius: var(--vio-radius-sm, 2px);
    }

    /* Express (Apple Pay-style): right-side drawer, like the cart. Slides in
       from the right instead of the full-screen overlay. */
    .modal.as-side {
      inset: 0 0 0 auto;
      width: min(var(--vio-checkout-width, 440px), 100%);
      max-width: var(--vio-checkout-width, 440px);
      transform: translateX(100%);
      border-radius: 0;
      box-shadow: -8px 0 24px rgba(0, 0, 0, 0.1);
    }
    :host([open]) .modal.as-side { transform: translateX(0); }

    /* Desktop: the checkout ALWAYS lives as a right-side panel (like the cart,
       product detail and express drawer) — never a full-width overlay. The
       confirmation stays in that panel too: a centered card jumped out of the
       panel the shopper was in and looked like the phone layout (Angelo,
       2026-09-16). */
    @media (min-width: 601px) {
      .modal {
        inset: 0 0 0 auto;
        width: min(var(--vio-checkout-width, 440px), 100%);
        max-width: var(--vio-checkout-width, 440px);
        transform: translateX(100%);
        border-radius: 0;
        box-shadow: -8px 0 24px rgba(0, 0, 0, 0.1);
      }
      :host([open]) .modal { transform: translateX(0); }
    }
    @media (max-width: 600px) {
      /* On phones, keep it a bottom sheet for reachability. */
      .modal.as-side {
        inset: auto 0 0 0;
        width: 100%;
        max-width: none;
        height: 92vh;
        transform: translateY(100%);
        border-radius: var(--vio-radius-xl, 16px) var(--vio-radius-xl, 16px) 0 0;
      }
      :host([open]) .modal.as-side { transform: translateY(0); }
    }

    /* Phones: the confirmation is a compact bottom sheet, as tall as it needs. */
    @media (max-width: 600px) {
      .modal.as-confirm {
        height: auto;
        max-height: 88vh;
      }
    }

    .handle { display: none; }

    /* Mobile: bottom sheet with rounded top + drag handle. */
    @media (max-width: 600px) {
      .modal {
        top: auto;
        height: 92vh;
        border-radius: var(--vio-radius-xl, 16px) var(--vio-radius-xl, 16px) 0 0;
        box-shadow: 0 -8px 24px rgba(0, 0, 0, 0.08);
        overscroll-behavior: contain;
      }
      /* Pulled down to close (bottom-sheet.ts): the browser must not take the gesture for a scroll. */
      .handle, .topbar { touch-action: none; }
      .handle {
        display: flex;
        justify-content: center;
        padding: 10px 0 4px;
        flex-shrink: 0;
      }
      .handle::before {
        content: '';
        width: 40px;
        height: 4px;
        background: var(--vio-color-border, #e5e5e5);
        border-radius: var(--vio-radius-sm, 2px);
      }
    }

    .topbar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 20px var(--vio-space-lg, 24px);
      border-bottom: 1px solid var(--vio-color-border, #e5e5e5);
      position: sticky;
      top: 0;
      background: var(--vio-color-surface, #fff);
      z-index: 1;
    }
    .heading {
      font-family: var(--vio-font-serif, Georgia, serif);
      font-size: 24px;
      font-weight: 400;
      margin: 0;
    }
    .topbar-title {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 0;
    }
    /* Who the shopper buys from — the checkout's sponsor, compact under the heading. */
    .topbar-sponsor {
      margin: 0;
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      line-height: 1.3;
      color: var(--vio-color-text-secondary, #666);
    }
    .topbar-sponsor-logo {
      display: block;
      width: auto;
      height: 18px;
      max-width: 120px;
      object-fit: contain;
    }
    .topbar-sponsor-name {
      color: var(--vio-color-text, #0a0a0a);
      font-weight: 600;
    }
    .close {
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
      max-width: 720px;
      margin: 0 auto;
      width: 100%;
      padding: 56px var(--vio-space-lg, 24px) 80px;
      box-sizing: border-box;
    }
    .section { margin-bottom: 56px; }
    .section-label {
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: var(--vio-tracking-label, 0.1em);
      color: var(--vio-color-accent, #c14a3b);
      margin-bottom: 12px;
      font-weight: 500;
    }
    .section-heading {
      font-family: var(--vio-font-serif, Georgia, serif);
      font-size: 28px;
      margin: 0 0 var(--vio-space-lg, 24px);
      font-weight: 400;
      line-height: 1.2;
    }

    .form-row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: var(--vio-space-md, 16px);
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: 6px;
      margin-bottom: var(--vio-space-md, 16px);
    }
    .field label {
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: var(--vio-tracking-label, 0.1em);
      color: var(--vio-color-text-secondary, #666);
      font-weight: 500;
    }
    .field input {
      padding: 12px 0;
      border: none;
      border-bottom: 1px solid var(--vio-color-border, #e5e5e5);
      font-size: 16px;
      font-family: inherit;
      color: inherit;
      background: transparent;
      outline: none;
      transition: border-color 0.15s;
    }
    .field input:focus { border-bottom-color: var(--vio-color-text, #0a0a0a); }
    .field input[aria-invalid='true'] { border-bottom-color: var(--vio-color-accent, #c14a3b); }
    .field-error { margin-top: 4px; font-size: 12px; color: var(--vio-color-accent, #c14a3b); }

    .payment-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: var(--vio-space-md, 16px);
    }
    /* Shown until we know which methods the channel offers. Rendering every
       button meanwhile would let a shopper click one that is not enabled. */
    .payment-loading {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 20px 0;
      font-size: 13px;
      color: var(--vio-color-text-secondary, #666);
    }
    .payment-spinner {
      width: 14px;
      height: 14px;
      border: 2px solid var(--vio-color-border, #e5e5e5);
      border-top-color: var(--vio-color-text-secondary, #666);
      border-radius: 50%;
      animation: vio-payment-spin 0.7s linear infinite;
    }
    @keyframes vio-payment-spin {
      to { transform: rotate(360deg); }
    }
    @media (prefers-reduced-motion: reduce) {
      .payment-spinner { animation: none; }
    }
    /* Back from a payment page: only this until we know. */
    .verifying {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      gap: 10px;
      padding: 56px 16px;
    }
    .verifying-spinner {
      width: 28px;
      height: 28px;
      border: 3px solid var(--vio-color-border, #e5e5e5);
      border-top-color: var(--vio-color-accent, #c14a3b);
      border-radius: 50%;
      animation: vio-payment-spin 0.8s linear infinite;
    }
    .verifying-text {
      margin: 6px 0 0;
      font-size: 15px;
      font-weight: 600;
      color: var(--vio-color-text, #1a1a1a);
    }
    .verifying-hint {
      margin: 0;
      font-size: 13px;
      color: var(--vio-color-text-secondary, #666);
    }
    .verifying-cancel {
      margin-top: 6px;
      padding: 10px 22px;
      border-radius: 999px;
      border: 1px solid var(--vio-color-border, #e5e5e5);
      background: #fff;
      color: var(--vio-color-text, #1a1a1a);
      font: inherit;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
    }
    @media (prefers-reduced-motion: reduce) {
      .verifying-spinner { animation: none; }
    }
    .payment-btn {
      padding: 20px;
      background: #fff;
      border: 1px solid var(--vio-color-border, #e5e5e5);
      cursor: pointer;
      font-family: inherit;
      font-size: 14px;
      font-weight: 500;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      transition: border-color 0.15s, background 0.15s;
      color: var(--vio-color-text, #0a0a0a);
    }
    .payment-btn:hover:not(:disabled) {
      border-color: var(--vio-color-text, #0a0a0a);
      background: var(--vio-color-surface-hover, #fafafa);
    }
    .payment-btn:disabled {
      cursor: not-allowed;
      opacity: 0.45;
      pointer-events: none;
    }
    .payment-btn.primary {
      background: var(--vio-color-text, #0a0a0a);
      color: var(--vio-color-text-on-primary, #fff);
      grid-column: 1 / -1;
      border-color: var(--vio-color-text, #0a0a0a);
      padding: 22px;
      font-weight: 600;
    }
    .payment-btn.primary:hover:not(:disabled) { background: #222; border-color: #222; }
    .payment-btn[aria-pressed='true'] {
      border-color: var(--vio-color-accent, #c14a3b);
    }
    /* Klarna Payments — inline widget panel, shown once Klarna is selected. */
    .klarna-panel {
      grid-column: 1 / -1;
      display: flex;
      flex-direction: column;
      gap: 12px;
      margin-top: 4px;
    }
    /* Klarna remembers the customer's preferred payment_method_category
     * server-side across sessions/browsers — exposing a category-switcher
     * chip UI on top of that just confuses users. Hidden per Alan's
     * 2026-08-18 cross-browser investigation; the switching logic (onKlarnaCategory)
     * stays wired for when/if this becomes configurable again. */
    .klarna-cats {
      display: none !important;
    }
    .klarna-cat {
      flex: 1 1 auto;
      padding: 8px 12px;
      border: 1px solid var(--vio-color-border, #ddd);
      border-radius: var(--vio-radius-lg, 8px);
      background: #fff;
      font-size: 13px;
      cursor: pointer;
    }
    .klarna-cat.active {
      border-color: var(--vio-color-text, #111);
      background: var(--vio-color-surface-2, #f6f6f6);
      font-weight: 600;
    }
    .klarna-widget {
      min-height: 48px;
    }
    .express-summary {
      display: flex;
      flex-direction: column;
      gap: 6px;
      margin-bottom: 16px;
    }
    /* Shipping selector (express) — Standard / Express options. */
    .ship-select { display: flex; flex-direction: column; gap: 8px; }
    .nexi-ship { margin-bottom: 12px; }
    .ship-opt {
      display: flex; align-items: center; justify-content: space-between; gap: 12px;
      padding: 12px 14px; border: 1px solid var(--vio-color-border, #ddd);
      border-radius: var(--vio-radius-lg, 8px); background: #fff; cursor: pointer; font-family: inherit;
      text-align: left;
    }
    .ship-opt.active {
      border-color: var(--vio-color-text, #111);
      background: var(--vio-color-surface-2, #f6f6f6);
    }
    .ship-opt:disabled { opacity: 0.6; cursor: default; }
    .ship-meta { display: flex; flex-direction: column; gap: 2px; }
    .ship-meta b { font-weight: 600; font-size: 13px; }
    .ship-meta span { color: var(--vio-color-text-secondary, #666); font-size: 12px; }
    .ship-price { font-weight: 600; font-size: 13px; }
    .payment-error {
      grid-column: 1 / -1;
      padding: 12px 16px;
      background: #fdecea;
      border: 1px solid var(--vio-color-accent, #c14a3b);
      border-radius: var(--vio-radius-lg, 8px);
      font-size: 13px;
      color: var(--vio-color-accent, #c14a3b);
      text-align: center;
    }
    .payment-notice {
      grid-column: 1 / -1;
      padding: 12px 16px;
      background: #f4f4f2;
      border: 1px solid var(--vio-color-border, #ddd);
      border-radius: var(--vio-radius-lg, 8px);
      font-size: 13px;
      color: var(--vio-color-text, #1a1a1a);
      text-align: center;
    }
    /* "Betal" CTA — sits full-width below the method grid once a method is
       picked. Reuses .payment-btn.primary (its grid-column spans the row). */
    .complete-cta {
      width: 100% !important;
      box-sizing: border-box !important;
      margin-top: 8px;
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      text-align: center !important;
    }

    /* Order confirmation — compact, shown inside the drawer. */
    .confirmation {
      padding: 8px 0 28px;
      display: flex;
      flex-direction: column;
      gap: 20px;
    }
    .confirm-head {
      display: flex;
      align-items: center;
      gap: 16px;
    }
    .confirm-details {
      margin: 0;
      display: flex;
      flex-direction: column;
      border: 1px solid var(--vio-color-border, #eee);
      border-radius: var(--vio-radius-lg, 8px);
    }
    .confirm-details > div {
      display: flex;
      justify-content: space-between;
      gap: 16px;
      padding: 10px 14px;
      font-size: 13px;
    }
    .confirm-details > div + div { border-top: 1px solid var(--vio-color-border, #eee); }
    .confirm-details dt { color: var(--vio-color-text-secondary, #666); white-space: nowrap; }
    .confirm-details dd.ref { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-weight: 500; font-size: 12px; }
    .confirm-details dd {
      margin: 0;
      font-weight: 600;
      text-align: right;
      font-variant-numeric: tabular-nums;
      word-break: break-all;
    }
    .confirm-label {
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: var(--vio-tracking-label, 0.1em);
      color: var(--vio-color-text-secondary, #666);
    }
    .confirm-line {
      display: grid;
      grid-template-columns: 56px 1fr auto;
      gap: 12px;
      align-items: center;
    }
    .confirm-thumb {
      width: 56px;
      height: 56px;
      object-fit: cover;
      background: var(--vio-color-surface-muted, #f2f2f2);
      display: block;
    }
    .confirm-line-name { display: flex; flex-direction: column; gap: 2px; font-size: 14px; }
    .confirm-line-name small { font-size: 11px; color: var(--vio-color-text-secondary, #666); }
    .confirm-line-price { font-size: 14px; font-weight: 600; }
    .confirm-check {
      flex-shrink: 0;
      width: 48px;
      height: 48px;
      border-radius: 50%;
      background: var(--vio-confirm-check-bg, #2e7d32);
      color: #fff;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 24px;
      line-height: 1;
    }
    .confirm-title {
      font-family: var(--vio-font-serif, Georgia, serif);
      font-size: var(--vio-confirm-title-size, 24px);
      font-weight: var(--vio-confirm-title-weight, 400);
      margin: 0;
    }
    /* The brand the order is with: its logo over the thanks, its name in it. */
    .confirm-brand { display: flex; align-items: center; }
    .confirm-brand-logo {
      display: block;
      width: auto;
      height: var(--vio-confirm-logo-height, 40px);
      max-width: var(--vio-confirm-logo-max-width, 220px);
      object-fit: contain;
    }
    .confirm-sponsor {
      font-size: var(--vio-confirm-text-size, 14px);
      line-height: 1.4;
      color: var(--vio-color-text, #0a0a0a);
      margin: 4px 0 0;
    }
    .confirm-sponsor strong { font-weight: 600; }
    .confirm-text {
      font-size: 14px;
      color: var(--vio-color-text-secondary, #666);
      line-height: 1.5;
      margin: 4px 0 0;
    }
    .confirm-order-id {
      font-size: 13px;
      color: var(--vio-color-text-secondary, #666);
    }
    .confirm-order-id b {
      color: var(--vio-color-text, #0a0a0a);
      font-variant-numeric: tabular-nums;
    }
    .confirm-summary {
      display: flex;
      flex-direction: column;
      gap: 12px;
      font-size: 13px;
    }
    .confirm-close {
      width: 100%;
      border: none;
      background: var(--vio-color-text, #0a0a0a);
      color: var(--vio-color-text-on-primary, #fff);
      padding: 16px 48px;
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: var(--vio-tracking-label, 0.1em);
      font-weight: 600;
      cursor: pointer;
      font-family: inherit;
      margin-top: 16px;
    }
    .confirm-close:hover { background: #222; }

    .order-summary {
      background: var(--vio-color-surface-muted, #f2f2f2);
      padding: var(--vio-space-lg, 24px);
      margin-top: var(--vio-space-xl, 32px);
    }
    .order-line {
      display: grid;
      grid-template-columns: 56px 1fr auto;
      gap: 12px;
      padding: 8px 0;
      align-items: center;
    }
    .order-line-img {
      aspect-ratio: 1;
      background: #fff;
      overflow: hidden;
    }
    .order-line-img img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .order-line-meta { font-size: 13px; }
    .order-line-meta b { display: block; }
    .order-line-meta span {
      color: var(--vio-color-text-secondary, #666);
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: var(--vio-tracking-label, 0.1em);
    }
    .order-line-price { font-weight: 700; font-size: 14px; }
    .order-row {
      display: flex;
      justify-content: space-between;
      padding: 8px 0;
      font-size: 14px;
    }
    .order-row.total {
      border-top: 1px solid var(--vio-color-border-default, #ccc);
      margin-top: var(--vio-space-sm, 8px);
      padding-top: var(--vio-space-md, 16px);
      font-weight: 700;
      font-size: 16px;
    }

    @media (max-width: 600px) {
      .form-row { grid-template-columns: 1fr; gap: 0; }
      .payment-grid { grid-template-columns: 1fr; }
      .body { padding: 32px var(--vio-space-lg, 24px) 64px; }
    }
    /* Under the summary's total: why a cart of a gift alone cannot be paid for. */
    .summary-note {
      margin: var(--vio-space-sm, 8px) 0 0;
      font-size: 13px;
      line-height: 1.35;
    }
    /* The «Rabattkode» field sits between the lines and the rows. */
    .order-summary .discount-field { margin-top: var(--vio-space-md, 16px); }
    .order-summary .discount-field + .order-row,
    .order-summary .discount-error + .order-row { margin-top: 0 !important; }
  `,
    discountStyles,
    discountFieldStyles,
    vippsOnlyStyles,
    promotionHintStyles,
  ]

  override connectedCallback(): void {
    super.connectedCallback()
    this.discountField.connect()
    void this.loadVippsButton()
    this.checkoutState = Vio.checkout.currentState
    this.items = Vio.checkout.items
    Vio.checkout.addEventListener('change', this.boundOnCheckoutChange)
    Vio.checkout.addEventListener('payment-complete', this.boundOnPaymentComplete)
    Vio.checkout.addEventListener('payment-error', this.boundOnPaymentError)
    Vio.checkout.addEventListener('qliro-event', this.boundOnQliroEvent)
    if (this.checkoutState) {
      void this.refreshApplePay()
      void this.refreshKlarna()
      void this.loadAvailablePaymentMethods()
    }
    // Klarna redirect-return first: it must consume its pending context and
    // create the order BEFORE the generic return check runs.
    void Vio.checkout.resumeKlarnaReturn()
    // Landing back from a Stripe/Vipps/Klarna redirect? Verify, then confirm.
    void this.checkReturnPaymentStatus()
    // Reattached after a removal: disconnectedCallback unmounted the widgets
    // and updated() skips mounting while detached, so look again now.
    this.requestUpdate()
    this.stopCtaClicks?.()
    this.stopCtaClicks = trackCtaClicks(this, 'checkout', this.ctaContext)
  }

  /**
   * Detect the redirect return from a hosted payment page (Stripe / Vipps /
   * Klarna): the return URL carries vio_payment/vio_method/vio_sponsor. On
   * success: clear that sponsor's cart, show the confirmation drawer, emit
   * vio:payment-success (analytics/host hooks) and scrub the URL params.
   */
  /** Backend checkout statuses that mean the payment went through. */
  private static readonly PAID_STATUSES = new Set([
    'paid', 'completed', 'complete', 'success', 'succeeded', 'confirmed', 'captured',
  ])

  /** Statuses that mean the payment definitively did NOT go through. */
  private static readonly FAILED_STATUSES = new Set([
    'failed', 'cancelled', 'canceled', 'rejected', 'declined', 'expired', 'aborted',
    'terminated', 'error', 'voided', 'unpaid',
  ])

  /**
   * Shown instead of the payment step when the cart's products cannot ship
   * together. Angelo, 2026-09-16: block the purchase rather than sell it
   * without shipping, or with a rate that does not fit every product.
   */
  private static readonly SHIPPING_BLOCKED_MESSAGE =
    'Produktene i handlekurven kan ikke sendes sammen. Fjern ett av dem for å fullføre kjøpet.'

  /** The payment may or may not have gone through, and we could not find out. */
  private static readonly RETURN_UNVERIFIED_MESSAGE =
    'Vi kunne ikke bekrefte betalingen. Handlekurven er uendret — prøv igjen, eller kontakt support hvis du ble belastet.'

  /** Waits between GetCheckout attempts — PSP webhooks (Vipps especially) can
   * land seconds after the shopper is redirected back, so a single immediate
   * check misreads a successful charge as unpaid. ~20s total. */
  private static readonly RETURN_VERIFY_DELAYS_MS = [0, 2000, 4000, 6000, 8000]

  /** Vipps polling cadence — up to 2 minutes. Its webhook can lag well behind
   * the redirect; this window was verified against a live checkout. */
  private static readonly VIPPS_STATUS_MAX_ATTEMPTS = 24
  private static readonly VIPPS_STATUS_DELAY_MS = 5000

  /**
   * Vipps redirects to our return URL the same way on cancel as on success —
   * the URL alone can't tell them apart, and the generic checkout status can
   * lag behind Vipps' own webhook. Poll Vipps' own state directly instead:
   * AUTHORIZED confirms, CREATED means still processing (keep polling),
   * anything else (including an unrecognized state) is treated as failed —
   * fail-closed by default rather than guessing.
   */
  /** Vipps' own button when its script answers; our orange one otherwise. */
  private async loadVippsButton(): Promise<void> {
    this.vippsOfficial = await ensureVippsButton()
  }

  private async pollVippsStatus(
    checkoutId: string,
    sponsorId: number,
  ): Promise<{
    outcome: 'paid' | 'failed' | 'pending' | 'duplicate' | 'cancelled' | 'market' | 'cart-changed'
    sawStatus: boolean
  }> {
    let sawStatus = false
    for (let attempt = 0; attempt < VioCheckout.VIPPS_STATUS_MAX_ATTEMPTS; attempt++) {
      if (attempt > 0) {
        // «Avbryt» wakes this sleep at once.
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, VioCheckout.VIPPS_STATUS_DELAY_MS)
          this.wakeVippsPoll = () => {
            clearTimeout(timer)
            resolve()
          }
        })
        this.wakeVippsPoll = null
      }
      if (this.vippsWaitCancelled) return { outcome: 'cancelled', sawStatus }
      try {
        const vippsStatus = await Vio.checkout.getVippsStatus(checkoutId, sponsorId || undefined)
        // Given up while the read was out: what it says no longer matters.
        if (this.vippsWaitCancelled) return { outcome: 'cancelled', sawStatus }
        const state = String(vippsStatus?.state ?? '').toUpperCase()
        sawStatus = true
        // The cart was paid through another checkout (another tab): not a failure.
        if (vippsStatus?.duplicate_of) return { outcome: 'duplicate', sawStatus }
        // The address Vipps handed over is outside the countries of the brand's
        // promotion or free shipping (ADR-0044/0045): Commerce released the
        // reservation and made no order — said as such, the cart kept.
        if (state === 'PROMOTION_MARKET_MISMATCH') return { outcome: 'market', sawStatus }
        // The payment was authorized for another cart than the one there is
        // now (a unit added while the shopper was in the app): Commerce made
        // no order and cancelled the authorization — said as such.
        if (state === 'CART_CHANGED' || state === 'ORDER_AMOUNT_MISMATCH') return { outcome: 'cart-changed', sawStatus }
        if (state === 'AUTHORIZED') return { outcome: 'paid', sawStatus }
        if (state === 'CREATED') continue
        return { outcome: 'failed', sawStatus }
      } catch (err) {
        // The same refusal as a coded error of the status call: as above.
        if (discountReasonOfError(err) === 'PROMOTION_MARKET_MISMATCH') return { outcome: 'market', sawStatus: true }
        if (typeof console !== 'undefined') {
          console.warn('[VioCheckout] GetVippsStatus attempt failed:', err)
        }
      }
    }
    // Exhausted every attempt without a definitive state — honestly "still
    // processing", not a fabricated failure (Vipps' webhook may still land
    // and the backend order still get created).
    return { outcome: 'pending', sawStatus }
  }

  /** Shared outcome handler for both the generic (GetCheckout) and the
   * Vipps-specific (GetVippsStatus) return-verification paths. `paidCheckout`
   * is the GetCheckout answer that said "paid", when there was one: the
   * receipt is read from it instead of asking again. */
  private applyReturnOutcome(
    outcome: 'paid' | 'failed' | 'pending' | 'duplicate' | 'market' | 'cart-changed',
    sawStatus: boolean,
    vioMethod: string,
    sponsorId: number,
    checkoutId: string,
    paidCheckout?: unknown,
  ): void {
    if (outcome === 'paid') {
      // Named while the cart still can: clearing it takes its sponsorName.
      this.setOrderSponsor(sponsorId, checkoutId)
      if (sponsorId > 0) Vio.cart.clearSponsorCart(sponsorId)
      this.confirmedOrder = {
        items: [],
        currency: getGlobalCurrency(),
        total: 0,
      }
      this.confirmedMethod = vioMethod as PaymentMethod
      this.orderConfirmed = true
      this.open = true
      void this.fillOrderNumber(checkoutId, sponsorId)
      // The cart is gone (cleared just above, or never in this tab): the
      // lines, the shipping and the total come from the checkout.
      void this.fillReceiptFromCheckout(checkoutId, sponsorId, paidCheckout)
      // `returned`: the cart of this tab is not the paid one — analytics reads it from the checkout.
      void this.emitPaymentSuccess(
        { method: vioMethod, sponsorId, orderId: checkoutId, returned: true },
        checkoutId,
        sponsorId,
      )
    } else if (outcome === 'duplicate') {
      this.paymentError = CART_PAID_MESSAGE
      this.open = true
    } else if (outcome === 'market') {
      // No order, nothing charged (the reservation was released): why, with the
      // countries the brand's promotion is for — the cart stays as it was.
      const cart = sponsorId > 0 ? Vio.cart.getCart(sponsorId) : undefined
      const ctx = sponsorId > 0 ? marketRefusalContext(cart ?? { sponsorId }) : { markets: [], freeShipping: false }
      this.paymentError = promotionMarketText(ctx.markets, { freeShipping: ctx.freeShipping })
      this.open = true
      returnCancelled({ method: vioMethod, sponsorId, source: 'checkout', checkoutId })
    } else if (outcome === 'cart-changed') {
      this.paymentError = CART_CHANGED_WHILE_PAYING_MESSAGE
      this.open = true
      returnCancelled({ method: vioMethod, sponsorId, source: 'checkout', checkoutId })
    } else if (outcome === 'failed') {
      this.paymentError = 'Betalingen ble avbrutt eller feilet. Vennligst prøv igjen.'
      this.open = true
      returnCancelled({ method: vioMethod, sponsorId, source: 'checkout', checkoutId })
    } else if (sawStatus) {
      // Backend reachable but the checkout is still processing (webhook not
      // landed yet). Fail-closed: keep the cart, set expectations.
      this.paymentNotice =
        'Betalingen behandles fortsatt. Du får ordrebekreftelse på e-post når den er gjennomført. Handlekurven er uendret.'
      this.open = true
    } else {
      // Never got an answer from the backend: keep the cart, tell the user.
      this.paymentError = VioCheckout.RETURN_UNVERIFIED_MESSAGE
      this.open = true
    }
  }

  private async checkReturnPaymentStatus(): Promise<void> {
    if (typeof window === 'undefined' || !window.location || !window.location.search) return
    try {
      const urlParams = new URLSearchParams(window.location.search)
      // ONLY our own vio_* params — generic names like ?payment= belong to the
      // publisher's page and must never trigger our confirmation flow.
      const vioPayment = urlParams.get('vio_payment')
      const vioMethod = urlParams.get('vio_method') || 'stripe'
      const sponsorId = Number(urlParams.get('vio_sponsor') || 0)
      const checkoutId = urlParams.get('checkout_id') || ''
      // Vipps is handled below without needing vioPayment at all (it
      // re-verifies against Vipps directly, never trusts the URL) — so only
      // bail here when there's neither a payment param NOR a checkout to
      // check.
      // Nexi's third-party return (Vipps/Swish/MobilePay inside the widget):
      // Nexi sends the shopper back to the SAME page with ?paymentId=…. If it
      // is the session we remembered, re-open and re-mount on it — the widget
      // then finishes and fires payment-completed.
      const nexiPaymentId = nexiReturnPaymentId()
      const nexiPending = readNexiPending()
      if (nexiPaymentId && nexiPending && nexiPending.paymentId === nexiPaymentId) {
        this.nexiResumePaymentId = nexiPaymentId
        this.cleanReturnQueryParams(['paymentId'])
        if (!this.checkoutState && nexiPending.sponsorId) {
          try {
            Vio.checkout.open(nexiPending.sponsorId)
          } catch {
            /* noop */
          }
        }
        try {
          Vio.checkout.selectPaymentMethod('nexi')
        } catch {
          /* noop */
        }
        this.open = true
        return
      }

      // Kustom's round trip. The confirmation URL is
      // ?order_id=…&payment_processor=KUSTOM&checkout_id=… (the href is
      // query-less by contract); a purchase our validation callback refused
      // comes back as ?vio_payment=rejected&vio_method=kustom. The backend
      // completes a paid order as we read it; the browser confirms nothing.
      const kustomReturn = kustomReturnOutcome(urlParams)
      if (kustomReturn?.kind === 'rejected') {
        // The widget already told the shopper why. Cleaning the URL FIRST:
        // a reload must not repeat the notice as if it just happened.
        this.cleanReturnQueryParams([...KUSTOM_RETURN_QUERY_KEYS])
        this.kustomNotice = 'Bestillingen ble endret. Betalingen ble ikke gjennomført — prøv igjen.'
        return
      }
      if (kustomReturn?.kind === 'confirmation') {
        const kustomOrderId = kustomReturn.orderId
        // BEFORE open()/selectPaymentMethod(): both emit, and the render they
        // schedule must already see it — see `returningFrom`.
        this.returningFrom = 'kustom'
        this.setOrderSponsor(sponsorId, kustomReturn.checkoutId)
        if (!this.checkoutState) {
          const spIdToUse = this.returnSponsorOf(sponsorId, kustomReturn.checkoutId)
          if (spIdToUse) {
            try {
              Vio.checkout.open(spIdToUse)
            } catch {
              /* noop */
            }
          }
        }
        try {
          Vio.checkout.selectPaymentMethod('kustom')
        } catch {
          /* noop */
        }
        this.open = true
        this.verifyingReturn = 'Bekrefter betalingen…'
        // Before `Vio.init()` (Vev mounts the checkout first) the cart is not
        // there and the read has no key: reopen on it once init lands.
        if (!this.checkoutState) await this.reopenOnceInitialized(sponsorId, kustomReturn.checkoutId ?? '', 'kustom')
        // A reload must not read a used return twice.
        this.cleanReturnQueryParams([...KUSTOM_RETURN_QUERY_KEYS])
        try {
          const order = await this.readOnReturn(() =>
            Vio.checkout.getKustomOrder(
              kustomOrderId,
              this.checkoutState?.sponsorId,
              kustomReturn.checkoutId,
            ),
          )
          this.verifyingReturn = null
          if (order?.status === 'checkout_complete' && order.html_snippet) {
            // Kustom's own receipt, in the light DOM, projected into the
            // receipt view — which does not depend on the cart we clear.
            const spId = this.checkoutState?.sponsorId ?? 0
            // Kustom's `order` is its own (order_id, checkout_id are Kustom's):
            // Vio's checkout id comes from the return URL.
            this.showProviderReceipt('kustom', spId, order, kustomReturn.checkoutId)
            await this.updateComplete
            const container = this.lightContainer('vio-kustom-checkout-container', 'vio-kustom')
            Vio.checkout.renderKustomSnippet(container, order.html_snippet)
          } else {
            // Sent back, but Kustom does not call it paid: nothing to show
            // as a receipt, and nothing to charge again from here.
            this.paymentError = VioCheckout.RETURN_UNVERIFIED_MESSAGE
          }
        } catch (err) {
          this.verifyingReturn = null
          // The order may well be paid — offering to pay again is the one
          // thing this must not do. Same wording as the redirect methods.
          this.paymentError = VioCheckout.RETURN_UNVERIFIED_MESSAGE
          if (typeof console !== 'undefined') {
            console.warn('[VioCheckout] Kustom confirmation read failed:', err)
          }
        }
        return
      }

      if (!vioPayment && !checkoutId) return

      // Qliro's confirmation return: ?checkout_id=…&payment_processor=QLIRO
      // (the href is query-less by contract). Re-read the order BY CHECKOUT
      // and render Qliro's own receipt; the Commerce order is created
      // server-side by the push webhook, never from the browser.
      if (urlParams.get('payment_processor') === 'QLIRO' && checkoutId) {
        // BEFORE open()/selectPaymentMethod(): both emit, and the render they
        // schedule must already see it — see `returningFrom`.
        this.returningFrom = 'qliro'
        this.setOrderSponsor(sponsorId, checkoutId)
        if (!this.checkoutState) {
          const spIdToUse = this.returnSponsorOf(sponsorId, checkoutId)
          if (spIdToUse) {
            try {
              Vio.checkout.open(spIdToUse)
            } catch {
              /* noop */
            }
          }
        }
        try {
          Vio.checkout.selectPaymentMethod('qliro')
        } catch {
          /* noop */
        }
        // A return is not a fresh checkout: whatever the order turns out to be,
        // nothing here should offer to start paying again.
        this.autoSelectAttempted = true
        this.open = true
        this.verifyingReturn = 'Bekrefter betalingen…'
        // Before `Vio.init()` (Vev mounts the checkout first) the cart is not
        // there and the read has no key: reopen on it once init lands.
        if (!this.checkoutState) await this.reopenOnceInitialized(sponsorId, checkoutId, 'qliro')
        try {
          const order = await this.readOnReturn(() =>
            Vio.checkout.getQliroOrder(checkoutId, this.checkoutState?.sponsorId),
          )
          this.verifyingReturn = null
          if (order?.status === 'Completed') {
            // Qliro's own receipt is the one shown, not ours (Angelo,
            // 2026-09-15). It goes through showProviderReceipt, whose view does
            // not depend on the cart — clearing the cart is what took the
            // receipt away on 2026-09-08 and brought back the payment step.
            // No order is created meanwhile: mayStartEmbeddedPayment() is false
            // while a receipt is on screen. If Qliro sends no receipt, ours.
            const spId = this.checkoutState?.sponsorId ?? sponsorId ?? 0
            const result = { order: { orderId: order.order_id }, chargedTotal: order.total_price }
            this.qliroMountedOrderId = order.order_id
            if (order.html_snippet) {
              this.showProviderReceipt('qliro', spId, result, checkoutId)
              await this.updateComplete
              const container = this.lightContainer('vio-qliro-checkout-container', 'vio-qliro')
              Vio.checkout.renderKustomSnippet(container, order.html_snippet)
            } else {
              this.confirmOrder('qliro', spId, result, checkoutId)
            }
          } else if (order?.html_snippet) {
            // Not completed (OnHold, still InProcess): Qliro's own screen explains
            // that state better than we could.
            this.qliroMountedOrderId = order.order_id
            await this.updateComplete
            const container = this.lightContainer('vio-qliro-checkout-container', 'vio-qliro')
            if (container) {
              Vio.checkout.renderKustomSnippet(container, order.html_snippet)
            }
          }
        } catch (err) {
          this.verifyingReturn = null
          // The order may well be paid — offering to pay again is the one
          // thing this must not do. Same wording as the redirect methods.
          this.paymentError = VioCheckout.RETURN_UNVERIFIED_MESSAGE
          if (typeof console !== 'undefined') {
            console.warn('[VioCheckout] Qliro confirmation read failed:', err)
          }
        }
        this.cleanReturnQueryParams(['checkout_id', 'payment_processor'])
        return
      }

      // Walley's confirmation return: ?checkout_id=…&payment_processor=WALLEY
      // — the SAFETY-NET path (the primary success signal is the DOM event
      // handled inline by mountWalleyIfNeeded; this only fires if that event
      // was missed — tab backgrounded, page reload). Re-read the session BY
      // CHECKOUT and render Walley's own receipt.
      if (urlParams.get('payment_processor') === 'WALLEY' && checkoutId) {
        // BEFORE open()/selectPaymentMethod(): both emit, and the render they
        // schedule must already see it — see `returningFrom`.
        this.returningFrom = 'walley'
        this.setOrderSponsor(sponsorId, checkoutId)
        if (!this.checkoutState) {
          const spIdToUse = this.returnSponsorOf(sponsorId, checkoutId)
          if (spIdToUse) {
            try {
              Vio.checkout.open(spIdToUse)
            } catch {
              /* noop */
            }
          }
        }
        try {
          Vio.checkout.selectPaymentMethod('walley')
        } catch {
          /* noop */
        }
        this.open = true
        this.verifyingReturn = 'Bekrefter betalingen…'
        // Before `Vio.init()` (Vev mounts the checkout first) the cart is not
        // there and the read has no key: reopen on it once init lands.
        if (!this.checkoutState) await this.reopenOnceInitialized(sponsorId, checkoutId, 'walley')
        try {
          const order = await this.readOnReturn(() =>
            Vio.checkout.getWalleyOrder(checkoutId, this.checkoutState?.sponsorId),
          )
          this.verifyingReturn = null
          if (order?.html_snippet) {
            this.walleyMountedOrderId = order.order_id
            await this.updateComplete
            const container = this.lightContainer('vio-walley-checkout-container', 'vio-walley')
            if (container) {
              Vio.checkout.renderKustomSnippet(container, order.html_snippet)
            }
            if (order.status === 'PurchaseCompleted') {
              // Walley's receipt stays on screen — see showProviderReceipt.
              this.showProviderReceipt(
                'walley',
                this.checkoutState?.sponsorId ?? 0,
                { orderId: order.order_id },
                checkoutId,
              )
            }
          }
        } catch (err) {
          this.verifyingReturn = null
          // The order may well be paid — offering to pay again is the one
          // thing this must not do. Same wording as the redirect methods.
          this.paymentError = VioCheckout.RETURN_UNVERIFIED_MESSAGE
          if (typeof console !== 'undefined') {
            console.warn('[VioCheckout] Walley confirmation read failed:', err)
          }
        }
        this.cleanReturnQueryParams(['checkout_id', 'payment_processor'])
        return
      }

      // Klarna's own return path (resumeKlarnaReturn) creates the order and
      // fires payment-complete — don't double-handle while it's pending.
      if (
        vioMethod === 'klarna' &&
        storageGet('session', 'vio.klarna.pending.v1')
      ) {
        this.cleanReturnQueryParams(['vio_payment', 'vio_method', 'vio_sponsor', 'checkout_id'])
        return
      }

      // Adyen's return (Vipps, Klarna, Trustly, redirect-3DS): OUR return URL
      // names the checkout and Adyen appended `redirectResult`. It is
      // finalised on the SERVER, so it works in a browser that never saw the
      // session. The query is cleaned FIRST: a reload must not submit a used
      // redirectResult again.
      if (vioMethod === ADYEN_RETURN_METHOD && checkoutId) {
        const adyenReturn = adyenReturnParams(window.location.search)
        this.cleanReturnQueryParams(ADYEN_RETURN_QUERY_KEYS)
        if (!adyenReturn) return
        this.returningFrom = 'adyen'
        this.setOrderSponsor(sponsorId, checkoutId)
        this.adyenSettled = true
        this.autoSelectAttempted = true
        if (!this.checkoutState) {
          const spIdToUse = this.returnSponsorOf(sponsorId, checkoutId)
          if (spIdToUse) {
            try {
              Vio.checkout.open(spIdToUse)
              Vio.checkout.selectPaymentMethod('adyen')
            } catch {
              /* noop */
            }
          }
        }
        this.open = true
        this.verifyingReturn = 'Bekrefter betalingen…'
        // Before `Vio.init()` (Vev mounts the checkout first) the cart is not
        // there and the read has no key: reopen on it once init lands.
        if (!this.checkoutState) await this.reopenOnceInitialized(sponsorId, checkoutId, 'adyen')
        let payment: AdyenPayment | null = null
        let sawStatus = false
        try {
          payment = await this.readOnReturn(() =>
            Vio.checkout.getAdyenPayment(
              checkoutId,
              { redirectResult: adyenReturn.redirectResult },
              sponsorId || undefined,
            ),
          )
          sawStatus = !!payment
        } catch (err) {
          if (typeof console !== 'undefined') {
            console.warn('[VioCheckout] Adyen return could not be verified:', err)
          }
        }
        this.verifyingReturn = null
        const outcome = sawStatus ? adyenReturnOutcome(payment) : 'pending'
        this.applyReturnOutcome(outcome, sawStatus, 'adyen', sponsorId, checkoutId)
        if (outcome === 'paid' && this.confirmedOrder) {
          this.confirmedOrder = {
            ...this.confirmedOrder,
            currency: payment?.purchase_currency ?? this.confirmedOrder.currency,
            total: payment?.total_price ?? this.confirmedOrder.total,
          }
          this.addAdyenPaymentDetails(payment)
        }
        if (outcome === 'failed') {
          // Nothing was charged: the shopper may pay again, on a new session.
          this.returningFrom = null
          this.adyenSettled = false
        }
        return
      }

      if (vioMethod === 'vipps' && checkoutId) {
        // Vipps-specific path: check Vipps' own state instead of the generic
        // checkout status (see pollVippsStatus for why) — deliberately
        // ignores vioPayment's value entirely (not just 'success'), since
        // that URL param can't be trusted either way for Vipps.
        //
        // A fresh page load (redirect back from Vipps) never called
        // Vio.checkout.open() this session, so checkoutState is still null —
        // populate it before showing the notice so the overlay has a
        // coherent state to render instead of a blank/broken shell.
        if (!this.checkoutState) {
          const spIdToUse = this.returnSponsorOf(sponsorId, checkoutId)
          if (spIdToUse) {
            try {
              Vio.checkout.open(spIdToUse)
              Vio.checkout.selectPaymentMethod('vipps')
            } catch {
              /* noop */
            }
          }
        }
        // Before `Vio.init()` the cart is not there yet: open again once it is.
        const reopening = this.checkoutState ? null : this.reopenOnceInitialized(sponsorId, checkoutId, 'vipps')
        // Whose checkout this is: the return URL's sponsor and checkout — not
        // the page's, and not whichever cart happens to be first here.
        this.setOrderSponsor(sponsorId, checkoutId)
        this.open = true
        this.verifyingReturn = 'Bekrefter betalingen med Vipps…'
        this.vippsWaitCancelled = false
        this.vippsWaitCancellable = true
        const { outcome, sawStatus } = await this.pollVippsStatus(checkoutId, sponsorId)
        this.vippsWaitCancellable = false
        // The outcome acts on the cart (a paid one is cleared, a cancelled one
        // is paid again): the connection's, not the empty one before init.
        if (reopening) await reopening
        this.verifyingReturn = null
        if (outcome === 'cancelled') {
          // The shopper stopped waiting: back to the checkout, cart untouched.
          this.paymentNotice = VIPPS_WAIT_CANCELLED_MESSAGE
          this.open = true
        } else {
          this.applyReturnOutcome(outcome, sawStatus, vioMethod, sponsorId, checkoutId)
        }
        this.cleanReturnQueryParams(['vio_payment', 'vio_method', 'vio_sponsor', 'checkout_id'])
        // Not paid: the shopper pays again here, with the address they typed.
        if (outcome !== 'paid' && outcome !== 'duplicate') {
          await this.prefillFormFromCheckout(checkoutId, sponsorId)
        }
      } else if (vioPayment === 'success') {
        // The URL is forgeable (and some PSPs reuse one return URL for
        // cancellations) — the BACKEND decides whether this checkout is paid.
        // Webhooks can lag the redirect, so poll a few times before deciding;
        // a genuinely-pending checkout gets a neutral "processing" notice, never
        // a fabricated success.
        let outcome: 'paid' | 'failed' | 'pending' | 'duplicate' = 'pending'
        let sawStatus = false
        let paidCheckout: unknown
        if (checkoutId) {
          this.setOrderSponsor(sponsorId, checkoutId)
          this.open = true
          this.verifyingReturn = 'Bekrefter betalingen…'
          for (const delayMs of VioCheckout.RETURN_VERIFY_DELAYS_MS) {
            if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs))
            try {
              const checkout = await Vio.checkout.getCheckout(checkoutId, sponsorId || undefined)
              const status = String(checkout?.status ?? '').toLowerCase()
              sawStatus = true
              if (checkout?.duplicate_of) {
                outcome = 'duplicate'
                break
              }
              if (VioCheckout.FAILED_STATUSES.has(status)) {
                outcome = 'failed'
                break
              }
              if (
                VioCheckout.PAID_STATUSES.has(status) ||
                // A Stripe checkout carries `origin_payment_id` from the
                // moment the link or the intent is CREATED (shopcart), so for
                // Stripe that pointer says nothing about who paid. Only the
                // status does, and it is the webhook that sets it.
                (vioMethod !== 'stripe' && Boolean(checkout?.origin_payment_id))
              ) {
                outcome = 'paid'
                paidCheckout = checkout
                break
              }
            } catch (err) {
              if (typeof console !== 'undefined') {
                console.warn('[VioCheckout] return verification attempt failed:', err)
              }
            }
          }
          this.verifyingReturn = null
        }

        this.applyReturnOutcome(outcome, sawStatus, vioMethod, sponsorId, checkoutId, paidCheckout)
        this.cleanReturnQueryParams(['vio_payment', 'vio_method', 'vio_sponsor', 'checkout_id'])
      } else if (vioPayment === 'cancel' || vioPayment === 'error') {
        this.paymentError = 'Betalingen ble avbrutt eller feilet. Vennligst prøv igjen.'
        this.open = true
        this.cleanReturnQueryParams(['vio_payment', 'vio_method', 'vio_sponsor', 'checkout_id'])
      }
    } catch (err) {
      if (typeof console !== 'undefined') {
        console.warn('[VioCheckout] checkReturnPaymentStatus failed:', err)
      }
    }
  }

  /** Remove our payment-return params from the URL without a reload. */
  private cleanReturnQueryParams(keys: string[]): void {
    try {
      if (typeof window === 'undefined' || !window.history || !window.location) return
      const url = new URL(window.location.href)
      let changed = false
      keys.forEach((k) => {
        if (url.searchParams.has(k)) {
          url.searchParams.delete(k)
          changed = true
        }
      })
      if (changed) {
        const newSearch = url.searchParams.toString()
        const newUrl = url.pathname + (newSearch ? '?' + newSearch : '') + url.hash
        window.history.replaceState({}, document.title, newUrl)
      }
    } catch {
      // Ignore URL cleanup failures.
    }
  }

  override disconnectedCallback(): void {
    this.stopCtaClicks?.()
    this.stopCtaClicks = null
    this.discountField.disconnect()
    Vio.checkout.removeEventListener('change', this.boundOnCheckoutChange)
    Vio.checkout.removeEventListener('payment-complete', this.boundOnPaymentComplete)
    Vio.checkout.removeEventListener('payment-error', this.boundOnPaymentError)
    Vio.checkout.removeEventListener('qliro-event', this.boundOnQliroEvent)
    this.unmountKlarna()
    this.unmountNexi()
    this.unmountAdyen()
    // A payment event still waiting for its buyer reference goes out now, without it.
    for (const settle of [...this.pendingSuccessEmits]) settle()
    this.bottomSheet.disconnect()
    this.entrance.disconnect()
    super.disconnectedCallback()
  }

  override updated(changed: Map<string, unknown>): void {
    if (changed.has('open')) {
      this.dialogFocus.update(this.open)
      this.bottomSheet.update(this.open)
    }
    this.entrance.update(this.open)
    // A discount code went on the cart (the summary's field, the page's own)
    // while another method was chosen: back to the list, where only Vipps is on.
    const chosen = this.checkoutState?.paymentMethod
    if (chosen && this.discountOff(chosen)) this.unchooseMethod()
    // Opening the overlay: make sure the real shippings are loaded. Gated on
    // items.length — fetching shippings for an empty cart is wasted work and
    // can race the cart's own in-flight mutations.
    if (
      changed.has('open') &&
      this.open &&
      this.items.length > 0 &&
      this.availableShippingsList.length === 0
    ) {
      void this.loadAvailableShippings()
    }
    // The list may have resolved while the overlay was closed, in which case
    // the auto-selection at load time was skipped on purpose.
    if (changed.has('open') && this.open) {
      this.autoSelectSoleMethod()
    }
    // Opening on a cart: the lines and the total are the SERVER's — a line
    // another tab added, a cart another tab paid — before the shopper reads
    // them and pays (CartManager.refreshFromServer; the manager follows the
    // cart and emits, which re-reads `items` and the subtotal here).
    if (changed.has('open') && this.open && this.checkoutState?.sponsorId && !this.orderConfirmed) {
      void Vio.cart.refreshFromServer(this.checkoutState.sponsorId)
    }
    // A sole Klarna or Apple Pay can turn usable after the list resolved (its
    // script loads, the browser answers). One more try, only on that flip —
    // the once-per-opening guard exists to stop a livelock, not this.
    if (
      ((changed.has('klarnaAvailable') && this.klarnaAvailable) ||
        (changed.has('applePayAvailable') && this.applePayAvailable)) &&
      this.paymentMethodsResolved &&
      !this.checkoutState?.paymentMethod
    ) {
      this.autoSelectAttempted = false
      this.autoSelectSoleMethod()
    }
    // A cart that cannot ship takes down whatever payment is already on
    // screen: a widget mounted before the shippings answered must not stay
    // payable, and its load error is superseded by the reason.
    if (changed.has('shippingBlocked') && this.shippingBlocked) {
      this.unmountKlarna()
      this.unmountKustom()
      this.unmountQliro()
      this.unmountWalley()
      this.unmountNexi()
      this.unmountAdyen()
      this.unmountStripe()
      this.paymentError = null
    }
    // A return lands before the bootstrap: ask for it once, so the header
    // and the confirmation name the sponsor when it arrives.
    this.watchSponsorBootstrap()
    // A checkout taken out of the page (a route change, the host re-rendering
    // it) creates no payment sessions. Its own teardown unmounts the widgets,
    // and the update that follows would otherwise mount them again, detached —
    // a new Klarna, Nexi or Adyen session for a checkout nobody can see.
    // Reattached, it mounts them again (connectedCallback asks for an update).
    if (!this.isConnected) return
    // Mount the Klarna Express button once its slot is in the DOM, the
    // express flow is available, and the overlay is open. Re-mount when the
    // amount changes (the payment request is captured at mount time).
    void this.mountKlarnaIfNeeded()
    void this.mountKustomIfNeeded()
    this.syncKustomIfStale()
    void this.mountQliroIfNeeded()
    void this.mountWalleyIfNeeded()
    void this.mountNexiIfNeeded()
    this.dropStaleAdyen()
    void this.mountAdyenIfNeeded()
    this.dropStaleStripe()
    void this.mountStripeIfNeeded()
  }

  /** Stops reporting the taps on the buttons (`vio:cta-click`). */
  private stopCtaClicks: (() => void) | null = null

  /** What a tap on a button of the checkout says (`vio:cta-click`): the sponsor whose cart it pays. */
  private ctaContext = (): Partial<CtaInput> => ({
    sponsorId: this.checkoutState?.sponsorId ?? this.orderSponsor?.sponsorId,
  })

  close(): void {
    this.open = false
    this.express = false
    Vio.checkout.close()
  }

  show(): void {
    this.open = true
    if (this.items.length > 0 && this.availableShippingsList.length === 0) {
      void this.loadAvailableShippings()
    }
  }

  /**
   * Fetch the real per-supplier shippings and preselect + persist the first.
   *
   * Also decides whether the cart can ship at all (`shippingBlocked`), and
   * records which opening the answer belongs to (`shippingsReadyFor`).
   */
  private async loadAvailableShippings(): Promise<void> {
    const spId = this.checkoutState?.sponsorId
    if (!spId) return
    if (this.items.length === 0) return
    if (this.loadingShippings) return
    const session = this.embedSession()
    this.loadingShippings = true
    this.shippingsAttempted = true
    try {
      const shippings = await Vio.checkout.fetchAvailableShippings(spId)
      // A newer opening owns the list now; its own load answers for it.
      if (session !== this.embedSession()) return
      if (!Array.isArray(shippings) || shippings.length === 0) {
        if (Vio.checkout.lastShippingsResolved) {
          // The backend answered: nothing ships this cart. A failed lookup
          // keeps the list, and blocks nothing.
          this.availableShippingsList = []
          this.shippingBlocked = this.someLineShipsOnItsOwn()
        }
      } else {
        this.shippingBlocked = false
        this.availableShippingsList = shippings
        if (!this.selectedShipping || !shippings.some((s) => s.id === this.selectedShipping)) {
          const firstOpt = shippings[0]!
          this.selectedShipping = firstOpt.id
          if (firstOpt.supplierId) {
            void Vio.checkout.updateShippingsBySupplier(
              [{ shipping_id: firstOpt.id, supplier_id: Number(firstOpt.supplierId) }],
              spId,
            )
          }
        }
      }
    } catch (err) {
      if (typeof console !== 'undefined') {
        console.warn('[VioCheckout] loadAvailableShippings failed:', err)
      }
    } finally {
      this.loadingShippings = false
      if (session === this.embedSession()) {
        this.shippingsReadyFor = session
      } else if (this.checkoutState && this.items.length > 0) {
        // This answer came too late for its opening, and it held the guard
        // while the new opening asked. Ask again for the one on screen.
        void this.loadAvailableShippings()
      }
    }
  }

  /**
   * Whether some product in the cart has shipping rates of its own. With no
   * rate shared by all of them, that means they cannot ship TOGETHER. A cart
   * where no line has rates is left alone: digital products have none, and
   * shopcart refuses the physical case on its side.
   */
  private someLineShipsOnItsOwn(): boolean {
    return this.items.some(
      (i) => Array.isArray(i.availableShippings) && i.availableShippings.length > 0,
    )
  }

  /** The shipping country the mobile's calling code defaults to (no +prefix typed). */
  private get phoneCountry(): string {
    return String(this.form.country || getGlobalCountryCode())
  }

  /**
   * The mobile is required only for the standard Vipps payment — shopcart
   * does not ask Vipps for the profile there. Every other method takes it
   * when given and never waits for it (a host that pre-fills the form with
   * `setAddress()` and no phone keeps working).
   */
  private get phoneRequired(): boolean {
    return this.checkoutState?.paymentMethod === 'vipps'
  }

  /** A number typed that is not usable (nothing said while the field is empty). */
  private get phoneError(): boolean {
    const raw = String(this.form.phone ?? '').trim()
    return raw.length > 0 && !isValidPhone(raw, this.phoneCountry)
  }

  /** The mobile as the chosen method needs it: valid when required, else anything. */
  private get phoneReady(): boolean {
    return !this.phoneRequired || isValidPhone(this.form.phone, this.phoneCountry)
  }

  /** Whether all mandatory Leveringsadresse fields are filled (the mobile only for Vipps). */
  private get isAddressValid(): boolean {
    const f = this.form
    if (!f) return false
    return Boolean(
      f.firstName && String(f.firstName).trim().length > 0 &&
      f.lastName && String(f.lastName).trim().length > 0 &&
      f.email && String(f.email).trim().length > 0 && String(f.email).includes('@') &&
      f.address && String(f.address).trim().length > 0 &&
      f.postalCode && String(f.postalCode).trim().length > 0 &&
      f.city && String(f.city).trim().length > 0 &&
      this.phoneReady,
    )
  }

  /** Whether a valid shipping option is selected (when shippings exist). */
  private get hasSelectedShipping(): boolean {
    if (this.availableShippingsList.length === 0) return true
    return Boolean(
      this.selectedShipping && this.shippingList.some((s) => s.id === this.selectedShipping),
    )
  }

  /** Which payment buttons to render — backend-configured per sponsor. */
  private async loadAvailablePaymentMethods(): Promise<void> {
    if (!this.checkoutState) return
    if (this.loadingPaymentMethods) return
    this.loadingPaymentMethods = true
    try {
      const spId = this.checkoutState.sponsorId
      const methods = (await Vio.checkout.getAvailablePaymentMethods(
        spId,
      )) as Array<{ name: string } & OfferedMethod> | unknown
      if (Array.isArray(methods)) {
        this.availableMethods = methods.map((m) => m.name)
        this.offeredMethodInfo = methods
        // Which Stripe: the flow travels in the method's own config, and the
        // list is memoised, so this costs nothing extra. (Vipps here is always
        // the standard payment — see startVippsFromCheckout — whatever the
        // brand's Express switch says.)
        this.stripeMode = await Vio.checkout.getStripeMode(spId)
      } else {
        this.availableMethods = null
        this.offeredMethodInfo = null
      }
    } catch (err) {
      if (typeof console !== 'undefined') {
        console.warn('[VioCheckout] Failed to load payment methods:', err)
      }
      // Unknown (not "none") — render everything rather than an empty grid.
      this.availableMethods = null
      this.offeredMethodInfo = null
    } finally {
      this.loadingPaymentMethods = false
      this.paymentMethodsResolved = true
      this.autoSelectSoleMethod()
    }
  }

  /**
   * With exactly one payment method there is no choice to make, so making the
   * shopper click it is a step that can only have one outcome. Select it —
   * and since the checkout asks for the method first (2026-09-22), this is
   * what skips that step: the form, or the provider's widget, comes straight
   * up.
   *
   * Deliberately narrow:
   * - never overrides a method the shopper already picked;
   * - only for methods usable RIGHT NOW — Apple Pay and Klarna depend on the
   *   browser and on their script loading, and auto-selecting an unusable one
   *   would strand the shopper on a panel that cannot pay (see `updated`: a
   *   late "available" gets one more try);
   * - selecting never pays: Stripe and Vipps still wait for their own button.
   */
  private autoSelectSoleMethod(): void {
    if (!this.open) return
    // Nothing to decide before the list is in, and returning here must not
    // use up the one attempt: on a first opening the list answers AFTER the
    // overlay opens, and the attempt spent by the opening left a sole method
    // unselected for good (found writing the method-first tests, 2026-09-22).
    if (!this.paymentMethodsResolved) return
    // ONCE per opening, whatever the outcome. `selectPaymentMethod` is a
    // request, not a guarantee: if it does not stick, the resulting state
    // change reloads the method list, which calls this again, selects again,
    // and spins — remounting the provider's widget on every pass. Observed
    // hammering Qliro's orders endpoint with hundreds of requests. A
    // convenience must never be able to livelock the checkout.
    if (this.autoSelectAttempted) return
    this.autoSelectAttempted = true
    if (this.checkoutState?.paymentMethod) return
    const methods = this.offeredMethods()
    if (!Array.isArray(methods) || methods.length !== 1) return
    const id = String(methods[0] ?? '').toLowerCase().replace(/[^a-z]/g, '')
    const usable: Record<string, PaymentMethod | undefined> = {
      kustom: 'kustom',
      qliro: 'qliro',
      walley: 'walley',
      nexi: 'nexi',
      // Selected, not mounted: Adyen waits for the form (see adyenRequested).
      adyen: 'adyen',
      vipps: 'vipps',
      stripe: 'stripe',
      klarna: this.klarnaAvailable ? 'klarna' : undefined,
      applepay: this.applePayAvailable ? 'apple-pay' : undefined,
    }
    const only = usable[id]
    if (!only || this.discountOff(only)) return
    Vio.checkout.selectPaymentMethod(only)
  }

  /** Backend names arrive as e.g. "Apple Pay" — compare letters only. */
  private methodEnabled(...names: string[]): boolean {
    return isMethodEnabled(this.availableMethods, ...names)
  }

  /** Back to the list of methods (the «Endre» link): whatever widget the chosen one mounted goes. */
  private unchooseMethod(): void {
    this.unmountKlarna()
    this.unmountKustom()
    this.unmountQliro()
    this.unmountWalley()
    this.unmountNexi()
    this.unmountAdyen()
    Vio.checkout.selectPaymentMethod('' as PaymentMethod)
  }

  /**
   * The cart this checkout pays carries a discount code — whatever its
   * source, the campaign's included: only the ways to pay that take
   * discounts can pay (Vipps, for now) — Commerce works the discounted amount
   * out for them, the others would charge list prices
   * (`renderVippsOnlyNote`). Their buttons are off, and a method chosen
   * before the code went on is unchosen.
   */
  private get discountOnCart(): boolean {
    const id = this.checkoutState?.sponsorId
    if (!id) return false
    return this.codeOnCart || cartCarriesDiscount(Vio.cart.getCart(id))
  }

  /** The cart carries a discount CODE (its own or its campaign's) — what «Fjern» can take off; a brand's promotion cannot be. */
  private get codeOnCart(): boolean {
    const id = this.checkoutState?.sponsorId
    return !!id && (!!Vio.cart.discountCodeForSponsor(id) || Vio.cart.discountSourceForSponsor(id) === 'CAMPAIGN')
  }

  /** The cart's discount is only the brand's promotion (ADR-0044): the note and the errors say «kampanjerabatt». */
  private get discountIsPromotion(): boolean {
    const id = this.checkoutState?.sponsorId
    if (!id || this.codeOnCart) return false
    const cart = Vio.cart.getCart(id)
    return cartDiscountIsPromotion(cart, brandHasPromotions(cart))
  }

  /**
   * The payment error as shown: with a discount code on the cart and at most
   * one way to pay on offer that takes it (Vipps), no «velg en annen
   * betalingsmåte» — there is no other one to pick.
   */
  private get paymentErrorShown(): string | null {
    const text = this.paymentError
    // Refused for the market: the countries the brand's promotion is for, when the page knows them.
    if (text === DISCOUNT_TEXT.promotionMarketMismatch || text === DISCOUNT_TEXT.freeShippingMarketMismatch) {
      const id = this.checkoutState?.sponsorId
      const ctx = id ? marketRefusalContext(Vio.cart.getCart(id) ?? { sponsorId: id }) : { markets: [], freeShipping: false }
      return promotionMarketText(ctx.markets, { freeShipping: ctx.freeShipping })
    }
    if (!text || !this.discountOnCart) return text
    // Refused for the way to pay with only the brand's promotion on the cart:
    // its own sentence — nothing to remove; «betal med Vipps» when Vipps
    // takes it and was not the way refused.
    if (
      this.discountIsPromotion &&
      (text === DISCOUNT_TEXT.methodTakesNoDiscount || text === DISCOUNT_TEXT.promotionMethodTakesNoDiscount)
    ) {
      const vippsOnly = discountTakersAreVippsOnly(this.offeredMethodInfo) && !isVippsMethod(this.checkoutState?.paymentMethod)
      return discountPaymentText('PROMOTION_PAYMENT_METHOD_UNSUPPORTED', { promotion: true, vippsOnly })
    }
    const offered = Array.isArray(this.offeredMethodInfo) ? this.offeredMethodInfo : []
    const takers = offered.filter((m) => methodTakesDiscounts(m?.name, this.offeredMethodInfo)).length
    return takers <= 1 ? withoutOtherMethodHint(text) : text
  }

  /** A way to pay the cart's discount code turns off: one that does not take discounts (its `discounts` config), while a code is on. */
  private discountOff(method: string): boolean {
    return this.discountOnCart && !methodTakesDiscounts(method, this.offeredMethodInfo)
  }

  /**
   * A code is on the cart and none of the ways to pay on offer takes it:
   * «Fjern» in place of a row of buttons that are all off.
   */
  private get noMethodTakesDiscount(): boolean {
    const offered = this.offeredMethods()
    return this.codeOnCart && Array.isArray(offered) && offered.length > 0 && offered.every((m) => this.discountOff(m))
  }

  /** «Fjern» of that dead end: the code comes off the cart, and every way to pay is back. */
  private onRemoveDeadEndDiscount = async (): Promise<void> => {
    const id = this.checkoutState?.sponsorId
    if (!id || this.discountRemoval === 'removing') return
    this.discountRemoval = 'removing'
    try {
      const result = await Vio.cart.removeDiscountCode(id)
      this.discountRemoval = result.removed || !this.discountOnCart ? null : 'failed'
    } catch {
      this.discountRemoval = 'failed'
    }
  }

  /**
   * Stripe's Payment Element shows the wallets of the account that charges —
   * Apple Pay and Google Pay among them. Offering our own Apple Pay button
   * next to it is the same wallet twice, on the same screen, paying through
   * the same account: when Stripe pays on our page, Stripe owns the wallets
   * (Angelo, 2026-09-24). The cart's express button is another surface and
   * keeps its own Apple Pay — the Element does not exist there.
   */
  private stripeOwnsWallets(): boolean {
    return this.stripeMode === 'native' && this.methodEnabled('stripe')
  }

  /** The methods the shopper actually sees (see stripeOwnsWallets). */
  private offeredMethods(): string[] | null {
    const methods = this.availableMethods
    if (!Array.isArray(methods) || !this.stripeOwnsWallets()) return methods
    return methods.filter((m) => !isMethodEnabled([m], 'apple-pay'))
  }

  private async refreshApplePay(): Promise<void> {
    Vio.checkout.clearApplePayCache()
    this.applePayAvailable = await Vio.checkout.isApplePayAvailable('NO')
  }

  private async refreshKlarna(): Promise<void> {
    // Klarna Payments (classic widget) is available if its lib can load — it
    // uses a server-minted client_token, no public clientId / origin handshake.
    const available = await Vio.checkout.klarnaPaymentsAvailable()
    if (available !== this.klarnaAvailable) {
      if (!available) this.unmountKlarna()
      this.klarnaAvailable = available
    }
  }

  /** Mount (or re-mount on amount change) the Klarna Payments widget. */
  private async mountKlarnaIfNeeded(): Promise<void> {
    if (!this.klarnaAvailable || !this.open || !this.checkoutState) return
    // Only mount once Klarna is the chosen method — creating a session is a
    // backend call, so don't fire it until the user picks Klarna (or we're in
    // express mode, which is Klarna-only).
    if (this.checkoutState.paymentMethod !== 'klarna' && !this.express) return
    // Method first: Klarna can now be chosen before the form is filled. Its
    // session is still created only once the form is complete, as before.
    if (!this.express && (!this.isAddressValid || !this.hasSelectedShipping)) return
    if (this.klarnaMounting) return
    // Make sure the real shippings are in before mounting — Klarna's total
    // needs to reflect them, not the (removed) static fallback.
    if (this.items.length > 0 && this.availableShippingsList.length === 0 && !this.shippingsAttempted) {
      await this.loadAvailableShippings()
    }
    if (this.shippingBlocked) return
    const amount = this.checkoutState.subtotal
    // Re-mount when the amount OR the chosen shipping changes (a new shipping
    // option means a new session/total — Klarna's widget can't be updated live).
    if (
      this.klarnaHandle &&
      this.klarnaMountedAmount === amount &&
      this.klarnaMountedShipping === this.selectedShipping
    ) {
      return
    }
    const container = this.renderRoot?.querySelector(
      '#vio-klarna-payments-container',
    ) as HTMLElement | null
    if (!container) return

    this.klarnaMounting = true
    this.unmountKlarna()
    container.innerHTML = ''
    try {
      const handle = await Vio.checkout.mountKlarnaPayments(container, {
        withShipping: this.express,
        shippingId: this.selectedShipping,
      })
      this.klarnaHandle = handle
      this.klarnaMountedAmount = amount
      this.klarnaMountedShipping = this.selectedShipping
      this.klarnaCategories = handle.categories
      this.klarnaSelectedCat = handle.selected
      // Adopt the backend shippings the mount resolved; keep the selection valid.
      if (Array.isArray(handle.shippings) && handle.shippings.length > 0) {
        this.availableShippingsList = handle.shippings
        if (
          !this.selectedShipping ||
          !handle.shippings.some((s) => s.id === this.selectedShipping)
        ) {
          this.selectedShipping = handle.shippings[0]!.id
        }
      }
    } catch (err) {
      if (typeof console !== 'undefined') {
        console.warn('[VioCheckout] Klarna Payments mount failed:', err)
      }
      this.paymentError = friendlyPaymentError(errorText(err), 'klarna')
    } finally {
      this.klarnaMounting = false
    }
  }

  private unmountKlarna(): void {
    if (this.klarnaHandle) {
      this.klarnaHandle.unmount()
      this.klarnaHandle = null
    }
    this.klarnaMountedAmount = null
    this.klarnaMountedShipping = null
    // A fresh [] is a change to Lit even when the list is already empty: every
    // mount attempt would schedule another update, and a mount that fails
    // fast would retry forever.
    if (this.klarnaCategories.length > 0) this.klarnaCategories = []
    this.klarnaSelectedCat = ''
    this.klarnaAuthorizing = false
  }

  /** Shippings in effect: backend per-supplier when loaded. */
  private get shippingList(): KlarnaShippingOption[] {
    return this.availableShippingsList
  }

  /** Selected shipping option (express flow). */
  private get shippingOption() {
    const list = this.shippingList
    return list.find((o) => o.id === this.selectedShipping) ?? list[0] ?? null
  }

  /** Pick a shipping option → re-mounts the Klarna widget with the new total.
   * Also persists the choice on the backend cart (per supplier). */
  private async onSelectShipping(id: string): Promise<void> {
    if (this.selectedShipping === id || this.klarnaMounting) return
    this.selectedShipping = id
    const selectedOpt = this.shippingList.find((s) => s.id === id)
    if (selectedOpt?.supplierId) {
      try {
        await Vio.checkout.updateShippingsBySupplier(
          [{ shipping_id: selectedOpt.id, supplier_id: Number(selectedOpt.supplierId) }],
          this.checkoutState?.sponsorId,
        )
      } catch (err) {
        if (typeof console !== 'undefined') {
          console.warn('[VioCheckout] updateShippingsBySupplier failed:', err)
        }
      }
    }
  }

  /** Switch the Klarna widget to a different payment_method_category. */
  private async onKlarnaCategory(identifier: string): Promise<void> {
    if (!this.klarnaHandle) return
    this.klarnaSelectedCat = identifier
    if (typeof console !== 'undefined') {
      console.log('[VioCheckout] User selected payment_method_category:', identifier)
    }
    try {
      await this.klarnaHandle.load(identifier)
    } catch (err) {
      if (typeof console !== 'undefined') {
        console.warn('[VioCheckout] Klarna category switch failed:', err)
      }
    }
  }

  /** Authorize the selected Klarna method → backend creates the order. */
  private async onKlarnaAuthorize(): Promise<void> {
    if (!this.klarnaHandle || this.klarnaAuthorizing || this.shippingBlocked) return
    this.paymentError = null
    this.paymentNotice = null
    this.klarnaAuthorizing = true
    const cat = this.klarnaSelectedCat || this.klarnaHandle.selected || 'pay_now'
    if (typeof console !== 'undefined') {
      console.log('[VioCheckout] Authorizing Klarna with payment_method_category:', cat)
    }
    try {
      // Resolves once the order is created (payment-complete) or surfaces a
      // payment-error event handled by boundOnPaymentError.
      await this.klarnaHandle.authorize(cat)
    } finally {
      this.klarnaAuthorizing = false
    }
  }

  private onFieldChange<K extends keyof CheckoutAddress>(field: K, value: string): void {
    this.form = { ...this.form, [field]: value }
    Vio.checkout.setAddress(this.form)
  }

  /**
   * The delivery form after a provider's return, from the checkout it left
   * with. The page reloads on the way back and the form came back empty,
   * though the shopper typed it before leaving — and the backend checkout has
   * it: the standard Vipps payment puts the form's address on the checkout
   * before the payment is created. A cancelled Vipps payment came back with
   * «Betal … med Vipps» greyed out under «Vennligst fyll ut leveringsadresse»
   * (Alan, QA 2026-10-30, SDK 0.37.1). Only empty fields are filled, through
   * the same path as typing; never throws.
   */
  private async prefillFormFromCheckout(checkoutId: string, sponsorId: number): Promise<void> {
    try {
      if (!checkoutId || !this.checkoutState) return
      const checkout = await Vio.checkout.getCheckout(checkoutId, sponsorId || undefined)
      const address = checkout?.shipping_address ?? checkout?.billing_address
      if (!address) return
      const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
      const code = text(address.phone_code).replace(/^\+/, '')
      const phone = text(address.phone)
      const found: Partial<CheckoutAddress> = {
        firstName: text(address.first_name),
        lastName: text(address.last_name),
        email: text(checkout?.email),
        address: [text(address.address1), text(address.address2)].filter(Boolean).join(', '),
        postalCode: text(address.zip),
        city: text(address.city),
        phone: phone ? (code ? `+${code} ${phone}` : phone) : '',
      }
      for (const [field, value] of Object.entries(found) as Array<[keyof CheckoutAddress, string]>) {
        if (value && !text(this.form[field])) this.onFieldChange(field, value)
      }
    } catch {
      /* the shopper types it again, as before */
    }
  }

  /** After choosing a method that needs our form, bring the form into view. */
  private revealAddressForm(): void {
    void this.updateComplete.then(() => {
      const form = this.renderRoot?.querySelector<HTMLElement>('.address-section')
      if (!form) return
      // The topbar is sticky inside the scrolling modal: aligned to the top,
      // the form's "Steg 1 · Leveringsadresse" heading would land under it.
      const bar = this.renderRoot?.querySelector<HTMLElement>('.topbar')
      form.style.scrollMarginTop = `${(bar?.offsetHeight ?? 0) + 8}px`
      form.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
    })
  }

  /**
   * Vipps from the checkout: the STANDARD payment, always (Mote & Livsstil,
   * 2026-10-28). The shopper filled our form — name, address, mobile — and
   * chose the delivery with its price here; the payment carries that address
   * and the rate on the cart, and Vipps only approves and pays. Express (the
   * app filling in name and address) is the product detail's «Kjøp nå med
   * Vipps» alone, even when the brand has Express on.
   */
  private async startVippsFromCheckout(): Promise<void> {
    const sponsorId = this.checkoutState?.sponsorId
    await Vio.checkout.startVippsPayment(sponsorId, this.form, { express: false })
  }

  /**
   * The chosen delivery on the cart before a hosted payment is minted (its
   * total depends on it). False — and the payment must not start — when it
   * could not be saved: the selected rate has no supplier to save it under,
   * or the backend refused. A cart with no rates at all has nothing to save.
   */
  private async persistSelectedShipping(method: string): Promise<boolean> {
    if (this.availableShippingsList.length === 0) return true
    const selectedOpt = this.shippingList.find((s) => s.id === this.selectedShipping)
    if (!selectedOpt?.supplierId) {
      if (typeof console !== 'undefined') {
        console.warn(`[VioCheckout] no supplier for the selected shipping — ${method} not started`)
      }
      return false
    }
    try {
      const updated = await Vio.checkout.updateShippingsBySupplier(
        [{ shipping_id: selectedOpt.id, supplier_id: Number(selectedOpt.supplierId) }],
        this.checkoutState?.sponsorId,
      )
      return updated != null
    } catch (err) {
      if (typeof console !== 'undefined') {
        console.warn(`[VioCheckout] updateShippingsBySupplier on ${method} pay failed:`, err)
      }
      return false
    }
  }

  private async onApplePay(): Promise<void> {
    if (this.applePayInProgress) return
    this.applePayInProgress = true
    try {
      // On authorize, startApplePay dispatches `payment-complete` →
      // boundOnPaymentComplete → confirmOrder shows the confirmation drawer
      // (and emits vio:payment-success). No manual close/emit here.
      await Vio.checkout.startApplePay({ country: 'NO', label: 'Vio' })
    } catch (err) {
      if (typeof console !== 'undefined') {
        console.warn('[VioCheckout] Apple Pay flow ended:', err)
      }
    } finally {
      this.applePayInProgress = false
    }
  }

  private async onPay(method: PaymentMethod): Promise<void> {
    // The payment step already says why nothing can be paid.
    if (this.shippingBlocked) return
    // A discount code on the cart: only Vipps charges what Commerce works out.
    if (this.discountOff(method)) return
    this.paymentError = null
    this.paymentNotice = null
    // Never a payment for an empty cart or one of 0 kr (another tab may have
    // paid or emptied it while this one was open).
    if (!this.cartPayable) {
      this.paymentError = this.nothingToPayMessage()
      return
    }
    // Apple Pay collects address, shipping AND email inside its own sheet —
    // skip the manual form validation entirely.
    if (method === 'apple-pay') {
      void this.onApplePay()
      return
    }
    // Kustom's embedded checkout collects address, shipping, email AND
    // payment — nothing to validate before mounting it.
    if (method === 'kustom') {
      Vio.checkout.selectPaymentMethod('kustom')
      return
    }
    // Qliro: same widget-does-everything category as Kustom.
    if (method === 'qliro') {
      Vio.checkout.selectPaymentMethod('qliro')
      return
    }
    // Walley: same widget-does-everything category as Kustom/Qliro.
    if (method === 'walley') {
      Vio.checkout.selectPaymentMethod('walley')
      return
    }
    // Nexi: same widget-does-everything category.
    if (method === 'nexi') {
      Vio.checkout.selectPaymentMethod('nexi')
      return
    }
    // Every method that pays after our form needs it complete — Vipps too
    // (2026-10-28: the checkout's Vipps is the standard payment, it carries
    // our address and delivery; Express lives on the product detail).
    {
      // The mobile counts for the method being paid with (Vipps), even before
      // the state says it is the selected one.
      const phoneMissing = method === 'vipps' && !isValidPhone(this.form.phone, this.phoneCountry)
      const missing = !this.isAddressValid || phoneMissing
        ? 'Vennligst fyll ut alle feltene i leveringsadresse.'
        : !this.hasSelectedShipping
          ? 'Vennligst velg en fraktmetode.'
          : null
      if (missing) {
        // Method first (Angelo, 2026-09-22): our delivery form appears only
        // once a method that needs it is chosen, so choosing the method IS
        // the way to the form. Refusing before selecting would leave the
        // shopper with an error and no form — the Vipps dead end again.
        if (this.checkoutState?.paymentMethod !== method) {
          Vio.checkout.selectPaymentMethod(method)
          this.revealAddressForm()
          return
        }
        this.paymentError = missing
        return
      }
    }
    Vio.checkout.selectPaymentMethod(method)
    // Adyen: the form and the shipping are valid (checked above), and choosing
    // the method is asking for the payment step — mountAdyenIfNeeded takes over.
    if (method === 'adyen') {
      this.adyenRequested = true
      return
    }
    // Stripe / Vipps: hosted payment pages — mint the link and redirect. The
    // return trip lands in checkReturnPaymentStatus().
    if (method === 'stripe') {
      // …unless this channel offers the native flow, where the shopper pays
      // here (Angelo, 2026-09-24). Asking is what mints the PaymentIntent:
      // mountStripeIfNeeded takes over, exactly as Adyen does.
      if (this.stripeMode === null) {
        this.stripeMode = await Vio.checkout.getStripeMode(this.checkoutState?.sponsorId)
      }
      if (this.stripeMode === 'native') {
        this.stripeRequested = true
        return
      }
      // Persist the chosen shipping before the link is minted (total depends
      // on it); a delivery that could not be saved starts no payment.
      this.stripeLoading = true
      if (!(await this.persistSelectedShipping('stripe'))) {
        this.stripeLoading = false
        this.paymentError = SHIPPING_NOT_SAVED_MESSAGE
        return
      }
      void Vio.checkout
        .startStripePayment(this.checkoutState?.sponsorId, this.form)
        .catch((err: unknown) => {
          if (typeof console !== 'undefined') {
            console.warn('[VioCheckout] Stripe payment could not start:', err)
          }
          this.paymentError = friendlyPaymentError(errorText(err), 'stripe')
        })
        .finally(() => {
          this.stripeLoading = false
        })
    }
    if (method === 'vipps') {
      this.vippsLoading = true
      // The delivery Vipps will charge for is the one saved on the cart: not
      // saved, no payment.
      if (!(await this.persistSelectedShipping('vipps'))) {
        this.vippsLoading = false
        this.paymentError = SHIPPING_NOT_SAVED_MESSAGE
        return
      }
      const redirect = beginPaymentRedirect({ method: 'vipps', sponsorId: this.checkoutState?.sponsorId, source: 'checkout' })
      void this.startVippsFromCheckout()
        .catch((err: unknown) => {
          if (typeof console !== 'undefined') {
            console.warn('[VioCheckout] Vipps payment could not start:', err)
          }
          redirect.fail(errorText(err))
          // A payment refused because of the cart's discount code says why
          // (the cart is being read again meanwhile — CheckoutManager).
          this.paymentError = paymentErrorText(err, 'vipps')
        })
        .finally(() => {
          this.vippsLoading = false
        })
    }
  }

  /**
   * Complete the order for the selected method. Apple Pay and Klarna Express
   * finish inside their own sheet/popup; Stripe and Vipps redirect to their
   * hosted pages (via onPay). Anything else confirms state-only.
   */
  private onCompleteOrder(): void {
    const s = this.checkoutState
    if (!s || !s.paymentMethod) return
    if (this.shippingBlocked) return
    if (!this.cartPayable) {
      this.paymentError = this.nothingToPayMessage()
      return
    }
    if (!this.isAddressValid) {
      this.paymentError = 'Vennligst fyll ut alle feltene i leveringsadresse.'
      return
    }
    if (s.paymentMethod === 'stripe' || s.paymentMethod === 'vipps') {
      void this.onPay(s.paymentMethod)
      return
    }
    // Only methods with a real payment flow may confirm. 'card' has no PSP
    // wired — confirming would show success without charging.
    if (s.paymentMethod !== 'klarna' && s.paymentMethod !== 'apple-pay') {
      this.paymentError = 'Betalingsmetoden er ikke tilgjengelig ennå.'
      return
    }
    this.confirmOrder(s.paymentMethod, s.sponsorId)
  }

  /**
   * Shared order confirmation — reached from both the plain "Betal" CTA
   * (Vipps/Card/Klarna) and the Klarna Express authorize callback. Shows
   * the confirmation screen, emits `vio:payment-success`, and clears the
   * paid sponsor's cart so the badge + drawer reflect the purchase.
   */
  private confirmOrder(
    method: PaymentMethod,
    sponsorId: number,
    result?: unknown,
    returnCheckoutId?: string,
  ): void {
    // Snapshot the order BEFORE clearing the cart — the confirmation needs it.
    const r = (result ?? {}) as { order?: { orderId?: string }; chargedTotal?: number }
    const shippingPrice = this.shippingInEffect()
    const email = String(this.form.email ?? '').trim()
    // Before the cart is cleared: the checkout id goes with it. Back from a
    // redirect the state was re-opened without one, so the return URL's id
    // is passed in explicitly.
    const checkoutId = returnCheckoutId || this.checkoutState?.checkoutId
    // An id a provider hands back is ITS order (Qliro's, say), not Vio's: it
    // is the provider's reference, under the provider's name.
    const providerOrderId = r.order?.orderId != null ? String(r.order.orderId) : ''
    // Who the order is with, named before the cart is cleared.
    this.setOrderSponsor(sponsorId, checkoutId)
    this.confirmedOrder = {
      // The methods confirmed on this page work their amounts out of the list
      // prices (discount codes are for Vipps, whose receipt is read from its
      // checkout): their receipt prints the lines the same way.
      items: this.items.map(({ discount: _discount, ...line }) => line),
      currency: this.checkoutState?.currency ?? '',
      total:
        typeof r.chargedTotal === 'number' ? r.chargedTotal : (this.checkoutState?.subtotal ?? 0),
      ...(providerOrderId
        ? { providerRef: { label: `Ordre hos ${this.methodLabel(method)}`, value: providerOrderId } }
        : {}),
      // A free rate is shown too («Gratis»): the shopper sees what was chosen.
      ...(shippingPrice !== null
        ? { shipping: { name: this.summaryShippingName() || 'Frakt', price: shippingPrice } }
        : {}),
      ...(email ? { email } : {}),
    }
    this.confirmedMethod = method
    this.orderConfirmed = true
    // A redirect completion lands with the overlay closed — open it so the
    // confirmation screen is visible.
    this.open = true
    void this.fillOrderNumber(checkoutId, sponsorId)
    // `checkoutId` is Vio's own reference for the purchase — what the
    // redirect path already sends as `orderId`; analytics falls back to it
    // when the provider's result carries no order id. The cart is cleared
    // after the event, as always (analytics reads it from the event).
    void this.emitPaymentSuccess(
      {
        method,
        sponsorId,
        result: result as PaymentSuccessResult | null | undefined,
        checkoutId,
        // Back from the provider's page: the cart of this tab need not be the paid one.
        ...(returnCheckoutId ? { returned: true } : {}),
      },
      checkoutId,
      sponsorId,
      () => Vio.cart.clearSponsorCart(sponsorId),
    )
  }

  /** Longest `vio:payment-success` waits for the checkout's buyer reference, and when it asks a second time. */
  private static readonly BUYER_REF_WAIT_MS = 2_500
  private static readonly BUYER_REF_RETRY_AT_MS = 1_200

  /** Payment events still waiting for their buyer reference: settled early (without it) when the page hides or the element leaves. */
  private readonly pendingSuccessEmits = new Set<() => void>()

  /**
   * `vio:payment-success` for the host and analytics — with the buyer
   * reference (`buyerRef`: shopcart's keyed hash of the email → analytics
   * `buyer_id`) when the checkout can say it. An emitter whose own answer
   * carried it (Apple Pay, Klarna native) sends at once; the others (a
   * redirect return, Stripe / Adyen / Nexi in the drawer, a provider's
   * receipt) ask the checkout — at once and, while it has neither order nor
   * reference, again at 1.2 s, since a webhook may write the checkout a
   * moment after the redirect — within 2.5 s, and
   * send without it when the answer is late or empty. Nothing is asked when
   * it cannot help (the gateway has no `buyer_ref` yet; a confirmation that
   * already answered). Only the event waits — the screen is already the
   * confirmation — and not past the page: when the page hides (`pagehide`,
   * `visibilitychange`) or the element leaves, the event goes out at once
   * without the reference. Exactly one event per call. `afterwards` runs
   * right after the event, so a path keeps the order it always had (the cart
   * is cleared after the event). When that answer already has Vio's order
   * number, the event carries it too (`orderNumber`): it is the purchase's
   * `order_id`, and analytics need not ask again.
   */
  private async emitPaymentSuccess(
    detail: PaymentSuccessDetail,
    checkoutId: string | undefined,
    sponsorId: number,
    afterwards?: () => void,
  ): Promise<void> {
    let done = false
    // The order's sponsor as named now (the cart may be cleared by the time
    // the event goes out), and again when it does (the bootstrap may land).
    const sponsorAtStart = this.sponsorOfOrder(sponsorId, checkoutId)
    const finish = (found: { buyerRef?: string; orderNumber?: number } = {}) => {
      if (done) return
      done = true
      const named = this.sponsorOfOrder(sponsorId, checkoutId)
      const sponsor = named.sponsor ? named : sponsorAtStart
      const withSponsor: PaymentSuccessDetail = sponsor.sponsor ? { ...detail, ...sponsor } : detail
      const event = new CustomEvent('vio:payment-success', {
        bubbles: true,
        composed: true,
        detail:
          found.buyerRef || found.orderNumber
            ? {
                ...withSponsor,
                ...(found.buyerRef ? { buyerRef: found.buyerRef } : {}),
                ...(found.orderNumber ? { orderNumber: found.orderNumber } : {}),
              }
            : withSponsor,
      })
      this.dispatchEvent(event)
      // Detached while waiting (the host removed the drawer): the event cannot
      // bubble up to the window, where analytics listens — hand it over there.
      if (!this.isConnected && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('vio:payment-success', { detail: event.detail }))
      }
      try {
        afterwards?.()
      } catch {
        /* never break the confirmation */
      }
    }
    const known = buyerRefOf(detail)
    if (known || !checkoutId || !this.shouldAskBuyerRef(detail)) {
      finish({ buyerRef: known })
      return
    }
    const settleEarly = () => finish()
    const onVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') settleEarly()
    }
    this.pendingSuccessEmits.add(settleEarly)
    window.addEventListener('pagehide', settleEarly)
    document.addEventListener('visibilitychange', onVisibility)
    try {
      finish(await this.askBuyerRef(checkoutId, sponsorId, () => done))
    } catch {
      finish()
    } finally {
      this.pendingSuccessEmits.delete(settleEarly)
      window.removeEventListener('pagehide', settleEarly)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }

  /** Whether asking the checkout for the buyer reference can still help. */
  private shouldAskBuyerRef(detail: PaymentSuccessDetail): boolean {
    if (typeof Vio.checkout.getOrderReference !== 'function') return false
    // The gateway refused `buyer_ref` on this page load: asking cannot answer it.
    if (!gatewayHasBuyerRef()) return false
    // Apple Pay and Klarna native confirmations select `buyer_ref` themselves: what they did not bring, nobody has.
    if ((detail.method === 'apple-pay' || detail.method === 'klarna') && detail.result) return false
    return true
  }

  /**
   * The buyer reference of a checkout: asked at once and, when that answer
   * failed or has neither the reference nor an order yet (the webhook has not
   * written the checkout), again at 1.2 s — all within 2.5 s. An order
   * without a reference is a settled answer: the backend has none, asking
   * again cannot help. Whatever the answer said of the order number comes
   * back with it. `{}` when the time is up, when the answer stopped mattering
   * (`stopped()`) or on failure.
   */
  private async askBuyerRef(
    checkoutId: string,
    sponsorId: number,
    stopped: () => boolean,
  ): Promise<{ buyerRef?: string; orderNumber?: number }> {
    const started = Date.now()
    const remaining = () => VioCheckout.BUYER_REF_WAIT_MS - (Date.now() - started)
    let deadline: ReturnType<typeof setTimeout> | undefined
    const timeUp = new Promise<null>((resolve) => {
      deadline = setTimeout(() => resolve(null), VioCheckout.BUYER_REF_WAIT_MS)
    })
    try {
      for (const at of [0, VioCheckout.BUYER_REF_RETRY_AT_MS]) {
        const wait = Math.min(at - (Date.now() - started), remaining())
        if (wait > 0) await Promise.race([new Promise((resolve) => setTimeout(resolve, wait)), timeUp])
        if (stopped() || remaining() <= 0) return {}
        try {
          const reference = await Promise.race([
            Vio.checkout.getOrderReference(checkoutId, sponsorId || undefined),
            timeUp,
          ])
          if (reference === null) return {} // time is up
          const order = reference.orderNumber ? { orderNumber: reference.orderNumber } : {}
          if (reference.buyerRef) return { buyerRef: reference.buyerRef, ...order }
          if (reference.orderNumber !== null) return order // settled without one
        } catch {
          /* ask again, or give up */
        }
      }
      return {}
    } finally {
      clearTimeout(deadline)
    }
  }

  /** Waits between asks for the Vio order number: the order is often born a
   * moment after the payment (Vipps and Stripe through their webhook). */
  private static readonly ORDER_NUMBER_DELAYS_MS = [0, 1500, 3000, 5000, 8000]

  /**
   * Puts the Vio order number (#4497) on the confirmation once the order
   * exists. Until then the line is simply not there — never the checkout's
   * uuid in its place, which is what it used to print. Stops if the shopper
   * closes the drawer or another confirmation takes its place.
   */
  private async fillOrderNumber(checkoutId: string | undefined, sponsorId: number): Promise<void> {
    this.confirmedCheckoutId = checkoutId || null
    if (!checkoutId) return
    const stillShowing = () => this.orderConfirmed && this.confirmedCheckoutId === checkoutId
    for (const delayMs of VioCheckout.ORDER_NUMBER_DELAYS_MS) {
      if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs))
      if (!stillShowing()) return
      const n = await Vio.checkout.getOrderNumber(checkoutId, sponsorId || undefined)
      if (!stillShowing()) return
      if (n && this.confirmedOrder) {
        this.confirmedOrder = { ...this.confirmedOrder, orderId: String(n) }
        return
      }
    }
  }

  /**
   * The lines, the shipping row and the total of a receipt reached through a
   * payment page (Vipps, a Stripe link, an Adyen redirect), from the checkout
   * that was paid — see checkout-receipt.ts. Back from the provider the cart
   * is not there to print (the page reloaded, or the Vipps app brought the
   * shopper back in another tab; a paid cart is cleared anyway), and the
   * «Takk!» after Vipps had no lines and no «Frakt» (Alan, QA, 2026-11-04).
   * The checkout id of the return URL is the one thing every return has, so
   * the receipt never shows another checkout's purchase, and nothing has to
   * be kept in the browser. `known` is a GetCheckout answer already in hand.
   *
   * Fills only what the receipt does not know yet: a total the provider
   * reported (Adyen) stays. Stops if the shopper closed the drawer or another
   * confirmation took its place; a checkout that cannot be read leaves the
   * receipt as it is.
   */
  private async fillReceiptFromCheckout(checkoutId: string, sponsorId: number, known?: unknown): Promise<void> {
    if (!checkoutId) return
    const stillShowing = () => this.orderConfirmed && this.confirmedCheckoutId === checkoutId
    try {
      const checkout =
        known !== undefined
          ? known
          : await this.readOnReturn(() => Vio.checkout.getCheckout(checkoutId, sponsorId || undefined))
      const o = this.confirmedOrder
      if (!stillShowing() || !o || o.items.length > 0) return
      const read = receiptFromCheckout(checkout, sponsorId)
      if (!read) return
      const providerSaidTotal = o.total > 0
      this.confirmedOrder = {
        ...o,
        items: read.items,
        ...(providerSaidTotal ? {} : { total: read.total, currency: read.currency || o.currency }),
        ...(!o.shipping && read.shipping ? { shipping: read.shipping } : {}),
        ...(read.discount ? { discount: read.discount } : {}),
        ...(read.promotions ? { promotions: read.promotions } : {}),
        ...(read.shippingDiscount ? { shippingDiscount: read.shippingDiscount } : {}),
        ...(!o.email && read.email ? { email: read.email } : {}),
      }
      void this.refreshReceiptCharges(checkoutId, sponsorId, !providerSaidTotal)
    } catch (err) {
      if (typeof console !== 'undefined') {
        console.warn('[VioCheckout] the receipt could not be read from the checkout:', err)
      }
    }
  }

  /** When a receipt read from its checkout is read again, after it was filled (see refreshReceiptCharges). */
  private static readonly RECEIPT_REREAD_DELAYS_MS = [3000, 5000]

  /**
   * The shipping and the total of a receipt read from its checkout, read
   * again 3 and 8 seconds later. Right after the payment a read can still
   * answer the cart as it was before it — shopcart runs on several pods, and
   * one of them may not have the cart the payment changed yet — and with
   * Vipps Express the delivery is chosen in the Vipps app, so the cart before
   * the payment carries the one that was preselected: the «Takk!» showed that
   * one and its price, not the one that was paid (prod, 2026-12-09). A later
   * read that says another shipping, another discount on it or another total
   * puts what it says on the receipt; the total only when it came from the
   * checkout (`totalFromCheckout`: a provider's own total stays). Stops if
   * the shopper closed the drawer, another confirmation took its place or the
   * element left the page; a read that fails, or that has other lines,
   * changes nothing.
   */
  private async refreshReceiptCharges(checkoutId: string, sponsorId: number, totalFromCheckout: boolean): Promise<void> {
    const stillShowing = () => this.isConnected && this.orderConfirmed && this.confirmedCheckoutId === checkoutId
    for (const delayMs of VioCheckout.RECEIPT_REREAD_DELAYS_MS) {
      await new Promise((r) => setTimeout(r, delayMs))
      if (!stillShowing()) return
      let read: ReturnType<typeof receiptFromCheckout> = null
      try {
        read = receiptFromCheckout(
          await this.readOnReturn(() => Vio.checkout.getCheckout(checkoutId, sponsorId || undefined)),
          sponsorId,
        )
      } catch {
        continue
      }
      const o = this.confirmedOrder
      if (!stillShowing() || !o || !read || read.items.length !== o.items.length) continue
      const sameShipping = o.shipping?.name === read.shipping?.name && o.shipping?.price === read.shipping?.price
      const sameOff = (o.shippingDiscount?.amount ?? 0) === (read.shippingDiscount?.amount ?? 0)
      const sameTotal = !totalFromCheckout || o.total === read.total
      if (sameShipping && sameOff && sameTotal) continue
      const { shipping: _shipping, shippingDiscount: _off, ...rest } = o
      this.confirmedOrder = {
        ...rest,
        ...(read.shipping ? { shipping: read.shipping } : {}),
        ...(read.shippingDiscount ? { shippingDiscount: read.shippingDiscount } : {}),
        ...(totalFromCheckout ? { total: read.total } : {}),
      }
    }
  }

  private methodLabel(method: PaymentMethod | null): string {
    switch (method) {
      case 'apple-pay':
        return 'Apple Pay'
      case 'klarna':
        return 'Klarna'
      case 'kustom':
        return 'Kustom'
      case 'qliro':
        return 'Qliro'
      case 'walley':
        return 'Walley'
      case 'nexi':
        return 'Nexi'
      // Adyen is not a name shoppers know; what they pick from is inside it.
      case 'adyen':
        return 'Kort, Vipps og flere'
      case 'vipps':
        return 'Vipps'
      case 'stripe':
        return 'Stripe'
      case 'card':
        return 'Kort'
      default:
        return ''
    }
  }

  /** True for methods that complete via a separate sheet/widget, not the CTA. */
  private isExpressMethod(method: PaymentMethod | undefined): boolean {
    // Apple Pay finishes in its sheet; Klarna finishes via its widget's
    // authorize() button; Kustom's embedded checkout has its own buy button —
    // none of them uses the generic "Betal" CTA.
    return (
      method === 'apple-pay' ||
      method === 'klarna' ||
      isEmbeddedMethod(method ?? '') ||
      // Adyen's Drop-in brings its own Pay button.
      isFormFirstWidgetMethod(method ?? '')
    )
  }

  /**
   * A total above 0 — every pay button needs it. The state's subtotal follows
   * the cart (CheckoutManager.onCartChange): a cart emptied or paid in
   * another tab drops it to 0 here.
   */
  private get cartPayable(): boolean {
    return this.linesTotal() > 0
  }

  /** Said when a pay button is pressed on a cart with nothing to pay for: empty, or only a discount code's gift. */
  private nothingToPayMessage(): string {
    return isGiftOnlyCart(this.items) ? DISCOUNT_TEXT.giftOnly : EMPTY_CART_MESSAGE
  }

  /** What the lines cost: the state's subtotal (list prices) less what the cart's discount code takes off them. */
  private linesTotal(): number {
    const s = this.checkoutState
    if (!s) return 0
    return Math.max(0, Math.round((s.subtotal - (s.discount ?? 0)) * 100) / 100)
  }

  private orderTotal(): string {
    const s = this.checkoutState
    if (!s) return ''
    return formatPrice(s.subtotal, s.currency)
  }

  /** Shipping cost (major units) whenever a shipping option is in effect —
   * express always has one; the normal flow has one once the backend
   * shippings loaded (the choice IS persisted on the cart and charged). */
  private shippingMajor(): number {
    return this.shippingInEffect() ?? 0
  }

  /** The shipping price in effect, or null when there is none yet. A free rate
   * is 0, not «none»: the summary and the receipt say «Gratis» for it instead
   * of «Beregnes ved kasse» or nothing (2026-11-03). */
  private shippingInEffect(): number | null {
    if (this.checkoutState?.paymentMethod === 'qliro' && typeof this.qliroShipping?.price === 'number') {
      return this.qliroShipping.price
    }
    if (this.checkoutState?.paymentMethod === 'nexi' && typeof this.nexiShipping?.shipping_price === 'number') {
      return this.nexiShipping.shipping_price
    }
    // Kustom decides the shipping inside its widget (the brand's own rates
    // with its Shipping Assistant, or ours preselected): until the widget
    // names a price there is none yet. Falling back to the brand's Vio rate
    // showed «Gratis» for a placeholder rate of 0 (Boots, 2026-11-24).
    if (this.checkoutState?.paymentMethod === 'kustom') {
      return typeof this.kustomShipping?.price === 'number' ? this.kustomShipping.price : null
    }
    if (!this.express && this.availableShippingsList.length === 0) return null
    const o = this.shippingOption
    if (!o) return null
    return o.priceMajor ?? o.price / 100
  }

  /** The rate the summary names — Qliro's own pick while Qliro is the method. */
  private summaryShippingName(): string {
    if (this.checkoutState?.paymentMethod === 'qliro' && this.qliroShipping) {
      const ref = this.qliroShipping.ref
      const picked = ref ? this.availableShippingsList.find((o) => o.id === ref) : undefined
      // A price with no rate we recognise: show the price, never another name.
      return picked ? picked.method || picked.name || '' : ''
    }
    if (this.checkoutState?.paymentMethod === 'nexi' && this.nexiShipping) {
      return this.nexiShipping.shipping_name ?? ''
    }
    // Kustom's own pick, never the name of a Vio rate it did not choose.
    if (this.checkoutState?.paymentMethod === 'kustom') {
      return this.kustomShipping?.name ?? ''
    }
    const o = this.shippingOption
    return o ? o.method || o.name || '' : ''
  }

  /** Total to charge — the lines (less the discount code) + shipping. */
  private payTotalLabel(): string {
    const s = this.checkoutState
    if (!s) return ''
    // Without a discount: the subtotal as it is (no rounding of its own).
    const lines = s.discount ? this.linesTotal() : s.subtotal
    const discounted = this.shippingDiscounted()
    return formatPrice(lines + (discounted ? discounted.after : this.shippingMajor()), s.currency)
  }

  /** What a free-shipping code or promotion takes off the shipping in effect (ADR-0045); null without any. */
  private shippingDiscounted(): ReturnType<typeof shippingDiscountView> {
    const s = this.checkoutState
    if (!s) return null
    return shippingDiscountView(this.shippingInEffect(), Vio.cart.getCart(s.sponsorId)?.shippingDiscounts, s.currency)
  }

  /**
   * An option's price in a list of rates to pick from. The one in effect shows
   * what a code or promotion takes off it, as the summary's «Frakt» row does:
   * the rate struck through and what is left (or «Gratis»). The other options
   * keep their own price: the discount is worked out for the rate in effect.
   */
  private renderShipOptionPrice(price: number, currency: string | undefined, inEffect: boolean) {
    const discounted = inEffect ? this.shippingDiscounted() : null
    if (!discounted) return formatShippingPrice(price, currency)
    return html`${discounted.before ? html`<s class="shipping-before">${discounted.before}</s>` : ''}${discounted.value}`
  }

  override render() {
    return html`
      <div class="backdrop" data-vio-cta="close" data-vio-cta-label="" @click=${this.close}></div>
      <div
        class="modal ${this.express ? 'as-side' : this.orderConfirmed ? 'as-confirm' : ''}"
        role="dialog"
        aria-modal="true"
        aria-label=${this.heading}
        tabindex="-1"
      >
        <div class="handle" data-vio-cta="close" data-vio-cta-label="" @click=${this.close} aria-hidden="true"></div>
        <div class="topbar">
          <div class="topbar-title">
            <h2 class="heading">${this.orderConfirmed ? 'Takk!' : this.heading}</h2>
            ${this.renderTopbarSponsor()}
          </div>
          <button class="close" data-vio-cta="close" @click=${this.close} aria-label="Lukk">×</button>
        </div>

        <div class="body">
          ${this.providerReceipt
            ? this.renderProviderReceipt()
            : this.orderConfirmed
            ? this.renderConfirmation()
            : this.verifyingReturn
            ? this.renderVerifying()
            : this.express
              ? this.renderKlarnaExpress()
              : this.renderCheckoutBody()}
        </div>
      </div>
    `
  }

  /**
   * Remember whose order this is and how it is named right now, before the
   * cart that names it is cleared. Whose: the sponsor this tab remembered for
   * the checkout when it was created (exact for that checkout id), else the
   * one given (the return URL's `vio_sponsor`, the state it was paid in),
   * else the open state's — a return without `vio_sponsor` (Qliro, Walley)
   * re-opens the state with whichever cart comes first, which is a guess.
   */
  /**
   * The sponsor to reopen the checkout with on a provider's return: the one
   * the URL names, else the one this tab remembered for that checkout (a
   * return URL need not name it — Kustom's never does), else the first cart.
   * The first cart alone is a guess: with two brands' carts on the page it is
   * the wrong one, and with the cart already completed by the order there is
   * none — every read after it then goes out with the wrong key.
   */
  /** Waits between tries of a provider's read on the way back while its key is refused (see readOnReturn). */
  private static readonly RETURN_KEY_RETRY_DELAYS_MS = [1500, 3000, 5000, 8000]

  /**
   * A provider's read on the way back, tried again while the commerce API
   * refuses the key. A page that boots in steps (Vev: init, bootstrap, then
   * init again with the page's campaign) cannot yet name the key of the
   * returning checkout's channel for its first seconds, so the read goes out
   * with the platform key and gets a 401. A paid Kustom order came back to
   * «Vi kunne ikke bekrefte betalingen» (Alan, QA 2026-10-30, Vev 0.341); 45 s
   * later the same page read with the right key. Any other error is thrown at
   * once, as before.
   */
  private async readOnReturn<T>(read: () => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await read()
      } catch (err) {
        const delayMs = VioCheckout.RETURN_KEY_RETRY_DELAYS_MS[attempt]
        if (delayMs === undefined || !isKeyRefused(err)) throw err
        await new Promise((r) => setTimeout(r, delayMs))
      }
    }
  }

  /** How long a return waits for `Vio.init()` to reopen the checkout on its cart. */
  private static readonly RETURN_INIT_WAIT_MS = 10_000

  /**
   * Reopen the checkout of a provider's return once `Vio.init()` is there.
   * A page may mount the checkout before it calls `Vio.init()` — Vev does:
   * the overlay renders with the page, the key comes from its config block a
   * moment later — and then the checkout reads the return first. Each
   * connection keeps its own carts (0.33), so before the init the cart is not
   * there: `open()` throws, the checkout has no state, and nothing asks for
   * the payment methods. A Vipps payment cancelled on Alan's Vev page
   * (2026-10-29) came back to «Betalingen ble avbrutt…» over a
   * «Henter betalingsmåter…» that never ended, with no cart to pay again.
   * Never throws; does nothing when a state is already there.
   */
  private async reopenOnceInitialized(sponsorId: number, checkoutId: string, method: PaymentMethod): Promise<void> {
    try {
      if (!Configuration.isInitialized && !(await Configuration.whenReady(VioCheckout.RETURN_INIT_WAIT_MS))) return
      if (this.checkoutState) return
      const spId = this.returnSponsorOf(sponsorId, checkoutId)
      if (!spId) return
      Vio.checkout.open(spId)
      Vio.checkout.selectPaymentMethod(method)
    } catch {
      /* no cart to reopen: the outcome is shown all the same */
    }
  }

  private returnSponsorOf(sponsorId: number, checkoutId?: string | null): number {
    if (sponsorId > 0) return sponsorId
    const remembered = rememberedCheckoutSponsor(checkoutId || undefined)?.sponsorId
    if (remembered) return remembered
    return [...Vio.cart.getAllCarts().keys()][0] || 0
  }

  private setOrderSponsor(sponsorId: number | undefined, checkoutId: string | undefined): void {
    try {
      const checkout = checkoutId || undefined
      const id =
        rememberedCheckoutSponsor(checkout)?.sponsorId ??
        (sponsorId && sponsorId > 0 ? sponsorId : undefined) ??
        this.checkoutState?.sponsorId
      if (!id) return
      const named = checkoutSponsorOf(resolveSponsorIdentity(id, checkout))
      const previous = this.orderSponsor
      const snapshot = named ?? (previous && previous.sponsorId === id ? previous.snapshot : undefined)
      this.orderSponsor = { sponsorId: id, ...(checkout ? { checkoutId: checkout } : {}), ...(snapshot ? { snapshot } : {}) }
    } catch {
      /* naming the sponsor never costs a confirmation */
    }
  }

  /**
   * Who this checkout is with, as a shopper sees it: the order being
   * confirmed / verified (`orderSponsor`), else the open checkout's own
   * sponsor (`checkoutState.sponsorId`) — named by `Vio.sponsorIdentity`,
   * which falls back to this tab's memory of the checkout and the cart; the
   * name taken before the cart was cleared last. Never the page's
   * attribution. `null` when nothing names it.
   */
  private checkoutSponsorIdentity(): CheckoutSponsor | null {
    const o = this.orderSponsor
    if (o) return checkoutSponsorOf(resolveSponsorIdentity(o.sponsorId, o.checkoutId)) ?? o.snapshot ?? null
    const s = this.checkoutState
    return s?.sponsorId ? (checkoutSponsorOf(resolveSponsorIdentity(s.sponsorId, s.checkoutId)) ?? null) : null
  }

  /**
   * `{ sponsor }` for the payment event — the same sponsor the screen names
   * (`orderSponsor`, set by every path right before it emits): named now, else
   * as named before the cart was cleared; `{}` when nothing names it.
   */
  private sponsorOfOrder(sponsorId: number, checkoutId: string | undefined): { sponsor?: CheckoutSponsor } {
    try {
      const o = this.orderSponsor
      const sameOrder = !!o && (o.checkoutId ?? undefined) === (checkoutId || undefined)
      const id = sameOrder ? o!.sponsorId : sponsorId > 0 ? sponsorId : undefined
      const live = sponsorDetail(id, checkoutId)
      if (live.sponsor) return live
      if (sameOrder && o!.snapshot) return { sponsor: o!.snapshot }
    } catch {
      /* the event goes out without it */
    }
    return {}
  }

  /**
   * Ask once per checkout for the bootstrap when it is not there yet and a
   * sponsor has to be named (a redirect return renders before it), then
   * render again — the name and the logo appear when it lands.
   */
  private watchSponsorBootstrap(): void {
    if (this.sponsorBootstrapAsked || !this.open || Vio.bootstrapCache) return
    if (!this.orderSponsor && !this.checkoutState?.sponsorId) return
    this.sponsorBootstrapAsked = true
    void whenBootstrapped().then(() => this.requestUpdate())
  }

  /**
   * The checkout's sponsor in the header — «Du handler hos <logo|name>»
   * («Du har handlet hos» on a provider's receipt). Not on our own
   * confirmation, which says it in its body.
   */
  private renderTopbarSponsor() {
    if (this.orderConfirmed) return nothing
    const sponsor = this.checkoutSponsorIdentity()
    const mark = renderSponsorMark(this, sponsor, { logo: 'topbar-sponsor-logo', name: 'topbar-sponsor-name' })
    if (mark === nothing) return nothing
    return html`<p class="topbar-sponsor" part="sponsor">
      <span>${this.providerReceipt ? 'Du har handlet hos' : 'Du handler hos'}</span> ${mark}
    </p>`
  }

  /**
   * The provider's receipt on its own. It must not depend on the cart: the
   * payment step is rendered from the cart, and clearing the cart after a
   * purchase is what took Qliro's receipt away on 2026-09-08 and brought back
   * "how do you want to pay". The provider's container lives in the light DOM
   * and is projected here, untouched.
   */
  private renderProviderReceipt() {
    const slot =
      this.providerReceipt === 'walley'
        ? 'vio-walley'
        : this.providerReceipt === 'kustom'
          ? 'vio-kustom'
          : 'vio-qliro'
    return html`
      <section class="section provider-receipt">
        <slot name=${slot}></slot>
        <button class="confirm-close" data-vio-cta="close" @click=${this.close}>Lukk</button>
      </section>
    `
  }

  /**
   * A completed purchase whose receipt the PROVIDER shows. Same side effects as
   * confirmOrder — `vio:payment-success` for the host and analytics, the
   * sponsor's cart cleared — but the screen is the provider's receipt, not our
   * "Takk!": two receipts for one purchase is one too many.
   */
  private showProviderReceipt(
    method: 'qliro' | 'walley' | 'kustom',
    sponsorId: number,
    result?: unknown,
    returnCheckoutId?: string,
  ): void {
    this.providerReceipt = method
    this.confirmedMethod = method
    this.open = true
    // Before the cart is cleared below: the checkout id goes with it. Back
    // from a redirect the state was re-opened without one (`Vio.checkout.open`
    // knows no checkout yet), so the return URL's id is passed in explicitly.
    const checkoutId = returnCheckoutId || this.checkoutState?.checkoutId
    this.setOrderSponsor(sponsorId, checkoutId)
    void this.emitPaymentSuccess(
      {
        method,
        sponsorId,
        result: result as PaymentSuccessResult | null | undefined,
        checkoutId,
        // Back from the provider's page: the cart of this tab need not be the paid one.
        ...(returnCheckoutId ? { returned: true } : {}),
      },
      checkoutId,
      sponsorId,
      () => {
        if (sponsorId) Vio.cart.clearSponsorCart(sponsorId)
      },
    )
  }

  /** «Avbryt» on the Vipps wait: stop asking Vipps and show the checkout again. */
  private cancelVippsWait = (): void => {
    this.vippsWaitCancelled = true
    this.wakeVippsPoll?.()
  }

  /** Back from the payment page, asking whether it was paid — and nothing
   * else on screen while we do. */
  private renderVerifying() {
    return html`
      <section class="verifying" role="status" aria-live="polite">
        <span class="verifying-spinner" aria-hidden="true"></span>
        <p class="verifying-text">${this.verifyingReturn}</p>
        <p class="verifying-hint">Dette kan ta litt tid. Ikke lukk siden.</p>
        ${this.vippsWaitCancellable
          ? html`
              <p class="verifying-hint">Lukket du Vipps uten å betale? Gå tilbake til kassen.</p>
              <button
                type="button"
                class="verifying-cancel"
                data-vio-cta="vipps_cancel_wait"
                @click=${this.cancelVippsWait}
              >
                Avbryt
              </button>
            `
          : nothing}
      </section>
    `
  }

  private renderConfirmation() {
    const o = this.confirmedOrder
    const email = o?.email || String(this.form.email ?? '').trim()
    const details: Array<[string, string]> = []
    if (o?.orderId) details.push(['Ordrenummer', `#${o.orderId}`])
    details.push(['Betalingsmåte', o?.paidWith || this.methodLabel(this.confirmedMethod)])
    if (o?.providerRef) details.push([o.providerRef.label, o.providerRef.value])
    if (email) details.push(['Kvittering til', email])
    // Who the order is with: the checkout's sponsor (see checkoutSponsorIdentity).
    const sponsor = this.checkoutSponsorIdentity()
    // A brand that shows its lowest price: the receipt as its cart (lowest-price-cart.ts).
    const lowest = o ? this.lowestPriceLines(o.items, o.items[0]?.sponsorId) : null
    return html`
      <section class="confirmation" part="confirmation">
        ${usableLogo(sponsor)
          ? html`<div class="confirm-brand" part="sponsor">
              ${renderSponsorMark(this, sponsor, { logo: 'confirm-brand-logo', name: 'confirm-brand-name' })}
            </div>`
          : ''}
        <header class="confirm-head">
          <div class="confirm-check" aria-hidden="true">✓</div>
          <div>
            <h3 class="confirm-title" part="confirm-title">Takk for bestillingen!</h3>
            ${sponsor?.name
              ? html`<p class="confirm-sponsor" part="confirm-sponsor">Du har handlet hos <strong>${sponsor.name}</strong>.</p>`
              : ''}
            <p class="confirm-text">
              Betalingen er bekreftet.${email
                ? html` Du får en ordrebekreftelse på e-post.`
                : ''}
            </p>
          </div>
        </header>

        <dl class="confirm-details" part="confirm-details">
          ${details.map(
            ([k, v]) =>
              html`<div><dt>${k}</dt><dd class=${k === o?.providerRef?.label ? 'ref' : ''}>${v}</dd></div>`,
          )}
        </dl>

        ${o && o.items.length > 0
          ? html`
              <div class="confirm-summary">
                <div class="confirm-label">Din bestilling</div>
                ${o.items.map(
                  (it) => html`
                    <div class="confirm-line">
                      ${it.imageUrl
                        ? html`<img class="confirm-thumb" src=${it.imageUrl} alt="" loading="lazy" />`
                        : html`<span class="confirm-thumb" aria-hidden="true"></span>`}
                      <span class="confirm-line-name">
                        ${it.brand ? html`<small>${it.brand}</small>` : ''}
                        <span>${it.name}</span>
                        <small>Antall: ${it.quantity}</small>
                      </span>
                      <span class="confirm-line-price">${renderLinePrice(lowest?.lines.get(it) ?? it)}</span>
                    </div>
                  `,
                )}
                ${lowest ? this.renderLowestPriceRows(lowest.totals, o.currency, 'confirm') : ''}
                ${!lowest && o.discount && o.discount.amount > 0
                  ? html`
                      <div class="order-row discount" part="confirm-discount">
                        <span>${discountRow(o.discount.amount, o.currency, o.discount.code).label}</span>
                        <span>${discountRow(o.discount.amount, o.currency, o.discount.code).value}</span>
                      </div>
                    `
                  : ''}
                ${(lowest ? [] : o.promotions ?? []).map(
                  (promotion) => html`
                    <div class="order-row discount" part="confirm-discount confirm-promotion">
                      <span>${promotionRowLabel(promotion.title)}</span>
                      <span>−${formatPrice(promotion.amount, o.currency)}</span>
                    </div>
                  `,
                )}
                ${o.shipping
                  ? html`
                      <div class="order-row">
                        <span>Frakt – ${o.shipping.name}</span>
                        <span>${o.shippingDiscount && o.shippingDiscount.amount > 0
                          ? html`${o.shipping.price > 0 ? html`<s class="shipping-before">${formatPrice(o.shipping.price, o.currency)}</s>` : ''}${
                              o.shipping.price - o.shippingDiscount.amount > 0.004
                                ? formatPrice(o.shipping.price - o.shippingDiscount.amount, o.currency)
                                : freeShippingLabel(o.shippingDiscount.label)}`
                          : formatShippingPrice(o.shipping.price, o.currency)}</span>
                      </div>
                    `
                  : ''}
                <div class="order-row total">
                  <span>Totalt</span><span>${formatPrice(o.total, o.currency)}</span>
                </div>
              </div>
            `
          : ''}
        <button class="confirm-close" data-vio-cta="close" @click=${this.close}>Fortsett å handle</button>
      </section>
    `
  }

  /**
   * Whether mounting an embedded checkout now would be starting a payment the
   * shopper asked for. Mounting CREATES an order at the provider (and a backend
   * checkout if there is none), so it must not happen on a confirmation return,
   * once this checkout's order is confirmed, or for a cart that cannot ship.
   */
  private mayStartEmbeddedPayment(): boolean {
    return (
      !this.returningFrom &&
      !this.orderConfirmed &&
      !this.providerReceipt &&
      !this.shippingBlocked &&
      this.shippingsSettled()
    )
  }

  /**
   * Whether we know enough about shipping to create an order. The provider
   * prices the order when it is created, so a first opening waits for the
   * shippings to answer: the cart may turn out unable to ship at all. A list
   * already on screen counts, and a later answer that blocks the cart takes
   * the widget down again (see `updated`).
   */
  private shippingsSettled(): boolean {
    return (
      this.items.length === 0 ||
      this.availableShippingsList.length > 0 ||
      this.shippingsReadyFor === this.embedSession()
    )
  }

  /** Why nothing can be paid: the cart's products cannot ship together. */
  private renderShippingBlocked() {
    return html`<div class="payment-error" role="alert">${VioCheckout.SHIPPING_BLOCKED_MESSAGE}</div>`
  }

  /**
   * The checkout an embedded widget's order belongs to. Kustom, Qliro and
   * Walley price the order when it is created, so a widget kept into a NEW
   * checkout shows — and charges — the cart it was created for.
   *
   * Closing drops the widgets, but a checkout can start again without a
   * close: in Vev the cart view opens on top of the checkout and "Til kassen"
   * calls `Vio.checkout.open()` again (Angelo, 2026-09-14: quantities raised
   * in the cart view, Qliro kept the old total). Every `open()` is a new
   * session, so a widget from an earlier one starts over.
   *
   * 0.11.3 compared the cart LINES instead, and that was wrong: within one
   * session the backend rewrites them (saving the shipping re-reads the cart),
   * so the first Qliro event after that — the customer picking a shipping —
   * tore the widget down mid-purchase (Alan, 2026-09-14). The session does
   * not change under the customer's hands.
   */
  private embedSession(): string {
    const s = this.checkoutState
    return `${s?.sponsorId ?? ''}|${s?.session ?? ''}`
  }

  /** Klarna Payments widget panel: shipping + category chips + widget + pay button. */
  /**
   * The cart a Kustom order describes. When it changes under a mounted
   * widget, the order is UPDATED in place (Kustom's rule) — see
   * syncKustomIfStale. The order is a photo of the lines, not of the form:
   * address and shipping live inside the widget.
   */
  private kustomCartKey(): string {
    return JSON.stringify([
      this.items.map((i) => [i.productId, i.variantId ?? '', i.quantity]),
      this.checkoutState?.subtotal ?? 0,
    ])
  }

  /** Mount the Kustom embedded checkout once it's the chosen method. */
  private async mountKustomIfNeeded(): Promise<void> {
    if (!this.open || !this.checkoutState) return
    if (this.checkoutState.paymentMethod !== 'kustom') return
    if (!this.mayStartEmbeddedPayment()) return
    if (this.kustomMounting || this.kustomSyncing) return
    // Already mounted for THIS checkout session — the KCO iframe manages
    // itself (address, shipping and totals live inside it). A new session
    // (closed and reopened) asks the backend again, which updates the same
    // order if it is still open.
    if (this.kustomMountedOrderId) {
      if (this.kustomMountedFor === this.embedSession()) return
      this.unmountKustom()
    }
    // Kustom's snippet resolves its mount point from the document: the
    // container lives in the light DOM and is projected into the panel
    // through a named slot, like every other third-party embed here.
    const container = this.lightContainer('vio-kustom-checkout-container', 'vio-kustom')

    const mountedFor = this.embedSession()
    const mountedKey = this.kustomCartKey()
    this.kustomMounting = true
    this.kustomNotice = null
    this.paymentError = null
    container.innerHTML = ''
    try {
      const order = await Vio.checkout.mountKustomCheckout(
        container,
        this.checkoutState.sponsorId,
        this.kustomHandlers(),
      )
      this.kustomMountedOrderId = order.order_id
      this.kustomMountedFor = mountedFor
      this.kustomMountedKey = mountedKey
      this.kustomShipping =
        order.shipping_name !== undefined || order.shipping_price !== undefined
          ? { name: order.shipping_name, price: order.shipping_price }
          : null
      this.kustomTotal = typeof order.total_price === 'number' ? order.total_price : null
    } catch (err) {
      if (typeof console !== 'undefined') {
        console.warn('[VioCheckout] Kustom mount failed:', err)
      }
      this.paymentError = friendlyPaymentError(errorText(err), 'kustom')
      Vio.checkout.selectPaymentMethod('' as PaymentMethod)
    } finally {
      this.kustomMounting = false
    }
  }

  /** What the widget tells us, kept only to show — never acted on server-side. */
  private kustomHandlers() {
    return {
      onOrderTotalChange: (minor: number) => {
        this.kustomTotal = minor / 100
      },
      onShippingOptionChange: (o: { name?: string; price?: number }) => {
        this.kustomShipping = {
          name: o?.name,
          price: typeof o?.price === 'number' ? o.price / 100 : undefined,
        }
      },
      onCannotComplete: () => {
        this.kustomNotice = 'Betalingen kunne ikke gjennomføres med valgt metode. Velg en annen betalingsmåte.'
      },
      onNetworkError: () => {
        this.kustomNotice = 'Mistet kontakt med betalingsvinduet. Last inn siden på nytt.'
      },
    }
  }

  /**
   * The cart changed under a mounted Kustom widget: suspend it, push the
   * cart into the same order, resume it. Never a second order, never a
   * widget showing a total the backend will not charge (the validation
   * callback would refuse it). A failed sync takes the widget down.
   *
   * Refused because another tab replaced this checkout (the cart is shared
   * between tabs; the change usually comes FROM that tab): the widget comes
   * down and the method is unselected, so nothing mounts again by itself.
   * Mounting again on its own would create a checkout for this tab and
   * replace the other tab's — the one the shopper is actually paying in.
   * Picking Kustom again here builds a checkout of this tab's own.
   */
  private syncKustomIfStale(): void {
    if (!this.kustomMountedOrderId || this.kustomMounting || this.kustomSyncing) return
    if (this.providerReceipt || this.returningFrom) return
    const key = this.kustomCartKey()
    if (key === this.kustomMountedKey) return
    this.kustomSyncing = true
    this.kustomMountedKey = key
    void Vio.checkout.syncKustomOrder(this.checkoutState?.sponsorId)
      .then((order) => {
        if (!order) throw new Error('no order')
        this.kustomMountedOrderId = order.order_id
        this.kustomTotal = typeof order.total_price === 'number' ? order.total_price : this.kustomTotal
      })
      .catch((err) => {
        if (typeof console !== 'undefined') {
          console.warn('[VioCheckout] Kustom sync failed:', err)
        }
        this.unmountKustom()
        if (isCheckoutSuperseded(err)) {
          this.paymentError = friendlyPaymentError(errorText(err), 'kustom')
          Vio.checkout.selectPaymentMethod('' as PaymentMethod)
          return
        }
        this.kustomNotice = 'Bestillingen ble endret. Last inn betalingen på nytt.'
      })
      .finally(() => {
        this.kustomSyncing = false
      })
  }

  private unmountKustom(): void {
    this.kustomMountedOrderId = null
    this.kustomMountedFor = null
    this.kustomMountedKey = null
    this.kustomShipping = null
    this.kustomTotal = null
    Vio.checkout.destroyKustomListeners()
    this.querySelector<HTMLElement>('#vio-kustom-checkout-container')?.remove()
  }

  private renderKustomPanel() {
    return html`
      <div class="kustom-panel">
        ${this.kustomMounting
          ? html`<div style="font-size:13px;opacity:0.7;padding:8px 0;">Laster Kustom…</div>`
          : ''}
        ${this.kustomSyncing
          ? html`<div style="font-size:13px;opacity:0.7;padding:8px 0;">Oppdaterer bestillingen…</div>`
          : ''}
        ${this.kustomNotice
          ? html`<div class="payment-notice">${this.kustomNotice}</div>`
          : ''}
        <slot name="vio-kustom"></slot>
      </div>
    `
  }

  /** Mount the Qliro embedded checkout once it's the chosen method. */

  /**
   * Container for a third-party embed, living in the LIGHT DOM.
   *
   * Qliro's (and Walley's) bootstrap script resolves its mount point from the
   * document, so a container inside this component's shadow root is invisible
   * to it and the widget silently never renders — verified against Qliro's
   * staging widget: identical snippet, light DOM renders the iframe, shadow
   * DOM renders nothing at all. The element is a child of the host (light DOM)
   * and is projected back into the panel through a named slot, so the layout
   * is unchanged. Kustom's KCO snippet resolves its own script's parent, so it
   * works either way and keeps using the shadow-root container.
   */
  private lightContainer(id: string, slotName: string): HTMLElement {
    let el = this.querySelector<HTMLElement>(`#${id}`)
    if (!el) {
      el = document.createElement('div')
      el.id = id
      el.setAttribute('slot', slotName)
      this.appendChild(el)
    }
    return el
  }

  private async mountQliroIfNeeded(): Promise<void> {
    if (!this.open || !this.checkoutState) return
    if (this.checkoutState.paymentMethod !== 'qliro') return
    if (!this.mayStartEmbeddedPayment()) return
    if (this.qliroMounting) return
    let container = this.lightContainer('vio-qliro-checkout-container', 'vio-qliro')
    if (this.qliroMountedOrderId && container.childElementCount > 0) {
      if (this.qliroMountedFor === this.embedSession()) return
      this.unmountQliro()
      container = this.lightContainer('vio-qliro-checkout-container', 'vio-qliro')
    }

    const mountedFor = this.embedSession()
    this.qliroMounting = true
    container.innerHTML = ''
    try {
      const order = await Vio.checkout.mountQliroCheckout(
        container,
        this.checkoutState.sponsorId,
      )
      this.qliroMountedOrderId = order.order_id
      this.qliroMountedFor = mountedFor
    } catch (err) {
      if (typeof console !== 'undefined') {
        console.warn('[VioCheckout] Qliro mount failed:', err)
      }
      this.paymentError = friendlyPaymentError(errorText(err), 'qliro')
      Vio.checkout.selectPaymentMethod('' as PaymentMethod)
    } finally {
      this.qliroMounting = false
    }
  }

  private unmountQliro(): void {
    this.qliroMountedOrderId = null
    this.qliroMountedFor = null
    this.qliroShipping = null
    // Release the q1 listeners with the widget they belong to — and any lock
    // still held, which would otherwise outlive the iframe.
    Vio.checkout.destroyQliroListeners()
    this.querySelector<HTMLElement>('#vio-qliro-checkout-container')?.remove()
  }

  private renderQliroPanel() {
    return html`
      <div class="qliro-panel">
        ${this.qliroMounting
          ? html`<div style="font-size:13px;opacity:0.7;padding:8px 0;">Laster Qliro…</div>`
          : ''}
        <slot name="vio-qliro"></slot>
      </div>
    `
  }

  /**
   * Mount the Walley embedded checkout once it's the chosen method. Unlike
   * Kustom/Qliro, success is signalled INLINE by Walley's own DOM event
   * (`walleyCheckoutPurchaseCompleted`) — no redirect round-trip needed, so
   * we handle it here instead of only in the confirmation-return branch.
   */
  private async mountWalleyIfNeeded(): Promise<void> {
    if (!this.open || !this.checkoutState) return
    if (this.checkoutState.paymentMethod !== 'walley') return
    if (!this.mayStartEmbeddedPayment()) return
    if (this.walleyMounting) return
    let container = this.lightContainer('vio-walley-checkout-container', 'vio-walley')
    if (this.walleyMountedOrderId && container.childElementCount > 0) {
      if (this.walleyMountedFor === this.embedSession()) return
      this.unmountWalley()
      container = this.lightContainer('vio-walley-checkout-container', 'vio-walley')
    }

    const mountedFor = this.embedSession()
    this.walleyMounting = true
    container.innerHTML = ''
    try {
      const order = await Vio.checkout.mountWalleyCheckout(
        container,
        this.checkoutState.sponsorId,
        () => {
          // The widget confirmed the purchase inline and shows its own
          // receipt — keep it on screen, as the confirmation-URL path does.
          this.showProviderReceipt('walley', this.checkoutState?.sponsorId ?? 0, {
            orderId: order.order_id,
          })
        },
      )
      this.walleyMountedOrderId = order.order_id
      this.walleyMountedFor = mountedFor
    } catch (err) {
      if (typeof console !== 'undefined') {
        console.warn('[VioCheckout] Walley mount failed:', err)
      }
      this.paymentError = friendlyPaymentError(errorText(err), 'walley')
      Vio.checkout.selectPaymentMethod('' as PaymentMethod)
    } finally {
      this.walleyMounting = false
    }
  }

  private unmountWalley(): void {
    this.walleyMountedOrderId = null
    this.walleyMountedFor = null
    this.querySelector<HTMLElement>('#vio-walley-checkout-container')?.remove()
  }

  private renderWalleyPanel() {
    return html`
      <div class="walley-panel">
        ${this.walleyMounting
          ? html`<div style="font-size:13px;opacity:0.7;padding:8px 0;">Laster Walley…</div>`
          : ''}
        <slot name="vio-walley"></slot>
      </div>
    `
  }

  /**
   * Mount the Nexi embedded checkout once it's the chosen method. Nexi's own
   * JS SDK renders into a LIGHT-DOM container (it refuses a shadow root);
   * completion is its `payment-completed` event — Nexi neither redirects nor
   * shows a receipt, so success lands in Vio's confirmation drawer. Shipping
   * is re-priced on `address-changed` (see the manager).
   */
  private async mountNexiIfNeeded(): Promise<void> {
    if (!this.open || !this.checkoutState) return
    if (this.checkoutState.paymentMethod !== 'nexi') return
    if (!this.mayStartEmbeddedPayment()) return
    if (this.nexiMounting) return
    let container = this.lightContainer('vio-nexi-checkout-container', 'vio-nexi')
    if (this.nexiMountedOrderId && container.childElementCount > 0) {
      if (this.nexiMountedFor === this.embedSession()) return
      this.unmountNexi()
      container = this.lightContainer('vio-nexi-checkout-container', 'vio-nexi')
    }

    const mountedFor = this.embedSession()
    const resumePaymentId = this.nexiResumePaymentId
    this.nexiResumePaymentId = null
    this.nexiMounting = true
    this.nexiShippingNotice = null
    container.innerHTML = ''
    try {
      const order = await Vio.checkout.mountNexiCheckout(container, this.checkoutState.sponsorId, {
        onCompleted: (paid) => this.onNexiCompleted(paid.order_id),
        onShipping: (result, err) => {
          const wanted = this.nexiShipping?.shipping_id
          const pickedNow = this.nexiPicking
          this.nexiPicking = false
          if (err || !result) {
            this.nexiShipping = null
            this.nexiShippingNotice = 'Kunne ikke beregne frakt. Prøv å endre adressen.'
          } else if (result.reason === 'AWAITING_ADDRESS') {
            // The rates of the market, shown before any address; nothing charged.
            this.nexiShipping = result
            this.nexiShippingNotice = null
          } else if (!result.ok) {
            this.nexiShipping = null
            this.nexiShippingNotice = 'Vi kan dessverre ikke sende til dette landet.'
          } else {
            this.nexiShipping = result
            if (result.repriced_at_pay) {
              // The payment was stopped: the total changed as the shopper pressed pay.
              this.nexiShippingNotice =
                'Frakten er oppdatert for leveringsadressen din. Sjekk totalen og trykk «Betal» igjen.'
            } else {
              // The address changed and the rate the shopper had does not reach it.
              this.nexiShippingNotice =
                !pickedNow && wanted && result.shipping_id !== wanted
                  ? `Valgt frakt leveres ikke til denne adressen. Vi har valgt ${result.shipping_name ?? 'en annen'}.`
                  : null
            }
          }
        },
      }, resumePaymentId ? { paymentId: resumePaymentId } : undefined)
      this.nexiMountedOrderId = order.order_id
      this.nexiMountedFor = mountedFor
    } catch (err) {
      if (typeof console !== 'undefined') {
        console.warn('[VioCheckout] Nexi mount failed:', err)
      }
      this.paymentError = friendlyPaymentError(errorText(err), 'nexi')
      Vio.checkout.selectPaymentMethod('' as PaymentMethod)
    } finally {
      this.nexiMounting = false
    }
  }

  /** payment-completed: the reservation exists — confirm like the redirect methods do. */
  private onNexiCompleted(paymentId: string): void {
    const spId = this.checkoutState?.sponsorId ?? 0
    const checkoutId = this.checkoutState?.checkoutId ?? ''
    // Nexi shows no receipt of its own (its docs leave the confirmation to the
    // merchant), so ours says what was bought. Snapshot BEFORE unmounting:
    // the charged total and the shipping live in Nexi's last re-pricing.
    const charged = this.nexiShipping?.ok ? this.nexiShipping.total_price : undefined
    this.confirmOrder('nexi', spId, { chargedTotal: charged })
    if (this.confirmedOrder) {
      this.confirmedOrder = {
        ...this.confirmedOrder,
        providerRef: { label: 'Nexi betalings-ID', value: paymentId },
      }
    }
    this.unmountNexi()
    if (checkoutId) void this.addNexiPaymentDetails(checkoutId, spId, paymentId)
  }

  /**
   * How it was paid and where the receipt goes — Nexi knows, we ask. Its
   * payment details can lag the completion event by a moment, hence the
   * few retries. Best effort: the confirmation stands without them.
   */
  private async addNexiPaymentDetails(
    checkoutId: string,
    sponsorId: number,
    paymentId: string,
  ): Promise<void> {
    for (const delay of VioCheckout.NEXI_DETAILS_DELAYS_MS) {
      if (delay) await new Promise((r) => setTimeout(r, delay))
      const o = await Vio.checkout.getNexiOrder(checkoutId, sponsorId).catch(() => null)
      const current = this.confirmedOrder
      // The shopper may have closed it, or started another purchase.
      if (!current || current.providerRef?.value !== paymentId) return
      if (!o) continue
      const paidWith = o.payment_method
        ? o.card_last4
          ? `${o.payment_method} •••• ${o.card_last4}`
          : o.payment_method
        : undefined
      this.confirmedOrder = {
        ...current,
        ...(paidWith ? { paidWith } : {}),
        ...(o.email ? { email: o.email } : {}),
      }
      if (paidWith) return
    }
  }

  private static readonly NEXI_DETAILS_DELAYS_MS = [0, 1500, 3000]

  private unmountNexi(): void {
    this.nexiMountedOrderId = null
    this.nexiMountedFor = null
    this.nexiShippingNotice = null
    this.nexiShipping = null
    this.nexiPicking = false
    Vio.checkout.destroyNexi()
    this.querySelector<HTMLElement>('#vio-nexi-checkout-container')?.remove()
  }

  /**
   * Nexi has no shipping picker: once an address is typed in the widget, the
   * rates that reach it are listed here and the pick is pushed to the payment.
   * With a single rate there is nothing to choose, so nothing is shown.
   */
  private renderNexiShippingChoice() {
    const options = this.nexiShipping?.options ?? []
    if (options.length < 2) return ''
    const currency = this.checkoutState?.currency || getGlobalCurrency()
    const current = this.nexiShipping?.shipping_id
    return html`
      <div class="ship-select nexi-ship" role="radiogroup" aria-label="Frakt">
        ${options.map(
          (o) => html`
            <button
              class="ship-opt ${current === o.id ? 'active' : ''}"
              role="radio"
              aria-checked=${current === o.id}
              ?disabled=${this.nexiPicking}
              @click=${() => void this.onPickNexiShipping(o.id)}
            >
              <span class="ship-meta"><b>${o.name}</b></span>
              <span class="ship-price">${this.renderShipOptionPrice(o.price, currency, current === o.id)}</span>
            </button>
          `,
        )}
      </div>
    `
  }

  private async onPickNexiShipping(id: string): Promise<void> {
    if (this.nexiPicking || id === this.nexiShipping?.shipping_id) return
    this.nexiPicking = true
    try {
      // The answer arrives through onShipping, which clears nexiPicking.
      await Vio.checkout.pickNexiShipping(id)
    } finally {
      this.nexiPicking = false
    }
  }

  /* ── Adyen: our form first, then Adyen's Drop-in on a session ─────────── */

  /**
   * What an embedded payment is a photo OF — an Adyen session, a Stripe
   * PaymentIntent. When any of it changes underneath, that photo no longer
   * describes the purchase: it is dropped, and the shopper asks for the
   * payment step again.
   */
  private embedPurchaseKey(): string {
    return JSON.stringify([
      this.embedFormKey(),
      this.items.map((i) => [i.productId, i.variantId ?? '', i.quantity]),
      this.checkoutState?.subtotal ?? 0,
    ])
  }

  /** The part of the photo the shopper types and picks. */
  private embedFormKey(): string {
    const f = this.form
    return JSON.stringify([
      f.firstName, f.lastName, f.email, f.address, f.postalCode, f.city, f.country ?? '',
      this.selectedShipping,
    ])
  }

  /** A mounted session whose purchase changed is taken down — never patched. */
  private dropStaleAdyen(): void {
    if (!this.adyenMounted || this.adyenMounting) return
    if (this.adyenMountedKey === this.embedPurchaseKey()) return
    this.unmountAdyen()
    this.adyenStale = true
  }

  private async mountAdyenIfNeeded(): Promise<void> {
    if (!this.open || !this.checkoutState) return
    if (this.checkoutState.paymentMethod !== 'adyen') return
    if (!this.mayStartEmbeddedPayment() || this.adyenSettled) return
    if (this.adyenMounting) return
    if (this.adyenMounted) {
      if (this.adyenMountedFor === this.embedSession()) return
      // A new checkout session: the photo belongs to the previous one.
      this.unmountAdyen()
    }
    // Only on the shopper's request, and only with a finished form.
    if (!this.adyenRequested || !this.isAddressValid || !this.hasSelectedShipping) return
    this.adyenRequested = false
    this.adyenMounting = true
    this.adyenStale = false
    this.paymentError = null
    const spId = this.checkoutState.sponsorId
    const mountedFor = this.embedSession()
    const formKey = this.embedFormKey()
    try {
      // The total depends on the shipping: persist the pick before the photo.
      const selectedOpt = this.shippingList.find((o) => o.id === this.selectedShipping)
      if (selectedOpt?.supplierId) {
        await Vio.checkout.updateShippingsBySupplier(
          [{ shipping_id: selectedOpt.id, supplier_id: Number(selectedOpt.supplierId) }],
          spId,
        )
      }
      await this.updateComplete
      const container = this.lightContainer('vio-adyen-checkout-container', 'vio-adyen')
      container.innerHTML = ''
      await Vio.checkout.mountAdyenCheckout(container, spId, this.form, {
        onCompleted: (payment, session) => this.onAdyenCompleted(spId, payment, session),
        onFailed: () => {
          // Refused or cancelled inside Drop-in. The session may be spent, so
          // the next attempt starts on a new one — on the shopper's request.
          this.unmountAdyen()
          this.paymentError = 'Betalingen ble ikke gjennomført. Prøv igjen, eller velg en annen betalingsmåte.'
        },
        onReplaced: (reason) => {
          // "Pay" was pressed on a session that no longer pays for this
          // checkout: nothing was charged. Take it down and say why.
          this.unmountAdyen()
          this.adyenStale = true
          if (reason === 'ALREADY_PAID') {
            this.adyenSettled = true
            this.paymentNotice = 'Denne bestillingen er allerede betalt.'
          }
        },
        onError: (error) => {
          if (typeof console !== 'undefined') console.warn('[VioCheckout] Adyen error:', error)
        },
      })
      // The shopper may have moved on while the session was being created.
      if (this.embedSession() !== mountedFor || this.checkoutState?.paymentMethod !== 'adyen' || !this.open) {
        this.unmountAdyen()
        return
      }
      // …or kept typing: the session was created from the form as it was.
      if (this.embedFormKey() !== formKey) {
        this.unmountAdyen()
        this.adyenStale = true
        return
      }
      this.adyenMounted = true
      this.adyenMountedFor = mountedFor
      // Taken NOW, not before: saving the shipping makes the backend rewrite
      // the cart lines, and that refresh is not a change by the shopper.
      this.adyenMountedKey = this.embedPurchaseKey()
    } catch (err) {
      this.unmountAdyen()
      this.paymentError =
        err instanceof AdyenOriginError
          ? 'Betaling er ikke aktivert for denne siden ennå. Ta kontakt med butikken.'
          : friendlyPaymentError(errorText(err), 'adyen')
      if (typeof console !== 'undefined') console.warn('[VioCheckout] Adyen mount failed:', err)
    } finally {
      this.adyenMounting = false
    }
  }

  private onAdyenCompleted(sponsorId: number, payment: AdyenPayment | null, session: AdyenSession): void {
    const outcome = adyenReturnOutcome(payment)
    // Whatever Adyen said, this session is spent.
    this.unmountAdyen()
    if (outcome === 'paid') {
      this.adyenSettled = true
      this.confirmOrder('adyen', sponsorId, {
        chargedTotal: payment?.total_price ?? session.total_price,
      })
      this.addAdyenPaymentDetails(payment)
    } else if (outcome === 'pending') {
      // Swish, Trustly…: Adyen confirms later, through its webhook. Same
      // promise the redirect methods make, and the cart stays as it is.
      this.adyenSettled = true
      this.paymentNotice =
        'Betalingen behandles fortsatt. Du får ordrebekreftelse på e-post når den er gjennomført. Handlekurven er uendret.'
    } else {
      this.paymentError = 'Betalingen ble ikke gjennomført. Prøv igjen, eller velg en annen betalingsmåte.'
    }
  }

  /** What Adyen told us about the payment, on Vio's confirmation. */
  private addAdyenPaymentDetails(payment: AdyenPayment | null): void {
    if (!this.confirmedOrder || !payment) return
    this.confirmedOrder = {
      ...this.confirmedOrder,
      ...(payment.psp_reference
        ? { providerRef: { label: 'Betalingsreferanse', value: payment.psp_reference } }
        : {}),
      ...(payment.payment_method ? { paidWith: payment.payment_method } : {}),
      ...(payment.email && !this.confirmedOrder.email ? { email: payment.email } : {}),
      ...(payment.shipping_name && !this.confirmedOrder.shipping
        ? { shipping: { name: payment.shipping_name, price: payment.shipping_price ?? 0 } }
        : {}),
    }
  }

  private unmountAdyen(): void {
    Vio.checkout.destroyAdyen()
    this.adyenMounted = false
    this.adyenMountedFor = null
    this.adyenMountedKey = null
    this.adyenRequested = false
    this.adyenStale = false
    this.querySelector('#vio-adyen-checkout-container')?.remove()
  }

  private renderAdyenPanel() {
    const ready = this.isAddressValid && this.hasSelectedShipping
    const showButton = !this.adyenMounted && !this.adyenMounting && !this.adyenSettled
    return html`
      <div class="adyen-panel">
        ${this.adyenMounting
          ? html`<div style="font-size:13px;opacity:0.7;padding:8px 0;">Laster betaling…</div>`
          : ''}
        ${this.adyenStale && showButton
          ? html`<div class="payment-notice">Bestillingen ble endret. Oppdater betalingen for å fortsette.</div>`
          : ''}
        ${showButton
          ? html`
              <button
                class="payment-btn primary complete-cta"
                ?disabled=${!ready}
                title=${!this.isAddressValid
                  ? 'Vennligst fyll ut leveringsadresse'
                  : !this.hasSelectedShipping
                    ? 'Vennligst velg en fraktmetode'
                    : ''}
                data-vio-cta="pay_adyen"
                @click=${() => {
                  this.adyenRequested = true
                }}
              >
                ${this.adyenStale ? 'Oppdater betaling' : `Gå til betaling · ${this.payTotalLabel()}`}
              </button>
            `
          : ''}
        <slot name="vio-adyen"></slot>
      </div>
    `
  }

  /* ── Stripe, native: the Payment Element on our own page ──────────────── */

  /** A mounted Element whose purchase changed is taken down — never patched. */
  private dropStaleStripe(): void {
    if (!this.stripeMounted || this.stripeMounting) return
    if (this.stripeMountedKey === this.embedPurchaseKey()) return
    this.unmountStripe()
    this.stripeStale = true
  }

  private async mountStripeIfNeeded(): Promise<void> {
    if (!this.open || !this.checkoutState) return
    if (this.checkoutState.paymentMethod !== 'stripe' || this.stripeMode !== 'native') return
    if (!this.mayStartEmbeddedPayment() || this.stripeSettled) return
    if (this.stripeMounting) return
    if (this.stripeMounted) {
      if (this.stripeMountedFor === this.embedSession()) return
      // A new checkout session: the PaymentIntent belongs to the previous one.
      this.unmountStripe()
    }
    // Only on the shopper's request, and only with a finished form: creating
    // the Element mints a PaymentIntent for the total as it stands.
    if (!this.stripeRequested || !this.isAddressValid || !this.hasSelectedShipping) return
    this.stripeRequested = false
    this.stripeMounting = true
    this.stripeStale = false
    this.paymentError = null
    const spId = this.checkoutState.sponsorId
    const mountedFor = this.embedSession()
    const formKey = this.embedFormKey()
    try {
      // The total depends on the shipping: persist the pick before the photo.
      const selectedOpt = this.shippingList.find((o) => o.id === this.selectedShipping)
      if (selectedOpt?.supplierId) {
        await Vio.checkout.updateShippingsBySupplier(
          [{ shipping_id: selectedOpt.id, supplier_id: Number(selectedOpt.supplierId) }],
          spId,
        )
      }
      await this.updateComplete
      const container = this.lightContainer('vio-stripe-checkout-container', 'vio-stripe')
      container.innerHTML = ''
      this.stripeReady = false
      const mounted = await Vio.checkout.mountStripeCheckout(container, spId, this.form, {
        // `mount()` resolves before Stripe paints anything — seconds before,
        // on a cold cache. Its own "ready" is what turns the spinner off.
        onReady: () => {
          this.stripeReady = true
        },
        onLoadError: (message) => {
          this.unmountStripe()
          if (typeof console !== 'undefined') {
            console.warn('[VioCheckout] Stripe Payment Element failed to load:', message)
          }
          this.paymentError = friendlyPaymentError(message, 'stripe')
        },
      })
      // The shopper may have moved on while the intent was being created.
      if (
        this.embedSession() !== mountedFor ||
        this.checkoutState?.paymentMethod !== 'stripe' ||
        !this.open
      ) {
        this.unmountStripe()
        return
      }
      // …or kept typing: the intent was minted from the form as it was.
      if (this.embedFormKey() !== formKey) {
        this.unmountStripe()
        this.stripeStale = true
        return
      }
      this.stripeElement = mounted.handle
      this.stripeCheckoutId = mounted.checkoutId
      this.stripeMounted = true
      this.stripeMountedFor = mountedFor
      // Taken NOW: saving the shipping makes the backend rewrite the cart
      // lines, and that refresh is not a change by the shopper.
      this.stripeMountedKey = this.embedPurchaseKey()
    } catch (err) {
      this.unmountStripe()
      this.paymentError = friendlyPaymentError(errorText(err), 'stripe')
      if (typeof console !== 'undefined') console.warn('[VioCheckout] Stripe mount failed:', err)
    } finally {
      this.stripeMounting = false
    }
  }

  /**
   * Pay with the mounted Element. Stripe answers the BROWSER; the order is
   * created server-side by the `payment_intent.succeeded` webhook, so a
   * success is then waited for on the checkout itself.
   */
  private async onStripePay(): Promise<void> {
    if (!this.stripeElement || this.stripePaying) return
    const spId = this.checkoutState?.sponsorId ?? 0
    const checkoutId = this.stripeCheckoutId
    // Taken before the Element goes away: the receipt prints what was charged.
    const charged = (this.checkoutState?.subtotal ?? 0) + this.shippingMajor()
    this.stripePaying = true
    this.paymentError = null
    try {
      const outcome = await this.stripeElement.confirm()
      if (outcome.status === 'failed') {
        // Nothing was charged and the Element is still usable: a declined
        // card or a wrong CVC is fixed in place, without a new intent.
        this.paymentError =
          outcome.message ||
          'Betalingen ble ikke gjennomført. Prøv igjen, eller velg en annen betalingsmåte.'
        return
      }
      // Authorised. Whatever happens next, this intent is spent.
      this.stripeSettled = true
      this.unmountStripe()
      const settled = checkoutId
        ? await this.waitForStripeOrder(checkoutId, spId)
        : ('pending' as const)
      if (settled === 'paid') {
        // What Stripe charged is the total WITH shipping — the subtotal alone
        // would print a receipt for less than the shopper paid.
        this.confirmOrder('stripe', spId, { chargedTotal: charged })
      } else if (settled === 'duplicate') {
        // The cart was paid in another tab; the server gives Stripe's charge back.
        this.stripeSettled = false
        this.paymentError = CART_PAID_MESSAGE
      } else if (settled === 'failed') {
        this.stripeSettled = false
        this.paymentError = 'Betalingen ble avbrutt eller feilet. Vennligst prøv igjen.'
      } else {
        // The charge went through but the order has not landed yet (or Stripe
        // is still processing). Same promise the redirect methods make.
        this.paymentNotice =
          'Betalingen behandles fortsatt. Du får ordrebekreftelse på e-post når den er gjennomført. Handlekurven er uendret.'
      }
    } catch (err) {
      this.paymentError = `Betalingen kunne ikke fullføres: ${
        err instanceof Error ? err.message : String(err)
      }`
      if (typeof console !== 'undefined') console.warn('[VioCheckout] Stripe confirm failed:', err)
    } finally {
      this.stripePaying = false
    }
  }

  /**
   * Wait for Stripe's webhook to make the checkout paid — the same window the
   * redirect return uses, and ONLY the status: a Stripe checkout carries
   * `origin_payment_id` from the moment the intent is created, so that
   * pointer would read as paid before anyone paid.
   */
  private async waitForStripeOrder(
    checkoutId: string,
    sponsorId: number,
  ): Promise<'paid' | 'failed' | 'pending' | 'duplicate'> {
    for (const delayMs of VioCheckout.RETURN_VERIFY_DELAYS_MS) {
      if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs))
      try {
        const checkout = await Vio.checkout.getCheckout(checkoutId, sponsorId || undefined)
        const status = String(checkout?.status ?? '').toLowerCase()
        if (checkout?.duplicate_of) return 'duplicate'
        if (VioCheckout.FAILED_STATUSES.has(status)) return 'failed'
        if (VioCheckout.PAID_STATUSES.has(status)) return 'paid'
      } catch (err) {
        if (typeof console !== 'undefined') {
          console.warn('[VioCheckout] Stripe order check failed:', err)
        }
      }
    }
    return 'pending'
  }

  private unmountStripe(): void {
    Vio.checkout.destroyStripe()
    this.stripeReady = false
    this.stripeElement = null
    this.stripeCheckoutId = null
    this.stripeMounted = false
    this.stripeMountedFor = null
    this.stripeMountedKey = null
    this.stripeRequested = false
    this.stripeStale = false
    this.querySelector('#vio-stripe-checkout-container')?.remove()
  }

  private renderStripePanel() {
    const ready = this.isAddressValid && this.hasSelectedShipping
    const showButton = !this.stripeMounted && !this.stripeMounting && !this.stripeSettled
    return html`
      <div class="stripe-panel">
        ${this.stripeMounting || (this.stripeMounted && !this.stripeReady)
          ? html`<div style="font-size:13px;opacity:0.7;padding:8px 0;">Laster betaling…</div>`
          : ''}
        ${this.stripeStale && showButton
          ? html`<div class="payment-notice">Bestillingen ble endret. Oppdater betalingen for å fortsette.</div>`
          : ''}
        ${showButton
          ? html`
              <button
                class="payment-btn primary complete-cta"
                ?disabled=${!ready}
                title=${!this.isAddressValid
                  ? 'Vennligst fyll ut leveringsadresse'
                  : !this.hasSelectedShipping
                    ? 'Vennligst velg en fraktmetode'
                    : ''}
                data-vio-cta="pay_stripe"
                @click=${() => {
                  this.stripeRequested = true
                }}
              >
                ${this.stripeStale ? 'Oppdater betaling' : `Gå til betaling · ${this.payTotalLabel()}`}
              </button>
            `
          : ''}
        <slot name="vio-stripe"></slot>
        ${this.stripeMounted
          ? html`
              <button
                class="payment-btn primary complete-cta"
                ?disabled=${this.stripePaying || !this.stripeReady}
                data-vio-cta="pay_stripe_confirm"
                @click=${() => void this.onStripePay()}
              >
                ${this.stripePaying ? 'Betaler…' : `Betal ${this.payTotalLabel()}`}
              </button>
            `
          : ''}
      </div>
    `
  }

  private renderNexiPanel() {
    return html`
      <div class="nexi-panel">
        ${this.nexiMounting
          ? html`<div style="font-size:13px;opacity:0.7;padding:8px 0;">Laster Nexi…</div>`
          : ''}
        ${this.renderNexiShippingChoice()}
        <slot name="vio-nexi"></slot>
        ${this.nexiShippingNotice
          ? html`<div class="payment-notice">${this.nexiShippingNotice}</div>`
          : ''}
      </div>
    `
  }

  private renderKlarnaPanel() {
    const currency = this.checkoutState?.currency || getGlobalCurrency()
    return html`
      <div class="klarna-panel">
        ${this.express
          ? html`
              <div class="ship-select" role="radiogroup" aria-label="Frakt">
                ${this.shippingList.map(
                  (o) => html`
                    <button
                      class="ship-opt ${this.selectedShipping === o.id ? 'active' : ''}"
                      role="radio"
                      aria-checked=${this.selectedShipping === o.id}
                      ?disabled=${this.klarnaMounting}
                      @click=${() => void this.onSelectShipping(o.id)}
                    >
                      <span class="ship-meta">
                        <b>${o.method || o.name}</b><span>${o.description}</span>
                      </span>
                      <span class="ship-price">
                        ${this.renderShipOptionPrice(
                          o.priceMajor ?? o.price / 100,
                          o.currency || currency,
                          o.id === this.shippingOption?.id,
                        )}
                      </span>
                    </button>
                  `,
                )}
              </div>
            `
          : ''}
        ${this.klarnaCategories.length > 1
          ? html`
              <div class="klarna-cats">
                ${this.klarnaCategories.map(
                  (c) => html`
                    <button
                      class="klarna-cat ${this.klarnaSelectedCat === c.identifier ? 'active' : ''}"
                      @click=${() => void this.onKlarnaCategory(c.identifier)}
                    >
                      ${c.name}
                    </button>
                  `,
                )}
              </div>
            `
          : ''}
        ${this.klarnaMounting
          ? html`
              <div style="padding: 20px; text-align: center; color: var(--vio-color-text-secondary, #666); font-size: 14px;">
                Klargjør Klarna-betaling…
              </div>
            `
          : ''}
        <div class="klarna-widget" id="vio-klarna-payments-container"></div>
        <button
          class="payment-btn primary complete-cta"
          data-vio-cta="pay_klarna"
          @click=${() => void this.onKlarnaAuthorize()}
          ?disabled=${this.klarnaAuthorizing ||
          !this.klarnaHandle ||
          this.klarnaMounting ||
          (!this.express && (!this.isAddressValid || !this.hasSelectedShipping))}
        >
          ${this.klarnaAuthorizing
            ? 'Behandler…'
            : this.klarnaMounting
              ? 'Klargjør Klarna…'
              : `Betal ${this.payTotalLabel()} med Klarna`}
        </button>
      </div>
    `
  }

  /** Express layout — only the Klarna widget + a compact order summary. */
  private renderKlarnaExpress() {
    const currency = this.checkoutState?.currency || getGlobalCurrency()
    if (!this.klarnaAvailable) {
      // Klarna's script can be blocked (adblocker / CSP) — never leave the
      // buyer in a dead end with a permanently disabled button.
      return html`
        <section class="section">
          <h3 class="section-heading">Kjøp med Klarna</h3>
          <div class="payment-error">
            Klarna er ikke tilgjengelig akkurat nå (kan være blokkert av nettleseren).
          </div>
          <button
            class="payment-btn primary complete-cta"
            @click=${() => {
              this.express = false
            }}
          >
            Gå til vanlig kasse
          </button>
        </section>
      `
    }
    return html`
      <section class="section">
        <h3 class="section-heading">Kjøp med Klarna</h3>
        ${this.items.length > 0
          ? html`
              <div class="express-summary">
                ${this.items.map(
                  (item) => html`
                    <div class="order-row">
                      <span>${item.brand ? `${item.brand} ` : ''}${item.name} ×${item.quantity}</span>
                      <span>${formatPrice(item.unitPrice * item.quantity, item.currency || currency)}</span>
                    </div>
                  `,
                )}
                <div class="order-row">
                  <span>Frakt${this.shippingOption ? ` – ${this.shippingOption.method}` : ''}</span>
                  <span>${formatShippingPrice(this.shippingMajor(), currency)}</span>
                </div>
                <div class="order-row total">
                  <span>Totalt</span><span>${this.payTotalLabel()}</span>
                </div>
              </div>
            `
          : ''}
        ${this.shippingBlocked ? this.renderShippingBlocked() : this.renderKlarnaPanel()}
        ${this.paymentNotice
          ? html`<div class="payment-notice">${this.paymentNotice}</div>`
          : ''}
        ${this.paymentError
          ? html`<div class="payment-error">${this.paymentErrorShown}</div>`
          : ''}
      </section>
    `
  }

  private renderCheckoutBody() {
    const chosen = this.checkoutState?.paymentMethod
    // Never a non-Vipps pay button while a discount code is on the cart (updated() unchooses it).
    const method = chosen && this.discountOff(chosen) ? undefined : chosen
    const showCompleteCta = !!method && !this.isExpressMethod(method)
    // Method first (Angelo, 2026-09-22): our delivery form is asked only once
    // the shopper has chosen a method that needs it. Asking it up front made
    // anyone who then chose Nexi, Qliro, Kustom or Walley type it all again
    // in the provider's widget (Alan, QA 2026-09-21). With a single method
    // there is no choice to make: it is selected on opening
    // (autoSelectSoleMethod), so the form — or the widget — comes straight up.
    const needsOurForm = !!method && !collectsOwnAddress(method)
    // A brand that shows its lowest price: the summary's lines priced from it (lowest-price-cart.ts).
    const summaryLowest = this.lowestPriceSummary()
    return html`
          ${needsOurForm
            ? html`
          <section class="section address-section">
            <div class="section-label">Steg 1</div>
            <h3 class="section-heading">Leveringsadresse</h3>
            <div class="form-row">
              <div class="field">
                <label>Fornavn *</label>
                <input
                  type="text"
                  required
                  autocomplete="given-name"
                  .value=${this.form.firstName}
                  @input=${(e: InputEvent) =>
                    this.onFieldChange('firstName', (e.target as HTMLInputElement).value)}
                />
              </div>
              <div class="field">
                <label>Etternavn *</label>
                <input
                  type="text"
                  required
                  autocomplete="family-name"
                  .value=${this.form.lastName}
                  @input=${(e: InputEvent) =>
                    this.onFieldChange('lastName', (e.target as HTMLInputElement).value)}
                />
              </div>
            </div>
            <div class="field">
              <label>E-post *</label>
              <input
                type="email"
                required
                autocomplete="email"
                .value=${this.form.email}
                @input=${(e: InputEvent) =>
                  this.onFieldChange('email', (e.target as HTMLInputElement).value)}
              />
            </div>
            <div class="field">
              <label for="vio-checkout-phone">${this.phoneRequired ? 'Mobilnummer *' : 'Mobilnummer (valgfritt)'}</label>
              <input
                id="vio-checkout-phone"
                class="phone-input"
                type="tel"
                ?required=${this.phoneRequired}
                inputmode="tel"
                autocomplete="tel"
                placeholder=${this.phoneCountry.toUpperCase() === 'NO' ? '8 siffer' : '+46 70 123 45 67'}
                aria-invalid=${this.phoneError ? 'true' : 'false'}
                .value=${this.form.phone ?? ''}
                @input=${(e: InputEvent) =>
                  this.onFieldChange('phone', (e.target as HTMLInputElement).value)}
              />
              ${this.phoneError
                ? html`<div class="field-error" role="alert">Skriv et gyldig mobilnummer (med landskode, f.eks. +46, hvis det ikke er norsk)</div>`
                : ''}
            </div>
            <div class="field">
              <label>Adresse *</label>
              <input
                type="text"
                required
                autocomplete="street-address"
                .value=${this.form.address}
                @input=${(e: InputEvent) =>
                  this.onFieldChange('address', (e.target as HTMLInputElement).value)}
              />
            </div>
            <div class="form-row">
              <div class="field">
                <label>Postnummer *</label>
                <input
                  type="text"
                  required
                  autocomplete="postal-code"
                  .value=${this.form.postalCode}
                  @input=${(e: InputEvent) =>
                    this.onFieldChange('postalCode', (e.target as HTMLInputElement).value)}
                />
              </div>
              <div class="field">
                <label>Sted *</label>
                <input
                  type="text"
                  required
                  autocomplete="address-level2"
                  .value=${this.form.city}
                  @input=${(e: InputEvent) =>
                    this.onFieldChange('city', (e.target as HTMLInputElement).value)}
                />
              </div>
            </div>
            ${this.availableShippingsList.length > 0
              ? html`
                  <div class="ship-block" style="margin-top: 16px;">
                    <label style="display: block; font-weight: 600; font-size: 13px; margin-bottom: 8px;">
                      Fraktmetode *
                    </label>
                    <div class="ship-select">
                      ${this.availableShippingsList.map(
                        (o) => html`
                          <button
                            type="button"
                            class="ship-opt ${this.selectedShipping === o.id ? 'active' : ''}"
                            @click=${() => void this.onSelectShipping(o.id)}
                          >
                            <span class="ship-meta">
                              <b>${o.method || o.name}</b>
                              ${o.description ? html`<span>${o.description}</span>` : ''}
                            </span>
                            <span class="ship-price">
                              ${this.renderShipOptionPrice(
                                o.priceMajor ?? o.price / 100,
                                o.currency || this.checkoutState?.currency || 'NOK',
                                o.id === this.shippingOption?.id,
                              )}
                            </span>
                          </button>
                        `,
                      )}
                    </div>
                  </div>
                `
              : ''}
          </section>
          `
            : ''}

          <section class="section">
            <div class="section-label">
              ${needsOurForm ? 'Steg 2' : 'Betaling'}
            </div>
            ${this.shippingBlocked
              ? this.renderShippingBlocked()
              : method
              ? html`
                  <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px;">
                    <h3 class="section-heading" style="margin:0;">
                      Betalingsmåte: <b>${this.methodLabel(method)}</b>
                    </h3>
                    ${(this.availableMethods?.length ?? 2) > 1
                      ? html`
                          <button
                            type="button"
                            style="background:none; border:none; color:var(--vio-color-accent, #c14a3b); text-decoration:underline; font-size:13px; cursor:pointer;"
                            @click=${() => this.unchooseMethod()}
                          >
                            Endre
                          </button>
                        `
                      : ''}
                  </div>

                  ${method === 'klarna' ? this.renderKlarnaPanel() : ''}
                  ${method === 'kustom' ? this.renderKustomPanel() : ''}
                  ${method === 'qliro' ? this.renderQliroPanel() : ''}
                  ${method === 'walley' ? this.renderWalleyPanel() : ''}
                  ${method === 'nexi' ? this.renderNexiPanel() : ''}
                  ${method === 'adyen' ? this.renderAdyenPanel() : ''}
                  ${method === 'stripe' && this.stripeMode === 'native'
                    ? this.renderStripePanel()
                    : ''}
                  ${method === 'stripe' && this.stripeMode !== 'native'
                    ? html`
                        <button
                          class="payment-btn primary complete-cta"
                          data-vio-cta="pay_stripe"
                          @click=${() => void this.onPay('stripe')}
                          ?disabled=${this.stripeLoading || !this.cartPayable || !this.isAddressValid || !this.hasSelectedShipping}
                          title=${!this.isAddressValid
                            ? 'Vennligst fyll ut leveringsadresse'
                            : !this.hasSelectedShipping
                              ? 'Vennligst velg en fraktmetode'
                              : ''}
                        >
                          ${this.stripeLoading
                            ? 'Går til Stripe…'
                            : `Betal ${this.payTotalLabel()} med Stripe`}
                        </button>
                      `
                    : ''}
                  ${method === 'vipps'
                    ? html`
                        <button
                          class="payment-btn primary complete-cta"
                          data-vio-cta="pay_vipps"
                          @click=${() => void this.onPay('vipps')}
                          ?disabled=${this.vippsLoading || !this.cartPayable || !this.isAddressValid || !this.hasSelectedShipping}
                          title=${!this.isAddressValid
                            ? 'Vennligst fyll ut leveringsadresse'
                            : !this.hasSelectedShipping
                              ? 'Vennligst velg en fraktmetode'
                              : ''}
                        >
                          ${this.vippsLoading
                            ? 'Går til Vipps…'
                            : `Betal ${this.payTotalLabel()} med Vipps`}
                        </button>
                      `
                    : ''}
                  ${method === 'apple-pay'
                    ? html`
                        <button
                          class="payment-btn primary complete-cta"
                          data-vio-cta="pay_apple_pay"
                          @click=${() => void this.onPay('apple-pay')}
                          ?disabled=${this.applePayInProgress || !this.cartPayable || !this.isAddressValid || !this.hasSelectedShipping}
                          title=${!this.isAddressValid
                            ? 'Vennligst fyll ut leveringsadresse'
                            : !this.hasSelectedShipping
                              ? 'Vennligst velg en fraktmetode'
                              : ''}
                        >
                          ${this.applePayInProgress
                            ? 'Åpner…'
                            : `Betal ${this.payTotalLabel()} med Apple Pay`}
                        </button>
                      `
                    : ''}
                  ${showCompleteCta && method !== 'stripe' && method !== 'vipps'
                    ? html`
                        <button
                          class="payment-btn primary complete-cta"
                          data-vio-cta=${`pay_${ctaMethod(method)}`}
                          @click=${this.onCompleteOrder}
                          ?disabled=${!this.cartPayable || !this.isAddressValid || !this.hasSelectedShipping}
                          title=${!this.isAddressValid
                            ? 'Vennligst fyll ut leveringsadresse'
                            : !this.hasSelectedShipping
                              ? 'Vennligst velg en fraktmetode'
                              : ''}
                        >
                          Betal ${this.payTotalLabel()} med ${this.methodLabel(method ?? null)}
                        </button>
                      `
                    : ''}
                  ${needsOurForm && !this.isAddressValid
                    ? html`
                        <div style="font-size: 12px; color: var(--vio-color-accent, #c14a3b); text-align: center; margin-top: 8px;">
                          Vennligst fyll ut leveringsadresse for å fullføre betalingen
                        </div>
                      `
                    : needsOurForm && !this.hasSelectedShipping
                      ? html`
                          <div style="font-size: 12px; color: var(--vio-color-accent, #c14a3b); text-align: center; margin-top: 8px;">
                            Vennligst velg en fraktmetode for å fullføre betalingen
                          </div>
                        `
                      : ''}
                `
              : !this.checkoutState
                ? // Nothing to ask the methods for (loadAvailablePaymentMethods
                  // needs a checkout): the spinner would never end.
                  html`
                    <h3 class="section-heading">Velg betalingsmåte</h3>
                    <p class="payment-loading">${EMPTY_CART_MESSAGE}</p>
                  `
              : !this.paymentMethodsResolved
                ? html`
                    <h3 class="section-heading">Velg betalingsmåte</h3>
                    <div class="payment-loading">
                      <span class="payment-spinner" aria-hidden="true"></span>
                      <span>Henter betalingsmåter…</span>
                    </div>
                  `
                : html`
                  <h3 class="section-heading">Velg betalingsmåte</h3>
                  <div class="payment-grid">
                    ${this.methodEnabled('apple-pay') &&
                    this.applePayAvailable &&
                    !this.stripeOwnsWallets()
                      ? html`
                          <button
                            class="payment-btn primary"
                            data-vio-cta="select_apple_pay"
                            data-vio-cta-label="Apple Pay"
                            @click=${() => this.onPay('apple-pay')}
                            ?disabled=${this.applePayInProgress || this.discountOff('apple-pay')}
                            ?data-discount-off=${this.discountOff('apple-pay')}
                          >
                            ${this.applePayInProgress
                              ? 'Åpner…'
                              : html`<span style="display:inline-flex;align-items:center;gap:6px"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style="width:18px;height:18px"><path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09l.01-.01zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z"/></svg>Apple Pay</span>`}
                          </button>
                        `
                      : ''}
                    ${this.methodEnabled('stripe')
                      ? html`
                          <button
                            class="payment-btn"
                            data-vio-cta="select_stripe"
                            data-vio-cta-label="Stripe"
                            @click=${() => this.onPay('stripe')}
                            ?disabled=${this.stripeLoading || this.discountOff('stripe')}
                            ?data-discount-off=${this.discountOff('stripe')}
                          >
                            <img src=${STRIPE_LOGO_SRC} style="height: 20px; display: block;" alt="Stripe" />
                          </button>
                        `
                      : ''}
                    ${this.methodEnabled('klarna') && this.klarnaAvailable
                      ? html`
                          <button class="payment-btn" data-vio-cta="select_klarna" data-vio-cta-label="Klarna" @click=${() => this.onPay('klarna')} ?disabled=${this.discountOff('klarna')} ?data-discount-off=${this.discountOff('klarna')}>
                            Klarna
                          </button>
                        `
                      : ''}
                    ${this.methodEnabled('kustom')
                      ? html`
                          <button class="payment-btn" data-vio-cta="select_kustom" data-vio-cta-label="Kustom" @click=${() => this.onPay('kustom')} ?disabled=${this.discountOff('kustom')} ?data-discount-off=${this.discountOff('kustom')}>
                            <span style="font-weight:800;font-size:16px;letter-spacing:-0.01em">Kustom</span>
                          </button>
                        `
                      : ''}
                    ${this.methodEnabled('qliro')
                      ? html`
                          <button class="payment-btn" data-vio-cta="select_qliro" data-vio-cta-label="Qliro" @click=${() => this.onPay('qliro')} ?disabled=${this.discountOff('qliro')} ?data-discount-off=${this.discountOff('qliro')}>
                            <span style="font-weight:800;font-size:16px;letter-spacing:-0.01em">Qliro</span>
                          </button>
                        `
                      : ''}
                    ${this.methodEnabled('walley')
                      ? html`
                          <button class="payment-btn" data-vio-cta="select_walley" data-vio-cta-label="Walley" @click=${() => this.onPay('walley')} ?disabled=${this.discountOff('walley')} ?data-discount-off=${this.discountOff('walley')}>
                            <span style="font-weight:800;font-size:16px;letter-spacing:-0.01em">Walley</span>
                          </button>
                        `
                      : ''}
                    ${this.methodEnabled('nexi')
                      ? html`
                          <button class="payment-btn" data-vio-cta="select_nexi" data-vio-cta-label="Nexi" @click=${() => this.onPay('nexi')} ?disabled=${this.discountOff('nexi')} ?data-discount-off=${this.discountOff('nexi')}>
                            <span style="font-weight:800;font-size:16px;letter-spacing:-0.01em">Nexi</span>
                          </button>
                        `
                      : ''}
                    ${this.methodEnabled('adyen')
                      ? html`
                          <button class="payment-btn" data-vio-cta="select_adyen" @click=${() => this.onPay('adyen')} ?disabled=${this.discountOff('adyen')} ?data-discount-off=${this.discountOff('adyen')}>
                            <span style="font-weight:700;font-size:15px;letter-spacing:-0.01em">${this.methodLabel('adyen')}</span>
                          </button>
                        `
                      : ''}
                    ${this.methodEnabled('vipps')
                      ? html`
                          <button class="payment-btn" data-vio-cta="select_vipps" @click=${() => this.onPay('vipps')} aria-label="Vipps" ?disabled=${this.discountOff('vipps')} ?data-discount-off=${this.discountOff('vipps')}>
                            ${this.vippsOfficial
                              ? html`<vipps-mobilepay-button
                                  brand="vipps"
                                  variant="primary"
                                  rounded="true"
                                  compact="true"
                                  style="pointer-events:none"
                                ></vipps-mobilepay-button>`
                              : html`<span style="color:#ff5b24;font-weight:800;font-size:17px;letter-spacing:-0.02em">vipps</span>`}
                          </button>
                        `
                      : ''}
                  </div>
                  ${this.noMethodTakesDiscount
                    ? renderDiscountDeadEnd({
                        removing: this.discountRemoval === 'removing',
                        failed: this.discountRemoval === 'failed',
                        onRemove: this.onRemoveDeadEndDiscount,
                      })
                    : this.discountOnCart && (this.offeredMethods() ?? []).some((m) => this.discountOff(m))
                      ? renderVippsOnlyNote({ promotion: this.discountIsPromotion, offered: this.offeredMethodInfo })
                      : ''}
                `}
            ${this.paymentNotice
              ? html`<div class="payment-notice">${this.paymentNotice}</div>`
              : ''}
            ${this.paymentError
              ? html`<div class="payment-error">${this.paymentErrorShown}</div>`
              : ''}
          </section>

          ${this.items.length > 0
            ? html`
                <section class="order-summary">
                  ${this.items.map(
                    (item) => html`
                      <div class="order-line">
                        <div class="order-line-img">
                          ${item.imageUrl ? lineThumbnail(item, item.name) : ''}
                        </div>
                        <div class="order-line-meta">
                          <span>${item.brand}</span>
                          <b>${item.name}</b>
                          ${this.summaryPromotionTitle(item) !== null
                            ? renderPromotionChip(
                                this.summaryPromotionTitle(item) || undefined,
                                item,
                                this.checkoutState?.currency,
                                summaryLowest ? lineSaving(summaryLowest.lines.get(item) ?? item, summaryLowest.totals.whole) : undefined,
                              )
                            : ''}
                          <span>×${item.quantity}</span>
                        </div>
                        <div class="order-line-price">${this.summaryPromotionTitle(item) !== null
                          ? renderPromotionLinePrice(summaryLowest?.lines.get(item) ?? item, this.checkoutState?.currency)
                          : renderLinePrice(summaryLowest?.lines.get(item) ?? item)}</div>
                      </div>
                    `,
                  )}
                  ${this.renderSummaryPromotionHint()}
                  ${this.discountField.render()}
                  ${summaryLowest
                    ? this.renderLowestPriceRows(summaryLowest.totals, this.checkoutState?.currency, 'summary')
                    : html`<div class="order-row" style="margin-top: 16px;">
                          <span>Sum</span><span>${this.orderTotal()}</span>
                        </div>
                        ${this.renderSummaryDiscount()}`}
                  <div class="order-row">
                    <span>Frakt${this.shippingInEffect() !== null && this.summaryShippingName() ? ` – ${this.summaryShippingName()}` : ''}</span>
                    <span>${this.shippingDiscounted()
                        ? html`${this.shippingDiscounted()!.before ? html`<s class="shipping-before">${this.shippingDiscounted()!.before}</s>` : ''}${this.shippingDiscounted()!.value}`
                        : this.shippingInEffect() !== null
                        ? formatShippingPrice(this.shippingMajor(), this.checkoutState?.currency)
                        : this.shippingLabel}</span>
                  </div>
                  <div class="order-row total">
                    <span>Totalt</span><span>${this.payTotalLabel()}</span>
                  </div>
                  ${!this.cartPayable && isGiftOnlyCart(this.items)
                    ? html`<p class="summary-note" part="summary-gift-note" role="alert">${DISCOUNT_TEXT.giftOnly}</p>`
                    : ''}
                </section>
              `
            : ''}
        </div>
      </div>
    `
  }

  /**
   * The summary's lines priced as a brand that shows its lowest price of the
   * last 30 days prices them, and the rows under them (lowest-price-cart.ts);
   * `null` for any other brand: the summary as always.
   */
  private lowestPriceSummary(): { lines: Map<object, CartLineItem>; totals: LowestPriceTotals } | null {
    const sponsorId = this.checkoutState?.sponsorId
    if (!sponsorId || this.items.length === 0) return null
    const channelId = Vio.cart.getCart(sponsorId)?.channelId
    return this.lowestPriceLines(this.items, sponsorId, channelId ? { channelId, retired: true } : {})
  }

  /** `lines` priced from their lowest prices, when the brand shows it; else `null`. */
  private lowestPriceLines(
    lines: ReadonlyArray<CartLineItem>,
    sponsorId: number | undefined,
    ctx: { channelId?: string; retired?: boolean } = {},
  ): { lines: Map<object, CartLineItem>; totals: LowestPriceTotals } | null {
    if (!sponsorId || lines.length === 0 || !showsLowestPrice(sponsorId, ctx)) return null
    const priced = new Map<object, CartLineItem>()
    for (const line of lines) priced.set(line, withLowestPrice(line, sponsorId, ctx))
    return { lines: priced, totals: lowestPriceTotals([...priced.values()]) }
  }

  /** «Varer» and «Rabatt», for a brand that shows its lowest price: in the summary, or on the receipt. */
  private renderLowestPriceRows(totals: LowestPriceTotals, currency: string | undefined, where: 'summary' | 'confirm') {
    return html`<div class="order-row" style=${where === 'summary' ? 'margin-top: 16px;' : ''}>
        <span>${DISCOUNT_TEXT.goodsRow}</span><span>${formatPrice(totals.goods, currency)}</span>
      </div>
      ${totals.discount > 0
        ? html`<div class="order-row discount" part=${`${where}-discount`}>
            <span>${DISCOUNT_TEXT.discountRow}</span><span>−${formatPrice(shownSaving(totals.discount, totals.whole), currency)}</span>
          </div>`
        : ''}`
  }

  /**
   * «Rabatt (KODE)  −52 Kr» in the summary — what the cart's discount code
   * takes off the lines — and «Kampanje (PARTY25)  −300 Kr» for the brand's
   * promotion (ADR-0044); nothing without either.
   */
  private renderSummaryDiscount() {
    const s = this.checkoutState
    const amount = s?.discount ?? 0
    if (!s || !(amount > 0)) return ''
    const parts = cartDiscountParts(Vio.cart.getCart(s.sponsorId))
    if (parts.length === 0) {
      const row = discountRow(amount, s.currency, Vio.cart.discountCodeForSponsor(s.sponsorId))
      return html`<div class="order-row discount" part="summary-discount">
        <span>${row.label}</span><span>${row.value}</span>
      </div>`
    }
    return parts.map((part) => {
      const row = discountPartRow(part, s.currency)
      return html`<div class="order-row discount" part=${part.kind === 'promotion' ? 'summary-discount summary-promotion' : 'summary-discount'}>
        <span>${row.label}</span><span>${row.value}</span>
      </div>`
    })
  }

  /** What the cart still lacks to unlock the brand's promotion, over the summary's totals (ADR-0044). */
  private renderSummaryPromotionHint() {
    const s = this.checkoutState
    if (!s) return ''
    const cart = Vio.cart.getCart(s.sponsorId)
    if (!cart) return ''
    return promotionHintsToShow(cart.promotionHints).map((hint) =>
      renderPromotionHint(hint, s.currency, {
        badge: brandPromotionById(cart, hint.id)?.badge,
        onALine: cart.items.some((i) => i.promotionId === hint.id && (i.discount ?? 0) > 0),
      }),
    )
  }

  /**
   * The title of the brand's promotion on a line of the summary ('' when it
   * is not known), or null when no promotion is on it — its chip, and one
   * unit's price struck through → with it.
   */
  private summaryPromotionTitle(item: CartLineItem): string | null {
    if (!((item.discount ?? 0) > 0)) return null
    const id = this.checkoutState?.sponsorId
    const cart = id ? Vio.cart.getCart(id) : undefined
    if (!cart) return null
    const sole = !cart.discountCode && cart.discountSource !== 'CAMPAIGN' && cart.promotions?.length === 1 ? cart.promotions[0]!.id : undefined
    const promotionId = item.promotionId ?? sole
    if (!promotionId) return null
    if (item.discount! >= item.unitPrice * item.quantity) return null
    return cart.promotions?.find((p) => p.id === promotionId)?.title ?? ''
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'vio-checkout': VioCheckout
  }
}

/** A payment method as a button id word: `apple-pay` → `apple_pay`. */
function ctaMethod(method: PaymentMethod | string | null | undefined): string {
  return String(method ?? 'unknown').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'unknown'
}
