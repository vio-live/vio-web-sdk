/**
 * Vio types — Product / Sponsor / Bootstrap shapes.
 *
 * Product types mirror the Vio Commerce GraphQL schema.
 * Sponsor / Bootstrap shapes mirror the iOS SDK's bootstrap response so
 * we stay aligned cross-platform.
 */

import { storageGet } from './safe-storage.js'
import type { ProductSpecsWire } from './product-facts.js'

export type ImageSize = 'thumbnail' | 'small' | 'medium' | 'large' | 'full'

export interface ProductPrice {
  amount: number
  currency_code: string
  compare_at?: number | null
  amount_incl_taxes?: number | null
  compare_at_incl_taxes?: number | null
  tax_amount?: number | null
  tax_rate?: number | null
}

/**
 * The WebP size variants of an image kept in Commerce's storage: boxes of 150,
 * 500 and 1024 px, never cropped, never enlarged. See `imageSources`.
 */
export interface ProductImageSizes {
  thumbnail_webp?: string | null
  medium_webp?: string | null
  large_webp?: string | null
}

export interface ProductImage {
  id: string
  /** The 1024 px variant in the original format (`image_size: large`), or the merchant's own url. */
  url: string
  width?: number | null
  height?: number | null
  order?: number | null
  /**
   * Null for an image without variants of its own (one still hosted by the
   * merchant); absent on an API older than 2026-11-30.
   */
  sizes?: ProductImageSizes | null
}

export interface ProductOption {
  id: number
  name: string
  order: number
  values: string[]
}

export interface ProductCategory {
  id: number
  name: string
}

export interface ProductVariant {
  id: number
  barcode?: string | null
  quantity?: number | null
  sku?: string | null
  title?: string | null
  price: ProductPrice
  images: ProductImage[]
}

export interface Product {
  id: number
  brand?: string | null
  title: string
  description?: string | null
  tags?: string | null
  sku: string
  quantity?: number | null
  price: ProductPrice
  variants: ProductVariant[]
  barcode?: string | null
  options: ProductOption[]
  categories?: ProductCategory[] | null
  images: ProductImage[]
  /**
   * The product's lowest price of the last 30 days (taxes included), when
   * the brand keeps one (ADR-0046, `Product.lowest_price`); asked only for a
   * brand whose price display shows it.
   */
  lowest_price?: number | null
  /**
   * The average of the product's reviews in its shop, 0–5, and how many it
   * is of; absent from an API that predates them. Read through
   * `productReviewsOf` (core/product-facts.ts), which takes either spelling.
   */
  review_rating?: number | null
  review_count?: number | null
  /**
   * Fit, material and how the size runs, as the shop says them. Read through
   * `productSpecsOf` (core/product-facts.ts).
   */
  specs?: ProductSpecsWire | null
}

/** Per-sponsor commerce config sourced from Vio bootstrap. */
export interface SponsorCommerceBlock {
  apiKey: string
  channelId?: string | null
  /** The ways the brand is paid with on this channel, as slugs (`vipps`, `klarna`, `apple_pay`…). */
  paymentMethods?: string[]
  /**
   * The ones of those that take a discount code (`[]`: none). A brand whose
   * list is empty gets no code by itself — neither its campaign's nor the
   * page's own; a code the shopper types is still asked. A Commerce that
   * predates the field does not send it: then a brand paid with Vipps takes
   * codes (`sponsorTakesDiscounts`).
   */
  discountMethods?: string[]
  /**
   * The brand's own automatic promotions that are live in its shop (ADR-0044):
   * Commerce applies them in the cart by itself, no code typed. Only those
   * Commerce can apply, and only for a brand one of whose ways to pay takes
   * discounts. Absent from a Commerce that predates them. Read through
   * `sponsorPromotionsOf` (core/promotions.ts), which drops what is malformed.
   */
  promotions?: SponsorPromotion[]
  /**
   * The price before and after, as the brand's own web shows it (ADR-0046):
   * switched on per brand in Vio; `null` / absent is off — prices as always.
   * Read through `priceDisplayOf` (core/price-display.ts).
   */
  /**
   * The campaign shows the brand's live promotion as a header (ADR-0047): a
   * `<vio-promotion-banner>` first in the page's `[data-vio-campaign]`.
   */
  promotionBanner?: boolean
  priceDisplay?: {
    enabled: boolean
    originalLabel?: string | null
    showLowest?: boolean
    lowestLabel?: string | null
    saveType?: 'percent' | 'amount'
    infoNote?: boolean
  } | null
  /**
   * The campaign makes one of the brand's shipping methods free (ADR-0051):
   * the method (`shipping.id`), its name and the countries it has a price
   * for. Absent when it does not (and from a Commerce that predates it).
   * Read through `campaignFreeShippingOf` (core/campaign-free-shipping.ts),
   * which drops what is malformed.
   */
  freeShipping?: {
    shippingId: string
    name: string
    countries: string[]
  } | null
}

/**
 * One automatic promotion of a brand, as the bootstrap sends it
 * (`commerce.promotions`): its title (what the brand calls it — «PARTY25»),
 * the percentage it takes off each unit, when it is live (`[startsAt,
 * endsAt)`, ISO instants) and the conditions Commerce checks in the cart.
 * `productIds` are the products of this channel it applies to.
 */
export interface SponsorPromotion {
  id: string
  title: string
  /**
   * What it gives (ADR-0045): a percentage off the products (`percentage`,
   * the default) or free shipping for the brand's cart (`free_shipping`: no
   * badge or price on the products; `percentage` is 0).
   */
  kind?: PromotionKind
  /** 1–90 for `percentage`; 0 for `free_shipping`. */
  percentage: number
  startsAt: string
  /** When it ends; `null` for a discount without an end in the shop (open-ended). */
  endsAt: string | null
  /** Units of the qualifying products the cart must hold; null/absent: no minimum. */
  minQuantity?: number | null
  /** The most units it takes (the shop's upper bound); null/absent: no maximum. */
  maxQuantity?: number | null
  /** What those lines must add up to (major units, list prices), in that currency; null: no minimum. */
  minSubtotal?: { amount: number; currency: string } | null
  /** ISO countries (upper case) the promotion is for; null/absent: every market; `[]`: none. */
  markets?: string[] | null
  /** The products of this channel it is for; for `free_shipping` it may be empty (the whole cart). */
  productIds: number[]
  /** `free_shipping`: above this shipping price it does not apply; null: any. */
  maxShippingPrice?: { amount: number; currency: string } | null
  /** The colours the brand gives its badge in its own web (checked CSS colours); null: the SDK's style. */
  badge?: PromotionBadge | null
}

/** What a promotion gives: a percentage off, or free shipping (ADR-0045). */
export type PromotionKind = 'percentage' | 'free_shipping'

/** A promotion's badge colours, as CSS colours (`#rrggbb`, a colour name). */
export interface PromotionBadge {
  background: string
  text: string
}

/**
 * The discount a campaign gives a sponsor (bootstrap `discount`): an opaque
 * reference to the code set in Vio's dashboard. The code itself is never
 * sent to the page — the SDK asks Commerce to apply the campaign's code, and
 * Commerce looks it up. A new reference is a new code.
 */
export interface SponsorDiscount {
  ref: string
}

/** One of a brand's promises («Rask levering» / «2-5 virkedager»), with a line icon of the SDK's set. */
export interface SponsorHighlight {
  icon: string
  title: string
  text?: string | null
}

export interface Sponsor {
  id: number
  name: string
  description?: string | null
  avatarUrl?: string | null
  logoUrl?: string | null
  primaryColor?: string | null
  secondaryColor?: string | null
  /** The brand's purchase terms (its own page, e.g. its shop's terms of service). */
  termsUrl?: string | null
  /** The brand's returns / refund policy page. */
  refundPolicyUrl?: string | null
  /** The brand's promises (Settings → Brand): up to three, shown under the buy zone of the product detail. */
  highlights?: SponsorHighlight[] | null
  /**
   * The brand's discount for THIS campaign, as it is set in Vio's dashboard,
   * on the campaign, per sponsor — so the same brand may have one code in one
   * campaign and another (or none) in the next. Read on the sponsor blocks of
   * `campaigns[]`, and on the top-level ones (the default campaign). On a
   * page of that campaign the SDK puts the campaign's code on THIS sponsor's
   * cart by itself — by reference: the page never sees the code — and follows
   * it when a newer bootstrap changes the reference or removes it (README →
   * Discount codes). `null` = no code (or none for this brand's ways to pay);
   * a Commerce that predates the field does not send it, which is the same.
   */
  discount?: SponsorDiscount | null
  /**
   * @deprecated Always `null`: the campaign's code is not sent to the page
   * any more (see `discount`). Not read by the SDK.
   */
  discountCode?: string | null
  commerce: SponsorCommerceBlock
}

/**
 * `campaign` of `GET /v2/mobile/config`: the head of the surface's default
 * campaign (the one `primarySponsor` / `secondarySponsors` belong to).
 */
export interface BootstrapCampaign {
  id: number
  name: string
  logo?: string | null
  isActive?: boolean
  isPaused?: boolean
  startDate?: string | null
  endDate?: string | null
}

/** Campaign status as the backend computes it (`[startsAt, endsAt)`). */
export type BootstrapCampaignStatus = 'scheduled' | 'active' | 'paused' | 'ended'

/** A slot assignment of a campaign on this surface (`campaigns[].slots[]`). */
export interface BootstrapSlot {
  name: string
  platform?: string | null
  startDate?: string | null
  endDate?: string | null
  /** Who assigned it: the dashboard (always wins) or a page's own campaign (campaigns micro PR #16). */
  source?: 'dashboard' | 'page' | null
  /**
   * The published reel experience Vio put in this slot for this campaign
   * (ADR-0042 point 4). Only present when there is one: `<vio-reel>` shows it
   * in place of the `experience-id` its page carries.
   */
  experienceId?: number | null
}

/**
 * One entry of `campaigns[]`: every active campaign of the surface, with its
 * own sponsors — a sponsor may live only in a non-default campaign.
 */
export interface BootstrapCampaignEntry extends BootstrapCampaign {
  isDefault?: boolean
  status?: BootstrapCampaignStatus
  primarySponsor?: Sponsor | null
  secondarySponsors?: Sponsor[]
  slots?: BootstrapSlot[]
}

/**
 * Response shape of `GET /v2/mobile/config` (and likely future `/v2/web/config`).
 * Matches the iOS SDK's `SdkBootstrapResponse` model.
 *
 * `campaign` + `primarySponsor` + `secondarySponsors` describe the surface's
 * default campaign; `campaigns[]` lists every active one. There is no
 * top-level `campaignId` — the id lives in `campaign.id`.
 */
export interface BootstrapResponse {
  endpoints?: {
    webSocketBase?: string
    commerceGraphQL?: string
  }
  /**
   * `null` when the surface has no active campaign: a web, custom-web or Vev
   * page then keeps selling with the sponsors of the surface's channels
   * (`noActiveCampaign: true`, `campaigns: []`), and nothing it sells carries
   * a campaign. Native apps get a 404 instead.
   */
  campaign?: BootstrapCampaign | null
  /** True when `campaign` is null on purpose: no campaign is active on the surface. */
  noActiveCampaign?: boolean
  primarySponsor?: Sponsor
  secondarySponsors?: Sponsor[]
  features?: {
    shoppable?: boolean
    lineup?: boolean
  }
  campaigns?: BootstrapCampaignEntry[]
  market?: {
    countryCode: string
    currencyCode: string
  }
  /**
   * The surface of the key, when the bootstrap says it (the campaigns
   * service answers it on `/v2/mobile/surface` today; here when it adds it).
   * Its `privacyMode` decides what the order attribution may carry.
   */
  surface?: SurfaceResponse['surface']
}

/**
 * A slot this page declares to the campaigns service (ADR-0027 / ADR-0034):
 * `id` is the slot name (≤ 100 chars, what `vio-slot` carries and what the
 * dashboard assigns a campaign to); `displayName` is only for the dashboard.
 */
export interface ManifestLocation {
  id: string
  displayName?: string
  /** The campaign this location belongs to when it differs from the page's (`ManifestRequest.campaignId`). */
  campaignId?: number
  /** The kind of element the slot holds — `card` | `carousel` | `detail` for the SDK's, a host's own word otherwise. For the dashboard. */
  kind?: string
}

/**
 * Where something happened, as `Vio.attribution(slot)` answers it — the ONE
 * attribution shape the SDK elements, Vev and Replit all use: the place
 * (`slot`), the campaign that place shows right now and its primary sponsor,
 * and the content (article) the page is. Everything optional: `{}` before the
 * bootstrap, except the content.
 */
export interface Attribution {
  slot?: string
  campaignId?: number
  sponsorId?: number
  contentId?: string
  contentTitle?: string
  /** The page's URL within the 2 048 cap (`content_url`) — what Commerce keeps on the order and its lines. */
  contentUrl?: string
}

/**
 * How much context analytics and Commerce may keep of a visit to this
 * surface. `minimal` drops what says WHICH screen someone was on and WHY —
 * the page (`content_url`, `content_title`), the slot (`location_id`) and
 * the entry (referrer, utm, landing page) — the collector drops it from the
 * events on its side (vio-analytics `privacy.ts`); the SDK keeps it off the
 * order and off the cart lines it sends to Commerce. What measures the
 * funnel and bills the sale stays: the surface, the campaign, the kind of
 * component, the products and the amounts. A mode the SDK could not learn
 * counts as `minimal`.
 */
export type SurfacePrivacyMode = 'standard' | 'minimal'

/** Response of `GET /v2/mobile/surface`: what the key may know of its own surface. */
export interface SurfaceResponse {
  surface?: {
    id?: number
    name?: string
    status?: string
    privacyMode?: SurfacePrivacyMode | string | null
  } | null
}

/** Body of `POST /v2/mobile/components/manifest`. */
export interface ManifestRequest {
  platform: string
  /**
   * `merge` upserts the slots without deprecating those of other pages (a
   * surface on the web has many pages, each knowing only its own blocks);
   * `replace` (the native SDKs' mode) deprecates whatever is not listed.
   */
  mode: 'merge' | 'replace'
  locations: ManifestLocation[]
  /**
   * The campaign the PAGE belongs to (`Vio.init({ campaignId })`): the micro
   * assigns every declared location to it (`source: 'page'`) unless the
   * dashboard already assigned that slot.
   */
  campaignId?: number
}

/** Response of `POST /v2/mobile/components/manifest`. */
export interface ManifestResult {
  clientAppId: number
  platform: string
  mode: 'merge' | 'replace'
  locations: Array<{
    id: number | string
    locationId: string
    displayName?: string | null
    /**
     * What the micro did with the page's campaign for this slot: `created` /
     * `kept` / `replaced` a page assignment, `dashboard` (the dashboard's
     * assignment stands — the page's campaign is ignored there), `none`.
     */
    assignment?: 'created' | 'kept' | 'replaced' | 'dashboard' | 'none'
  }>
  deprecatedCount: number
  warnings: Array<{ kind: string; detail: string }>
}

/**
 * A placement component returned by `/v2/mobile/campaigns/:id/components`.
 * Used by `<vio-product-carousel campaign-id="...">` to know which products
 * to render at a given slot.
 */
export interface PlacementComponent {
  id: number
  componentType: string
  locationId: string
  sponsorId?: number
  config: {
    productIds?: number[]
    [key: string]: unknown
  }
}

/** Helper: extract a useful display price from a Product. */
export function displayPrice(product: Product): string {
  const p = product.price
  const amount = p.amount_incl_taxes ?? p.amount
  return formatPrice(amount, p.currency_code)
}

/**
 * Active shipping/market country for the page. The host (e.g. the Vev Config
 * block) sets `globalThis.__VIO_COUNTRY__` / localStorage `vio.country`; falls
 * back to NO.
 */
export function getGlobalCountryCode(): string {
  const g = globalThis as { __VIO_COUNTRY__?: string }
  if (g.__VIO_COUNTRY__) return g.__VIO_COUNTRY__
  // Never throws: an in-app browser can refuse even to look (safe-storage.ts).
  const stored = storageGet('local', 'vio.country')
  if (stored) return stored
  return 'NO'
}

/**
 * Active display locale for the page (number formatting + payment sheets).
 * Host sets `globalThis.__VIO_LOCALE__` / localStorage `vio.locale`; falls
 * back to nb-NO.
 */
export function getGlobalLocale(): string {
  const g = globalThis as { __VIO_LOCALE__?: string }
  if (g.__VIO_LOCALE__) return g.__VIO_LOCALE__
  // Never throws: an in-app browser can refuse even to look (safe-storage.ts).
  const stored = storageGet('local', 'vio.locale')
  if (stored) return stored
  return 'nb-NO'
}

/**
 * Currency symbol for display. With no explicit currency, a host-set override
 * (`__VIO_SYMBOL__` / vio.symbol) wins; otherwise a small per-currency map.
 */
export function getGlobalSymbol(currency?: string): string {
  const activeCurrency = currency || getGlobalCurrency()
  const g = globalThis as { __VIO_SYMBOL__?: string }
  if (!currency && g.__VIO_SYMBOL__) return g.__VIO_SYMBOL__
  if (!currency) {
    const v = storageGet('local', 'vio.symbol')
    if (v) return v
  }
  const curr = String(activeCurrency).toUpperCase()
  if (curr === 'NOK' || curr === 'DKK') return 'Kr'
  if (curr === 'SEK') return 'SEK'
  if (curr === 'EUR') return '€'
  if (curr === 'USD' || curr === 'CAD') return '$'
  if (curr === 'GBP') return '£'
  if (curr === 'CHF') return 'CHF'
  return activeCurrency
}

/**
 * Active display currency for the page. The host (e.g. the Vev Config block)
 * sets `globalThis.__VIO_CURRENCY__` / localStorage `vio.currency`; falls back
 * to NOK.
 */
export function getGlobalCurrency(): string {
  const g = globalThis as { __VIO_CURRENCY__?: string }
  if (g.__VIO_CURRENCY__) return g.__VIO_CURRENCY__
  // Never throws: an in-app browser can refuse even to look (safe-storage.ts).
  const stored = storageGet('local', 'vio.currency')
  if (stored) return stored
  return 'NOK'
}

/** Cache of validated locales — hosts can feed anything into vio.locale. */
const validatedLocales = new Map<string, string>()

/** Return the locale if Intl accepts it, else nb-NO (a host-set `nb_NO` with
 * an underscore makes toLocaleString throw and blanks the whole render). */
function safeLocale(locale: string): string {
  const cached = validatedLocales.get(locale)
  if (cached) return cached
  let resolved = 'nb-NO'
  try {
    if (Intl.NumberFormat.supportedLocalesOf([locale]).length > 0) resolved = locale
  } catch {
    /* structurally invalid tag — keep the fallback */
  }
  validatedLocales.set(locale, resolved)
  return resolved
}

/** The page's locale (`getGlobalLocale`) as one `Intl` accepts — nb-NO when it does not. */
export function pageLocale(): string {
  return safeLocale(getGlobalLocale())
}

/**
 * Format a numeric amount + currency using the page locale and symbol map.
 * A whole amount has no decimals (499 Kr); any other has two (349,30 Kr).
 * QA 2026-11-02, QKC product sheet: 30 % off 499 showed «349,3 Kr».
 */
export function formatPrice(amount: number, currency?: string): string {
  const activeCurrency = currency || getGlobalCurrency()
  const activeLocale = safeLocale(getGlobalLocale())
  const activeSymbol = getGlobalSymbol(activeCurrency)
  // Decide on the amount rounded to cents, so 349.999 reads 350, not 350,00.
  const decimals = Math.round(amount * 100) % 100 === 0 ? 0 : 2
  const formatted = amount
    .toLocaleString(activeLocale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
    // Normalize non-breaking space to regular space for predictable rendering.
    .replace(/ /g, ' ')
  return `${formatted} ${activeSymbol}`
}

/**
 * A shipping price for the shopper: «Gratis» when it costs nothing, the price
 * otherwise. The product sheet and the cart already said «Gratis»; the checkout
 * showed «0 Kr» (2026-11-03, free shipping for Vipps).
 */
export function formatShippingPrice(amount: number, currency?: string): string {
  return Number.isFinite(amount) && amount <= 0 ? 'Gratis' : formatPrice(amount, currency)
}

/**
 * Helper: pick the first image URL (variant first, then product). Defensive:
 * accepts loose shapes (backend cart rows, catalog rows) where images may be
 * plain strings or live under image / imageUrl / image_url / primaryImage.
 */
export function primaryImageUrl(product: Product): string | undefined {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const p = product as any
  if (!p || typeof p !== 'object') return undefined
  if (Array.isArray(p.variants) && p.variants.length > 0) {
    const vImages = p.variants[0]?.images
    if (Array.isArray(vImages) && vImages.length > 0) {
      const vUrl = typeof vImages[0] === 'string' ? vImages[0] : vImages[0]?.url
      if (vUrl) return vUrl
    }
  }
  if (Array.isArray(p.images) && p.images.length > 0) {
    const img0 = p.images[0]
    const url = typeof img0 === 'string' ? img0 : img0?.url
    if (url) return url
  }
  if (typeof p.image === 'string' && p.image) return p.image
  if (p.image && typeof p.image === 'object' && p.image.url) return p.image.url
  if (typeof p.imageUrl === 'string' && p.imageUrl) return p.imageUrl
  if (typeof p.image_url === 'string' && p.image_url) return p.image_url
  if (typeof p.primaryImage === 'string' && p.primaryImage) return p.primaryImage
  if (p.primaryImage && typeof p.primaryImage === 'object' && p.primaryImage.url) {
    return p.primaryImage.url
  }
  return undefined
  /* eslint-enable @typescript-eslint/no-explicit-any */
}
