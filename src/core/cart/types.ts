/**
 * Cart types — multi-sponsor line items.
 *
 * Mirrors the iOS SDK's `SponsorCart` + `CartLineItem` structure so the
 * mental model stays consistent across platforms.
 */

import type { ProductImageSizes } from '../types.js'

/**
 * Where a unit in the cart came from (ADR-0027 / ADR-0034 / ADR-0035): the
 * campaign the place showed when it was added, the place (`slot`), the kind
 * of element it was added from, and the content (article: its id, URL and
 * title). What `Vio.attribution(slot)` answers, minus the sponsor, plus the
 * element's kind. The purchase is split per campaign from these, and since
 * 0.26 Commerce receives them with every add (`origin` on the line, ADR-0035
 * phase B) so the order knows where each unit was sold from.
 */
export interface CartOrigin {
  campaignId?: number
  slot?: string
  contentId?: string
  /**
   * The kind of component the units were added from, as Commerce and the
   * collector name it: `card` | `carousel` | `detail` for the SDK's elements
   * (`componentKindOf()` — from the element's `componentTemplateId`, else
   * the kind word in the slot id).
   */
  componentKind?: string
  /** The page the units were added from (`content_url`, ≤ 2 048), kept so a later +1 from the cart credits the same page. */
  contentUrl?: string
  /** Its title (`content_title`, ≤ 255). */
  contentTitle?: string
  /**
   * The layout of `<vio-product-detail>` the units were added from (0.34):
   * its `id`, `revision`, and the experiment / variant it belongs to — set by
   * the detail from the layout it showed at that moment, only for a
   * non-default layout. Kept with the line (localStorage) and never rewritten
   * by a later configuration; reported per unit on the events with items
   * (`layout_id`, `layout_revision`, `experiment_id`, `experiment_variant_id`).
   * Never sent to Commerce. `variantId` here is the EXPERIMENT variant, not the
   * product variant (`CartLineItem.variantId`).
   */
  layoutId?: string
  layoutRevision?: string
  experimentId?: string
  variantId?: string
}

/** One origin of a line and how many of its units came from it. */
export interface CartLineOrigin extends CartOrigin {
  quantity: number
}

export interface CartLineItem {
  /** Unique local id for this line item (used for update/remove). */
  id: string
  /** Backend cart item id (set once the server-side cart is synced). */
  cartItemId?: string
  /** Vio Commerce product id. */
  productId: number
  /** Sponsor (merchant) id this line item belongs to. */
  sponsorId: number
  /** Optional variant id. */
  variantId?: number
  /** Display brand (e.g. "COS"). */
  brand: string
  /** Display product name. */
  name: string
  /**
   * Numeric unit price (inclusive of taxes when available) — the LIST price:
   * it does not change with a discount code.
   */
  unitPrice: number
  /**
   * What the cart's discount code takes off this LINE — all its units — in
   * major units, taxes included (Commerce's `price.discount`). Absent without
   * one. What the line costs is `unitPrice × quantity − discount`
   * (`lineNetTotal`, cart/discount.ts); a line whose discount is its whole
   * price is a gift.
   */
  discount?: number
  /**
   * The brand's promotion that `discount` comes from (Commerce's
   * `price.promotion_id`), when it comes from one and not from a discount
   * code — per line the larger of the two wins. Absent otherwise.
   */
  promotionId?: string
  /**
   * What one unit cost before the shop's own price cut — its «før-pris»
   * (Commerce's `compare_at_incl_taxes`, else `compare_at`), in major units.
   * Kept only while it is above `unitPrice`; absent otherwise. Struck through
   * over the line's price (cart/savings.ts). It never changes what is
   * charged: `unitPrice` is the cut price already.
   */
  compareAtPrice?: number
  /**
   * The product's lowest price of the last 30 days, one unit (ADR-0046:
   * `Product.lowest_price`), when the brand keeps one and the line was added
   * from a product that said it. A brand that shows it strikes it through in
   * the cart in place of the «før-pris» (`lineWithLowestPrice`).
   */
  lowestPrice?: number
  /** Currency code (e.g. "NOK"). */
  currency: string
  /** Display image URL. */
  imageUrl: string
  /**
   * The size variants of that image (`ProductImage.sizes`), when the line was
   * added from a product that had them: the cart and the checkout paint their
   * thumbnail from the small one (`imageSources`). `imageUrl` is unchanged —
   * it is what the payment providers get.
   */
  imageSizes?: ProductImageSizes
  /** Quantity. */
  quantity: number
  /**
   * Where the units came from, most recent last; their quantities add up to
   * `quantity`. Absent on carts persisted before origins existed — read them
   * through `lineOrigins()`, which fills the gap with an empty origin.
   */
  origins?: CartLineOrigin[]
  /** Selected shipping for this line (backend cart). */
  shipping?: unknown
  /** Shipping options offered by the backend for this line. */
  availableShippings?: unknown[]
}

/**
 * A gift the cart's discount code brings (`ApplyDiscount` → `gifts`): one unit
 * of that product — and variant, when the code names one — free. The SDK
 * puts it in the cart when the cart has something to pay for.
 */
export interface CartGift {
  productId: number
  variantId?: number
  /** The SDK put it in this cart: it is not put in twice, and it goes out again with the code or when nothing else is left. */
  added?: boolean
  /** Not to be put in this cart (again): the shopper took it out, or it could not be added. */
  declined?: boolean
}

export interface SponsorCartState {
  sponsorId: number
  sponsorName?: string
  items: CartLineItem[]
  currency: string
  /** Backend (Vio Commerce) cart id, once created. */
  cartId?: string
  /**
   * The commerce channel the backend cart was created on (the sponsor's
   * block for the campaign the first line came from). Every later cart and
   * checkout call for this cart uses THAT channel's key; when the bootstrap
   * no longer lists it, the cart is created again on the current channel with
   * its lines. Absent on carts created before 0.33 (they keep the sponsor's
   * first block, as then, and learn it on the next call).
   */
  channelId?: string
  shippingCountry?: string
  subtotal?: number
  shipping?: number
  availableShippingCountries?: string[]
  /**
   * The discount code on the backend cart — Commerce takes one per cart
   * (`Vio.applyDiscountCode`, or the page's `discountCode`). Set once
   * Commerce took it, gone when it is removed or the backend cart is; a new
   * backend cart is given the page's code again. Absent for a campaign's
   * code (`discountSource`), whose text the page is never told.
   */
  discountCode?: string
  /**
   * `CAMPAIGN` when the code on the backend cart is a campaign's: set in
   * Vio's dashboard for the campaign and this sponsor, put on the cart by
   * reference — Commerce looks the code up and never sends it back. The
   * «Rabatt» row then shows no code.
   */
  discountSource?: 'CAMPAIGN'
  /**
   * The campaign the code came from, when the SDK put on the cart the code
   * that campaign gives this sponsor (bootstrap `discount`): the code
   * follows that campaign — when a newer bootstrap gives the sponsor another
   * one there (a new `ref`), it comes off (with the gifts the SDK put in for
   * it) and the new one goes on; when it gives none, it comes off and the
   * cart is given the page's code as any cart without one. Absent for a code
   * the shopper typed, the page's own, or one the server cart had: those are
   * never taken off by the SDK.
   */
  discountCampaignId?: number
  /** The reference (bootstrap `discount.ref`) the campaign's code went on with: another one is another code. */
  discountRef?: string
  /** The gifts that code brings, and what became of each in this cart. Goes with the code. */
  gifts?: CartGift[]
  /**
   * A code Commerce refused for this cart for a reason that does not change
   * with what the cart holds (expired, unknown, used up, not for here): the
   * page's own code — or the campaign's, with that `ref` (`code` is then
   * `''`) — is not asked for again on this cart.
   */
  discountRefusal?: { code: string; reason: string; ref?: string }
  /**
   * The brand's automatic promotions Commerce applied to this cart (GetCart
   * `promotions`, ADR-0044): what each saves. Kept until an answer says
   * otherwise. Absent without any.
   */
  promotions?: CartPromotion[]
  /**
   * Live promotions of the brand the cart would get with a little more
   * (GetCart `promotion_hints`): at least one line qualifies, and the cart
   * lacks units (`itemsMissing`) or amount (`amountMissing`). Absent without any.
   */
  promotionHints?: CartPromotionHint[]
  /**
   * What takes the shipping off (ADR-0045): a free-shipping code
   * (`source: 'CODE'`, with the code unless it is a campaign's), the
   * brand's free-shipping promotion (`PROMOTION`, with its title) or the
   * campaign's free shipping (`CAMPAIGN`, ADR-0051: no code, title «Gratis
   * frakt»). Absent without any.
   */
  shippingDiscounts?: CartShippingDiscount[]
  /**
   * The codes on the backend cart one by one (GetCart `applied_codes`): a
   * cart can carry more than one — a campaign's set, say: a gift code and a
   * free-shipping code — and each comes off on its own, by its `ref`
   * (`CartManager.removeAppliedCode`). `[]`: none. Absent: the gateway does
   * not say (one that predates the field) — the cart's code is then only
   * `discountCode` / `discountSource`, and comes off as a whole.
   */
  appliedCodes?: CartAppliedCode[]
  /**
   * The codes the shopper took off this backend cart (`cartId`), so the SDK
   * never puts them back by itself — not on a later page load, and not when
   * it puts the campaign's set on the cart again (Commerce puts the whole
   * set on: those come straight off, by their refs, and their gifts are not
   * put in). New codes of the set still go on.
   *
   * - `refs`: taken off with a pill's × (`removeAppliedCode`), or — every
   *   one the cart listed then — with `removeDiscountCode()`;
   * - `codes` / `campaignRefs`: taken off whole from a cart that does not
   *   list its codes (a gateway that predates `applied_codes`): the code's
   *   text, or the campaign's reference (bootstrap `discount.ref`) it went
   *   on with — neither goes on that cart by itself again.
   *
   * Forgotten when the cart is emptied or gets another backend cart.
   */
  removedCodes?: { cartId: string; refs: string[]; codes?: string[]; campaignRefs?: string[] }
}

/** One code on a cart (`applied_codes[]` of GetCart). */
export interface CartAppliedCode {
  /** Its row on the cart: what `DeleteAppliedDiscount(ref)` takes off, and only it. */
  ref: string
  /** Whose it is: `CODE` (typed, or the page's own) or `CAMPAIGN`. */
  source: string
  /** Its text, when the shopper may see it; absent otherwise. */
  code?: string
  /** The campaign it came from, when it came from one. */
  campaignId?: number
  /** What it takes off the goods, major units — a gift's value included. */
  amount: number
  /** The products it gives away (one unit each). */
  giftProductIds: number[]
  /** Its free shipping is the cart's `shippingDiscounts` entry with `source: 'CODE'` (whose amount is what it takes off). */
  freeShipping: boolean
}

/** A discount on a cart's shipping (`shipping_discounts[]`). */
export interface CartShippingDiscount {
  source: 'CODE' | 'PROMOTION' | 'CAMPAIGN'
  code?: string
  promotionId?: string
  title?: string
  /** What it takes off the shipping, major units. */
  amount: number
  currency?: string
}

/** A promotion applied to a cart (`promotions[]` of GetCart / GetCheckout). */
export interface CartPromotion {
  id: string
  title: string
  percentage: number
  /** What it takes off the cart, major units, taxes included. */
  saving: number
  currency?: string
  /** When it ends (ISO), when Commerce says. */
  endsAt?: string
}

/** A promotion the cart is close to (`promotion_hints[]` of GetCart). */
export interface CartPromotionHint {
  id: string
  title: string
  /** `percentage` (the default) or `free_shipping` (ADR-0045). */
  kind: 'percentage' | 'free_shipping'
  percentage: number
  /** Units still to add (0: enough units). */
  itemsMissing: number
  /** Amount still to add, major units (≤ 0: enough). */
  amountMissing: number
  /** What it would save on the cart as it would be. */
  potentialSaving: number
  currency?: string
  endsAt?: string
}
