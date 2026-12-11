// GraphQL Queries and Mutations for VIO Cart & Checkout Services

export const CREATE_CART_MUTATION = `
mutation CreateCart($customerSessionId: String!, $currency: String!, $shippingCountry: String) {
  Cart {
    CreateCart(customer_session_id: $customerSessionId, currency: $currency, shipping_country: $shippingCountry) {
      cart_id
      customer_session_id
      shipping_country
      line_items {
        id
        supplier
        image {
          id
          url
          width
          height
        }
        sku
        barcode
        brand
        product_id
        title
        variant_id
        variant_title
        variant {
          option
          value
        }
        quantity
        price {
          amount
          currency_code
          discount
          compare_at
          compare_at_incl_taxes
          amount_incl_taxes
          tax_amount
          tax_rate
        }
        shipping {
          id
          name
          description
          price {
            amount
            currency_code
            amount_incl_taxes
            tax_amount
            tax_rate
          }
        }
        available_shippings {
          id
          name
          description
          country_code
          price {
            amount
            currency_code
            amount_incl_taxes
            tax_amount
            tax_rate
          }
        }
      }
      subtotal
      shipping
      currency
      available_shipping_countries
    }
  }
}
`;

export const ADD_ITEM_MUTATION = `
mutation AddItem($cartId: String!, $lineItems: [LineItemInput!]!) {
  Cart {
    AddItem(cart_id: $cartId, line_items: $lineItems) {
      cart_id
      customer_session_id
      shipping_country
      line_items {
        id
        supplier
        image {
          id
          url
          width
          height
        }
        sku
        barcode
        brand
        product_id
        title
        variant_id
        variant_title
        variant {
          option
          value
        }
        quantity
        price {
          amount
          currency_code
          discount
          compare_at
          compare_at_incl_taxes
          amount_incl_taxes
          tax_amount
          tax_rate
        }
        shipping {
          id
          name
          description
          price {
            amount
            currency_code
            amount_incl_taxes
            tax_amount
            tax_rate
          }
        }
        available_shippings {
          id
          name
          description
          country_code
          price {
            amount
            currency_code
            amount_incl_taxes
            tax_amount
            tax_rate
          }
        }
      }
      subtotal
      shipping
      currency
      available_shipping_countries
    }
  }
}
`;

export const DELETE_ITEM_MUTATION = `
mutation DeleteItem($cartId: String!, $cartItemId: String!) {
  Cart {
    DeleteItem(cart_id: $cartId, cart_item_id: $cartItemId) {
      cart_id
      customer_session_id
      shipping_country
      line_items {
        id
        supplier
        image {
          id
          url
          width
          height
        }
        sku
        barcode
        brand
        product_id
        title
        variant_id
        variant_title
        variant {
          option
          value
        }
        quantity
        price {
          amount
          currency_code
          discount
          compare_at
          compare_at_incl_taxes
          amount_incl_taxes
          tax_amount
          tax_rate
        }
        shipping {
          id
          name
          description
          price {
            amount
            currency_code
            amount_incl_taxes
            tax_amount
            tax_rate
          }
        }
        available_shippings {
          id
          name
          description
          country_code
          price {
            amount
            currency_code
            amount_incl_taxes
            tax_amount
            tax_rate
          }
        }
      }
      subtotal
      shipping
      currency
      available_shipping_countries
    }
  }
}
`;

/** With `origin` — where the units a quantity increase adds come from (ADR-0035 phase B, gateway-features `line_origin`) — or without it, for a gateway that predates it. */
const updateItemMutation = (withExtra: boolean) => `
mutation UpdateItem($cartId: String!, $cartItemId: String!, $shippingId: String, $qty: Int${withExtra ? ', $origin: CartLineOriginInput' : ''}) {
  Cart {
    UpdateItem(cart_id: $cartId, cart_item_id: $cartItemId, shipping_id: $shippingId, qty: $qty${withExtra ? ', origin: $origin' : ''}) {
      cart_id
      customer_session_id
      shipping_country
      line_items {
        id
        supplier
        image {
          id
          url
          width
          height
        }
        sku
        barcode
        brand
        product_id
        title
        variant_id
        variant_title
        variant {
          option
          value
        }
        quantity
        price {
          amount
          currency_code
          discount
          compare_at
          compare_at_incl_taxes
          amount_incl_taxes
          tax_amount
          tax_rate
        }
        shipping {
          id
          name
          description
          price {
            amount
            currency_code
            amount_incl_taxes
            tax_amount
            tax_rate
          }
        }
        available_shippings {
          id
          name
          description
          country_code
          price {
            amount
            currency_code
            amount_incl_taxes
            tax_amount
            tax_rate
          }
        }
      }
      subtotal
      shipping
      currency
      available_shipping_countries
    }
  }
}
`
export const UPDATE_ITEM_MUTATION = updateItemMutation(false)
/** `UpdateItem` with the `origin` of the added units (`CartLineOriginInput`, snake_case fields — see `lineOriginWire`). */
export const UPDATE_ITEM_WITH_ORIGIN_MUTATION = updateItemMutation(true)

/**
 * The brand's automatic promotions on a cart or checkout (ADR-0044): those
 * applied (`promotions`) and, for a cart, those it is close to
 * (`promotion_hints`), at `indent`.
 */
const promotionsSelection = (indent: string, withHints: boolean, withKind = false): string =>
  `\n${indent}promotions {\n${indent}  id\n${indent}  title\n${indent}  percentage\n${indent}  saving\n${indent}  currency_code\n${indent}  ends_at\n${indent}}` +
  (withHints
    ? `\n${indent}promotion_hints {\n${indent}  id\n${indent}  title${withKind ? `\n${indent}  kind` : ''}\n${indent}  percentage\n${indent}  items_missing\n${indent}  amount_missing\n${indent}  potential_saving\n${indent}  currency_code\n${indent}  ends_at\n${indent}}`
    : '')

/** What takes the shipping off a cart or checkout (ADR-0045), at `indent`. */
const shippingDiscountsSelection = (indent: string): string =>
  `\n${indent}shipping_discounts {\n${indent}  source\n${indent}  code\n${indent}  promotion_id\n${indent}  title\n${indent}  amount\n${indent}  currency_code\n${indent}}`

/** The codes on a cart one by one (`applied_codes`), at `indent`: each comes off by its `ref`. */
const appliedCodesSelection = (indent: string): string =>
  `\n${indent}applied_codes {\n${indent}  ref\n${indent}  source\n${indent}  code\n${indent}  campaign_id\n${indent}  amount\n${indent}  gift_product_ids\n${indent}  free_shipping\n${indent}}`

/**
 * With `discount_code` — the discount code the cart carries (gateway-features
 * `cart_discount_code`) — and `discount_source` — `CAMPAIGN` for a
 * campaign's code, whose text Commerce does not send (`cart_discount_source`)
 * — or without them, as before discounts. `withPromotions`: also the brand's
 * promotions — applied, close, and which one each line's discount comes from
 * (`cart_promotions`). `withAppliedCodes`: also the codes one by one
 * (`applied_codes`, `cart_applied_codes`).
 */
const getCartQuery = (
  withDiscountCode: boolean,
  withDiscountSource = false,
  withPromotions = false,
  withShipping = false,
  withAppliedCodes = false,
) => `
query GetCart($cartId: String!) {
  Cart {
    GetCart(cart_id: $cartId) {
      cart_id
      customer_session_id
      shipping_country
      line_items {
        id
        supplier
        image {
          id
          url
          width
          height
        }
        sku
        barcode
        brand
        product_id
        title
        variant_id
        variant_title
        variant {
          option
          value
        }
        quantity
        price {
          amount
          currency_code
          discount
          compare_at
          compare_at_incl_taxes
          amount_incl_taxes
          tax_amount
          tax_rate${withPromotions ? '\n          promotion_id' : ''}
        }
        shipping {
          id
          name
          description
          price {
            amount
            currency_code
            amount_incl_taxes
            tax_amount
            tax_rate
          }
        }
        available_shippings {
          id
          name
          description
          country_code
          price {
            amount
            currency_code
            amount_incl_taxes
            tax_amount
            tax_rate
          }
        }
      }
      subtotal
      shipping
      currency
      available_shipping_countries${withDiscountCode ? '\n      discount_code' : ''}${withDiscountSource ? '\n      discount_source' : ''}${withPromotions ? promotionsSelection('      ', true, withShipping) : ''}${withShipping ? shippingDiscountsSelection('      ') : ''}${withAppliedCodes ? appliedCodesSelection('      ') : ''}
    }
  }
}
`
export const GET_CART_QUERY = getCartQuery(false)
/** `GetCart` that also asks which discount code the cart carries — for a gateway without `discount_source`. */
export const GET_CART_WITH_DISCOUNT_CODE_QUERY = getCartQuery(true)
/** `GetCart` that also asks which discount the cart carries, and whose — only sent for a cart with a code in play. */
export const GET_CART_WITH_DISCOUNT_SOURCE_QUERY = getCartQuery(true, true)
/** `GetCart` that also asks the brand's promotions (applied, close, per line) — only sent for a cart whose brand has some. */
export const GET_CART_WITH_PROMOTIONS_QUERY = getCartQuery(false, false, true)

/**
 * The `GetCart` document for what is asked of it (the exported constants are
 * some of these). `appliedCodes` goes with `shippingDiscounts` unless said:
 * what takes something off the cart is read together — the free shipping of
 * a code is its pill's value.
 */
export function cartQueryWith(fields: {
  discountCode?: boolean
  discountSource?: boolean
  promotions?: boolean
  shippingDiscounts?: boolean
  appliedCodes?: boolean
}): string {
  return getCartQuery(
    !!fields.discountCode,
    !!fields.discountSource,
    !!fields.promotions,
    !!fields.shippingDiscounts,
    fields.appliedCodes ?? !!fields.shippingDiscounts,
  )
}

export const GET_LINE_ITEMS_BY_SUPPLIER_QUERY = `
query GetLineItemsBySupplier($cartId: String!) {
  Cart {
    GetLineItemsBySupplier(cart_id: $cartId) {
      supplier {
        id
        name
      }
      available_shippings {
        id
        name
        description
        country_code
        price {
          amount
          currency_code
          amount_incl_taxes
          tax_amount
          tax_rate
        }
      }
      line_items {
        id
        supplier
        image {
          id
          url
          width
          height
        }
        sku
        barcode
        brand
        product_id
        title
        variant_id
        variant_title
        variant {
          option
          value
        }
        quantity
        price {
          amount
          currency_code
          discount
          compare_at
          compare_at_incl_taxes
          amount_incl_taxes
          tax_amount
          tax_rate
        }
        shipping {
          id
          name
          description
          price {
            amount
            currency_code
            amount_incl_taxes
            tax_amount
            tax_rate
          }
        }
      }
    }
  }
}
`;

export const UPDATE_SHIPPINGS_BY_SUPPLIER_MUTATION = `
mutation UpdateShippingsBySupplier($cartId: String!, $data: [DataUpdateShippingsBySupplier!]!) {
  Cart {
    UpdateShippingsBySupplier(cart_id: $cartId, data: $data) {
      cart_id
      customer_session_id
      shipping_country
      line_items {
        id
        supplier
        image {
          id
          url
          width
          height
        }
        sku
        barcode
        brand
        product_id
        title
        variant_id
        variant_title
        variant {
          option
          value
        }
        quantity
        price {
          amount
          currency_code
          discount
          compare_at
          compare_at_incl_taxes
          amount_incl_taxes
          tax_amount
          tax_rate
        }
        shipping {
          id
          name
          description
          price {
            amount
            currency_code
            amount_incl_taxes
            tax_amount
            tax_rate
          }
        }
        available_shippings {
          id
          name
          description
          country_code
          price {
            amount
            currency_code
            amount_incl_taxes
            tax_amount
            tax_rate
          }
        }
      }
      subtotal
      shipping
      currency
      available_shipping_countries
    }
  }
}
`;

/** With `attribution` — the surface, the page's campaign, the page and the entry the order is born with (ADR-0035 phase B, gateway-features `checkout_attribution`) — or without it, for a gateway that predates it. */
const createCheckoutMutation = (withExtra: boolean) => `
mutation CreateCheckout($cartId: String!${withExtra ? ', $attribution: CheckoutAttributionInput' : ''}) {
  Checkout {
    CreateCheckout(cart_id: $cartId${withExtra ? ', attribution: $attribution' : ''}) {
      buyer_accepts_purchase_conditions
      buyer_accepts_terms_conditions
      created_at
      updated_at
      id
      deleted_at
      success_url
      cancel_url
      payment_method
      email
      status
      checkout_url
      origin_payment_id
      billing_address {
        id
        first_name
        last_name
        phone_code
        phone
        company
        address1
        address2
        city
        province
        province_code
        country
        country_code
        zip
      }
      shipping_address {
        id
        first_name
        last_name
        phone_code
        phone
        company
        address1
        address2
        city
        province
        province_code
        country
        country_code
        zip
      }
      available_payment_methods {
        name
      }
      discount_code
      cart {
        cart_id
        customer_session_id
        shipping_country
        line_items {
          id
          supplier
          image {
            id
            url
            width
            height
          }
          sku
          barcode
          brand
          product_id
          title
          variant_id
          variant_title
          variant {
            option
            value
          }
          quantity
          price {
            amount
            currency_code
            discount
            compare_at
            compare_at_incl_taxes
            amount_incl_taxes
            tax_amount
            tax_rate
          }
          shipping {
            id
            name
            description
            price {
              amount
              currency_code
              amount_incl_taxes
              tax_amount
              tax_rate
            }
          }
          available_shippings {
            id
            name
            description
            country_code
            price {
              amount
              currency_code
              amount_incl_taxes
              tax_amount
              tax_rate
            }
          }
        }
        subtotal
        shipping
        currency
        available_shipping_countries
      }
      totals {
        currency_code
        subtotal
        shipping
        total
        taxes
        tax_rate
        discounts
      }
    }
  }
}
`
export const CREATE_CHECKOUT_MUTATION = createCheckoutMutation(false)
/** `CreateCheckout` with the checkout's `attribution` (`CheckoutAttributionInput`, snake_case fields — see `checkoutAttributionOf`). */
export const CREATE_CHECKOUT_WITH_ATTRIBUTION_MUTATION = createCheckoutMutation(true)

/** With `attribution` (the checkout's, merged key by key on the server) or without it, for a gateway that predates it. */
const updateCheckoutMutation = (withExtra: boolean) => `
mutation UpdateCheckout($checkoutId: String!, $status: String, $successUrl: String, $email: String, $cancelUrl: String, $paymentMethod: String, $shippingAddress: AddressArgs, $billingAddress: AddressArgs, $buyerAcceptsPurchaseConditions: Boolean, $buyerAcceptsTermsConditions: Boolean${withExtra ? ', $attribution: CheckoutAttributionInput' : ''}) {
  Checkout {
    UpdateCheckout(checkout_id: $checkoutId, status: $status, success_url: $successUrl, email: $email, cancel_url: $cancelUrl, payment_method: $paymentMethod, shipping_address: $shippingAddress, billing_address: $billingAddress, buyer_accepts_purchase_conditions: $buyerAcceptsPurchaseConditions, buyer_accepts_terms_conditions: $buyerAcceptsTermsConditions${withExtra ? ', attribution: $attribution' : ''}) {
      buyer_accepts_purchase_conditions
      buyer_accepts_terms_conditions
      created_at
      updated_at
      id
      deleted_at
      success_url
      cancel_url
      payment_method
      email
      status
      checkout_url
      origin_payment_id
      billing_address {
        id
        first_name
        last_name
        phone_code
        phone
        company
        address1
        address2
        city
        province
        province_code
        country
        country_code
        zip
      }
      shipping_address {
        id
        first_name
        last_name
        phone_code
        phone
        company
        address1
        address2
        city
        province
        province_code
        country
        country_code
        zip
      }
      available_payment_methods {
        name
      }
      discount_code
      cart {
        cart_id
        customer_session_id
        shipping_country
        line_items {
          id
          supplier
          image {
            id
            url
            width
            height
          }
          sku
          barcode
          brand
          product_id
          title
          variant_id
          variant_title
          variant {
            option
            value
          }
          quantity
          price {
            amount
            currency_code
            discount
            compare_at
            compare_at_incl_taxes
            amount_incl_taxes
            tax_amount
            tax_rate
          }
          shipping {
            id
            name
            description
            price {
              amount
              currency_code
              amount_incl_taxes
              tax_amount
              tax_rate
            }
          }
          available_shippings {
            id
            name
            description
            country_code
            price {
              amount
              currency_code
              amount_incl_taxes
              tax_amount
              tax_rate
            }
          }
        }
        subtotal
        shipping
        currency
        available_shipping_countries
      }
      totals {
        currency_code
        subtotal
        shipping
        total
        taxes
        tax_rate
        discounts
      }
    }
  }
}
`
export const UPDATE_CHECKOUT_MUTATION = updateCheckoutMutation(false)
/** `UpdateCheckout` with the checkout's `attribution` (`CheckoutAttributionInput`). */
export const UPDATE_CHECKOUT_WITH_ATTRIBUTION_MUTATION = updateCheckoutMutation(true)

/**
 * `GetCheckout` — the checkout a receipt is read from. `withPromotions`: also
 * the brand's promotions it was paid with (`promotions`,
 * `totals.promotion_discounts`, `price.promotion_id` on its lines —
 * gateway-features `checkout_promotions`).
 */
const getCheckoutQuery = (withPromotions: boolean, withShipping = false) => `
query GetCheckout($checkoutId: String!) {
  Checkout {
    GetCheckout(checkout_id: $checkoutId) {
      buyer_accepts_purchase_conditions
      buyer_accepts_terms_conditions
      created_at
      updated_at
      id
      deleted_at
      success_url
      cancel_url
      payment_method
      email
      status
      checkout_url
      origin_payment_id
      duplicate_of
      billing_address {
        id
        first_name
        last_name
        phone_code
        phone
        company
        address1
        address2
        city
        province
        province_code
        country
        country_code
        zip
      }
      shipping_address {
        id
        first_name
        last_name
        phone_code
        phone
        company
        address1
        address2
        city
        province
        province_code
        country
        country_code
        zip
      }
      available_payment_methods {
        name
      }
      discount_code
      cart {
        cart_id
        customer_session_id
        shipping_country
        line_items {
          id
          supplier
          image {
            id
            url
            width
            height
          }
          sku
          barcode
          brand
          product_id
          title
          variant_id
          variant_title
          variant {
            option
            value
          }
          quantity
          price {
            amount
            currency_code
            discount
            compare_at
            compare_at_incl_taxes
            amount_incl_taxes
            tax_amount
            tax_rate${withPromotions ? '\n            promotion_id' : ''}
          }
          shipping {
            id
            name
            description
            price {
              amount
              currency_code
              amount_incl_taxes
              tax_amount
              tax_rate
            }
          }
          available_shippings {
            id
            name
            description
            country_code
            price {
              amount
              currency_code
              amount_incl_taxes
              tax_amount
              tax_rate
            }
          }
        }
        subtotal
        shipping
        currency
        available_shipping_countries
      }
      totals {
        currency_code
        subtotal
        shipping
        total
        taxes
        tax_rate
        discounts${withPromotions ? '\n        promotion_discounts' : ''}${withShipping ? '\n        shipping_discount' : ''}
      }${withPromotions ? promotionsSelection('      ', false) : ''}${withShipping ? shippingDiscountsSelection('      ') : ''}
    }
  }
}
`
export const GET_CHECKOUT_QUERY = getCheckoutQuery(false)
/** `GetCheckout` with the brand's promotions the checkout carries. */
export const GET_CHECKOUT_WITH_PROMOTIONS_QUERY = getCheckoutQuery(true)
/** `GetCheckout` with the promotions and what took the shipping off (ADR-0045). */
export const GET_CHECKOUT_WITH_SHIPPING_DISCOUNTS_QUERY = getCheckoutQuery(true, true)


export const GET_AVAILABLE_PAYMENT_METHODS_QUERY = `
query Config {
  Payment {
    GetAvailablePaymentMethods {
      config {
        name
        type
        value
      }
      name
    }
  }
}
`;


/**
 * Server-side cart / checkout GraphQL client (Vio Commerce).
 *
 * Ported from the hand-edited Vev bundle (Alan, 2026-07-28/29) into the SDK
 * source so the vendored bundle stays a pure esbuild artifact.
 */

import { storageGet, storageSet } from '../safe-storage.js'
import { Configuration } from '../configuration.js'
import { normalizeBuyerRef } from '../buyer-ref.js'
import { getGlobalCountryCode, getGlobalCurrency } from '../types.js'
import {
  gatewayHas,
  isUnknownTokenError,
  resetGatewayFeatures,
  withGatewayFeature,
  type GraphQLErrorInfo,
} from './gateway-features.js'
import type { LineOriginWire } from '../cart/origin-wire.js'
import type { CheckoutAttributionWire } from '../checkout/attribution.js'

/** Transport options for a cart/checkout GraphQL call. */
export interface CartQueryOptions {
  endpoint?: string
  apiKey?: string
  /** Sponsor commerce key — goes in the Authorization header. */
  commerceKey?: string
  /** True when the commerce key came from a resolved sponsor (bootstrap).
   * False = we fell back to the host apiKey — writes like CreateCart should
   * NOT proceed with the wrong key (the cart would be orphaned). */
  sponsorResolved?: boolean
  /** The commerce channel of the key (`commerce.channelId` of the block it came from), when known. */
  channelId?: string
  /**
   * True when a channel was asked for (`ctx.channelId`) and the bootstrap no
   * longer lists it for the sponsor: the call must not go out with another
   * channel's key — a cart on that channel is rebuilt on the current one.
   */
  channelMissing?: boolean
}

/** Which channel's key a cart / checkout call takes (see `getCartGraphQLOptions`). */
export interface CartKeyContext {
  /** The channel the cart (or checkout) lives on: only that channel's key. */
  channelId?: string | number | null
  /** The campaign in context (candidates in precedence order); `null` = none at all, not even `Vio.init`'s. */
  campaignId?: number | string | null | ReadonlyArray<number | string | null | undefined>
  /** A channel the bootstrap no longer lists still answers with the key this page saw for it (an open checkout). */
  retired?: boolean
}

/**
 * Resolve endpoint + keys for cart GraphQL calls. Awaits Vio.bootstrap() once
 * if it hasn't run yet (the sponsor commerce keys come from bootstrap), then
 * uses the sponsor's commerce apiKey (via the Vio facade on globalThis,
 * avoiding an import cycle); falls back to the host apiKey.
 */
export async function getCartGraphQLOptions(sponsorId?: number, ctx?: CartKeyContext): Promise<CartQueryOptions> {
  const facade = (
    globalThis as {
      __VIO_FACADE__?: {
        findSponsor?: (id: number) => unknown
        sponsorCommerce?: (id: number, ctx?: CartKeyContext) => unknown
        bootstrap?: () => Promise<unknown>
        bootstrapCache?: unknown
      }
    }
  ).__VIO_FACADE__
  // Hosts that mount several independent components (Vev blocks mount in no
  // guaranteed order) may have one query the commerce API before another has
  // called Vio.init(). Wait for initialization FIRST: bootstrap needs the
  // apiKey, so attempting it before init throws "Not initialized", and it used
  // to be attempted here and never retried. The sponsor then stayed unknown,
  // `commerceKey` fell back to the platform apiKey, and every commerce call
  // answered "Authentication failed" — a wrong key, not a missing one, which
  // is why it read as a credentials problem instead of a load-order one.
  if (!Configuration.isInitialized) {
    await Configuration.whenReady()
  }

  // Only now can bootstrap succeed. Without it there is no sponsor, and
  // without a sponsor there is no commerce key.
  if (
    Configuration.isInitialized &&
    facade &&
    typeof facade.bootstrap === 'function' &&
    !facade.bootstrapCache
  ) {
    try {
      await facade.bootstrap()
    } catch (err) {
      if (typeof console !== 'undefined') {
        console.warn('[Vio] getCartGraphQLOptions bootstrap failed:', err)
      }
    }
  }

  const cfg = Configuration.isInitialized
    ? Configuration.get()
    : { apiKey: undefined, graphQLBase: 'https://graph-ql-dev.vio.live' }
  const anyCfg = cfg as { apiKey?: string; graphQLBase?: string }
  let commerceKey = anyCfg.apiKey
  let sponsorResolved = false
  let channelId: string | undefined
  let channelMissing = false
  const askedChannel =
    ctx?.channelId === null || ctx?.channelId === undefined ? '' : String(ctx.channelId).trim()
  type Block = { commerce?: { apiKey?: string; channelId?: string | number | null } | null } | null | undefined
  if (sponsorId && typeof facade?.sponsorCommerce === 'function') {
    // The block of the cart's channel, or of the campaign in context (see Vio.sponsorCommerce).
    const sponsor = facade.sponsorCommerce(sponsorId, ctx ?? {}) as Block
    if (sponsor?.commerce?.apiKey) {
      commerceKey = sponsor.commerce.apiKey
      sponsorResolved = true
      const ch = sponsor.commerce.channelId
      if (ch !== null && ch !== undefined && String(ch).trim()) channelId = String(ch).trim()
    } else if (askedChannel && facade.bootstrapCache) {
      channelMissing = true
    }
  } else if (sponsorId && !askedChannel && typeof facade?.findSponsor === 'function') {
    // An older facade on the page: the sponsor's first block, as before.
    const sponsor = facade.findSponsor(sponsorId) as Block
    if (sponsor?.commerce?.apiKey) {
      commerceKey = sponsor.commerce.apiKey
      sponsorResolved = true
    }
  }
  if (channelMissing && typeof console !== 'undefined') {
    console.warn(
      `[Vio] channel ${askedChannel} of sponsor ${sponsorId} is no longer in the bootstrap — ` +
        'not calling it with another channel\'s key',
    )
  } else if (sponsorId && !sponsorResolved && typeof console !== 'undefined') {
    // Say it plainly: the call is about to go out with the platform key, which
    // commerce rejects. Silence here is what made this look like bad
    // credentials for a whole day.
    console.warn(
      `[Vio] no commerce key for sponsor ${sponsorId} — falling back to the ` +
        'platform apiKey, which the commerce API will reject. Is the sponsor ' +
        'configured, and did Vio.init run before this call?',
    )
  }
  return {
    endpoint: anyCfg.graphQLBase || 'https://graph-ql-dev.vio.live',
    apiKey: anyCfg.apiKey,
    commerceKey,
    sponsorResolved,
    ...(channelId ? { channelId } : {}),
    ...(channelMissing ? { channelMissing } : {}),
  }
}

const CUSTOMER_SESSION_KEY = 'vio.customer_session_id.v1'

/**
 * Stable per-browser customer session id (backend CreateCart requires one).
 * Never throws: where storage is refused (in-app browsers) the id lives in
 * this page's memory — still one per shopper, never the shared
 * `cs_session_default` every storage-less browser used to send.
 */
export function getCustomerSessionId(): string {
  let id = storageGet('local', CUSTOMER_SESSION_KEY)
  if (!id) {
    id = 'cs_' + Math.random().toString(36).slice(2, 11) + Date.now().toString(36)
    storageSet('local', CUSTOMER_SESSION_KEY, id)
  }
  return id
}

interface GraphQLEnvelope {
  data?: Record<string, Record<string, unknown>> | null
  errors?: Array<{ message?: string; path?: unknown }>
}

/** Upper bound for one commerce GraphQL round trip. A request that never
 * answers would otherwise pin a line's quantity sync — and anything awaiting
 * `waitForCartMutations`, i.e. the checkout — forever; past this it rejects
 * like any other failure and the caller reconciles from the server. */
export const CART_GRAPHQL_TIMEOUT_MS = 15_000

/** Execute a GraphQL query/mutation against the configured commerce endpoint.
 * Callers that skip `getCartGraphQLOptions()` (or pass a bare sponsorId) get
 * it resolved here instead of silently sending an unauthenticated request.
 * Rejects after `CART_GRAPHQL_TIMEOUT_MS` (and aborts the fetch). */
export async function executeCartGraphQL(
  query: string,
  variables: Record<string, unknown>,
  options: CartQueryOptions | number | undefined = {},
): Promise<GraphQLEnvelope> {
  const resolvedOptions: CartQueryOptions =
    typeof options === 'number'
      ? await getCartGraphQLOptions(options)
      : !options.apiKey && !options.commerceKey
        ? { ...(await getCartGraphQLOptions()), ...options }
        : options
  const { endpoint = 'https://graph-ql-dev.vio.live', apiKey, commerceKey } = resolvedOptions

  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (apiKey) headers['X-API-Key'] = apiKey
  if (commerceKey || apiKey) headers['Authorization'] = (commerceKey || apiKey) as string

  // Own timer + AbortController rather than AbortSignal.timeout: the race also
  // covers a fetch that ignores the signal (polyfills, mocks), and the timer
  // is an ordinary setTimeout, so it can be tested with fake timers.
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  const timedOut = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller?.abort()
      reject(new Error(`GraphQL request timed out after ${CART_GRAPHQL_TIMEOUT_MS}ms`))
    }, CART_GRAPHQL_TIMEOUT_MS)
  })
  try {
    const res = await Promise.race([
      fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({ query, variables }),
        signal: controller?.signal,
      }),
      timedOut,
    ])
    const json = (await Promise.race([res.json().catch(() => ({})), timedOut])) as GraphQLEnvelope
    if (!res.ok || json.errors) {
      const errMsg = json.errors?.[0]?.message || `GraphQL request failed (HTTP ${res.status})`
      // What the envelope says travels with the error — whether anything ran
      // (`data`, or an error with a `path`) and the errors, never the data
      // itself — so a caller can tell a validation error (the gateway refused
      // the selection, nothing ran) from a failure of something that did run;
      // see gateway-features `isUnknownTokenError`.
      throw Object.assign(new Error(errMsg), {
        graphql: { hasData: json.data !== undefined && json.data !== null, errors: json.errors ?? [] },
      })
    }
    return json
  } finally {
    clearTimeout(timer)
  }
}

/* eslint-disable @typescript-eslint/no-explicit-any */

export async function createCart(
  customerSessionId: string,
  currency: string,
  shippingCountry?: string | null,
  options?: CartQueryOptions,
): Promise<any> {
  const json = await executeCartGraphQL(
    CREATE_CART_MUTATION,
    {
      customerSessionId,
      currency: currency || getGlobalCurrency(),
      shippingCountry: shippingCountry || getGlobalCountryCode(),
    },
    options,
  )
  return json?.data?.Cart?.CreateCart
}

/**
 * `AddItem`. A line may carry `origin` (`LineOriginWire`: where its units
 * come from — ADR-0035 phase B). A gateway that predates the field refuses
 * the whole mutation at validation (`LineItemInput` has no `origin`), so the
 * lines are sent again without it, once per page load — see gateway-features.
 */
export async function addItem(
  cartId: string,
  lineItems: unknown[],
  options?: CartQueryOptions,
): Promise<any> {
  const attributed = lineItems.some((li) => !!(li as { origin?: unknown } | null)?.origin)
  const json = attributed
    ? await withGatewayFeature('line_origin', (supported) =>
        executeCartGraphQL(
          ADD_ITEM_MUTATION,
          { cartId, lineItems: supported ? lineItems : lineItems.map(withoutOrigin) },
          options,
        ),
      )
    : await executeCartGraphQL(ADD_ITEM_MUTATION, { cartId, lineItems }, options)
  return json?.data?.Cart?.AddItem
}

/** A line item without its `origin` — the legacy `LineItemInput`. */
function withoutOrigin(lineItem: unknown): unknown {
  if (!lineItem || typeof lineItem !== 'object') return lineItem
  const { origin: _origin, ...rest } = lineItem as { origin?: unknown }
  return rest
}

export async function deleteItem(
  cartId: string,
  cartItemId: string,
  options?: CartQueryOptions,
): Promise<any> {
  const json = await executeCartGraphQL(DELETE_ITEM_MUTATION, { cartId, cartItemId }, options)
  return json?.data?.Cart?.DeleteItem
}

/**
 * `UpdateItem`. `extra.origin` is where the units a quantity INCREASE adds
 * come from (ADR-0035 phase B); the server credits the new units to it. Sent
 * only with it; a gateway that predates the argument gets the legacy
 * mutation instead, once per page load — see gateway-features.
 */
export async function updateItem(
  cartId: string,
  cartItemId: string,
  shippingId?: string | null,
  qty?: number | null,
  options?: CartQueryOptions,
  extra: { origin?: LineOriginWire } = {},
): Promise<any> {
  const variables = { cartId, cartItemId, shippingId: shippingId || null, qty: qty != null ? qty : null }
  const origin = extra.origin
  const json = origin
    ? await withGatewayFeature('line_origin', (supported) =>
        executeCartGraphQL(
          supported ? UPDATE_ITEM_WITH_ORIGIN_MUTATION : UPDATE_ITEM_MUTATION,
          supported ? { ...variables, origin } : variables,
          options,
        ),
      )
    : await executeCartGraphQL(UPDATE_ITEM_MUTATION, variables, options)
  return json?.data?.Cart?.UpdateItem
}

/**
 * `GetCart`. With `extra.discountCode` the answer also says which discount
 * code the cart carries (`discount_code`, null when none, and null too for a
 * campaign's code) and whose it is (`discount_source`: `CAMPAIGN` for a
 * campaign's code) — asked only for a cart with a code in play, so a page
 * without discounts sends exactly the query it always did; a gateway that
 * predates a field gets the query without it, once per page load — see
 * gateway-features. With `extra.promotions` (a cart whose brand has live
 * promotions, ADR-0044) it also asks which promotions the cart got, which it
 * is close to and which one each line's discount comes from — or not, for a
 * gateway that predates them (`cart_promotions`). With
 * `extra.shippingDiscounts` (a code or a promotion in play) it also asks what
 * takes the shipping off (`shipping_discounts`, ADR-0045) and each hint's
 * `kind` — or not, for a gateway without them (`cart_shipping_discounts`) —
 * and, with them, the codes on the cart one by one (`applied_codes`), or not,
 * for a gateway without them (`cart_applied_codes`).
 */
export async function getCart(
  cartId: string,
  options?: CartQueryOptions,
  extra: { discountCode?: boolean; promotions?: boolean; shippingDiscounts?: boolean } = {},
): Promise<any> {
  const read = (promotions: boolean, shippingDiscounts: boolean, appliedCodes: boolean) =>
    extra.discountCode
      ? withGatewayFeature('cart_discount_source', (discountSource) =>
          discountSource
            ? executeCartGraphQL(
                cartQueryWith({ discountCode: true, discountSource: true, promotions, shippingDiscounts, appliedCodes }),
                { cartId },
                options,
              )
            : withGatewayFeature('cart_discount_code', (discountCode) =>
                executeCartGraphQL(cartQueryWith({ discountCode, promotions, shippingDiscounts, appliedCodes: false }), { cartId }, options),
              ),
        )
      : executeCartGraphQL(cartQueryWith({ promotions, shippingDiscounts, appliedCodes }), { cartId }, options)
  const withPromotions = (shippingDiscounts: boolean, appliedCodes: boolean) =>
    extra.promotions
      ? withGatewayFeature('cart_promotions', (promotions) => read(promotions, shippingDiscounts, appliedCodes))
      : read(false, shippingDiscounts, appliedCodes)
  // The codes one by one are asked with what takes the shipping off (a code's free shipping is part of what it saves).
  const withShipping = (shippingDiscounts: boolean) =>
    shippingDiscounts
      ? withGatewayFeature('cart_applied_codes', (appliedCodes) => withPromotions(true, appliedCodes))
      : withPromotions(false, false)
  const json = extra.shippingDiscounts
    ? await withGatewayFeature('cart_shipping_discounts', withShipping)
    : await withPromotions(false, false)
  return json?.data?.Cart?.GetCart
}

// ── Discount code: one per backend cart ─────────────────────────────────────

/**
 * `Discounts.ApplyDiscount`: puts a discount code on a cart. The same code
 * again is taken again; another one is refused. With `gifts` — the products
 * the code gives away, for the client to put in the cart (gateway-features
 * `discount_gifts`) — or without them, for a gateway that predates the field.
 */
const applyDiscountMutation = (withGifts: boolean) => `
mutation ApplyDiscount($cartId: String!, $code: String!) {
  Discounts {
    ApplyDiscount(cart_id: $cartId, code: $code) {
      executed
      message${
        withGifts
          ? `
      gifts {
        product_id
        variant_id
        quantity
      }`
          : ''
      }
    }
  }
}
`
export const APPLY_DISCOUNT_MUTATION = applyDiscountMutation(true)
/** The same mutation for a gateway that predates `gifts`. */
export const APPLY_DISCOUNT_MUTATION_LEGACY = applyDiscountMutation(false)

/** `Discounts.DeleteAppliedDiscount`: takes a discount code off a cart. */
export const DELETE_APPLIED_DISCOUNT_MUTATION = `
mutation DeleteAppliedDiscount($cartId: String!, $code: String!) {
  Discounts {
    DeleteAppliedDiscount(cart_id: $cartId, code: $code) {
      executed
      message
    }
  }
}
`

/**
 * `Discounts.DeleteAppliedDiscount` by `ref`: takes ONE code off a cart that
 * carries several (its row, its gift lines, its free shipping) and keeps the
 * rest; `executed: false` when the ref is not on the cart. Only sent for a
 * ref a cart answer named (`applied_codes`), so only to a gateway that has it.
 */
export const DELETE_APPLIED_CODE_MUTATION = `
mutation DeleteAppliedCode($cartId: String!, $ref: String!) {
  Discounts {
    DeleteAppliedDiscount(cart_id: $cartId, ref: $ref) {
      executed
      message
    }
  }
}
`

/**
 * `Discounts.ApplyDiscount` by campaign: puts on the cart the code a
 * campaign gives the cart's brand (set in Vio's dashboard). The page never
 * sees the code: Commerce looks it up from the campaign, checks the campaign
 * is running with that brand on the cart's channel, and answers as for a
 * code (a campaign that gives none answers `COUPON_NOT_FOUND`). The same
 * campaign again is taken again. With the gifts the code brings.
 */
export const APPLY_CAMPAIGN_DISCOUNT_MUTATION = `
mutation ApplyCampaignDiscount($cartId: String!, $campaignId: Int!) {
  Discounts {
    ApplyDiscount(cart_id: $cartId, campaign_id: $campaignId) {
      executed
      message
      gifts {
        product_id
        variant_id
        quantity
      }
    }
  }
}
`

/**
 * `Discounts.DeleteAppliedDiscount` without a code: takes off the cart
 * whatever code it carries — how a campaign's code comes off, since the page
 * never knows its text.
 */
export const DELETE_CART_DISCOUNT_MUTATION = `
mutation DeleteCartDiscount($cartId: String!) {
  Discounts {
    DeleteAppliedDiscount(cart_id: $cartId) {
      executed
      message
    }
  }
}
`

/**
 * What Commerce answers to a discount mutation: whether it did it, and its
 * own word about it — on a refusal a stable one (`COUPON_EXPIRED`…, see
 * cart/discount-code.ts). `gifts` (ApplyDiscount): the products the code
 * gives away — the client puts one unit of each in the cart; null or empty
 * when there are none. Everything else the answer carries is kept as it
 * came, so a field added to the selection later reaches the caller.
 */
export interface DiscountAnswer {
  executed: boolean
  message: string
  gifts?: Array<{ product_id: number; variant_id?: number | null; quantity?: number | null }> | null
  [field: string]: unknown
}

function discountAnswerOf(answer: unknown): DiscountAnswer {
  const a = answer && typeof answer === 'object' ? (answer as Record<string, unknown>) : {}
  return { ...a, executed: a.executed === true, message: typeof a.message === 'string' ? a.message : '' }
}

/**
 * Put `code` on the backend cart. Commerce asks the brand's shop about the
 * code, so the answer can take a few seconds. Resolves with it —
 * `executed: false` when the code was refused (unknown, expired, another
 * code already on the cart…); rejects only when the call itself failed.
 */
export async function applyDiscount(
  cartId: string,
  code: string,
  options?: CartQueryOptions,
): Promise<DiscountAnswer> {
  // A gateway without `gifts` refuses the whole mutation at validation —
  // nothing ran — so it is sent again without them, once per page load. An
  // ApplyDiscount that ran is never repeated here.
  const json = await withGatewayFeature('discount_gifts', (supported) =>
    executeCartGraphQL(supported ? APPLY_DISCOUNT_MUTATION : APPLY_DISCOUNT_MUTATION_LEGACY, { cartId, code }, options),
  )
  return discountAnswerOf(json?.data?.Discounts?.ApplyDiscount)
}

/** Take `code` off the backend cart. Same answer shape as `applyDiscount`. */
export async function deleteAppliedDiscount(
  cartId: string,
  code: string,
  options?: CartQueryOptions,
): Promise<DiscountAnswer> {
  const json = await executeCartGraphQL(DELETE_APPLIED_DISCOUNT_MUTATION, { cartId, code }, options)
  return discountAnswerOf(json?.data?.Discounts?.DeleteAppliedDiscount)
}

/** Take the one code `ref` off the backend cart (`DELETE_APPLIED_CODE_MUTATION`). Same answer shape as `applyDiscount`. */
export async function deleteAppliedCode(cartId: string, ref: string, options?: CartQueryOptions): Promise<DiscountAnswer> {
  const json = await executeCartGraphQL(DELETE_APPLIED_CODE_MUTATION, { cartId, ref }, options)
  return discountAnswerOf(json?.data?.Discounts?.DeleteAppliedDiscount)
}

/**
 * Put on the backend cart the code campaign `campaignId` gives the cart's
 * brand (`APPLY_CAMPAIGN_DISCOUNT_MUTATION`). Resolves with Commerce's
 * answer, as `applyDiscount`; `null` when the gateway does not take a
 * campaign — it refused the argument at validation, nothing ran — and from
 * then on, for this page load, `null` without asking (gateway-features
 * `discount_campaign`): the cart goes on without the campaign's code.
 * Rejects only when the call itself failed.
 */
export async function applyCampaignDiscount(
  cartId: string,
  campaignId: number,
  options?: CartQueryOptions,
): Promise<DiscountAnswer | null> {
  const json = await withGatewayFeature('discount_campaign', async (supported) =>
    supported ? executeCartGraphQL(APPLY_CAMPAIGN_DISCOUNT_MUTATION, { cartId, campaignId }, options) : null,
  )
  return json === null ? null : discountAnswerOf(json?.data?.Discounts?.ApplyDiscount)
}

/**
 * Take off the backend cart whatever code it carries (a campaign's, whose
 * text the page never knows). Same answer shape as `applyDiscount`. Rejects
 * when the call failed — a gateway that predates it refuses it at
 * validation (it asks for the code): the code then stays on the cart.
 */
export async function deleteCartDiscount(cartId: string, options?: CartQueryOptions): Promise<DiscountAnswer> {
  const json = await executeCartGraphQL(DELETE_CART_DISCOUNT_MUTATION, { cartId }, options)
  return discountAnswerOf(json?.data?.Discounts?.DeleteAppliedDiscount)
}

export async function getLineItemsBySupplier(
  cartId: string,
  options?: CartQueryOptions,
): Promise<any> {
  const json = await executeCartGraphQL(GET_LINE_ITEMS_BY_SUPPLIER_QUERY, { cartId }, options)
  return json?.data?.Cart?.GetLineItemsBySupplier
}

export async function updateShippingsBySupplier(
  cartId: string,
  data: unknown[],
  options?: CartQueryOptions,
): Promise<any> {
  const json = await executeCartGraphQL(
    UPDATE_SHIPPINGS_BY_SUPPLIER_MUTATION,
    { cartId, data },
    options,
  )
  return json?.data?.Cart?.UpdateShippingsBySupplier
}

/**
 * `CreateCheckout`. With `extra.attribution` (`CheckoutAttributionWire`:
 * the surface, the page's campaign, the page and the entry — ADR-0035 phase
 * B) the checkout is born attributed; a gateway that predates the argument
 * gets the legacy mutation, once per page load — see gateway-features.
 */
export async function createCheckout(
  cartId: string,
  options?: CartQueryOptions,
  extra: { attribution?: CheckoutAttributionWire } = {},
): Promise<any> {
  const attribution = extra.attribution
  const json = attribution
    ? await withGatewayFeature('checkout_attribution', (supported) =>
        executeCartGraphQL(
          supported ? CREATE_CHECKOUT_WITH_ATTRIBUTION_MUTATION : CREATE_CHECKOUT_MUTATION,
          supported ? { cartId, attribution } : { cartId },
          options,
        ),
      )
    : await executeCartGraphQL(CREATE_CHECKOUT_MUTATION, { cartId }, options)
  return json?.data?.Checkout?.CreateCheckout
}

/**
 * `UpdateCheckout`. `variables.attribution` (`CheckoutAttributionWire`) is
 * merged key by key over what the checkout has; a gateway that predates the
 * argument gets the legacy mutation without it, once per page load.
 */
export async function updateCheckout(
  variables: Record<string, unknown>,
  options?: CartQueryOptions,
): Promise<any> {
  const { attribution, ...legacy } = variables
  const json = attribution
    ? await withGatewayFeature('checkout_attribution', (supported) =>
        executeCartGraphQL(
          supported ? UPDATE_CHECKOUT_WITH_ATTRIBUTION_MUTATION : UPDATE_CHECKOUT_MUTATION,
          supported ? variables : legacy,
          options,
        ),
      )
    : await executeCartGraphQL(UPDATE_CHECKOUT_MUTATION, legacy, options)
  return json?.data?.Checkout?.UpdateCheckout
}

/**
 * `GetCheckout`. With `extra.discounts` (the default: a checkout a discount may
 * be on — a code, a promotion, a shipping discount) also the brand's
 * promotions it carries (ADR-0044) and what took its shipping off (ADR-0045)
 * — or without them, once per page load, for a gateway that predates them
 * (`checkout_promotions`, `checkout_shipping_discounts`). Without it, the
 * checkout as it always was: a brand without discounts never sends a field
 * an old gateway would refuse.
 */
export async function getCheckout(
  checkoutId: string,
  options?: CartQueryOptions,
  extra: { discounts?: boolean } = { discounts: true },
): Promise<any> {
  const json = extra.discounts
    ? await withGatewayFeature('checkout_shipping_discounts', (shipping) =>
        withGatewayFeature('checkout_promotions', (promotions) =>
          executeCartGraphQL(getCheckoutQuery(promotions, shipping && promotions), { checkoutId }, options),
        ),
      )
    : await executeCartGraphQL(GET_CHECKOUT_QUERY, { checkoutId }, options)
  return json?.data?.Checkout?.GetCheckout
}

// ── buyer_ref: a selection the gateway may not know yet ─────────────────────

/**
 * shopcart's buyer reference (`buyer_ref`, the keyed hash of the buyer's
 * email — analytics `buyer_id`, see core/buyer-ref.ts) is new on the gateway
 * (2026-10-19) and selected on three answers: the order number query, the
 * Apple Pay confirmation and the Klarna native confirmation. A gateway that
 * does not have the field yet refuses the WHOLE operation at validation —
 * before anything runs — so each of them is sent again without the field,
 * once, and the answer remembered for the page load (gateway-features, the
 * same mechanism the cart's `origin` and the checkout's `attribution` use).
 * A confirmation that DID run and failed is never repeated: that would
 * charge twice.
 */
export const BUYER_REF_FIELD = 'buyer_ref'

/** Whether this page load still expects the gateway to know `buyer_ref` (false once it refused the selection). */
export function gatewayHasBuyerRef(): boolean {
  return gatewayHas('buyer_ref')
}

/** Forget what this page load learned about `buyer_ref` (tests). */
export function resetBuyerRefSupport(): void {
  resetGatewayFeatures('buyer_ref')
}

export type { GraphQLErrorInfo }

/**
 * True when `err` is the gateway refusing a selection it does not know
 * (`Cannot query field "buyer_ref" on type …`): a validation error, with no
 * `data` because nothing ran — safe to send again without the field, a
 * mutation included. Anything that ran (data present) or any other message
 * is not. (`isUnknownTokenError` of gateway-features, by field name.)
 */
export function isUnknownFieldError(err: unknown, field: string): boolean {
  return isUnknownTokenError(err, field)
}

/**
 * Runs `request(true)` (the selection with `buyer_ref`); when the gateway does
 * not know the field, `request(false)` (without it) — and from then on, for
 * this page load, straight to the latter.
 */
export function withBuyerRef<T>(request: (withBuyerRef: boolean) => Promise<T>): Promise<T> {
  return withGatewayFeature('buyer_ref', request)
}

/**
 * Only the Vio order number of a checkout (#4497) and its buyer reference.
 * Apart from GET_CHECKOUT_QUERY on purpose: `order_id` is new (2026-10-08),
 * `buyer_ref` newer (2026-10-19), and an API that does not have them yet
 * fails the WHOLE query — here that costs a line on the receipt, there it
 * would cost the payment check.
 */
const orderNumberQuery = (withRef: boolean) => `
query GetCheckoutOrderNumber($checkoutId: String!) {
  Checkout {
    GetCheckout(checkout_id: $checkoutId) {
      id
      order_id${withRef ? `\n      ${BUYER_REF_FIELD}` : ''}
    }
  }
}
`
export const GET_CHECKOUT_ORDER_NUMBER_QUERY = orderNumberQuery(true)
/** The same selection for a gateway that predates `buyer_ref`. */
export const GET_CHECKOUT_ORDER_NUMBER_QUERY_LEGACY = orderNumberQuery(false)

/** What a checkout says of itself after paying: its Vio order number, once the order exists, and its buyer reference. */
export interface CheckoutReference {
  orderNumber: number | null
  buyerRef: string | null
}

/** The order number (null while the order does not exist yet) and the buyer reference (null when the API does not say it). */
export async function getCheckoutReference(
  checkoutId: string,
  options?: CartQueryOptions,
): Promise<CheckoutReference> {
  const json = await withBuyerRef((withRef) =>
    executeCartGraphQL(
      withRef ? GET_CHECKOUT_ORDER_NUMBER_QUERY : GET_CHECKOUT_ORDER_NUMBER_QUERY_LEGACY,
      { checkoutId },
      options,
    ),
  )
  const checkout = (json?.data as any)?.Checkout?.GetCheckout
  const n = Number(checkout?.order_id)
  return {
    orderNumber: Number.isInteger(n) && n > 0 ? n : null,
    buyerRef: normalizeBuyerRef(checkout?.[BUYER_REF_FIELD]) ?? null,
  }
}

/** The Vio order number, or null while the order does not exist yet. */
export async function getCheckoutOrderNumber(
  checkoutId: string,
  options?: CartQueryOptions,
): Promise<number | null> {
  return (await getCheckoutReference(checkoutId, options)).orderNumber
}

export async function getAvailablePaymentMethods(options?: CartQueryOptions): Promise<any> {
  const json = await executeCartGraphQL(GET_AVAILABLE_PAYMENT_METHODS_QUERY, {}, options)
  return json?.data?.Payment?.GetAvailablePaymentMethods
}

export const CREATE_PAYMENT_STRIPE_MUTATION = `
mutation CreatePaymentStripe($checkoutId: String!, $successUrl: String!, $paymentMethod: String!, $email: String!) {
  Payment {
    CreatePaymentStripe(checkout_id: $checkoutId, success_url: $successUrl, payment_method: $paymentMethod, email: $email) {
      order_id
      checkout_url
    }
  }
}
`

export async function createPaymentStripe(
  variables: Record<string, unknown>,
  options?: CartQueryOptions,
): Promise<any> {
  const json = await executeCartGraphQL(CREATE_PAYMENT_STRIPE_MUTATION, variables, options)
  return json?.data?.Payment?.CreatePaymentStripe
}

export const CREATE_PAYMENT_APPLE_PAY_MUTATION = `
mutation CreatePaymentApplePay($checkoutId: String!) {
  Payment {
    CreatePaymentApplePay(checkout_id: $checkoutId) {
      gateway
      gateway_merchant_id
    }
  }
}
`

/** Register the Apple Pay payment on the backend checkout. Returns the gateway
 * info (gateway + gateway_merchant_id) the sheet/session should use. */
export async function createPaymentApplePay(
  variables: Record<string, unknown>,
  options?: CartQueryOptions,
): Promise<any> {
  const json = await executeCartGraphQL(CREATE_PAYMENT_APPLE_PAY_MUTATION, variables, options)
  return json?.data?.Payment?.CreatePaymentApplePay
}

const confirmApplePayMutation = (withRef: boolean) => `
mutation ConfirmPaymentApplePay($checkoutId: String!, $applePayToken: String!, $email: String, $shippingAddress: ApplePayAddressInput) {
  Payment {
    ConfirmPaymentApplePay(checkout_id: $checkoutId, apple_pay_token: $applePayToken, email: $email, shipping_address: $shippingAddress) {
      order_id
      status${withRef ? `\n      ${BUYER_REF_FIELD}` : ''}
    }
  }
}
`
export const CONFIRM_PAYMENT_APPLE_PAY_MUTATION = confirmApplePayMutation(true)
/** The same selection for a gateway that predates `buyer_ref`. */
export const CONFIRM_PAYMENT_APPLE_PAY_MUTATION_LEGACY = confirmApplePayMutation(false)

/** Confirm (charge) the Apple Pay payment server-side. Called from the sheet's
 * authorize callback BEFORE completing it — the backend does the actual charge.
 * Sent again without `buyer_ref` only when the gateway refused the selection
 * (nothing ran); a confirmation that ran and failed is never repeated. */
export async function confirmPaymentApplePay(
  variables: Record<string, unknown>,
  options?: CartQueryOptions,
): Promise<any> {
  const json = await withBuyerRef((withRef) =>
    executeCartGraphQL(
      withRef ? CONFIRM_PAYMENT_APPLE_PAY_MUTATION : CONFIRM_PAYMENT_APPLE_PAY_MUTATION_LEGACY,
      variables,
      options,
    ),
  )
  return json?.data?.Payment?.ConfirmPaymentApplePay
}

export {
  CREATE_PAYMENT_VIPPS_MUTATION,
  GET_VIPPS_STATUS_QUERY,
  createPaymentVipps,
  getVippsStatus,
} from '../checkout/payments/vipps.js'

