/**
 * Vio Core — headless API surface (no DOM, SSR-safe).
 */

export { Vio } from './client.js'
export {
  Configuration,
  type VioConfig,
  type Environment,
  type VioPlatform,
  type ResolvedConfig,
} from './configuration.js'

// Slots (ADR-0027): which campaign a slot shows, from a bootstrap response;
// the auto identity of an element (`carousel-1`, `article-123-card-2`).
export {
  resolveSlotCampaign,
  activeCampaignEntry,
  sponsorCampaignEntry,
  campaignCandidates,
  toCampaignId,
  autoSlotId,
  autoSlotDisplayName,
  normalizeScope,
  normalizeSlotKind,
  componentKindOf,
  type CampaignHint,
  type RegisterSlotOptions,
  type SlotInput,
  type SlotKind,
} from './slots.js'

// Content (article) attribution: what `content_id` / `content_title` / `content_url` carry.
export { resolveContent, capContentUrl, originAndPath, CONTENT_URL_MAX_LENGTH, type ContentRef } from './content.js'

// The standard context of the visit (`client` block) and the buyer reference (`buyer_id`).
export {
  resolveClientContext,
  resolveLanding,
  storedLanding,
  landingUrl,
  CLIENT_LANDING_URL_MAX_LENGTH,
  type ClientContext,
  type Landing,
} from './analytics/client-context.js'
export { normalizeBuyerRef, BUYER_REF_MAX_LENGTH } from './buyer-ref.js'
// Internal traffic (ADR-0041): `?vio_internal=1|0` / `Vio.analytics.setInternal()` → `client.internal`.
export { resolveInternal, readInternal, writeInternal, INTERNAL_KEY, INTERNAL_PARAM } from './analytics/internal-traffic.js'

// The attribution of the order (ADR-0035 phase B): what the cart lines and the checkout send to Commerce.
export {
  lineOriginWire,
  LINE_ORIGIN_CAPS,
  GRAPHQL_INT_MAX,
  type LineOriginWire,
  type LineOriginWireOptions,
  type OriginPage,
} from './cart/origin-wire.js'
export {
  checkoutAttributionOf,
  entryContextOf,
  dominantCampaignOf,
  CHECKOUT_ATTRIBUTION_CAPS,
  type CheckoutAttributionWire,
  type CheckoutAttributionInput,
  type EntryContextWire,
} from './checkout/attribution.js'
// Who sells: the sponsor's (brand's) name and logo — one rule for the elements, the checkout and the confirmation.
export {
  sponsorIdentityFrom,
  CHECKOUT_SPONSOR_STORAGE_KEY,
  type SponsorIdentity,
  type CheckoutSponsor,
} from './sponsor-identity.js'
// What the commerce gateway may not know yet (a field the SDK ships ahead of).
export {
  withGatewayFeature,
  gatewayHas,
  resetGatewayFeatures,
  isUnknownFeatureError,
  isUnknownTokenError,
  type GatewayFeature,
} from './api/gateway-features.js'

// API
export { VioApi, VioApiError, createVioApi } from './api/vio.js'
export {
  parseExperience,
  experienceCompatible,
  cueProductAt,
  safeThemeEntries,
  experienceCacheKey,
  readCachedExperience,
  writeCachedExperience,
  experienceProductRefs,
  EXPERIENCE_SCHEMA_VERSION,
  EXPERIENCE_CACHE_PREFIX,
  EXPERIENCE_CACHE_TTL_MS,
  type Experience,
  type ExperienceVideo,
  type ExperienceProduct,
  type ExperienceCue,
  type ExperienceMedia,
  type CachedExperience,
} from './experience.js'
// A/B tests of a reel's player (an experience's `experiment`): the half a reader gets, kept per browser and test.
export { readExperiment, type ExperienceExperiment, type ExperienceExperimentVariant } from './experience.js'
export {
  placeReader,
  pickVariant,
  rememberedVariant,
  forgetVariant,
  experimentStorageKey,
  EXPERIMENT_STORAGE_PREFIX,
  type ExperimentAssignment,
  type ExperimentPlacement,
} from './experiment.js'
export { CommerceClient, createCommerceClient } from './api/commerce.js'

// Server-side cart / checkout GraphQL (Vio Commerce)
export {
  createCart,
  addItem,
  deleteItem,
  updateItem,
  getCart,
  getLineItemsBySupplier,
  updateShippingsBySupplier,
  createCheckout,
  updateCheckout,
  getCheckout,
  getCheckoutReference,
  type CheckoutReference,
  getAvailablePaymentMethods,
  createPaymentStripe,
  createPaymentVipps,
  getVippsStatus,
  executeCartGraphQL,
  getCartGraphQLOptions,
  getCustomerSessionId,
  CREATE_CART_MUTATION,
  ADD_ITEM_MUTATION,
  DELETE_ITEM_MUTATION,
  UPDATE_ITEM_MUTATION,
  UPDATE_ITEM_WITH_ORIGIN_MUTATION,
  GET_CART_QUERY,
  GET_CART_WITH_DISCOUNT_CODE_QUERY,
  applyDiscount,
  deleteAppliedDiscount,
  APPLY_DISCOUNT_MUTATION,
  APPLY_DISCOUNT_MUTATION_LEGACY,
  DELETE_APPLIED_DISCOUNT_MUTATION,
  type DiscountAnswer,
  GET_LINE_ITEMS_BY_SUPPLIER_QUERY,
  UPDATE_SHIPPINGS_BY_SUPPLIER_MUTATION,
  CREATE_CHECKOUT_MUTATION,
  CREATE_CHECKOUT_WITH_ATTRIBUTION_MUTATION,
  UPDATE_CHECKOUT_MUTATION,
  UPDATE_CHECKOUT_WITH_ATTRIBUTION_MUTATION,
  GET_CHECKOUT_QUERY,
  GET_AVAILABLE_PAYMENT_METHODS_QUERY,
  CREATE_PAYMENT_STRIPE_MUTATION,
  CREATE_PAYMENT_VIPPS_MUTATION,
  GET_VIPPS_STATUS_QUERY,
  type CartQueryOptions,
} from './api/cart-queries.js'

// Cart
export { CartManager } from './cart/cart-manager.js'
export type {
  CartChangeDetail,
  CartUpdatedDetail,
  AddProductOptions,
  AddManualOptions,
} from './cart/cart-manager.js'
export type {
  CartAppliedCode,
  CartGift,
  CartLineItem,
  CartLineOrigin,
  CartOrigin,
  CartPromotion,
  CartPromotionHint,
  SponsorCartState,
} from './cart/types.js'
// The brand's own automatic promotions (ADR-0044): which product shows one now, its price with it, and
// what a cart got or is close to (pure helpers, for a host that draws its own cards or cart).
export {
  sponsorPromotionsOf,
  isPromotionLive,
  isPromotionNotOver,
  livePromotionFor,
  msUntilPromotionChange,
  promotionUnitPrice,
  promotionPrices,
  promotionConditionsMet,
  promotionCartTotal,
  cartPromotionsOf,
  promotionHintsOf,
  bestPromotionHint,
  cartDiscountParts,
  mergeDiscountParts,
  type PromotionContext,
  type PromotionLine,
  type PromotionCartLine,
  type PromotionCheck,
  type DiscountPart,
  type DiscountedCartLike,
} from './promotions.js'
// The discount code of a cart (one per backend cart): the campaign's (bootstrap `discount.ref`, per
// campaign and sponsor, applied by reference) / `Vio.init({ discountCode })` / `?vio_discount=` /
// `Vio.applyDiscountCode()` / `Vio.removeDiscountCode()`, and the reasons Commerce gives.
export {
  normalizeDiscountCode,
  discountReasonOf,
  discountReasonOfError,
  discountParam,
  DISCOUNT_CODE_MAX_LENGTH,
  DISCOUNT_PARAM,
  DISCOUNT_SESSION_KEY,
  COUPON_REASONS,
  DISCOUNT_PAYMENT_REASONS,
  type CartDiscountOutcome,
  type DiscountCodeResult,
  type DiscountCodeRemoval,
  type AppliedCodeRemoval,
  type DiscountSettlement,
  type DiscountGift,
  type DiscountReason,
  type CouponReason,
  type DiscountPaymentReason,
} from './cart/discount-code.js'
// What a line costs once the cart's discount code is counted (pure helpers, for a host that draws its own cart).
export {
  lineListTotal,
  lineDiscount,
  lineNetTotal,
  netUnitPrice,
  isGiftLine,
  cartListTotal,
  cartDiscountTotal,
  cartNetTotal,
  isGiftOnlyCart,
  type DiscountedLine,
} from './cart/discount.js'
// The price before of a line («før-pris») and what the shopper saves on it — the shop's own price cut and the discount code together.
export {
  compareAtFromPrice,
  lineCompareAt,
  lineBeforeTotal,
  lineSavings,
  cartSavingsTotal,
  type SavingsLine,
} from './cart/savings.js'
// Origins: where each unit of a line came from (pure helpers, for hosts and tests).
export { lineOrigins, normalizeOrigin, sameOrigin } from './cart/cart-manager.js'
// The cart split per campaign — the rule behind begin_checkout / purchase and `Vio.cartSlices()`.
export { cartSlicesFrom, type CartSlice, type VioItem } from './cart/slices.js'
// The order of the product detail's sections and the layout it applied (0.34).
export {
  DETAIL_SECTION_IDS,
  ESSENTIAL_DETAIL_SECTIONS,
  resolveDetailLayout,
  effectiveDetailSections,
  normalizeDetailLayout,
  defaultDetailLayout,
  type DetailSectionId,
  type DetailLayout,
  type DetailLayoutAdjustment,
  type AppliedDetailLayout,
  type DetailLayoutOrigin,
} from './detail-layout.js'

// Analytics
export {
  AnalyticsManager,
  resolveCampaignId,
  purchaseFromPaymentSuccess,
  purchaseIdsOf,
  buyerRefOf,
} from './analytics/analytics-manager.js'
export type {
  AnalyticsEventName,
  AnalyticsContext,
  AnalyticsCommerce,
  AnalyticsItemInput,
  AnalyticsStartOptions,
  TrackOptions,
  PaymentSuccessDetail,
  PaymentSuccessResult,
  PurchaseIds,
} from './analytics/analytics-manager.js'
// Button tracking (`cta_click`): `Vio.trackCta()` and `vio:cta-click`.
export {
  ctaContextOf,
  ctaText,
  isCtaId,
  CTA_LOCATIONS,
  CTA_ID_PATTERN,
  CTA_VARIANT_PATTERN,
  CTA_TEXT_MAX_LENGTH,
  type CtaInput,
  type CtaClickDetail,
  type CtaLocation,
} from './analytics/cta.js'
export { SDK_VERSION } from './version.js'

// Checkout
export { CheckoutManager } from './checkout/checkout-manager.js'
export type {
  CheckoutChangeDetail,
  CheckoutManagerDeps,
  PaymentSelectDetail,
  PaymentCompleteDetail,
  OrderReference,
} from './checkout/checkout-manager.js'
export type { CheckoutState, CheckoutAddress, PaymentMethod, CheckoutOpenDetail } from './checkout/types.js'

// Payment adapters (low-level, exposed for advanced consumers)
export {
  checkApplePayAvailability,
  showApplePaySheet,
  type ApplePayConfig,
  type ApplePayResult,
} from './checkout/payments/apple-pay.js'
export type {
  CreatePaymentVippsVariables,
  CreatePaymentVippsResponse,
  GetVippsStatusVariables,
  VippsStatusResult,
  VippsPaymentState,
} from './checkout/payments/vipps.js'
export {
  ensureVippsButton,
  vippsButtonAttributes,
  VIPPS_BUTTON_SCRIPT,
  VIPPS_BUTTON_TAG,
} from './checkout/payments/vipps-button.js'


// Types + helpers
export type {
  Product,
  ProductPrice,
  ProductImage,
  ProductImageSizes,
  ProductOption,
  ProductCategory,
  ProductVariant,
  Sponsor,
  SponsorCommerceBlock,
  SponsorDiscount,
  SponsorPromotion,
  BootstrapResponse,
  BootstrapCampaign,
  BootstrapCampaignEntry,
  BootstrapCampaignStatus,
  BootstrapSlot,
  Attribution,
  SurfacePrivacyMode,
  SurfaceResponse,
  ManifestLocation,
  ManifestRequest,
  ManifestResult,
  PlacementComponent,
  ImageSize,
} from './types.js'
export { displayPrice, primaryImageUrl, formatPrice, getGlobalCurrency } from './types.js'
// A product's reviews and specs from its shop (`review_rating`, `review_count`, `specs`), either spelling.
export { productReviewsOf, productSpecsOf, type ProductReviews, type ProductSpecs, type SizeInsight } from './product-facts.js'
// Which file of a product image to load for where it is painted (`image.sizes`).
export { imageSources, primaryImage, type ImageRole, type ImageSources } from './images.js'
