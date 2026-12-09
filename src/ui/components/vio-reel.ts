/**
 * <vio-reel> — a managed shoppable-video experience (ADR-0042).
 *
 *   <vio-reel experience-id="7"></vio-reel>
 *   <vio-reel vio-slot="article-12-reel"></vio-reel>
 *
 * The page names the experience, or only the place: when Vio has put an
 * experience in this reel's slot (the bootstrap's `slots[].experienceId`,
 * set from the dashboard), that one is shown — with or without an
 * `experience-id` — so what plays in an article can change without touching
 * the page. Vio decides what it shows: ordered videos
 * with the products on screen and when they appear. Vertical feed with snap,
 * the neighbour visible during the swipe, loop, muted autoplay, the next
 * video preloaded (only the next), skeletons while it loads, product cards
 * that open `<vio-product-detail>` without stopping the video, a cue badge
 * («I videoen nå») on the product the current second names.
 *
 * The purchase comes with it: a page that has no `<vio-product-detail>`,
 * `<vio-cart>` or `<vio-checkout>` of its own gets them from the reel at the
 * first need (commerce-shell.ts), and the reel shows a cart button once
 * there is something in the cart. `no-shell` leaves all of that to the page.
 *
 * What it reads: `GET /v2/experiences/:id` with the surface key, through
 * `Vio.api.experience()`; the products through the sponsor's commerce client
 * (`Vio.commerceFor(sponsorId, { campaignId })`), as the carousel does.
 *
 * Rules (ADR-0042 points 6–9):
 *   - the revision it mounted with stays until the next mount; a newer one is
 *     stored for the next open, never swapped under the reader;
 *   - the last good revision is kept in localStorage and used when the
 *     network fails (never a revision older than a week);
 *   - an experience of another campaign than the page's renders NOTHING (a
 *     console warning and an `sdk_error` with `error_code: reel_incompatible`);
 *     never products of another campaign, never a default sponsor;
 *   - only declarative config: the `theme` tokens are applied as `--vio-*`
 *     custom properties on the element, nothing else executes.
 *
 * Analytics (ADR-0043): the reel's impression, a `view_item_list` per video
 * and the product clicks carry the experience and the video; what the reader
 * does with each video — start, 25/50/75 %, end, seconds watched, sound on —
 * goes out as the `video_*` events (./reel-tracker.ts). The seconds still
 * owed are reported before the analytics flushes on a hidden page.
 *
 * Preview for editors: set the `experience` PROPERTY (the same JSON the API
 * answers, e.g. the draft resolved by `?preview=draft`) and nothing is fetched.
 * With the `preview` attribute the reel also declares no slot and reports
 * nothing (an editor's preview is not a reader). The purchase still comes with
 * it: a product card opens the product page, and the cart and the checkout
 * follow, as for a reader — a preview one cannot buy from shows half of what
 * was made. `no-shell` turns that off, as on any reel.
 *
 * The video goes first (measured on a 4G profile, 2026-12-03): the reel is
 * drawn as soon as the experience is known and the products fill their cards
 * when they arrive; the idle download of the detail, the cart and the
 * checkout waits for the first frame; a reel far below the screen downloads
 * no video until the reader gets near. `video_start` says how long the reader
 * waited for that first frame (`startup_ms`).
 */

import { LitElement, css, html, nothing } from 'lit'
import { property, state } from 'lit/decorators.js'
import { Vio } from '../../core/client.js'
import { ReelTracker, type ReelEventFields, type ReelVideoEvent, type ReelVideoRef } from './reel-tracker.js'
import type { AnalyticsCommerce } from '../../core/analytics/analytics-manager.js'
import {
  cueProductAt,
  experienceCacheKey,
  experienceCompatible,
  experienceProductRefs,
  parseExperience,
  readCachedExperience,
  safeThemeEntries,
  writeCachedExperience,
  type Experience,
  type ExperienceProduct,
  type ExperienceVideo,
} from '../../core/experience.js'
import { displayPrice, primaryImageUrl, type Product } from '../../core/types.js'
import { imageSources, primaryImage } from '../../core/images.js'
import { SlotRegistration } from '../slot-registration.js'
import { resolveSponsorIdentity } from '../sponsor-identity.js'
import { attachSource, HLS_JS_URL, isHlsUrl, loadHls, prefetchHlsStart, wantsHlsJs, type AttachedSource } from '../hls.js'
import { holdConnection } from '../../core/connection.js'
import { preconnect } from '../../core/preload.js'
import { ENVIRONMENT_URLS } from '../../core/environments.js'
import { ensureCommerceShell, openCommerceCart } from '../commerce-shell.js'

/** How much of the reel has to be on the page's screen to play; below it everything pauses. */
const ACTIVE_RATIO = 0.6
export const REEL_TEMPLATE_ID = 'reel'

type Status = 'idle' | 'loading' | 'ready' | 'empty' | 'incompatible' | 'error'

/** What a `video_start` says about the reader's wait, known once the first frame is on screen. */
interface StartExtras {
  startupMs?: number
  height?: number
}

const nowMs = (): number => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now())

export class VioReel extends LitElement {
  /**
   * The experience to show (`GET /v2/experiences/:id`) unless Vio put another
   * one in this reel's slot. Optional: a reel with only a slot shows what the
   * slot has, and nothing while it has none.
   */
  @property({ type: Number, attribute: 'experience-id' }) experienceId = 0
  /**
   * An experience handed over by the host instead of fetched: the editor's
   * preview (`?preview=draft`) or a page that already has the JSON. Same shape
   * as the API's answer. Property only.
   */
  @property({ attribute: false }) experience: Experience | Record<string, unknown> | null = null
  /** Currency for the product prices. */
  @property({ type: String }) currency = 'NOK'
  /** Start playing when the reel scrolls into view (default). `false` = tap to play. */
  @property({ type: Boolean, attribute: 'no-autoplay' }) noAutoplay = false
  /** Badge on the product the current second names (default Norwegian). */
  @property({ type: String, attribute: 'cue-label' }) cueLabel = 'I videoen nå'
  /** Slot this reel sits in (ADR-0027); without it, `reel-N`. See `<vio-product-carousel>`. */
  @property({ type: String, attribute: 'vio-slot' }) vioSlot = ''
  @property({ type: String, attribute: 'vio-slot-name' }) vioSlotName = ''
  @property({ type: String, attribute: 'vio-scope' }) vioScope = ''
  @property({ type: String, attribute: 'vio-scope-name' }) vioScopeName = ''
  /** The campaign this element's PAGE belongs to (ADR-0034); the experience has to be of it. */
  @property({ type: String, attribute: 'vio-campaign' }) vioCampaign = ''
  @property({ type: String, attribute: 'vio-content-id' }) vioContentId = ''
  @property({ type: String, attribute: 'vio-content-title' }) vioContentTitle = ''
  /** An editor's preview: no slot is declared and nothing is reported. The product page, the cart and the checkout still open (see `no-shell`). */
  @property({ type: Boolean }) preview = false
  /**
   * The page brings its own product page, cart and checkout — and its own way
   * into the cart: the reel adds none of them and shows no cart button.
   */
  @property({ type: Boolean, attribute: 'no-shell' }) noShell = false

  private readonly slotRegistration = new SlotRegistration(this, 'reel')

  @state() private doc: Experience | null = null
  @state() private products = new Map<number, Product>()
  /** The products' answer is in (whatever it brought); until then the cards are placeholders. */
  @state() private productsReady = false
  @state() private status: Status = 'idle'
  @state() private active = 0
  @state() private muted = true
  @state() private playing = false
  @state() private progress = 0
  @state() private cueProductId: number | null = null
  @state() private fullscreen = false
  /** Items in the reader's cart (all brands): the reel's cart button shows from the first one. */
  @state() private cartCount = 0

  private attached = new Map<number, AttachedSource | Promise<AttachedSource>>()
  private observer: IntersectionObserver | null = null
  private unobserveImpression: (() => void) | null = null
  private listTracked = new Set<string>()
  /** The video events of the experience on screen (null before it is ready). */
  private tracker: ReelTracker | null = null
  /** The next `play` of the active video comes from `activate` (autoplay), not from a tap. */
  private autoplayIntent = false
  /* Before the analytics manager's own listeners (which flush by beacon): a
     capture listener on window runs first for both events. */
  private readonly onPageHidden = (ev: Event) => {
    if (ev.type === 'visibilitychange' && document.visibilityState !== 'hidden') return
    this.releaseHeldStart()
    this.tracker?.flush()
  }
  private loadToken = 0
  private readonly onFullscreenChange = () => {
    this.fullscreen = typeof document !== 'undefined' && document.fullscreenElement === this
  }
  private readonly onCartChange = () => {
    try {
      this.cartCount = Number(Vio.cart.itemCount) || 0
    } catch {
      this.cartCount = 0
    }
  }

  get effectiveSlot(): string {
    return this.slotRegistration.effective
  }
  get effectiveCampaignId(): number | undefined {
    return this.slotRegistration.campaignId
  }

  static override styles = css`
    :host {
      display: block;
      box-sizing: border-box;
      width: 100%;
      font-family: var(--vio-font-sans, -apple-system, sans-serif);
      color: var(--vio-color-text, #0a0a0a);
      --_h: var(--vio-reel-height, min(85vh, calc(100vw * 16 / 9)));
      --_radius: var(--vio-reel-radius, var(--vio-radius-lg, 12px));
    }
    :host(:fullscreen) { --_h: 100vh; --_radius: 0; background: #000; }
    .reel { position: relative; height: var(--_h); border-radius: var(--_radius); overflow: hidden; background: #000; }
    .feed {
      height: 100%;
      overflow-y: auto;
      scroll-snap-type: y mandatory;
      scrollbar-width: none;
      -webkit-overflow-scrolling: touch;
      overscroll-behavior: contain;
    }
    .feed::-webkit-scrollbar { display: none; }
    .item { position: relative; height: 100%; scroll-snap-align: start; scroll-snap-stop: always; background: #000; }
    video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: var(--vio-reel-video-fit, cover); background: #000; }
    .poster { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
    .shade {
      position: absolute; inset: 0; pointer-events: none;
      background: linear-gradient(to bottom, rgba(0,0,0,.45) 0, transparent 22%, transparent 55%, rgba(0,0,0,.6) 100%);
    }
    .top { position: absolute; top: 0; left: 0; right: 0; display: flex; align-items: flex-start; gap: 10px; padding: 14px 14px 0; color: #fff; }
    .brand { display: inline-flex; align-items: center; gap: 8px; min-width: 0; flex: 1; }
    .brand img { width: 28px; height: 28px; border-radius: 50%; object-fit: cover; background: #fff; }
    .brand-name { font-size: 10px; letter-spacing: var(--vio-tracking-label, .1em); text-transform: uppercase; opacity: .9; }
    .title { display: block; font-family: var(--vio-font-serif, Georgia, serif); font-size: 15px; line-height: 1.25; margin-top: 2px; text-shadow: 0 1px 8px rgba(0,0,0,.4); }
    .controls { display: flex; gap: 6px; flex: 0 0 auto; }
    .ctrl {
      width: 34px; height: 34px; border-radius: 50%; border: 0; cursor: pointer;
      background: rgba(255,255,255,.18); color: #fff; backdrop-filter: blur(6px);
      display: inline-flex; align-items: center; justify-content: center; font-size: 14px; padding: 0; font-family: inherit;
    }
    .ctrl:hover { background: rgba(255,255,255,.3); }
    .ctrl.cart { position: relative; }
    .ctrl.cart .count {
      position: absolute; top: -4px; right: -4px; min-width: 16px; height: 16px; padding: 0 4px; box-sizing: border-box; border-radius: 999px;
      background: var(--vio-color-accent, #c14a3b); color: var(--vio-color-text-on-primary, #fff);
      font-size: 10px; line-height: 16px; font-weight: 600; text-align: center;
    }
    .counter { position: absolute; right: 14px; top: 56px; color: #fff; font-size: 11px; opacity: .85; }
    .tap { position: absolute; inset: 0; border: 0; background: transparent; cursor: pointer; padding: 0; }
    .play-hint {
      position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
      width: 56px; height: 56px; border-radius: 50%; background: rgba(255,255,255,.85); color: #000;
      display: flex; align-items: center; justify-content: center; font-size: 22px; pointer-events: none;
    }
    .bottom { position: absolute; left: 0; right: 0; bottom: 0; padding: 0 0 12px; }
    .products {
      display: flex; gap: 8px; overflow-x: auto; padding: 28px 12px 6px; scroll-snap-type: x proximity;
      scrollbar-width: none;
    }
    .products::-webkit-scrollbar { display: none; }
    .card {
      position: relative; flex: 0 0 auto; width: var(--vio-reel-card-width, 232px); display: flex; gap: 10px; align-items: center;
      padding: 8px; border: 0; cursor: pointer; text-align: left; font-family: inherit; color: var(--vio-color-text, #0a0a0a);
      background: var(--vio-color-surface, #fff); border-radius: var(--vio-radius-md, 10px); scroll-snap-align: start;
      box-shadow: 0 2px 12px rgba(0,0,0,.18);
    }
    .card.current { outline: 2px solid var(--vio-color-accent, #c14a3b); outline-offset: 0; }
    .card img, .card .ph { width: 56px; height: 72px; object-fit: cover; border-radius: var(--vio-radius-sm, 6px); background: var(--vio-color-surface-muted, #f2f2f2); flex: 0 0 auto; }
    .card .txt { min-width: 0; flex: 1; }
    .card .b { font-size: 9px; letter-spacing: var(--vio-tracking-label, .1em); text-transform: uppercase; color: var(--vio-color-text-tertiary, #999); }
    .card .n { font-size: 12px; line-height: 1.25; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .card .p { font-size: 12px; font-weight: 600; margin-top: 2px; }
    /* The products are on their way: the card keeps its place. */
    .card.loading { --_ph: var(--vio-color-surface-muted, #f2f2f2); }
    .card.loading .n {
      display: block; height: 30px;
      background: linear-gradient(var(--_ph), var(--_ph)) 0 2px / 78% 10px no-repeat, linear-gradient(var(--_ph), var(--_ph)) 0 20px / 48% 10px no-repeat;
    }
    .cue {
      position: absolute; top: -18px; left: 8px; padding: 3px 8px; border-radius: 999px;
      background: var(--vio-color-accent, #c14a3b); color: var(--vio-color-text-on-primary, #fff);
      font-size: 9px; letter-spacing: .08em; text-transform: uppercase; font-weight: 600; white-space: nowrap;
    }
    .progress { height: 3px; margin: 0 12px; background: rgba(255,255,255,.3); border-radius: 2px; overflow: hidden; }
    .progress > i { display: block; height: 100%; width: 0; background: #fff; transition: width .2s linear; }
    .nav { position: absolute; right: 10px; top: 50%; transform: translateY(-50%); display: flex; flex-direction: column; gap: 8px; }
    @media (max-width: 600px), (pointer: coarse) { .nav { display: none; } }
    .skeleton { height: 100%; background: linear-gradient(90deg, #1a1a1a 25%, #262626 37%, #1a1a1a 63%); background-size: 400% 100%; animation: vio-reel-shimmer 1.4s ease infinite; }
    @keyframes vio-reel-shimmer { 0% { background-position: 100% 0; } 100% { background-position: 0 0; } }
    .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  `

  // ── Lifecycle ─────────────────────────────────────────────────────────────

  override connectedCallback(): void {
    super.connectedCallback()
    this.connectedAt = nowMs()
    // From the mount, before `Vio.init()` has even run: a reel about to play goes first on the connection.
    if (!this.preview && !this.noAutoplay && this.nearScreen()) this.holdConnection()
    if (!this.preview) this.slotRegistration.connect(this.slotAttributes())
    if (typeof document !== 'undefined') document.addEventListener('fullscreenchange', this.onFullscreenChange)
    if (typeof window !== 'undefined') {
      window.addEventListener('visibilitychange', this.onPageHidden, { capture: true })
      window.addEventListener('pagehide', this.onPageHidden, { capture: true })
    }
    try {
      Vio.cart.addEventListener('change', this.onCartChange)
      this.onCartChange()
    } catch {
      /* no cart here: no cart button */
    }
    void this.load()
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.loadToken++
    this.teardownPlayback()
    this.freeConnection()
    try {
      Vio.cart.removeEventListener('change', this.onCartChange)
    } catch {
      /* nothing to undo */
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('visibilitychange', this.onPageHidden, { capture: true })
      window.removeEventListener('pagehide', this.onPageHidden, { capture: true })
    }
    this.unobserveImpression?.()
    this.unobserveImpression = null
    this.slotRegistration.clear()
    if (typeof document !== 'undefined') document.removeEventListener('fullscreenchange', this.onFullscreenChange)
  }

  override updated(changed: Map<string, unknown>): void {
    if (!this.preview) this.slotRegistration.sync(this.slotAttributes())
    // A new experience (id or object) after the first load: load again. The
    // first render also reports these as changed; `loadedFor` tells them apart.
    if ((changed.has('experienceId') || changed.has('experience')) && this.loadKey() !== this.loadedFor) void this.load()
    // The slot arrived or changed after the first load (React sets it once mounted): what it holds may be another experience.
    else if (!this.experience && this.loadedSlot !== undefined && this.effectiveSlot !== this.loadedSlot) void this.load()
    // After the ready render, off the update cycle: activating a video sets state.
    if (changed.has('status') && this.status === 'ready') queueMicrotask(() => this.setupPlayback())
  }

  /** What the last `load()` was for: the object itself, or the id. */
  private loadedFor: unknown = undefined
  /** The slot the last `load()` resolved with (undefined before the first). */
  private loadedSlot: string | undefined = undefined
  private loadKey(): unknown {
    return this.experience ?? (this.experienceId > 0 ? this.experienceId : null)
  }

  private slotAttributes() {
    return { vioSlot: this.vioSlot, vioSlotName: this.vioSlotName, vioScope: this.vioScope, vioScopeName: this.vioScopeName, vioCampaign: this.vioCampaign }
  }

  // ── Loading (ADR-0042 points 6–8) ──────────────────────────────────────────

  /** `replacement`: an experience already fetched that takes the place of the one on screen (what the slot holds, learnt after the page's own was drawn). */
  private async load(replacement?: Experience): Promise<void> {
    const token = ++this.loadToken
    this.loadedFor = this.loadKey()
    this.loadedSlot = this.effectiveSlot
    this.teardownPlayback()
    this.tracker = null
    this.doc = null
    this.products = new Map()
    this.productsReady = false
    // Until the first frame, this reel's video comes before what the page only needs later.
    if (!this.noAutoplay) this.holdConnection()

    let experience: Experience | null = null
    if (replacement) {
      experience = replacement
    } else if (this.experience) {
      experience = parseExperience(this.experience)
      if (!experience) {
        this.rest('error')
        return
      }
    } else {
      const own = this.experienceId > 0 ? this.experienceId : 0
      if (!Vio.isInitialized) {
        // A reel with only a slot waits quietly; one that names its experience says what is missing.
        // (Its place on the connection is kept: the host may be about to call Vio.init().)
        this.status = own ? 'error' : 'idle'
        if (own) this.warn('Vio not initialized — call Vio.init({ apiKey }) first')
        return
      }
      if (own) {
        this.status = 'loading'
        this.warmPlayer(own)
      }
      // The page's own experience is asked for at once; what the slot holds is
      // known with the bootstrap. If the slot holds another one, that one wins.
      const ownFetch = own ? this.fetchExperience(own) : null
      const slotKnown = !!Vio.bootstrapCache
      const placedSoon = this.slotExperienceId()
      if (ownFetch && !slotKnown) {
        // The bootstrap is still on its way: the page's own experience does not
        // wait for it (it was ~0.5 s of the reader's wait on 4G). If the slot
        // turns out to hold another one, that one takes its place — once it has
        // loaded; if it does not load, the page's own stays.
        void placedSoon.then(async (placed) => {
          if (token !== this.loadToken || !placed || placed === own) return
          this.warmPlayer(placed)
          const doc = await this.fetchExperience(placed)
          if (token !== this.loadToken || !doc) return
          void this.load(doc)
        })
      }
      const placed = ownFetch && !slotKnown ? 0 : await placedSoon
      if (token !== this.loadToken) return
      if (placed && placed !== own) {
        this.status = 'loading'
        this.warmPlayer(placed)
        experience = await this.fetchExperience(placed)
        if (token !== this.loadToken) return
        // The placed one did not load: the page's own, if it has one, rather than nothing.
        if (!experience && ownFetch) experience = await ownFetch
      } else if (ownFetch) {
        experience = await ownFetch
      } else {
        this.rest('idle')
        return
      }
      if (token !== this.loadToken) return
      if (!experience) {
        this.rest('error')
        return
      }
    }

    // The page's campaign decides: an experience of another one is not shown.
    const pageCampaigns = this.slotRegistration.campaignHint
    if (!experienceCompatible(experience, pageCampaigns)) {
      this.rest('incompatible')
      this.warn(`experience ${experience.id} belongs to campaign ${experience.campaignId}, the page to ${pageCampaigns.join('/')} — not shown`)
      this.trackSafe('sdk_error', {
        context: { errorCode: 'reel_incompatible', ...this.attribution(experience) },
        props: { experience_id: experience.id, revision: experience.revision, page_campaigns: pageCampaigns },
      })
      return
    }

    this.doc = experience
    this.applyTheme(experience)
    if (!experience.videos.length) {
      this.rest('empty')
      return
    }
    // The video goes first: the reel is drawn now, and the products fill their
    // cards when they arrive (the reader was waiting ~0.4 s for them on 4G).
    this.active = 0
    this.tracker = new ReelTracker((name, video, fields) => this.trackVideo(name, video, fields), {
      visit: () => this.visitId(),
    })
    this.warmVideoHost(experience)
    this.status = 'ready'
    const products = await this.fetchProducts(experience)
    if (token !== this.loadToken) return
    this.products = products
    this.productsReady = true
    this.observeForAnalytics()
    // The list of the video on screen waited for its products' names and prices.
    if (this.visible && this.activatedOnce) this.trackVideoList(this.active)
  }

  /** A state the reel does not leave by itself: none of it needs the connection first any more. */
  private rest(status: Status): void {
    this.status = status
    this.freeConnection()
  }

  private releaseHold: (() => void) | null = null
  /** Until this reel's first frame, what the page only needs later waits (core/connection.ts): the snapshot, the detail, the cart, the checkout. */
  private holdConnection(): void {
    if (this.releaseHold) return
    try {
      this.releaseHold = holdConnection()
    } catch {
      /* a head start, never an error */
    }
  }
  private freeConnection(): void {
    const release = this.releaseHold
    this.releaseHold = null
    release?.()
  }

  /** Within about a screen of what the reader sees (true when it cannot be told). */
  private nearScreen(): boolean {
    try {
      const height = typeof window !== 'undefined' ? window.innerHeight : 0
      if (!height) return true
      const box = this.getBoundingClientRect()
      return box.top < height * 2 && box.bottom > -height
    } catch {
      return true
    }
  }

  /**
   * Where an HLS video goes through hls.js, its download starts before the
   * experience is known, so the player is there when the video is. Not when
   * the copy this browser keeps says the first video is a plain file.
   */
  private warmPlayer(id: number): void {
    try {
      const viaHlsJs = wantsHlsJs()
      // Where this environment's videos are served from, when it has one host for them.
      const videoBase = ENVIRONMENT_URLS[Vio.config.environment]?.videoBase
      if (videoBase) preconnect([{ href: videoBase, cors: viaHlsJs }])
      if (!viaHlsJs) return
      const first = readCachedExperience(experienceCacheKey(Vio.config.apiKey, id))?.experience.videos[0]?.media.playbackUrl
      if (first && !isHlsUrl(first)) return
      preconnect([{ href: HLS_JS_URL, cors: false }])
      void loadHls()
    } catch {
      /* a head start, never an error */
    }
  }

  /** Opens the connection to where the first video is served from, before the player asks for it. */
  private warmVideoHost(experience: Experience): void {
    try {
      const src = experience.videos[0]?.media.playbackUrl
      if (!src) return
      const viaHlsJs = isHlsUrl(src) && wantsHlsJs()
      // hls.js fetches with CORS; the browser's own player does not.
      preconnect([{ href: src, cors: viaHlsJs }])
      if (!viaHlsJs) return
      void loadHls()
      // The start of the stream is asked for now, not when hls.js has arrived — if the reel is where the reader is.
      if (!this.noAutoplay && this.nearScreen()) void prefetchHlsStart(src)
    } catch {
      /* a head start, never an error */
    }
  }

  /**
   * The experience Vio put in this reel's slot (ADR-0042 point 4), or 0. It
   * comes with the bootstrap; a failed bootstrap means «none» — the page's own
   * `experience-id` still plays. Tolerates a `Vio` facade from an older bundle.
   */
  private async slotExperienceId(): Promise<number> {
    try {
      if (!Vio.bootstrapCache) await Vio.bootstrap()
    } catch {
      return 0
    }
    try {
      const forSlot = (Vio as { experienceForSlot?: (slot?: string | null) => number | null }).experienceForSlot
      return typeof forSlot === 'function' ? (forSlot.call(Vio, this.effectiveSlot) ?? 0) : 0
    } catch {
      return 0
    }
  }

  /** The reader's visit for the video events (`ReelTracker`'s `visit`); undefined with an analytics that cannot tell. */
  private visitId(): string | undefined {
    try {
      const analytics = Vio.analytics as { currentSessionId?: () => string | null }
      return (typeof analytics.currentSessionId === 'function' ? analytics.currentSessionId() : null) ?? undefined
    } catch {
      return undefined
    }
  }

  /**
   * Cache first: the revision the reader last saw is shown at once and a
   * newer one is only STORED (applied on the next mount). Without a cached
   * copy the network answer is shown. Network down: the cached copy, if any.
   */
  private async fetchExperience(id: number): Promise<Experience | null> {
    const key = experienceCacheKey(Vio.config.apiKey, id)
    const cached = readCachedExperience(key)
    const refresh = async (): Promise<Experience | null> => {
      const res = await Vio.api.experience(id, { ifNoneMatch: cached?.etag ?? null })
      if (res.status === 304) return cached?.experience ?? null
      const fresh = parseExperience(res.body)
      if (fresh && fresh.revision !== null) writeCachedExperience(key, { etag: res.etag, experience: fresh, savedAt: Date.now() })
      return fresh
    }
    if (cached) {
      // Show the known revision now; learn about a new one in the background.
      void refresh().catch(() => undefined)
      return cached.experience
    }
    try {
      return await refresh()
    } catch (err) {
      this.warn(`experience ${id} could not be loaded —`, err)
      return null
    }
  }

  private async fetchProducts(experience: Experience): Promise<Map<number, Product>> {
    const refs = experienceProductRefs(experience)
    const out = new Map<number, Product>()
    if (!refs.length) return out
    try {
      // The sponsor's channel key comes from the bootstrap, which the host may not have fetched yet (as the carousel does).
      if (!Vio.bootstrapCache) {
        try {
          await Vio.bootstrap()
        } catch {
          /* commerceFor() reports the missing sponsor below */
        }
      }
      const commerce = Vio.commerceFor(experience.sponsorId, { campaignId: experience.campaignId })
      const list = await commerce.channel.product.getByIds({
        product_ids: refs.map((r) => r.productId),
        currency: this.currency,
        image_size: 'large',
      })
      for (const p of list) out.set(Number(p.id), p)
    } catch (err) {
      // The videos still play; the cards of the products that did not load are left out.
      this.warn('products of the experience could not be loaded —', err)
    }
    return out
  }

  private applyTheme(experience: Experience): void {
    for (const [k, v] of safeThemeEntries(experience.theme)) this.style.setProperty(k, v)
  }

  // ── Playback ──────────────────────────────────────────────────────────────

  private get videoEls(): HTMLVideoElement[] {
    return Array.from(this.renderRoot.querySelectorAll('video'))
  }

  /** The document and the videos the current playback wiring is for: a second call for the same render is a no-op (it must not detach what the first activated). */
  private playbackFor: { doc: Experience; videos: HTMLVideoElement[] } | null = null
  private feedEl: HTMLElement | null = null
  private activatedOnce = false
  private fallbackTimer: ReturnType<typeof setTimeout> | null = null
  /** Whether the reel itself is on the page's screen (pauses when scrolled away). */
  private visible = true
  /** Says whether the reel is within a screen of the reader: only then is a video downloaded. */
  private nearObserver: IntersectionObserver | null = null
  /** An observer has reported (on screen or not): the fallback start is not needed. */
  private observerSpoke = false
  /** The reel was on screen the first time the page said anything about it: the reader's wait counts from its mount. */
  private seenFromStart = true
  private connectedAt = 0
  /** When the reel first wanted each video on screen (performance clock), by position. */
  private wantedAt = new Map<number, number>()
  /** The videos that have shown a frame, by position. */
  private framesShown = new Set<number>()
  /** A `video_start` waiting for its first frame (see `trackVideo`). */
  private heldStart: { video: ReelVideoRef; fields: ReelEventFields } | null = null
  private readonly onFeedScroll = () => {
    const index = this.indexFromScroll()
    if (index !== this.active) void this.activate(index)
  }

  /**
   * Which video the feed is snapped to. The feed's own scroll position is the
   * source of truth for the active video; the page-level observer only says
   * whether the reel is on screen at all.
   */
  private indexFromScroll(): number {
    const feed = this.feedEl
    const n = this.doc?.videos.length ?? 0
    if (!feed || n === 0) return 0
    const h = feed.clientHeight
    const index = h > 0 ? Math.round(feed.scrollTop / h) : 0
    return Math.max(0, Math.min(n - 1, index))
  }

  private setupPlayback(): void {
    const doc = this.doc
    const videos = this.videoEls
    if (!doc) return
    const same =
      this.playbackFor &&
      this.playbackFor.doc === doc &&
      this.playbackFor.videos.length === videos.length &&
      this.playbackFor.videos.every((v, i) => v === videos[i])
    if (same && this.feedEl) return
    this.teardownPlayback()
    this.playbackFor = { doc, videos }
    if (!videos.length) return
    this.feedEl = this.renderRoot.querySelector('.feed')
    this.feedEl?.addEventListener('scroll', this.onFeedScroll, { passive: true })
    if (typeof IntersectionObserver !== 'undefined') {
      this.observer = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            this.visible = e.isIntersecting && e.intersectionRatio >= ACTIVE_RATIO
            if (!this.observerSpoke && !this.visible) this.seenFromStart = false
            this.observerSpoke = true
            if (this.visible) void this.activate(this.indexFromScroll())
            else this.pauseAll()
          }
        },
        { threshold: [0, ACTIVE_RATIO] },
      )
      this.observer.observe(this)
      // Within a screen of the reader: the video is wired, so it is ready when
      // they get there. Further away nothing is downloaded — the article goes first.
      try {
        this.nearObserver = new IntersectionObserver(
          (entries) => {
            for (const e of entries) {
              this.observerSpoke = true
              if (e.isIntersecting) void this.ensureAttached(this.indexFromScroll())?.catch(() => undefined)
              else this.freeConnection()
            }
          },
          { rootMargin: '100% 0px 100% 0px', threshold: 0 },
        )
        this.nearObserver.observe(this)
      } catch {
        /* a browser without rootMargin here: the reel still starts when it is on screen */
      }
    }
    // Belt and braces: if no observer callback arrives (an environment without
    // one, or one that stays silent), the first video still starts.
    this.fallbackTimer = setTimeout(() => {
      this.fallbackTimer = null
      if (!this.activatedOnce && !this.observerSpoke) void this.activate(this.indexFromScroll())
    }, 400)
  }

  private teardownPlayback(): void {
    this.releaseHeldStart()
    this.tracker?.flush()
    this.observer?.disconnect()
    this.observer = null
    this.nearObserver?.disconnect()
    this.nearObserver = null
    this.observerSpoke = false
    this.seenFromStart = true
    this.wantedAt.clear()
    this.framesShown.clear()
    this.feedEl?.removeEventListener('scroll', this.onFeedScroll)
    this.feedEl = null
    this.playbackFor = null
    this.activatedOnce = false
    if (this.fallbackTimer) clearTimeout(this.fallbackTimer)
    this.fallbackTimer = null
    for (const [, a] of this.attached) void Promise.resolve(a).then((s) => s.detach()).catch(() => undefined)
    this.attached.clear()
  }

  private pauseAll(): void {
    // Unconditional: pausing a paused video is free, and `paused` lies in some environments.
    for (const v of this.videoEls) v.pause?.()
    this.playing = false
    // The reel left the screen: what the active video played is reported now.
    this.tracker?.flush()
  }

  /** Make `index` THE video: wire it and the next one, play it, pause the rest, unload the far ones. */
  private async activate(index: number): Promise<void> {
    const videos = this.videoEls
    const doc = this.doc
    if (!doc || !videos[index]) return
    this.activatedOnce = true
    const sameVideo = this.active === index && this.attached.has(index)
    if (this.active !== index) {
      const previous = this.videoRef(this.active)
      if (previous) this.tracker?.pause(previous)
    }
    this.active = index
    if (!sameVideo) this.progress = 0
    this.cueProductId = cueProductAt(doc.videos[index]!.cues, 0)
    for (const [i, v] of videos.entries()) {
      if (Math.abs(i - index) > 1) {
        const a = this.attached.get(i)
        if (a) {
          this.attached.delete(i)
          void Promise.resolve(a).then((s) => s.detach()).catch(() => undefined)
        }
        if (!v.paused) v.pause()
      } else if (i !== index && !v.paused) {
        v.pause()
      }
    }
    await this.ensureAttached(index)
    // Only the next neighbour is preloaded (ADR-0042 point 3: limited preload).
    if (videos[index + 1]) void this.ensureAttached(index + 1)
    if (this.active !== index) return
    const video = videos[index]!
    video.muted = this.muted
    if (!this.noAutoplay && this.visible && video.paused) {
      // The reader's wait for this video starts here — for the first one of a
      // reel that was on screen from the start, when the reel mounted.
      if (!this.wantedAt.has(index)) this.wantedAt.set(index, index === 0 && this.seenFromStart && this.connectedAt ? this.connectedAt : nowMs())
      this.autoplayIntent = true
      this.tryPlay(video)
    }
    if (this.visible) this.trackVideoList(index)
  }

  private ensureAttached(index: number): Promise<AttachedSource> | undefined {
    const existing = this.attached.get(index)
    if (existing) return Promise.resolve(existing)
    const video = this.videoEls[index]
    const src = this.doc?.videos[index]?.media.playbackUrl
    if (!video || !src) return undefined
    const pending = attachSource(video, src)
    this.attached.set(index, pending)
    pending.then((s) => this.attached.get(index) === pending && this.attached.set(index, s)).catch(() => this.attached.delete(index))
    return pending
  }

  private tryPlay(video: HTMLVideoElement): void {
    try {
      const p = video.play?.()
      if (p && typeof (p as Promise<void>).catch === 'function') {
        ;(p as Promise<void>).then(() => (this.playing = true)).catch(() => {
          // Autoplay with sound refused: fall back to muted, as every reel does.
          if (!video.muted) {
            video.muted = true
            this.muted = true
            video.play?.()?.then?.(() => (this.playing = true)).catch(() => (this.playing = false))
          } else {
            this.playing = false
          }
        })
      } else {
        this.playing = true
      }
    } catch {
      this.playing = false
    }
  }

  private togglePlay(): void {
    const video = this.videoEls[this.active]
    if (!video) return
    if (video.paused) {
      this.autoplayIntent = false
      // A tap: the wait for the first frame counts from it.
      if (!this.framesShown.has(this.active)) this.wantedAt.set(this.active, nowMs())
      this.tryPlay(video)
    } else {
      video.pause()
      this.playing = false
    }
  }

  private toggleMute(): void {
    this.muted = !this.muted
    for (const v of this.videoEls) v.muted = this.muted
    const current = this.videoRef(this.active)
    if (!this.muted && current) this.tracker?.unmute(current)
  }

  /** The id and position of the video at `index`, or null. */
  private videoRef(index: number): ReelVideoRef | null {
    const video = this.doc?.videos[index]
    return video ? { id: video.id, index } : null
  }

  private onPlay(index: number): void {
    if (index !== this.active) return
    this.playing = true
    const ref = this.videoRef(index)
    if (ref) this.tracker?.play(ref, { autoplay: this.autoplayIntent })
    this.autoplayIntent = false
  }

  private onPause(index: number): void {
    if (index === this.active) this.playing = false
    const ref = this.videoRef(index)
    if (ref) this.tracker?.pause(ref)
  }

  /** Frames on screen: the reader's wait for this video is over. */
  private onPlaying(index: number, ev: Event): void {
    this.freeConnection()
    if (this.framesShown.has(index)) return
    this.framesShown.add(index)
    const held = this.heldStart
    if (!held || held.video.index !== index) return
    const wanted = this.wantedAt.get(index)
    const height = Number((ev.currentTarget as HTMLVideoElement | null)?.videoHeight) || 0
    this.releaseHeldStart({
      ...(wanted !== undefined ? { startupMs: Math.max(0, Math.round(nowMs() - wanted)) } : {}),
      ...(height > 0 ? { height } : {}),
    })
  }

  private toggleFullscreen(): void {
    try {
      if (document.fullscreenElement === this) void document.exitFullscreen?.()
      else void this.requestFullscreen?.()
    } catch {
      /* not allowed here */
    }
  }

  private go(delta: 1 | -1): void {
    const target = this.videoEls[this.active + delta]
    target?.closest('.item')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  private onTimeUpdate(index: number, ev: Event): void {
    if (index !== this.active || !this.doc) return
    const video = ev.currentTarget as HTMLVideoElement
    const d = video.duration
    this.progress = Number.isFinite(d) && d > 0 ? Math.min(100, (video.currentTime / d) * 100) : 0
    const ref = this.videoRef(index)
    if (ref) this.tracker?.time(ref, video.currentTime, d)
    const cue = cueProductAt(this.doc.videos[index]!.cues, video.currentTime)
    if (cue !== this.cueProductId) {
      this.cueProductId = cue
      if (cue !== null) this.scrollCardIntoView(index, cue)
    }
  }

  private scrollCardIntoView(index: number, productId: number): void {
    const card = this.renderRoot.querySelector(`.item[data-index="${index}"] .card[data-product="${productId}"]`)
    card?.scrollIntoView?.({ behavior: 'smooth', inline: 'start', block: 'nearest' })
  }

  // ── Products → the detail (and the cart, the analytics) ───────────────────

  /** The tokens of the experience's look, for the elements the shell adds. */
  private themeTokens(): Array<readonly [string, string]> {
    return this.doc ? safeThemeEntries(this.doc.theme) : []
  }

  /**
   * The product page, the cart and the checkout draw over the page, not inside
   * the reel: a reel in fullscreen would cover them, so it leaves fullscreen
   * first (the video keeps playing).
   */
  private async leaveFullscreen(): Promise<void> {
    try {
      if (typeof document !== 'undefined' && document.fullscreenElement === this) await document.exitFullscreen?.()
    } catch {
      /* not in fullscreen after all */
    }
  }

  private async openCart(): Promise<void> {
    await this.leaveFullscreen()
    openCommerceCart(this.themeTokens())
  }

  /** Same event a `<vio-product>` emits: `<vio-product-detail>` opens, the analytics listener records `select_item`. The video keeps playing. */
  private openProduct(video: ExperienceVideo, ref: ExperienceProduct): void {
    const doc = this.doc
    const product = this.products.get(ref.productId)
    if (!doc) return
    // A page without its own product page, cart and checkout gets them now, before the event that opens the first.
    if (!this.noShell) ensureCommerceShell(this.themeTokens())
    void this.leaveFullscreen()
    this.dispatchEvent(
      new CustomEvent('vio:product-click', {
        bubbles: true,
        composed: true,
        detail: {
          productId: String(ref.productId),
          brand: product?.brand ?? '',
          name: product?.title ?? '',
          price: product ? displayPrice(product) : '',
          retailer: resolveSponsorIdentity(doc.sponsorId)?.name ?? '',
          imageUrl: this.imageOf(ref, product),
          ...this.attribution(doc),
          sponsorId: String(doc.sponsorId),
          campaignId: doc.campaignId,
          experienceId: doc.id,
          videoId: video.id,
          videoIndex: doc.videos.indexOf(video),
          revision: doc.revision,
        },
      }),
    )
  }

  private imageOf(ref: ExperienceProduct, product: Product | undefined): string {
    return ref.imageOverrideUrl ?? (product ? (primaryImageUrl(product) ?? '') : '')
  }

  // ── Analytics ─────────────────────────────────────────────────────────────

  private attribution(doc: Experience) {
    const base =
      typeof Vio.attribution === 'function'
        ? Vio.attribution(this.effectiveSlot, { sponsorId: doc.sponsorId, campaignId: [doc.campaignId, ...this.slotRegistration.campaignHint] })
        : { slot: this.effectiveSlot || undefined }
    return {
      ...base,
      sponsorId: doc.sponsorId,
      componentTemplateId: REEL_TEMPLATE_ID,
      locationId: this.effectiveSlot || undefined,
      ...(this.vioContentId ? { contentId: this.vioContentId } : {}),
      ...(this.vioContentTitle ? { contentTitle: this.vioContentTitle } : {}),
    }
  }

  private commerceOf(videos: ExperienceVideo[]): AnalyticsCommerce | null {
    const items: NonNullable<AnalyticsCommerce['items']> = []
    const seen = new Set<number>()
    let currency: string | undefined
    for (const v of videos) {
      for (const ref of v.products) {
        if (seen.has(ref.productId)) continue
        seen.add(ref.productId)
        const p = this.products.get(ref.productId)
        items.push({
          productId: ref.productId,
          name: p?.title,
          price: p ? Number(p.price?.amount_incl_taxes ?? p.price?.amount) || undefined : undefined,
        })
        currency ??= p?.price?.currency_code
      }
    }
    return items.length ? { items, currency } : null
  }

  private observeForAnalytics(): void {
    const doc = this.doc
    if (!doc || this.unobserveImpression || !this.isConnected || this.quiet) return
    try {
      this.unobserveImpression = Vio.analytics.observeImpression(this, { ...this.attribution(doc), ...this.experienceContext(doc) }, {
        key: `reel:${this.effectiveSlot || doc.id}`,
        commerce: () => this.commerceOf(doc.videos),
        props: { experience_id: doc.id, revision: doc.revision, videos: doc.videos.length },
      })
    } catch {
      /* analytics never breaks rendering */
    }
  }

  /** `view_item_list` once per video, when it becomes the one on screen. */
  private trackVideoList(index: number): void {
    const doc = this.doc
    const video = doc?.videos[index]
    // Not before the products are in: the list carries their names and prices.
    if (!doc || !video || !this.productsReady || this.listTracked.has(video.id) || !video.products.length) return
    this.listTracked.add(video.id)
    this.trackSafe('view_item_list', {
      context: { ...this.attribution(doc), ...this.experienceContext(doc), videoId: video.id, videoIndex: index },
      commerce: this.commerceOf([video]) ?? undefined,
      props: { experience_id: doc.id, video_id: video.id, revision: doc.revision, list_name: video.title ?? doc.title },
    })
  }

  /** The experience and the revision the reader got (ADR-0043). */
  private experienceContext(doc: Experience): { experienceId: number; experienceRevision?: number } {
    return { experienceId: doc.id, ...(doc.revision !== null ? { experienceRevision: doc.revision } : {}) }
  }

  /**
   * One `video_*` event of the experience on screen (./reel-tracker.ts).
   *
   * A `video_start` waits for the video's first frame, to say how long the
   * reader waited for it (`startup_ms`, and the `height` it started in).
   * Whatever comes first sends it — the frame, another event of the reel, a
   * pause, the page hiding — so no start is lost and it stays the first event
   * of its video.
   */
  private trackVideo(name: ReelVideoEvent, video: ReelVideoRef, fields: ReelEventFields): void {
    this.releaseHeldStart()
    if (name === 'video_start' && !this.framesShown.has(video.index)) {
      this.heldStart = { video, fields }
      return
    }
    this.sendVideo(name, video, fields)
  }

  private releaseHeldStart(extras: StartExtras = {}): void {
    const held = this.heldStart
    if (!held) return
    this.heldStart = null
    this.sendVideo('video_start', held.video, held.fields, extras)
  }

  private sendVideo(name: ReelVideoEvent, video: ReelVideoRef, fields: ReelEventFields, extras: StartExtras = {}): void {
    const doc = this.doc
    if (!doc) return
    const props = {
      ...(fields.autoplay !== undefined ? { autoplay: fields.autoplay } : {}),
      ...(extras.startupMs !== undefined ? { startup_ms: extras.startupMs } : {}),
      ...(extras.height !== undefined ? { height: extras.height } : {}),
    }
    this.trackSafe(name, {
      context: {
        ...this.attribution(doc),
        ...this.experienceContext(doc),
        videoId: video.id,
        videoIndex: video.index,
        ...(fields.videoPercent !== undefined ? { videoPercent: fields.videoPercent } : {}),
        ...(fields.watchSeconds !== undefined ? { watchSeconds: fields.watchSeconds } : {}),
      },
      ...(Object.keys(props).length ? { props } : {}),
    })
  }

  /** An editor's preview is not a reader: nothing of it is reported. */
  private get quiet(): boolean {
    return this.preview || this.doc?.preview === true
  }

  private trackSafe(name: Parameters<typeof Vio.analytics.track>[0], opts: Parameters<typeof Vio.analytics.track>[1]): void {
    if (this.quiet) return
    try {
      Vio.analytics.track(name, opts)
    } catch {
      /* never break rendering */
    }
  }

  private warn(...args: unknown[]): void {
    try {
      console.warn('[vio-reel]', ...args)
    } catch {
      /* ignore */
    }
  }

  // ── Render ────────────────────────────────────────────────────────────────

  override render() {
    if (this.status === 'idle' || this.status === 'incompatible' || this.status === 'error' || this.status === 'empty') return nothing
    if (this.status === 'loading' || !this.doc) return html`<div class="reel" aria-busy="true"><div class="skeleton"></div></div>`
    const doc = this.doc
    const identity = resolveSponsorIdentity(doc.sponsorId)
    return html`
      <div class="reel" part="reel">
        <div class="feed" role="list" aria-label=${doc.title || 'Reel'}>
          ${doc.videos.map((video, i) => this.renderItem(doc, video, i, identity))}
        </div>
        ${doc.videos.length > 1
          ? html`<div class="nav">
              <button class="ctrl" @click=${() => this.go(-1)} aria-label="Forrige" ?disabled=${this.active === 0}>↑</button>
              <button class="ctrl" @click=${() => this.go(1)} aria-label="Neste" ?disabled=${this.active >= doc.videos.length - 1}>↓</button>
            </div>`
          : nothing}
      </div>
    `
  }

  private renderItem(doc: Experience, video: ExperienceVideo, i: number, identity: { name?: string; logoUrl?: string | null } | null) {
    const isActive = i === this.active
    return html`
      <section class="item" data-index=${i} role="listitem" aria-label=${video.title ?? `${i + 1}/${doc.videos.length}`}>
        <video
          data-index=${i}
          playsinline
          loop
          .muted=${this.muted}
          preload=${i === 0 ? 'auto' : 'metadata'}
          poster=${video.media.posterUrl ?? ''}
          @timeupdate=${(ev: Event) => this.onTimeUpdate(i, ev)}
          @play=${() => this.onPlay(i)}
          @pause=${() => this.onPause(i)}
          @playing=${(ev: Event) => this.onPlaying(i, ev)}
          @loadeddata=${() => this.freeConnection()}
          aria-hidden=${isActive ? 'false' : 'true'}
        ></video>
        <div class="shade"></div>
        <button class="tap" aria-label=${this.playing && isActive ? 'Pause' : 'Spill av'} @click=${() => this.togglePlay()}></button>
        ${isActive && !this.playing ? html`<div class="play-hint" aria-hidden="true">▶</div>` : nothing}
        <div class="top">
          <div class="brand">
            ${identity?.logoUrl ? html`<img src=${identity.logoUrl} alt="" />` : nothing}
            <div style="min-width:0">
              ${identity?.name ? html`<span class="brand-name">${identity.name}</span>` : nothing}
              ${video.title || doc.title ? html`<span class="title">${video.title ?? doc.title}</span>` : nothing}
            </div>
          </div>
          <div class="controls">
            ${this.cartCount > 0 && !this.noShell
              ? html`<button class="ctrl cart" @click=${() => void this.openCart()} aria-label=${`Handlekurv (${this.cartCount})`}>
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8h12l-1 12H7L6 8z" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></svg>
                  <span class="count" aria-hidden="true">${this.cartCount > 99 ? '99+' : this.cartCount}</span>
                </button>`
              : nothing}
            <button class="ctrl" @click=${() => this.toggleMute()} aria-label=${this.muted ? 'Lyd på' : 'Lyd av'} aria-pressed=${!this.muted}>${this.muted ? '🔇' : '🔊'}</button>
            <button class="ctrl" @click=${() => this.toggleFullscreen()} aria-label=${this.fullscreen ? 'Avslutt fullskjerm' : 'Fullskjerm'}>${this.fullscreen ? '⤡' : '⤢'}</button>
          </div>
        </div>
        ${doc.videos.length > 1 ? html`<div class="counter">${i + 1}/${doc.videos.length}</div>` : nothing}
        <div class="bottom">
          ${video.products.length ? html`<div class="products" role="list">${video.products.map((ref) => this.renderCard(video, ref, isActive))}</div>` : nothing}
          <div class="progress" aria-hidden="true"><i style=${`width:${isActive ? this.progress : 0}%`}></i></div>
        </div>
      </section>
    `
  }

  private renderCard(video: ExperienceVideo, ref: ExperienceProduct, isActive: boolean) {
    const p = this.products.get(ref.productId)
    const img = this.imageOf(ref, p)
    // The 500 px WebP of the product's own image; an override is its own file.
    const sources = ref.imageOverrideUrl ? undefined : imageSources(primaryImage(p), 'card')
    const current = isActive && this.cueProductId === ref.productId
    const focal = ref.focal ? `object-position:${Math.round(ref.focal.x * 100)}% ${Math.round(ref.focal.y * 100)}%` : ''
    return html`
      <button class="card ${current ? 'current' : ''} ${!p && !this.productsReady ? 'loading' : ''}" data-product=${ref.productId} role="listitem" @click=${() => this.openProduct(video, ref)} aria-label=${p?.title ?? `Produkt ${ref.productId}`}>
        ${current ? html`<span class="cue">${this.cueLabel}</span>` : nothing}
        ${img
          ? html`<img loading="lazy" src=${sources?.src ?? img} alt="" style=${focal} />`
          : html`<span class="ph"></span>`}
        <span class="txt">
          ${p?.brand ? html`<span class="b">${p.brand}</span>` : nothing}
          <span class="n">${p?.title ?? ''}</span>
          ${p ? html`<span class="p">${displayPrice(p)}</span>` : nothing}
        </span>
      </button>
    `
  }
}
