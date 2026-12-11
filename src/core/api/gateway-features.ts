/**
 * What the commerce gateway may not know yet.
 *
 * The SDK ships ahead of the gateway more than once a quarter: a selection
 * (`buyer_ref`, 2026-10-19), an argument (`origin` on the cart lines,
 * `attribution` on the checkout — ADR-0035 phase B). A gateway that does not
 * have the field refuses the WHOLE operation at validation — before anything
 * runs, with no `data` — so each such operation is sent again without the
 * field, once, and the answer remembered for the page load. An operation that
 * DID run and failed is never repeated: for a mutation that would be a second
 * charge, a second line in the cart.
 *
 * One mechanism for all of them, so the next field costs a token here and a
 * call to `withGatewayFeature`, not a new copy of the retry.
 */

export type GatewayFeature =
  | 'buyer_ref'
  | 'line_origin'
  | 'checkout_attribution'
  | 'cart_discount_code'
  | 'cart_discount_source'
  | 'discount_gifts'
  | 'discount_campaign'
  | 'image_sizes'
  | 'cart_promotions'
  | 'checkout_promotions'
  | 'cart_shipping_discounts'
  | 'cart_applied_codes'
  | 'checkout_shipping_discounts'
  | 'product_lowest_price'
  | 'product_reviews_specs'

/**
 * What the gateway's validation error names when it does not know the
 * feature: the field or argument first, then the input types the SDK
 * declares for it (a variable of an unknown type fails on the TYPE's name).
 * The type names are the ones `vio-live/graphql#30` (`schema.gql`) defines —
 * `gateway-schema.contract.test.ts` checks them against that schema; a rename
 * there makes the SDK fall back to the legacy shape — and say so in the
 * console — until it is updated here.
 */
const FEATURE_TOKENS: Readonly<Record<GatewayFeature, readonly string[]>> = {
  buyer_ref: ['buyer_ref'],
  line_origin: ['origin', 'CartLineOriginInput'],
  checkout_attribution: ['attribution', 'CheckoutAttributionInput', 'CheckoutAttributionEntryInput'],
  // `discount_code` on the CART read model (GetCart); the checkout has had one of its own for long.
  cart_discount_code: ['discount_code'],
  // `discount_source` on the CART read model: `CAMPAIGN` for a campaign's code, whose text is not sent.
  cart_discount_source: ['discount_source'],
  // `gifts` on the answer of ApplyDiscount: the products a code gives away.
  discount_gifts: ['gifts'],
  // `campaign_id` on ApplyDiscount: the campaign's code, applied by campaign (Commerce looks the code up).
  discount_campaign: ['campaign_id'],
  // `sizes` on a product image (`Image.sizes`, 2026-11-30): its WebP size variants.
  image_sizes: ['sizes'],
  // The brand's automatic promotions on the CART read model (GetCart, ADR-0044): `promotions`, `promotion_hints`
  // and `price.promotion_id` on its lines. Fields only: their output types are named in other refusals too
  // («Cannot query field "kind" on type "PromotionHintDTO"») and would take this feature down for another's field.
  cart_promotions: ['promotions', 'promotion_hints', 'promotion_id'],
  // The same on the CHECKOUT (GetCheckout, the receipt): `promotions`, `totals.promotion_discounts`, `price.promotion_id`.
  checkout_promotions: ['promotions', 'promotion_discounts', 'promotion_id'],
  // What takes the shipping off, on the CART (ADR-0045): `shipping_discounts`, and `kind` on the promotion hints.
  cart_shipping_discounts: ['shipping_discounts', 'kind'],
  // The codes on the CART one by one (`applied_codes`), each removable by its `ref`: the field, then the names
  // of its own fields that no other field of GetCart has (`source`, `code` and `amount` are shipping_discounts' too).
  cart_applied_codes: ['applied_codes', 'ref', 'campaign_id', 'gift_product_ids', 'free_shipping'],
  // The same on the CHECKOUT: `shipping_discounts` and `totals.shipping_discount`.
  checkout_shipping_discounts: ['shipping_discounts', 'shipping_discount'],
  // A product's lowest price of the last 30 days (`Product.lowest_price`, ADR-0046).
  product_lowest_price: ['lowest_price'],
  // A product's reviews and specs from its shop (core/product-facts.ts): `review_rating`, `review_count`,
  // `specs` and the fields asked of it — a gateway whose `specs` has other fields names the one it lacks.
  product_reviews_specs: ['review_rating', 'review_count', 'specs', 'fit', 'material', 'size_insight'],
}

/** The names a feature goes by on the gateway: its field or argument, then its input types (tests). */
export function featureTokens(feature: GatewayFeature): readonly string[] {
  return FEATURE_TOKENS[feature]
}

/**
 * What a gateway says of a field, argument or type it does not have — or has
 * in another shape: a selection on what has none (`Field "specs" must not
 * have a selection since type "JSON" has no subfields`), none on what needs
 * one. Validation too, nothing ran.
 */
const UNKNOWN_PATTERN =
  /cannot query field|unknown field|unknown argument|unknown type|is not defined by type|not defined by type|field "[^"]+" is not defined|must not have a selection|must have a selection of subfields/i

const refused = new Set<GatewayFeature>()
const warned = new Set<GatewayFeature>()

/** Whether this page load still expects the gateway to know `feature` (false once it refused it). */
export function gatewayHas(feature: GatewayFeature): boolean {
  return !refused.has(feature)
}

/** Forget what this page load learned (tests). One feature, or all of them. */
export function resetGatewayFeatures(feature?: GatewayFeature): void {
  if (feature) {
    refused.delete(feature)
    warned.delete(feature)
    return
  }
  refused.clear()
  warned.clear()
}

/**
 * What `executeCartGraphQL` attaches to the error it throws: whether the
 * envelope carried data, and its errors — their `path` included, since an
 * error WITH a path is one a resolver raised (something ran), even when the
 * envelope's `data` is null (a non-null root that failed).
 */
export interface GraphQLErrorInfo {
  hasData: boolean
  errors: Array<{ message?: string; path?: unknown }>
}

/** The messages an error carries: its own and the envelope's, when it has one. */
function messagesOf(err: unknown): string[] {
  if (!err || typeof err !== 'object') return []
  const { message, graphql } = err as { message?: unknown; graphql?: Partial<GraphQLErrorInfo> }
  return [message, ...(graphql?.errors ?? []).map((e) => e?.message)].filter(
    (m): m is string => typeof m === 'string',
  )
}

/**
 * True when the operation ran: the envelope carried data, or an error names
 * a `path` — Apollo answers `data: null` plus errors with a path when a
 * resolver failed, and that is a failure of something that executed, never a
 * refused selection. A validation error has `locations`, never a `path`.
 */
function ranSomething(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const graphql = (err as { graphql?: Partial<GraphQLErrorInfo> }).graphql
  if (graphql?.hasData === true) return true
  return (graphql?.errors ?? []).some((e) => Array.isArray(e?.path) && e.path.length > 0)
}

/**
 * True when `err` is the gateway refusing something it does not know, named
 * `token` (`Cannot query field "buyer_ref" on type …`, `Unknown argument
 * "origin" on field …`, `Unknown type "CartLineOriginInput"`, `Field "origin" is
 * not defined by type "LineItemInput"`): a validation error, with no `data`
 * and no `path` because nothing ran — safe to send again without it, a
 * mutation included. Anything that ran (data present, or an error with a
 * path) or any other message is not.
 */
export function isUnknownTokenError(err: unknown, token: string): boolean {
  if (ranSomething(err)) return false
  return messagesOf(err).some((m) => m.includes(`"${token}"`) && UNKNOWN_PATTERN.test(m))
}

/** `isUnknownTokenError` for any of the names a feature goes by. */
export function isUnknownFeatureError(err: unknown, feature: GatewayFeature): boolean {
  return FEATURE_TOKENS[feature].some((token) => isUnknownTokenError(err, token))
}

/**
 * Runs `request(true)` (the operation with the feature); when the gateway
 * does not know it, `request(false)` (without it) — and from then on, for
 * this page load, straight to the latter. Said once in the console: a
 * gateway behind the SDK is worth knowing about, and so is a renamed type.
 */
export async function withGatewayFeature<T>(
  feature: GatewayFeature,
  request: (supported: boolean) => Promise<T>,
): Promise<T> {
  if (!gatewayHas(feature)) return request(false)
  try {
    return await request(true)
  } catch (err) {
    if (!isUnknownFeatureError(err, feature)) throw err
    refused.add(feature)
    if (!warned.has(feature) && typeof console !== 'undefined') {
      warned.add(feature)
      console.warn(
        `[Vio] the commerce gateway does not know "${FEATURE_TOKENS[feature][0]}" (${feature}) yet — sent without it on this page load:`,
        messagesOf(err)[0] ?? '',
      )
    }
    return request(false)
  }
}
