/**
 * Vio — public SDK entry point + facade.
 *
 * Usage:
 *   import { Vio } from 'vio'
 *   Vio.init({ apiKey: 'xxx' })          // backend-bound calls require this
 *   await Vio.bootstrap()                 // GET /v2/mobile/config
 *
 *   // Client-side primitives — no init needed:
 *   Vio.cart.addProduct({ product, sponsorId: 3 })
 *   Vio.checkout.open(3)
 *
 *   // Backend-bound:
 *   const products = await Vio.commerceFor(3).channel.product.getByIds({
 *     product_ids: [408895],
 *   })
 */

import { Configuration, type VioConfig, type Environment } from './configuration.js'
import { VioApiError, createVioApi, type VioApi } from './api/vio.js'
import { createCommerceClient, type CommerceClient, type ProductSource } from './api/commerce.js'
import { snapshotProducts, snapshotState, startSnapshot } from './snapshot.js'
import { preconnect } from './preload.js'
import { holdConnection, whenConnectionFree } from './connection.js'
import { ENVIRONMENT_URLS } from './environments.js'
import { CartManager, cartScopeOf } from './cart/cart-manager.js'
import {
  rememberedDiscountCode,
  syncDiscountParam,
  type DiscountCodeRemoval,
  type DiscountCodeResult,
} from './cart/discount-code.js'
import {
  bootstrapDiscountRefs,
  campaignDiscountFor,
  campaignDiscountNow,
  sponsorTakesDiscounts,
  type CampaignDiscount,
} from './campaign-discount.js'
import { CheckoutManager } from './checkout/checkout-manager.js'
import { AnalyticsManager, resolveCampaignId } from './analytics/analytics-manager.js'
import type { CtaInput } from './analytics/cta.js'
import { resolveContent, type ContentRef } from './content.js'
import {
  copyAppliedLayout,
  resolveDetailLayout,
  setGlobalDetailLayout,
  setGlobalDescriptionLabel,
  type AppliedDetailLayout,
  type DetailLayout,
} from './detail-layout.js'
import { storedLanding, type Landing } from './analytics/client-context.js'
import { checkoutAttributionOf, dominantCampaignOf, type CheckoutAttributionWire } from './checkout/attribution.js'
import {
  MAX_DECLARATIONS_PER_LOAD,
  MAX_LOCATIONS_PER_DECLARATION,
  SLOT_DECLARATION_FAILURE_TTL_MS,
  SLOT_DECLARATION_TTL_MS,
  activeCampaignEntry,
  campaignCandidates,
  campaignSponsorIds,
  defaultCampaignEntry,
  normalizeSlotId,
  normalizeSlotKind,
  normalizeSlotLocations,
  pendingSlotKeys,
  readSlotDeclaration,
  rememberSlotKeys,
  resolveSlotCampaign,
  slotDeclarationKey,
  slotDeclarationStorageKey,
  toCampaignId,
  toNumber,
  writeSlotDeclaration,
  type CampaignHint,
  type RegisterSlotOptions,
  type SlotInput,
  findSlotExperienceId,
} from './slots.js'
import { cartSlicesFrom, type CartSlice } from './cart/slices.js'
import {
  channelIdOf,
  findSponsorIn,
  rememberedCheckoutSponsor,
  rememberedSponsor,
  sellingBlocksIn,
  sponsorCommerceIn,
  sponsorIdentityFrom,
  toSponsorId,
  type RememberedCheckoutSponsor,
  type SellingSponsor,
  type SponsorCommerceContext,
  type SponsorIdentity,
} from './sponsor-identity.js'
import type { CartLineItem } from './cart/types.js'
import type {
  Attribution,
  Product,
  BootstrapCampaignEntry,
  BootstrapResponse,
  ManifestLocation,
  ManifestResult,
  Sponsor,
  SponsorPromotion,
  SurfacePrivacyMode,
} from './types.js'
import { getGlobalCountryCode, getGlobalCurrency } from './types.js'
import { livePromotionFor, sponsorPromotionsOf } from './promotions.js'
import { rememberedChannelProducts } from './channel-products.js'
import { priceDisplayOf, type PriceDisplayConfig } from './price-display.js'
import { campaignFreeShippingOf, type CampaignFreeShipping } from './campaign-free-shipping.js'
import { campaignOfferFor, type CampaignOffer } from './campaign-offer.js'

/** Mount storms (a carousel of cards, Vev blocks) collapse into ONE manifest. */
const SLOT_DECLARATION_DEBOUNCE_MS = 1_000

/** A bootstrap older than this is fetched again when the tab becomes visible (new campaigns, channels). */
export const BOOTSTRAP_MAX_AGE_MS = 5 * 60_000
/** After a failed refresh, the next one waits this long. */
const BOOTSTRAP_REFRESH_BACKOFF_MS = 60_000

/** How long the surface is given to answer its privacy mode (preloaded at init; never awaited by the payment path). */
const PRIVACY_MODE_TIMEOUT_MS = 1_500
/** How long "could not tell" (a timeout, a failure) is believed before the surface is asked again. */
const PRIVACY_UNKNOWN_TTL_MS = 60_000

type PrivacyAnswer = SurfacePrivacyMode | 'unknown'

/** `standard` | `minimal` as the backend says it; anything else is "not said". */
function privacyModeOf(value: unknown): SurfacePrivacyMode | undefined {
  return value === 'minimal' || value === 'standard' ? value : undefined
}

/**
 * What `GET /v2/mobile/surface` says of the mode: the field absent or null is
 * the default (`standard`); a word the SDK does not know is NOT — it may be
 * a stricter mode of a newer service — so it reads as `unknown`, as does an
 * answer without a surface at all.
 */
function privacyModeOfSurface(res: unknown): PrivacyAnswer {
  const surface = (res as { surface?: unknown } | null | undefined)?.surface
  if (!surface || typeof surface !== 'object') return 'unknown'
  const raw = (surface as { privacyMode?: unknown }).privacyMode
  if (raw === undefined || raw === null) return 'standard'
  return privacyModeOf(raw) ?? 'unknown'
}

class VioFacade {
  private apiInstance: VioApi | null = null
  /** Commerce clients by sponsor AND key: one sponsor may sell on several channels (one per campaign). */
  private commerceClients = new Map<string, CommerceClient>()
  private bootstrapPromise: Promise<BootstrapResponse> | null = null
  private cachedBootstrap: BootstrapResponse | null = null
  /** When the cached bootstrap arrived (ms epoch). */
  private bootstrapAt = 0
  /** A refresh of the bootstrap in flight (`refreshStaleBootstrap`). */
  private bootstrapRefresh: Promise<void> | null = null
  private bootstrapRefreshFailedAt = 0
  /** The `visibilitychange` listener is installed once per page. */
  private visibilityHooked = false
  /**
   * Every selling block this page has seen, by `sponsorId:channelId` — so a
   * checkout opened on a channel keeps its key after a bootstrap refresh no
   * longer lists that channel (`sponsorCommerce(…, { retired: true })`).
   */
  private seenChannels = new Map<string, SellingSponsor>()
  /** Last bootstrap failure — short backoff so cart mutations don't hammer a
   * dead endpoint on every call. */
  private bootstrapFailedAt = 0
  /**
   * The discounts the campaigns give in the bootstrap held now, as one
   * string (`bootstrapDiscountRefs`; `''`: none) — so a refresh that changed
   * them is told from one that did not. `undefined` until the first bootstrap
   * of this configuration.
   */
  private campaignCodes: string | undefined = undefined
  /** Bumped by every init(). A bootstrap started under an older configuration
   * (another key or environment) is still in flight after a re-init; its answer
   * belongs to that configuration and must not land in this one. */
  private generation = 0

  /** Slot ids present on the page (`Vio.registerSlot`): how many elements hold each, its display name, its own campaign and its kind. */
  private slotRegistry = new Map<string, { count: number; displayName?: string; campaignId?: number; kind?: string }>()
  /** Slots already warned about (`dashboard`: the dashboard's assignment stands; `replaced`: this page moved it). */
  private warnedDashboardSlots = new Set<string>()
  private warnedReplacedSlots = new Set<string>()
  /** Pending debounced declaration of the registry. */
  private slotDeclareTimer: ReturnType<typeof setTimeout> | null = null
  /** A name appeared (or the key changed) since the registry was last declared. */
  private slotsDirty = false
  /** Manifests POSTed by this page load (abuse / rollout guard, see declareSlots). */
  private declarationsThisLoad = 0
  /** Each cap warns once per page load. */
  private warnedLocationCap = false
  private warnedDeclarationCap = false

  // Client-side managers — created lazily on first access. They don't
  // need Vio.init() to work (state is purely local).
  /**
   * One cart manager per connection (environment + key), each with its own
   * storage entry; `Vio.cart` is a stable front for the current one, so a
   * re-init with another key switches carts without the page re-subscribing.
   * A manager left behind keeps its carts (they come back if the page switches
   * back) and finishes its requests into ITS carts, never the new one's.
   */
  private cartManagers = new Map<string, CartManager>()
  private cartScope = ''
  private cartFront: CartManager | null = null
  private readonly cartEvents = new EventTarget()
  private checkoutManager: CheckoutManager | null = null
  private analyticsManager: AnalyticsManager | null = null
  /** What the surface answered of its privacy mode (`GET /v2/mobile/surface`) and when; `unknown` expires after a minute. */
  private surfaceMode: { mode: PrivacyAnswer; at: number } | null = null
  /** The request in flight for it, if any. */
  private surfaceRequest: Promise<PrivacyAnswer> | null = null

  init(config: VioConfig): void {
    Configuration.init(config)
    // Each connection keeps its own carts (cart-manager.ts → cartStorageKey).
    try {
      const resolved = Configuration.get()
      this.switchCartScope(cartScopeOf(resolved.environment, resolved.apiKey))
    } catch {
      /* never breaks init */
    }
    // Reset cached backend instances so a re-init picks up the new config.
    this.apiInstance = null
    this.commerceClients.clear()
    this.bootstrapPromise = null
    this.cachedBootstrap = null
    this.bootstrapAt = 0
    this.bootstrapRefresh = null
    this.bootstrapRefreshFailedAt = 0
    this.seenChannels.clear()
    this.bootstrapFailedAt = 0
    this.campaignCodes = undefined
    this.generation++
    // The surface (its privacy mode) is the key's: forgotten, and asked again
    // for the new one right away — so it is known by the time anything is
    // added to the cart or paid for, and nothing on that path waits for it.
    this.surfaceMode = null
    this.surfaceRequest = null
    this.preloadPrivacyMode()
    // The surface's snapshot on the CDN (snapshot.ts) and the connections the
    // first paint needs: started now, so the bootstrap and the first product
    // cards can answer from it without waiting for the API.
    this.startSnapshot()
    // Internal traffic (ADR-0041): a page opened with `?vio_internal=1|0`
    // marks or clears this browser now, whether or not it starts analytics.
    try {
      this.analytics.syncInternal(true)
    } catch {
      /* never breaks init */
    }
    // The page's discount code: `discountCode` of this config, else the
    // `?vio_discount=` of the URL (kept for the tab). The carts the page opens
    // with are asked for it — once the bootstrap says their brands' ways to
    // pay take codes (`adoptBootstrap` asks again then); a page without a
    // code asks nothing and does not even create its cart manager here. (The
    // code a CAMPAIGN gives a sponsor comes with the bootstrap too.)
    try {
      const remembered = syncDiscountParam()
      if (Configuration.get().discountCode ?? remembered) this.cart.ensureDiscountCodes()
    } catch {
      /* never breaks init */
    }
    // A new key/environment invalidates the per-sponsor payment methods too.
    this.checkoutManager?.clearPaymentMethodsCache()
    // The page's slots stay; they are declared again once the NEW key has
    // bootstrapped (a declaration pending for the old key is dropped).
    if (this.slotDeclareTimer) {
      clearTimeout(this.slotDeclareTimer)
      this.slotDeclareTimer = null
    }
    this.slotsDirty = this.slotRegistry.size > 0
    // The declaration caps are per configuration: a new key starts afresh.
    this.declarationsThisLoad = 0
    this.warnedLocationCap = false
    this.warnedDeclarationCap = false
    this.warnedDashboardSlots.clear()
    this.warnedReplacedSlots.clear()
    // NOTE: cart / checkout managers are NOT reset — user cart state is
    // independent of SDK re-config.
  }

  /**
   * The content (article, page) this SDK instance is rendered in — what every
   * analytics event carries as `content_id` / `content_title` when the event
   * has no explicit one: init option → URL query → `vio:content-*` metas →
   * canonical/og:url → pathname (see `resolveContent`). Resolved LIVE on each
   * call — a few querySelectors — so an SPA route change, a new canonical or
   * a new title are seen without any re-init. Never throws; `{}` without a
   * document.
   */
  content(): ContentRef {
    let init: { contentId?: string | number; contentTitle?: string } | undefined
    if (Configuration.isInitialized) {
      const cfg = Configuration.get()
      init = { contentId: cfg.contentId, contentTitle: cfg.contentTitle }
    }
    return resolveContent(init)
  }

  /**
   * Page-wide options of every `<vio-product-detail>` (0.34). `layout` orders
   * the sections below the gallery — `{ id, revision, sections, experimentId?,
   * variantId? }`; `null` goes back to the default; a detail's own `layout`
   * wins. Open details re-render at once, later ones open with it. A key left
   * out of the call is left as it is. See README «Section order and layout
   * tracking».
   */
  configureDetail(options: { layout?: DetailLayout | null; descriptionLabel?: string | null } = {}): void {
    if (options && typeof options === 'object' && 'layout' in options) setGlobalDetailLayout(options.layout ?? null)
    // The heading of the description fold («Produktbeskrivelse»); null goes back to «Beskrivelse».
    if (options && typeof options === 'object' && 'descriptionLabel' in options) setGlobalDescriptionLabel(options.descriptionLabel ?? null)
  }

  /**
   * The layout a `<vio-product-detail>` without its own `layout` applies now:
   * the page's (`source: 'global'`) or the default. A detail's own is
   * `el.appliedLayout`. A copy; never throws.
   */
  detailLayout(): AppliedDetailLayout {
    return copyAppliedLayout(resolveDetailLayout(null))
  }

  /**
   * Report a tap on one of the host's own buttons (its cards, its article
   * blocks) as `cta_click`, the event the SDK's own buttons send — so the
   * dashboard compares them on one scale. `{ cta, location?, label?,
   * variant?, optionValue?, productId?, productVariantId?, sponsorId?,
   * campaignId?, slot?, contentId?, layout? }`; `location` is `host` by
   * default (`card` / `block` for the host's cards and article blocks). An
   * invalid `cta` is ignored with one `console.warn`. Nothing is sent before
   * `Vio.analytics.start()`. Never throws. See README «Button tracking».
   */
  trackCta(input: CtaInput): void {
    try {
      this.analytics.trackCta(input)
    } catch {
      /* tracking never breaks the host's click */
    }
  }

  get isInitialized(): boolean { return Configuration.isInitialized }
  get config() { return Configuration.get() }

  // MARK: - Client-side managers (no init required)

  /** Multi-sponsor cart manager. Reactive — listen via addEventListener('change', ...). */
  get cart(): CartManager {
    if (!this.cartFront) this.cartFront = this.makeCartFront()
    return this.cartFront
  }

  /** The cart manager of the page's connection now (created on first use). */
  private currentCartManager(): CartManager {
    const scope = this.cartScope
    let manager = this.cartManagers.get(scope)
    if (!manager) {
      // The codes the page's campaigns give, from this facade's bootstrap — for the page's own connection only.
      const created: CartManager = new CartManager(scope, {
        campaignDiscount: (sponsorId) => this.campaignDiscountOf(created, sponsorId),
        campaignDiscountNow: (sponsorId, campaignId) => this.campaignDiscountNowOf(created, sponsorId, campaignId),
        discountAllowed: (sponsorId, channelId) => this.discountAllowedOf(created, sponsorId, channelId),
        promotionsFor: (sponsorId, channelId) => this.promotionsOf(created, sponsorId, channelId),
        freeShippingFor: (sponsorId) => this.freeShippingOf(created, sponsorId),
      })
      // Only the current connection's events reach the page's listeners.
      for (const type of ['change', 'error']) {
        created.addEventListener(type, (e) => {
          if (this.cartManagers.get(this.cartScope) !== created) return
          this.cartEvents.dispatchEvent(new CustomEvent(type, { detail: (e as CustomEvent).detail }))
        })
      }
      this.cartManagers.set(scope, created)
      manager = created
      // Carts opened after the bootstrap arrived: given the campaigns' codes as the others were.
      // (Not after a re-init: the new configuration's bootstrap does it when it arrives.)
      if (this.cachedBootstrap) {
        void Promise.resolve().then(() => {
          if (this.cachedBootstrap) this.settleCampaignCodes()
        })
      }
    }
    return manager
  }

  /**
   * The discount the page's campaign gives a sponsor's cart — its reference —
   * and that campaign (`campaignDiscountFor`: the first of the page's
   * campaigns — its elements' `vio-campaign` / `data-vio-campaign`, then
   * `Vio.init({ campaignId })` — that is active and has the sponsor, else the
   * default campaign when it has the sponsor). Nothing for a manager of
   * another connection, before the bootstrap, or when no campaign gives any
   * (the page is not even read).
   */
  private campaignDiscountOf(manager: CartManager, sponsorId: number): CampaignDiscount | undefined {
    try {
      if (!this.campaignCodes || this.cartManagers.get(this.cartScope) !== manager) return undefined
      return campaignDiscountFor(this.cachedBootstrap, sponsorId, this.pageCampaignCandidates(documentCampaignHints()))
    } catch {
      return undefined
    }
  }

  /** What `campaignId` gives the sponsor now — its reference (`campaignDiscountNow`); `undefined` — cannot tell — before the bootstrap or for another connection's manager. */
  private campaignDiscountNowOf(manager: CartManager, sponsorId: number, campaignId: number): string | null | undefined {
    try {
      if (!this.cachedBootstrap || this.cartManagers.get(this.cartScope) !== manager) return undefined
      return campaignDiscountNow(this.cachedBootstrap, campaignId, sponsorId)
    } catch {
      return undefined
    }
  }

  /**
   * Whether a sponsor's cart may get a code nobody typed (the campaign's, the
   * page's own): its selling block — the cart's channel's, else the one of
   * the page's campaign — lists a way to pay that takes discounts
   * (`sponsorTakesDiscounts`). `undefined` — not yet — before the bootstrap,
   * or for a manager of another connection.
   */
  private discountAllowedOf(manager: CartManager, sponsorId: number, channelId?: string): boolean | undefined {
    try {
      if (!this.cachedBootstrap || this.cartManagers.get(this.cartScope) !== manager) return undefined
      const block = this.sponsorCommerce(sponsorId, channelId ? { channelId, retired: true } : {})
      return sponsorTakesDiscounts(block?.commerce)
    } catch {
      return undefined
    }
  }

  /**
   * The brand's automatic promotions on a sponsor's selling block — the
   * cart's channel's, else the one of the page's campaign (ADR-0044).
   * `undefined` — not yet — before the bootstrap, or for a manager of
   * another connection.
   */
  private promotionsOf(manager: CartManager, sponsorId: number, channelId?: string): SponsorPromotion[] | undefined {
    try {
      if (!this.cachedBootstrap || this.cartManagers.get(this.cartScope) !== manager) return undefined
      const block = this.sponsorCommerce(sponsorId, channelId ? { channelId, retired: true } : {})
      return sponsorPromotionsOf(block?.commerce?.promotions)
    } catch {
      return undefined
    }
  }

  /**
   * Whether a campaign of the bootstrap makes one of the sponsor's shipping
   * methods free somewhere (ADR-0051) — any of its selling blocks: a line
   * from that campaign gets it in any cart of the brand. `undefined` — not
   * yet — before the bootstrap, or for a manager of another connection.
   */
  private freeShippingOf(manager: CartManager, sponsorId: number): boolean | undefined {
    try {
      if (!this.cachedBootstrap || this.cartManagers.get(this.cartScope) !== manager) return undefined
      return sellingBlocksIn(this.cachedBootstrap, sponsorId).some(
        (b) => (campaignFreeShippingOf(b.sponsor.commerce.freeShipping)?.countries.length ?? 0) > 0,
      )
    } catch {
      return undefined
    }
  }

  /**
   * The codes nobody typed on the carts of the page's connection: each cart
   * is given the one its page campaign gives its sponsor (or the page's own),
   * and loses one its campaign no longer gives
   * (`CartManager.ensureDiscountCodes`) — when the bootstrap held now has
   * campaigns' codes, the page has a code of its own (it waited for the
   * bootstrap to know the brands' ways to pay), or a cart carries a
   * campaign's. Nothing at all (not even a cart manager) otherwise.
   */
  private settleCampaignCodes(): void {
    try {
      const pageCode = Configuration.isInitialized && !!(Configuration.get().discountCode ?? rememberedDiscountCode())
      if (this.campaignCodes || pageCode) {
        this.cart.ensureDiscountCodes()
        return
      }
      const manager = this.cartManagers.get(this.cartScope)
      if (!manager) return
      for (const cart of manager.getAllCarts().values()) {
        if (cart.discountCampaignId !== undefined) {
          manager.ensureDiscountCodes()
          return
        }
      }
    } catch {
      /* the discount never breaks the page */
    }
  }

  /**
   * `Vio.cart`: every property and method is the current connection's
   * manager's; the listeners live on the front, so they survive a switch.
   */
  private makeCartFront(): CartManager {
    const events = this.cartEvents
    const listenerMethods: Record<string, unknown> = {
      addEventListener: events.addEventListener.bind(events),
      removeEventListener: events.removeEventListener.bind(events),
      dispatchEvent: events.dispatchEvent.bind(events),
    }
    return new Proxy(Object.create(CartManager.prototype) as CartManager, {
      get: (_target, prop) => {
        if (typeof prop === 'string' && prop in listenerMethods) return listenerMethods[prop]
        const manager = this.currentCartManager()
        const value = Reflect.get(manager, prop, manager)
        // The class's methods bound to the manager; its own function properties
        // (arrow handlers, a spy put there) as they are.
        if (typeof value !== 'function' || Object.prototype.hasOwnProperty.call(manager, prop)) return value
        return value.bind(manager)
      },
      set: (_target, prop, value) => Reflect.set(this.currentCartManager(), prop, value),
      has: (_target, prop) => Reflect.has(this.currentCartManager(), prop),
      // A property defined on Vio.cart (a test's spy, a host's patch) lands on
      // the current manager, where its own methods find it.
      defineProperty: (_target, prop, descriptor) => Reflect.defineProperty(this.currentCartManager(), prop, descriptor),
      deleteProperty: (_target, prop) => Reflect.deleteProperty(this.currentCartManager(), prop),
      getOwnPropertyDescriptor: (_target, prop) => {
        const own = Reflect.getOwnPropertyDescriptor(this.currentCartManager(), prop)
        return own ? { ...own, configurable: true } : undefined
      },
    })
  }

  /** After `init`: the carts are the new connection's. Says `change` when that switched them. */
  private switchCartScope(scope: string): void {
    if (scope === this.cartScope) return
    this.cartManagers.get(this.cartScope)?.setActive(false)
    this.cartScope = scope
    if (!this.cartFront) return // nothing has used the cart yet: it opens on the new connection
    const manager = this.currentCartManager()
    manager.setActive(true)
    manager.announce()
  }

  /**
   * Put a discount code on the carts — every sponsor's, or only
   * `sponsorId`'s. Commerce takes ONE code per backend cart; the code is kept
   * for this page load and goes on the carts created from now on. This is the
   * call a host's own "discount code" field makes. Resolves with what
   * happened (`applied` / `pending` — no backend cart yet — / `refused` /
   * `failed`) and never throws: a cart that did not take the code is as it
   * was, and the purchase goes on without it. `Vio.cart.applyDiscountCode`
   * is the same call.
   */
  applyDiscountCode(code: string, sponsorId?: number): Promise<DiscountCodeResult> {
    return this.cart.applyDiscountCode(code, sponsorId)
  }

  /**
   * Take the discount code off the carts (every sponsor's, or only
   * `sponsorId`'s) and give none to new carts for the rest of this page load.
   * Never throws. `Vio.cart.removeDiscountCode` is the same call.
   */
  removeDiscountCode(sponsorId?: number): Promise<DiscountCodeRemoval> {
    return this.cart.removeDiscountCode(sponsorId)
  }

  /** Checkout flow manager. Subscribes to cart state via the CartManager; asks here for the order's attribution. */
  get checkout(): CheckoutManager {
    if (!this.checkoutManager) {
      this.checkoutManager = new CheckoutManager(this.cart, {
        orderAttribution: (sponsorId) => this.orderAttribution(sponsorId),
        sponsorIdentity: (sponsorId, opts) => this.sponsorIdentity(sponsorId, opts),
      })
    }
    return this.checkoutManager
  }

  /**
   * Analytics — track() queues even pre-init; nothing is sent (and no
   * listeners are installed) until an explicit `Vio.analytics.start()`.
   */
  get analytics(): AnalyticsManager {
    if (!this.analyticsManager) this.analyticsManager = new AnalyticsManager()
    return this.analyticsManager
  }

  // MARK: - Backend-bound

  /** Lazy VioApi for REST endpoints on `api-staging.vio.live`. */
  get api(): VioApi {
    if (!this.apiInstance) {
      const cfg = Configuration.get()
      this.apiInstance = createVioApi({ apiBase: cfg.apiBase, apiKey: cfg.apiKey })
    }
    return this.apiInstance
  }

  /**
   * Bootstrap — fetches client config and caches it. Dedupes in-flight
   * concurrent requests.
   *
   * A request that was started before the last init() (Vev starts with the key
   * the browser remembers, then the page's own key arrives) answers for a key
   * that is gone: it neither fills the cache nor arms the failure backoff, and
   * whoever awaited it gets the current configuration's bootstrap instead.
   */
  async bootstrap(): Promise<BootstrapResponse> {
    if (this.cachedBootstrap) return this.cachedBootstrap
    if (this.bootstrapPromise) return this.bootstrapPromise
    // Failure backoff: don't re-fire a request for 5s after a failure —
    // every cart mutation awaits bootstrap, so a dead endpoint would
    // otherwise add a failed round-trip per click.
    if (this.bootstrapFailedAt && Date.now() - this.bootstrapFailedAt < 5_000) {
      throw new Error('[Vio] bootstrap recently failed — backing off')
    }
    const generation = this.generation
    const fromApi: Promise<BootstrapResponse> = this.api.bootstrap(Configuration.get().platform).then(
      (res) => {
        if (generation !== this.generation) return this.bootstrap()
        // Also when the snapshot answered first: the API's answer replaces it in place.
        this.adoptBootstrap(res)
        this.bootstrapFailedAt = 0
        // The slots that mounted before this answer can be declared now.
        if (this.slotsDirty) this.scheduleSlotDeclaration()
        // The surface's privacy mode, in case init's ask failed or expired.
        this.preloadPrivacyMode()
        return res
      },
      (err) => {
        if (generation !== this.generation) return this.bootstrap()
        // The snapshot's bootstrap stands: no backoff, the page already has one.
        if (!this.cachedBootstrap) this.bootstrapFailedAt = Date.now()
        throw err
      },
    )
    // The CDN snapshot's bootstrap (snapshot.ts), when it comes first: the
    // page goes on with it while the API's is on its way.
    const fromSnapshot = this.snapshotBootstrap().then((res) => {
      if (!res || generation !== this.generation) return null
      if (!this.cachedBootstrap) {
        this.adoptBootstrap(res)
        if (this.slotsDirty) this.scheduleSlotDeclaration()
      }
      return this.cachedBootstrap
    })
    const promise: Promise<BootstrapResponse> = new Promise<BootstrapResponse>((resolve, reject) => {
      let done = false
      let apiFailed = false
      let apiError: unknown = null
      let snapshotDone = false
      fromSnapshot.then(
        (res) => {
          snapshotDone = true
          if (done) return
          if (res) {
            done = true
            resolve(res)
          } else if (apiFailed) {
            done = true
            reject(apiError)
          }
        },
        () => {
          snapshotDone = true
          if (!done && apiFailed) {
            done = true
            reject(apiError)
          }
        },
      )
      fromApi.then(
        (res) => {
          if (done) return
          done = true
          resolve(res)
        },
        (err) => {
          apiFailed = true
          apiError = err
          if (done) return
          if (snapshotDone) {
            done = true
            reject(err)
          }
        },
      )
    }).finally(() => {
      // Only clear our own slot: after a re-init it may hold the new request.
      if (this.bootstrapPromise === promise) this.bootstrapPromise = null
    })
    this.bootstrapPromise = promise
    return promise
  }

  get bootstrapCache(): BootstrapResponse | null {
    return this.cachedBootstrap
  }

  /** A bootstrap becomes the page's: when it arrived, the channels it lists, and the tab-visible refresh. */
  private adoptBootstrap(res: BootstrapResponse): void {
    this.cachedBootstrap = res
    this.bootstrapAt = Date.now()
    try {
      const ids = new Set<number>()
      const add = (s: unknown) => {
        const id = toSponsorId((s as { id?: unknown } | null | undefined)?.id)
        if (id !== undefined) ids.add(id)
      }
      add(res?.primarySponsor)
      if (Array.isArray(res?.secondarySponsors)) res.secondarySponsors.forEach(add)
      if (Array.isArray(res?.campaigns)) {
        for (const c of res.campaigns) {
          if (!c || typeof c !== 'object') continue
          add(c.primarySponsor)
          if (Array.isArray(c.secondarySponsors)) c.secondarySponsors.forEach(add)
        }
      }
      for (const id of ids) {
        for (const { sponsor } of sellingBlocksIn(res, id)) {
          const channel = channelIdOf(sponsor.commerce.channelId)
          if (channel !== undefined) this.seenChannels.set(`${id}:${channel}`, sponsor)
        }
      }
    } catch {
      /* the memory of channels is a convenience */
    }
    // The campaigns' discounts (per campaign and sponsor): the carts follow
    // them when this bootstrap is the configuration's first, or changed them.
    const codes = bootstrapDiscountRefs(res)
    if (codes !== this.campaignCodes) {
      this.campaignCodes = codes
      this.settleCampaignCodes()
    }
    this.hookVisibility()
  }

  /**
   * The bootstrap is cached for the page's life, but a tab can stay open for
   * days: when it becomes visible again and the cached one is older than
   * five minutes, it is fetched again (new campaigns, channels). The old one
   * stays until the new one arrives — and stays if the refresh fails. Carts
   * keep their lines; a cart whose channel the new bootstrap no longer lists
   * is moved to the current channel the next time it is used (CartManager),
   * and an open checkout keeps paying with the key of its own channel.
   */
  private hookVisibility(): void {
    if (this.visibilityHooked) return
    if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return
    this.visibilityHooked = true
    document.addEventListener('visibilitychange', () => {
      try {
        if (document.visibilityState === 'visible') void this.refreshStaleBootstrap()
      } catch {
        /* never breaks the page */
      }
    })
  }

  /** Fetch the bootstrap again when the cached one is older than `maxAgeMs`; never throws, never clears the cache. */
  private refreshStaleBootstrap(maxAgeMs: number = BOOTSTRAP_MAX_AGE_MS): Promise<void> {
    try {
      if (this.bootstrapRefresh) return this.bootstrapRefresh
      if (!this.cachedBootstrap || this.bootstrapPromise || !Configuration.isInitialized) return Promise.resolve()
      const now = Date.now()
      if (now - this.bootstrapAt < maxAgeMs) return Promise.resolve()
      if (this.bootstrapRefreshFailedAt && now - this.bootstrapRefreshFailedAt < BOOTSTRAP_REFRESH_BACKOFF_MS) {
        return Promise.resolve()
      }
      const generation = this.generation
      const refresh: Promise<void> = this.api
        .bootstrap(Configuration.get().platform)
        .then(
          (res) => {
            // Another key's answer, or nothing usable: the cached one stands.
            if (generation !== this.generation || !res || typeof res !== 'object') return
            this.adoptBootstrap(res)
            this.bootstrapRefreshFailedAt = 0
            if (this.slotsDirty) this.scheduleSlotDeclaration()
          },
          () => {
            if (generation === this.generation) this.bootstrapRefreshFailedAt = Date.now()
          },
        )
        .finally(() => {
          if (this.bootstrapRefresh === refresh) this.bootstrapRefresh = null
        })
      this.bootstrapRefresh = refresh
      return refresh
    } catch {
      return Promise.resolve()
    }
  }

  /**
   * Who a sponsor is to a shopper — `{ id, name, logoUrl, avatarUrl }` — by
   * the ONE rule every element uses (`sponsorIdentityFrom`): the live
   * bootstrap's sponsor blocks (the config's primary and secondaries, then
   * every `campaigns[]` primary and secondaries, first match); when the
   * bootstrap does not know the id (not loaded yet, a redirect return), what
   * this tab remembered of the checkout (`opts.checkoutId`, else the latest
   * checkout of that sponsor), then the cart's `sponsorName`. With only
   * `opts.checkoutId`, the sponsor is the one remembered for that checkout.
   * In a checkout pass the CHECKOUT's sponsor — never the page's
   * attribution. URLs as given; an empty logo is `null`. `null` when nothing
   * names it. Pure over local state, never throws.
   */
  sponsorIdentity(
    sponsorId?: number | string | null,
    opts: { checkoutId?: string | null } = {},
  ): SponsorIdentity | null {
    try {
      // The memory is read only when needed: the bootstrap usually answers.
      let memo: RememberedCheckoutSponsor | null | undefined
      const memoOfCheckout = () => (memo === undefined ? (memo = rememberedCheckoutSponsor(opts?.checkoutId ?? undefined)) : memo)
      const id = toSponsorId(sponsorId) ?? memoOfCheckout()?.sponsorId
      if (id === undefined) return null
      const fromBootstrap = sponsorIdentityFrom(this.cachedBootstrap, id)
      if (fromBootstrap) return fromBootstrap
      const ofCheckout = memoOfCheckout()
      const remembered =
        (ofCheckout && ofCheckout.sponsorId === id && (ofCheckout.name || ofCheckout.logoUrl) ? ofCheckout : null) ??
        rememberedSponsor(id)
      if (remembered) {
        return { id, name: remembered.name, logoUrl: remembered.logoUrl, avatarUrl: null }
      }
      const cartName = this.cart.getCart(id)?.sponsorName
      const name = typeof cartName === 'string' ? cartName.trim() : ''
      return name ? { id, name, logoUrl: null, avatarUrl: null } : null
    } catch {
      return null
    }
  }

  /**
   * The block a sponsor sells with — its `commerce.apiKey` and `channelId` —
   * by the rule one article = one campaign = one channel = one sponsor (see
   * `sponsorCommerceIn`): `ctx.channelId` → that channel's block only (a cart
   * created on a channel is only called with its key); else the campaign in
   * context — `ctx.campaignId` candidates (the click's, the element's
   * `vio-campaign`, an ancestor's `data-vio-campaign`), then
   * `Vio.init({ campaignId })` — when the sponsor takes part in it; else the
   * sponsor's first block that sells (the behaviour before). `campaignId:
   * null` means no campaign at all, not even `Vio.init`'s. `retired: true`
   * also answers a channel the current bootstrap no longer lists with the
   * block this page saw for it (an open checkout after a bootstrap refresh).
   * Blocks with `commerce: null` are skipped. `null` when none; never throws.
   */
  sponsorCommerce(
    sponsorId: number | string | null | undefined,
    ctx: SponsorCommerceContext & { retired?: boolean } = {},
  ): SellingSponsor | null {
    try {
      const id = toSponsorId(sponsorId)
      if (id === undefined) return null
      const channel = channelIdOf(ctx?.channelId)
      if (channel !== undefined) {
        const listed = sponsorCommerceIn(this.cachedBootstrap, id, { channelId: channel })
        if (listed) return listed
        return ctx.retired ? this.seenChannels.get(`${id}:${channel}`) ?? null : null
      }
      const campaignId = ctx?.campaignId === null ? [] : this.pageCampaignCandidates(ctx?.campaignId)
      return sponsorCommerceIn(this.cachedBootstrap, id, { campaignId }) ?? null
    } catch {
      return null
    }
  }

  /**
   * The brand's automatic promotion a product shows now (ADR-0044): of the
   * sponsor's selling block — chosen as `sponsorCommerce` chooses it (`ctx`:
   * the campaign in context, or the cart's channel) — the live one
   * (`[startsAt, endsAt)` by this browser's clock) whose products include
   * `productId`, for the page's market (`markets`) and, when given, the
   * product's currency (`quantity`, units bought at once, hides nothing: its
   * `maxQuantity` is how many units it discounts, the cheapest first); the
   * largest percentage when there are several.
   * `null` before the bootstrap or when none. What the cards and the product
   * page draw their badge and promotion price from — a host drawing its own
   * cards asks the same, and works the price out with `promotionUnitPrice`.
   * Never throws.
   */
  livePromotion(
    sponsorId: number | string | null | undefined,
    productId: number | string | null | undefined,
    ctx: SponsorCommerceContext & { currency?: string; now?: number; quantity?: number } = {},
  ): SponsorPromotion | null {
    try {
      const block = this.sponsorCommerce(sponsorId, ctx)
      const promotions = sponsorPromotionsOf(block?.commerce?.promotions)
      if (promotions.length === 0) return null
      return livePromotionFor(promotions, productId, {
        now: ctx.now,
        country: getGlobalCountryCode(),
        currency: ctx.currency,
        quantity: ctx.quantity,
      })
    } catch {
      return null
    }
  }

  /**
   * The products of a sponsor's selling channel the page already has — the
   * CDN snapshot's (fresh, for the page's market) and those the SDK's
   * commerce client loaded for that channel's key on this page load. Never
   * asks for anything: what the unlock suggestions under a promotion's hint
   * are chosen from (ADR-0045). `[]` when there are none. Never throws.
   */
  channelProducts(
    sponsorId: number | string | null | undefined,
    ctx: SponsorCommerceContext & { retired?: boolean } = {},
  ): Product[] {
    try {
      const key = this.sponsorCommerce(sponsorId, ctx)?.commerce?.apiKey
      if (!key) return []
      const byId = new Map<number, Product>()
      const target = this.snapshotTarget()
      const state = target ? snapshotState(target) : { status: 'none' as const }
      if (state.status === 'ready') {
        const snap = state.snapshot
        const channel = snap.channelOfKey.get(key)
        const pageMarket =
          snap.market.currency === getGlobalCurrency().toUpperCase() && snap.market.shippingCountryCode === getGlobalCountryCode().toUpperCase()
        if (channel !== undefined && pageMarket) {
          for (const [id, raw] of snap.products) {
            if (!snap.channelsOfProduct.get(id)?.has(channel)) continue
            if (raw && typeof raw === 'object' && 'price' in raw) byId.set(id, raw as Product)
          }
        }
      }
      for (const p of rememberedChannelProducts(key)) byId.set(Number(p.id), p)
      return [...byId.values()]
    } catch {
      return []
    }
  }

  /**
   * The promotions of a sponsor's selling block as the bootstrap lists them
   * (checked — see `sponsorPromotionsOf`), live or not; `[]` without any.
   */
  sponsorPromotions(
    sponsorId: number | string | null | undefined,
    ctx: SponsorCommerceContext & { retired?: boolean } = {},
  ): SponsorPromotion[] {
    try {
      return sponsorPromotionsOf(this.sponsorCommerce(sponsorId, ctx)?.commerce?.promotions)
    } catch {
      return []
    }
  }

  /**
   * Get a CommerceClient scoped to a sponsor (via bootstrap) — on the
   * channel of the campaign in context (`ctx.campaignId`, the element's
   * candidates first; see `sponsorCommerce`) or of `ctx.channelId`. Without
   * `ctx`, the page's campaign (`Vio.init`) when the sponsor takes part in
   * it, else the sponsor's first selling block, as before. Clients are kept
   * per sponsor and key. Throws if bootstrap hasn't been called or nothing of
   * the sponsor sells there.
   */
  commerceFor(sponsorId: number, ctx?: SponsorCommerceContext): CommerceClient {
    // Coacción a número: los web-components pasan sponsorId como string
    // (atributo), y la búsqueda compara contra el id numérico.
    sponsorId = Number(sponsorId) as number
    const sponsor = this.sponsorCommerce(sponsorId, ctx ?? {})
    if (!sponsor) {
      const channel = channelIdOf(ctx?.channelId)
      throw new Error(
        channel !== undefined
          ? `[Vio] Channel ${channel} of sponsor ${sponsorId} not found in bootstrap.`
          : `[Vio] Sponsor ${sponsorId} not found in bootstrap. Call Vio.bootstrap() first or pass commerce-key directly.`,
      )
    }
    const apiKey = sponsor.commerce.apiKey
    const cacheKey = `${sponsorId}:${apiKey}`
    const existing = this.commerceClients.get(cacheKey)
    if (existing) return existing
    const cfg = Configuration.get()
    const client = createCommerceClient({
      endpoint: cfg.graphQLBase,
      apiKey,
      productSource: this.snapshotSource(apiKey),
      // The lowest price of the last 30 days, only for a brand whose price display shows it (ADR-0046).
      wantLowestPrice: () => {
        const block = this.sponsorCommerce(sponsorId, ctx ?? {})
        return block?.commerce?.apiKey === apiKey && priceDisplayOf(block.commerce.priceDisplay)?.showLowest === true
      },
    })
    this.commerceClients.set(cacheKey, client)
    return client
  }

  /**
   * The brand's price display (ADR-0046) on a sponsor's selling block —
   * chosen as `sponsorCommerce` chooses it — when it is switched on in Vio;
   * `null` otherwise (prices as always). Never throws.
   */
  priceDisplay(
    sponsorId: number | string | null | undefined,
    ctx: SponsorCommerceContext & { retired?: boolean } = {},
  ): PriceDisplayConfig | null {
    try {
      return priceDisplayOf(this.sponsorCommerce(sponsorId, ctx)?.commerce?.priceDisplay)
    } catch {
      return null
    }
  }

  /**
   * The campaign's free shipping (ADR-0051) on a sponsor's selling block —
   * chosen as `sponsorCommerce` chooses it — when the campaign makes one of
   * the brand's shipping methods free: the method, its name and its
   * countries (`campaignFreeShippingAppliesIn` for the page's). `null`
   * otherwise. What the product page shows «Gratis frakt» from before the
   * brand's cart has a line; once it has one, the cart's answer counts.
   * Never throws.
   */
  campaignFreeShipping(
    sponsorId: number | string | null | undefined,
    ctx: SponsorCommerceContext & { retired?: boolean } = {},
  ): CampaignFreeShipping | null {
    try {
      return campaignFreeShippingOf(this.sponsorCommerce(sponsorId, ctx)?.commerce?.freeShipping)
    } catch {
      return null
    }
  }

  /**
   * What the page's campaign offers a brand's shopper before the brand's cart
   * has a line (`campaign-offer.ts`): whether its codes give a gift or free
   * shipping to any cart of the brand, and when the campaign ends. The
   * campaign is the one whose code goes on that brand's cart on this page —
   * the page's elements' campaigns, then `Vio.init({ campaignId })`, else the
   * default one — so nothing is promised that this page's cart would not
   * get. `null` before the bootstrap or when no such campaign has the
   * sponsor. Never throws.
   */
  campaignOffer(sponsorId: number | string | null | undefined): CampaignOffer | null {
    try {
      const id = toSponsorId(sponsorId)
      if (id === undefined || !this.cachedBootstrap) return null
      return campaignOfferFor(this.cachedBootstrap, id, this.pageCampaignCandidates(documentCampaignHints()))
    } catch {
      return null
    }
  }

  /** Get a CommerceClient using an explicit commerce apiKey (skip bootstrap). */
  commerceWithKey(commerceApiKey: string): CommerceClient {
    const cfg = Configuration.get()
    return createCommerceClient({
      endpoint: cfg.graphQLBase,
      apiKey: commerceApiKey,
      productSource: this.snapshotSource(commerceApiKey),
    })
  }

  // MARK: - CDN snapshot (snapshot.ts)

  /** Where this configuration's snapshot is: its key, environment and platform; null when it is not read. */
  private snapshotTarget(): { apiKey: string; environment: Environment; platform: string } | null {
    try {
      if (!Configuration.isInitialized) return null
      const cfg = Configuration.get()
      if (cfg.snapshot === false) return null
      return { apiKey: cfg.apiKey, environment: cfg.environment, platform: cfg.platform }
    } catch {
      return null
    }
  }

  /**
   * While the CDN snapshot is still loading, a promise that settles once it
   * has arrived (or failed, timed out or was old); null when it is not
   * loading. What is drawn from its products before then — the prices on a
   * host's cards — draws once more when it settles: its `vio:snapshot` event
   * fires a few microtasks before the snapshot can be read. Never throws.
   */
  whenSnapshotSettles(): Promise<void> | null {
    try {
      const target = this.snapshotTarget()
      if (!target) return null
      const state = snapshotState(target)
      if (state.status !== 'pending') return null
      return state.promise.then(
        () => undefined,
        () => undefined,
      )
    } catch {
      return null
    }
  }

  /** Start loading the snapshot and open the connections the first paint needs. Never throws. */
  private startSnapshot(): void {
    try {
      const cfg = Configuration.get()
      preconnect([
        { href: cfg.apiBase, cors: true },
        { href: cfg.graphQLBase, cors: true },
        ...(cfg.snapshot === false ? [] : [{ href: ENVIRONMENT_URLS[cfg.environment].snapshotBase, cors: false }]),
      ])
      const target = this.snapshotTarget()
      if (!target) return
      // A reel about to show its first frame goes first on the connection
      // (connection.ts): the snapshot starts when it lets go. Until then the
      // bootstrap and the products come from the API, as without a snapshot.
      this.holdForWaitingReel()
      const generation = this.generation
      whenConnectionFree(() => {
        if (generation === this.generation) void startSnapshot(target)
      })
    } catch {
      /* the snapshot is a shortcut, never a requirement */
    }
  }

  /**
   * A `<vio-reel>` already in the page whose code has not been registered yet
   * (the host called `Vio.init()` before importing the UI): its place on the
   * connection is kept for a moment, until it mounts and holds it itself.
   */
  private holdForWaitingReel(): void {
    try {
      if (typeof document === 'undefined' || typeof customElements === 'undefined') return
      if (customElements.get('vio-reel')) return
      if (document.querySelector('vio-reel:not([no-autoplay]):not([preview])')) holdConnection(1500)
    } catch {
      /* a preference, never a requirement */
    }
  }

  /**
   * The products a commerce key's `getByIds` may answer from the snapshot:
   * now when it has arrived, a promise while it loads, null when there is
   * none or it cannot answer for them all (see `snapshotProducts`).
   */
  private snapshotSource(commerceKey: string): ProductSource {
    return (query) => {
      const target = this.snapshotTarget()
      if (!target) return null
      const state = snapshotState(target)
      const ask = { commerceKey, ...query }
      if (state.status === 'ready') return snapshotProducts(state.snapshot, ask) as Product[] | null
      if (state.status === 'pending') {
        return state.promise.then((snapshot) => (snapshot ? (snapshotProducts(snapshot, ask) as Product[] | null) : null))
      }
      return null
    }
  }

  /** The snapshot's bootstrap for this configuration: at once when it has arrived, when it does while loading, null when there is none. */
  private snapshotBootstrap(): Promise<BootstrapResponse | null> {
    try {
      const target = this.snapshotTarget()
      if (!target) return Promise.resolve(null)
      const state = snapshotState(target)
      const configOf = (c: unknown): BootstrapResponse | null =>
        c && typeof c === 'object' ? (c as BootstrapResponse) : null
      if (state.status === 'ready') return Promise.resolve(configOf(state.snapshot.config))
      if (state.status === 'pending') return state.promise.then((s) => (s ? configOf(s.config) : null), () => null)
      return Promise.resolve(null)
    } catch {
      return Promise.resolve(null)
    }
  }

  // MARK: - Slots (ADR-0027 / ADR-0034)

  /**
   * Declare this page's slots to the campaigns service
   * (`POST /v2/mobile/components/manifest`, `mode: 'merge'`, the init
   * platform). Best-effort: it NEVER throws — a failure is logged and resolves
   * `null`. The same set is not re-posted from this browser for 24 h unless
   * `force` (then `null` also means "skipped, already declared"). Ids are
   * trimmed, cut at 100 chars, deduped; empties are dropped.
   */
  async declareSlots(
    slots: ReadonlyArray<SlotInput>,
    opts: { force?: boolean } = {},
  ): Promise<ManifestResult | null> {
    let storageKey: string | undefined
    let keys: string[] = []
    let now = Date.now()
    try {
      const all = normalizeSlotLocations(slots)
      if (all.length === 0) return null
      if (!Configuration.isInitialized) {
        warn('declareSlots() before Vio.init() — nothing declared')
        return null
      }
      const cfg = Configuration.get()
      storageKey = slotDeclarationStorageKey(cfg.platform, cfg.apiKey)
      now = Date.now()
      // The page's campaign goes top-level; a location names its own only when
      // it differs from the page's (ADR-0034, amendment 3).
      const pageCampaignId = cfg.campaignId
      for (const l of all) {
        if (l.campaignId !== undefined && l.campaignId === pageCampaignId) delete l.campaignId
      }
      // Per id, not per set: only what this browser has not declared (under
      // this name and campaign) in the last 24 h goes out — a multi-page site
      // declares each page's new ids once, a renamed block or a page that
      // changed campaign again, a failed attempt after 1 h.
      const memory = readSlotDeclaration(storageKey)
      const keyOf = (l: ManifestLocation) => slotDeclarationKey(l, pageCampaignId)
      const pending = new Set(pendingSlotKeys(memory, all.map(keyOf), now))
      let locations = opts.force ? all : all.filter((l) => pending.has(keyOf(l)))
      if (locations.length === 0) return null
      if (locations.length > MAX_LOCATIONS_PER_DECLARATION) {
        if (!this.warnedLocationCap) {
          this.warnedLocationCap = true
          warn(
            `declareSlots(): ${locations.length} slots on one page — only the first ${MAX_LOCATIONS_PER_DECLARATION} are declared`,
          )
        }
        locations = locations.slice(0, MAX_LOCATIONS_PER_DECLARATION)
      }
      keys = locations.map(keyOf)
      if (!opts.force && this.declarationsThisLoad >= MAX_DECLARATIONS_PER_LOAD) {
        if (!this.warnedDeclarationCap) {
          this.warnedDeclarationCap = true
          warn(
            `declareSlots(): already ${MAX_DECLARATIONS_PER_LOAD} manifests this page load — further ones are skipped (force: true to override)`,
          )
        }
        return null
      }
      this.declarationsThisLoad++
      const result = await this.api.declareManifest({
        platform: cfg.platform,
        mode: 'merge',
        locations,
        ...(pageCampaignId !== undefined ? { campaignId: pageCampaignId } : {}),
      })
      this.reportAssignments(result, locations, pageCampaignId, cfg.debug)
      // A server that predates `mode` drops the field, answers 200 without it
      // and REPLACES (it deprecates the other pages' slots). Only a declaration
      // the server confirms as merged is remembered for 24 h — a replace is
      // remembered for 1 h, so the next load (not every view) tries again,
      // and succeeds once the server is updated. A location whose campaign the
      // micro did not take up (no `assignment` at all — an older micro — or
      // `none` for a campaign the bootstrap lists as active) is remembered for
      // 1 h too, so the page's campaign lands once the micro is updated.
      if (result?.mode === 'merge') {
        const unhandled = this.campaignNotTakenUp(result, locations, pageCampaignId)
        const settled = keys.filter((k) => !unhandled.has(k))
        let next = rememberSlotKeys(memory, settled, now)
        if (unhandled.size > 0) next = rememberSlotKeys(next, [...unhandled], failedAt(now))
        writeSlotDeclaration(storageKey, next)
      } else {
        writeSlotDeclaration(storageKey, rememberSlotKeys(memory, keys, failedAt(now)))
        warn(
          'slots declared but the server ignored mode=merge (old server); not caching, will retry next load',
        )
      }
      return result
    } catch (err) {
      // Not retried for an hour: a failing micro must not get a POST per view.
      if (storageKey && keys.length > 0) {
        writeSlotDeclaration(storageKey, rememberSlotKeys(readSlotDeclaration(storageKey), keys, failedAt(now)))
      }
      warn('declareSlots() failed —', err)
      return null
    }
  }

  /**
   * Register a slot present on the page (the `<vio-*>` elements call it with
   * their effective id — the host's `vio-slot` or the auto-generated one —
   * the optional display name, and the element's own campaign when it has
   * one: `vio-campaign` or an ancestor's `data-vio-campaign`). The registry is
   * declared ONCE, debounced, after the first successful bootstrap — and again
   * whenever a new id, display name, campaign or kind appears. A `displayName` /
   * `campaignId` given later for an id already registered replaces the one
   * kept; `undefined` leaves it alone. The third argument is the campaign id
   * (as before) or `{ campaignId?, kind? }`, and a fourth `{ kind? }` may
   * follow a positional campaign — the elements call
   * `registerSlot(id, name, campaignId, { kind })` so a facade from an older
   * bundle, which reads only three arguments, still gets the campaign. `kind`
   * is what kind of element holds the slot (`card` | `carousel` | `detail`);
   * the FIRST kind an id gets stays (the cards a carousel renders share its
   * id: the slot is the carousel's). The returned function unregisters;
   * removal never re-declares.
   */
  registerSlot(
    name: string,
    displayName?: string,
    campaignIdOrOptions?: number | string | null | RegisterSlotOptions,
    options?: RegisterSlotOptions,
  ): () => void {
    const id = normalizeSlotId(name)
    if (!id) return () => {}
    const label = typeof displayName === 'string' && displayName.trim() ? displayName.trim() : undefined
    const positional: RegisterSlotOptions =
      campaignIdOrOptions !== null && typeof campaignIdOrOptions === 'object'
        ? campaignIdOrOptions
        : { campaignId: campaignIdOrOptions }
    const merged: RegisterSlotOptions = { ...positional, ...(options ?? {}) }
    const campaign = toCampaignId(merged.campaignId) // invalid (0, -5, 'x') = absent: leaves the kept one alone
    const kind = normalizeSlotKind(merged.kind)
    const entry = this.slotRegistry.get(id)
    let changed = false
    if (!entry) {
      this.slotRegistry.set(id, { count: 1, displayName: label, campaignId: campaign, kind })
      changed = true
    } else {
      entry.count++
      if (label !== undefined && label !== entry.displayName) {
        entry.displayName = label
        changed = true
      }
      if (campaign !== undefined && campaign !== entry.campaignId) {
        entry.campaignId = campaign
        changed = true
      }
      if (kind !== undefined && entry.kind === undefined) {
        entry.kind = kind
        changed = true
      }
    }
    if (changed) {
      this.slotsDirty = true
      if (this.cachedBootstrap) this.scheduleSlotDeclaration()
    }
    let released = false
    return () => {
      if (released) return
      released = true
      const current = this.slotRegistry.get(id)
      if (!current) return
      if (current.count <= 1) this.slotRegistry.delete(id)
      else current.count--
    }
  }

  /**
   * The campaign a slot shows now, from the last bootstrap: its assigned and
   * open campaign for the init platform, else the surface's default. With no
   * slot, the default. `null` before the bootstrap. See `resolveSlotCampaign`.
   */
  campaignForSlot(
    slot?: string | null,
    hint?: { campaignId?: CampaignHint; sponsorId?: number | string | null },
  ): BootstrapCampaignEntry | null {
    const config = Configuration.isInitialized ? Configuration.get() : undefined
    return resolveSlotCampaign(
      this.cachedBootstrap,
      slot ?? null,
      Date.now(),
      config?.platform,
      this.pageCampaignCandidates(hint?.campaignId),
      toNumber(hint?.sponsorId),
    )
  }

  /**
   * The reel experience Vio put in a slot, from the last bootstrap (ADR-0042
   * point 4); `null` when there is none or before the bootstrap. A
   * `<vio-reel>` shows it in place of the `experience-id` its page carries.
   */
  experienceForSlot(slot?: string | null): number | null {
    const config = Configuration.isInitialized ? Configuration.get() : undefined
    return findSlotExperienceId(this.cachedBootstrap, slot ?? null, Date.now(), config?.platform)
  }

  /** The page-campaign candidates in precedence order: the element's (own, ancestor), then `Vio.init`'s. */
  private pageCampaignCandidates(hint: CampaignHint): number[] {
    const config = Configuration.isInitialized ? Configuration.get() : undefined
    return campaignCandidates([...(Array.isArray(hint) ? hint : [hint]), config?.campaignId])
  }

  /**
   * The campaign the PAGE belongs to (`Vio.init({ campaignId })`, ADR-0034
   * amendment 3), as the last bootstrap lists it — only when it is there and
   * active; `null` otherwise (no page campaign, paused, unknown, no bootstrap).
   */
  pageCampaign(): BootstrapCampaignEntry | null {
    const config = Configuration.isInitialized ? Configuration.get() : undefined
    return activeCampaignEntry(this.cachedBootstrap, config?.campaignId)
  }

  /**
   * THE attribution helper — the SDK elements, Vev and Replit all use this
   * one. For a place (`slot`): the campaign it shows right now
   * (`campaignForSlot`: its assignment, else the surface's default) as
   * `campaignId` + that campaign's primary sponsor as `sponsorId`, plus the
   * page's content (`content()`). Pure, never throws; `{}` before the
   * bootstrap, except the content.
   *
   * `hint.sponsorId` — when the caller already knows the sponsor (a card with
   * `sponsor-id`) it is kept as `sponsorId`, and the campaign follows the same
   * cascade analytics uses (slot assignment → page campaign → the sponsor's
   * active campaign → default), so what the cart remembers matches what the
   * events say — the page campaign applies there only when that sponsor takes
   * part in it. `hint.campaignId` — the element's own page campaign
   * candidates (`vio-campaign`, an ancestor's `data-vio-campaign`), ahead of
   * `Vio.init`'s; an unusable one falls through to the next; `0` = unset.
   */
  attribution(
    slot?: string | null,
    hint?: { sponsorId?: number | string; campaignId?: CampaignHint },
  ): Attribution {
    const out: Attribution = {}
    try {
      const name = normalizeSlotId(slot)
      if (name) out.slot = name
      const boot = this.cachedBootstrap
      const hinted = toNumber(hint?.sponsorId)
      const pageCampaignId = this.pageCampaignCandidates(hint?.campaignId)
      if (boot) {
        if (hinted !== undefined) {
          const campaignId = resolveCampaignId({ slot: name || undefined, sponsorId: hinted }, boot, {
            pageCampaignId,
          })
          if (campaignId !== undefined) out.campaignId = campaignId
          out.sponsorId = hinted
        } else {
          const campaign = this.campaignForSlot(name || null, { campaignId: pageCampaignId })
          const campaignId = toNumber(campaign?.id)
          if (campaignId !== undefined) out.campaignId = campaignId
          // No active campaign on the surface (`campaign: null`): the page
          // still sells, with the sponsor of the surface's channel and no
          // campaign (campaigns micro, 21/10).
          const sponsorId = campaign ? toNumber(campaign.primarySponsor?.id) : toNumber(boot.primarySponsor?.id)
          if (sponsorId !== undefined) out.sponsorId = sponsorId
        }
      } else if (hinted !== undefined) {
        out.sponsorId = hinted
      }
      const content = this.content()
      if (content.id) out.contentId = content.id
      if (content.title) out.contentTitle = content.title
      if (content.url) out.contentUrl = content.url
    } catch {
      /* attribution never breaks a render or a click */
    }
    return out
  }

  /**
   * What the surface answered and is still believed: `standard` / `minimal`
   * for the configuration; `unknown` for a minute after a timeout or a
   * failure (then it is asked again). `null` = nothing believed.
   */
  private believedSurfaceMode(): PrivacyAnswer | null {
    const answer = this.surfaceMode
    if (!answer) return null
    if (answer.mode !== 'unknown') return answer.mode
    return Date.now() - answer.at < PRIVACY_UNKNOWN_TTL_MS ? 'unknown' : null
  }

  /**
   * Ask the surface its privacy mode (`GET /v2/mobile/surface`), once —
   * started at `init()` and again by `bootstrap()`, never by the payment
   * path, which only reads what is known (`privacyModeNow`). Resolves what
   * was learnt within 1.5 s: the mode; `standard` for a service that predates
   * the endpoint (404) or a surface that names none; `unknown` for a word the
   * SDK does not know, a timeout or any other failure — believed for a
   * minute, then asked again. An answer that arrives after the cap still
   * lands for the next step. Never throws.
   */
  preloadPrivacyMode(): Promise<PrivacyAnswer> {
    try {
      if (this.surfaceRequest) return this.surfaceRequest
      const believed = this.believedSurfaceMode()
      if (believed) return Promise.resolve(believed)
      if (!Configuration.isInitialized) return Promise.resolve('unknown')
      const now = Date.now()
      if (Configuration.get().privacyMode === 'minimal') {
        this.surfaceMode = { mode: 'minimal', at: now }
        return Promise.resolve('minimal')
      }
      const generation = this.generation
      const learnt = (mode: PrivacyAnswer) => {
        // An older key's answer is not this surface's.
        if (generation !== this.generation) return
        // A real answer after a timeout replaces the "unknown"; never the other way round.
        if (mode === 'unknown' && this.surfaceMode && this.surfaceMode.mode !== 'unknown') return
        this.surfaceMode = { mode, at: Date.now() }
      }
      const asked: Promise<PrivacyAnswer> = this.api.surface().then(
        (res) => privacyModeOfSurface(res),
        (err: unknown) => (err instanceof VioApiError && err.status === 404 ? 'standard' : 'unknown'),
      )
      let timer: ReturnType<typeof setTimeout> | undefined
      const capped = new Promise<PrivacyAnswer>((resolve) => {
        timer = setTimeout(() => resolve('unknown'), PRIVACY_MODE_TIMEOUT_MS)
      })
      const request: Promise<PrivacyAnswer> = Promise.race([asked, capped]).then((mode) => {
        clearTimeout(timer)
        learnt(mode)
        if (this.surfaceRequest === request) this.surfaceRequest = null
        return mode
      })
      // The late answer, if the cap won.
      void asked.then((mode) => {
        clearTimeout(timer)
        learnt(mode)
      })
      this.surfaceRequest = request
      return request
    } catch {
      return Promise.resolve('unknown')
    }
  }

  /**
   * How much of the visit the order attribution may carry (ADR-0035): the
   * surface's privacy mode, as known RIGHT NOW, without waiting —
   * `Vio.init({ privacyMode: 'minimal' })` when the host says so, else what
   * the bootstrap says of the surface, else what the surface answered to the
   * ask `init()` started (`preloadPrivacyMode`), else the host's `standard`
   * once the surface could not tell. `unknown` while nothing is known: then
   * the page, the slot and the entry stay off what goes to Commerce, because
   * what can reveal which screen someone was on, and why, is only sent when
   * the surface is known to allow it. The payment path reads this one.
   */
  privacyModeNow(): PrivacyAnswer {
    try {
      const config = Configuration.isInitialized ? Configuration.get() : undefined
      if (config?.privacyMode === 'minimal') return 'minimal'
      const fromBootstrap = privacyModeOf(this.cachedBootstrap?.surface?.privacyMode)
      if (fromBootstrap) return fromBootstrap
      if (!config) return 'unknown'
      const believed = this.believedSurfaceMode()
      if (believed === 'standard' || believed === 'minimal') return believed
      // Nothing believed, nothing asked: ask now for the next time.
      if (!believed) this.preloadPrivacyMode()
      // The host's word stands in only once the surface could not tell.
      return believed === 'unknown' ? (config.privacyMode ?? 'unknown') : 'unknown'
    } catch {
      return 'unknown'
    }
  }

  /**
   * `privacyModeNow`, but waiting for the ask in flight when there is one
   * (at most its 1.5 s cap) — for the cart's lines, which are not the
   * payment path. Never throws.
   */
  async privacyMode(): Promise<PrivacyAnswer> {
    try {
      const now = this.privacyModeNow()
      if (now !== 'unknown') return now
      if (!this.surfaceRequest) return 'unknown'
      const asked = await this.surfaceRequest
      if (asked !== 'unknown') return asked
      const config = Configuration.isInitialized ? Configuration.get() : undefined
      return config?.privacyMode ?? 'unknown'
    } catch {
      return 'unknown'
    }
  }

  /**
   * The attribution of the order a sponsor's cart is about to become
   * (ADR-0035 phase B) — what `CreateCheckout` / `UpdateCheckout` send as
   * `attribution` and shopcart writes on the order: the surface (its SDK
   * key), the campaign of the order — always one the cart's sponsor takes part
   * in (`orderCampaign`: the cart lines' own campaign, else the page's;
   * without one, the campaign that explains most units of the cart under the
   * same rule `purchase` is split by — `cartSlices`) and, on a surface KNOWN to be `standard`
   * (`privacyModeNow`), the page (`content()`'s url as origin + path, and
   * title) and where the session came in: the landing the session REMEMBERS
   * (`storedLanding`, else the one analytics resolved on this page) — never
   * the page the shopper pays on taken for a landing. Synchronous: nothing
   * on the way to a payment waits for it. snake_case, capped to Commerce's
   * limits. `undefined` when there is nothing to say; never throws.
   */
  orderAttribution(sponsorId?: number): CheckoutAttributionWire | undefined {
    try {
      const config = Configuration.isInitialized ? Configuration.get() : undefined
      const content = this.content()
      const sponsor = toSponsorId(sponsorId)
      const belongs = (campaignId: number | undefined) =>
        campaignId === undefined || campaignTakesSponsor(this.cachedBootstrap, campaignId, sponsor)
      return checkoutAttributionOf({
        surfaceKey: config?.apiKey,
        pageCampaignId: this.orderCampaign(sponsor),
        // The fallback campaign of the slices, too, only when it is the sponsor's.
        slices: this.cartSlices(sponsorId).filter((slice) => belongs(slice.campaignId)),
        content: { url: content.url, title: content.title },
        landing: this.rememberedLanding(),
        privacyMode: this.privacyModeNow(),
      })
    } catch {
      return undefined
    }
  }

  /**
   * The campaign an order of `sponsorId` is credited to — one article = one
   * campaign = one sponsor, so it is always one the sponsor takes part in:
   * the campaign the cart's own lines were added from (their origins; the one
   * that explains most units), else the page's — the elements' campaigns on
   * the page (`vio-campaign` / `data-vio-campaign`, in document order), then
   * `Vio.init({ campaignId })` — the first one active with that sponsor.
   * `undefined` when neither says one (the slices then decide). Without a
   * sponsor, the page's campaign as before.
   */
  private orderCampaign(sponsorId: number | undefined): number | undefined {
    const boot = this.cachedBootstrap
    if (sponsorId !== undefined) {
      const lines: CartLineItem[] = [...(this.cart.getCart(sponsorId)?.items ?? [])]
      const fromLines = dominantCampaignOf(
        cartSlicesFrom(lines, () => undefined).filter(
          (slice) => slice.campaignId !== undefined && campaignTakesSponsor(boot, slice.campaignId, sponsorId),
        ),
      )
      if (fromLines !== undefined) return fromLines
    }
    return toNumber(activeCampaignEntry(boot, this.pageCampaignCandidates(documentCampaignHints()), sponsorId)?.id)
  }

  /** The landing the session remembers: what the first page stored, else what analytics resolved on this page load (consent pending); null otherwise. */
  private rememberedLanding(): Landing | null {
    try {
      return storedLanding() ?? this.analyticsManager?.currentLanding ?? null
    } catch {
      return null
    }
  }

  /**
   * The cart split per campaign — the SAME rule `begin_checkout` / `purchase`
   * use, for hosts with their own analytics sink (Vev). Every unit of every
   * line goes to the campaign of its origin; units without one to the campaign
   * the current rule resolves for the line's sponsor (slot assignment → the
   * sponsor's active campaign → default); `slot` / `contentId` / `sponsorId`
   * only when they are the same for the whole slice; `value` with two
   * decimals; `slice` / `slices` number the parts. Pure over the current cart
   * (or over `opts.items`); `[]` when there is nothing.
   */
  cartSlices(sponsorId?: number, opts: { items?: CartLineItem[] } = {}): CartSlice[] {
    try {
      let lines: CartLineItem[] = []
      if (Array.isArray(opts.items)) {
        lines = opts.items.filter((i) => sponsorId === undefined || Number(i?.sponsorId) === Number(sponsorId))
      } else {
        this.cart.getAllCarts().forEach((state, id) => {
          if (sponsorId === undefined || id === Number(sponsorId)) lines.push(...state.items)
        })
      }
      const boot = this.cachedBootstrap
      return cartSlicesFrom(lines, (slot, lineSponsorId) =>
        resolveCampaignId({ slot, sponsorId: lineSponsorId }, boot),
      )
    } catch {
      return []
    }
  }

  /**
   * What the micro did with the page's campaign per slot (`assignment`):
   * `console.debug` when `Vio.init({ debug: true })`; a warning once per
   * slot when the dashboard's own assignment stands (only for a slot this
   * page actually sent a campaign for) and once per slot when this page moved
   * it from an earlier page assignment (`replaced`).
   */
  private reportAssignments(
    result: ManifestResult | null | undefined,
    sent: ReadonlyArray<ManifestLocation>,
    pageCampaignId: number | undefined,
    debug: boolean,
  ): void {
    const answered = Array.isArray(result?.locations) ? result.locations : []
    const campaignFor = (id: string) =>
      sent.find((l) => l.id === id)?.campaignId ?? pageCampaignId
    for (const l of answered) {
      if (!l || typeof l !== 'object' || !l.assignment) continue
      if (debug && typeof console !== 'undefined') console.debug('[Vio] slot', l.locationId, 'assignment:', l.assignment)
      const sentCampaign = campaignFor(l.locationId)
      if (sentCampaign === undefined) continue
      if (l.assignment === 'dashboard' && !this.warnedDashboardSlots.has(l.locationId)) {
        this.warnedDashboardSlots.add(l.locationId)
        warn(`slot ${l.locationId} is assigned from the dashboard; the page's campaign is ignored there`)
      }
      if (l.assignment === 'replaced' && !this.warnedReplacedSlots.has(l.locationId)) {
        this.warnedReplacedSlots.add(l.locationId)
        warn(`slot ${l.locationId} moved to campaign ${sentCampaign} by this page (it replaced an earlier page assignment)`)
      }
    }
  }

  /**
   * The memory keys of the sent locations whose campaign the micro did not
   * take up: every location when a campaign was sent and no answer carries
   * `assignment` (an older micro), or the ones answered `none` for a campaign
   * the bootstrap lists as active. They are remembered with the 1 h TTL.
   */
  private campaignNotTakenUp(
    result: ManifestResult | null | undefined,
    sent: ReadonlyArray<ManifestLocation>,
    pageCampaignId: number | undefined,
  ): Set<string> {
    const out = new Set<string>()
    const withCampaign = sent.filter((l) => (l.campaignId ?? pageCampaignId) !== undefined)
    if (withCampaign.length === 0) return out
    const answered = Array.isArray(result?.locations) ? result.locations : []
    const anyAssignment = answered.some((l) => l && typeof l === 'object' && !!l.assignment)
    for (const l of withCampaign) {
      const answer = answered.find((a) => a && a.locationId === l.id)
      const campaignId = l.campaignId ?? pageCampaignId
      const notTaken =
        !anyAssignment ||
        (answer?.assignment === 'none' && activeCampaignEntry(this.cachedBootstrap, campaignId) !== null)
      if (notTaken) out.add(slotDeclarationKey(l, pageCampaignId))
    }
    return out
  }

  private scheduleSlotDeclaration(): void {
    if (this.slotDeclareTimer) clearTimeout(this.slotDeclareTimer)
    this.slotDeclareTimer = setTimeout(() => {
      this.slotDeclareTimer = null
      this.slotsDirty = false
      void this.declareSlots(
        [...this.slotRegistry.entries()].map(([id, { displayName, campaignId, kind }]) => ({
          id,
          ...(displayName ? { displayName } : {}),
          ...(campaignId !== undefined ? { campaignId } : {}),
          ...(kind ? { kind } : {}),
        })),
      )
    }, SLOT_DECLARATION_DEBOUNCE_MS)
  }

  private findSponsor(sponsorId: number): Sponsor | undefined {
    // A sponsor may live only in a non-default campaign (the one a slot shows).
    return findSponsorIn(this.cachedBootstrap, sponsorId)
  }
}

/**
 * Whether a campaign is one the sponsor takes part in (primary or
 * secondary), as the bootstrap lists it — `campaigns[]`, or the default
 * campaign's top-level sponsors. A campaign the bootstrap does not list at
 * all cannot be checked and counts (an origin remembered from an earlier
 * page); without a sponsor every campaign does.
 */
function campaignTakesSponsor(
  boot: BootstrapResponse | null | undefined,
  campaignId: number,
  sponsorId: number | undefined,
): boolean {
  if (sponsorId === undefined || !boot) return true
  try {
    const listed = (Array.isArray(boot.campaigns) ? boot.campaigns : []).filter(
      (c): c is BootstrapCampaignEntry => !!c && typeof c === 'object' && toNumber(c.id) === campaignId,
    )
    if (listed.length > 0) return listed.some((c) => campaignSponsorIds(c).includes(sponsorId))
    if (toNumber(boot.campaign?.id) === campaignId) {
      const entry = defaultCampaignEntry(boot)
      return !!entry && campaignSponsorIds(entry).includes(sponsorId)
    }
    return true
  } catch {
    return true
  }
}

/** The campaigns the page's elements declare (`vio-campaign`, `data-vio-campaign`), in document order. */
function documentCampaignHints(): string[] {
  try {
    if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return []
    const out: string[] = []
    document.querySelectorAll('[vio-campaign], [data-vio-campaign]').forEach((el) => {
      const value = el.getAttribute('vio-campaign') || el.getAttribute('data-vio-campaign')
      if (value) out.push(value)
    })
    return out
  } catch {
    return []
  }
}

function warn(...args: unknown[]): void {
  if (typeof console !== 'undefined') console.warn('[Vio]', ...args)
}

/** The timestamp a failed attempt is remembered at: it expires after the 1 h failure TTL. */
function failedAt(now: number): number {
  return now - (SLOT_DECLARATION_TTL_MS - SLOT_DECLARATION_FAILURE_TTL_MS)
}


// Cross-bundle singleton. Some hosts (e.g. Vev) bundle each component into its
// own chunk, so a plain module-level instance would give EACH chunk its own
// `Vio` — separate cart + bootstrap cache. That breaks shared state (one chunk
// bootstraps, another reads an empty cache → "Sponsor not found"). Anchoring the
// facade on `globalThis` means every copy resolves to the SAME instance within a
// page. SSR-safe: `globalThis` exists in Node too.
const _vioGlobal = globalThis as unknown as { __VIO_FACADE__?: VioFacade }
export const Vio: VioFacade =
  _vioGlobal.__VIO_FACADE__ ?? (_vioGlobal.__VIO_FACADE__ = new VioFacade())
