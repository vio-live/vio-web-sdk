/**
 * CheckoutManager — orchestrates the checkout flow.
 *
 * Stable contract: open / setAddress / selectPaymentMethod / close.
 * Per-vendor payment integrations plug into the corresponding method:
 *   - Apple Pay → `startApplePay()` (Stripe Payment Request, this iteration)
 *   - Klarna / Vipps / Card → land in subsequent iterations
 *
 * Dispatches `change` (state changes) and `payment-select` (user picked
 * a method) and `payment-complete` (vendor sheet completed successfully).
 */

import { storageGet, storageRemove, storageSet } from '../safe-storage.js'
import type { CartLineItem } from '../cart/types.js'
import type { CartManager } from '../cart/cart-manager.js'
import { discountReasonOfError, type DiscountReason, type DiscountSettlement } from '../cart/discount-code.js'
import { cartDiscountTotal, cartNetTotal } from '../cart/discount.js'
import {
  checkoutSponsorOf,
  rememberCheckoutSponsor,
  rememberedCheckoutSponsor,
  type CheckoutSponsor,
  type SponsorIdentity,
} from '../sponsor-identity.js'
import { Configuration } from '../configuration.js'
import {
  createStripeIntent,
  mountStripeElement,
  type StripeElementHandle,
  type StripeIntent,
} from './payments/stripe-embedded.js'
import {
  checkApplePayAvailability,
  prepareApplePay,
  preloadStripeJs,
  showApplePaySheet,
  type ApplePayResult,
} from './payments/apple-pay.js'
import {
  cleanUrlParams,
  isKlarnaAvailable,
  listenForKlarnaCompletion,
  mountKlarnaExpressButton,
  readKlarnaTokenFromUrl,
  type KlarnaAuthorizeResult,
  type KlarnaButtonHandle,
  type KlarnaLineItem,
  type KlarnaPaymentRequestData,
} from './payments/klarna.js'
import {
  createKlarnaPaymentsWidget,
  isKlarnaPaymentsAvailable,
  type KlarnaPaymentsCategory,
} from './payments/klarna-payments.js'
import {
  createPaymentVipps as gqlCreatePaymentVipps,
  getVippsStatus as gqlGetVippsStatus,
} from './payments/vipps.js'
import {
  createPaymentKustom as gqlCreatePaymentKustom,
  getKustomOrder as gqlGetKustomOrder,
  syncPaymentKustom as gqlSyncPaymentKustom,
  installKustomListeners,
  suspendKustom,
  resumeKustom,
  type KustomListenerHandlers,
  kustomCleanHref,
  renderKustomSnippet,
  type KustomOrder,
} from './payments/kustom.js'
import {
  createPaymentQliro as gqlCreatePaymentQliro,
  readVioTheme,
  getQliroOrder as gqlGetQliroOrder,
  type QliroOrder,
} from './payments/qliro.js'
import {
  installQliroListeners,
  type QliroController,
  type QliroEvent,
  type QliroSyncResult,
} from './payments/qliro-sync.js'
import {
  createPaymentWalley as gqlCreatePaymentWalley,
  getWalleyOrder as gqlGetWalleyOrder,
  WALLEY_PURCHASE_COMPLETED_EVENT,
  type WalleyOrder,
} from './payments/walley.js'
import {
  createPaymentNexi as gqlCreatePaymentNexi,
  getNexiOrder as gqlGetNexiOrder,
  updateNexiShipping as gqlUpdateNexiShipping,
  mountNexi,
  nexiLanguageFor,
  nexiThemeFrom,
  isNexiPaid,
  rememberNexiPending,
  readNexiPending,
  clearNexiPending,
  type NexiOrder,
  type NexiCheckoutHandle,
  type NexiShippingUpdate,
} from './payments/nexi.js'
import {
  createPaymentAdyen as gqlCreatePaymentAdyen,
  getAdyenPayment as gqlGetAdyenPayment,
  confirmAdyenPayment as gqlConfirmAdyenPayment,
  mountAdyen,
  ADYEN_RETURN_METHOD,
  ADYEN_RETURN_QUERY_KEYS,
  type AdyenSession,
  type AdyenPayment,
  type AdyenResult,
  type AdyenDropinHandle,
} from './payments/adyen.js'
import { SDK_VERSION } from '../version.js'
import { normalizeBuyerRef } from '../buyer-ref.js'
import {
  BUYER_REF_FIELD,
  withBuyerRef,
  getCheckoutReference as gqlGetCheckoutReference,
  type CheckoutReference,
  confirmPaymentApplePay as gqlConfirmPaymentApplePay,
  createCheckout as gqlCreateCheckout,
  createPaymentApplePay as gqlCreatePaymentApplePay,
  createPaymentStripe as gqlCreatePaymentStripe,
  executeCartGraphQL,
  getAvailablePaymentMethods as gqlGetAvailablePaymentMethods,
  getCartGraphQLOptions,
  getCheckout as gqlGetCheckout,
  getLineItemsBySupplier as gqlGetLineItemsBySupplier,
  updateCheckout as gqlUpdateCheckout,
  updateShippingsBySupplier as gqlUpdateShippingsBySupplier,
  type CartQueryOptions,
} from '../api/cart-queries.js'
import { getGlobalCountryCode, getGlobalCurrency, getGlobalLocale } from '../types.js'
import { campaignFreeShippingOf } from '../campaign-free-shipping.js'

/**
 * Best-effort human-readable string for an unknown thrown/rejected value.
 * Klarna's SDK rejects with plain objects, so `String(err)` would collapse to
 * "[object Object]"; we pull a known message field or JSON-serialise so the
 * real reason stays visible.
 */
function describeError(err: unknown): string {
  if (err instanceof Error) return err.message
  if (typeof err === 'string') return err
  if (err && typeof err === 'object') {
    const o = err as Record<string, unknown>
    for (const k of ['message', 'error', 'reason', 'description']) {
      if (typeof o[k] === 'string' && o[k]) return o[k] as string
    }
    try {
      return JSON.stringify(err)
    } catch {
      return String(err)
    }
  }
  return String(err)
}

/**
 * Commerce refused because this checkout is no longer the cart's: another tab
 * or window opened a checkout for the same cart after it
 * (`CHECKOUT_SUPERSEDED`, shopcart's checkout guard).
 */
export function isCheckoutSuperseded(err: unknown): boolean {
  const text = describeError(err)
  return text.includes('CHECKOUT_SUPERSEDED') || text.toLowerCase().includes('replaced by a newer')
}

/**
 * sessionStorage key of the checkout this TAB's Kustom order belongs to, per
 * sponsor: `{ [sponsorId]: { checkoutId, cartId, href } }`. Per tab on
 * purpose — another tab's checkout is never resumed here.
 */
const KUSTOM_TAB_CHECKOUT_KEY = 'vio.kustom.checkout.v1'

interface TabCheckout {
  checkoutId: string
  cartId: string
  href: string
}

function readTabCheckouts(): Record<string, TabCheckout> {
  try {
    const parsed = JSON.parse(storageGet('session', KUSTOM_TAB_CHECKOUT_KEY) ?? '{}')
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function writeTabCheckouts(entries: Record<string, TabCheckout>): void {
  if (Object.keys(entries).length === 0) storageRemove('session', KUSTOM_TAB_CHECKOUT_KEY)
  else storageSet('session', KUSTOM_TAB_CHECKOUT_KEY, JSON.stringify(entries))
}

/** sessionStorage key of the last confirmed Klarna token (a retry never confirms it twice). */
const KLARNA_CONFIRMED_KEY = 'vio.klarna.confirmed.v1'
/** sessionStorage key for a pending Klarna purchase (survives redirect). */
const KLARNA_PENDING_KEY = 'vio.klarna.pending.v1'

interface KlarnaPendingContext {
  sponsorId: number
  currency: string
  orderAmount: number
  orderLines: Array<{
    name: string
    quantity: number
    unit_price: number
    total_amount: number
    reference?: string
    /** Klarna line type, e.g. "shipping_fee". */
    type?: string
  }>
  /** Backend checkout id (native GraphQL flow). */
  checkoutId?: string
  /** Klarna Payments session id (native GraphQL flow). */
  sessionId?: string
  /** Klarna Payments client token (native GraphQL flow). */
  clientToken?: string
}

/** A shipping option offered in the checkout. `price` in minor units (øre). */
export interface KlarnaShippingOption {
  id: string
  method: string
  description: string
  price: number
  tax_amount: number
  tax_rate: number
  preselected: boolean
  /** Backend supplier the option belongs to (server-side shippings). */
  supplierId?: string
  /** Display name from the backend (mirror of `method`). */
  name?: string
  country_code?: string
  /** Price in MAJOR units, as delivered by the backend. */
  priceMajor?: number
  currency?: string
}

/**
 * Shipping options offered for express purchases. Amounts in minor units (øre).
 * The chosen one is added to the order total + as a `shipping_fee` line so the
 * Klarna order reconciles. (Klarna Payments doesn't render a shipping picker —
 * KCO/KSA would, but the account isn't provisioned — so the picker is ours.)
 */
export const KLARNA_SHIPPING_OPTIONS: KlarnaShippingOption[] = [
  {
    id: 'standard',
    method: 'Standard',
    description: '3–5 virkedager',
    price: 4900,
    tax_amount: 0,
    tax_rate: 0,
    preselected: true,
  },
  {
    id: 'express',
    method: 'Express',
    description: '1–2 virkedager',
    price: 9900,
    tax_amount: 0,
    tax_rate: 0,
    preselected: false,
  },
]
import type { CheckoutAddress, CheckoutState, PaymentMethod } from './types.js'
import { parsePhone } from './phone.js'
import type { CheckoutAttributionWire } from './attribution.js'

// MARK: - Klarna native (Vio Commerce GraphQL Payment mutations)

const CREATE_PAYMENT_KLARNA_NATIVE_MUTATION = `
mutation CreatePaymentKlarnaNative($checkoutId: String!, $countryCode: String, $currency: String, $locale: String, $returnUrl: String, $intent: String, $customer: KlarnaNativeCustomerInput, $billingAddress: KlarnaNativeAddressInput, $shippingAddress: KlarnaNativeAddressInput, $autoCapture: Boolean) {
  Payment {
    CreatePaymentKlarnaNative(checkout_id: $checkoutId, country_code: $countryCode, currency: $currency, locale: $locale, return_url: $returnUrl, intent: $intent, customer: $customer, billing_address: $billingAddress, shipping_address: $shippingAddress, auto_capture: $autoCapture) {
      client_token
      session_id
      purchase_country
      purchase_currency
      cart_id
      checkout_id
      payment_method_categories {
        identifier
        name
        asset_urls {
          descriptive
          standard
        }
      }
    }
  }
}
`

/** With `buyer_ref` (new on the gateway, see cart-queries `withBuyerRef`) or without it, for a gateway that predates it. */
const confirmPaymentKlarnaNativeMutation = (withRef: boolean) => `
mutation ConfirmPaymentKlarnaNative($checkoutId: String!, $authorizationToken: String!, $autoCapture: Boolean, $billingAddress: KlarnaNativeAddressInput, $shippingAddress: KlarnaNativeAddressInput, $customer: KlarnaNativeCustomerInput) {
  Payment {
    ConfirmPaymentKlarnaNative(checkout_id: $checkoutId, authorization_token: $authorizationToken, auto_capture: $autoCapture, billing_address: $billingAddress, shipping_address: $shippingAddress, customer: $customer) {
      order_id
      checkout_id
      fraud_status${withRef ? `\n      ${BUYER_REF_FIELD}` : ''}
      order {
        order_id
        status
        purchase_country
        purchase_currency
        locale
        billing_address {
          given_name
          family_name
          email
          street_address
          postal_code
          city
          country
        }
        shipping_address {
          given_name
          family_name
          email
          street_address
          postal_code
          city
          country
        }
        order_amount
        order_tax_amount
        total_line_items_price
        order_lines {
          type
          name
          quantity
          unit_price
          tax_rate
          total_amount
          total_discount_amount
          total_tax_amount
          merchant_data
        }
        merchant_urls {
          terms
          checkout
          confirmation
          push
        }
        html_snippet
        started_at
        last_modified_at
        options {
          allow_separate_shipping_address
          date_of_birth_mandatory
          require_validate_callback_success
          phone_mandatory
          auto_capture
        }
        shipping_options {
          id
          name
          price
          tax_amount
          tax_rate
          preselected
        }
        merchant_data
        selected_shipping_option {
          id
          name
          price
          tax_amount
          tax_rate
          preselected
        }
      }
    }
  }
}
`

/* eslint-disable @typescript-eslint/no-explicit-any */

function buildKlarnaCustomer(address: any): Record<string, unknown> | null {
  if (!address) return null
  return {
    dob: address.dob || address.date_of_birth || null,
    email: address.email || null,
    organization_registration_id:
      address.organization_registration_id || address.org_id || null,
    phone: address.phone || address.telephone || null,
    type: address.type || 'person',
  }
}

function buildKlarnaAddress(address: any): Record<string, unknown> | null {
  if (!address) return null
  return {
    city: address.city || null,
    country: address.country || address.countryCode || getGlobalCountryCode(),
    email: address.email || null,
    family_name:
      address.familyName || address.family_name || address.last_name || address.lastName || null,
    given_name:
      address.givenName || address.given_name || address.first_name || address.firstName || null,
    phone: address.phone || null,
    postal_code: address.postalCode || address.postal_code || address.zip || null,
    region: address.region || address.state || null,
    street_address:
      address.streetAddress ||
      address.street_address ||
      address.address1 ||
      address.street ||
      address.address || // CheckoutAddress uses plain `address` for the street
      null,
    // street_address2 intentionally omitted — the KlarnaNativeAddressInput
    // backend type rejects it.
  }
}

/** Map any address-ish object to the backend checkout address input shape. */
function buildCheckoutAddress(address: any): Record<string, unknown> | null {
  if (!address) return null
  const firstName =
    address.firstName || address.first_name || address.givenName || address.given_name || null
  const lastName =
    address.lastName || address.last_name || address.familyName || address.family_name || null
  const address1 =
    address.address || address.address1 || address.street || address.street_address || null
  const city = address.city || null
  const zip = address.postalCode || address.postal_code || address.zip || null
  const country_code = address.countryCode || address.country_code || address.country || getGlobalCountryCode()

  if (!firstName && !lastName && !address1 && !city && !zip) return null

  // The mobile the form asked for (the courier texts it): national digits +
  // calling code — from its own +prefix, else the shipping country's — the
  // shape the order's address keeps. Not a usable number: none is sent.
  const phone = parsePhone(address.phone, country_code)

  return {
    first_name: firstName,
    last_name: lastName,
    address1: address1,
    city: city,
    zip: zip,
    country_code: country_code,
    ...(phone ? { phone: phone.phone, phone_code: phone.phone_code } : {}),
  }
}

/** Every field the backend needs to ship to it (the shape `buildCheckoutAddress` returns). */
function isCompleteCheckoutAddress(a: Record<string, unknown> | null): boolean {
  return !!a && ['first_name', 'last_name', 'address1', 'city', 'zip'].every((k) => String(a[k] ?? '').trim().length > 0)
}

/**
 * Klarna/Stripe/Vipps require an https return_url — normalise whatever the
 * page has, optionally appending query params (used to detect the redirect
 * return and show the confirmation).
 */
/**
 * Where Adyen sends the shopper back after a redirect: THIS page, naming the
 * checkout, so the return can be finalised from a browser that never saw the
 * session. Adyen appends `sessionId` and `redirectResult` itself, so a
 * leftover pair from an earlier return is dropped first; a page URL too long
 * for Adyen (1024) loses its own query rather than the payment.
 */
function adyenReturnUrl(params: Record<string, unknown>): string {
  let page: URL | null = null
  if (typeof window !== 'undefined' && window.location?.href) {
    try {
      page = new URL(window.location.href)
      ADYEN_RETURN_QUERY_KEYS.forEach((k) => page?.searchParams.delete(k))
    } catch {
      page = null
    }
  }
  // Adyen's TEST environment accepts a plain-http localhost return; the
  // shared helper would turn it into an https URL nothing serves.
  const local = page?.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(page.hostname)
  const build = (base: URL | null): string => {
    if (base && local) {
      const url = new URL(base.toString())
      Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, String(v)))
      return url.toString()
    }
    return resolveHttpsReturnUrl(base ? base.toString() : null, params)
  }
  const full = build(page)
  if (full.length <= 1024 || !page) return full
  const bare = new URL(page.toString())
  bare.search = ''
  return build(bare)
}

/**
 * The SDK's own name of a payment method (`vipps`, `apple-pay`, `stripe`…):
 * the backend's spelling ("Vipps", "Apple Pay") lowered, spaces to dashes.
 */
function paymentMethodName(method: unknown): string | undefined {
  if (typeof method !== 'string') return undefined
  const name = method.trim().toLowerCase().replace(/\s+/g, '-')
  return name || undefined
}

function resolveHttpsReturnUrl(
  overrideUrl?: string | null,
  params: Record<string, unknown> | null = null,
): string {
  let url = overrideUrl ?? undefined
  if (!url && typeof window !== 'undefined' && window.location) {
    url = window.location.href
  }
  if (!url || typeof url !== 'string' || url.startsWith('about:') || url.startsWith('file:')) {
    url = 'https://vev.design/checkout/confirmation'
  }
  if (url.startsWith('http://')) {
    url = 'https://' + url.slice(7)
  } else if (!url.startsWith('https://')) {
    url = 'https://' + url.replace(/^[a-zA-Z]+:\/\//, '')
  }

  if (params && typeof params === 'object') {
    try {
      const parsed = new URL(url)
      Object.keys(params).forEach((k) => {
        if (params[k] !== undefined && params[k] !== null) {
          parsed.searchParams.set(k, String(params[k]))
        }
      })
      return parsed.toString()
    } catch {
      const queryStr = Object.keys(params)
        .filter((k) => params[k] !== undefined && params[k] !== null)
        .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(String(params[k]))}`)
        .join('&')
      if (queryStr) {
        url += (url.includes('?') ? '&' : '?') + queryStr
      }
    }
  }

  return url
}

/** Execute a Payment.* mutation with the commerce key of the checkout's channel (`CheckoutManager.gqlOptions`). */
async function executeKlarnaGraphQL(
  query: string,
  variables: Record<string, unknown>,
  options: CartQueryOptions,
): Promise<any> {
  return executeCartGraphQL(query, variables, options)
}

/* eslint-enable @typescript-eslint/no-explicit-any */

export interface CheckoutChangeDetail {
  state: CheckoutState | null
}

export interface PaymentSelectDetail {
  method: PaymentMethod
  state: CheckoutState
}

export interface PaymentCompleteDetail {
  method: PaymentMethod
  state: CheckoutState
  result: ApplePayResult | KlarnaAuthorizeResult | unknown
}

export interface PaymentErrorDetail {
  method: PaymentMethod
  error: string
}

/** Handle for the Klarna Payments (classic widget) flow. */
export interface KlarnaPaymentsHandle {
  /** Categories offered by the session (pay_now / pay_later / pay_over_time). */
  categories: KlarnaPaymentsCategory[]
  /** Shipping options in effect (backend per-supplier, or the static fallback). */
  shippings: KlarnaShippingOption[]
  /** Currently selected category. */
  readonly selected: string
  /** (Re)load the widget for a category. */
  load(category?: string): Promise<{ showForm: boolean }>
  /** Authorize a category (defaults to whatever's currently selected) and,
   * on approval, create the order. */
  authorize(category?: string): Promise<void>
  /** Tear down the mounted widget. */
  unmount(): void
}

/**
 * What the facade lends the manager. `orderAttribution` answers the
 * attribution of the order about to be created for a sponsor's cart
 * (`Vio.orderAttribution`, ADR-0035 phase B) — the surface, the page's
 * campaign, the page and the entry; sent as `attribution` on `CreateCheckout`
 * and on the `UpdateCheckout` before paying. Optional: without it (a manager
 * built apart from the facade) nothing is sent and nothing changes.
 */
export interface CheckoutManagerDeps {
  orderAttribution?: (
    sponsorId: number,
  ) => Promise<CheckoutAttributionWire | undefined> | CheckoutAttributionWire | undefined
  /**
   * Who a sponsor is (`Vio.sponsorIdentity`): remembered per checkout when one
   * is created, and answered with `getOrderReference`. Optional: without it
   * the memory keeps only whose checkout it is, and the cart's name.
   */
  sponsorIdentity?: (
    sponsorId: number | undefined,
    opts?: { checkoutId?: string | null },
  ) => SponsorIdentity | null
}

/** What `getOrderReference` answers: the checkout's reference plus, when it can be named, its sponsor. */
export type OrderReference = CheckoutReference & {
  /** The sponsor the order is with — the checkout's, by the `Vio.sponsorIdentity` rule. */
  sponsor?: CheckoutSponsor
}

/**
 * Whether a brand's payment methods include Stripe with a publishable key —
 * the only case where the page needs Stripe.js (cards, Apple Pay).
 */
export function usesStripe(methods: unknown): boolean {
  if (!Array.isArray(methods)) return false
  return methods.some((m) => {
    if (String(m?.name ?? '').toLowerCase() !== 'stripe') return false
    const config = Array.isArray(m?.config) ? m.config : []
    const key = config.find((c: { name?: string }) => c?.name === 'publishableKey')?.value
    return typeof key === 'string' && key.startsWith('pk_')
  })
}

/**
 * The budget passed to `settleDiscountCode` before a payment. The page's own
 * code (a campaign's gift) is waited for in full regardless — the gift is the
 * point of the article, so «Kjøp nå med Vipps» never leaves without it, the
 * request timeout the only cap — which leaves this as the bound for any other
 * pending settle work; a page with no code of its own has none, so it never
 * bites. Kept as the contract of the call (and what the stub tests assert).
 */
export const DISCOUNT_SETTLE_BUDGET_MS = 1200

/**
 * No payment was started: a code the shopper typed was still being checked
 * when they tapped to pay, and Commerce did not take it. The field is telling
 * them why right now — a payment that leaves for its provider would take the
 * answer away with the page. Worded like Commerce's own refusal of a payment
 * for a discount, the reason last and in brackets, so whoever shows a payment
 * error says why in the same sentence (`discountReasonOfError`);
 * `discountCodeNotTaken` tells the two apart — this code never was on the
 * cart, so there is nothing to take off it.
 */
function codeNotTakenError(notTaken: { code: string; reason?: DiscountReason }): Error {
  // Could not be asked: no reason of Commerce's — «we could not check the code right now».
  const reason: DiscountReason = notTaken.reason ?? 'COUPON_UNAVAILABLE'
  return Object.assign(new Error(`[CheckoutManager] the discount code was not taken — no payment started [${reason}]`), {
    discountCodeNotTaken: true as const,
  })
}

function isCodeNotTakenError(err: unknown): boolean {
  return !!err && typeof err === 'object' && (err as { discountCodeNotTaken?: unknown }).discountCodeNotTaken === true
}

/** What the lines cost: unit price × quantity, less what the cart's discount code takes off each. */
function cartTotal(items: ReadonlyArray<{ unitPrice?: number; quantity?: number; discount?: number }>): number {
  return cartNetTotal(items)
}

export class CheckoutManager extends EventTarget {
  private currentStateValue: CheckoutState | null = null
  /**
   * Every write of the state goes through here: a state that names its
   * backend checkout is remembered with its sponsor (see
   * `rememberSponsorOfCheckout`), whatever path created the checkout.
   */
  private get state(): CheckoutState | null {
    return this.currentStateValue
  }
  private set state(next: CheckoutState | null) {
    // A backend checkout lives on its cart's channel: say which, once known.
    if (next?.checkoutId && next.sponsorId && !next.channelId) {
      const remembered = rememberedCheckoutSponsor(next.checkoutId)
      const channelId =
        (remembered?.sponsorId === next.sponsorId ? remembered.channelId : undefined) ??
        this.cartManager.getCart(next.sponsorId)?.channelId
      if (channelId) next = { ...next, channelId }
    }
    this.currentStateValue = next
    if (next?.checkoutId && next.sponsorId) {
      this.rememberSponsorOfCheckout(next.checkoutId, next.sponsorId, next.channelId)
    }
  }

  /**
   * The options of a call for a sponsor's cart or checkout: the key of the
   * channel the checkout lives on — what this tab remembered for the
   * checkout (a return from a redirect, after the cart was cleared), the open
   * checkout's, else the cart's — even if a bootstrap refresh no longer lists
   * it (an open checkout keeps paying with its own key). Without any, the
   * sponsor's block as `getCartGraphQLOptions` resolves it.
   */
  private async gqlOptions(sponsorId?: number, checkoutId?: string): Promise<CartQueryOptions> {
    const channelId = this.channelOf(sponsorId, checkoutId)
    return getCartGraphQLOptions(sponsorId, channelId ? { channelId, retired: true } : undefined)
  }

  /** See `gqlOptions`. */
  private channelOf(sponsorId?: number, checkoutId?: string): string | undefined {
    try {
      if (!sponsorId) return undefined
      const state = this.state?.sponsorId === sponsorId ? this.state : null
      const id = checkoutId ?? state?.checkoutId
      if (id) {
        const remembered = rememberedCheckoutSponsor(id)
        if (remembered?.channelId && remembered.sponsorId === sponsorId) return remembered.channelId
        if (state?.checkoutId === id && state.channelId) return state.channelId
        // A checkout this tab knows nothing of: its cart's channel is the best guess.
      }
      const cart = this.cartManager.getCart(sponsorId)
      return cart?.cartId ? cart.channelId : undefined
    } catch {
      return undefined
    }
  }
  /** The last checkout + identity written to the memory — the state is set on every keystroke of the form. */
  private lastRememberedSponsor = ''
  /** Backend checkouts this page load announced with `vio:checkout-created`: one event each. */
  private readonly announcedCheckouts = new Set<string>()
  /** Counts `open()` calls — see CheckoutState.session. */
  private sessionSeq = 0
  private applePayAvailableCache: boolean | null = null

  /** Gateway hints learned from CreatePaymentApplePay (per session). The
   * backend's gateway_merchant_id may be a publishable key (pk_…) or a Stripe
   * Connect account (acct_…) — stored defensively by prefix. */
  private applePayPublishableKey: string | null = null
  private applePayConnectedAccount: string | null = null
  /** Stripe Connect account of the channel, from its Stripe config. */
  private stripeConnectAccount: string | null = null
  private klarnaAvailableCache: boolean | null = null
  /** Live q1 listeners while a Qliro widget is mounted. */
  private qliroController: QliroController | null = null
  /** Live Dibs.Checkout handle while a Nexi widget is mounted. */
  private nexiHandle: NexiCheckoutHandle | null = null
  /** Live Drop-in while an Adyen session is mounted. */
  private adyenHandle: AdyenDropinHandle | null = null
  private stripeHandle: StripeElementHandle | null = null
  /**
   * The rate the shopper wants. Before an address it is only remembered (the
   * suggested one, or their pick); every re-pricing asks for it, and the
   * backend charges it if it reaches the address.
   */
  private nexiPreferredShipping: string | null = null
  /** The rates offered before an address was typed. */
  private nexiShippingPreview: NexiShippingUpdate | null = null
  /** What the last `address-changed` was priced with — a picked rate re-prices the same address. */
  private nexiShippingContext: {
    handle: NexiCheckoutHandle
    checkoutId: string
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    address: any
    /** The address is the shopper's (from the widget or Nexi), not the market default. */
    fromShopper?: boolean
    opts: CartQueryOptions
    onShipping?: (result: NexiShippingUpdate | null, error?: unknown) => void
  } | null = null
  private klarnaOrderInFlight = false
  /** Last backend shippings fetched (per-supplier), for UI reuse. */
  private lastFetchedShippings: KlarnaShippingOption[] = []
  /** See `lastShippingsResolved`. */
  private shippingsResolved = false
  /** Per-sponsor payment methods cache + in-flight dedupe. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private paymentMethodsCache = new Map<number, any>()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private paymentMethodsPromises = new Map<number, Promise<any>>()

  constructor(
    private readonly cartManager: CartManager,
    private readonly deps: CheckoutManagerDeps = {},
  ) {
    super()
    // Stripe.js (~300 KB) is warmed only for a brand that uses it: here when
    // the host configured a key, otherwise when the brand's payment methods
    // come back with one (getAvailablePaymentMethods). Apple Pay's sheet must
    // open synchronously inside the tap, and its button waits for that same
    // key, so the library is still there before the tap.
    if (Configuration.isInitialized && Configuration.get()?.stripePublishableKey) {
      preloadStripeJs()
    }
    // The cart under an open checkout can change without a tap in it: the
    // server's lines taken when the checkout opens and right before it is
    // built (CartManager.refreshFromServer), a stock clamp, another tab. The
    // state's subtotal was computed at open(); it follows the cart from here.
    // (Tests hand in plain stubs for the cart: nothing to listen to there.)
    if (typeof (cartManager as Partial<EventTarget>).addEventListener === 'function') {
      cartManager.addEventListener('change', () => this.onCartChange())
    }
  }

  /**
   * The open checkout's lines as a signature, to tell a real change from an
   * echo — the brand's promotions included (applied, and what the cart is
   * close to): the summary says them, and they can change without a line
   * changing (the cart read again).
   */
  private cartSignature(sponsorId: number): string {
    const cart = this.cartManager.getCart(sponsorId)
    const lines = (cart?.items ?? [])
      .map((i) => `${i.productId}:${i.variantId ?? ''}:${i.quantity}:${i.unitPrice}${i.discount ? `:-${i.discount}` : ''}${i.promotionId ? `:p${i.promotionId}` : ''}`)
      .join('|')
    const applied = (cart?.promotions ?? []).map((p) => `${p.id}:${p.saving}`).join(',')
    const hints = (cart?.promotionHints ?? []).map((h) => `${h.id}:${h.itemsMissing}:${h.amountMissing}:${h.potentialSaving}`).join(',')
    const shipping = (cart?.shippingDiscounts ?? []).map((d) => `${d.source}:${d.code ?? d.promotionId ?? ''}:${d.amount}`).join(',')
    return applied || hints || shipping ? `${lines}#${applied}#${hints}#${shipping}` : lines
  }

  /** What the discount code of the sponsor's cart takes off its lines; 0 without one. */
  private cartDiscount(sponsorId: number): number {
    return cartDiscountTotal(this.cartManager.getCart(sponsorId)?.items)
  }

  /** What the open checkout's cart looked like when it was last emitted. */
  private lastCartSignature: string | null = null

  /** The open checkout follows its cart: subtotal recomputed and `change` said when the lines differ. */
  private onCartChange(): void {
    const state = this.state
    if (!state) return
    const subtotal = this.cartManager.subtotalForSponsor(state.sponsorId)
    const signature = this.cartSignature(state.sponsorId)
    if (subtotal === state.subtotal && signature === this.lastCartSignature) return
    this.lastCartSignature = signature
    const next: CheckoutState = { ...state, subtotal }
    const discount = this.cartDiscount(state.sponsorId)
    if (discount > 0) next.discount = discount
    else delete next.discount
    this.state = next
    this.emit()
  }

  open(sponsorId: number): CheckoutState {
    const cart = this.cartManager.getCart(sponsorId)
    if (!cart || cart.items.length === 0) {
      throw new Error(`[VioCheckout] sponsor ${sponsorId} has no cart items`)
    }
    // A cart whose lines add up to nothing is nothing to pay for: a checkout
    // opened on it ends in a payment of 0 kr, or a provider refusing one.
    if (!(cartTotal(cart.items) > 0)) {
      throw new Error(`[VioCheckout] sponsor ${sponsorId} has a cart that totals 0`)
    }
    const discount = cartDiscountTotal(cart.items)
    this.state = {
      sponsorId,
      session: ++this.sessionSeq,
      subtotal: this.cartManager.subtotalForSponsor(sponsorId),
      ...(discount > 0 ? { discount } : {}),
      // Page-level currency wins over whatever the persisted cart carries —
      // the host may have switched currency since the cart was created.
      currency: getGlobalCurrency(),
    }
    this.lastCartSignature = this.cartSignature(sponsorId)
    this.emit()
    return this.state
  }

  close(): void {
    this.state = null
    this.applePayAvailableCache = null
    this.klarnaAvailableCache = null
    this.emit()
  }

  // MARK: - Backend checkout (Vio Commerce GraphQL)

  /* eslint-disable @typescript-eslint/no-explicit-any */

  /**
   * The attribution of the order this sponsor's cart is about to become
   * (ADR-0035 phase B), through the facade; `undefined` when there is none
   * to give or it fails — attribution never costs a checkout.
   */
  private async attributionFor(sponsorId: number | undefined): Promise<CheckoutAttributionWire | undefined> {
    if (!sponsorId || typeof this.deps.orderAttribution !== 'function') return undefined
    try {
      return (await this.deps.orderAttribution(sponsorId)) ?? undefined
    } catch {
      return undefined
    }
  }

  /**
   * Create the backend checkout for the sponsor's cart (auto-accepts terms);
   * born attributed when the facade knows the attribution. `paymentMethod` is
   * the method it is created to pay with, when the caller knows it (else the
   * state's): it goes on `vio:checkout-created`.
   *
   * `resume.href`: the checkout this tab already has for this cart on this
   * page is taken up again instead, while it is still open (see
   * `resumeTabCheckout`). Kustom asks for it: a new checkout means a new
   * Kustom order, and closing and reopening the checkout left one behind
   * every time (QA, 2026-11-11).
   */
  async createCheckout(
    sponsorId: number,
    paymentMethod?: PaymentMethod | string,
    resume?: { href: string },
  ): Promise<any> {
    // A line changed a moment ago may still be syncing — the checkout must be
    // built on the cart that change produced, not on the one before it.
    await this.cartManager.waitForCartMutations(sponsorId)
    // The page's discount code goes on the cart before the checkout is built
    // on it (nothing is asked when the page has none).
    await this.settleDiscount(sponsorId)
    // And on the cart the SERVER has: the checkout takes every line of the
    // backend cart, so the page shows those lines before anything is built on
    // them (another tab may have added or paid; see CartManager.refreshFromServer).
    await this.cartManager.refreshFromServer(sponsorId)
    const cart = this.cartManager.getCart(sponsorId)
    let cartId = cart?.cartId
    if (!cartId) {
      cartId = await this.cartManager.ensureCartId(sponsorId, cart?.currency)
      if (!cartId) {
        throw new Error(`[CheckoutManager] Failed to obtain cart_id for sponsor ${sponsorId}`)
      }
    }
    const opts = await this.gqlOptions(sponsorId)
    if (resume) {
      const resumed = await this.resumeTabCheckout(sponsorId, cartId, resume.href, opts)
      if (resumed) return resumed
    }
    const attribution = await this.attributionFor(sponsorId)
    const checkout = attribution
      ? await gqlCreateCheckout(cartId, opts, { attribution })
      : await gqlCreateCheckout(cartId, opts)
    if (checkout?.id) {
      this.state = {
        ...(this.state ?? { sponsorId, subtotal: 0, currency: getGlobalCurrency() }),
        sponsorId,
        checkoutId: checkout.id,
        checkout,
      }
      this.emit()
      this.announceCheckout(checkout.id, sponsorId, paymentMethod ?? this.state?.paymentMethod, {
        campaignId: attribution?.campaign_id,
      })
      try {
        const updated = await gqlUpdateCheckout(
          {
            checkoutId: checkout.id,
            buyerAcceptsPurchaseConditions: true,
            buyerAcceptsTermsConditions: true,
          },
          opts,
        )
        if (updated?.id) {
          this.state = { ...this.state, checkout: updated }
          this.emit()
          return updated
        }
      } catch (err) {
        if (typeof console !== 'undefined') {
          console.warn('[CheckoutManager] Failed to auto-accept terms & purchase conditions:', err)
        }
      }
    }
    return checkout
  }

  /**
   * The checkout this tab kept for the sponsor's cart, taken up again: only
   * the same cart, on the same page (the order returns there, and it is the
   * page the checkout was attributed to), and only while Commerce still has
   * it open — one another tab replaced, or one already paid, is never
   * resumed. Null when there is nothing to resume; a failed read is nothing
   * to resume either (a new checkout is created as before).
   */
  private async resumeTabCheckout(
    sponsorId: number,
    cartId: string,
    href: string,
    opts: CartQueryOptions,
  ): Promise<any | null> {
    const kept = readTabCheckouts()[String(sponsorId)]
    if (!kept || kept.cartId !== cartId || kept.href !== href) return null
    let checkout: any
    try {
      // Only whether it is still open: no discounts asked.
      checkout = await gqlGetCheckout(kept.checkoutId, opts, { discounts: false })
    } catch {
      return null
    }
    const open =
      checkout?.id === kept.checkoutId &&
      String(checkout?.status ?? '').toUpperCase() === 'ACTIVE' &&
      checkout?.buyer_accepts_purchase_conditions !== false &&
      checkout?.buyer_accepts_terms_conditions !== false
    if (!open) {
      this.forgetTabCheckout(sponsorId)
      return null
    }
    this.state = {
      ...(this.state ?? { sponsorId, subtotal: 0, currency: getGlobalCurrency() }),
      sponsorId,
      checkoutId: checkout.id,
      checkout,
    }
    this.emit()
    return checkout
  }

  /** The checkout this tab's Kustom order belongs to, kept to resume on the next opening. */
  private rememberTabCheckout(sponsorId: number, kept: TabCheckout): void {
    const entries = readTabCheckouts()
    entries[String(sponsorId)] = kept
    writeTabCheckouts(entries)
  }

  private forgetTabCheckout(sponsorId: number): void {
    const entries = readTabCheckouts()
    if (!(String(sponsorId) in entries)) return
    delete entries[String(sponsorId)]
    writeTabCheckouts(entries)
  }

  /**
   * Commerce answered that the open checkout was replaced by another tab's:
   * it is dropped here, with what this tab kept of it, so the next attempt
   * builds a checkout of its own instead of asking again with a dead one.
   */
  private dropIfSuperseded(sponsorId: number, err: unknown): void {
    if (!isCheckoutSuperseded(err)) return
    this.forgetTabCheckout(sponsorId)
    if (this.state?.sponsorId === sponsorId && this.state.checkoutId) {
      this.state = { ...this.state, checkoutId: undefined, checkout: undefined }
    }
  }

  /**
   * The page's discount code — and the gift it brings — on the sponsor's cart
   * before a checkout or a payment is built on it
   * (`CartManager.settleDiscountCode`): asked for when the cart does not
   * carry it yet, and waited for `DISCOUNT_SETTLE_BUDGET_MS` at most (the
   * shopper's own typed code: until it answers). Never costs a checkout —
   * without the code the purchase goes on without it — and a cart manager
   * without discounts (a test's stub) has nothing to settle. Resolves with
   * what was found: `notTaken` when the code the shopper typed was refused
   * while this waited (`prepareRedirectPayment` does not leave the page then).
   */
  private async settleDiscount(sponsorId: number): Promise<DiscountSettlement | undefined> {
    try {
      const settle = (this.cartManager as Partial<CartManager>).settleDiscountCode
      if (typeof settle === 'function') {
        return (await settle.call(this.cartManager, sponsorId, { budgetMs: DISCOUNT_SETTLE_BUDGET_MS })) ?? undefined
      }
    } catch {
      /* the purchase goes on without the discount */
    }
    return undefined
  }

  /**
   * A payment that did not start. When Commerce refused it because of the
   * cart's discount — the code is checked again right before charging, and a
   * gift has its own rules — the cart is put right for the next attempt
   * (`CartManager.discountRefusedAtPayment`: a code that is no good comes
   * off, the cart is read again); and whatever gift was held back while the
   * payment was being started may go in the cart now. Not waited for, and
   * never throws: the caller shows the error meanwhile. (A payment this
   * manager held back itself, for a typed code that was not taken, leaves the
   * cart alone: that code never was on it.)
   */
  private afterPaymentNotStarted(sponsorId: number | undefined, err?: unknown): void {
    if (!sponsorId) return
    try {
      const cart = this.cartManager as Partial<CartManager>
      const reason = err === undefined || isCodeNotTakenError(err) ? undefined : discountReasonOfError(err)
      if (reason && typeof cart.discountRefusedAtPayment === 'function') {
        void cart.discountRefusedAtPayment.call(this.cartManager, sponsorId, reason)
      }
      if (typeof cart.releaseGiftHold === 'function') cart.releaseGiftHold.call(this.cartManager, sponsorId)
    } catch {
      /* the error the caller shows is the payment's */
    }
  }

  /**
   * `vio:checkout-created` on `window` — `{ sponsorId, checkoutId,
   * paymentMethod, campaignId?, redirect }` — the moment a backend checkout
   * exists for a payment, before anything is asked of the provider. Analytics
   * answers it with `add_payment_info` (ADR-0039: the one link from the
   * order Commerce confirms back to this browser's session); `redirect: true`
   * when the page is about to leave for the provider. Once per checkout per
   * page load; never throws.
   */
  private announceCheckout(
    checkoutId: string | undefined,
    sponsorId: number,
    paymentMethod: PaymentMethod | string | undefined,
    opts: { redirect?: boolean; campaignId?: number } = {},
  ): void {
    if (!checkoutId || this.announcedCheckouts.has(checkoutId)) return
    this.announcedCheckouts.add(checkoutId)
    if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return
    const method = paymentMethodName(paymentMethod)
    try {
      window.dispatchEvent(
        new CustomEvent('vio:checkout-created', {
          detail: {
            sponsorId,
            checkoutId,
            ...(method ? { paymentMethod: method } : {}),
            ...(typeof opts.campaignId === 'number' ? { campaignId: opts.campaignId } : {}),
            redirect: opts.redirect === true,
          },
        }),
      )
    } catch {
      /* an event never costs a payment */
    }
  }

  /**
   * Nothing is created or paid for a cart that is empty or totals 0 — as
   * the SERVER has it (the callers read it from the server first). Throws,
   * so a payment button ends in its error path, never at a provider asking
   * for 0 kr.
   */
  private assertPayableCart(sponsorId: number): void {
    const cart = this.cartManager.getCart(sponsorId)
    if (!cart || !Array.isArray(cart.items) || cart.items.length === 0) {
      throw new Error(`[CheckoutManager] the cart of sponsor ${sponsorId} is empty — nothing to pay`)
    }
    if (!(cartTotal(cart.items) > 0)) {
      throw new Error(`[CheckoutManager] the cart of sponsor ${sponsorId} totals 0 — nothing to pay`)
    }
  }

  /** Update the backend checkout (terms are re-asserted unless overridden; the attribution rides along unless the caller gives its own). */
  async updateCheckout(variables: Record<string, unknown>, sponsorId?: number): Promise<any> {
    const spId = sponsorId ?? this.state?.sponsorId
    const opts = await this.gqlOptions(spId)
    const attribution = 'attribution' in variables ? undefined : await this.attributionFor(spId)
    const fullVars = {
      buyerAcceptsPurchaseConditions: true,
      buyerAcceptsTermsConditions: true,
      ...(attribution ? { attribution } : {}),
      ...variables,
    }
    const updated = await gqlUpdateCheckout(fullVars, opts)
    if (updated?.id && this.state) {
      this.state = { ...this.state, checkoutId: updated.id, checkout: updated }
      this.emit()
    }
    return updated
  }

  async getCheckout(checkoutId: string, sponsorId?: number): Promise<any> {
    const opts = await this.gqlOptions(sponsorId ?? this.sponsorIdOfCheckout(checkoutId) ?? this.state?.sponsorId, checkoutId)
    const spId = sponsorId ?? this.sponsorIdOfCheckout(checkoutId) ?? this.state?.sponsorId
    return gqlGetCheckout(checkoutId, opts, { discounts: this.discountsMayBeOn(spId) })
  }

  /**
   * A discount may be on a checkout of this sponsor — so GetCheckout asks for
   * the promotions and the shipping discounts: its cart carries a code, a
   * promotion, a shipping discount or a discounted line; or its selling block
   * has promotions, ways to pay that take discounts or the campaign's free
   * shipping (a cart already cleared, a return in another tab). Without a
   * sponsor: asked, as before.
   */
  private discountsMayBeOn(sponsorId: number | undefined): boolean {
    if (!sponsorId) return true
    try {
      const cart = (this.cartManager as Partial<CartManager>).getCart?.call(this.cartManager, sponsorId)
      if (
        cart &&
        (cart.discountCode ||
          cart.discountSource === 'CAMPAIGN' ||
          cart.promotions?.length ||
          cart.shippingDiscounts?.length ||
          cart.items.some((i) => (i.discount ?? 0) > 0))
      ) {
        return true
      }
      const facade = (globalThis as { __VIO_FACADE__?: { sponsorCommerce?: (id: number, ctx?: object) => unknown } }).__VIO_FACADE__
      const block = facade?.sponsorCommerce?.(sponsorId, {}) as
        | { commerce?: { promotions?: unknown; discountMethods?: unknown; freeShipping?: unknown } }
        | null
        | undefined
      if (!block) return true
      const promotions = block.commerce?.promotions
      const methods = block.commerce?.discountMethods
      return (
        (Array.isArray(promotions) && promotions.length > 0) ||
        !Array.isArray(methods) ||
        methods.length > 0 ||
        // The campaign's free shipping (ADR-0051), applied with no code.
        campaignFreeShippingOf(block.commerce?.freeShipping) !== null
      )
    } catch {
      return true
    }
  }

  /**
   * The Vio order number (#4497) a checkout became, or null: not born yet,
   * or an API that does not say it. Never throws — it is a line on a
   * receipt, and a receipt does not fail for it.
   */
  async getOrderNumber(checkoutId: string, sponsorId?: number): Promise<number | null> {
    return (await this.getOrderReference(checkoutId, sponsorId)).orderNumber
  }

  /**
   * What a paid checkout says of itself: the order number (as above) and the
   * buyer reference — shopcart's keyed hash of the buyer's email, what the
   * `vio:payment-success` detail carries as `buyerRef` and analytics sends as
   * `buyer_id`. Never throws; `null` for whatever the API does not say.
   */
  async getOrderReference(checkoutId: string, sponsorId?: number): Promise<OrderReference> {
    if (!checkoutId) return this.withSponsor({ orderNumber: null, buyerRef: null }, checkoutId, sponsorId)
    // Concurrent asks for the same checkout (the receipt's order number and
    // the payment event's buyer reference start together) share one request.
    let request = this.referenceInFlight.get(checkoutId)
    if (!request) {
      const asked = (async (): Promise<CheckoutReference> => {
        try {
          const opts = await this.gqlOptions(
            sponsorId ?? this.sponsorIdOfCheckout(checkoutId) ?? this.state?.sponsorId,
            checkoutId,
          )
          return await gqlGetCheckoutReference(checkoutId, opts)
        } catch {
          return { orderNumber: null, buyerRef: null }
        } finally {
          this.referenceInFlight.delete(checkoutId)
        }
      })()
      this.referenceInFlight.set(checkoutId, asked)
      request = asked
    }
    // After the answer: asking awaited the bootstrap, which names the sponsor.
    return this.withSponsor(await request, checkoutId, sponsorId)
  }

  /**
   * The sponsor of a checkout as `getOrderReference` carries it
   * (`{ id, name, logoUrl }`): the given sponsor, else the one this tab
   * remembered for the checkout, else the open checkout's when it IS that
   * checkout — named by the `Vio.sponsorIdentity` rule. `undefined` when
   * nothing names it; never throws.
   */
  private checkoutSponsor(checkoutId?: string | null, sponsorId?: number | string | null): CheckoutSponsor | undefined {
    try {
      const id = sponsorId ?? this.sponsorIdOfCheckout(checkoutId ?? undefined)
      const numeric = id === undefined || id === null || id === '' ? undefined : Number(id)
      if (typeof this.deps.sponsorIdentity === 'function') {
        return checkoutSponsorOf(this.deps.sponsorIdentity(numeric, { checkoutId: checkoutId ?? undefined }))
      }
      const memo = rememberedCheckoutSponsor(checkoutId ?? undefined)
      if (memo && (numeric === undefined || memo.sponsorId === numeric) && (memo.name || memo.logoUrl)) {
        return { id: memo.sponsorId, name: memo.name, logoUrl: memo.logoUrl }
      }
      return undefined
    } catch {
      return undefined
    }
  }

  /** The sponsor id of a checkout: this tab's memory of it, else the open checkout's when it is that one. */
  private sponsorIdOfCheckout(checkoutId: string | undefined): number | undefined {
    if (!checkoutId) return undefined
    const memo = rememberedCheckoutSponsor(checkoutId)
    if (memo) return memo.sponsorId
    return this.state?.checkoutId === checkoutId ? this.state.sponsorId : undefined
  }

  private withSponsor(reference: CheckoutReference, checkoutId: string, sponsorId?: number): OrderReference {
    const sponsor = this.checkoutSponsor(checkoutId || undefined, sponsorId)
    return sponsor ? { ...reference, sponsor } : reference
  }

  /**
   * Remember whose checkout this is (`rememberCheckoutSponsor`), with the
   * sponsor's name and logo as known now — so a confirmation after a redirect
   * or a reload can name the brand. Written again only when something changed.
   */
  private rememberSponsorOfCheckout(checkoutId: string, sponsorId: number, channelId?: string): void {
    try {
      let identity: SponsorIdentity | null = null
      try {
        identity = this.deps.sponsorIdentity?.(sponsorId, { checkoutId }) ?? null
      } catch {
        identity = null
      }
      const name = identity?.name || this.cartManager.getCart(sponsorId)?.sponsorName || ''
      const logoUrl = identity?.logoUrl ?? null
      const key = JSON.stringify([checkoutId, sponsorId, name, logoUrl, channelId ?? null])
      if (key === this.lastRememberedSponsor) return
      this.lastRememberedSponsor = key
      rememberCheckoutSponsor(checkoutId, { sponsorId, name, logoUrl, channelId })
    } catch {
      /* the memory never costs a checkout */
    }
  }

  /** In-flight `getOrderReference` per checkout id (see there). */
  private referenceInFlight = new Map<string, Promise<CheckoutReference>>()

  /**
   * Payment methods enabled for the sponsor (backend-configured). Memoised per
   * sponsor with in-flight dedupe — several UI components ask on every open.
   */
  async getAvailablePaymentMethods(sponsorId?: number): Promise<any> {
    const spId = sponsorId ?? this.state?.sponsorId
    if (!spId) return null

    if (this.paymentMethodsCache.has(spId)) {
      return this.paymentMethodsCache.get(spId)
    }
    const inFlight = this.paymentMethodsPromises.get(spId)
    if (inFlight) return inFlight

    const promise = (async () => {
      try {
        const opts = await this.gqlOptions(spId)
        const res = await gqlGetAvailablePaymentMethods(opts)
        // Never cache empty/failed responses — a transient blip would freeze
        // the payment grid for the whole page session.
        if (res) this.paymentMethodsCache.set(spId, res)
        if (usesStripe(res)) preloadStripeJs()
        return res
      } finally {
        this.paymentMethodsPromises.delete(spId)
      }
    })()

    this.paymentMethodsPromises.set(spId, promise)
    return promise
  }

  clearPaymentMethodsCache(): void {
    this.paymentMethodsCache.clear()
    this.paymentMethodsPromises.clear()
  }

  /**
   * Real shipping options from the backend cart (per supplier), mapped to the
   * KlarnaShippingOption shape (minor units). Empty array on failure/no
   * options — Klarna callers use that as-is (no static fallback anymore, see
   * 2026-08-18: it only ever papered over a race, now fixed via
   * `waitForCartMutations`). `KLARNA_SHIPPING_OPTIONS` is still used
   * separately by Apple Pay's synchronous sheet setup, which can't await
   * this at all.
   */
  async fetchAvailableShippings(sponsorId?: number): Promise<KlarnaShippingOption[]> {
    this.shippingsResolved = false
    try {
      const spId = sponsorId ?? this.state?.sponsorId
      if (!spId) return []
      // A quick add-then-checkout can race an in-flight AddItem — wait for it
      // to settle so this reads the cart it actually produced, not a stale
      // pre-add snapshot (Alan, 2026-08-18: shippings came back empty this way).
      await this.cartManager.waitForCartMutations(spId)
      const cart = this.cartManager.getCart(spId)
      let cartId = cart?.cartId
      if (!cartId) {
        cartId = await this.cartManager.ensureCartId(spId)
      }
      if (!cartId) return []
      const opts = await this.gqlOptions(spId)
      const supplierGroups = await gqlGetLineItemsBySupplier(cartId, opts)
      this.shippingsResolved = Array.isArray(supplierGroups)
      const firstGroup = Array.isArray(supplierGroups) ? supplierGroups[0] : null
      const shippings = firstGroup?.available_shippings ?? []
      if (Array.isArray(shippings) && shippings.length > 0) {
        const supplierId = firstGroup?.supplier?.id
        const mapped: KlarnaShippingOption[] = shippings.map((s: any, idx: number) => {
          const priceObj = s.price ?? {}
          const amount =
            typeof priceObj.amount_incl_taxes === 'number'
              ? priceObj.amount_incl_taxes
              : typeof priceObj.amount === 'number'
                ? priceObj.amount
                : 0
          return {
            id: String(s.id),
            supplierId: supplierId != null ? String(supplierId) : undefined,
            method: s.name || 'Default Shipping',
            name: s.name || 'Default Shipping',
            description: s.description || '',
            country_code: s.country_code || 'NO',
            price: Math.round(amount * 100),
            priceMajor: amount,
            currency: priceObj.currency_code || getGlobalCurrency(),
            tax_amount: Math.round((priceObj.tax_amount ?? 0) * 100),
            tax_rate: Math.round((priceObj.tax_rate ?? 0) * 100),
            preselected: idx === 0,
          }
        })
        // Cheapest first, and that one preselected. The backend lists them in
        // database order, which on 2026-09-14 made the dearest rate the
        // default — and, since the checkout saves the preselected one on the
        // cart, the rate Qliro opened with. Stable: equal prices keep their
        // order.
        mapped.sort((a, b) => a.price - b.price)
        mapped.forEach((m, idx) => {
          m.preselected = idx === 0
        })
        this.lastFetchedShippings = mapped
        return mapped
      }
    } catch (err) {
      if (typeof console !== 'undefined') {
        console.warn('[CheckoutManager] fetchAvailableShippings failed:', err)
      }
    }
    return []
  }

  /**
   * Whether the last `fetchAvailableShippings` got an answer from the backend,
   * possibly an empty one, rather than failing or finding no cart. The two
   * return the same empty list, and only an answer means the cart has
   * nothing it can ship with.
   */
  get lastShippingsResolved(): boolean {
    return this.shippingsResolved
  }

  /** Set the chosen shipping per supplier on the backend cart. */
  async updateShippingsBySupplier(
    data: Array<{ shipping_id: string; supplier_id: number }>,
    sponsorId?: number,
  ): Promise<any> {
    const spId = sponsorId ?? this.state?.sponsorId
    if (!spId) return null
    const cart = this.cartManager.getCart(spId)
    if (!cart?.cartId) return null
    const opts = await this.gqlOptions(spId)
    const updated = await gqlUpdateShippingsBySupplier(cart.cartId, data, opts)
    if (updated) {
      this.cartManager.updateFromBackendCart(spId, updated)
    }
    // Another rate: what a free-shipping code or promotion takes off it is read
    // again (ADR-0045) — the answer above does not say it. A stub without it (tests) skips.
    const manager = this.cartManager as Partial<CartManager>
    if (typeof manager.shippingChanged === 'function') manager.shippingChanged.call(this.cartManager, spId)
    return updated
  }

  /**
   * Shared setup for the redirect payment links (Stripe / Vipps): ensure the
   * backend cart + checkout exist, push email/address onto the checkout, and
   * return everything the payment mutation needs.
   */
  private async prepareRedirectPayment(
    sponsorId: number | undefined,
    formData: unknown,
    extraUpdateVars: Record<string, unknown> = {},
    /** The page leaves for the provider right after (Vipps, a Stripe payment link). */
    leaving = false,
    /** Vipps standard (not Express): our form's address goes on the checkout like any other method's. */
    vippsWithAddress = false,
  ): Promise<{ spId: number; checkoutId: string; emailVal: string; opts: CartQueryOptions }> {
    const spId = sponsorId ?? this.state?.sponsorId
    if (!spId) throw new Error('[CheckoutManager] no sponsor for payment')
    // The payment link is minted for the cart as it is AFTER any in-flight
    // quantity change — never for the one before it — and as the SERVER has
    // it: the provider's page shows every line of the backend cart, so the
    // page shows them first (see CartManager.refreshFromServer).
    await this.cartManager.waitForCartMutations(spId)
    // The page's discount code first — Vipps Express leaves from the product
    // or the cart without ever showing a checkout — so the lines read next
    // are the discounted ones, and so is what the provider charges.
    const settled = await this.settleDiscount(spId)
    // The shopper's own code, typed a moment before the tap, was not taken:
    // a code is validated BEFORE paying, and they have not read the answer
    // yet. No payment — the next tap pays for the cart as it is.
    if (settled?.notTaken) throw codeNotTakenError(settled.notTaken)
    await this.cartManager.refreshFromServer(spId)
    // Never a Vipps or Stripe payment for an empty cart or one of 0 kr.
    this.assertPayableCart(spId)

    // Vipps Express collects the address in its own flow — never push one onto
    // the checkout for it (the backend rejects partial Vipps addresses). The
    // standard Vipps payment (the checkout's) carries the form's address, and
    // ONLY a complete one with a usable mobile — shopcart does not ask Vipps
    // for the profile on it, so a payment without the address written would
    // be an order with nowhere to ship. Checked before anything is created.
    const isVipps = extraUpdateVars?.paymentMethod === 'Vipps'
    const addr =
      typeof formData === 'object' && formData !== null ? formData : this.state?.address
    const built = buildCheckoutAddress(addr)
    if (isVipps && vippsWithAddress && !(isCompleteCheckoutAddress(built) && built?.phone)) {
      throw new Error(
        '[CheckoutManager] the standard Vipps payment needs the complete delivery address (name, street, postcode, city and a mobile number) — no payment started',
      )
    }
    const addressObj = !isVipps ? built : vippsWithAddress ? built : null
    const cart = this.cartManager.getCart(spId)
    let cartId = cart?.cartId
    if (!cartId) {
      cartId = await this.cartManager.ensureCartId(spId)
    }
    if (!cartId) {
      throw new Error(`[CheckoutManager] Failed to obtain cart_id for sponsor ${spId}`)
    }

    const opts = await this.gqlOptions(spId)
    // The order's attribution (ADR-0035 phase B): on the checkout when it is
    // created here, and again on the update right before paying.
    const attribution = await this.attributionFor(spId)
    // Only this sponsor's open checkout is reused: a payment for one brand's
    // cart (the drawer's Vipps Express) never goes out on another brand's
    // checkout — and so never with its lines.
    let checkoutId = this.state?.sponsorId === spId ? this.state.checkoutId : undefined
    if (!checkoutId) {
      const checkoutRes = attribution
        ? await gqlCreateCheckout(cartId, opts, { attribution })
        : await gqlCreateCheckout(cartId, opts)
      checkoutId = checkoutRes?.id
      this.announceCheckout(checkoutId, spId, String(extraUpdateVars.paymentMethod ?? '') || this.state?.paymentMethod, {
        redirect: leaving,
        campaignId: attribution?.campaign_id,
      })
    }
    if (!checkoutId) {
      throw new Error('[CheckoutManager] no backend checkout — cannot start the payment')
    }

    const emailVal =
      (typeof formData === 'string'
        ? formData
        : (formData as { email?: string } | undefined)?.email) ||
      this.state?.address?.email ||
      ''
    const hasEmail = !!emailVal && emailVal.includes('@')
    if (!hasEmail && !isVipps) {
      // Never mint a payment link with a fabricated email — the order's
      // receipt/contact would be wrong forever.
      throw new Error('[CheckoutManager] email is required to start the payment')
    }
    // Vipps hands the email back with the payment (Express, or the profile
    // it shares), so none is needed up front — and none is invented.

    const updateVars: Record<string, unknown> = {
      checkoutId,
      ...(hasEmail ? { email: emailVal } : {}),
      buyerAcceptsPurchaseConditions: true,
      buyerAcceptsTermsConditions: true,
      ...(attribution ? { attribution } : {}),
      ...extraUpdateVars,
    }
    if (addressObj) {
      updateVars.shippingAddress = addressObj
      updateVars.billingAddress = addressObj
    }

    try {
      const updated = await gqlUpdateCheckout(updateVars, opts)
      if (updated?.id) {
        this.state = {
          ...(this.state ?? { sponsorId: spId, subtotal: 0, currency: getGlobalCurrency() }),
          sponsorId: spId,
          checkoutId: updated.id,
          checkout: updated,
        }
        this.emit()
        checkoutId = updated.id
      }
    } catch (err) {
      // Redirecting after a failed UpdateCheckout would charge with a stale
      // (or missing) address/email — abort instead.
      throw new Error(
        `[CheckoutManager] could not persist checkout details: ${describeError(err)}`,
      )
    }

    // (Narrowing: the assignment inside the try widens the type again.)
    if (!checkoutId) {
      throw new Error('[CheckoutManager] no backend checkout — cannot start the payment')
    }
    return { spId, checkoutId, emailVal, opts }
  }

  /** Redirect the top window to a payment provider URL. */
  private static redirectTo(url: string): void {
    if (typeof window === 'undefined') return
    try {
      if (window.top && window.top !== window) {
        window.top.location.href = url
      } else {
        window.location.href = url
      }
    } catch {
      window.open(url, '_top') || window.open(url, '_blank')
    }
  }

  /**
   * Stripe payment link: create/refresh the backend checkout, mint the Stripe
   * Checkout URL (CreatePaymentStripe) and redirect. The return URL carries
   * vio_payment/vio_method/checkout_id so the page can show the confirmation.
   */
  async startStripePayment(sponsorId?: number, formData?: unknown): Promise<any> {
    const { spId, checkoutId, emailVal, opts } = await this.prepareRedirectPayment(
      sponsorId,
      formData,
      { paymentMethod: 'Stripe' },
      true,
    )
    const successUrl = resolveHttpsReturnUrl(null, {
      vio_payment: 'success',
      vio_method: 'stripe',
      vio_sponsor: spId,
      checkout_id: checkoutId,
    })
    const stripeRes = await gqlCreatePaymentStripe(
      { checkoutId, successUrl, paymentMethod: 'Stripe', email: emailVal },
      opts,
    )
    if (stripeRes?.checkout_url) {
      CheckoutManager.redirectTo(stripeRes.checkout_url)
      return stripeRes
    }
    throw new Error('Stripe payment link generation failed: missing checkout_url')
  }

  /**
   * Vipps: create the payment via Vio Commerce and redirect to Vipps'
   * landing page (on a phone it opens the app; on a desktop it offers to
   * send the payment to the phone).
   *
   * `express: true` asks for Vipps Express — address and delivery chosen
   * inside the app, the email handed back with the payment — which is what
   * the Vipps buttons on the product and the cart ask for. When the cart
   * cannot have it (several suppliers, digital goods, no rate for the
   * country) the backend creates NO payment and answers `express: false`
   * with the reason; this resolves with that answer, without redirecting,
   * so the caller can open the ordinary checkout instead. Without the flag
   * the backend decides: Express while the cart has no delivery yet, a
   * plain payment once the shopper chose one in our form.
   *
   * `express: false` is the checkout's standard path (2026-10-28): the
   * form's address — name, street, mobile — goes on the checkout before the
   * payment is created, and the delivery already chosen on the cart is what
   * Vipps charges for.
   */
  async startVippsPayment(
    sponsorId?: number,
    formData?: unknown,
    options: { express?: boolean } = {},
  ): Promise<any> {
    const spId = sponsorId ?? this.state?.sponsorId
    try {
      const res = await this.startVippsPaymentNow(sponsorId, formData, options)
      // Express refused without an error: no payment was created, the checkout opens instead.
      if (!res?.payment_url) this.afterPaymentNotStarted(spId)
      return res
    } catch (err) {
      this.afterPaymentNotStarted(spId, err)
      throw err
    }
  }

  private async startVippsPaymentNow(
    sponsorId?: number,
    formData?: unknown,
    options: { express?: boolean } = {},
  ): Promise<any> {
    const waitFor = sponsorId ?? this.state?.sponsorId
    if (waitFor) await this.cartManager.waitForCartMutations(waitFor)
    const { spId, checkoutId, emailVal, opts } = await this.prepareRedirectPayment(
      sponsorId,
      formData,
      { paymentMethod: 'Vipps' },
      true,
      options.express === false,
    )
    const returnUrl = resolveHttpsReturnUrl(null, {
      vio_payment: 'success',
      vio_method: 'vipps',
      vio_sponsor: spId,
      checkout_id: checkoutId,
    })
    const vippsRes = await gqlCreatePaymentVipps(
      {
        checkoutId,
        ...(emailVal && emailVal.includes('@') ? { email: emailVal } : {}),
        returnUrl,
        ...(options.express !== undefined ? { express: options.express } : {}),
      },
      opts,
    )
    if (vippsRes?.payment_url) {
      CheckoutManager.redirectTo(vippsRes.payment_url)
      return vippsRes
    }
    if (options.express === true && vippsRes?.express === false) {
      return vippsRes
    }
    throw new Error('Vipps payment link generation failed: missing payment_url')
  }

  /**
   * The Vipps Express button: the shopper taps it and the app opens with
   * address and delivery already there. Resolves with `{ express: false,
   * reason }` — and nothing redirected — when this cart cannot have it.
   */
  async startVippsExpress(sponsorId?: number): Promise<any> {
    return this.startVippsPayment(sponsorId, undefined, { express: true })
  }

  /** Vipps' own payment state for the checkout — see getVippsStatus in
   * cart-queries.ts for why this exists instead of trusting GetCheckout. */
  async getVippsStatus(checkoutId: string, sponsorId?: number): Promise<{ state?: string; duplicate_of?: string | null } | null> {
    const opts = await this.gqlOptions(sponsorId ?? this.sponsorIdOfCheckout(checkoutId) ?? this.state?.sponsorId, checkoutId)
    return gqlGetVippsStatus({ checkoutId }, opts)
  }

  /**
   * Kustom (former Klarna Checkout) — create the KCO order via Vio Commerce
   * and render its html_snippet into `container`. The widget collects
   * address, shipping and payment by itself; the SDK renders nothing else.
   */
  async mountKustomCheckout(
    container: HTMLElement,
    sponsorId?: number,
    handlers: KustomListenerHandlers = {},
  ): Promise<KustomOrder> {
    const spId = sponsorId ?? this.state?.sponsorId
    if (!spId) throw new Error('[CheckoutManager] no sponsor for Kustom')
    const cart = this.cartManager.getCart(spId)
    let cartId = cart?.cartId
    if (!cartId) cartId = await this.cartManager.ensureCartId(spId)
    if (!cartId) {
      throw new Error(`[CheckoutManager] Failed to obtain cart_id for sponsor ${spId}`)
    }
    const opts = await this.gqlOptions(spId)
    let checkoutId = this.state?.checkoutId
    if (!checkoutId) {
      // createCheckout(), NOT the raw mutation: shopcart refuses to start a
      // payment on a checkout whose buyer has not accepted the purchase
      // conditions ("Is required that customer accepted purchase conditions"),
      // and that acceptance is part of createCheckout(). Creating it raw here
      // made every embedded method fail whenever IT was the one to create the
      // checkout — which is the normal path when the shopper picks the method
      // straight from the cart.
      //
      // Reopened in this tab, on this page, for the same cart: the checkout
      // it already has, while it is open — Commerce updates its Kustom order
      // instead of leaving one behind per opening.
      const checkoutRes = await this.createCheckout(spId, 'kustom', { href: kustomCleanHref() })
      checkoutId = checkoutRes?.id
      if (checkoutId && this.state) {
        this.state = { ...this.state, checkoutId }
      }
    }
    if (!checkoutId) {
      throw new Error('[CheckoutManager] no backend checkout for the Kustom order')
    }
    // href MUST be query-less: shopcart appends ?order_id=…&payment_processor=KUSTOM
    const href = kustomCleanHref()
    let order: KustomOrder | null
    try {
      order = await gqlCreatePaymentKustom(
        {
          checkoutId,
          countryCode: getGlobalCountryCode(),
          href,
          email: this.state?.address?.email || undefined,
          client: `web-sdk ${SDK_VERSION}`,
        },
        opts,
      )
    } catch (err) {
      this.dropIfSuperseded(spId, err)
      throw err
    }
    if (!order?.html_snippet) {
      throw new Error('Kustom order creation failed: missing html_snippet')
    }
    this.rememberTabCheckout(spId, {
      checkoutId,
      cartId: this.cartManager.getCart(spId)?.cartId ?? cartId,
      href,
    })
    // The snippet defines window._klarnaCheckout; listeners registered right
    // after it are queued until the iframe has rendered.
    this.destroyKustomListeners()
    renderKustomSnippet(container, order.html_snippet)
    this.kustomController = installKustomListeners(handlers)
    return order
  }

  private kustomController: { destroy(): void } | null = null

  /** Disarm the widget's listeners with the widget they belong to. */
  destroyKustomListeners(): void {
    this.kustomController?.destroy()
    this.kustomController = null
  }

  /**
   * The cart changed under an open Kustom widget: lock it, push the cart
   * into the SAME order, and let the widget refresh itself. Kustom's own
   * rule — never a new order for a cart change. The widget auto-resumes
   * after 10 s if the sync never comes back.
   */
  async syncKustomOrder(sponsorId?: number): Promise<KustomOrder | null> {
    const spId = sponsorId ?? this.state?.sponsorId
    const checkoutId = this.state?.checkoutId
    if (!spId || !checkoutId) return null
    const opts = await this.gqlOptions(spId)
    suspendKustom()
    try {
      // The order is pushed from the cart the change produced, not the one
      // before it: a line added a moment ago may still be on its way to
      // Commerce, and the sync reads the cart there. QA 2026-11-12: a product
      // added under the widget reached Commerce 100 ms after the sync read
      // the cart, and Kustom kept two lines while the page showed three. The
      // widget stays suspended meanwhile, so nothing is paid on the old order.
      await this.cartManager.waitForCartMutations(spId)
      return await gqlSyncPaymentKustom(checkoutId, opts)
    } catch (err) {
      // Another tab took the cart (its checkout replaced this one): this
      // order is dead, and Commerce no longer writes this page into theirs.
      this.dropIfSuperseded(spId, err)
      throw err
    } finally {
      resumeKustom()
    }
  }

  /**
   * Re-read a Kustom order — used on the confirmation return trip. The order
   * id is Kustom's, so it says nothing of whose it is: `checkoutId` (Vio's,
   * from the return URL) does. The sponsor and channel this tab remembered for
   * that checkout win over the open checkout's, as for Qliro and Walley —
   * without them a return with no cart left (the order already completed it)
   * read with the platform key and was refused (QA, 2026-10-29).
   */
  async getKustomOrder(orderId: string, sponsorId?: number, checkoutId?: string): Promise<KustomOrder | null> {
    const checkout = checkoutId || undefined
    const opts = await this.gqlOptions(this.sponsorIdOfCheckout(checkout) ?? sponsorId ?? this.state?.sponsorId, checkout)
    return gqlGetKustomOrder(orderId, opts)
  }

  /** Render a Kustom html_snippet (e.g. the confirmation receipt) into a container. */
  renderKustomSnippet(container: HTMLElement, htmlSnippet: string): void {
    renderKustomSnippet(container, htmlSnippet)
  }

  /**
   * Qliro Checkout — create the order via Vio Commerce and render its
   * html_snippet into `container` (widget-does-everything, like Kustom).
   */
  async mountQliroCheckout(
    container: HTMLElement,
    sponsorId?: number,
  ): Promise<QliroOrder> {
    const spId = sponsorId ?? this.state?.sponsorId
    if (!spId) throw new Error('[CheckoutManager] no sponsor for Qliro')
    const cart = this.cartManager.getCart(spId)
    let cartId = cart?.cartId
    if (!cartId) cartId = await this.cartManager.ensureCartId(spId)
    if (!cartId) {
      throw new Error(`[CheckoutManager] Failed to obtain cart_id for sponsor ${spId}`)
    }
    const opts = await this.gqlOptions(spId)
    let checkoutId = this.state?.checkoutId
    if (!checkoutId) {
      // createCheckout(), NOT the raw mutation: shopcart refuses to start a
      // payment on a checkout whose buyer has not accepted the purchase
      // conditions ("Is required that customer accepted purchase conditions"),
      // and that acceptance is part of createCheckout(). Creating it raw here
      // made every embedded method fail whenever IT was the one to create the
      // checkout — which is the normal path when the shopper picks the method
      // straight from the cart.
      const checkoutRes = await this.createCheckout(spId, 'qliro')
      checkoutId = checkoutRes?.id
      if (checkoutId && this.state) {
        this.state = { ...this.state, checkoutId }
      }
    }
    if (!checkoutId) {
      throw new Error('[CheckoutManager] no backend checkout for the Qliro order')
    }
    // href MUST be query-less: shopcart appends ?checkout_id=…&payment_processor=QLIRO
    const href = kustomCleanHref()
    const order = await gqlCreatePaymentQliro(
      {
        checkoutId,
        countryCode: getGlobalCountryCode(),
        href,
        email: this.state?.address?.email || undefined,
        // Qliro cannot be restyled once rendered, so the host page's theme has
        // to travel with the order.
        theme: readVioTheme(),
      },
      opts,
    )
    if (!order?.html_snippet) {
      throw new Error('Qliro order creation failed: missing html_snippet')
    }
    // BEFORE the snippet: Qliro calls `window.q1Ready` once, as the widget
    // finishes rendering, and never again. Installed after the injection, the
    // listeners would simply never fire.
    this.qliroController?.destroy()
    this.qliroController = installQliroListeners({
      checkoutId,
      queryOptions: opts,
      onEvent: (event) => this.onQliroEvent(event),
    })
    renderKustomSnippet(container, order.html_snippet)
    return order
  }

  /**
   * Everything the customer does inside the Qliro iframe, re-published as a
   * DOM event so a host page can follow a checkout it cannot see into.
   */
  private onQliroEvent(event: QliroEvent): void {
    this.dispatchEvent(
      new CustomEvent<QliroEvent>('qliro-event', {
        detail: event,
        bubbles: true,
        composed: true,
      }),
    )
    // Qliro owns the shipping choice — this only keeps our own summary
    // showing the same total the customer is looking at.
    if (event.type === 'shipping-changed' || event.type === 'shipping-price-changed') {
      this.emit()
    }
  }

  /**
   * Push the current cart onto the open Qliro order.
   *
   * Call it after changing the cart while the widget is open: it holds
   * `q1.lock()` across the round trip and unlocks once Qliro confirms it is
   * showing the new version. A no-op when no Qliro widget is mounted.
   */
  async syncQliroOrder(): Promise<QliroSyncResult | null> {
    return (await this.qliroController?.sync()) ?? null
  }

  /** Drop the Qliro listeners and release any lock still held. */
  destroyQliroListeners(): void {
    this.qliroController?.destroy()
    this.qliroController = null
  }

  /** Re-read the Qliro order owned by a checkout — the confirmation trip. */
  async getQliroOrder(checkoutId: string, sponsorId?: number): Promise<QliroOrder | null> {
    const opts = await this.gqlOptions(sponsorId ?? this.sponsorIdOfCheckout(checkoutId) ?? this.state?.sponsorId, checkoutId)
    return gqlGetQliroOrder(checkoutId, opts)
  }

  /**
   * Mount the Walley embedded checkout. `onPurchaseCompleted` fires as soon
   * as Walley's own script dispatches its success event INSIDE the widget —
   * no redirect needed. `getWalleyOrder`/the confirmation-URL fallback
   * remain for the case the event is missed (tab backgrounded, reload).
   */
  async mountWalleyCheckout(
    container: HTMLElement,
    sponsorId?: number,
    onPurchaseCompleted?: (order: WalleyOrder) => void,
  ): Promise<WalleyOrder> {
    const spId = sponsorId ?? this.state?.sponsorId
    if (!spId) throw new Error('[CheckoutManager] no sponsor for Walley')
    const cart = this.cartManager.getCart(spId)
    let cartId = cart?.cartId
    if (!cartId) cartId = await this.cartManager.ensureCartId(spId)
    if (!cartId) {
      throw new Error(`[CheckoutManager] Failed to obtain cart_id for sponsor ${spId}`)
    }
    const opts = await this.gqlOptions(spId)
    let checkoutId = this.state?.checkoutId
    if (!checkoutId) {
      // createCheckout(), NOT the raw mutation: shopcart refuses to start a
      // payment on a checkout whose buyer has not accepted the purchase
      // conditions ("Is required that customer accepted purchase conditions"),
      // and that acceptance is part of createCheckout(). Creating it raw here
      // made every embedded method fail whenever IT was the one to create the
      // checkout — which is the normal path when the shopper picks the method
      // straight from the cart.
      const checkoutRes = await this.createCheckout(spId, 'walley')
      checkoutId = checkoutRes?.id
      if (checkoutId && this.state) {
        this.state = { ...this.state, checkoutId }
      }
    }
    if (!checkoutId) {
      throw new Error('[CheckoutManager] no backend checkout for the Walley order')
    }
    // href MUST be query-less: shopcart appends ?checkout_id=…&payment_processor=WALLEY
    const href = kustomCleanHref()
    const order = await gqlCreatePaymentWalley(
      {
        checkoutId,
        countryCode: getGlobalCountryCode(),
        href,
        email: this.state?.address?.email || undefined,
      },
      opts,
    )
    if (!order?.html_snippet) {
      throw new Error('Walley order creation failed: missing html_snippet')
    }
    renderKustomSnippet(container, order.html_snippet)
    if (onPurchaseCompleted) {
      const handler = () => {
        document.removeEventListener(WALLEY_PURCHASE_COMPLETED_EVENT, handler)
        onPurchaseCompleted(order)
      }
      document.addEventListener(WALLEY_PURCHASE_COMPLETED_EVENT, handler, { once: true })
    }
    return order
  }

  /** Re-read the Walley session owned by a checkout — the confirmation trip. */
  async getWalleyOrder(checkoutId: string, sponsorId?: number): Promise<WalleyOrder | null> {
    const opts = await this.gqlOptions(sponsorId ?? this.sponsorIdOfCheckout(checkoutId) ?? this.state?.sponsorId, checkoutId)
    return gqlGetWalleyOrder(checkoutId, opts)
  }

  /**
   * Mount the Nexi embedded checkout — Nexi's own JS SDK, not a snippet.
   *
   * `onCompleted` fires on Nexi's `payment-completed` (no redirect: Nexi
   * renders no receipt, the component shows Vio's confirmation). Shipping is
   * Vio's: Nexi holds its pay button until `address-changed` has been
   * re-priced through `UpdateNexiShipping` — the widget is frozen meanwhile
   * and `onShipping` reports the outcome (NO_SHIPPING keeps it held).
   *
   * A session interrupted by a third-party redirect inside Nexi (Vipps,
   * Swish, MobilePay) is remembered in sessionStorage and resumed on the
   * same paymentId instead of creating a new payment — only when `resume`
   * names it. Every other opening creates a payment for the cart as it is.
   */
  async mountNexiCheckout(
    container: HTMLElement,
    sponsorId?: number,
    handlers: {
      onCompleted?: (order: NexiOrder) => void
      onShipping?: (result: NexiShippingUpdate | null, error?: unknown) => void
    } = {},
    /**
     * Set ONLY when the page came back from a redirect inside Nexi
     * (Vipps/Swish/MobilePay) with `?paymentId=`: resume that payment.
     */
    resume?: { paymentId: string },
  ): Promise<NexiOrder> {
    const spId = sponsorId ?? this.state?.sponsorId
    if (!spId) throw new Error('[CheckoutManager] no sponsor for Nexi')
    const cart = this.cartManager.getCart(spId)
    let cartId = cart?.cartId
    if (!cartId) cartId = await this.cartManager.ensureCartId(spId)
    if (!cartId) {
      throw new Error(`[CheckoutManager] Failed to obtain cart_id for sponsor ${spId}`)
    }
    const opts = await this.gqlOptions(spId)
    // The remembered session is resumed only on the redirect return it exists
    // for. Read on every opening, it put the NEXT purchase in the same tab on
    // the previous cart's payment — its lines and its total (2026-09-16: an
    // armchair for 4 999 opened Nexi asking for three lamps at 2 247).
    const stored = resume ? readNexiPending() : null
    const pending = stored && stored.paymentId === resume?.paymentId ? stored : null
    let checkoutId = this.state?.checkoutId
    // Back from a redirect inside Nexi: the page reloaded and the state is
    // fresh, but the checkout and its payment still exist.
    if (!checkoutId && pending && pending.sponsorId === spId) {
      checkoutId = pending.checkoutId
      if (this.state) this.state = { ...this.state, checkoutId }
    }
    if (!checkoutId) {
      // createCheckout(), NOT the raw mutation — see mountWalleyCheckout.
      const checkoutRes = await this.createCheckout(spId, 'nexi')
      checkoutId = checkoutRes?.id
      if (checkoutId && this.state) {
        this.state = { ...this.state, checkoutId }
      }
    }
    if (!checkoutId) {
      throw new Error('[CheckoutManager] no backend checkout for the Nexi payment')
    }
    const ownedCheckoutId: string = checkoutId

    let order: NexiOrder | null = null
    if (pending && pending.checkoutId === ownedCheckoutId) {
      try {
        order = await gqlGetNexiOrder(ownedCheckoutId, opts)
      } catch {
        order = null
      }
      if (order && isNexiPaid(order.status)) {
        // Paid while we were away (the redirect completed it): nothing to
        // mount, just confirm.
        clearNexiPending()
        handlers.onCompleted?.(order)
        return order
      }
      if (order && (order.status !== 'Created' || order.order_id !== pending.paymentId)) {
        order = null
      }
    }
    if (!order) {
      // href MUST be the page's own URL, query-less: Nexi checks it.
      const created = await gqlCreatePaymentNexi(
        {
          checkoutId: ownedCheckoutId,
          countryCode: getGlobalCountryCode(),
          href: kustomCleanHref(),
          email: this.state?.address?.email || undefined,
        },
        opts,
      )
      if (!created?.order_id || !created.checkout_key) {
        throw new Error('Nexi payment creation failed: missing paymentId/checkout key')
      }
      order = created
      rememberNexiPending({ checkoutId: ownedCheckoutId, sponsorId: spId, paymentId: order.order_id })
    }

    this.destroyNexi()
    const handle = await mountNexi(container, order, {
      language: nexiLanguageFor(getGlobalCountryCode()),
      theme: nexiThemeFrom(readVioTheme()),
    })
    this.nexiHandle = handle
    const mounted = order
    // Resumed with an address already priced: Nexi will not announce it again,
    // so hand the checkout the rate and the choices, and let a pick re-price
    // that same address.
    const carried = order.shipping
    this.nexiPreferredShipping = carried?.shipping_id ?? null
    this.nexiShippingPreview = null
    if (carried?.ok && carried.country) {
      this.nexiShippingContext = {
        handle,
        checkoutId: ownedCheckoutId,
        address: { countryCode: carried.country, postalCode: carried.postal_code },
        fromShopper: carried.address_source !== 'market',
        opts,
        onShipping: handlers.onShipping,
      }
      handlers.onShipping?.(carried)
    } else if (carried?.reason === 'AWAITING_ADDRESS') {
      // The rates are shown from the start; nothing is charged until Nexi
      // announces the address.
      this.nexiShippingPreview = carried
      this.nexiShippingContext = {
        handle,
        checkoutId: ownedCheckoutId,
        address: null,
        opts,
        onShipping: handlers.onShipping,
      }
      handlers.onShipping?.(carried)
    }
    const onAddress = (address: any) => {
      this.nexiShippingContext = {
        handle,
        checkoutId: ownedCheckoutId,
        address,
        fromShopper: true,
        opts,
        onShipping: handlers.onShipping,
      }
      void this.repriceNexiShipping(
        handle,
        ownedCheckoutId,
        address,
        opts,
        handlers.onShipping,
        this.nexiPreferredShipping ?? undefined,
      )
    }
    handle.on('address-changed', onAddress)
    // The same, from the Apple Pay sheet inside the widget.
    handle.on('applepay-contact-updated', onAddress)
    // Nexi does not charge until we answer: set the shipping first. Needed
    // because Nexi can fill in a recognised shopper's address without
    // announcing it, and then nothing would ever have been priced.
    handle.on('pay-initialized', () => {
      void this.finalizeNexiPayment(handle, ownedCheckoutId, opts, handlers.onShipping)
    })
    handle.on('payment-completed', (result: any) => {
      clearNexiPending()
      handlers.onCompleted?.({
        ...mounted,
        order_id: String(result?.paymentId ?? mounted.order_id),
        status: 'Reserved',
      })
    })
    return order
  }

  /**
   * The shopper picked another rate from the `options` Nexi's last
   * re-pricing returned: charge that one instead. Nexi has no shipping picker,
   * so the checkout shows the rates and calls this. A no-op until an address
   * has been typed in the widget.
   */
  async pickNexiShipping(shippingId: string): Promise<void> {
    const ctx = this.nexiShippingContext
    if (!ctx || ctx.handle !== this.nexiHandle) return
    this.nexiPreferredShipping = shippingId
    if (!ctx.address) {
      // No address yet: remember the pick and show it; it is charged once the
      // address is priced.
      const preview = this.nexiShippingPreview
      const picked = preview?.options?.find((o) => o.id === shippingId)
      if (preview && picked) {
        this.nexiShippingPreview = {
          ...preview,
          shipping_id: picked.id,
          shipping_name: picked.name,
          shipping_price: picked.price,
        }
        ctx.onShipping?.(this.nexiShippingPreview)
      }
      return
    }
    await this.repriceNexiShipping(ctx.handle, ctx.checkoutId, ctx.address, ctx.opts, ctx.onShipping, shippingId)
  }

  /**
   * `pay-initialized` → confirm the shipping for the address Nexi will ship
   * to → `payment-order-finalized`.
   *
   * The payment already carries a shipping (set at creation, re-priced on
   * every address and pick), so normally nothing changes and Nexi charges.
   * When the shopper's address was never announced — Nexi fills it in for a
   * shopper it recognises — the backend reads it from the payment. If that
   * changes the amount, the payment is STOPPED and the widget reloaded: an
   * amount that changes while Nexi charges is what failed on 2026-09-16/17
   * (payments 085277846ae44f7498ae94e112435d63, f6116e6d68294a88927d35b05d907f10).
   */
  private async finalizeNexiPayment(
    handle: NexiCheckoutHandle,
    checkoutId: string,
    opts: CartQueryOptions,
    onShipping?: (result: NexiShippingUpdate | null, error?: unknown) => void,
  ): Promise<void> {
    const ctx = this.nexiShippingContext?.handle === handle ? this.nexiShippingContext : null
    // Only the shopper's own address is trusted here; otherwise the backend
    // reads the one Nexi holds.
    const address = ctx?.fromShopper ? ctx.address : null
    let proceed = false
    let reload = false
    try {
      const result = await gqlUpdateNexiShipping(
        {
          checkoutId,
          countryCode: String(address?.countryCode ?? address?.country ?? ''),
          postalCode: address?.postalCode ? String(address.postalCode) : undefined,
          shippingId: this.nexiPreferredShipping ?? undefined,
        },
        opts,
      )
      if (result?.ok) {
        if (result.shipping_id) this.nexiPreferredShipping = result.shipping_id
        if (ctx && result.country) {
          ctx.address = { countryCode: result.country, postalCode: result.postal_code }
          ctx.fromShopper = true
        }
        reload = result.changed === true
        proceed = !reload
      }
      onShipping?.(result ? { ...result, ...(reload ? { repriced_at_pay: true } : {}) } : result)
    } catch (err) {
      onShipping?.(null, err)
    }
    try {
      handle.send?.('payment-order-finalized', proceed)
    } catch {
      /* widget already gone */
    }
    if (reload) {
      try {
        // Show the amount the payment now carries before the shopper pays.
        handle.thawCheckout()
      } catch {
        /* widget already gone */
      }
    }
  }

  /** address-changed → freeze → UpdateNexiShipping → thaw. */
  private async repriceNexiShipping(
    handle: NexiCheckoutHandle,
    checkoutId: string,
    address: any,
    opts: CartQueryOptions,
    onShipping?: (result: NexiShippingUpdate | null, error?: unknown) => void,
    shippingId?: string,
  ): Promise<void> {
    const countryCode = String(address?.countryCode ?? address?.country ?? '')
    if (!countryCode) return
    try {
      handle.freezeCheckout()
    } catch {
      /* widget already gone */
    }
    try {
      const result = await gqlUpdateNexiShipping(
        {
          checkoutId,
          countryCode,
          postalCode: address?.postalCode ? String(address.postalCode) : undefined,
          shippingId,
        },
        opts,
      )
      if (result?.ok && result.shipping_id) this.nexiPreferredShipping = result.shipping_id
      onShipping?.(result)
    } catch (err) {
      onShipping?.(null, err)
    } finally {
      try {
        handle.thawCheckout()
      } catch {
        /* widget already gone */
      }
    }
  }

  /** Release the Dibs.Checkout listeners with the widget they belong to. */
  destroyNexi(): void {
    try {
      this.nexiHandle?.cleanup()
    } catch {
      /* noop */
    }
    this.nexiHandle = null
    this.nexiShippingContext = null
    this.nexiPreferredShipping = null
    this.nexiShippingPreview = null
  }

  /** Re-read the Nexi payment owned by a checkout. */
  async getNexiOrder(checkoutId: string, sponsorId?: number): Promise<NexiOrder | null> {
    const opts = await this.gqlOptions(sponsorId ?? this.sponsorIdOfCheckout(checkoutId) ?? this.state?.sponsorId, checkoutId)
    return gqlGetNexiOrder(checkoutId, opts)
  }

  /**
   * Adyen: FORM-FIRST. Saves the shopper's form and shipping pick on the
   * checkout (Adyen collects neither), creates a session with that final
   * amount and mounts Adyen's Drop-in on it. A session is never updated —
   * after ANY change the caller destroys this mount and calls again.
   *
   * At "Pay" the backend only confirms that the session still pays for the
   * checkout; when it does not, Adyen is stopped and `onReplaced` tells the
   * caller to remount. Completion is asked of Adyen through the backend
   * (`GetAdyenPayment`) — the browser's own result is never the answer.
   */
  async mountAdyenCheckout(
    container: HTMLElement,
    sponsorId: number | undefined,
    formData: unknown,
    callbacks: {
      onCompleted: (payment: AdyenPayment | null, session: AdyenSession) => void
      onFailed: (result: AdyenResult, session: AdyenSession) => void
      /** The session no longer pays for the checkout (reason from the backend). */
      onReplaced: (reason: string) => void
      onError?: (error: unknown) => void
    },
  ): Promise<AdyenSession> {
    this.destroyAdyen()
    const { spId, checkoutId, emailVal, opts } = await this.prepareRedirectPayment(
      sponsorId,
      formData,
      { paymentMethod: 'Adyen' },
    )
    const session = await gqlCreatePaymentAdyen(
      {
        checkoutId,
        returnUrl: adyenReturnUrl({
          vio_payment: 'return',
          vio_method: ADYEN_RETURN_METHOD,
          vio_sponsor: spId,
          checkout_id: checkoutId,
        }),
        countryCode: getGlobalCountryCode(),
        channel: 'Web',
        email: emailVal,
        client: `web-sdk ${SDK_VERSION}`,
      },
      opts,
    )
    if (!session?.session_id) {
      throw new Error('[CheckoutManager] Adyen session was not created')
    }
    const theme = readVioTheme()
    this.adyenHandle = await mountAdyen(
      container,
      session,
      {
        onBeforePay: async () => {
          const verdict = await gqlConfirmAdyenPayment(
            { checkoutId, sessionId: session.session_id },
            opts,
          )
          if (verdict?.ok === true) return true
          callbacks.onReplaced(String(verdict?.reason ?? 'UNKNOWN'))
          return false
        },
        onCompleted: (result) => {
          void gqlGetAdyenPayment({ checkoutId, sessionResult: result?.sessionResult }, opts)
            .catch(() => null)
            .then((payment) => callbacks.onCompleted(payment, session))
        },
        onFailed: (result) => callbacks.onFailed(result, session),
        onError: (error) => callbacks.onError?.(error),
      },
      { theme: { accent: theme?.accent, radiusMd: theme?.radiusMd } },
    )
    return session
  }

  /** Unmount Drop-in. Safe to call when nothing is mounted. */
  destroyAdyen(): void {
    try {
      this.adyenHandle?.unmount()
    } catch {
      /* noop */
    }
    this.adyenHandle = null
  }

  /**
   * Outcome of the Adyen session a checkout owns. With `redirectResult` (the
   * return from Vipps, Klarna, Trustly or a redirect-3DS) the redirect is
   * finalised on the server.
   */
  async getAdyenPayment(
    checkoutId: string,
    proof: { sessionResult?: string; redirectResult?: string } = {},
    sponsorId?: number,
  ): Promise<AdyenPayment | null> {
    const opts = await this.gqlOptions(sponsorId ?? this.sponsorIdOfCheckout(checkoutId) ?? this.state?.sponsorId, checkoutId)
    return gqlGetAdyenPayment({ checkoutId, ...proof }, opts)
  }

  /* eslint-enable @typescript-eslint/no-explicit-any */

  setAddress(address: CheckoutAddress): void {
    if (!this.state) return
    // Immutable update — a fresh object reference so reactive UIs (Lit
    // `@state`, which compares by identity) actually re-render.
    this.state = { ...this.state, address }
    this.emit()
  }

  selectPaymentMethod(method: PaymentMethod): void {
    if (!this.state) return
    // New reference (see setAddress) so the selection re-renders.
    this.state = { ...this.state, paymentMethod: method }
    this.emit()
    this.dispatchEvent(
      new CustomEvent<PaymentSelectDetail>('payment-select', {
        detail: { method, state: this.state },
      }),
    )
  }

  // MARK: - Apple Pay (Stripe Payment Request)

  /**
   * Which Stripe flow this channel offers: `native` pays on our own page,
   * `link` sends the shopper to a page hosted by Stripe. The channel's two
   * toggles decide it and the answer travels in the method's config
   * (api-microservice, `stripe-offer.ts`). A channel that predates that
   * field answers `link`, which is what every client did before.
   */
  /**
   * Does this channel's Vipps offer Express — the buy-now buttons that open
   * the app with address and delivery? Vio Commerce announces it as
   * `config.express` on the Vipps method, the way Stripe announces `mode`;
   * the seller switches it on its Vipps row. Unknown means yes: Express is
   * the default, and the backend refuses it with a reason if it cannot.
   */
  async getVippsExpressEnabled(sponsorId?: number): Promise<boolean> {
    try {
      const methods = await this.getAvailablePaymentMethods(sponsorId)
      const vipps = (
        methods as Array<{ name?: string; config?: Array<{ name?: string; value?: string }> }> | null
      )?.find((m) => String(m?.name ?? '').toLowerCase() === 'vipps')
      const express = vipps?.config?.find((c) => c?.name === 'express')?.value
      return express !== 'false'
    } catch {
      return true
    }
  }

  async getStripeMode(sponsorId?: number): Promise<'native' | 'link'> {
    try {
      const methods = await this.getAvailablePaymentMethods(sponsorId)
      const stripe = (
        methods as Array<{ name?: string; config?: Array<{ name?: string; value?: string }> }> | null
      )?.find((m) => String(m?.name ?? '').toLowerCase() === 'stripe')
      const mode = stripe?.config?.find((c) => c?.name === 'mode')?.value
      return mode === 'native' ? 'native' : 'link'
    } catch {
      return 'link'
    }
  }

  /**
   * Stripe's Payment Element, mounted on our own page for a checkout that is
   * ready to be paid. Creating it mints a PaymentIntent, so it happens when
   * the shopper asks for the payment step, never while they type.
   *
   * The order is not born here: `confirm()` only says what Stripe told the
   * browser. The `payment_intent.succeeded` webhook creates it server-side,
   * and the caller then reads the checkout to see it land.
   */
  async mountStripeCheckout(
    container: HTMLElement,
    sponsorId: number | undefined,
    formData: unknown,
    callbacks?: { onReady?: () => void; onLoadError?: (message: string) => void },
  ): Promise<{ handle: StripeElementHandle; intent: StripeIntent; checkoutId: string }> {
    this.destroyStripe()
    const { spId, checkoutId, opts } = await this.prepareRedirectPayment(sponsorId, formData, {
      paymentMethod: 'Stripe',
    })
    const minted = await createStripeIntent(checkoutId, opts)
    if (!minted?.client_secret) {
      throw new Error('[CheckoutManager] Stripe payment was not created')
    }
    // Stripe Connect: the account comes with the channel's Stripe config, the
    // same row shopcart charged on. Read from there (not from the mutation)
    // so this SDK works against a gateway that predates the field.
    const account = minted.stripe_account ?? (await this.resolveStripeConnectAccount(spId))
    const intent: StripeIntent = account ? { ...minted, stripe_account: account } : minted
    const theme = readVioTheme()
    const handle = await mountStripeElement(container, intent, {
      returnUrl: resolveHttpsReturnUrl(null, {
        vio_payment: 'success',
        vio_method: 'stripe',
        vio_sponsor: spId,
        checkout_id: checkoutId,
      }),
      theme: { accent: theme?.accent, radiusMd: theme?.radiusMd },
      onReady: callbacks?.onReady,
      onLoadError: callbacks?.onLoadError,
    })
    this.stripeHandle = handle
    return { handle, intent, checkoutId }
  }

  /** Unmount the Payment Element. Safe when nothing is mounted. */
  destroyStripe(): void {
    try {
      this.stripeHandle?.unmount()
    } catch {
      /* noop */
    }
    this.stripeHandle = null
  }

  /**
   * The Stripe publishable key for a sponsor, taken from its own commerce
   * channel (`GetAvailablePaymentMethods` → Stripe → config.publishableKey).
   *
   * The channel is the right source: the key belongs to the brand's Stripe
   * account, so two brands on one page each get theirs, and a host never has
   * to configure it. `Vio.init({ stripePublishableKey })` still wins when set,
   * which keeps existing integrations working and allows an override.
   */
  private async resolveStripePublishableKey(sponsorId?: number): Promise<string> {
    const cfg = Configuration.isInitialized ? Configuration.get() : null
    if (cfg?.stripePublishableKey) return cfg.stripePublishableKey
    if (this.applePayPublishableKey) return this.applePayPublishableKey
    try {
      // Memoised per sponsor upstream, so this is cheap on repeat calls.
      const methods = await this.getAvailablePaymentMethods(sponsorId)
      const stripe = (methods as Array<{ name?: string; config?: Array<{ name?: string; value?: string }> }> | null)
        ?.find((m) => String(m?.name ?? '').toLowerCase() === 'stripe')
      const key = stripe?.config?.find((c) => c?.name === 'publishableKey')?.value
      const account = stripe?.config?.find((c) => c?.name === 'stripeAccount')?.value
      this.stripeConnectAccount =
        typeof account === 'string' && account.startsWith('acct_') ? account : null
      if (typeof key === 'string' && key.startsWith('pk_')) {
        this.applePayPublishableKey = key
        return key
      }
    } catch {
      /* channel unreachable — treat as "no Apple Pay", never throw */
    }
    return ''
  }

  /**
   * Returns true if Apple Pay can be shown on this device + Stripe config.
   * Result is memoised — call `clearApplePayCache()` if config changes.
   */
  async isApplePayAvailable(country = 'NO'): Promise<boolean> {
    if (this.applePayAvailableCache !== null) return this.applePayAvailableCache
    const publishableKey = await this.resolveStripePublishableKey(this.state?.sponsorId)
    if (!publishableKey || !this.state) {
      this.applePayAvailableCache = false
      return false
    }
    const amount = toSmallestUnit(this.state.subtotal, this.state.currency)
    const available = await checkApplePayAvailability({
      publishableKey,
      connectedAccount: this.findStripeConnectAccount() ?? undefined,
      amount,
      currency: this.state.currency,
      country,
      label: 'Vio',
    })
    this.applePayAvailableCache = available
    return available
  }

  clearApplePayCache(): void {
    this.applePayAvailableCache = null
  }

  /**
   * Prepare Apple Pay for the product-page express button (no active checkout
   * needed). Pre-creates the Stripe PaymentRequest + resolves canMakePayment so
   * the returned `show()` can fire synchronously inside the tap (Apple blocks
   * the sheet if `show()` is reached after an await). `show()` resolves the
   * sheet, then dispatches `payment-complete` (→ confirmation) or
   * `payment-error`. `available` is true only when Apple Pay will actually work.
   */
  async prepareApplePayFor(
    amount: number,
    currency: string,
    country = 'NO',
  ): Promise<{ available: boolean; show: () => Promise<void> }> {
    const publishableKey = await this.resolveStripePublishableKey(this.state?.sponsorId)
    if (!publishableKey) return { available: false, show: async () => {} }
    const prepared = await prepareApplePay({
      publishableKey,
      connectedAccount:
        this.applePayConnectedAccount ?? this.findStripeConnectAccount() ?? undefined,
      amount: toSmallestUnit(amount, currency),
      currency,
      country,
      label: 'Vio',
      // Native Apple Pay shipping — same Standard/Express options as Klarna.
      shippingOptions: KLARNA_SHIPPING_OPTIONS.map((o) => ({
        id: o.id,
        label: o.method,
        detail: o.description,
        amount: o.price,
      })),
      // The real backend charge — sponsor resolved at authorize-time (the
      // product-detail button calls checkout.open() before show()).
      onAuthorize: (raw) => {
        const spId =
          this.state?.sponsorId ?? [...this.cartManager.getAllCarts().keys()][0]
        if (spId == null) {
          return Promise.reject(new Error('[VioCheckout] no sponsor for Apple Pay'))
        }
        return this.buildApplePayAuthorize(spId)(raw)
      },
    })
    return {
      available: prepared.available,
      show: async (): Promise<void> => {
        try {
          const result = await prepared.show()
          this.selectPaymentMethod('apple-pay')
          const state: CheckoutState =
            this.state ?? { sponsorId: 0, subtotal: amount, currency }
          this.dispatchEvent(
            new CustomEvent<PaymentCompleteDetail>('payment-complete', {
              detail: { method: 'apple-pay', state, result },
            }),
          )
        } catch (err) {
          if (typeof console !== 'undefined') {
            console.warn('[VioCheckout] Apple Pay express failed:', err)
          }
          this.dispatchEvent(
            new CustomEvent<PaymentErrorDetail>('payment-error', {
              detail: { method: 'apple-pay', error: describeError(err) },
            }),
          )
        }
      },
    }
  }

  /**
   * Prepare an Apple Pay express charge for an arbitrary amount (e.g. the whole
   * cart) with NO active checkout. Unlike `prepareApplePayFor`, the returned
   * `show()` RESOLVES with the result (or `null` on cancel/failure) and does
   * NOT dispatch the global `payment-complete` — so no checkout overlay appears.
   * The caller (the cart drawer) renders its own confirmation. `show()` must be
   * called synchronously inside the tap (Apple's user-gesture rule).
   */
  async prepareApplePayExpress(
    amount: number,
    currency: string,
    country = 'NO',
    sponsorId?: number,
  ): Promise<{ available: boolean; show: () => Promise<ApplePayResult | null> }> {
    const publishableKey = await this.resolveStripePublishableKey(sponsorId ?? this.state?.sponsorId)
    if (!publishableKey) return { available: false, show: async () => null }
    const spId =
      sponsorId ?? this.state?.sponsorId ?? [...this.cartManager.getAllCarts().keys()][0]
    const prepared = await prepareApplePay({
      publishableKey,
      connectedAccount:
        this.applePayConnectedAccount ?? this.findStripeConnectAccount() ?? undefined,
      amount: toSmallestUnit(amount, currency),
      currency,
      country,
      label: 'Vio',
      // Native Apple Pay shipping (same Standard/Express options as Klarna) —
      // selected inside the sheet, so it's not a separate checkout step.
      shippingOptions: KLARNA_SHIPPING_OPTIONS.map((o) => ({
        id: o.id,
        label: o.method,
        detail: o.description,
        amount: o.price,
      })),
      // The real backend charge, run inside the sheet's authorize event.
      ...(spId != null ? { onAuthorize: this.buildApplePayAuthorize(spId) } : {}),
    })
    return {
      available: prepared.available,
      show: async (): Promise<ApplePayResult | null> => {
        try {
          return await prepared.show()
        } catch (err) {
          if (typeof console !== 'undefined') {
            console.warn('[VioCheckout] cart Apple Pay express failed:', err)
          }
          return null
        }
      },
    }
  }

  /** The charge closure run inside the Apple Pay sheet's authorize event —
   * shared by the checkout button and the cart's express button. Fail-closed:
   * any failure throws and the sheet closes with failure, nothing confirmed. */
  private buildApplePayAuthorize(spId: number): (raw: ApplePayResult) => Promise<unknown> {
    return async (raw: ApplePayResult): Promise<unknown> => {
      let checkoutId = this.state?.checkoutId
      if (!checkoutId) {
        const created = await this.createCheckout(spId, 'apple-pay')
        checkoutId = created?.id ?? this.state?.checkoutId
      }
      if (!checkoutId) {
        throw new Error('[VioCheckout] could not obtain a checkout for Apple Pay')
      }
      const email = raw.payerEmail || this.state?.address?.email || ''
      // Record the method (+ email) on the checkout. Non-fatal: Confirm carries
      // the email too, and the charge is what decides the outcome.
      try {
        await this.updateCheckout(
          { checkoutId, paymentMethod: 'Apple Pay', ...(email ? { email } : {}) },
          spId,
        )
      } catch (err) {
        if (typeof console !== 'undefined') {
          console.warn('[VioCheckout] updateCheckout before Apple Pay confirm failed:', err)
        }
      }
      const gqlOpts = await this.gqlOptions(spId)
      const createRes = await gqlCreatePaymentApplePay({ checkoutId }, gqlOpts)
      const gatewayId = String(createRes?.gateway_merchant_id ?? '')
      if (gatewayId.startsWith('pk_')) this.applePayPublishableKey = gatewayId
      else if (gatewayId.startsWith('acct_')) this.applePayConnectedAccount = gatewayId

      const addr = (raw.shippingAddress ?? {}) as Record<string, unknown>
      const str = (v: unknown): string => (typeof v === 'string' ? v : '')
      const lines = Array.isArray(addr.addressLine) ? (addr.addressLine as string[]) : []
      const fullName = str(addr.name) || raw.payerName || ''
      const shippingAddress = {
        address1: lines[0] || str(addr.line1) || '',
        address2: lines[1] || str(addr.line2) || '',
        city: str(addr.locality) || str(addr.city) || '',
        company: '',
        country: str(addr.country) || '',
        country_code: str(addr.countryCode) || getGlobalCountryCode(),
        first_name: str(addr.givenName) || fullName.split(' ')[0] || '',
        last_name: str(addr.familyName) || fullName.split(' ').slice(1).join(' ') || '',
        phone: str(addr.phone) || str(addr.phoneNumber) || raw.payerPhone || '',
        phone_code: '',
        province: str(addr.administrativeArea) || str(addr.state) || '',
        province_code: '',
        zip: str(addr.postalCode) || str(addr.postal_code) || '',
      }

      const confirmRes = await gqlConfirmPaymentApplePay(
        { checkoutId, applePayToken: raw.paymentMethodId, email, shippingAddress },
        gqlOpts,
      )
      const status = String(confirmRes?.status ?? '').toLowerCase()
      if (!confirmRes || CheckoutManager.APPLE_PAY_FAILED_STATUSES.has(status)) {
        throw new Error(
          `[VioCheckout] Apple Pay confirmation failed (status: ${confirmRes?.status ?? 'none'})`,
        )
      }
      // The buyer reference rides along as `result.confirmation.buyerRef` (analytics `buyer_id`),
      // the checkout it paid as `result.confirmation.checkoutId` (analytics `checkout_id`): the
      // cart's express button has no checkout of its own to name.
      const buyerRef = normalizeBuyerRef(confirmRes?.[BUYER_REF_FIELD])
      return {
        orderId: confirmRes?.order_id,
        status: confirmRes?.status,
        checkoutId,
        ...(buyerRef ? { buyerRef } : {}),
      }
    }
  }

  /** Backend statuses from ConfirmPaymentApplePay that mean the charge did
   * NOT go through — anything here fails the sheet (fail-closed). */
  private static readonly APPLE_PAY_FAILED_STATUSES = new Set([
    'failed', 'declined', 'rejected', 'cancelled', 'canceled', 'error', 'expired',
  ])

  /**
   * Launches the Apple Pay sheet and charges server-side INSIDE the sheet's
   * authorize event (round-5 wiring, contract from the commerce backend):
   *   1. ensure a backend checkout exists (create if missing)
   *   2. UpdateCheckout(paymentMethod: "Apple Pay" + payer email)
   *   3. CreatePaymentApplePay → gateway hints (pk_/acct_ stored by prefix)
   *   4. ConfirmPaymentApplePay(token, email, shipping) → the REAL charge;
   *      a failed/absent confirmation throws → the sheet closes with failure
   * Resolves null if the user closes the sheet. On success, dispatches
   * `payment-complete` with the backend order id in `result.confirmation`.
   */
  async startApplePay(options: {
    country?: string
    label?: string
    sponsorId?: number
  } = {}): Promise<ApplePayResult | null> {
    if (!this.state) throw new Error('[VioCheckout] no active checkout — call open() first')
    const spId = options.sponsorId ?? this.state.sponsorId
    const publishableKey = await this.resolveStripePublishableKey(spId)
    if (!publishableKey) {
      throw new Error(
        '[VioCheckout] No Stripe publishable key configured. Pass `stripePublishableKey` to Vio.init({ ... }).',
      )
    }
    const amount = toSmallestUnit(this.state.subtotal, this.state.currency)
    const onAuthorize = this.buildApplePayAuthorize(spId)

    const result = await showApplePaySheet({
      publishableKey,
      connectedAccount:
        this.applePayConnectedAccount ?? this.findStripeConnectAccount() ?? undefined,
      amount,
      currency: this.state.currency,
      country: options.country ?? 'NO',
      label: options.label ?? 'Vio',
      onAuthorize,
    })
    if (!result) return null // user closed the sheet — no event, nothing charged

    this.selectPaymentMethod('apple-pay')
    this.dispatchEvent(
      new CustomEvent<PaymentCompleteDetail>('payment-complete', {
        detail: { method: 'apple-pay', state: this.state, result },
      }),
    )
    return result
  }

  // MARK: - Klarna Express Checkout (Klarna Web SDK v2)

  /**
   * True if the Klarna Express button can be offered (clientId configured +
   * SDK loads). Memoised per active checkout. Never throws.
   */
  async isKlarnaExpressAvailable(): Promise<boolean> {
    if (this.klarnaAvailableCache !== null) return this.klarnaAvailableCache
    const cfg = Configuration.isInitialized ? Configuration.get() : null
    const clientId = cfg?.klarnaClientId ?? ''
    if (!clientId || !this.state) {
      this.klarnaAvailableCache = false
      return false
    }
    const available = await isKlarnaAvailable({
      clientId,
      locale: getGlobalLocale(),
      environment: cfg?.klarnaEnvironment,
    })
    this.klarnaAvailableCache = available
    return available
  }

  clearKlarnaCache(): void {
    this.klarnaAvailableCache = null
  }

  /**
   * Build the Klarna payment request from the active cart — amounts in the
   * currency's minor unit (øre/cents), one line item per cart line.
   */
  buildKlarnaPaymentRequest(): KlarnaPaymentRequestData {
    if (!this.state) throw new Error('[VioCheckout] no active checkout — call open() first')
    const currency = this.state.currency
    const lineItems: KlarnaLineItem[] = this.items.map((item) => {
      const unitPrice = toSmallestUnit(item.unitPrice, currency)
      return {
        name: item.name || item.brand || 'Produkt',
        quantity: item.quantity,
        unitPrice,
        totalAmount: unitPrice * item.quantity,
        reference: String(item.productId),
        ...(item.imageUrl ? { imageUrl: item.imageUrl } : {}),
      }
    })
    return {
      currency,
      amount: toSmallestUnit(this.state.subtotal, currency),
      supplementaryPurchaseData: { lineItems },
    }
  }

  /**
   * Mount the Klarna Express button into `container`. On a successful
   * authorization, fires `payment-complete` with the authorization token —
   * the host (or vio-backend) then creates the Klarna order server-side.
   *
   * Returns the button handle so the UI can unmount on teardown.
   */
  async mountKlarnaExpress(container: HTMLElement): Promise<KlarnaButtonHandle> {
    if (!this.state) throw new Error('[VioCheckout] no active checkout — call open() first')
    const cfg = Configuration.get()
    if (!cfg.klarnaClientId) {
      throw new Error(
        '[VioCheckout] No Klarna client id configured. Pass `klarnaClientId` to Vio.init({ ... }).',
      )
    }
    const pendingContext = this.buildKlarnaPendingContext()
    return mountKlarnaExpressButton({
      config: {
        clientId: cfg.klarnaClientId,
        locale: getGlobalLocale(),
        environment: cfg.klarnaEnvironment,
      },
      container,
      paymentRequest: this.buildKlarnaPaymentRequest(),
      pendingKey: KLARNA_PENDING_KEY,
      pendingContext,
      // POPUP path: the initiate() promise resolves in-page with the token.
      onAuthorize: (result) => {
        void this.completeKlarnaOrder(result.authorizationToken, pendingContext, result)
      },
      onError: (err) => {
        if (typeof console !== 'undefined') {
          console.warn('[VioCheckout] Klarna Express cancelled/error:', err)
        }
        // Surface the error in the UI (not just the console). Klarna's reject
        // payload is often a plain object, so serialise it instead of letting
        // String(err) collapse to "[object Object]" — we need the real reason
        // (e.g. validation field, unsupported initiationMode, blocked origin)
        // visible on screen while we stabilise the flow.
        this.dispatchEvent(
          new CustomEvent<PaymentErrorDetail>('payment-error', {
            detail: { method: 'klarna', error: describeError(err) },
          }),
        )
      },
    })
  }

  /**
   * Klarna Payments — classic widget flow (server client_token). Creates a
   * session on vio-backend, then mounts Klarna's inline widget into
   * `container`. Returns a handle to switch category and to authorize → which
   * on approval creates the order via the same backend /orders route as KEC.
   *
   * Unlike `mountKlarnaExpress`, this needs no public `klarnaClientId` and no
   * origin handshake — auth is the server-side API key.
   */
  async mountKlarnaPayments(
    container: HTMLElement,
    opts?: { withShipping?: boolean; shippingId?: string; category?: string },
  ): Promise<KlarnaPaymentsHandle> {
    if (!this.state) throw new Error('[VioCheckout] no active checkout — call open() first')
    const sponsorId = this.state.sponsorId

    // 1. Real per-supplier shippings from the backend cart. No static
    // fallback for Klarna anymore — fetchAvailableShippings now waits for
    // any in-flight cart mutation, so an empty result means the backend
    // genuinely has nothing, not a race; falling back to stale hardcoded
    // prices would be worse than surfacing that honestly.
    const shippings = await this.fetchAvailableShippings(sponsorId)

    // With shipping: add the CHOSEN shipping option as a shipping_fee line +
    // bump the total. (Klarna Payments doesn't render a picker; ours lives in
    // the checkout UI and re-mounts this widget with the new total on change.)
    const { ctx } = opts?.withShipping
      ? this.buildKlarnaInstantContext(opts.shippingId, shippings)
      : { ctx: this.buildKlarnaPendingContext() }

    // 2. Persist the chosen shipping on the backend cart.
    const selectedOpt = shippings.find((s) => s.id === opts?.shippingId) ?? shippings[0]
    if (selectedOpt?.id && selectedOpt?.supplierId) {
      try {
        await this.updateShippingsBySupplier(
          [{ shipping_id: selectedOpt.id, supplier_id: Number(selectedOpt.supplierId) }],
          sponsorId,
        )
      } catch (err) {
        if (typeof console !== 'undefined') {
          console.warn('[CheckoutManager] updateShippingsBySupplier failed during mount:', err)
        }
      }
    }

    // 3. Backend checkout (CreatePaymentKlarnaNative requires a checkout_id).
    let checkoutId = ctx.checkoutId ?? this.state.checkoutId
    try {
      const checkoutRes = await this.createCheckout(sponsorId, 'klarna')
      if (checkoutRes?.id) {
        checkoutId = checkoutRes.id
        ctx.checkoutId = checkoutRes.id
      }
    } catch (err) {
      if (typeof console !== 'undefined') {
        console.warn('[CheckoutManager] CreateCheckout before Klarna init failed:', err)
      }
    }
    if (!checkoutId) {
      throw new Error('[CheckoutManager] no backend checkout for the Klarna session')
    }

    // 4. Klarna Payments session via the commerce GraphQL (native flow).
    const address = this.state.address
    const activeCurrency = getGlobalCurrency()
    if (this.state) this.state = { ...this.state, currency: activeCurrency }
    ctx.currency = activeCurrency
    const variables = {
      checkoutId,
      countryCode: getGlobalCountryCode(),
      currency: activeCurrency,
      locale: getGlobalLocale(),
      returnUrl: resolveHttpsReturnUrl(null, {
        vio_payment: 'success',
        vio_method: 'klarna',
        vio_sponsor: sponsorId,
        checkout_id: checkoutId,
      }),
      intent: 'buy',
      customer: buildKlarnaCustomer(address),
      billingAddress: buildKlarnaAddress(address),
      shippingAddress: buildKlarnaAddress(address),
      autoCapture: true,
    }

    const json = await executeKlarnaGraphQL(
      CREATE_PAYMENT_KLARNA_NATIVE_MUTATION,
      variables,
      await this.gqlOptions(sponsorId, checkoutId),
    )
    const nativeRes = json?.data?.Payment?.CreatePaymentKlarnaNative
    if (!nativeRes || !nativeRes.client_token) {
      throw new Error('Klarna session creation failed: missing client_token')
    }
    if (typeof console !== 'undefined') {
      console.log(
        '[VioCheckout] CreatePaymentKlarnaNative payment_method_categories:',
        nativeRes.payment_method_categories,
      )
    }
    if (nativeRes.checkout_id) {
      ctx.checkoutId = nativeRes.checkout_id
      this.state = { ...this.state, checkoutId: nativeRes.checkout_id }
      this.announceCheckout(nativeRes.checkout_id, sponsorId, 'klarna')
    }
    if (nativeRes.session_id) {
      ctx.sessionId = nativeRes.session_id
      this.state = { ...this.state, sessionId: nativeRes.session_id }
    }
    ctx.clientToken = nativeRes.client_token
    this.state = { ...this.state, clientToken: nativeRes.client_token }

    // 5. Mount the inline widget and load the first category.
    const widget = await createKlarnaPaymentsWidget({
      clientToken: nativeRes.client_token,
      sessionId: nativeRes.session_id,
      categories: nativeRes.payment_method_categories ?? [],
      category: opts?.category,
      container,
    })
    await widget.load()

    return {
      categories: widget.categories,
      shippings,
      get selected() {
        return widget.selected
      },
      load: (category?: string) => widget.load(category),
      authorize: async (category?: string): Promise<void> => {
        try {
          // The session already carries the order (country/currency/lines);
          // Klarna collects customer details in its widget. Address/customer
          // are passed as a best-effort supplement when we already have them
          // from the checkout form — Klarna's own widget can still fill gaps.
          const addr = buildKlarnaAddress(this.state?.address)
          const customer = buildKlarnaCustomer(this.state?.address)
          const authData = {
            ...(addr ? { billing_address: addr, shipping_address: addr } : {}),
            ...(customer ? { customer } : {}),
          }
          const token = await widget.authorize(category, authData)
          await this.completeKlarnaOrder(token, ctx, { authorizationToken: token })
        } catch (err) {
          if (typeof console !== 'undefined') {
            console.warn('[VioCheckout] Klarna Payments authorize failed:', err)
          }
          this.dispatchEvent(
            new CustomEvent<PaymentErrorDetail>('payment-error', {
              detail: { method: 'klarna', error: describeError(err) },
            }),
          )
        }
      },
      unmount: () => {
        try {
          container.innerHTML = ''
        } catch {
          /* already gone */
        }
      },
    }
  }

  /** True if the Klarna Payments widget lib can load (UI gate). */
  async klarnaPaymentsAvailable(): Promise<boolean> {
    return isKlarnaPaymentsAvailable()
  }

  /** Cart snapshot + chosen shipping line/amount, for express purchases. */
  private buildKlarnaInstantContext(
    shippingId?: string,
    availableShippings: KlarnaShippingOption[] = [],
  ): {
    ctx: KlarnaPendingContext
    shippingOptions: KlarnaShippingOption[]
  } {
    const base = this.buildKlarnaPendingContext()
    const options = availableShippings
    const shipping =
      (shippingId ? options.find((o) => o.id === shippingId) : undefined) ??
      options.find((o) => o.preselected) ??
      options[0]
    const orderLines = [...base.orderLines]
    if (shipping) {
      orderLines.push({
        name: `Frakt – ${shipping.method || shipping.name}`,
        quantity: 1,
        unit_price: shipping.price,
        total_amount: shipping.price,
        reference: `shipping:${shipping.id}`,
        type: 'shipping_fee',
      })
    }
    return {
      ctx: {
        ...base,
        orderLines,
        orderAmount: base.orderAmount + (shipping?.price ?? 0),
      },
      shippingOptions: options,
    }
  }

  /**
   * Express instant purchase — go straight to Klarna's own modal, no checkout
   * overlay. Creates a session (with shipping options), loads the widget into a
   * hidden container, then authorizes (which opens Klarna's confirm modal). On
   * approval creates the order → `payment-complete` (host shows confirmation);
   * on failure → `payment-error`. Call `open(sponsorId)` first.
   */
  async startKlarnaInstant(): Promise<void> {
    if (!this.state) throw new Error('[VioCheckout] no active checkout — call open() first')
    const sponsorId = this.state.sponsorId
    const shippings = await this.fetchAvailableShippings(sponsorId)
    const { ctx } = this.buildKlarnaInstantContext(undefined, shippings)

    // 1. Backend checkout + Klarna Payments session via commerce GraphQL.
    let clientToken: string
    let categories: KlarnaPaymentsCategory[]
    try {
      let checkoutId = ctx.checkoutId ?? this.state.checkoutId
      try {
        const checkoutRes = await this.createCheckout(sponsorId, 'klarna')
        if (checkoutRes?.id) {
          checkoutId = checkoutRes.id
          ctx.checkoutId = checkoutRes.id
        }
      } catch (err) {
        if (typeof console !== 'undefined') {
          console.warn('[CheckoutManager] CreateCheckout before Klarna instant failed:', err)
        }
      }
      if (!checkoutId) {
        throw new Error('[CheckoutManager] no backend checkout for the Klarna session')
      }

      const address = this.state.address
      const activeCurrency = getGlobalCurrency()
      this.state = { ...this.state, currency: activeCurrency }
      ctx.currency = activeCurrency
      const variables = {
        checkoutId,
        countryCode: getGlobalCountryCode(),
        currency: activeCurrency,
        locale: getGlobalLocale(),
        returnUrl: resolveHttpsReturnUrl(null, {
          vio_payment: 'success',
          vio_method: 'klarna',
          vio_sponsor: sponsorId,
          checkout_id: checkoutId,
        }),
        intent: 'buy',
        customer: buildKlarnaCustomer(address),
        billingAddress: buildKlarnaAddress(address),
        shippingAddress: buildKlarnaAddress(address),
        autoCapture: true,
      }

      const json = await executeKlarnaGraphQL(
        CREATE_PAYMENT_KLARNA_NATIVE_MUTATION,
        variables,
        await this.gqlOptions(sponsorId, checkoutId),
      )
      const nativeRes = json?.data?.Payment?.CreatePaymentKlarnaNative
      if (!nativeRes || !nativeRes.client_token) {
        throw new Error('Klarna instant session failed: missing client_token')
      }
      if (nativeRes.checkout_id) {
        ctx.checkoutId = nativeRes.checkout_id
        this.state = { ...this.state, checkoutId: nativeRes.checkout_id }
        this.announceCheckout(nativeRes.checkout_id, sponsorId, 'klarna')
      }
      if (nativeRes.session_id) {
        ctx.sessionId = nativeRes.session_id
        this.state = { ...this.state, sessionId: nativeRes.session_id }
      }
      ctx.clientToken = nativeRes.client_token
      this.state = { ...this.state, clientToken: nativeRes.client_token }
      clientToken = nativeRes.client_token
      categories = nativeRes.payment_method_categories ?? []
    } catch (err) {
      this.dispatchEvent(
        new CustomEvent<PaymentErrorDetail>('payment-error', {
          detail: { method: 'klarna', error: describeError(err) },
        }),
      )
      return
    }

    // 2. Hidden container → load → authorize (opens Klarna's own modal).
    const container = document.createElement('div')
    container.setAttribute('aria-hidden', 'true')
    container.style.cssText =
      'position:fixed;left:-9999px;top:0;width:1px;height:1px;overflow:hidden;'
    document.body.appendChild(container)
    try {
      const widget = await createKlarnaPaymentsWidget({
        clientToken,
        sessionId: ctx.sessionId,
        categories,
        container,
      })
      await widget.load()
      const token = await widget.authorize()
      await this.completeKlarnaOrder(token, ctx, { authorizationToken: token })
    } catch (err) {
      if (typeof console !== 'undefined') {
        console.warn('[VioCheckout] Klarna instant failed:', err)
      }
      this.dispatchEvent(
        new CustomEvent<PaymentErrorDetail>('payment-error', {
          detail: { method: 'klarna', error: describeError(err) },
        }),
      )
    } finally {
      try {
        container.remove()
      } catch {
        /* already gone */
      }
    }
  }

  /**
   * REDIRECT path: call once on app load. If a Klarna purchase was launched
   * (pending context persisted) and we're back with a token — from the URL or
   * the SDK's resumed `complete` event — finish creating the order + confirm.
   */
  async resumeKlarnaReturn(): Promise<void> {
    const raw = storageGet('session', KLARNA_PENDING_KEY)
    if (!raw) return
    let pending: KlarnaPendingContext
    try {
      pending = JSON.parse(raw) as KlarnaPendingContext
    } catch {
      storageRemove('session', KLARNA_PENDING_KEY)
      return
    }

    // 1) Token already in the URL (most redirect flows append it).
    const fromUrl = readKlarnaTokenFromUrl()
    if (fromUrl) {
      cleanUrlParams([fromUrl.param])
      await this.completeKlarnaOrder(fromUrl.token, pending, { authorizationToken: fromUrl.token })
      return
    }

    // No recognised token param — log what Klarna actually returned so the
    // param name can be mapped if the SDK `complete` event doesn't fire.
    if (typeof window !== 'undefined' && typeof console !== 'undefined' && window.location.search) {
      console.warn(
        '[VioCheckout] Klarna return: no known token param. URL was:',
        window.location.search,
      )
    }

    // 2) Otherwise let the SDK resume its session and fire `complete`.
    const cfg = Configuration.isInitialized ? Configuration.get() : null
    if (!cfg?.klarnaClientId) return
    await listenForKlarnaCompletion({
      config: { clientId: cfg.klarnaClientId, locale: getGlobalLocale(), environment: cfg.klarnaEnvironment },
      onComplete: (result) => {
        void this.completeKlarnaOrder(result.authorizationToken, pending, result)
      },
      onError: (err) => {
        if (typeof console !== 'undefined') {
          console.warn('[VioCheckout] Klarna resume error:', err)
        }
      },
    })
  }

  /** Snapshot of the active cart for redirect recovery (minor units). */
  private buildKlarnaPendingContext(): KlarnaPendingContext {
    if (!this.state) throw new Error('[VioCheckout] no active checkout')
    const currency = this.state.currency
    return {
      sponsorId: this.state.sponsorId,
      currency,
      orderAmount: toSmallestUnit(this.state.subtotal, currency),
      orderLines: this.items.map((item) => {
        const unitPrice = toSmallestUnit(item.unitPrice, currency)
        return {
          name: item.name || item.brand || 'Produkt',
          quantity: item.quantity,
          unit_price: unitPrice,
          total_amount: unitPrice * item.quantity,
          reference: String(item.productId),
        }
      }),
    }
  }

  /**
   * POST the token + order lines to vio-backend (it holds the secret API key
   * and creates the real Klarna order). On success → `payment-complete`; on
   * failure → `payment-error`. Idempotent: clears the pending key so the
   * popup and redirect paths can't double-fire.
   */
  private async completeKlarnaOrder(
    authorizationToken: string,
    ctx: KlarnaPendingContext,
    result: KlarnaAuthorizeResult,
  ): Promise<void> {
    // Idempotency guard — first caller wins (also without sessionStorage).
    if (this.klarnaOrderInFlight) return
    this.klarnaOrderInFlight = true
    // A token can only be confirmed once — a retry with an already-confirmed
    // token (network blip after a successful confirm) would create a second
    // order with autoCapture: double charge.
    // (Read through safe-storage: a storage that throws used to escape here
    // with the in-flight flag still set — no Klarna order could follow.)
    if (storageGet('session', KLARNA_CONFIRMED_KEY) === authorizationToken) {
      this.klarnaOrderInFlight = false
      return
    }
    try {
      const checkoutId =
        ctx?.checkoutId ?? this.state?.checkoutId ?? String(ctx?.sponsorId ?? this.state?.sponsorId ?? '')
      const address = this.state?.address
      const variables = {
        checkoutId,
        authorizationToken,
        autoCapture: true,
        billingAddress: buildKlarnaAddress(address),
        shippingAddress: buildKlarnaAddress(address),
        customer: buildKlarnaCustomer(address),
      }

      // Sent again without `buyer_ref` only when the gateway refused the
      // selection (nothing ran) — a confirmation that ran is never repeated.
      const klarnaSponsorId = ctx?.sponsorId ?? this.state?.sponsorId
      const klarnaOptions = await this.gqlOptions(klarnaSponsorId, ctx?.checkoutId ?? this.state?.checkoutId)
      const json = await withBuyerRef((withRef) =>
        executeKlarnaGraphQL(confirmPaymentKlarnaNativeMutation(withRef), variables, klarnaOptions),
      )
      const confirmRes = json?.data?.Payment?.ConfirmPaymentKlarnaNative
      if (!confirmRes) {
        throw new Error('Klarna order confirmation failed: missing response data')
      }
      const orderData = confirmRes.order || confirmRes
      // The buyer reference (shopcart's hash of the email), for analytics `buyer_id`.
      const buyerRef = normalizeBuyerRef(confirmRes[BUYER_REF_FIELD])

      // Success: only NOW is the pending context consumed (keeping it until
      // here lets the redirect path retry a confirm that never ran).
      // Never throws: a refusing storage keeps it in this page's memory, and
      // the order just created is never reported as a failed payment.
      storageSet('session', KLARNA_CONFIRMED_KEY, authorizationToken)
      storageRemove('session', KLARNA_PENDING_KEY)

      // Synthesize a checkout state for the confirmation if the live one was
      // lost to a redirect reload.
      const state: CheckoutState =
        this.state ?? { sponsorId: ctx.sponsorId, subtotal: ctx.orderAmount, currency: ctx.currency }
      this.dispatchEvent(
        new CustomEvent<PaymentCompleteDetail>('payment-complete', {
          detail: {
            method: 'klarna',
            state,
            // chargedTotal in MAJOR units (incl. shipping for express) for the
            // confirmation screen. ctx.orderAmount is minor (øre) → /100.
            // Prefer the amount Klarna actually charged (includes shipping in
            // every flow); the local ctx misses shipping outside express.
            result: {
              ...result,
              order: orderData,
              chargedTotal:
                typeof orderData?.order_amount === 'number'
                  ? orderData.order_amount / 100
                  : ctx.orderAmount / 100,
              ...(buyerRef ? { buyerRef } : {}),
            },
          },
        }),
      )
    } catch (err) {
      if (typeof console !== 'undefined') {
        console.error('[VioCheckout] Klarna order creation failed:', err)
      }
      this.dispatchEvent(
        new CustomEvent<PaymentErrorDetail>('payment-error', {
          detail: { method: 'klarna', error: err instanceof Error ? err.message : String(err) },
        }),
      )
    } finally {
      this.klarnaOrderInFlight = false
    }
  }

  // MARK: - Accessors

  get currentState(): CheckoutState | null {
    return this.state
  }

  get items(): CartLineItem[] {
    if (!this.state) return []
    return this.cartManager.getCart(this.state.sponsorId)?.items ?? []
  }

  // MARK: - Internals

  /**
   * Resolve the Stripe Connect account for the active sponsor — for now
   * pulled from bootstrap cache if present. Returns undefined if not set
   * (Stripe will route to the platform account in that case).
   */
  private findStripeConnectAccount(): string | undefined {
    // Stripe Connect (ADR-0022): recorded from the channel's Stripe config
    // (`stripeAccount`) whenever the publishable key is resolved.
    return this.stripeConnectAccount ?? undefined
  }

  /** The sponsor's connected account, read fresh from its channel config. */
  private async resolveStripeConnectAccount(sponsorId?: number): Promise<string | undefined> {
    try {
      const methods = await this.getAvailablePaymentMethods(sponsorId)
      const stripe = (methods as Array<{ name?: string; config?: Array<{ name?: string; value?: string }> }> | null)
        ?.find((m) => String(m?.name ?? '').toLowerCase() === 'stripe')
      const account = stripe?.config?.find((c) => c?.name === 'stripeAccount')?.value
      return typeof account === 'string' && account.startsWith('acct_') ? account : undefined
    } catch {
      return undefined
    }
  }

  private emit(): void {
    this.dispatchEvent(
      new CustomEvent<CheckoutChangeDetail>('change', { detail: { state: this.state } }),
    )
  }
}

/**
 * Stripe expects amounts in the smallest currency unit. NOK/SEK/DKK/EUR/USD
 * are all hundredths (øre, öre, øre, cents, cents). JPY is the exception
 * (no fractional unit).
 */
function toSmallestUnit(amount: number, currency: string): number {
  const zeroDecimal = new Set(['JPY', 'KRW', 'VND'])
  if (zeroDecimal.has(currency.toUpperCase())) return Math.round(amount)
  return Math.round(amount * 100)
}
