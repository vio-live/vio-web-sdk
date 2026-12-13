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
 * the page. Vio decides what it shows: ordered videos with the products on
 * screen and when they appear.
 *
 * What the reader gets (the design of the first publisher's own reel, Mote &
 * Livsstil 2026-12, now the SDK's — a page only places the tag):
 *   - in the article, one vertical video (9:16) that starts muted when it is
 *     on screen and stops when it is not; a tap pauses and resumes; with more
 *     than one video, ↑ ↓ and «1/3» at the side;
 *   - the reel covers the screen (`expanded`) by itself, once, when Vio says
 *     (`player.opens`, Angelo 2026-12-09): `load`, the default — as soon as
 *     the page has it, the article under it; or `view` — when the reader gets
 *     to it: on screen, and the page at rest for a moment, so one who only
 *     scrolls past is left alone. Closed, it stays in the article and the
 *     expand button opens it again. There
 *     the videos are a feed, all of them as one: the next one follows the
 *     finger and takes over on release (ui/reel-swipe.ts), and a video that
 *     ends hands over to the next one by itself — not while the reader has
 *     a product, the cart or the checkout open. The videos are a ring: after
 *     the last comes the first and before the first the last, whatever moves
 *     them (the finger, the arrows, the keys, a video that ends). Only
 *     the video on screen and its neighbours exist, and only the next one is
 *     made ready ahead — its start, once the one on screen has frames — so
 *     going on to it is not a wait («The next video is ready», below). Vio
 *     can turn this off for an experience
 *     (`player.fullscreen`, ADR-0054): then there is no button and the reel
 *     stays in the article, whatever the page sets — a configuration is tried
 *     from Vio, not by changing the page. Its videos are then drawn one below
 *     the other, each with its own products and no ↑ ↓: the page's scroll
 *     moves between them and the one the reader sees most of plays (Angelo,
 *     2026-12-09);
 *   - over the video, the brand and the title; under it, the product cards —
 *     the whole card opens the product, the image is shown whole, part of the
 *     next card is in view. The product the current second names carries
 *     «I videoen nå» with a pulsing border, and the row moves to it by itself;
 *   - a bar to move through the video, and the cart with its item count.
 *
 * Covering the screen is not the browser's fullscreen: the reel's own view is
 * moved to `document.body` and laid over the page (`--vio-reel-z`, 90), so it
 * works on an iPhone and the product page, the cart and the checkout open
 * OVER it while the video keeps playing. The element itself stays where the
 * page put it (a framework that owns it never notices).
 *
 * The purchase comes with it: a page that has no `<vio-product-detail>`,
 * `<vio-cart>` or `<vio-checkout>` of its own gets them from the reel at the
 * first need (commerce-shell.ts); a page that has them keeps its own. The
 * cart button opens that cart. `no-shell` leaves all of that to the page.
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
 * Every reel of the page is one player (2026-12-11, ./reel-page.ts): an
 * article that tells its story between the videos places one tag for each
 * reel, its own text between them, and writes nothing else — `<vio-reel
 * experience-id="12">`. A reel with several videos is one block, as always; a
 * video that needs its own block is its own reel.
 *   - in the article each tag shows its own reel, as a page with one tag;
 *   - covering the screen it is ONE player with the videos of every tag of
 *     the page, in the page's order, each once, as a ring that starts at the
 *     video of the tag that opened it. Each video keeps what is its reel's —
 *     whose it is, its texts, its products and their marks — and closed, the
 *     tag is back on its own video. A tag that gets its reel later takes its
 *     place in the ring without moving the reader;
 *   - the page's settings are its first reel's: the first tag of the document
 *     that has a reel to show says whether there is a full screen, when it
 *     opens, the first-time hints and the A/B test — one half and one
 *     `experiment_exposure` for the page. What the other reels say about
 *     those is not read, and their events carry the first one's test;
 *   - the player opens by itself once for the page: with `load`, the first
 *     tag of the document; with `view`, the first one the reader gets to.
 *     After that only the buttons open it, each at its own video;
 *   - one video plays at a time on the page — the tag the reader sees most
 *     of —, and the sound the reader turned on or off is the page's;
 *   - a reel is asked for once however many tags show it: its document, its
 *     products, their shipping rates;
 *   - the numbers are each reel's own: an event of a video says ITS reel, its
 *     revision, its place in that reel and the slot of the tag that places
 *     it, wherever it was played; a video counts its start once for the page;
 *     and a reel whose video the reader got to in another tag's full screen
 *     has been seen (its `component_impression`, once).
 *
 * The video goes first (measured on a 4G profile, 2026-12-03): the reel is
 * drawn as soon as the experience is known and the products fill their cards
 * when they arrive; the idle download of the detail, the cart and the
 * checkout waits for the first frame; a reel far below the screen downloads
 * no video until the reader gets near. `video_start` says how long the reader
 * waited for that first frame (`startup_ms`).
 */

import { LitElement, adoptStyles, css, html, nothing } from 'lit'
import { property, state } from 'lit/decorators.js'
import { ifDefined } from 'lit/directives/if-defined.js'
import { repeat } from 'lit/directives/repeat.js'
import { keyed } from 'lit/directives/keyed.js'
import { ref as elementRef } from 'lit/directives/ref.js'
import { Vio } from '../../core/client.js'
import { ReelTracker, type ReelEmit, type ReelEventFields, type ReelVideoEvent, type ReelVideoRef } from './reel-tracker.js'
import {
  enterPage,
  exitPage,
  forgetOnPage,
  hasTurn,
  joinPage,
  keepOnPage,
  leadPage,
  leavePage,
  onPageChange,
  oncePerPage,
  pageChanged,
  pageKey,
  pageLeader,
  pageMembers,
  pageVersion,
  settleTurn,
  takeTurn,
  trackerOnPage,
  type PageTag,
  type ReelTracking,
} from './reel-page.js'
import { markReelHintSeen, reelHintSeen, reelHintsOn, type ReelHint, type ReelScreenHint } from './reel-hints.js'
import { HINT_MS, HINT_REST_MS, HINT_SEEN_MS, HINT_TRIES, hintFinger } from './first-time-hint.js'
import { hideBroken, nextArrival, photoIn, productsAtHand, reelArriveStyles, warmPhotos, type ReelArrival } from './reel-arrive.js'
import {
  REEL_SKELETON_DELAY_MS,
  REEL_SKELETON_HANDOVER_MS,
  reelBarShapes,
  reelCardShapes,
  reelComing,
  reelSkeleton,
  reelSkeletonStyles,
  type ReelSlideShape,
} from './reel-skeleton.js'
import type { AnalyticsCommerce } from '../../core/analytics/analytics-manager.js'
import {
  activeProductAt,
  reelShowsGiftProduct,
  brandInitials,
  brandShown,
  productStartAt,
  saleRibbonText,
  saleTagText,
  titleWithoutBrand,
  type ExperienceLabels,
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
  removeCachedExperience,
} from '../../core/experience.js'
import { firstExposure, placeReader, type ExperimentAssignment } from '../../core/experiment.js'
import { displayPrice, formatPrice, getGlobalCountryCode, primaryImageUrl, type Product } from '../../core/types.js'
import { imageSources, primaryImage } from '../../core/images.js'
import { SlotRegistration } from '../slot-registration.js'
import { resolveSponsorIdentity } from '../sponsor-identity.js'
import { badgeStyle, productPromotionView, promotionPriceStyles } from '../promotion-price.js'
import { OfferClock, offerBadgeStyles, renderCountdown, renderOfferBadges, type OfferGiftProduct } from '../offer-badges.js'
import { percentOff, type CampaignOffer } from '../../core/campaign-offer.js'
import { DISCOUNT_TEXT } from '../discount-texts.js'
import { emitCta, trackCtaClicks, type CtaContextFn } from '../cta.js'
import type { CtaInput } from '../../core/analytics/cta.js'
import { msUntilAnyPromotionChange } from '../../core/promotions.js'
import { attachSource, HLS_JS_URL, isHlsUrl, loadHls, prefetchHlsStart, savesData, wantsHlsJs, type AttachedSource, type BufferMode } from '../hls.js'
import { holdConnection, whenConnectionFree } from '../../core/connection.js'
import { campaignFreeShippingAppliesIn } from '../../core/campaign-free-shipping.js'
import { shippingPickedAtCheckout } from '../../core/shipping-at-checkout.js'
import { productShipsFree } from '../../core/ships-free.js'
import type { ProductShippingRate } from '../../core/api/commerce.js'
import { preconnect } from '../../core/preload.js'
import { ENVIRONMENT_URLS } from '../../core/environments.js'
import { ensureCommerceShell, openCommerceCart } from '../commerce-shell.js'
import { lockPageScroll, unlockPageScroll } from '../page-scroll-lock.js'
import { REEL_AXIS_LOCK_PX, REEL_SETTLE_MS, REEL_SWIPE_CLICK_MS, REEL_TAP_SLOP_PX, reelDragOffset, reelSettle } from '../reel-swipe.js'

/** A row of cards the reader moved is at rest when it has not scrolled for this long. */
const RAIL_REST_MS = 160
/** How long a row the reel itself moves may take to get there: what scrolls meanwhile is not the reader. */
const RAIL_GLIDE_MS = 900

/** A row of cards: the room at each end of it and between two cards (px) in the design's frame — the styles' own numbers (`.rail`). */
const RAIL_PAD_PX = 14
const RAIL_GAP_PX = 9
/**
 * The same two as the row is drawn now: the styles give them in proportion to
 * the frame's width (`--_u`), so a narrow frame has less of both. Where the
 * browser cannot say, the design's.
 */
function railRoom(rail: HTMLElement): { pad: number; gap: number } {
  let pad = RAIL_PAD_PX
  let gap = RAIL_GAP_PX
  try {
    const style = getComputedStyle(rail)
    const p = parseFloat(style.paddingLeft)
    const g = parseFloat(style.columnGap)
    if (Number.isFinite(p) && p >= 0) pad = p
    if (Number.isFinite(g) && g >= 0) gap = g
  } catch {
    /* the design's numbers */
  }
  return { pad, gap }
}

/** How much of the reel has to be on the page's screen to play; below it everything pauses. */
const ACTIVE_RATIO = 0.6
/**
 * Videos one below the other (full screen off): the block the reader sees
 * most of plays once half of it is on screen — at 0.6 neither of two
 * neighbours would, midway between them — and another one takes its place
 * only when it shows clearly more.
 */
const STACK_ACTIVE_RATIO = 0.5
/** The reel opens by itself once it is on screen and the page has been at rest this long. */
const SELF_OPEN_REST_MS = 350
/** The view grows from the video's place in the article to the screen in this long. */
const OPEN_GROW_MS = 380
/** …or, when that place is not on screen, comes in over the page in this long. */
const OPEN_FADE_MS = 240
const STACK_SWITCH_MARGIN = 0.05
/** How many times in a row a start the browser cut short is asked again for the same video. */
const MAX_PLAY_RETRIES = 3
/**
 * How long the sound is offered in the middle of a reel that covers the screen; after it the corner button is the way.
 * Three seconds (six until 2026-12-12): the first-time hints wait for this mark to go, and the finger between videos
 * was coming too late — about seven seconds into the video (Michael, on the Faves article).
 */
export const REEL_SOUND_OFFER_MS = 3000
/** How long a first-time hint (./reel-hints.ts) stays, and the pause before each one. The clock is ./first-time-hint.ts's: the product page's hint follows it too. */
export const REEL_HINT_MS = HINT_MS
export const REEL_HINT_REST_MS = HINT_REST_MS
/**
 * A hint is seen once the reader had it in front of them this long (or did what it shows while it showed). One that a
 * touch, a pause or a change of video took away sooner comes back after the pause — this many times at most in a page
 * view, so it never nags.
 */
export const REEL_HINT_SEEN_MS = HINT_SEEN_MS
export const REEL_HINT_TRIES = HINT_TRIES
/** While something of the page stands over a reel that covers the screen, a hint waits; this often the reel looks whether it is gone. */
export const REEL_COVER_WATCH_MS = 400
/** Where it looks: down the middle of the screen, at these heights — where the hints draw. */
const REEL_COVER_HEIGHTS = [0.3, 0.55, 0.85]
/** A row of cards has more to slide to when this much of it is out of sight: less is the edge of a card, not a product. */
export const REEL_ROW_ROOM_PX = 40
/** `play()` was interrupted (a pause, a new source) — not refused by the browser's autoplay policy (`NotAllowedError`). */
const isAbortError = (err: unknown): boolean => (err as { name?: unknown } | null)?.name === 'AbortError'
export const REEL_TEMPLATE_ID = 'reel'
/** A video asked to play that has shown nothing after this long says so, with a way to try again. */
export const REEL_LOAD_TIMEOUT_MS = 15_000
/**
 * A revision published since the reader's last visit takes the place of the
 * one they had only while the video on screen has played less than this
 * (seconds) — and they have not touched the reel. Later, it waits for the
 * next open.
 */
export const REEL_NEWER_UNTIL_S = 3
/** On the reel's view (the element that is moved to `document.body` while the reel covers the screen). */
export const REEL_STAGE_ATTR = 'data-vio-reel-stage'

type Status = 'idle' | 'loading' | 'ready' | 'empty' | 'incompatible' | 'error'

/** A video one of the page's tags places, as any tag of the page can have it under its frame (`order`). */
interface Place {
  /** The tag that places it. */
  host: VioReel
  /** Its reel. */
  doc: Experience
  video: ExperienceVideo
  /** Its place in its reel. */
  index: number
}

/**
 * A video as the tag's trackers are told of it. `index` is its place in ITS
 * reel — what its events say —; `at`, the position the tag that plays it has
 * it at; `doc` and `host`, its reel and the tag that places it.
 */
interface PlacedRef extends ReelVideoRef {
  at: number
  doc: Experience
  host: VioReel
}

/** What the page's first reel decided for every reel of the page (./reel-page.ts). */
interface PageSettings {
  host: VioReel
  test: ExperimentAssignment | null
  player: Experience['player']
}

/** How long a tag waits for the ones before it in the document to say whether they have a reel, before it goes on without them. */
export const REEL_LEADER_WAIT_MS = 4000

function samePlayer(a: Experience['player'], b: Experience['player']): boolean {
  try {
    return a === b || JSON.stringify(a) === JSON.stringify(b)
  } catch {
    return false
  }
}
/** The video on screen: waiting for its first frame, showing, or it could not be loaded. */
type MediaStatus = 'loading' | 'ready' | 'error'

/** What a `video_start` says about the reader's wait, known once the first frame is on screen. */
interface StartExtras {
  startupMs?: number
  height?: number
}

/** `detail` of `vio:reel-expanded`. */
export interface ReelExpandedDetail {
  expanded: boolean
}

interface Attachment {
  el: HTMLVideoElement
  source: AttachedSource | Promise<AttachedSource>
}

/** What a video that was let go before its source went in holds: nothing. */
const NO_SOURCE: AttachedSource = { player: 'browser', buffer() {}, detach() {} }

/** What was asked of the service about one experience (`askExperience`). */
interface AskedExperience {
  /** What is shown at once: the revision this browser has from an earlier visit, else the service's answer (null: nothing it can show). Rejects when it could not be loaded. */
  now: Promise<Experience | null>
  /** With a revision in hand, what the service said meanwhile: another revision, `gone` (it no longer has the experience) or null (nothing new). */
  later: Promise<Experience | 'gone' | null> | null
}

/**
 * The published revision of an experience. A browser that has one from an
 * earlier visit shows that one at once, and the service is asked meanwhile:
 * what it answers is stored for the next visit. One request either way.
 */
function askExperience(id: number, key: string): AskedExperience {
  const cached = readCachedExperience(key)
  const refresh = async (): Promise<Experience | null> => {
    // With a revision in hand the question is «is there another one?»: the service answers it, not the browser's cache.
    const res = await Vio.api.experience(id, { ifNoneMatch: cached?.etag ?? null, revalidate: !!cached })
    if (res.status === 304) return cached?.experience ?? null
    const fresh = parseExperience(res.body)
    if (fresh && fresh.revision !== null) writeCachedExperience(key, { etag: res.etag, experience: fresh, savedAt: Date.now() })
    return fresh
  }
  if (!cached) return { now: refresh(), later: null }
  const later = refresh().then(
    (fresh) => (fresh && fresh.revision !== cached.experience.revision ? fresh : null),
    (err) => {
      // Gone is not the network failing: the next visit must not show it either.
      if ((err as { status?: unknown } | null)?.status !== 404) return null
      removeCachedExperience(key)
      return 'gone' as const
    },
  )
  return { now: Promise.resolve(cached.experience), later }
}

interface Drag {
  id: number
  x: number
  y: number
  axis: 'x' | 'y' | null
  dy: number
  lastY: number
  lastT: number
  v: number
  h: number
  /** The side the strip has moved to so far (0: not yet): the frame shows that neighbour's shapes. */
  to: -1 | 0 | 1
}

const nowMs = (): number => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now())

/** `0:07`. */
export function formatReelTime(seconds: number): string {
  const value = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`
}

// ── Icons (drawn here: the reel brings no icon set) ──────────────────────────

const ICON = {
  soundOn: html`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" /><path d="M16.5 9a4 4 0 0 1 0 6" /><path d="M19 6.5a8 8 0 0 1 0 11" /></svg>`,
  soundOff: html`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" /><path d="M17 9.5l5 5" /><path d="M22 9.5l-5 5" /></svg>`,
  /* The same speaker, for the offer in the middle of the video. */
  soundOffer: html`<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" /><path d="M17 9.5l5 5" /><path d="M22 9.5l-5 5" /></svg>`,
  /* A hand, its first finger up: what the first-time hints move. */
  finger: hintFinger,
  bag: html`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8h12l-1 12H7L6 8z" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></svg>`,
  expand: html`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V4h5" /><path d="M20 9V4h-5" /><path d="M4 15v5h5" /><path d="M20 15v5h-5" /></svg>`,
  close: html`<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12" /><path d="M18 6L6 18" /></svg>`,
  up: html`<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6" /></svg>`,
  down: html`<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>`,
  left: html`<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>`,
  right: html`<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>`,
  play: html`<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>`,
  alert: html`<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4l9 16H3z" /><path d="M12 10v4" /><path d="M12 17h.01" /></svg>`,
  retry: html`<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.6-5.9" /><path d="M4 4v5h5" /></svg>`,
}

const reelStyles = css`
  /* The reel's view is the same in an article and on document.body: nothing
     of the page's text styles reaches it, only the --vio-* tokens. */
  :host {
    all: initial;
    display: block;
    box-sizing: border-box;
    width: 100%;
    font-family: var(--vio-font-sans, -apple-system, 'Helvetica Neue', Arial, sans-serif);
    font-size: 14px;
    line-height: 1.4;
    color: #fff;
    -webkit-tap-highlight-color: transparent;
    --_mark: var(--vio-reel-highlight, #c5a632);
    /* A lowered price and the labels that say so: the red such a price has in the rest of Vio's parts, when the
       page sets one, and otherwise the red of the brand's own shop (villoid.no). */
    --_sale: var(--vio-promo-price-color, #c40000);
    /* One pixel of the design (a frame 390 px wide) and the title's size, for a browser without container units. */
    --_u: 1px;
    --_title: 17px;
    --_radius: var(--vio-reel-radius, 0px);
    --_card-radius: var(--vio-reel-card-radius, 0px);
  }
  :host([data-expanded]) {
    position: fixed;
    inset: 0;
    z-index: var(--vio-reel-z, 90);
    width: 100vw;
    height: 100vh;
    background: #000;
    overscroll-behavior: none;
  }
  @supports (height: 1dvh) {
    :host([data-expanded]) { height: 100dvh; }
  }
  /* The row of products is drawn in proportion to the frame's width, so a narrow frame — a small phone, a block in
     a narrow column — shows the picture of the design and not its parts one on top of the other. In the design's
     390 px a unit is one pixel; in a narrower frame every measure of the row and of its cards (and the title's
     size) goes down with the width, the cards never below 78% — under it their text could not be read — and the
     title never below 15 px; in a wider frame nothing grows. The unit is worked out where it is used, against the
     frame (.surface is the container): nothing inside a container of its own may use it. */
  @supports (width: 1cqw) {
    :host { --_u: clamp(.78px, calc(100cqw / 390), 1px); --_title: clamp(15px, calc(100cqw * 17 / 390), 17px); }
  }
  *, *::before, *::after { box-sizing: border-box; }
  button { font: inherit; color: inherit; }

  .surface {
    position: relative;
    isolation: isolate;
    overflow: hidden;
    margin: 0 auto;
    width: 100%;
    max-width: var(--vio-reel-max-width, min(420px, 100%, calc(86vh * 9 / 16)));
    height: var(--vio-reel-height, auto);
    aspect-ratio: 9 / 16;
    border-radius: var(--_radius);
    background: #141312;
    color: #fff;
  }
  @supports (height: 1svh) {
    .surface { max-width: var(--vio-reel-max-width, min(420px, 100%, calc(86svh * 9 / 16))); }
  }
  /* Covering the screen — keyed to where the view IS, not to what was asked: the layout changes with the move, not before it. */
  :host([data-expanded]) .surface {
    height: 100%;
    aspect-ratio: auto;
    border-radius: 0;
    max-width: max(min(100%, 480px), calc(100vh * 9 / 16));
    overscroll-behavior: none;
  }
  @supports (height: 1dvh) {
    :host([data-expanded]) .surface { max-width: max(min(100%, 480px), calc(100dvh * 9 / 16)); }
  }
  /* The vertical gesture is the reel's; a sideways one still moves the cards. */
  :host([data-expanded]) .surface.many { touch-action: pan-x; }
  /* On the cards too (Angelo, 2026-12-10): the row scrolls, so it answers for itself — without this the
     browser kept the vertical gesture that started on a card and the video did not change. */
  :host([data-expanded]) .surface.many .rail { touch-action: pan-x; }
  .surface:focus { outline: none; }
  /* Full screen off and several videos: one below the other, the page's scroll between them. */
  .stack { display: grid; gap: var(--vio-reel-stack-gap, 16px); }
  .track { position: absolute; inset: 0; will-change: transform; }
  .media {
    position: absolute; left: 0; width: 100%; height: 100%;
    object-fit: var(--vio-reel-video-fit, cover);
    background: #141312; pointer-events: none;
  }
  .tap { position: absolute; inset: 0; z-index: 1; border: 0; padding: 0; margin: 0; background: transparent; cursor: pointer; }
  .tap:focus-visible { outline: 2px solid #fff; outline-offset: -4px; }

  .wait { position: absolute; inset: 0; z-index: 2; display: flex; align-items: center; justify-content: center; pointer-events: none; }
  .wait i { width: 28px; height: 28px; border-radius: 50%; border: 1px solid rgba(255,255,255,.15); border-top-color: rgba(255,255,255,.65); }
  .failed {
    position: absolute; inset: 0; z-index: 2; display: flex; flex-direction: column; align-items: center; justify-content: center;
    gap: 12px; padding: 0 32px; text-align: center; background: #1d1b19;
  }
  .failed img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; opacity: .3; }
  .failed > * { position: relative; }
  .failed p { margin: 0; max-width: 240px; font-size: 14px; line-height: 1.375; }
  .retry {
    display: inline-flex; align-items: center; gap: 8px; min-height: 40px; padding: 0 16px; border: 0; cursor: pointer;
    background: #fff; color: #1a1a1a; font-size: 10px; letter-spacing: .15em; text-transform: uppercase; font-weight: 600;
  }
  .play-hint { position: absolute; inset: 0; z-index: 2; display: flex; align-items: center; justify-content: center; pointer-events: none; }
  .play-hint span {
    width: 64px; height: 64px; border-radius: 50%; display: flex; align-items: center; justify-content: center;
    background: rgba(20,20,20,.45); -webkit-backdrop-filter: blur(4px); backdrop-filter: blur(4px);
  }
  /* The sound, offered in the middle while the reel covers the screen: a mark over the video, which is the button under it. */
  .unmute {
    position: absolute; inset: 0; z-index: 2; display: flex; flex-direction: column; align-items: center; justify-content: center;
    gap: 12px; pointer-events: none; color: #fff;
  }
  .unmute span {
    width: 88px; height: 88px; border-radius: 50%; display: flex; align-items: center; justify-content: center;
    background: rgba(20,20,20,.55); -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px);
  }
  .unmute b, .hint b {
    max-width: 80%; padding: 7px 14px; border-radius: 999px; background: rgba(20,20,20,.55);
    -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px);
    font-size: 13px; line-height: 1.2; font-weight: 600; letter-spacing: .02em; text-align: center;
  }
  /* What a first-time reader on a phone is shown once the sound mark is gone: a finger that moves to the next video,
     one that slides along the row of products, then one on a product card. Drawings — they take no touch: what is
     under them answers, and nothing moves but the drawing. */
  .hint {
    position: absolute; inset: 0; z-index: 2; display: flex; flex-direction: column; align-items: center; justify-content: center;
    gap: 10px; pointer-events: none; color: #fff;
  }
  .hint i {
    flex: 0 0 auto; width: 56px; height: 56px; border-radius: 50%; display: flex; align-items: center; justify-content: center;
    background: rgba(20,20,20,.55); -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px);
  }
  .hint b { max-width: min(86%, 300px); }
  /* The finger travels: its room above and below is kept, so it never runs over its text. */
  .hint.swipe i { margin: 44px 0; }
  /* In the card itself, so it moves with the row: the finger on the product's picture, its text under it. */
  .hint.product { gap: 8px; align-items: flex-start; padding-left: 8px; }
  .hint.product i { width: 50px; height: 50px; margin-left: 13px; }
  .hint.product i, .hint.product b { background: rgba(20,20,20,.78); }
  /* Over the row of cards (its 132px, above the carousel's padding), not in it: the row is not made longer, and it
     does not carry the finger away. The finger travels sideways above its text. */
  .hint.row { top: auto; bottom: 12px; height: 132px; gap: 8px; }
  .hint.row i { width: 50px; height: 50px; }
  .hint.row i, .hint.row b { background: rgba(20,20,20,.78); }

  /* Top: a soft shade and a blurred corner behind the brand and the title; the controls to the right. */
  .shade-top { position: absolute; left: 0; right: 0; top: 0; z-index: 3; height: 144px; pointer-events: none; background: linear-gradient(to bottom, rgba(0,0,0,.5), rgba(0,0,0,.2) 50%, transparent); }
  .blur-top, .blur-bottom { background: rgba(0,0,0,.28); -webkit-backdrop-filter: blur(18px) saturate(1.4); backdrop-filter: blur(18px) saturate(1.4); pointer-events: none; }
  .blur-top {
    position: absolute; left: 0; top: 0; z-index: 3; height: 144px; width: 85%;
    -webkit-mask-image: radial-gradient(120% 100% at 0 0, #000 30%, transparent 72%); mask-image: radial-gradient(120% 100% at 0 0, #000 30%, transparent 72%);
  }
  .blur-bottom {
    position: absolute; left: 0; right: 0; bottom: 0; top: -40px; z-index: -1;
    -webkit-mask-image: linear-gradient(to top, #000 55%, rgba(0,0,0,.6) 78%, transparent); mask-image: linear-gradient(to top, #000 55%, rgba(0,0,0,.6) 78%, transparent);
  }
  @supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
    .blur-top { background: rgba(0,0,0,.4); }
    .blur-bottom { background: rgba(0,0,0,.62); }
  }
  .top {
    position: absolute; left: 0; right: 0; top: 0; z-index: 3; pointer-events: none;
    display: flex; align-items: flex-start; justify-content: space-between; gap: 8px;
    padding: 12px 10px; padding-top: max(12px, env(safe-area-inset-top));
  }
  .head { min-width: 0; flex: 1; display: flex; align-items: center; gap: 10px; padding-top: 2px; }
  .logo {
    flex: 0 0 auto; width: 36px; height: 36px; border-radius: 50%; overflow: hidden;
    display: flex; align-items: center; justify-content: center;
    background: rgba(255,255,255,.95); box-shadow: 0 0 0 1px rgba(255,255,255,.3);
  }
  .logo img { width: 100%; height: 100%; object-fit: contain; padding: 4px; }
  /* An image made for a round mark fills it. */
  .logo.avatar img { object-fit: cover; padding: 0; }
  .logo.initials { background: rgba(255,255,255,.15); font-size: 11px; font-weight: 600; text-transform: uppercase; }
  .names { min-width: 0; text-shadow: 0 1px 6px rgba(0,0,0,.45); }
  .brand-name {
    display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
    font-size: 10px; letter-spacing: .18em; text-transform: uppercase; font-weight: 600; color: rgba(255,255,255,.9);
  }
  .title {
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
    font-family: var(--vio-font-serif, Georgia, 'Times New Roman', serif); font-size: var(--_title); line-height: 1.25; color: #fff;
  }
  .controls { display: flex; gap: 4px; flex: 0 0 auto; }
  .ctrl {
    position: relative; pointer-events: auto; display: inline-flex; align-items: center; justify-content: center;
    width: 36px; height: 36px; border-radius: 50%; border: 0; padding: 0; margin: 0; cursor: pointer;
    background: rgba(20,20,20,.55); color: #fff; -webkit-backdrop-filter: blur(4px); backdrop-filter: blur(4px);
    transition: background-color .15s;
  }
  /* The disc is the design's 36 px; a finger has 44. */
  .ctrl::before { content: ''; position: absolute; inset: -4px; border-radius: 50%; }
  .ctrl:hover { background: rgba(20,20,20,.75); }
  .ctrl:focus-visible, .arrow:focus-visible, .retry:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
  .ctrl:disabled { opacity: .3; cursor: default; }
  .ctrl .count {
    position: absolute; top: -2px; right: -2px; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 999px;
    background: #fff; color: #1a1a1a; font-size: 10px; line-height: 18px; font-weight: 700; text-align: center;
  }
  /* What the campaign offers (./offer-badges.ts), under the buttons: the labels of the product the video shows now,
     then the countdown. A drawing over the video — it takes no touch — and it lies under the count of videos and
     the cards, never over them. In the reel's own face. */
  .offers {
    position: absolute; right: 10px; top: calc(max(12px, env(safe-area-inset-top)) + 60px); z-index: 3;
    display: flex; flex-direction: column; align-items: flex-end; gap: 10px; max-width: calc(100% - 20px);
    pointer-events: none; --vio-offer-align: flex-end; --vio-offer-accent: var(--_sale);
  }
  .offers .offer-badge, .offers .offer-countdown, .offers .og-product { font-family: inherit; }
  /* A block too short for all of it — a narrow column in the article, a low window — keeps the labels: the gift's
     product goes first (its label stays), then the countdown, before it would reach the count of videos. In a block
     shorter still nothing is said. */
  .surface { container-type: inline-size; }
  @container (max-width: 322px) { .offers .offer-countdown { display: none; } }
  @container (max-width: 322px) { .offers .og-product { display: none; } .offers .offer-gift { width: auto; } }
  @container (max-width: 235px) { .offers { display: none; } }
  @media (max-height: 639px) { :host([data-expanded]) .offers .og-product { display: none; } :host([data-expanded]) .offers .offer-gift { width: auto; } }
  @media (max-height: 573px) { :host([data-expanded]) .offers .offer-countdown { display: none; } }
  @media (max-height: 419px) { :host([data-expanded]) .offers { display: none; } }
  .nav { position: absolute; right: 8px; top: 50%; transform: translateY(-50%); z-index: 5; display: flex; flex-direction: column; align-items: center; gap: 6px; }
  .pos { font-size: 10px; font-variant-numeric: tabular-nums; font-weight: 600; letter-spacing: .05em; text-shadow: 0 1px 4px rgba(0,0,0,.6); }

  /* Bottom: the cards over a blurred band, and the bar to move through the video. */
  .bottom { position: absolute; left: 0; right: 0; bottom: 0; z-index: 4; }
  .bottom.bare { padding-top: 24px; background: linear-gradient(to top, rgba(0,0,0,.55), transparent); }
  .carousel { position: relative; padding: calc(12 * var(--_u)) 0; }
  /* The row's heading keeps the height of its arrows (a finger's 44 px) in every frame; its words stay on one line. */
  .carousel-head { display: flex; height: 44px; align-items: center; justify-content: space-between; padding: 0 4px 0 calc(14 * var(--_u)); margin-bottom: 0; }
  .label, .how-many { font-size: calc(10 * var(--_u)); letter-spacing: .22em; text-transform: uppercase; white-space: nowrap; }
  .label { min-width: 0; overflow: hidden; text-overflow: ellipsis; font-weight: 600; color: rgba(255,255,255,.85); }
  .how-many { margin-right: 4px; font-weight: 500; color: rgba(255,255,255,.7); }
  .arrows { flex: none; display: flex; align-items: center; }
  .arrow {
    display: inline-flex; align-items: center; justify-content: center; width: 36px; height: 44px;
    border: 0; padding: 0; margin: 0; background: transparent; color: #fff; cursor: pointer;
  }
  .rail {
    position: relative; display: flex; gap: calc(9 * var(--_u)); overflow-x: auto; padding: 0 calc(14 * var(--_u)); scroll-padding: 0 calc(14 * var(--_u));
    scroll-snap-type: x mandatory; scrollbar-width: none; overscroll-behavior-x: contain; touch-action: pan-x pan-y;
  }
  .rail::-webkit-scrollbar { display: none; }
  /* One card fills the row and the next one only peeks (design «Player – mobil», 2026-12-11: 345 of a 390 px
     screen — 95.3% of the row between its two margins). Its height and all that is in it are the design's, in
     units (--_u): a card in a narrow frame is the same card, smaller. */
  .card {
    position: relative; flex: 0 0 auto; width: var(--vio-reel-card-width, 95.3%); max-width: 384px; height: calc(132 * var(--_u));
    display: flex; padding: 0; margin: 0; border: 0; cursor: pointer; text-align: left; scroll-snap-align: start;
    background: var(--vio-color-surface, #fff); color: var(--vio-color-text, #1a1a1a); border-radius: var(--_card-radius);
  }
  .card:focus-visible { outline: 2px solid var(--vio-color-text, #1a1a1a); outline-offset: -2px; }
  /* The card in front — the one the row stands on (markFront, by hand) — and the one the video shows now are at
     full strength; the others wait dimmed, as the one that peeks. Only once the row has said which one is in front. */
  .rail[data-fronted] .card:not([data-front]):not(.current):not(:focus-visible) { opacity: .4; }
  @media (hover: hover) {
    .rail[data-fronted] .card:not(.loading):hover { opacity: 1; }
  }
  /* An overlay, so the cards keep their size as the mark moves from one to the next. */
  .card.current::after { content: ''; position: absolute; inset: 0; pointer-events: none; border: 2px solid var(--_mark); border-radius: inherit; opacity: .85; }
  /* The photo's column is 92 units: the photo's own box and its room at each side. */
  .card .img { flex: 0 0 auto; align-self: center; width: calc(72 * var(--_u)); height: calc(96 * var(--_u)); margin: 0 calc(10 * var(--_u)); overflow: hidden; background: var(--vio-color-surface, #fff); }
  .card .img img { display: block; width: 100%; height: 100%; object-fit: contain; }
  .card .img.none { background: var(--vio-color-surface-muted, #f2f2f2); }
  /* A lowered price: a ribbon across the card's corner, cut where the card ends (inside the mark's line). */
  .card .ribbon { position: absolute; top: 2px; left: 2px; z-index: 1; width: calc(60 * var(--_u)); height: calc(60 * var(--_u)); overflow: hidden; pointer-events: none; }
  .card .ribbon b {
    position: absolute; top: calc(11 * var(--_u)); left: calc(-28 * var(--_u)); width: calc(100 * var(--_u)); padding: calc(3 * var(--_u)) 0; transform: rotate(-45deg);
    background: var(--_sale); color: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.25);
    font-size: calc(9 * var(--_u)); line-height: 1.25; font-weight: 700; letter-spacing: .14em; text-transform: uppercase;
    text-align: center; white-space: nowrap; overflow: hidden;
  }
  .card .txt { min-width: 0; flex: 1; display: flex; flex-direction: column; padding: calc(8 * var(--_u)) calc(8 * var(--_u)) calc(8 * var(--_u)) 0; }
  .card .b {
    flex: 0 0 auto; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
    font-size: calc(9 * var(--_u)); letter-spacing: .2em; text-transform: uppercase; font-weight: 600; color: var(--vio-color-text-secondary, #737373);
  }
  /*
   * The name has room for two lines on every card: a long one is read whole, and the price and the tags stand at the
   * same height on all the cards — where their shapes stood. A card that runs out of height (its tags took two rows
   * on a narrow screen) takes the second line back, and the name is cut on its one line as it always was: the box asks
   * its own height (a container query) how many lines it may show, so a line is never cut through. The box is a
   * container: its size is in units, and what is inside it is in em (the unit is not the frame's in there).
   */
  .card .n {
    flex: 0 1 auto; height: 2.75em; min-height: 1.375em; overflow: hidden; container-type: size;
    font-size: calc(12 * var(--_u)); line-height: 1.375;
  }
  .card .n span {
    display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2;
    overflow: hidden; overflow-wrap: anywhere;
  }
  @container (max-height: 2.7em) {
    .card .n span { -webkit-line-clamp: 1; line-clamp: 1; }
  }
  .card .prices { display: flex; flex-wrap: wrap; align-items: baseline; gap: calc(6 * var(--_u)); min-width: 0; margin-top: calc(2 * var(--_u)); }
  /* The price's typeface: --vio-price-font (a page that wants its prices in sans, as the struck price beside it), else the serif. */
  .card .p { font-family: var(--vio-price-font, var(--vio-font-serif, Georgia, 'Times New Roman', serif)); font-weight: 700; font-size: calc(19 * var(--_u)); }
  .card .p.reduced { color: var(--_sale); }
  .card .was { font-size: calc(11 * var(--_u)); text-decoration: line-through; color: var(--vio-color-text-secondary, #737373); }
  .card .tags { display: flex; flex-wrap: wrap; align-items: center; gap: calc(4 * var(--_u)); margin-top: calc(4 * var(--_u)); }
  .card .sale, .card .free { padding: calc(4 * var(--_u)) calc(7 * var(--_u)); font-size: calc(9 * var(--_u)); letter-spacing: .1em; text-transform: uppercase; font-weight: 700; white-space: nowrap; }
  .card .sale { background: var(--_sale); color: #fff; }
  /* The brand's promotion: its title, in the brand's badge colours when it has them. */
  .card .sale.promo { max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
  /* A free delivery: the soft green of «Gratis frakt» over the video and on the product page. */
  .card .free { background: var(--vio-discount-bg, #e8efe6); color: var(--vio-discount-color, #2d4b33); }
  .card .now { margin-top: auto; align-self: flex-end; padding-top: calc(4 * var(--_u)); display: inline-flex; align-items: center; gap: calc(5 * var(--_u)); font-size: calc(8 * var(--_u)); letter-spacing: .16em; text-transform: uppercase; font-weight: 700; }
  .card .now i { width: calc(6 * var(--_u)); height: calc(6 * var(--_u)); border-radius: 50%; background: var(--_mark); }
  .seek {
    display: flex; align-items: center; gap: 10px; padding: 0 14px; padding-bottom: max(14px, env(safe-area-inset-bottom));
    font-size: 10px; font-variant-numeric: tabular-nums; color: rgba(255,255,255,.9);
  }
  /* The bar is drawn here and not by the browser: the marks of the products have to sit on it, at
     the same place in every browser. Three layers: the line (what has played, in white), the marks,
     and the browser's own control on top, of which only the knob shows. A value's place on the line
     is the knob's centre: half a knob in from each end. */
  .seek .bar {
    position: relative; flex: 1; min-width: 0; height: 24px;
    --_knob: 14px;
    --_x: calc(var(--_knob) / 2 + (100% - var(--_knob)) * var(--_at, 0));
  }
  .seek .line {
    position: absolute; left: 0; right: 0; top: 50%; height: 3px; margin-top: -1.5px; border-radius: 2px;
    background: linear-gradient(to right, #fff var(--_x), rgba(255,255,255,.35) var(--_x));
  }
  .seek .marks { position: absolute; inset: 0; pointer-events: none; }
  /* Where a product comes up: the colour of the frame its card gets then. */
  .seek .marks i {
    position: absolute; top: 50%; left: calc(var(--_knob) / 2 + (100% - var(--_knob)) * var(--_m, 0));
    width: 3px; height: 11px; margin: -5.5px 0 0 -1.5px; border-radius: 2px;
    background: var(--_mark); box-shadow: 0 0 0 1px rgba(0,0,0,.35);
  }
  .seek input {
    position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; padding: 0; cursor: pointer; touch-action: none;
    -webkit-appearance: none; appearance: none; background: transparent;
  }
  .seek input::-webkit-slider-runnable-track { height: 100%; background: transparent; }
  .seek input::-moz-range-track { height: 100%; background: transparent; }
  .seek input::-webkit-slider-thumb {
    -webkit-appearance: none; appearance: none; width: 14px; height: 14px; margin-top: 5px; border: 0; border-radius: 50%;
    background: #fff; box-shadow: 0 1px 4px rgba(0,0,0,.45);
  }
  .seek input::-moz-range-thumb { width: 14px; height: 14px; border: 0; border-radius: 50%; background: #fff; box-shadow: 0 1px 4px rgba(0,0,0,.45); }
  .seek input:focus-visible { outline: 2px solid #fff; outline-offset: 2px; border-radius: 2px; }

  @keyframes vio-reel-spin { to { transform: rotate(360deg); } }
  @keyframes vio-reel-mark { 0%, 100% { opacity: .35; } 50% { opacity: 1; } }
  @keyframes vio-reel-unmute { 0% { opacity: 0; transform: scale(.9); } 5%, 92% { opacity: 1; transform: none; } 100% { opacity: 0; transform: none; } }
  @keyframes vio-reel-unmute-ring { 0% { box-shadow: 0 0 0 0 rgba(255,255,255,.45); } 70%, 100% { box-shadow: 0 0 0 18px rgba(255,255,255,0); } }
  @keyframes vio-reel-swipe { 0% { opacity: 0; transform: translateY(44px); } 18% { opacity: 1; } 68% { opacity: 1; transform: translateY(-44px); } 100% { opacity: 0; transform: translateY(-44px); } }
  @keyframes vio-reel-row { 0% { opacity: 0; transform: translateX(56px); } 18% { opacity: 1; } 68% { opacity: 1; transform: translateX(-56px); } 100% { opacity: 0; transform: translateX(-56px); } }
  @keyframes vio-reel-press { 0%, 100% { transform: scale(1); box-shadow: 0 0 0 0 rgba(255,255,255,.55); } 35% { transform: scale(.84); box-shadow: 0 0 0 0 rgba(255,255,255,.55); } 75% { transform: scale(1); box-shadow: 0 0 0 16px rgba(255,255,255,0); } }
  @keyframes vio-reel-dot { 0%, 100% { box-shadow: 0 0 0 0 transparent; } 50% { box-shadow: 0 0 0 4px color-mix(in srgb, var(--_mark) 24%, transparent); } }
  @media (prefers-reduced-motion: no-preference) {
    .wait i { animation: vio-reel-spin 2s linear infinite; }
    .card.current::after { animation: vio-reel-mark 2.4s ease-in-out infinite; }
    .card .now i { animation: vio-reel-dot 2.4s ease-in-out infinite; }
    .unmute, .hint { animation: vio-reel-unmute var(--_for, 6s) ease both; }
    .hint.swipe i { animation: vio-reel-swipe 1.6s ease-in-out infinite; }
    .hint.row i { animation: vio-reel-row 1.6s ease-in-out infinite; }
    /* A row at its far end: what is out of sight is behind it, and the finger goes the other way. */
    .hint.row.back i { animation-direction: reverse; }
    .hint.product i { animation: vio-reel-press 1.3s ease-in-out infinite; }
    .unmute span { animation: vio-reel-unmute-ring 1.8s ease-out infinite; }
  }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
`

/** The `--vio-*` tokens the view reads: carried over to it while it sits on `document.body`, away from the page's styles around the element. */
const STAGE_TOKENS: string[] = Array.from(new Set(Array.from(reelStyles.cssText.matchAll(/var\(\s*(--vio-[a-z0-9-]+)/g), (m) => m[1]!)))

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
  /**
   * The reel's texts. Each one is what Vio says for this reel when it says it
   * (the editor's «Texts», published with the reel — an empty one there is a
   * text that is not shown); these attributes are for a reel Vio says nothing
   * about, and their defaults are Norwegian.
   */
  /** On the card of the product the current second names. */
  @property({ type: String, attribute: 'cue-label' }) cueLabel = 'I videoen nå'
  /** Over the product cards. */
  @property({ type: String, attribute: 'products-label' }) productsLabel = 'Direkte kjøp'
  /**
   * On the ribbon of a card whose price is lowered. A `{percent}` in it is
   * left out there: how much lower is said over the video (`renderOffers`).
   */
  @property({ type: String, attribute: 'sale-label' }) saleLabel = 'Salg'
  /**
   * On the card of a product that has a free delivery for the page's country,
   * or whose brand the page's campaign gives one with a code. Empty: no card
   * says it, and the reel does not ask for the products' shipping rates.
   */
  @property({ type: String, attribute: 'free-shipping-label' }) freeShippingLabel = 'Gratis frakt'
  /**
   * Under the sound mark in the middle of a reel that covers the screen (see
   * `soundOffer`). Empty: the mark alone. The button's name for a screen
   * reader stays «Slå på lyd».
   */
  @property({ type: String, attribute: 'unmute-label' }) unmuteLabel = 'Trykk for lyd'
  /**
   * Under the finger a first-time reader on a phone sees move up, once, in a
   * reel of several videos that covers the screen (see `syncHints`). Empty:
   * the finger alone.
   */
  @property({ type: String, attribute: 'swipe-hint-label' }) swipeHintLabel = 'Sveip opp for neste video'
  /**
   * Under the finger that slides along the row of products, the hint after
   * that one — only for a video with more cards than its row shows. Empty:
   * the finger alone.
   */
  @property({ type: String, attribute: 'row-hint-label' }) rowHintLabel = 'Sveip for flere produkter'
  /** Under the finger that presses a product card, the last hint over the video. Empty: the finger alone. */
  @property({ type: String, attribute: 'product-hint-label' }) productHintLabel = 'Trykk for å se produktet'
  /**
   * Beside the finger that presses «Legg i handlekurv» on the product page a
   * card opened — the hint after those, drawn by the product page (see
   * `cartHintWanted`). Empty: the finger alone.
   */
  @property({ type: String, attribute: 'cart-hint-label' }) cartHintLabel = 'Trykk for å legge i handlekurven'
  /**
   * The reel covers the screen, its videos a feed the finger moves through.
   * The reader's expand button sets it; a page can set it too (a reel that
   * opens that way) and hears `vio:reel-expanded` when it changes. It stays
   * false for an experience Vio published with full screen off.
   */
  @property({ type: Boolean, reflect: true }) expanded = false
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
  /** The A/B test this reader is in and their half of it (core/experiment.ts); `null` when the experience on screen runs none, and in a preview. */
  private test: ExperimentAssignment | null = null
  @state() private products = new Map<number, Product>()
  /** The products' answer is in (whatever it brought); until then the cards are placeholders. */
  @state() private productsReady = false
  /** The products delivered for free here: their cards say so (`free-shipping-label`). */
  @state() private shipsFree: ReadonlySet<number> = new Set()
  @state() private status: Status = 'idle'
  @state() private active = 0
  @state() private muted = true
  /** The sound was offered in the middle for its seconds, or the reader went on to a product or the cart: the corner button is the way from here. */
  @state() private soundOfferSpent = false
  /** The first-time hint on screen (./reel-hints.ts). */
  @state() private hint: ReelScreenHint | null = null
  @state() private playing = false
  /** Where the video on screen is, and how long it is (seconds). */
  @state() private time = 0
  @state() private duration = 0
  @state() private media: MediaStatus = 'loading'
  /** The reel asked the video on screen to play and no frame has come yet. */
  @state() private waiting = false
  @state() private cueProductId: number | null = null
  /** Items in the reader's cart (all brands), on the cart button. */
  @state() private cartCount = 0
  /** Avatars that did not load here: the name's first letters take their place. */
  private readonly failedLogos = new Set<string>()
  private promotionsTimer: ReturnType<typeof setTimeout> | undefined
  /** Keeps the countdown to the campaign's end right, each second, without drawing the reel again (./offer-badges.ts). */
  private readonly offerClock = new OfferClock(this)
  /** The products that are a campaign's gift, as asked for (`giftOf`): the product, or null until — or unless — it comes. */
  private readonly gifts = new Map<string, Product | null>()
  private untrackTaps: (() => void) | null = null

  /** The reel's view: in the element's shadow root, or on `document.body` while the reel covers the screen. */
  private stage: HTMLDivElement | null = null
  /** The video elements that have a source, by position — and which element it was put in. */
  private attached = new Map<number, Attachment>()
  private observer: IntersectionObserver | null = null
  private unobserveImpression: (() => void) | null = null
  /** The same impression, watched on the surface while the reel covers the screen (see `observeForAnalytics`). */
  private unobserveCover: (() => void) | null = null
  /** The videos whose list of products an editor's preview has «sent» (it sends nothing); a reader's are the page's (`listsOf`). */
  private readonly ownLists = new Set<string>()
  /** The video events of each reel this tag has played a video of, by reel (`trackerOf`). */
  private readonly trackers = new Map<string, ReelTracking>()
  /** The next `play` of the active video comes from the reel (autoplay), not from a tap. */
  private autoplayIntent = false
  /** The reader paused: nothing starts the video again but them, or another video. */
  private userPaused = false
  /** The reader pressed play: the video plays where the reel alone would not have started it. */
  private userPlayed = false
  /** The browser refused to start the video by itself: the reel does not insist. */
  private autoplayBlocked = false
  /** The reader turned the sound off: it is their choice, nothing offers it again. */
  private soundOffByReader = false
  private soundOfferTimer: ReturnType<typeof setTimeout> | undefined
  /** The pause before the next hint, then the seconds of the one on screen. */
  private hintTimer: ReturnType<typeof setTimeout> | undefined
  /** Runs while the hint on screen has not been there long enough to be read; and how many times each has been shown in this page view. */
  private hintReadTimer: ReturnType<typeof setTimeout> | undefined
  /** Runs while a hint waits for what stands over the reel to go (`covered`). */
  private coverTimer: ReturnType<typeof setTimeout> | undefined
  private hintShows = new Map<ReelHint, number>()
  /** The hint the touch that is down took away: if that touch turns out to be what it showed, it was understood. */
  private hintTaken: ReelScreenHint | null = null
  /** The product whose page was asked to show the add-to-cart hint (see `openProduct`); null when the last one opened was not. */
  private cartHintFor: string | null = null
  /** The finger along the row goes the other way (see `rowAtEnd`); decided when that hint is shown. */
  private hintBack = false
  /** The card the finger of the product hint is on (see `cardInSight`). */
  private hintCard: number | undefined
  /** How many times in a row the browser cut a video's start short (see `tryPlay`). */
  private cutShort = new WeakMap<HTMLVideoElement, number>()
  /** The neighbours the reel has readied, or tried to: once per source (see `prime`). */
  private primed = new WeakSet<HTMLVideoElement>()
  /** The neighbours being readied now: started in silence, to rest on their first frame. */
  private priming = new Set<HTMLVideoElement>()
  /** A `play` event that comes from the reel readying a neighbour, still to arrive: nobody's play. */
  private primeOwed = new WeakSet<HTMLVideoElement>()
  /** Which way the reader last moved through the feed: the neighbour on that side is the one readied (`nextIndex`). */
  private heading: 1 | -1 = 1
  /** Which of the strip's players draws each video on it: position → player (see `playersFor`). */
  private players = new Map<number, number>()
  /** A player whose last source is still being taken out: the next one waits for it. */
  private releasing = new WeakMap<HTMLVideoElement, Promise<void>>()
  /** The players a tap of the reader's has allowed to be heard (see `allowSound`). */
  private soundAllowed = new WeakSet<HTMLVideoElement>()
  /** This browser stopped the video on screen when a neighbour was started: on this page the reel does not start another. */
  private primingStops = false
  /** The reader is moving the bar: the video's own clock does not move it meanwhile. */
  private scrubbing = false
  private tabVisible = true
  private loadTimer: ReturnType<typeof setTimeout> | null = null
  private scrollLocked = false
  /* Before the analytics manager's own listeners (which flush by beacon): a
     capture listener on window runs first for both events. */
  private readonly onPageVisibility = (ev: Event) => {
    const hidden = ev.type === 'pagehide' || document.visibilityState === 'hidden'
    if (hidden) {
      this.releaseHeldStart()
      this.flushTrackers()
    }
    if (ev.type !== 'visibilitychange') return
    this.tabVisible = !hidden
    // A tab nobody looks at plays nothing; back on it, the video goes on unless the reader had paused it.
    if (hidden) this.videoEl(this.active)?.pause?.()
    else {
      this.syncPlayback()
      this.watchForSelfOpen()
    }
  }
  private loadToken = 0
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

  static override styles = [promotionPriceStyles, offerBadgeStyles, reelStyles, reelArriveStyles, reelSkeletonStyles]

  // ── The view and where it sits ────────────────────────────────────────────

  /**
   * The reel draws into a view of its own (`stage`), inside the element's
   * shadow root. Covering the screen moves that view — not the element — to
   * `document.body`: above whatever the page stacks around the element, and
   * below the product page, the cart and the checkout.
   */
  protected override createRenderRoot(): HTMLElement | DocumentFragment {
    const hostRoot = this.shadowRoot ?? this.attachShadow({ mode: 'open' })
    const hostStyle = document.createElement('style')
    hostStyle.textContent = ':host{display:block;box-sizing:border-box;width:100%}:host([hidden]){display:none}'
    const stage = document.createElement('div')
    stage.setAttribute(REEL_STAGE_ATTR, '')
    stage.setAttribute('exportparts', 'reel')
    const root = stage.attachShadow({ mode: 'open' })
    adoptStyles(root, (this.constructor as typeof LitElement).elementStyles)
    this.renderOptions.renderBefore ??= root.firstChild
    hostRoot.append(hostStyle, stage)
    this.stage = stage
    // Anything the reader does in the reel: from then on nothing is changed under them (see `offerNewer`).
    const touch = () => {
      this.touched = true
    }
    for (const type of ['pointerdown', 'keydown', 'click']) root.addEventListener(type, touch, { capture: true, passive: true })
    return root
  }

  /** Puts the view where `expanded` says: over the page, or back in the element. */
  private syncStage(): void {
    const stage = this.stage
    const hostRoot = this.shadowRoot
    if (!stage || !hostRoot || typeof document === 'undefined' || !document.body) return
    const open = this.expanded && this.status === 'ready' && this.isConnected
    const isOpen = stage.parentNode === document.body
    if (open === isOpen) return
    this.endDrag(true)
    if (open) {
      // Where the video is in the article: the view grows from there.
      const from = this.renderRoot.querySelector('.surface')?.getBoundingClientRect?.()
      // The element keeps its place in the article while its view is away.
      const height = this.getBoundingClientRect().height
      if (height > 0) this.style.minHeight = `${Math.round(height)}px`
      // The page's look around the element does not reach document.body: its tokens go with the view.
      try {
        const computed = getComputedStyle(this)
        for (const name of STAGE_TOKENS) {
          const value = computed.getPropertyValue(name).trim()
          if (value) stage.style.setProperty(name, value)
        }
      } catch {
        /* the defaults */
      }
      stage.setAttribute('data-expanded', '')
      stage.setAttribute('role', 'dialog')
      stage.setAttribute('aria-label', this.doc?.title || 'Video')
      document.body.appendChild(stage)
      // The page under it stays where it is — the lock the product page, the cart and the checkout share, so they can open over the reel.
      lockPageScroll()
      this.scrollLocked = true
      this.growFrom(from)
    } else {
      stage.removeAttribute('data-expanded')
      stage.removeAttribute('role')
      stage.removeAttribute('aria-label')
      stage.removeAttribute('style')
      hostRoot.appendChild(stage)
      this.style.removeProperty('min-height')
      if (this.scrollLocked) unlockPageScroll()
      this.scrollLocked = false
    }
    this.dispatchEvent(new CustomEvent<ReelExpandedDetail>('vio:reel-expanded', { detail: { expanded: open }, bubbles: true, composed: true }))
    if (this.status !== 'ready') return
    // The same button opens and closes: the reader's place is kept on it. A reel that opened by itself
    // was not asked for by any key or tap: the keyboard goes into it (Escape closes it), without a ring
    // lit on a button nobody pressed.
    const byItself = open && this.openingByItself
    this.openingByItself = false
    ;(this.renderRoot.querySelector(byItself ? '.surface' : '.ctrl.expand') as HTMLElement | null)?.focus?.({ preventScroll: true })
    // The neighbours came (or went) with the view: wire what is there now, and go on playing.
    void this.activate(this.active)
  }

  // ── Lifecycle ─────────────────────────────────────────────────────────────

  override connectedCallback(): void {
    super.connectedCallback()
    this.connectedAt = nowMs()
    // Every tap on one of the reel's buttons is reported (`cta_click`, location `reel`), wherever its view is.
    this.untrackTaps?.()
    this.untrackTaps = trackCtaClicks(this, 'reel', this.tapContext)
    // From the mount, before `Vio.init()` has even run: a reel about to play goes first on the connection.
    if (!this.preview && !this.noAutoplay && this.nearScreen()) this.holdConnection()
    if (!this.preview) this.slotRegistration.connect(this.slotAttributes())
    if (typeof window !== 'undefined') {
      window.addEventListener('visibilitychange', this.onPageVisibility, { capture: true })
      window.addEventListener('pagehide', this.onPageVisibility, { capture: true })
    }
    try {
      Vio.cart.addEventListener('change', this.onCartChange)
      this.onCartChange()
    } catch {
      /* no cart here: the button shows no count */
    }
    // One of the page's reels from now on (./reel-page.ts).
    enterPage(this)
    this.stopPageListening?.()
    this.stopPageListening = onPageChange(this.onPageChanged)
    void this.load()
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.untrackTaps?.()
    this.untrackTaps = null
    this.loadToken++
    this.teardownPlayback()
    this.freeConnection()
    this.dropSkeletons()
    // The page took the element away while its view covered the screen: the view goes with it.
    this.syncStage()
    try {
      Vio.cart.removeEventListener('change', this.onCartChange)
    } catch {
      /* nothing to undo */
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('visibilitychange', this.onPageVisibility, { capture: true })
      window.removeEventListener('pagehide', this.onPageVisibility, { capture: true })
    }
    this.unobserveImpression?.()
    this.unobserveImpression = null
    this.unobserveCover?.()
    this.unobserveCover = null
    this.slotRegistration.clear()
    if (this.coverTimer !== undefined) clearTimeout(this.coverTimer)
    this.coverTimer = undefined
    this.cartHintFor = null
    if (typeof document !== 'undefined') document.removeEventListener('vio:cart-hint', this.onCartHint)
    this.stopPageListening?.()
    this.stopPageListening = null
    this.settled = false
    exitPage(this)
  }

  /** Vio decides whether this experience opens over the screen (ADR-0054), not the page. Not known yet = as always. */
  private get fullscreenAllowed(): boolean {
    return this.doc?.player.fullscreen !== false
  }

  /**
   * Full screen is off for an experience with several videos: with no feed to
   * open, they are drawn one below the other in the article, and the page's
   * scroll does what the finger does in the feed.
   */
  private get stacked(): boolean {
    return !this.fullscreenAllowed && (this.doc?.videos.length ?? 0) > 1
  }

  // ── Every reel of the page is one player (./reel-page.ts) ─────────────────

  /** A reel, for what the tags of the page share about it in this page view. */
  private reelKey(what: string, doc: Experience | null = this.doc): string {
    return pageKey('reel', what, Vio.config?.apiKey, doc?.id)
  }

  /** The other tags of the page that show a reel to a reader. */
  private fellows(): VioReel[] {
    return pageMembers().filter((el): el is VioReel => el instanceof VioReel && el !== this && el.status === 'ready' && !!el.doc && !el.quiet)
  }

  /**
   * The videos of the other tags of the page that this one has had in its
   * player, in the order it learnt of them.
   *
   * What the tag can have under its frame goes by POSITION: its own reel's
   * videos first, at their place in the reel — a tag alone on its page has no
   * others —, then these. A video keeps its position for as long as the tag
   * shows this document, whatever comes to the page or leaves it, so nothing
   * that goes by position (the players, what is wired, what has shown a
   * frame) is ever told of a change. The order the reader goes through them
   * is another matter: `order`.
   */
  private guests: Place[] = []

  /** The video at a position (see `guests`). */
  private videoAt(index: number): ExperienceVideo | undefined {
    const own = this.doc?.videos
    if (!own || index < 0) return undefined
    return index < own.length ? own[index] : this.guests[index - own.length]?.video
  }

  /** `video` as another tag's, or undefined: it is of this tag's own reel. */
  private guestOf(video: ExperienceVideo | null | undefined): Place | undefined {
    return video && this.guests.length ? this.guests.find((g) => g.video === video) : undefined
  }

  /** The reel a video under this tag's frame belongs to. */
  private docOf(video: ExperienceVideo | null | undefined): Experience | null {
    return this.guestOf(video)?.doc ?? this.doc
  }

  /** The tag that places a video: it has its products, its texts and its slot. */
  private hostOf(video: ExperienceVideo | null | undefined): VioReel {
    return this.guestOf(video)?.host ?? this
  }

  /** A video's place in ITS reel: what its events say. */
  private reelIndexOf(video: ExperienceVideo): number {
    return this.guestOf(video)?.index ?? this.doc?.videos.indexOf(video) ?? -1
  }

  /** The position this tag has a video of the page at — a new one for a video of another tag it had not met. */
  private positionOf(place: Place, own: Experience): number {
    if (place.host === this) return place.index
    if (place.doc.id === own.id) {
      // Another tag of this tag's own reel: the video is one of its own.
      const at = own.videos.findIndex((v) => v.id === place.video.id)
      if (at >= 0) return at
    }
    let at = this.guests.findIndex((g) => g.doc.id === place.doc.id && g.video.id === place.video.id)
    // Met before: it is what its tag shows now (another revision, another tag of the same reel).
    if (at >= 0) this.guests[at] = place
    else at = this.guests.push(place) - 1
    return own.videos.length + at
  }

  private orderMemo: { own: Experience; version: number; expanded: boolean; order: number[] } | null = null

  /**
   * The positions the reader goes through, in order — a ring (`step`).
   *
   * In the article: the tag's own reel, as Vio orders it. Covering the screen:
   * every video the tags of the page place, in the page's order, each once
   * (the same video of the same reel placed twice is the first one) — this
   * tag's own among them, where the page has them. Read anew whenever a tag
   * tells the page something (`pageChanged`): a reel that arrives while the
   * player is open takes its place in the ring, and the reader stays on the
   * video they are on — its position is the same.
   */
  private get order(): number[] {
    const own = this.doc
    if (!own) return []
    const version = pageVersion()
    const memo = this.orderMemo
    if (memo && memo.own === own && memo.version === version && memo.expanded === this.expanded) return memo.order
    let order = own.videos.map((_video, i) => i)
    if (this.expanded && !this.quiet) {
      const ring: number[] = []
      const seen = new Set<string>()
      let mine = false
      for (const el of pageMembers()) {
        if (!(el instanceof VioReel) || el.status !== 'ready' || !el.doc || el.quiet) continue
        if (el === this) mine = true
        const doc = el.doc
        doc.videos.forEach((video, index) => {
          const key = `${doc.id}|${video.id}`
          if (seen.has(key)) return
          seen.add(key)
          ring.push(this.positionOf({ host: el, doc, video, index }, own))
        })
      }
      if (mine) order = ring
    }
    this.orderMemo = { own, version, expanded: this.expanded, order }
    return order
  }

  /** How many videos the reader can go through from here: the tag's own reel in the article, the page's in its player. */
  private get count(): number {
    return this.order.length
  }

  /**
   * The position `delta` places on from `from` — a ring: after the last comes
   * the first, and before the first the last, by the finger, the arrows, the
   * keys, or a video that ends (Angelo, 2026-12-09: «después del 10 que
   * vuelva a empezar, aunque siga escroleando»).
   */
  private step(from: number, delta: number): number {
    const order = this.order
    const n = order.length
    if (!n) return 0
    const at = Math.max(0, order.indexOf(from))
    return order[(((at + delta) % n) + n) % n]!
  }

  /** This tag's load has come to rest — with a reel to show, or with nothing: the tags after it in the document need not wait for it (`load`). */
  private settled = false

  private settle(): void {
    if (this.settled) return
    this.settled = true
    pageChanged()
  }

  /** A tag before this one in the document has not said yet whether it has a reel to show. */
  private earlierPending(): boolean {
    for (const el of pageMembers()) {
      if (el === this) return false
      if (el instanceof VioReel && !el.preview && !el.settled) return true
    }
    return false
  }

  /** Until every tag before this one has come to rest, or the page has its settings — and not for ever: a tag that never answers does not hold the page. */
  private earlierSettled(token: number): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer)
        stop()
        resolve()
      }
      const stop = onPageChange(() => {
        if (token !== this.loadToken || pageLeader() || !this.earlierPending()) done()
      })
      const timer = setTimeout(done, REEL_LEADER_WAIT_MS)
    })
  }

  /** No tag that could open by itself comes before this one in the document. One still on its way counts: it is the page's first if it gets a reel. */
  private firstOfThePage(): boolean {
    for (const el of pageMembers()) {
      if (el === this) return true
      if (!(el instanceof VioReel) || el.preview || el.noAutoplay) continue
      if (!el.settled || (el.status === 'ready' && !!el.doc && !el.quiet)) return false
    }
    return true
  }

  /** What the page's first reel decided is this tag's too — also when that reel decides again (another revision of it arrived). */
  private followLeader(): void {
    const leader = pageLeader<PageSettings>()
    const doc = this.doc
    if (!leader || leader.host === this || !doc) return
    this.test = leader.test
    if (!samePlayer(doc.player, leader.player)) this.doc = { ...doc, player: leader.player }
  }

  private stopPageListening: (() => void) | null = null

  /** A tag of the page said something the others go by (`pageChanged`). */
  private readonly onPageChanged = (): void => {
    if (!this.isConnected || this.status !== 'ready' || !this.doc || this.quiet) return
    this.followLeader()
    // Another tag came to the page: from now on how much of each shows is what decides whose turn it is.
    if (this.observer && !this.fineSteps && !this.stacked && this.onPage && pageMembers().length > 1) this.observePlace()
    if (!this.expanded) return
    // The page's player is open here: its ring, or what a video of another tag has to show, may be different now.
    this.requestUpdate()
    if (this.shown && this.activatedOnce) this.trackVideoList(this.active)
  }

  /** In the feed a video that ends hands over to the next one; anywhere else it repeats. */
  private get advances(): boolean {
    return this.expanded && this.count > 1
  }

  override willUpdate(changed: Map<string, unknown>): void {
    // Full screen is off for this experience: the reel stays in the article, whoever asked for it.
    if (this.expanded && !this.fullscreenAllowed) this.expanded = false
    // Open once — by itself, by the reader or by the page: from then on only the button opens it.
    if (changed.has('expanded') && this.expanded) {
      this.openedOnce = true
      this.stopSelfOpen()
      // The page's player has covered the screen: no tag of the page opens it by itself from now on.
      if (!this.quiet) keepOnPage(pageKey('reels', 'opened'), true)
      // Every time the reel takes the screen, a sound the reader has not decided about is offered anew.
      this.renewSoundOffer()
    }
    // Out of the page's player the tag is its own reel again: left on a video of another tag's, it goes back to the
    // one of its own it was last on — before anything is drawn, so the article never shows another reel in its place.
    if (changed.has('expanded') && !this.expanded && this.doc && this.status === 'ready' && this.active >= this.doc.videos.length) {
      this.turnTo(this.lastOwn)
    }
    // Another video, or another experience, takes the place: what is around it comes in anew (./reel-arrive.ts).
    // One below the other nothing takes anything's place: every video keeps its own block.
    if (changed.has('active') || changed.has('doc')) {
      if (!this.stacked) this.arrival = nextArrival(this.arrival)
      // A video that takes the place without a frame of its own yet has its poster drawn over it (`veil`).
      const el = this.doc ? this.videoEl(this.active) : null
      this.veil = !el || el.readyState < 2 ? { index: this.active, gone: false } : null
    }
    // The reel's first surface, drawn where its own shapes were showing (./reel-skeleton.ts): its row of cards
    // does not come in again, and the bar's shape stays through the moment before its video is asked for.
    // Another video, or the move to the whole screen, is an arrival like any other.
    if (changed.has('doc') && !changed.get('doc') && this.doc) {
      this.carried = this.skeletons && !this.expanded
      if (this.skeletons) this.startHandover()
    } else if (changed.has('doc') || changed.has('active') || changed.has('expanded')) this.carried = false
    // Another video, another document: no card of it was drawn as a shape yet.
    if (changed.has('doc') || changed.has('active')) this.shaped.clear()
    // In the feed another video comes to rest under the frame that showed its shapes (`renderComing`): the real
    // parts take their place. Any other arrival — another document, the move to the whole screen — is not one.
    if (changed.has('doc') || changed.has('active') || changed.has('expanded')) {
      this.landed = changed.has('active') && !changed.has('doc') && !changed.has('expanded') && this.slides
      this.landedFrom = this.landed ? Number(changed.get('active')) : -1
    }
    // Nothing is on its way any more: the shapes that stood for it go.
    if (!this.pending) this.dropSkeletons()
    // It plays, or the reader moved it along its bar: the poster over it goes, once — a pause does not bring it back
    // (what a video's own poster does).
    if (this.veil && !this.veil.gone && this.veil.index === this.active && this.media === 'ready' && (this.playing || this.time > 0)) {
      this.veil = { index: this.active, gone: true }
    }
  }

  override updated(changed: Map<string, unknown>): void {
    if (!this.preview) this.slotRegistration.sync(this.slotAttributes())
    // A new experience (id or object) after the first load: load again. The
    // first render also reports these as changed; `loadedFor` tells them apart.
    // (A tag the page took away loads nothing: it has no slot any more, and it starts over if it is put back.)
    if (!this.isConnected) {
      /* nothing to load for */
    } else if ((changed.has('experienceId') || changed.has('experience')) && this.loadKey() !== this.loadedFor) void this.load()
    // The slot arrived or changed after the first load (React sets it once mounted): what it holds may be another experience.
    else if (!this.experience && this.loadedSlot !== undefined && this.effectiveSlot !== this.loadedSlot) void this.load()
    // After the ready render, off the update cycle: activating a video sets state.
    // Also when another experience takes the place of one that was ready (the status does not change then).
    if ((changed.has('status') || changed.has('doc')) && this.status === 'ready') {
      queueMicrotask(() => {
        this.setupPlayback()
        this.openOnLoad()
      })
    }
    if (changed.has('expanded') || changed.has('status')) this.syncStage()
    // The player that covers the screen is the one that plays, and the tags behind it rest; closed, the turn is the page's again.
    if (changed.has('expanded') && this.onPage) {
      settleTurn(this.pageTag)
      // Closed where the reader is not (it had opened from below what the page shows), or where another tag has the turn: it rests.
      if (!this.shown) this.pauseAll()
    }
    // Out of the player, no other tag's reel is being seen here any more.
    if (changed.has('expanded') && !this.expanded) this.watchGuest()
    // Out of the feed nothing moves under the frame: it is as drawn.
    if (changed.has('expanded') && !this.expanded) this.frameRests()
    // The reel took the screen after its products were in: it is watched there from now (see `observeForAnalytics`).
    if (changed.has('expanded') && this.expanded && this.productsReady) this.observeForAnalytics()
    if (changed.has('freeShippingLabel')) this.askShipping()
    // A row drawn anew, or one that lost the card it stood on, says which card is in front (a row that moves says it itself).
    for (const rail of Array.from(this.renderRoot.querySelectorAll<HTMLElement>('.rail'))) {
      if (!rail.querySelector('.card[data-front]')) this.markFront(rail)
    }
    if (changed.has('media') || changed.has('active') || changed.has('products') || changed.has('expanded')) this.warmAround()
    if (this.pending) this.armSkeletons()
    // The offer's seconds count from the first time it is drawn.
    if (this.soundOfferTimer === undefined && this.soundOffer) {
      this.soundOfferTimer = setTimeout(() => this.endSoundOffer(), REEL_SOUND_OFFER_MS)
    }
    // Another video took the place: the pause before a hint starts over on it.
    if (changed.has('active') && !this.hint && this.hintTimer !== undefined) {
      clearTimeout(this.hintTimer)
      this.hintTimer = undefined
    }
    this.syncHints()
  }

  /** What the last `load()` was for: the object itself, or the id. */
  private loadedFor: unknown = undefined
  /** The slot the last `load()` resolved with (undefined before the first). */
  private loadedSlot: string | undefined = undefined
  /** The video of its own reel the tag was last on (see `willUpdate`). */
  private lastOwn = 0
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
    // The tags after this one wait for it again; a player that had its videos has them no more.
    const had = this.status === 'ready' && !!this.doc
    this.settled = false
    if (!replacement) {
      this.touched = false
      this.newer.clear()
      this.gone.clear()
    }
    // The impression not sent yet is of what is on screen when it is sent, not of what this load replaces.
    this.unobserveImpression?.()
    this.unobserveImpression = null
    this.unobserveCover?.()
    this.unobserveCover = null
    this.teardownPlayback()
    this.trackers.clear()
    this.doc = null
    this.guests = []
    this.orderMemo = null
    this.lastOwn = 0
    this.products = new Map()
    this.productsReady = false
    this.shipsFree = new Set()
    this.active = 0
    this.time = 0
    this.duration = 0
    this.media = 'loading'
    this.waiting = false
    this.playing = false
    this.userPaused = false
    this.userPlayed = false
    this.autoplayBlocked = false
    this.failedLogos.clear()
    this.stopPromotions()
    this.offerClock.end = null
    // Until the first frame, this reel's video comes before what the page only needs later.
    if (!this.noAutoplay) this.holdConnection()
    if (had) pageChanged()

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
        this.settle()
        return
      }
      if (own) {
        this.status = 'loading'
        this.warmPlayer(own)
      }
      // The page's own experience is asked for at once; what the slot holds is
      // known with the bootstrap. If the slot holds another one, that one wins.
      const ownFetch = own ? this.fetchExperience(own, token) : null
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
          const doc = await this.fetchExperience(placed, token)
          if (token !== this.loadToken || !doc) return
          if (!this.gone.has(doc.id)) void this.load(this.newer.get(doc.id) ?? doc)
        })
      }
      const placed = ownFetch && !slotKnown ? 0 : await placedSoon
      if (token !== this.loadToken) return
      if (placed && placed !== own) {
        this.status = 'loading'
        this.warmPlayer(placed)
        experience = await this.fetchExperience(placed, token)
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
      // What the service said meanwhile about the one this reader had from an earlier visit:
      // it is gone, or another revision is published — that one.
      if (this.gone.has(experience.id)) {
        this.rest('error')
        return
      }
      experience = this.newer.get(experience.id) ?? experience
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

    // The page's settings are its first reel's (./reel-page.ts). This tag waits for the ones before it in the
    // document to say whether they have a reel — unless the page has its settings already. Alone, or first, it
    // waits for nobody.
    const reader = !this.preview && experience.preview !== true
    if (reader && experience.videos.length && !pageLeader() && this.earlierPending()) {
      await this.earlierSettled(token)
      if (token !== this.loadToken) return
      // What the service said meanwhile, as above.
      if (this.gone.has(experience.id)) {
        this.rest('error')
        return
      }
      experience = this.newer.get(experience.id) ?? experience
    }
    const leader = reader ? pageLeader<PageSettings>() : null
    if (leader && leader.host !== this) {
      // Another reel leads the page: its player and its half of its A/B test. This reel's own are not read —
      // no exposure for its test —, and what it reports says the page's.
      this.test = leader.test
      experience = { ...experience, player: leader.player }
    } else {
      // An experience that runs an A/B test: this reader's half, before anything is drawn or takes the screen.
      experience = this.placeInTest(experience)
      // The first reel of the page that has something to show: what it got holds for every reel of the page.
      if (reader && experience.videos.length) leadPage<PageSettings>({ host: this, test: this.test, player: experience.player })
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
    if (reader) {
      // What the reader said about the sound is the page's: a reel that arrives later has it.
      const sound = oncePerPage<{ muted: boolean; offByReader: boolean } | null>(pageKey('reels', 'sound'), () => null)
      if (sound) {
        this.muted = sound.muted
        this.soundOffByReader = sound.offByReader
      }
    }
    this.warmVideoHost(experience)
    // The cards start from the products the page already has; the reel's own answer takes their place below.
    this.products = this.productsOfPage(experience)
    this.status = 'ready'
    this.settle()
    this.drawWithBootstrap(token)
    const products = await this.fetchProducts(experience)
    if (token !== this.loadToken) return
    this.products = products
    this.productsReady = true
    // A player of the page that has this reel's videos draws their cards now.
    pageChanged()
    this.watchPromotions()
    this.askShipping()
    this.observeForAnalytics()
    // The list of the video on screen waited for its products' names and prices.
    // `shown`, as on arrival at a video: a reel that covers the screen is seen
    // even while its place in the article is out of sight (it was never counted there).
    if (this.shown && this.activatedOnce) this.trackVideoList(this.active)
  }

  /**
   * The experience as this reader gets it. One that runs an A/B test
   * (`experiment`) splits its readers: each gets their half's `player` in the
   * place of the document's — the half is chosen once per browser and test
   * and kept (core/experiment.ts) — and every event of the reel says which
   * test and which half. The document itself (the one this browser keeps) is
   * not touched. An editor's preview is no reader: it shows the document's own.
   *
   * `experiment_exposure` goes out here, once per page view: the reader is in
   * the half whether or not they ever get to the reel, and a half that keeps
   * the reel down in the article must count the ones who never scroll to it.
   */
  private placeInTest(experience: Experience): Experience {
    this.test = null
    if (!experience.experiment || this.preview || experience.preview === true) return experience
    let mayPersist = true
    try {
      mayPersist = Vio.analytics.mayPersist !== false
    } catch {
      /* as a host that asked for nothing */
    }
    const placed = placeReader(experience.experiment, experience.player, { persist: mayPersist })
    if (!placed.assignment) return experience
    this.test = placed.assignment
    const mine = { ...experience, player: placed.player }
    if (firstExposure(experience.id, placed.assignment.experimentId)) {
      try {
        const credit = this.attribution(mine)
        const campaignId = (credit as { campaignId?: unknown }).campaignId
        this.trackSafe('experiment_exposure', {
          // Sent before the page's bootstrap may be in: the experience's own campaign then, as for a tap.
          context: { ...credit, campaignId: typeof campaignId === 'number' ? campaignId : mine.campaignId, ...this.experienceContext(mine) },
        })
      } catch {
        /* analytics never breaks a load */
      }
    }
    return mine
  }

  /**
   * The reel is drawn before the page's bootstrap may be in — the video goes
   * first — and what the campaign offers comes with it (`offerOf`): the reel
   * is drawn again once it is in. (A reel with products is drawn again by
   * their answer, which waits for the bootstrap too; a reel without has only
   * this.) A bootstrap that fails changes nothing.
   */
  private drawWithBootstrap(token: number): void {
    try {
      if (Vio.bootstrapCache || !Vio.isInitialized) return
      void Vio.bootstrap().then(
        () => {
          if (token === this.loadToken) this.requestUpdate()
        },
        () => undefined,
      )
    } catch {
      /* the reel says nothing of the campaign */
    }
  }

  /** A state the reel does not leave by itself: none of it needs the connection first any more. */
  private rest(status: Status): void {
    this.status = status
    this.freeConnection()
    this.settle()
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
  /** The reader has done something in the reel since it loaded. */
  private touched = false
  /** Revisions published since the reader's last visit, by experience, as they arrive during this load. */
  private newer = new Map<number, Experience>()
  /** Experiences the service said are gone during this load. */
  private gone = new Set<number>()

  /**
   * The published revision of an experience. A reader who has one from an
   * earlier visit gets that one at once, and the service is asked meanwhile:
   * what it answers is stored and, when it is another revision, offered to
   * what is on screen (`offerNewer`). An experience the service no longer has
   * (404) is forgotten and taken down under the same rule.
   */
  private async fetchExperience(id: number, token: number): Promise<Experience | null> {
    const key = experienceCacheKey(Vio.config.apiKey, id)
    // The tags of a page that show the same reel ask once between them, and every one of them hears what the service says later.
    const shared = this.preview ? '' : pageKey('reel', 'experience', key)
    const asked = shared
      ? oncePerPage(shared, () => {
          const first = askExperience(id, key)
          // A tag that mounts from now on starts from what the service said — the revision it has — or asks anew.
          void first.later?.then((said) => {
            if (said === 'gone') forgetOnPage(shared, first)
            else if (said) keepOnPage<AskedExperience>(shared, { now: Promise.resolve(said), later: null }, first)
          })
          first.now.catch(() => forgetOnPage(shared, first))
          return first
        })
      : askExperience(id, key)
    void asked.later?.then((said) => {
      if (said === 'gone') this.offerGone(id, token)
      else if (said) this.offerNewer(said, token)
    })
    try {
      return await asked.now
    } catch (err) {
      this.warn(`experience ${id} could not be loaded —`, err)
      return null
    }
  }

  /** Nothing would be taken from under the reader: they have not touched the reel, it does not cover the screen, and its video has barely started. */
  private get untouched(): boolean {
    return !this.touched && !this.expanded && this.time < REEL_NEWER_UNTIL_S
  }

  /**
   * A revision published since this reader's last visit arrived. Before the
   * one they had is on screen, it simply is the one shown. With that one on
   * screen it takes its place only while `untouched`; otherwise it waits,
   * stored, for the next open (ADR-0042 point 8: never mid-interaction).
   */
  private offerNewer(fresh: Experience, token: number): void {
    if (token !== this.loadToken) return
    this.newer.set(fresh.id, fresh)
    const doc = this.doc
    // Still loading: `load()` picks it up from `newer`.
    if (!doc || this.status !== 'ready') return
    if (doc.id !== fresh.id || doc.revision === fresh.revision || !this.untouched) return
    void this.load(fresh)
  }

  /** The experience on screen, shown from an earlier visit, no longer exists: taken down under the same rule. */
  private offerGone(id: number, token: number): void {
    if (token !== this.loadToken) return
    this.gone.add(id)
    const doc = this.doc
    // Still loading: `load()` reads `gone`.
    if (!doc || this.status !== 'ready' || doc.id !== id || !this.untouched) return
    this.loadToken++
    this.teardownPlayback()
    this.trackers.clear()
    this.doc = null
    this.guests = []
    this.orderMemo = null
    this.rest('error')
    pageChanged()
    this.warn(`experience ${id} is no longer published — not shown`)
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
      const ids = refs.map((r) => r.productId)
      const ask = () =>
        Vio.commerceFor(experience.sponsorId, { campaignId: experience.campaignId }).channel.product.getByIds({
          product_ids: ids,
          currency: this.currency,
          image_size: 'large',
        })
      // A reel's products are asked for once for the page, whichever of its tags gets there first.
      const shared = this.quiet || experience.preview === true ? '' : this.reelKey(`products|${experience.sponsorId}|${experience.campaignId}|${this.currency}|${ids.join(',')}`, experience)
      let list: Product[]
      if (shared) {
        const asked = oncePerPage(shared, ask)
        // They did not load: the next tag to mount asks again.
        asked.catch(() => forgetOnPage(shared, asked))
        list = await asked
      } else list = await ask()
      for (const p of list) out.set(Number(p.id), p)
    } catch (err) {
      // The videos still play; the cards of the products that did not load are left out.
      this.warn('products of the experience could not be loaded —', err)
    }
    return out
  }

  /** The reel has been within a screen of the reader: what only its cards need is worth asking for. */
  private nearSeen = false
  /** The load whose cards already asked for their shipping rates. */
  private shippingAskedFor = 0

  /**
   * «Gratis frakt» on the cards: which products of the experience have a free
   * delivery for the page's country (core/ships-free.ts). Asked once per
   * experience, only for a reel the reader is near, and after whatever needs
   * the connection first — this reel's first frame. One request for all the
   * products, and none when the surface's snapshot has their rates.
   */
  private askShipping(): void {
    const doc = this.doc
    if (!doc || !this.productsReady || !this.nearSeen || !this.products.size) return
    if (!this.labelOf('freeShipping') || this.shippingAskedFor === this.loadToken) return
    const token = (this.shippingAskedFor = this.loadToken)
    const products = this.products
    try {
      whenConnectionFree(() => void this.readShipping(doc, products, token))
    } catch {
      /* a badge, never an error */
    }
  }

  private async readShipping(experience: Experience, products: Map<number, Product>, token: number): Promise<void> {
    if (token !== this.loadToken) return
    try {
      const ctx = { campaignId: experience.campaignId }
      // A brand whose checkout picks the delivery: its rate in Vio is a placeholder.
      if (shippingPickedAtCheckout(Vio.sponsorCommerce(experience.sponsorId, ctx)?.commerce)) return
      const catalogue = Vio.commerceFor(experience.sponsorId, ctx).channel.product as {
        getShippingRatesByIds?: (ids: number[], o?: { currency?: string }) => Promise<Map<number, ProductShippingRate[] | null>>
      }
      if (typeof catalogue.getShippingRatesByIds !== 'function') return
      const ids = [...products.keys()]
      const ask = () => catalogue.getShippingRatesByIds!(ids, { currency: this.currency })
      // One request for the reel's rates, as for its products.
      const shared = this.quiet || experience.preview === true ? '' : this.reelKey(`shipping|${experience.sponsorId}|${experience.campaignId}|${this.currency}|${ids.join(',')}`, experience)
      let rates: Map<number, ProductShippingRate[] | null>
      if (shared) {
        const asked = oncePerPage(shared, ask)
        asked.catch(() => forgetOnPage(shared, asked))
        rates = await asked
      } else rates = await ask()
      if (token !== this.loadToken) return
      const campaign = Vio.campaignFreeShipping(experience.sponsorId, ctx)
      const here = campaign && campaignFreeShippingAppliesIn(campaign, getGlobalCountryCode()) ? campaign : null
      const free = new Set<number>()
      for (const [id, p] of products) {
        if (productShipsFree(rates.get(id), { currency: p.price?.currency_code ?? this.currency, campaign: here })) free.add(id)
      }
      this.shipsFree = free
      pageChanged()
    } catch {
      /* the cards stay as they are */
    }
  }

  private applyTheme(experience: Experience): void {
    for (const [k, v] of safeThemeEntries(experience.theme)) this.style.setProperty(k, v)
  }

  // ── Playback ──────────────────────────────────────────────────────────────

  /** The videos drawn now, by position: the one on screen and, while the reel covers the screen, its neighbours. */
  private videoEls(): Map<number, HTMLVideoElement> {
    const out = new Map<number, HTMLVideoElement>()
    for (const el of Array.from(this.renderRoot.querySelectorAll<HTMLVideoElement>('video.media'))) out.set(Number(el.dataset.index), el)
    return out
  }

  private videoEl(index: number): HTMLVideoElement | null {
    return this.renderRoot.querySelector<HTMLVideoElement>(`video.media[data-index="${index}"]`)
  }

  /** The block of the video on screen: the only one, or its own when they are one below the other. */
  private activeSurface(): HTMLElement | null {
    return this.renderRoot.querySelector<HTMLElement>(`.surface[data-index="${this.active}"]`) ?? this.renderRoot.querySelector<HTMLElement>('.surface')
  }

  /**
   * Where video `i` is drawn for the one on screen: 0 on it, 1 a screen below
   * (the next), -1 a screen above (the previous). With two videos the other
   * one is both: it is drawn below, and `placeNeighbour` moves it above for a
   * gesture that goes back.
   */
  private ringOffset(i: number): -1 | 0 | 1 {
    if (i === this.active) return 0
    return i === this.step(this.active, 1) ? 1 : -1
  }

  /** The position drawn where a single video is: the one on screen (the first, should it be gone). */
  private get resting(): number {
    return this.videoAt(this.active) ? this.active : 0
  }

  /**
   * The positions drawn for `doc` with `active` on screen. Always in the
   * order of their positions, wherever each is drawn: a video that stays is
   * never moved in the document (a moved video element can lose its playback).
   */
  private mountedIndexes(doc: Experience): number[] {
    if (this.stacked) return doc.videos.map((_video, i) => i)
    if (!(this.expanded && this.count > 1)) return [this.resting]
    const drawn = new Set([this.step(this.active, -1), this.active, this.step(this.active, 1)])
    return Array.from(drawn).sort((a, b) => a - b)
  }

  /**
   * The strip is drawn by a few players that stay (Angelo, 2026-12-10: «al
   * deslizar al siguiente vídeo se pone en mute de nuevo»). A browser that
   * lets a video be heard only after a tap — every iPhone — keeps that word
   * per `<video>` element, and a swipe is not a tap: with a new element for
   * every video that enters, each one started silent again. So in the feed the
   * video that enters gets the element of the one that left, with a new
   * source, and what the reader's tap allowed stays (`allowSound`).
   *
   * A video on the strip keeps its player for as long as it is drawn. A
   * newcomer takes a free one: in the feed the one a departing video frees;
   * where a single video is drawn (the article) one that was not in use, as
   * before — the element is new for every video there. Listed in the order of
   * the players, which never changes: an element that stays is never moved in
   * the document (a moved video element can lose its playback).
   */
  private playersFor(mounted: number[]): Array<{ index: number; player: number }> {
    const before = this.players
    const now = new Map<number, number>()
    for (const i of mounted) {
      const had = before.get(i)
      if (had !== undefined) now.set(i, had)
    }
    const used = new Set(before.values())
    for (const i of mounted) {
      if (now.has(i)) continue
      const taken = new Set(now.values())
      let player = 0
      // Alone on the strip: past the ones in use until now, so it is a new element.
      if (mounted.length === 1) while (used.has(player)) player++
      while (taken.has(player)) player++
      now.set(i, player)
    }
    this.players = now
    return Array.from(now, ([index, player]) => ({ index, player })).sort((a, b) => a.player - b.player)
  }

  /**
   * With two videos the other one is the next and the previous: before the
   * strip moves it is put on the side the gesture goes to. By hand, like the
   * strip itself — a render in the middle of a gesture would touch the video
   * that is playing.
   */
  private placeNeighbour(direction: 1 | -1): void {
    if (this.count !== 2) return
    const other = this.videoEl(this.step(this.active, 1))
    if (other) other.style.top = `${direction * 100}%`
  }

  /** The experience the current playback wiring is for: a second call for the same one is a no-op (it must not detach what the first activated). */
  private playbackFor: Experience | null = null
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
  private heldStart: { video: PlacedRef; fields: ReelEventFields } | null = null

  /** The reader can see the reel: it covers the screen, or it is on the page's screen. */
  private get shown(): boolean {
    return this.expanded || (this.visible && (!this.onPage || hasTurn(this.pageTag)))
  }

  /** How much of the tag is on the page's screen, 0–1: among the page's tags, the one the reader sees most of plays. */
  private ratio = 0
  /** The page has said where the tag is (its observer reported): before that it is in nobody's view. */
  private placeKnown = false
  /** One below the other: the block the page's screen says is THE video (`observeStack`), or -1. */
  private stackBest = -1
  /** The tag takes turns to play with the other tags of the page (./reel-page.ts). */
  private onPage = false
  private readonly pageTag: PageTag = {
    inView: () => this.placeKnown && this.visible && this.isConnected && this.status === 'ready',
    seen: () => this.ratio,
    covers: () => this.expanded && this.isConnected,
    turn: () => this.showOrRest(),
  }

  /** Plays or rests for what is true now: the reader can see it, and it is its turn among the page's tags. */
  private showOrRest(): void {
    if (this.status !== 'ready' || !this.playbackFor) return
    if (this.shown) void this.activate(this.stacked && this.stackBest >= 0 ? this.stackBest : this.active)
    else this.pauseAll()
  }

  private reducedMotion(): boolean {
    try {
      return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
    } catch {
      return false
    }
  }

  private setupPlayback(): void {
    const doc = this.doc
    if (!doc || this.status !== 'ready') return
    if (this.playbackFor === doc) return
    this.teardownPlayback()
    this.playbackFor = doc
    if (!doc.videos.length) return
    // From here on it plays when it is its turn among the page's tags — alone on the page, it always is.
    if (!this.quiet) {
      // A browser that cannot say where the tag is: it is taken to be in view.
      if (typeof IntersectionObserver === 'undefined') {
        this.placeKnown = true
        this.ratio = 1
      }
      this.onPage = true
      joinPage(this.pageTag)
    }
    if (typeof IntersectionObserver !== 'undefined') {
      if (this.stacked) this.observeStack()
      else this.observePlace()
      // Within a screen of the reader: the video is wired, so it is ready when
      // they get there. Further away nothing is downloaded — the article goes first.
      try {
        this.nearObserver = new IntersectionObserver(
          (entries) => {
            for (const e of entries) {
              this.observerSpoke = true
              if (e.isIntersecting) {
                this.nearSeen = true
                this.askShipping()
                void this.ensureAttached(this.active)?.catch(() => undefined)
              } else this.freeConnection()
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
      if (!this.activatedOnce && !this.observerSpoke) void this.activate(this.active)
    }, 400)
  }

  /** The observer of the tag's place reports in steps (see `observePlace`). */
  private fineSteps = false

  /**
   * Watches the tag's place on the page's screen: enough of it there, it
   * plays. With other tags on the page it is told in steps — how much of each
   * shows is what decides whose turn it is, as among a reel's own blocks
   * (`observeStack`).
   */
  private observePlace(): void {
    this.observer?.disconnect()
    const fine = this.onPage && pageMembers().length > 1
    this.fineSteps = fine
    this.observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          this.ratio = e.isIntersecting ? e.intersectionRatio : 0
          this.visible = e.isIntersecting && e.intersectionRatio >= ACTIVE_RATIO
          if (!this.observerSpoke && !this.visible) this.seenFromStart = false
          this.observerSpoke = true
          this.placeKnown = true
          // Whose turn it is with this much of the tag in view — the other tags it changes for are told.
          if (this.onPage) settleTurn(this.pageTag)
          if (this.shown) void this.activate(this.active)
          else this.pauseAll()
          this.watchForSelfOpen()
        }
      },
      { threshold: fine ? [0, 0.1, 0.2, 0.3, 0.4, 0.5, ACTIVE_RATIO, 0.7, 0.8, 0.9, 1] : [0, ACTIVE_RATIO] },
    )
    this.observer.observe(this)
  }

  /** The reel covered the screen once already — by itself, by the reader or by the page. */
  private openedOnce = false
  /** The opening under way was the reel's own, not the reader's or the page's. */
  private openingByItself = false
  private selfOpenTimer: ReturnType<typeof setTimeout> | null = null
  private selfOpenWatching = false

  /**
   * Full screen is on for the experience (Vio's setting, and the default):
   * the reel opens that way by itself — when the page loads or when the reader
   * gets to it, as `player.opens` says. Once: closed, it stays in the article,
   * and its button opens it again. Not an editor's preview, nor on a page that
   * asked for no autoplay, nor for a reader who asked for less motion —
   * nothing there starts by itself. And one reel at a time: not over another
   * one that is open.
   */
  private get opensByItself(): boolean {
    if (!this.fullscreenAllowed || this.openedOnce || this.expanded || this.quiet || this.noAutoplay || this.reducedMotion()) return false
    // Once for the page, whichever of its tags did — and none after the reader opened one.
    if (oncePerPage(pageKey('reels', 'opened'), () => false)) return false
    try {
      return !Array.from(document.querySelectorAll(`[${REEL_STAGE_ATTR}][data-expanded]`)).some((stage) => stage !== this.stage)
    } catch {
      return true
    }
  }

  /** `player.opens` is `load`: the reel takes the screen as soon as it has what to show, wherever it sits in the article. */
  private openOnLoad(): void {
    if (this.status !== 'ready' || !this.isConnected || this.doc?.player.opens !== 'load' || !this.opensByItself) return
    // The first tag of the document is the one that opens: the player starts where the article does.
    if (!this.firstOfThePage()) return
    this.openByItself()
  }

  /** The reel takes the screen without being asked. */
  private openByItself(): void {
    // At once, not when it is drawn: two tags that could open in the same moment do not both.
    keepOnPage(pageKey('reels', 'opened'), true)
    this.openingByItself = true
    this.expanded = true
  }

  /**
   * On screen: the reel opens once the page has been at rest for a moment — a
   * reader who scrolls past it is not stopped, and no gesture is cut short.
   */
  private watchForSelfOpen(): void {
    if (this.doc?.player.opens !== 'view' || !this.visible || !this.tabVisible || !this.opensByItself || typeof window === 'undefined') {
      this.stopSelfOpen()
      return
    }
    if (!this.selfOpenWatching) {
      this.selfOpenWatching = true
      window.addEventListener('scroll', this.onScrollBeforeOpen, { capture: true, passive: true })
    }
    this.restartSelfOpen()
  }

  private readonly onScrollBeforeOpen = (ev: Event): void => {
    // Its own cards moving sideways are not the page moving.
    if (ev.composedPath?.().includes(this)) return
    this.restartSelfOpen()
  }

  private restartSelfOpen(): void {
    if (this.selfOpenTimer) clearTimeout(this.selfOpenTimer)
    this.selfOpenTimer = setTimeout(() => {
      this.selfOpenTimer = null
      const open = this.isConnected && this.doc?.player.opens === 'view' && this.visible && this.tabVisible && this.opensByItself && !this.commerceOpen()
      this.stopSelfOpen()
      if (!open) return
      this.openByItself()
    }, SELF_OPEN_REST_MS)
  }

  private stopSelfOpen(): void {
    if (this.selfOpenTimer) clearTimeout(this.selfOpenTimer)
    this.selfOpenTimer = null
    if (!this.selfOpenWatching) return
    this.selfOpenWatching = false
    window.removeEventListener('scroll', this.onScrollBeforeOpen, { capture: true })
  }

  /**
   * The view grows from where the video was in the article to the screen, and
   * the page behind it darkens: a view that takes the screen without being
   * asked must not jump there.
   */
  private growFrom(from: DOMRect | undefined): void {
    const stage = this.stage
    const surface = this.renderRoot.querySelector<HTMLElement>('.surface')
    if (!stage || !surface || typeof surface.animate !== 'function' || this.reducedMotion()) return
    try {
      const to = surface.getBoundingClientRect()
      if (!(to.width > 0) || !(to.height > 0)) return
      // Its place in the article is not on screen (a reel that opens when the page loads, further down): it comes in over the page.
      if (!from || !(from.width > 0) || !(from.height > 0) || from.bottom <= 0 || from.top >= window.innerHeight) {
        stage.animate([{ opacity: 0 }, { opacity: 1 }], { duration: OPEN_FADE_MS, easing: 'ease-out' })
        return
      }
      // From rest, and to rest: a curve that starts at speed reads as a jump (30 % of the way in its first frame).
      const timing: KeyframeAnimationOptions = { duration: OPEN_GROW_MS, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' }
      surface.animate(
        [
          {
            transformOrigin: '0 0',
            transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`,
          },
          { transformOrigin: '0 0', transform: 'none' },
        ],
        timing,
      )
      stage.animate([{ backgroundColor: 'transparent' }, { backgroundColor: '#000' }], timing)
    } catch {
      /* it opens without the move */
    }
  }

  /** One below the other: how much of each video's block is on screen, by position. */
  private stackRatios = new Map<number, number>()

  /**
   * One below the other, the reel as a whole is never «on screen»: each
   * video's block is watched, and the one the reader sees most of is THE
   * video. The one playing keeps its place until another shows clearly more,
   * so two blocks that are both in view do not take turns.
   */
  private observeStack(): void {
    this.stackRatios.clear()
    this.observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const i = Number((e.target as HTMLElement).dataset.index)
          if (Number.isInteger(i)) this.stackRatios.set(i, e.isIntersecting ? e.intersectionRatio : 0)
        }
        let best = this.active
        let most = this.stackRatios.get(best) ?? 0
        for (const [i, ratio] of this.stackRatios) {
          if (ratio > most + STACK_SWITCH_MARGIN) {
            best = i
            most = ratio
          }
        }
        this.visible = most >= STACK_ACTIVE_RATIO
        if (!this.observerSpoke && !this.visible) this.seenFromStart = false
        this.observerSpoke = true
        this.ratio = most
        this.placeKnown = true
        this.stackBest = best
        // Among the page's tags too: only the one whose turn it is plays.
        if (this.onPage) settleTurn(this.pageTag)
        if (this.shown) void this.activate(best)
        else this.pauseAll()
      },
      { threshold: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1] },
    )
    for (const block of Array.from(this.renderRoot.querySelectorAll<HTMLElement>('.surface[data-index]'))) this.observer.observe(block)
  }

  private teardownPlayback(): void {
    this.stopPromotions()
    this.stopSoundOfferTimer()
    this.endHint()
    this.releaseHeldStart()
    this.flushTrackers()
    this.stopGuestSeen?.()
    this.stopGuestSeen = null
    this.observer?.disconnect()
    this.observer = null
    this.fineSteps = false
    this.ratio = 0
    this.placeKnown = false
    this.stackBest = -1
    if (this.onPage) {
      this.onPage = false
      leavePage(this.pageTag)
    }
    this.stackRatios.clear()
    this.stopSelfOpen()
    this.nearObserver?.disconnect()
    this.nearObserver = null
    this.observerSpoke = false
    this.seenFromStart = true
    this.wantedAt.clear()
    this.framesShown.clear()
    this.playbackFor = null
    this.activatedOnce = false
    this.nearSeen = false
    if (this.fallbackTimer) clearTimeout(this.fallbackTimer)
    this.fallbackTimer = null
    this.clearLoadTimer()
    this.endDrag(true)
    if (this.settleTimer) clearTimeout(this.settleTimer)
    this.settleTimer = null
    this.stopRail()
    this.settling = false
    this.frameRests()
    // Each source is out of its element before another document's goes in: the elements may stay (`playersFor`).
    for (const i of Array.from(this.attached.keys())) this.detach(i)
    this.attached.clear()
    this.priming.clear()
    this.primed = new WeakSet()
    this.primeOwed = new WeakSet()
    this.heading = 1
  }

  private pauseAll(): void {
    // One the reel was readying stops with the rest, and may be readied again when the reader is back.
    for (const v of Array.from(this.priming)) {
      this.primed.delete(v)
      this.restPrimed(v)
    }
    // Unconditional: pausing a paused video is free, and `paused` lies in some environments.
    for (const v of this.videoEls().values()) v.pause?.()
    this.playing = false
    this.waiting = false
    this.clearLoadTimer()
    // The reel left the screen: what the active video played is reported now.
    this.flushTrackers()
  }

  /** Make `index` THE video: draw it (and its neighbours in the feed), wire it, play it, pause the rest, unload what is gone. */
  private async activate(index: number): Promise<void> {
    const doc = this.doc
    if (!doc || !this.videoAt(index)) return
    this.activatedOnce = true
    this.nearSeen = true
    this.askShipping()
    // Another video than the one on screen — or the one the reel was turned to just before it was drawn (`turnTo`).
    const changed = this.active !== index || this.turned === index
    if (this.active !== index) this.turnTo(index)
    this.turned = -1
    this.cueProductId = activeProductAt(this.videoAt(index)!, changed ? 0 : this.time)
    await this.updateComplete
    // (A tag the page took away meanwhile plays nothing and says nothing.)
    if (this.active !== index || this.doc !== doc || !this.isConnected) return
    // The new video is drawn where the last one was: the strip is back at rest in the same frame — and so is the
    // frame over it, with the row of cards where its shape stood (not a moment later, when the video is wired).
    if (changed) {
      this.setTrack(0)
      this.frameRests()
      if (this.slides) this.rowToItsShape()
    }
    this.pruneAttached()
    // One below the other every video stays drawn: the ones more than a block away let their stream go.
    if (this.stacked) for (const i of Array.from(this.attached.keys())) if (Math.abs(i - index) > 1) this.detach(i)
    const video = this.videoEl(index)
    if (!video) return
    for (const [i, v] of this.videoEls()) {
      if (i === index) continue
      v.muted = true
      // One being readied goes on in silence until its first frame (`prime`).
      if (!v.paused && !this.priming.has(v)) v.pause()
    }
    // A neighbour that was already buffered takes over without a wait.
    if (changed && video.readyState >= 2) this.markReady(index, video)
    try {
      await this.ensureAttached(index)
    } catch {
      if (this.active === index) this.fail(index)
      return
    }
    if (this.active !== index) return
    // Only the video on screen downloads on; the others keep what they have.
    this.syncBuffers()
    // The view changed around a video that already has frames (the reel opened over the page): its next one is readied now.
    if (this.media === 'ready') this.readyNext()
    if (changed) this.scrollCardIntoView(this.cueProductId, false)
    this.syncPlayback()
    if (this.shown) this.trackVideoList(index)
    // A video of another tag's reel under this player's frame: that reel is being seen here.
    this.watchGuest()
  }

  /** The video the reel was turned to before its next draw (see `turnTo`), or -1: `activate` finishes the arrival. */
  private turned = -1

  /**
   * `index` is THE video from now on — what of the reel belongs to the video
   * on screen starts over for it. Before it is drawn: `activate` wires it and
   * plays it. By itself only where the draw cannot wait for `activate` — a tag
   * of one video back from the feed (`willUpdate`).
   */
  private turnTo(index: number): void {
    const doc = this.doc
    if (!doc || !this.videoAt(index) || this.active === index) return
    const previous = this.videoRef(this.active)
    if (previous) this.trackerOf(previous).pause(previous)
    // A row the reader had just moved belonged to the video that leaves: it asks nothing of the next one.
    this.forgetRail()
    // It was being readied: it rests at its start, and starts as any video the reader gets to.
    this.restPrimed(this.videoEl(index))
    // A step back: the reader is heading that way, and the one before is the one readied from here on.
    // Any other arrival — a step on, a video that ended, a jump, the other one of two — heads on.
    this.heading = this.count > 2 && index === this.step(this.active, -1) ? -1 : 1
    this.active = index
    if (index < doc.videos.length) this.lastOwn = index
    this.turned = index
    this.time = 0
    this.duration = 0
    this.media = 'loading'
    this.waiting = false
    this.playing = false
    // Another video: what the reader did to the last one does not carry over.
    this.userPaused = false
    this.userPlayed = false
    this.autoplayBlocked = false
    this.scrubbing = false
    this.clearLoadTimer()
  }

  private ensureAttached(index: number): Promise<AttachedSource> | undefined {
    const video = this.videoEl(index)
    const existing = this.attached.get(index)
    if (existing && existing.el === video) return Promise.resolve(existing.source)
    if (existing) this.detach(index)
    const src = this.videoAt(index)?.media.playbackUrl
    if (!video || !src) return undefined
    // The element drew another video a moment ago (`playersFor`) and still holds it: that one goes first.
    for (const [i, a] of Array.from(this.attached)) if (i !== index && a.el === video) this.detach(i)
    // A video that is not the one on screen holds its start and no more (`syncBuffers`).
    const attach = () => attachSource(video, src, { buffer: index === this.active ? 'all' : 'start' })
    // The element may have drawn another video until now: its last source is out before this one goes in.
    const out = this.releasing.get(video)
    const entry: Attachment = { el: video, source: undefined as unknown as Promise<AttachedSource> }
    const pending = out ? out.then(() => (this.attached.get(index) === entry ? attach() : NO_SOURCE)) : attach()
    entry.source = pending
    this.attached.set(index, entry)
    pending
      .then((s) => {
        if (this.attached.get(index) !== entry) return
        entry.source = s
        // It may have become the one on screen (or stopped being it) while its player was on its way.
        s.buffer(this.bufferFor(index))
      })
      .catch(() => {
        if (this.attached.get(index) === entry) this.attached.delete(index)
      })
    return pending
  }

  private detach(index: number): void {
    const a = this.attached.get(index)
    if (!a) return
    this.attached.delete(index)
    // Its source goes: whatever the reel had started in it stops, and a new source is readied anew.
    if (this.priming.delete(a.el)) a.el.pause?.()
    this.primed.delete(a.el)
    // The element may draw another video next: nothing of this one's stays with it. (Taking a source out
    // drops the events it still had to send, so a silent start that never said `play` is owed no more.)
    this.cutShort.delete(a.el)
    this.primeOwed.delete(a.el)
    const source = a.source
    if (typeof (source as Promise<AttachedSource>).then !== 'function') {
      // At once: the element is free for its next source before anyone gives it one.
      try {
        ;(source as AttachedSource).detach()
      } catch {
        /* already gone */
      }
      return
    }
    // Its player was still on its way: a source given to this element meanwhile waits for it to be out (`ensureAttached`).
    const el = a.el
    const out: Promise<void> = (source as Promise<AttachedSource>)
      .then((s) => s.detach())
      .catch(() => undefined)
      .then(() => {
        if (this.releasing.get(el) === out) this.releasing.delete(el)
      })
    this.releasing.set(el, out)
  }

  /**
   * How far a video downloads (where the player is ours): the one on screen as
   * far as its player wants; the one after it its start, once the one on
   * screen has frames; any other — one the reader left — nothing more.
   */
  private bufferFor(index: number): BufferMode {
    if (index === this.active) return 'all'
    return this.media === 'ready' && index === this.nextIndex() ? 'start' : 'none'
  }

  /**
   * The connection is for the video on screen, then for the one after it. A
   * video the reader left stops downloading and keeps what it has; one they
   * left before it had anything is let go altogether (it is asked for anew if
   * they come back).
   */
  private syncBuffers(): void {
    for (const [i, a] of Array.from(this.attached)) {
      const mode = this.bufferFor(i)
      if (mode === 'none' && a.el.readyState < 1) {
        this.detach(i)
        continue
      }
      void Promise.resolve(a.source)
        .then((s) => {
          if (this.attached.get(i) === a) s.buffer(this.bufferFor(i))
        })
        .catch(() => undefined)
    }
  }

  // ── The next video is ready ───────────────────────────────────────────────
  //
  // (Angelo, 2026-12-10: «¿se puede precargar algo del vídeo siguiente para
  // que no haya tiempo de carga cuando se va al siguiente?») Once the video on
  // screen has frames — never before: nothing takes from its start — the one
  // the reader goes on to is given its source and its start is downloaded:
  // in the feed the next of the ring, one below the other the next block down.
  //   · Where the player is ours (`hls.js`) it downloads its first piece —
  //     about four seconds — and stops there until it is the one on screen.
  //   · The browser's own player (every iPhone) downloads nothing for a video
  //     that is not playing, so the reel starts it in silence and rests it on
  //     its first frame (`prime`): never heard, never counted, never seen
  //     moving. A browser that refuses is left alone.
  //   · The video after it gets a head start in the browser's cache, for the
  //     reader who goes through quickly (`hls.js` only: the browser's own
  //     player does not read that cache).
  // A reader who asked for less data, or for less motion, a page with
  // `no-autoplay` and an editor's preview get the source and no more.

  /** No download nobody asked for: the reader saves data or wants less motion, the page said `no-autoplay`, or this is an editor's preview. */
  private get lean(): boolean {
    return this.noAutoplay || this.quiet || this.reducedMotion() || savesData()
  }

  /**
   * The position the reader goes on to from the video on screen, or -1 where
   * there is none: in the feed the neighbour on the side they last moved to
   * (`heading`) — the one after, or after a step back the one before, the turn
   * of the ring included. One, never both: the video they came from is still
   * there with its frames.
   */
  private nextIndex(): number {
    const count = this.count
    if (count < 2) return -1
    if (this.stacked) return this.active + 1 < count ? this.active + 1 : -1
    return this.expanded ? this.step(this.active, this.heading) : -1
  }

  /** The video on screen has frames: the one after it is made ready. Asked again and again, it does each thing once. */
  private readyNext(): void {
    const next = this.nextIndex()
    if (next < 0 || next === this.active) return
    const pending = this.ensureAttached(next)
    if (!pending) return
    // One the reader had left is the next again: it goes on to its start.
    this.syncBuffers()
    void pending
      .then((source) => {
        if (next !== this.nextIndex()) return
        if (source.player === 'browser') this.prime(next)
        // A video that already holds its start says nothing more: the one after it is asked for from here.
        const video = this.videoEl(next)
        if (video && video.readyState >= 3) this.headStart()
      })
      .catch(() => undefined)
  }

  /**
   * The browser's own player holds nothing of a video that is not playing (an
   * iPhone, whatever `preload` says): the neighbour is started in silence and
   * rests the moment it can play (`restPrimed`). Once per source. Nothing here is a
   * play of the reel's: no event of it reaches the reader or the numbers.
   */
  private prime(index: number): void {
    const video = this.videoEl(index)
    if (!video || index === this.active || this.lean || this.autoplayBlocked || this.primingStops || !this.shown || !this.tabVisible) return
    if (this.primed.has(video) || !video.paused || video.readyState >= 3) return
    this.primed.add(video)
    this.priming.add(video)
    this.primeOwed.add(video)
    video.muted = true
    // The browser said no (a phone saving battery), or its play was cut short: it is left as it was.
    const refused = (err: unknown) => {
      this.priming.delete(video)
      // A refusal fires no `play`; a play cut short already has.
      if (!isAbortError(err)) this.primeOwed.delete(video)
    }
    try {
      const p = video.play?.()
      if (p && typeof (p as Promise<void>).then === 'function') (p as Promise<void>).catch(refused)
    } catch (err) {
      refused(err)
    }
  }

  /** A video the reel started only to ready it has what it needs, or is wanted on screen: it stops, back at its start. */
  private restPrimed(video: HTMLVideoElement | null | undefined): void {
    if (!video || !this.priming.delete(video)) return
    video.pause?.()
    try {
      if (video.currentTime > 0) video.currentTime = 0
    } catch {
      /* not seekable: the reader's play starts it from where it is */
    }
  }

  /** The start of the video after the next one, into the browser's cache: there when the reader gets to it quickly. */
  private headStart(): void {
    const doc = this.doc
    const next = this.nextIndex()
    if (!doc || next < 0 || this.stacked || this.lean) return
    // One further the same way.
    const after = this.step(next, this.heading)
    if (after === this.active || after === next) return
    const src = this.videoAt(after)?.media.playbackUrl
    // Only where `hls.js` asks for the same pieces: the browser's own player keeps its own.
    if (!src || !isHlsUrl(src) || !wantsHlsJs()) return
    void prefetchHlsStart(src)
  }

  /** A video that is no longer drawn holds no stream open. */
  private pruneAttached(): void {
    const drawn = this.videoEls()
    for (const [i, a] of Array.from(this.attached)) if (drawn.get(i) !== a.el) this.detach(i)
  }

  /**
   * Plays or pauses the video on screen for what is true now: the reader can
   * see it, the tab is the one they look at, they have not paused it — and
   * the reel may start it (autoplay allowed, no reduced motion) or the reader
   * pressed play.
   */
  private syncPlayback(): void {
    const index = this.active
    const video = this.videoEl(index)
    if (!video || !this.attached.has(index)) return
    video.muted = this.muted
    const byItself = !this.noAutoplay && !this.autoplayBlocked && !this.reducedMotion()
    const want = this.media !== 'error' && this.shown && this.tabVisible && !this.userPaused && (this.userPlayed || byItself)
    if (!want) {
      if (!video.paused) video.pause()
      return
    }
    if (!video.paused) return
    // The reader's wait for this video starts here — for the first one of a
    // reel that was on screen from the start, when the reel mounted.
    if (!this.wantedAt.has(index)) this.wantedAt.set(index, index === 0 && this.seenFromStart && this.connectedAt ? this.connectedAt : nowMs())
    this.autoplayIntent = !this.userPlayed
    this.tryPlay(index, video)
  }

  private tryPlay(index: number, video: HTMLVideoElement): void {
    const started = () => {
      this.cutShort.delete(video)
      if (this.active !== index) return
      this.playing = true
      this.markReady(index, video)
    }
    const refused = () => {
      if (this.active !== index) return
      this.playing = false
      this.waiting = false
      this.clearLoadTimer()
      // The browser will not start it by itself (a phone saving battery): the play mark stays, the reader's tap starts it.
      if (!this.userPlayed) this.autoplayBlocked = true
    }
    // The browser cut the request short (AbortError): the video was paused, or its source wired again —
    // another document took its place — before it began. That says nothing about what this browser lets
    // a page start, so nothing is remembered: whatever is on screen now is asked again, a few times at most.
    const cutShort = () => {
      if (this.active !== index) return
      this.playing = false
      this.waiting = false
      this.clearLoadTimer()
      const times = this.cutShort.get(video) ?? 0
      if (times >= MAX_PLAY_RETRIES) return
      this.cutShort.set(video, times + 1)
      setTimeout(() => {
        if (this.isConnected) this.syncPlayback()
      }, 0)
    }
    const failed = (err: unknown) => (isAbortError(err) ? cutShort() : refused())
    if (!this.framesShown.has(index)) {
      this.waiting = true
      this.armLoadTimer(index)
    }
    try {
      const p = video.play?.()
      if (p && typeof (p as Promise<void>).then === 'function') {
        ;(p as Promise<void>).then(started).catch((err: unknown) => {
          if (isAbortError(err)) return cutShort()
          // Sound refused: fall back to muted, as every reel does.
          if (!video.muted) {
            video.muted = true
            this.muted = true
            // The reader had asked for the sound and the browser took it away: one tap brings it back.
            this.renewSoundOffer()
            // And that tap allows every player again: what the reel took for allowed was not (`allowSound`).
            this.soundAllowed = new WeakSet()
            const again = video.play?.()
            if (again && typeof (again as Promise<void>).then === 'function') (again as Promise<void>).then(started).catch(failed)
            else started()
          } else {
            refused()
          }
        })
      } else {
        started()
      }
    } catch {
      refused()
    }
  }

  /** The video on screen has frames. */
  private markReady(index: number, video?: HTMLVideoElement | null): void {
    if (index !== this.active) return
    this.clearLoadTimer()
    this.waiting = false
    if (this.media !== 'ready') this.media = 'ready'
    const d = video?.duration
    if (typeof d === 'number' && Number.isFinite(d) && d > 0) this.duration = d
    else if (!this.duration) this.duration = Number(this.videoAt(index)?.media.durationSeconds) || 0
    // From here on nothing takes from this video's start: the one the reader goes on to is readied.
    this.readyNext()
  }

  /** The video on screen could not be loaded: it says so, with a way to try again. */
  private fail(index: number): void {
    if (index !== this.active) return
    this.clearLoadTimer()
    this.waiting = false
    this.playing = false
    this.media = 'error'
  }

  private retry(): void {
    this.detach(this.active)
    this.media = 'loading'
    this.autoplayBlocked = false
    this.userPaused = false
    void this.activate(this.active)
  }

  private armLoadTimer(index: number): void {
    this.clearLoadTimer()
    this.loadTimer = setTimeout(() => {
      this.loadTimer = null
      if (this.active === index && this.media === 'loading' && !this.framesShown.has(index)) this.fail(index)
    }, REEL_LOAD_TIMEOUT_MS)
  }

  private clearLoadTimer(): void {
    if (this.loadTimer) clearTimeout(this.loadTimer)
    this.loadTimer = null
  }

  private togglePlay(): void {
    // The tap that ends a swipe is not a tap on the video.
    if (this.suppressClick) {
      this.suppressClick = false
      return
    }
    const video = this.videoEl(this.active)
    if (!video || this.media === 'error') return
    if (video.paused) {
      this.userPaused = false
      this.userPlayed = true
      this.autoplayIntent = false
      // The reader chose this tag: the one that was playing rests.
      if (this.onPage) takeTurn(this.pageTag)
      // A tap: the wait for the first frame counts from it.
      if (!this.framesShown.has(this.active)) this.wantedAt.set(this.active, nowMs())
      // Inside the tap itself: a phone only lets a tap start a video.
      this.tryPlay(this.active, video)
    } else {
      this.userPaused = true
      video.pause()
      this.playing = false
    }
  }

  /**
   * A tap on a video: the one on screen pauses or plays; another one of the
   * stack becomes THE video — the reader chose it. `forSound`: the sound was
   * offered over it when the reader tapped, and the tap is the answer (the
   * tap that ends a swipe is neither).
   */
  private tapVideo(index: number, forSound = false): void {
    if (index === this.active) {
      if (forSound && this.muted && !this.suppressClick) {
        this.toggleMute()
        return
      }
      this.togglePlay()
      return
    }
    void this.activate(index).then(() => {
      if (this.active !== index) return
      this.userPlayed = true
      this.syncPlayback()
    })
  }

  /** The reader is in a product, the cart or the checkout, over the reel. */
  private commerceOpen(): boolean {
    try {
      return !!document.querySelector('vio-product-detail[open],vio-cart[open],vio-checkout[open]')
    } catch {
      return false
    }
  }

  /**
   * A video of the feed reached its end (anywhere else it repeats and never
   * says so): the next one takes over, the last hands over to the first. Not
   * under the reader's hands — in a product, the cart or the checkout, or
   * moving the bar or the feed — where it plays again instead.
   */
  private onEnded(index: number, ev: Event): void {
    if (index !== this.active) return
    const video = ev.currentTarget as HTMLVideoElement | null
    if (!this.advances || this.commerceOpen() || this.scrubbing || this.drag || this.settling) {
      if (!video) return
      try {
        video.currentTime = 0
      } catch {
        /* not seekable: it stays on its last frame */
      }
      this.autoplayIntent = true
      this.tryPlay(index, video)
      return
    }
    // Between two videos nothing says «paused». After the last one the first comes in like any other.
    this.playing = true
    this.go(1, true)
  }

  /** The reader's own word about the sound — inside the tap itself: a phone only lets a tap give a video its sound. */
  private toggleMute(): void {
    this.muted = !this.muted
    this.soundOffByReader = this.muted
    const video = this.videoEl(this.active)
    if (video) video.muted = this.muted
    const current = this.videoRef(this.active)
    if (!this.muted && current) this.trackerOf(current).unmute(current)
    // The reader's word is about the page's player: the tag that plays next has it (and a reel that arrives later).
    if (this.doc && !this.quiet) {
      keepOnPage(pageKey('reels', 'sound'), { muted: this.muted, offByReader: this.soundOffByReader })
      for (const other of this.fellows()) {
        other.muted = this.muted
        other.soundOffByReader = this.soundOffByReader
      }
    }
    // Still inside the tap: the players of the videos to come are allowed their sound with this one.
    this.allowSound()
  }

  /**
   * The reader has the sound on, and this runs inside a tap of theirs: every
   * player of the strip is allowed to be heard, not only the one the tap
   * turned the sound on in. Where the browser's own player plays (Safari,
   * every iPhone) a video starts with sound only if a tap allowed THAT element
   * — it keeps the word for as long as the element lives, whatever source it
   * is given next —, and a swipe is not a tap: without this the next video
   * would start silent and offer the sound again.
   *
   * What counts, in WebKit, is the element's `muted` changing, or the element
   * being asked to play, while a tap is being handled
   * (`HTMLMediaElement::setMutedInternal` and `::play`). A neighbour at rest:
   * its `muted` goes off and on again — it is paused, nothing is heard. One
   * being readied is playing in silence: it is asked to play again, which
   * changes nothing. Once per element; a set that was drawn anew (the reel
   * left the screen and took it again) is allowed at the reader's next tap.
   */
  private allowSound(): void {
    if (this.muted || !this.expanded || this.stacked || this.quiet || wantsHlsJs()) return
    for (const [i, video] of this.videoEls()) {
      if (this.soundAllowed.has(video)) continue
      this.soundAllowed.add(video)
      // The one on screen has its sound from the reader's own tap.
      if (i === this.active) continue
      try {
        if (video.paused) {
          video.muted = false
          video.muted = true
        } else {
          const again = video.play?.()
          if (again && typeof (again as Promise<void>).catch === 'function') (again as Promise<void>).catch(() => undefined)
        }
      } catch {
        /* this one asks for a tap when its turn comes: the reel falls back to silent and offers the sound */
      }
    }
  }

  /** Any tap in the reel, after what it was for. */
  private readonly onSurfaceTap = (): void => this.allowSound()

  /**
   * The sound is offered in the middle of the video (Angelo, 2026-12-10): the
   * reel covers the screen and plays by itself, silent because a browser
   * starts a video by itself only that way — not because the reader said so.
   * A mark over the video, and the video under it is the button: one tap
   * gives the sound, for this video and the ones after it. For some seconds
   * (`REEL_SOUND_OFFER_MS`) from the first time it is drawn, each time the
   * reel takes the screen and when a browser takes back a sound the reader
   * had. The reader's answer ends it: this tap or the corner button (a sound
   * they turned off is never offered again), a product or the cart opened.
   * Never in the article, in an editor's preview, over the play mark (a reel
   * that does not start by itself, a pause, a start that failed) or under a
   * product, the cart or the checkout.
   */
  private get soundOffer(): boolean {
    return (
      this.expanded &&
      this.muted &&
      !this.soundOfferSpent &&
      !this.soundOffByReader &&
      // Playing: not over the play mark of a pause or of a start that failed — nor over the wait for the first frame.
      this.playing &&
      !(this.media === 'loading' && this.waiting) &&
      !this.noAutoplay &&
      !this.autoplayBlocked &&
      !this.quiet &&
      !this.reducedMotion() &&
      !this.commerceOpen()
    )
  }

  private stopSoundOfferTimer(): void {
    if (this.soundOfferTimer !== undefined) clearTimeout(this.soundOfferTimer)
    this.soundOfferTimer = undefined
  }

  private endSoundOffer(): void {
    this.stopSoundOfferTimer()
    this.soundOfferSpent = true
  }

  private renewSoundOffer(): void {
    this.stopSoundOfferTimer()
    this.soundOfferSpent = false
  }

  // ── What a first-time reader is shown (Angelo, 2026-12-10; ./reel-hints.ts) ─

  /** A phone or a tablet: a finger is what moves the reel. With a mouse the arrows are in sight. */
  private coarsePointer(): boolean {
    try {
      return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
    } catch {
      return false
    }
  }

  /**
   * A hint may stand over the video: the reel covers the screen and plays, at
   * rest, under a finger, and nothing else is in the middle — the sound is offered
   * first, and a hint waits until that mark is gone. Never in an editor's
   * preview, nor under a product, the cart or the checkout — and not at all
   * in a reel Vio published with its hints off (`player.hints`).
   */
  private get hintsPossible(): boolean {
    return (
      this.expanded &&
      reelHintsOn(this.doc) &&
      !this.quiet &&
      this.playing &&
      !(this.media === 'loading' && this.waiting) &&
      !this.soundOffer &&
      this.coarsePointer() &&
      !this.commerceOpen() &&
      // Nor while the strip is under a finger or on its way to the next video: a hint that came up then would be gone
      // with the change, unread.
      !this.drag &&
      !this.settling
    )
  }

  /**
   * Something of the page stands over the reel that covers the screen — the
   * site's cookie dialog, most of all: it comes on the very visit a first-time
   * reader gets the hints, and a hint drawn under it was never seen (Angelo,
   * 2026-12-12: «nunca me salió»). Asked down the middle of the screen, where
   * the hints draw: what is in front there is the reel's own view, or it is
   * not. A browser that cannot say is taken as nothing in front.
   */
  private covered(): boolean {
    const stage = this.stage
    if (!stage || typeof document === 'undefined' || typeof document.elementFromPoint !== 'function') return false
    const width = window.innerWidth
    const height = window.innerHeight
    if (!(width > 0) || !(height > 0)) return false
    try {
      for (const at of REEL_COVER_HEIGHTS) {
        const front = document.elementFromPoint(width / 2, height * at)
        if (front && front !== stage && !stage.contains(front)) return true
      }
    } catch {
      /* nothing in front, as far as this browser says */
    }
    return false
  }

  /** A hint may stand over the video (`hintsPossible`) and would be in sight: nothing of the page is over the reel. */
  private get hintsAllowed(): boolean {
    return this.hintsPossible && !this.covered()
  }

  /** Nothing tells the reel that what stood over it is gone: it looks again in a moment, for as long as a hint waits for that. */
  private watchCover(): void {
    if (this.coverTimer !== undefined) return
    this.coverTimer = setTimeout(() => {
      this.coverTimer = undefined
      this.syncHints()
    }, REEL_COVER_WATCH_MS)
  }

  /**
   * The hint this browser has not seen and the video on screen can show: the
   * finger between videos first, then the one along the row of products —
   * where the row has more cards than it shows —, then the one on a card.
   * Cards that have their products, not ones still waiting for the catalogue.
   */
  private nextHint(): ReelScreenHint | null {
    const doc = this.doc
    if (!doc) return null
    if (this.count > 1 && !reelHintSeen('swipe')) return 'swipe'
    const video = this.videoAt(this.active)
    if (!video || !this.productsReady) return null
    const cards = this.cardsOf(video).length
    if (cards > 1 && !reelHintSeen('row') && this.rowHasMore()) return 'row'
    if (cards > 0 && !reelHintSeen('product')) return 'product'
    return null
  }

  /** The row of the video on screen can really move: part of it is out of sight. */
  private rowHasMore(): boolean {
    const rail = this.activeSurface()?.querySelector<HTMLElement>('.rail')
    return !!rail && rail.scrollWidth - rail.clientWidth >= REEL_ROW_ROOM_PX
  }

  /**
   * The video has taken the row to its last cards (`followCue`): what is out
   * of sight is behind it, and a finger that showed the way forward would
   * point at nothing.
   */
  private rowAtEnd(): boolean {
    const rail = this.activeSurface()?.querySelector<HTMLElement>('.rail')
    return !!rail && rail.scrollLeft >= rail.scrollWidth - rail.clientWidth - 2
  }

  /**
   * One hint after the other, each for its seconds (`REEL_HINT_MS`) after a
   * pause (`REEL_HINT_REST_MS`), each once per browser. Every first-time
   * reader gets each of them (Angelo, 2026-12-11: «que le salga a todos los
   * usuarios por primera vez»): having swiped or opened a product before the
   * hint came is no reason to skip it, and a hint is remembered as seen only
   * when it really was (`endHint`). What made it possible goes (a pause, a
   * product opened, the reel back in the article, the video handing over to
   * the next — which is not playing yet): the hint goes with it, and comes
   * back if it had no time to be read. And while something of the page stands
   * over the reel (`covered`) no hint comes up: its pause starts when that is
   * gone.
   */
  private syncHints(): void {
    if (this.hint) {
      if (!this.hintsAllowed) this.endHint()
      return
    }
    if (this.hintTimer !== undefined || !this.hintsPossible) return
    const next = this.nextHint()
    if (!next) return
    // Asked only with a hint to show: looking at what is in front has a cost, and a reader who has seen them all never pays it.
    if (this.covered()) return this.watchCover()
    this.hintTimer = setTimeout(() => {
      this.hintTimer = undefined
      // Asked again: the pause is long enough for the reader to have paused, moved on or opened something — or for the
      // page to have put its dialog over the reel: then the hint waits for it.
      if (!this.hintsAllowed) return this.syncHints()
      // Another one's turn by now (this one was understood meanwhile): the pause starts over for it.
      if (this.nextHint() !== next) return this.syncHints()
      this.hintShows.set(next, (this.hintShows.get(next) ?? 0) + 1)
      this.hintTaken = null
      // In front of the reader long enough to be read: this browser has seen it, whatever takes it away after.
      this.hintReadTimer = setTimeout(() => {
        this.hintReadTimer = undefined
        markReelHintSeen(next)
      }, REEL_HINT_SEEN_MS)
      this.hintBack = next === 'row' && this.rowAtEnd()
      this.hintCard = next === 'product' ? this.cardInSight() : undefined
      this.hint = next
      this.hintTimer = setTimeout(() => this.endHint(), REEL_HINT_MS)
    }, REEL_HINT_REST_MS)
  }

  /**
   * The hint on screen goes. It is remembered as seen when the reader did
   * what it shows (`seen`), when it stood long enough to be read (its own
   * timer, in `syncHints`) or when it has had its tries in this page view.
   * Otherwise this browser has not seen it: it comes back after the pause.
   */
  private endHint(seen = false): void {
    if (this.hintTimer !== undefined) clearTimeout(this.hintTimer)
    this.hintTimer = undefined
    if (this.hintReadTimer !== undefined) clearTimeout(this.hintReadTimer)
    this.hintReadTimer = undefined
    const hint = this.hint
    if (!hint) return
    if (seen || (this.hintShows.get(hint) ?? 0) >= REEL_HINT_TRIES) markReelHintSeen(hint)
    this.hint = null
  }

  /**
   * The reader moved to another video, slid the row of products or opened a
   * product. While its hint showed — on screen, or taken away by the very
   * touch that did it —, that is the hint understood: it is seen. At any
   * other time it changes nothing: doing it is not having been shown it, and
   * the hint still has its turn.
   */
  private learnt(hint: ReelScreenHint): void {
    if (this.hint === hint) this.endHint(true)
    else if (this.hintTaken === hint) markReelHintSeen(hint)
    this.hintTaken = null
  }

  /**
   * The card the finger of the product hint goes on: the one the row is at —
   * where the reader left it, or where the video took it (the product of the
   * current second) — else the first. Asked when the hint is shown; from
   * there it goes where the video takes the row (`followCue`).
   */
  private cardInSight(): number | undefined {
    const video = this.videoAt(this.active)
    if (!video) return undefined
    const cards = this.cardsOf(video)
    const rail = this.activeSurface()?.querySelector<HTMLElement>('.rail')
    // A row that moves is asked where it is; one that shows all its cards has them all in sight.
    if (rail && rail.scrollWidth - rail.clientWidth > 2) {
      const at = Number(this.cardAtRest(rail)?.dataset.product)
      if (cards.some((c) => c.productId === at)) return at
    }
    return (cards.find((c) => c.productId === this.cueProductId) ?? cards[0])?.productId
  }

  /**
   * The fourth hint, on the product page (Angelo, 2026-12-11: «enseñarles el
   * cómo agregar al carrito»): a finger that presses «Legg i handlekurv». The
   * product page a card opens may be the page's own, so the reel does not draw
   * it: it asks for it with the card's `vio:product-click` (`cartHint`), the
   * product page draws it over its own button (its `cart-hint`), and tells
   * how it went (`vio:cart-hint`) — the reel remembers.
   *
   * Asked for under the rules of the other three: a reel that covers the
   * screen, on a touch screen, with its hints on in Vio, not an editor's
   * preview, a browser that has not seen it — and not once it has come up
   * `REEL_HINT_TRIES` times in this page view.
   */
  private cartHintWanted(): boolean {
    return (
      this.expanded &&
      reelHintsOn(this.doc) &&
      !this.quiet &&
      this.coarsePointer() &&
      !reelHintSeen('cart') &&
      (this.hintShows.get('cart') ?? 0) < REEL_HINT_TRIES
    )
  }

  /**
   * How the hint went on the product page this reel asked: seen once it has
   * been read (`REEL_HINT_SEEN_MS` on screen) or the reader added to the cart
   * while it showed. One taken away unread comes back, there or on the next
   * product — until its tries are used: then it is seen too, and the product
   * page is told to leave it.
   */
  private onCartHint = (e: Event): void => {
    const asked = this.cartHintFor
    if (asked === null) return
    const page = e.composedPath()[0] as (EventTarget & { productId?: unknown; cartHint?: boolean }) | undefined
    if (!page || String(page.productId ?? '') !== asked) return
    const state = (e as CustomEvent<{ state?: unknown } | null>).detail?.state
    if (state === 'shown') this.hintShows.set('cart', (this.hintShows.get('cart') ?? 0) + 1)
    else if (state === 'read' || state === 'added') markReelHintSeen('cart')
    else if (state === 'dismissed' && (this.hintShows.get('cart') ?? 0) >= REEL_HINT_TRIES) {
      markReelHintSeen('cart')
      page.cartHint = false
    }
  }

  private renderHint(hint: ReelScreenHint) {
    const label = hint === 'swipe' ? this.swipeHintLabel : hint === 'row' ? this.rowHintLabel : this.productHintLabel
    return html`<span class="hint ${hint} ${this.hintBack ? 'back' : ''}" aria-hidden="true" style=${`--_for:${REEL_HINT_MS}ms`}
      ><i>${ICON.finger}</i>${label ? html`<b>${label}</b>` : nothing}</span
    >`
  }

  /** The id and position of the video at `index`, or null. */
  private videoRef(index: number): PlacedRef | null {
    const video = this.videoAt(index)
    const doc = this.docOf(video)
    return video && doc ? { id: video.id, index: this.reelIndexOf(video), at: index, doc, host: this.hostOf(video) } : null
  }

  private readonly emitVideo: ReelEmit = (name, video, fields) => this.trackVideo(name, video as PlacedRef, fields)

  /**
   * The tracker of the reel a video belongs to. A reader's is the page's
   * (./reel-page.ts): every tag that plays a video of that reel — its own, or
   * in the page's player — tells the same one, so a video counts once for the
   * page. Per revision, as a tag that takes another revision starts over. An
   * editor's preview has its own, and reports nothing.
   */
  private trackerOf(video: PlacedRef): ReelTracking {
    const key = this.reelKey(`tracker|${video.doc.revision}`, video.doc)
    let tracker = this.trackers.get(key)
    if (!tracker) {
      const visit = { visit: () => this.visitId() }
      tracker = this.quiet ? new ReelTracker(this.emitVideo, visit) : trackerOnPage(key, this.emitVideo, visit)
      this.trackers.set(key, tracker)
    }
    return tracker
  }

  /** What the videos this tag played are owed is reported now. */
  private flushTrackers(): void {
    for (const tracker of this.trackers.values()) tracker.flush()
  }

  /** The videos of a reel whose list of products has gone out: once per video for the page, whichever tag showed it. */
  private listsOf(doc: Experience): Set<string> {
    return this.quiet ? this.ownLists : oncePerPage(this.reelKey('lists', doc), () => new Set<string>())
  }

  private onPlay(index: number, ev: Event): void {
    const video = ev.currentTarget as HTMLVideoElement | null
    // The reel's own silent start of a neighbour (`prime`): nobody's play, whenever it arrives.
    if (video && this.primeOwed.delete(video)) {
      if (index !== this.active && !this.priming.has(video)) video.pause?.()
      return
    }
    // A neighbour never plays: one video, one sound.
    if (index !== this.active) {
      video?.pause?.()
      return
    }
    this.playing = true
    const ref = this.videoRef(index)
    if (ref) this.trackerOf(ref).play(ref, { autoplay: this.autoplayIntent })
    this.autoplayIntent = false
  }

  private onPause(index: number): void {
    // Playing for the reader until now — not a video the reel itself had just rested (`restPrimed`).
    const wasPlaying = this.playing
    if (index === this.active) this.playing = false
    const ref = this.videoRef(index)
    if (ref) this.trackerOf(ref).pause(ref)
    if (index === this.active && wasPlaying) this.keepPlayingOverPriming()
  }

  /**
   * The video on screen was playing and stopped while the reel was starting a
   * neighbour, and neither the reader nor the reel asked for it: a browser
   * that plays one video at a time. What the reader watches comes first — the
   * neighbour is let go, the video goes on, and the reel starts no other
   * neighbour on this page (the reader waits for the next one as before).
   */
  private keepPlayingOverPriming(): void {
    if (!this.priming.size || this.userPaused || !this.shown || !this.tabVisible || this.media === 'error') return
    // A video that got to its end pauses by itself: that is the reel moving on, not the browser stopping it.
    if (this.videoEl(this.active)?.ended) return
    this.primingStops = true
    for (const v of Array.from(this.priming)) this.restPrimed(v)
    setTimeout(() => {
      if (this.isConnected && !this.settling) this.syncPlayback()
    }, 0)
  }

  /** Frames on screen: the reader's wait for this video is over. */
  private onPlaying(index: number, ev: Event): void {
    const video = ev.currentTarget as HTMLVideoElement | null
    // A neighbour being readied got to its first frame: it rests there. The reader has seen nothing of it.
    if (index !== this.active) {
      this.restPrimed(video)
      if (index === this.nextIndex()) this.headStart()
      return
    }
    this.freeConnection()
    this.markReady(index, video)
    if (this.framesShown.has(index)) return
    this.framesShown.add(index)
    const held = this.heldStart
    if (!held || held.video.at !== index) return
    const wanted = this.wantedAt.get(index)
    const height = Number(video?.videoHeight) || 0
    this.releaseHeldStart({
      ...(wanted !== undefined ? { startupMs: Math.max(0, Math.round(nowMs() - wanted)) } : {}),
      ...(height > 0 ? { height } : {}),
    })
  }

  private onLoaded(index: number, ev: Event): void {
    const video = ev.currentTarget as HTMLVideoElement | null
    if (index !== this.active) {
      // A neighbour holds its start. One the reel started for that rests as soon as it could go on by itself.
      if (ev.type === 'canplay' || (video?.readyState ?? 0) >= 3) {
        this.restPrimed(video)
        if (index === this.nextIndex()) this.headStart()
      }
      return
    }
    this.freeConnection()
    this.markReady(index, video)
  }

  private onMeta(index: number, ev: Event): void {
    if (index !== this.active) return
    const d = (ev.currentTarget as HTMLVideoElement).duration
    if (Number.isFinite(d) && d > 0) this.duration = d
  }

  private onMediaError(index: number, ev: Event): void {
    // A video with no source yet says «error» to nobody; one that had a source could not be loaded.
    const video = ev.currentTarget as HTMLVideoElement | null
    if (video?.error && this.attached.has(index)) this.fail(index)
  }

  private onTimeUpdate(index: number, ev: Event): void {
    const video = ev.currentTarget as HTMLVideoElement
    // A neighbour being readied moved: it has its first frame, and goes back to rest on it.
    if (index !== this.active) {
      if (video.currentTime > 0) this.restPrimed(video)
      return
    }
    if (!this.doc) return
    const d = video.duration
    if (Number.isFinite(d) && d > 0 && d !== this.duration) this.duration = d
    if (!this.scrubbing) this.time = video.currentTime
    const ref = this.videoRef(index)
    if (ref) this.trackerOf(ref).time(ref, video.currentTime, d)
    this.followCue(index, video.currentTime)
  }

  /** The reader moves the bar: the video goes there, and so does the marked card. */
  private onSeek(ev: Event): void {
    this.seekTo(Number((ev.currentTarget as HTMLInputElement).value))
  }

  /** The reader let go of the bar: reported once, with the second they left it at. */
  private onSeekDone(ev: Event): void {
    const t = Number((ev.currentTarget as HTMLInputElement).value)
    if (Number.isFinite(t)) this.reportTap('reel_seek', { optionValue: String(Math.round(t)) })
  }

  /** The video on screen goes to second `t`, and the marked card with it. */
  private seekTo(t: number): void {
    if (!Number.isFinite(t)) return
    const video = this.videoEl(this.active)
    if (video) {
      try {
        video.currentTime = t
      } catch {
        /* not seekable yet */
      }
    }
    this.time = t
    this.followCue(this.active, t)
  }

  private followCue(index: number, seconds: number): void {
    const video = this.videoAt(index)
    if (!video) return
    const cue = activeProductAt(video, seconds)
    if (cue === this.cueProductId) return
    this.cueProductId = cue
    this.scrollCardIntoView(cue)
    // The finger on a card goes with the row to the product the video is at.
    if (this.hint === 'product' && this.cardsOf(video).some((c) => c.productId === cue)) this.hintCard = cue ?? undefined
  }

  /**
   * The row of cards moves to the marked one — the row only, never the page.
   * Not while the reader has the row (a finger on it, or it has not come to
   * rest after them): the video does not pull it from under them.
   */
  private scrollCardIntoView(productId: number | null, smooth = true): void {
    if (productId === null) return
    if (smooth && (this.railHeld || this.railMoving)) return
    const rail = this.activeSurface()?.querySelector<HTMLElement>('.rail')
    const card = rail?.querySelector<HTMLElement>(`.card[data-product="${productId}"]`)
    if (!rail || !card || typeof rail.scrollTo !== 'function') return
    const gliding = smooth && !this.reducedMotion()
    // What the row does now is the reel's doing, not the reader's (see `onRailScroll`).
    this.railOursUntil = nowMs() + (gliding ? RAIL_GLIDE_MS : RAIL_REST_MS)
    this.railByReader = false
    rail.scrollTo({ left: Math.max(0, card.offsetLeft - railRoom(rail).pad), behavior: gliding ? 'smooth' : 'auto' })
  }

  /**
   * In the feed the row of the video that has just come to rest stands where
   * its shape stood: on the product the video shows first, or at its start —
   * the row is the one the last video had, and may have been slid along.
   */
  private rowToItsShape(): void {
    const rail = this.activeSurface()?.querySelector<HTMLElement>('.rail')
    if (!rail) return
    if (this.cueProductId !== null && rail.querySelector(`.card[data-product="${this.cueProductId}"]`)) {
      this.scrollCardIntoView(this.cueProductId, false)
      return
    }
    // No card to stand on (the product the video shows first is not one the catalogue knows): the start.
    if (!rail.scrollLeft) return
    // The reel's doing, not the reader's (see `onRailScroll`).
    this.railOursUntil = nowMs() + RAIL_REST_MS
    this.railByReader = false
    rail.scrollLeft = 0
  }

  /** The arrows over a row of cards move that row (one below the other, every video has its own). */
  private scrollCards(ev: Event, direction: 1 | -1): void {
    const rail = (ev.currentTarget as HTMLElement | null)?.closest?.('.carousel')?.querySelector<HTMLElement>('.rail')
    const card = rail?.querySelector<HTMLElement>('.card')
    if (!rail || !card || typeof rail.scrollBy !== 'function') return
    // An arrow is the reader moving the row.
    this.railOursUntil = 0
    this.learnt('row')
    rail.scrollBy({ left: direction * (card.getBoundingClientRect().width + railRoom(rail).gap), behavior: this.reducedMotion() ? 'auto' : 'smooth' })
  }

  // ── The reader goes to another card: the video goes to its moment ─────────
  //
  // (Angelo, 2026-12-09: «si hago scroll a otra tarjeta que salte el vídeo al
  // stamp».) The row of cards and the video are one thing seen two ways: the
  // video moves the row (`followCue`), and the reader moving the row — a
  // finger, the wheel, the arrows — moves the video to the second that
  // product comes up. Only once the row is at rest, on the card it stopped on;
  // a card whose product the video never marks moves nothing.

  /** A finger is on a row of cards. */
  private railHeld = false
  /** The row the reader moved and that has not come to rest yet. */
  private railMoving: HTMLElement | null = null
  private railTimer: ReturnType<typeof setTimeout> | null = null
  /** Until then a row that scrolls is being moved by the reel itself. */
  private railOursUntil = 0
  /**
   * The reader has had a hand on a row — a finger, the wheel — since the reel
   * last moved one. What tells the first-time hint (`learnt('row')`) that a
   * row which scrolls is the reader's doing: a glide of the reel's that
   * outlasts `railOursUntil`, or a row the browser puts back in place, is not.
   */
  private railByReader = false

  private readonly onRailTouch = {
    handleEvent: (): void => {
      this.railHeld = true
      this.railOursUntil = 0
      this.railByReader = true
    },
    passive: true,
  }

  private readonly onRailRelease = {
    handleEvent: (): void => {
      this.railHeld = false
      if (this.railMoving) this.waitForRail(this.railMoving)
    },
    passive: true,
  }

  /** The wheel (or two fingers on a trackpad) is the reader too. */
  private readonly onRailWheel = {
    handleEvent: (): void => {
      this.railOursUntil = 0
      this.railByReader = true
    },
    passive: true,
  }

  private readonly onRailScroll = {
    handleEvent: (ev: Event): void => {
      const rail = ev.currentTarget as HTMLElement | null
      // Whoever moves the row — the reader or the reel —, another card may be in front now.
      if (rail) this.markFront(rail)
      if (!rail || nowMs() < this.railOursUntil) return
      // The reader slid the row themselves: no finger has to show them how.
      if (this.railByReader) this.learnt('row')
      this.waitForRail(rail)
    },
    passive: true,
  }

  private waitForRail(rail: HTMLElement): void {
    this.railMoving = rail
    if (this.railTimer) clearTimeout(this.railTimer)
    this.railTimer = setTimeout(() => {
      this.railTimer = null
      // Still under the finger: its release asks again.
      if (this.railHeld) return
      this.railMoving = null
      this.railCameToRest(rail)
    }, RAIL_REST_MS)
  }

  /** A row on its way to rest no longer counts. */
  private forgetRail(): void {
    if (this.railTimer) clearTimeout(this.railTimer)
    this.railTimer = null
    this.railMoving = null
  }

  private stopRail(): void {
    this.forgetRail()
    this.railHeld = false
  }

  /** The card a row stopped on: the one at its start; at the far end, where the last ones cannot get to the start, the last. */
  private cardAtRest(rail: HTMLElement): HTMLElement | null {
    const cards = Array.from(rail.querySelectorAll<HTMLElement>('.card[data-product]'))
    if (!cards.length) return null
    const room = rail.scrollWidth - rail.clientWidth
    if (room > 0 && rail.scrollLeft >= room - 2) return cards[cards.length - 1]!
    const start = rail.scrollLeft + railRoom(rail).pad
    return cards.reduce((best, card) => (Math.abs(card.offsetLeft - start) < Math.abs(best.offsetLeft - start) ? card : best))
  }

  /**
   * The card a row stands on is said on the row itself, by hand — no render —
   * as the row moves: that card is at full strength and the others wait
   * dimmed, as the one that peeks at the row's end (the styles; design
   * «Player – mobil», 2026-12-11). Only what changed is touched.
   */
  private markFront(rail: HTMLElement): void {
    const front = this.cardAtRest(rail)
    for (const card of Array.from(rail.querySelectorAll<HTMLElement>('.card[data-front]'))) {
      if (card !== front) card.removeAttribute('data-front')
    }
    if (front && !front.hasAttribute('data-front')) front.setAttribute('data-front', '')
    if (rail.hasAttribute('data-fronted') !== !!front) rail.toggleAttribute('data-fronted', !!front)
  }

  private railCameToRest(rail: HTMLElement): void {
    const doc = this.doc
    const index = Number(rail.closest<HTMLElement>('.surface')?.dataset.index)
    // One below the other, only the video that is playing answers to its row — and not one that is
    // on its way out, or whose bar the reader has in hand.
    if (!doc || index !== this.active || !rail.isConnected || this.scrubbing || this.settling) return
    const video = this.videoAt(index)
    const productId = Number(this.cardAtRest(rail)?.dataset.product)
    if (!video || !Number.isFinite(productId) || productId === this.cueProductId) return
    const at = productStartAt(video, productId)
    if (at === null) return
    this.reportTap('reel_product_scroll', { productId })
    this.seekTo(at)
  }

  // ── From one video to the next ────────────────────────────────────────────

  private drag: Drag | null = null
  /** The strip is on its way to the next video: nothing else moves it meanwhile. */
  private settling = false
  private suppressClick = false
  /** When a finger (or the mouse) last let go after moving the videos (see `onCardTap`). */
  private draggedAt = -Infinity
  private settleTimer: ReturnType<typeof setTimeout> | null = null

  /** The finger moves the videos only in the feed: in the article a vertical gesture is the page's scroll. */
  private canSwipe(): boolean {
    return this.expanded && this.count > 1
  }

  /** The strip the videos are drawn on is moved by hand, not by a render: a render in the middle of a gesture would touch the video that is playing. */
  private setTrack(offset: number, ms = 0): void {
    const el = this.activeSurface()?.querySelector<HTMLElement>('.track')
    if (!el) return
    el.style.transition = ms ? `transform ${ms}ms cubic-bezier(.2,.8,.2,1)` : 'none'
    el.style.transform = offset ? `translate3d(0,${offset}px,0)` : ''
  }

  /**
   * In the feed the frame stays where it is while the videos move beneath it
   * (./reel-skeleton.ts, «From one video to the next»). What the frame shows
   * meanwhile is said by hand, on the surface — like the strip's place, and
   * for the same reason: no render in the middle of a gesture.
   *   · `data-moving` = `next` | `prev`: the strip moves that way. What is the
   *     video's own gives way to the shapes of that neighbour, drawn already.
   *   · `data-moving-bare`: that neighbour has no row of cards, so the row's
   *     heading goes too.
   *   · `data-ease`: the change now under way is eased — the first movement
   *     of a gesture, or a gesture taken back. A finger that turns round
   *     mid-way swaps one set of shapes for the other at once, and a landing
   *     is not eased here: the parts come in by themselves.
   */
  private frameMoves(direction: 1 | -1): void {
    const doc = this.doc
    const el = this.slides ? this.activeSurface() : null
    if (!doc || !el) return
    const to = direction > 0 ? 'next' : 'prev'
    const was = el.getAttribute('data-moving')
    if (was === to) return
    const target = this.videoAt(this.step(this.active, direction))
    el.toggleAttribute('data-ease', !was)
    el.setAttribute('data-moving', to)
    el.toggleAttribute('data-moving-bare', !target || this.cardsOf(target).length === 0)
  }

  /**
   * The strip goes back to the video it was on: its own parts take the shapes'
   * places again — eased, nothing drawn anew. (The easing's mark stays until
   * the next change; with the strip at rest it eases nothing.)
   */
  private frameReturns(): void {
    const el = this.activeSurface()
    if (!el || !el.hasAttribute('data-moving')) return
    el.toggleAttribute('data-ease', true)
    el.removeAttribute('data-moving')
    el.removeAttribute('data-moving-bare')
  }

  /** The frame as it is drawn: another video has come to rest (its parts come in by themselves), or the feed is gone. */
  private frameRests(): void {
    for (const el of Array.from(this.renderRoot.querySelectorAll('.surface'))) {
      el.removeAttribute('data-moving')
      el.removeAttribute('data-moving-bare')
      el.removeAttribute('data-ease')
    }
  }

  private surfaceHeight(): number {
    const h = this.activeSurface()?.getBoundingClientRect().height
    return h || (typeof window !== 'undefined' ? window.innerHeight : 0) || 800
  }

  private readonly onPointerDown = (e: PointerEvent): void => {
    this.suppressClick = false
    // The reader's touch anywhere takes the hint away (it takes no touch itself). Which one it was is kept: the touch
    // may be the very gesture it showed (`learnt`). One that had no time to be read comes back (`endHint`).
    this.hintTaken = this.hint
    if (this.hint) this.endHint()
    const target = e.target as HTMLElement | null
    if (!this.canSwipe() || this.settling || e.button > 0 || e.isPrimary === false || target?.closest?.('[data-no-swipe],input,textarea')) {
      this.drag = null
      return
    }
    this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, axis: null, dy: 0, lastY: e.clientY, lastT: nowMs(), v: 0, h: this.surfaceHeight(), to: 0 }
  }

  private readonly onPointerMove = (e: PointerEvent): void => {
    const d = this.drag
    const count = this.count
    if (!d || e.pointerId !== d.id) return
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    if (!d.axis) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < REEL_AXIS_LOCK_PX) return
      d.axis = Math.abs(dy) > Math.abs(dx) ? 'y' : 'x'
      if (d.axis === 'x') return
      this.suppressClick = true
      // The finger went up or down: if it was on the row of cards, it has not slid the row.
      this.railByReader = false
      try {
        ;(e.currentTarget as HTMLElement | null)?.setPointerCapture?.(e.pointerId)
      } catch {
        /* the gesture goes on without it */
      }
    }
    if (d.axis !== 'y') return
    const now = nowMs()
    const speed = (e.clientY - d.lastY) / Math.max(8, now - d.lastT)
    // A finger that stopped (80 ms without moving) starts its speed again: a slow release is never a flick.
    d.v = now - d.lastT > 80 ? speed : d.v * 0.3 + speed * 0.7
    d.lastY = e.clientY
    d.lastT = now
    d.dy = dy
    // A ring has no end to resist at: there is always a video above and one below.
    if (dy) {
      const to = dy > 0 ? -1 : 1
      this.placeNeighbour(to)
      // The frame stays: what is the video's own gives way to the shape of the one the strip goes to. Told once
      // per side, not for every move of the finger.
      if (to !== d.to) {
        d.to = to
        this.frameMoves(to)
      }
    }
    this.setTrack(reelDragOffset(dy, d.h, count > 1, count > 1))
  }

  private readonly onPointerUp = (): void => this.endDrag(false)
  private readonly onPointerCancel = (): void => this.endDrag(true)

  private endDrag(cancelled: boolean): void {
    const d = this.drag
    this.drag = null
    const count = this.count
    if (!d || d.axis !== 'y') {
      // The finger is off and no video changes: a hint that waited for it may have its turn (nothing else says so).
      if (d) this.syncHints()
      return
    }
    const reduced = this.reducedMotion()
    // A finger that stopped before letting go is not a flick, however fast it came.
    const speed = nowMs() - d.lastT > 80 ? 0 : d.v
    const result = cancelled ? 'cancel' : reelSettle(d.dy, speed, d.h, count > 1, count > 1)
    if (Math.abs(d.dy) > REEL_TAP_SLOP_PX) this.draggedAt = nowMs()
    if (result === 'cancel') {
      this.setTrack(0, reduced ? 0 : REEL_SETTLE_MS * 0.8)
      // Back to the same video: its own parts are there again, as they were.
      this.frameReturns()
      return
    }
    const target = this.step(this.active, result === 'next' ? 1 : -1)
    this.reportTap(result === 'next' ? 'reel_swipe_next' : 'reel_swipe_prev')
    this.learnt('swipe')
    // The shapes up are the ones of the video the strip goes to (they are already, unless the finger said otherwise last).
    this.frameMoves(result === 'next' ? 1 : -1)
    if (reduced) {
      void this.activate(target)
      return
    }
    // The further the finger got, the less is left to travel.
    const ms = Math.round(REEL_SETTLE_MS * Math.max(0.35, 1 - Math.abs(d.dy) / d.h))
    this.settleTo(target, result === 'next' ? -d.h : d.h, ms)
  }

  private settleTo(target: number, offset: number, ms: number): void {
    this.settling = true
    this.setTrack(offset, ms)
    if (this.settleTimer) clearTimeout(this.settleTimer)
    this.settleTimer = setTimeout(() => {
      this.settleTimer = null
      this.settling = false
      void this.activate(target)
    }, ms + 20)
  }

  /** The ↑ ↓ buttons and the keyboard: in the feed the strip slides as under a finger; in the article the video just changes. */
  private go(delta: 1 | -1, byItself = false): void {
    if (this.settling || this.count < 2) return
    if (!byItself) this.learnt('swipe')
    const target = this.step(this.active, delta)
    if (!this.expanded || this.reducedMotion()) {
      void this.activate(target)
      return
    }
    this.placeNeighbour(delta)
    this.frameMoves(delta)
    const h = this.surfaceHeight()
    this.settleTo(target, delta > 0 ? -h : h, REEL_SETTLE_MS)
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (!this.expanded) return
    const target = e.target as HTMLElement | null
    if (target?.closest?.('input,textarea')) return
    if (e.key === 'Escape') {
      e.preventDefault()
      this.reportTap('reel_close', { label: 'Escape' })
      this.expanded = false
    } else if (e.key === 'ArrowDown' || e.key === 'PageDown') {
      e.preventDefault()
      if (this.canGo()) this.reportTap('reel_next', { label: e.key })
      this.go(1)
    } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
      e.preventDefault()
      if (this.canGo()) this.reportTap('reel_prev', { label: e.key })
      this.go(-1)
    }
  }

  /** There is another video to go to, and the strip is at rest. */
  private canGo(): boolean {
    return !this.settling && this.count > 1
  }

  // ── What the reader taps (README «Button tracking») ───────────────────────

  /**
   * What every tap in the reel says besides its button: the reel and the
   * revision the reader got, the video the button is in (the one on screen;
   * one below the other, its own), the product of a card, and who gets the
   * credit. Nothing in a preview.
   *
   * The page (content) comes from the same attribution the reel's video
   * events and its `select_item` carry: the tag's `vio-content-id` /
   * `vio-content-title`, else the page itself (`Vio.attribution`). A tap
   * without it was a tap of no article — and a host that keeps only the
   * events of its articles (a wrapper of `analytics.track`) dropped every
   * one of them (2026-12-13: no reel tap had ever reached the collector).
   */
  private readonly tapContext: CtaContextFn = (_cta, button) => {
    const doc = this.doc
    if (!doc || this.quiet) return null
    const at = Number((button?.closest?.('.surface') as HTMLElement | null)?.dataset.index)
    const index = Number.isInteger(at) && this.videoAt(at) ? at : this.active
    const video = this.videoAt(index)
    // In the page's player the video may be another tag's: the tap says that video's reel and that tag's place.
    const whose = this.docOf(video) ?? doc
    const host = this.hostOf(video)
    const productId = Number((button?.closest?.('[data-product]') as HTMLElement | null)?.dataset.product)
    let credit: { campaignId?: unknown; slot?: unknown; contentId?: unknown; contentTitle?: unknown } = {}
    try {
      credit = host.attribution(whose)
    } catch {
      /* the experience's own */
    }
    const slot = host.effectiveSlot || (typeof credit.slot === 'string' ? credit.slot : '')
    const contentId =
      typeof credit.contentId === 'string' || typeof credit.contentId === 'number' ? String(credit.contentId) : ''
    const contentTitle = typeof credit.contentTitle === 'string' ? credit.contentTitle : ''
    return {
      sponsorId: whose.sponsorId,
      campaignId: typeof credit.campaignId === 'number' ? credit.campaignId : whose.campaignId,
      ...(slot ? { slot } : {}),
      componentTemplateId: REEL_TEMPLATE_ID,
      ...(contentId ? { contentId } : {}),
      ...(contentTitle ? { contentTitle } : {}),
      experienceId: whose.id,
      experienceRevision: whose.revision,
      videoId: video?.id,
      videoIndex: video ? this.reelIndexOf(video) : index,
      ...this.testFields(),
      ...(productId > 0 ? { productId } : {}),
    }
  }

  /** A gesture that is no click on a button — a swipe, a key, the bar let go, the cards moved — reported like one. */
  private reportTap(cta: string, extra: Partial<CtaInput> = {}): void {
    emitCta(this, 'reel', cta, this.tapContext, extra)
  }

  // ── Products → the detail (and the cart, the analytics) ───────────────────

  /** The tokens of the experience's look, for the elements the shell adds. */
  private themeTokens(): Array<readonly [string, string]> {
    return this.doc ? safeThemeEntries(this.doc.theme) : []
  }

  /** The cart opens over the reel; the video waits for the reader behind it. */
  private openCart(): void {
    this.endSoundOffer()
    const video = this.videoEl(this.active)
    if (video && !video.paused) {
      this.userPaused = true
      video.pause()
      this.playing = false
    }
    openCommerceCart(this.themeTokens())
  }

  /** Same event a `<vio-product>` emits: `<vio-product-detail>` opens — over the reel, also when it covers the screen — and the analytics listener records `select_item`. The video keeps playing. */
  /**
   * A tap on a card opens its product; the click some browsers send when a
   * swipe that started on the card lets go does not — the reader was changing
   * video. A finger that barely moved is still a tap, as the browser says.
   */
  private onCardTap(video: ExperienceVideo, ref: ExperienceProduct): void {
    if (nowMs() - this.draggedAt < REEL_SWIPE_CLICK_MS) return
    // On its way to another video the cards have given way to shapes: the one under them is not there to be tapped.
    if (this.settling) return
    this.openProduct(video, ref)
  }

  private openProduct(video: ExperienceVideo, ref: ExperienceProduct): void {
    const doc = this.docOf(video)
    const host = this.hostOf(video)
    const product = host.products.get(ref.productId)
    if (!doc) return
    this.endSoundOffer()
    this.learnt('product')
    // The product page that opens shows the reader its add-to-cart button, the first times (see `cartHintWanted`).
    const cartHint = this.cartHintWanted()
    this.cartHintFor = cartHint ? String(ref.productId) : null
    if (cartHint && typeof document !== 'undefined') document.addEventListener('vio:cart-hint', this.onCartHint)
    // A page without its own product page, cart and checkout gets them now, before the event that opens the first.
    if (!this.noShell) ensureCommerceShell(this.themeTokens())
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
          // The file the card drew: the product page shows it at once, under its own larger one.
          imageSrc: this.cardImageSrc(ref, product),
          ...host.attribution(doc),
          sponsorId: String(doc.sponsorId),
          campaignId: doc.campaignId,
          experienceId: doc.id,
          videoId: video.id,
          videoIndex: this.reelIndexOf(video),
          revision: doc.revision,
          ...this.testFields(),
          ...(cartHint ? { cartHint: true, cartHintLabel: this.cartHintLabel } : {}),
          // Quantity + «Legg i handlekurv» pinned to the bottom of the product page: in view when it opens (`pinned-buy`).
          pinnedBuy: true,
          // The product page says what the campaign offers too, as the reel does over the video.
          showOffer: true,
        },
      }),
    )
  }

  private imageOf(ref: ExperienceProduct, product: Product | undefined): string {
    return ref.imageOverrideUrl ?? (product ? (primaryImageUrl(product) ?? '') : '')
  }

  /** What a card's `<img>` loads: the 500 px WebP of the product's own image; an override is its own file. */
  private cardImageSrc(ref: ExperienceProduct, product: Product | undefined): string {
    const own = ref.imageOverrideUrl ? undefined : imageSources(primaryImage(product), 'card')
    return own?.src ?? this.imageOf(ref, product)
  }

  /** Products whose page has been made ready (`readyProductPage`). */
  private readonly readied = new Set<number>()

  /**
   * A finger or the pointer is on a card: the tap comes a moment later, and
   * what its product page shows first is asked for now — the large photo and
   * the brand's ways to pay — so the page opens whole instead of filling in
   * while it moves. Once per product; nothing is asked for a card nobody
   * touches.
   */
  private readyProductPage(video: ExperienceVideo, ref: ExperienceProduct): void {
    if (this.readied.has(ref.productId)) return
    this.readied.add(ref.productId)
    const photo = imageSources(primaryImage(this.hostOf(video).products.get(ref.productId)), 'detail')?.src
    if (photo && typeof Image === 'function') new Image().src = photo
    const sponsorId = this.docOf(video)?.sponsorId
    if (sponsorId) void Vio.checkout.getAvailablePaymentMethods(sponsorId).catch(() => undefined)
  }

  // ── What is around the video arrives with it (./reel-arrive.ts) ───────────

  /** Which of the two names the parts' fade runs under now: it changes when another video takes the place, and the fade starts again. */
  private arrival: ReelArrival = 'a'

  /**
   * The video on screen came without a frame of its own (the first one of a
   * reel, one the reader got to before it was readied): its poster is drawn
   * over it, and goes — once — when it plays or is moved along its bar, so the
   * video comes in through its poster instead of cutting to it. One that
   * already has its frame (the neighbour readied ahead) gets none.
   */
  private veil: { index: number; gone: boolean } | null = null

  // ── The shape of what is on its way (./reel-skeleton.ts) ──────────────────

  /** The shapes show: something has been on its way for long enough (`REEL_SKELETON_DELAY_MS`). On the surface as `data-sk`. */
  private skeletons = false
  private skeletonTimer: ReturnType<typeof setTimeout> | undefined
  /** The surface on screen was drawn where the reel's own shapes were showing: its row of cards was already there. */
  private carried = false
  /** The products whose card was drawn as a shape (for this video): the shape stays under the text that takes its place. */
  private shaped = new Set<number>()
  /** The video on screen came to rest under the frame that showed its shapes (the feed): on the surface as `data-landed`. */
  private landed = false
  /** The video the strip came from, for that landing (-1: none). */
  private landedFrom = -1
  /**
   * The first surface has just taken the shapes' place. Its video is asked for
   * a moment after it is drawn (when it is on screen and wired): until then
   * the wait goes on, so the bar's shape does not blink between the two.
   */
  private handover = false
  private handoverTimer: ReturnType<typeof setTimeout> | undefined

  /**
   * Something the reader is shown a shape for is on its way: the reel's
   * document, the products of the cards drawn, the first frame of the video
   * they wait for (when the wait's own mark turns). A photo is not counted:
   * its place is a block of its own until it lands.
   */
  private get pending(): boolean {
    if (this.status === 'loading') return true
    const doc = this.doc
    if (this.status !== 'ready' || !doc) return false
    if (this.media === 'loading' && (this.waiting || this.handover)) return true
    // The cards drawn: every block's one below the other, else those of the video on screen — which, in the
    // page's player, may be another tag's, with its products.
    const on = this.stacked ? undefined : this.videoAt(this.active)
    const host = this.hostOf(on)
    if (host.productsReady) return false
    const waits = (video: ExperienceVideo) => video.products.some((ref) => !host.products.has(ref.productId))
    return on ? waits(on) : this.stacked && doc.videos.some(waits)
  }

  /** The wait is timed from its start: the shapes show if it lasts, and what arrives at once never flashes one. */
  private armSkeletons(): void {
    if (this.skeletons || this.skeletonTimer !== undefined) return
    this.skeletonTimer = setTimeout(() => {
      this.skeletonTimer = undefined
      if (!this.isConnected || !this.pending) return
      this.skeletons = true
      this.requestUpdate()
    }, REEL_SKELETON_DELAY_MS)
  }

  private dropSkeletons(): void {
    if (this.skeletonTimer !== undefined) clearTimeout(this.skeletonTimer)
    this.skeletonTimer = undefined
    this.skeletons = false
    this.endHandover()
  }

  private startHandover(): void {
    this.endHandover()
    this.handover = true
    this.handoverTimer = setTimeout(() => {
      this.handoverTimer = undefined
      this.handover = false
      if (this.isConnected) this.requestUpdate()
    }, REEL_SKELETON_HANDOVER_MS)
  }

  private endHandover(): void {
    if (this.handoverTimer !== undefined) clearTimeout(this.handoverTimer)
    this.handoverTimer = undefined
    this.handover = false
  }

  /** The experience's products among those the page already has for the brand's channel — nothing is asked for. */
  private productsOfPage(experience: Experience): Map<number, Product> {
    try {
      const facade = Vio as unknown as { channelProducts?: typeof Vio.channelProducts }
      if (typeof facade.channelProducts !== 'function') return new Map()
      const known = facade.channelProducts.call(Vio, experience.sponsorId, { campaignId: experience.campaignId })
      return productsAtHand(
        known,
        experienceProductRefs(experience).map((r) => r.productId),
        this.currency,
      )
    } catch {
      return new Map()
    }
  }

  /**
   * The photos the reader is about to see, in the browser before they are
   * drawn: the cards of the video on screen (those past the row's edge are not
   * asked for by their `<img>` until the row moves) and, where the reader goes
   * on from here — the feed's next and previous video, the next block down —
   * its cards and its avatar. Once the video on screen has frames, never
   * before: nothing takes from its start. Not for a reader who saves data, nor
   * where the reel downloads nothing by itself (`lean`).
   */
  private warmAround(): void {
    const doc = this.doc
    if (!doc || this.status !== 'ready' || this.media !== 'ready' || !this.hostOf(this.videoAt(this.active)).products.size || this.lean) return
    const around = [this.active]
    if (this.stacked) around.push(this.active + 1)
    else if (this.expanded && this.count > 1) around.push(this.step(this.active, 1), this.step(this.active, -1))
    const urls: string[] = []
    for (const i of new Set(around)) {
      const video = this.videoAt(i)
      if (!video) continue
      const products = this.hostOf(video).products
      for (const card of this.cardsOf(video)) {
        const p = products.get(card.productId)
        if (this.imageOf(card, p)) urls.push(this.cardImageSrc(card, p))
      }
      const logo = this.brandOf(this.docOf(video) ?? doc, video).logoUrl
      if (logo && !this.failedLogos.has(logo)) urls.push(logo)
    }
    warmPhotos(urls)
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
      const products = this.hostOf(v).products
      for (const ref of v.products) {
        if (seen.has(ref.productId)) continue
        seen.add(ref.productId)
        const p = products.get(ref.productId)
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

  /** This reel's `component_impression`, as `observeImpression` takes it: one key, so it counts once wherever it is seen first. */
  private impressionOf(doc: Experience) {
    return {
      context: { ...this.attribution(doc), ...this.experienceContext(doc) },
      what: {
        key: `reel:${this.effectiveSlot || doc.id}`,
        commerce: () => this.commerceOf(doc.videos),
        // `fullscreen`: the configuration the reader got, next to the revision that carries it (ADR-0054).
        props: {
          experience_id: doc.id,
          revision: doc.revision,
          videos: doc.videos.length,
          fullscreen: doc.player.fullscreen,
          ...(doc.player.fullscreen ? { fullscreen_opens: doc.player.opens } : {}),
        },
      },
    }
  }

  private observeForAnalytics(): void {
    const doc = this.doc
    if (!doc || !this.isConnected || this.quiet) return
    try {
      const { context, what } = this.impressionOf(doc)
      const surface = this.renderRoot.querySelector<HTMLElement>('.surface')
      if (!this.unobserveImpression) {
        // One below the other, the reel is taller than the screen: it has been seen when its first video has.
        this.unobserveImpression = Vio.analytics.observeImpression(this.stacked ? (surface ?? this) : this, context, what)
      }
      // Covering the screen, the reel is seen wherever its place in the article is — a reel that
      // opens on load sits below what the page shows, and its place alone never said «seen».
      // What is on screen then is its surface. The same impression (one key): whichever is seen
      // first counts, once.
      if (this.expanded && surface && !this.unobserveCover) {
        this.unobserveCover = Vio.analytics.observeImpression(surface, context, what)
      }
    } catch {
      /* analytics never breaks rendering */
    }
  }

  /** Ends the watch for the impression of another tag's reel (`watchGuest`). */
  private stopGuestSeen: (() => void) | null = null

  /**
   * The video on screen in the page's player is another tag's: its reel is
   * being seen — here, not in its own place in the article. Its impression is
   * watched on this player's surface as that tag's own (its slot, its
   * products, the same key: wherever the reel is seen first it counts, once),
   * for as long as its video is the one on screen. And its cards get what a
   * reel's cards get when the reader is near it (`askShipping`).
   */
  private watchGuest(): void {
    this.stopGuestSeen?.()
    this.stopGuestSeen = null
    if (!this.expanded || this.quiet || !this.shown) return
    const guest = this.guestOf(this.videoAt(this.active))?.host
    const surface = this.renderRoot.querySelector<HTMLElement>('.surface')
    if (!guest || !surface || !guest.isConnected || guest.quiet) return
    guest.nearSeen = true
    guest.askShipping()
    const doc = guest.doc
    if (!doc) return
    try {
      const { context, what } = guest.impressionOf(doc)
      this.stopGuestSeen = Vio.analytics.observeImpression(surface, context, what)
    } catch {
      /* analytics never breaks rendering */
    }
  }

  /** `view_item_list` once per video, when it becomes the one on screen. */
  private trackVideoList(index: number): void {
    const video = this.videoAt(index)
    const doc = this.docOf(video)
    // The tag that places the video has its products: not before they are in — the list carries their names and prices.
    const host = this.hostOf(video)
    if (!doc || !video || !host.productsReady || !video.products.length || !this.isConnected) return
    const lists = this.listsOf(doc)
    if (lists.has(video.id)) return
    lists.add(video.id)
    this.trackSafe('view_item_list', {
      context: { ...host.attribution(doc), ...this.experienceContext(doc), videoId: video.id, videoIndex: this.reelIndexOf(video) },
      commerce: this.commerceOf([video]) ?? undefined,
      props: { experience_id: doc.id, video_id: video.id, revision: doc.revision, list_name: video.title ?? doc.title },
    })
  }

  /** The experience and the revision the reader got (ADR-0043) — and, in an A/B test, the test and their half. */
  private experienceContext(doc: Experience): { experienceId: number; experienceRevision?: number; experimentId?: string; variantId?: string } {
    return {
      experienceId: doc.id,
      ...(doc.revision !== null ? { experienceRevision: doc.revision } : {}),
      ...(this.test ? { experimentId: this.test.experimentId, variantId: this.test.variantId } : {}),
    }
  }

  /**
   * The same two for what leaves as a DOM event (`vio:cta-click`, `vio:product-click`): there
   * `variantId` is the PRODUCT's variant, so the half is `experimentVariantId`.
   */
  private testFields(): { experimentId?: string; experimentVariantId?: string } {
    return this.test ? { experimentId: this.test.experimentId, experimentVariantId: this.test.variantId } : {}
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
  private trackVideo(name: ReelVideoEvent, video: PlacedRef, fields: ReelEventFields): void {
    this.releaseHeldStart()
    if (name === 'video_start' && !this.framesShown.has(video.at)) {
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

  private sendVideo(name: ReelVideoEvent, video: PlacedRef, fields: ReelEventFields, extras: StartExtras = {}): void {
    // The video's own reel, and the place of the tag that places it — wherever on the page it was played.
    const doc = video.doc
    const host = video.host.isConnected ? video.host : this
    const props = {
      ...(fields.autoplay !== undefined ? { autoplay: fields.autoplay } : {}),
      ...(extras.startupMs !== undefined ? { startup_ms: extras.startupMs } : {}),
      ...(extras.height !== undefined ? { height: extras.height } : {}),
    }
    this.trackSafe(name, {
      context: {
        ...host.attribution(doc),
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
    if (this.status === 'loading' || !this.doc) return reelSkeleton(this.skeletons)
    const doc = this.doc
    // Full screen off and several videos: one below the other, each with everything around it.
    if (this.stacked) {
      return html`<div class="stack">
        ${repeat(
          doc.videos,
          (video) => video.id,
          (_video, i) => this.renderSurface(doc, i),
        )}
      </div>`
    }
    return this.renderSurface(doc, this.resting)
  }

  /**
   * One video with everything around it: whose it is, the controls, its
   * products, the bar. `index` is THE video — except one below the other,
   * where every video has its own block and the reel's state (playing,
   * waiting, the second it is at, the product it names) belongs to `active`:
   * the others rest on their poster with a play mark until the reader gets to
   * them, or taps them.
   *
   * Two layers. The strip (`.track`) holds the videos and what is drawn on a
   * video — its poster, the tap, the wait's mark, the play mark, the sound
   * mark — and is what a finger moves in the feed. The frame — the shades,
   * whose video it is, the buttons, the cards, the bar — sits over the strip
   * and never moves (Angelo, 2026-12-10: «que lo del skeleton se quede sobre
   * el vídeo»).
   */
  private renderSurface(doc: Experience, index: number) {
    const stacked = this.stacked
    const video = this.videoAt(index)!
    // In the page's player the video may be another tag's: what is said of it is its own reel's.
    const whose = this.docOf(video) ?? doc
    const on = !stacked || index === this.active
    const order = this.order
    const many = order.length > 1 && !stacked
    const label = video.title || whose.title || 'Video'
    const playing = on && this.playing
    const failed = on && this.media === 'error'
    const waiting = on && this.media === 'loading' && this.waiting
    const sound = on && this.soundOffer
    const cards = this.cardsOf(video)
    const veil = on && !failed && this.veil?.index === index ? (video.media.posterUrl ?? '') : ''
    // What the page's campaign offers this video's brand: read when drawn, so a bootstrap that came later is in.
    const offer = this.offerOf(whose)
    return html`
      <div
        class="surface ${many ? 'many' : ''}"
        part="reel"
        role="region"
        tabindex="-1"
        aria-label=${stacked ? label : whose.title || label}
        data-index=${index}
        data-arrive=${this.arrival}
        ?data-sk=${this.skeletons}
        ?data-carried=${this.carried}
        ?data-landed=${this.landed}
        data-status=${on ? this.media : 'idle'}
        data-playing=${playing ? 'true' : 'false'}
        @pointerdown=${this.onPointerDown}
        @pointermove=${this.onPointerMove}
        @pointerup=${this.onPointerUp}
        @pointercancel=${this.onPointerCancel}
        @keydown=${this.onKeyDown}
        @click=${this.onSurfaceTap}
      >
        <div class="track">
          ${stacked
            ? this.renderMedia(video, index, label, true)
            : repeat(
                this.playersFor(this.mountedIndexes(doc)),
                (p) => p.player,
                (p) => this.renderMedia(this.videoAt(p.index)!, p.index, label),
              )}
          ${veil ? keyed(veil, html`<img class="veil ${this.veil?.gone ? 'gone' : ''}" src=${veil} alt="" aria-hidden="true" @error=${hideBroken} />`) : nothing}
          ${!failed
            ? html`<button
                class="tap"
                type="button"
                data-vio-cta=${sound ? 'reel_unmute' : playing ? 'reel_pause' : 'reel_play'}
                aria-label=${sound ? 'Slå på lyd' : playing ? 'Pause video' : 'Spill av video'}
                @click=${() => this.tapVideo(index, sound)}
              ></button>`
            : html`<div class="failed" role="alert" data-no-swipe>
                ${video.media.posterUrl ? html`<img src=${video.media.posterUrl} alt="" />` : nothing}
                ${ICON.alert}
                <p>Videoen kunne ikke lastes.</p>
                <button class="retry" type="button" data-vio-cta="reel_retry" @click=${() => this.retry()}>${ICON.retry} Prøv igjen</button>
              </div>`}
          ${waiting ? html`<div class="wait" role="status" aria-label="Laster video"><i></i></div>` : nothing}
          ${!failed && !playing && !waiting ? html`<div class="play-hint" aria-hidden="true"><span>${ICON.play}</span></div>` : nothing}
          ${sound
            ? html`<div class="unmute" aria-hidden="true" style=${`--_for:${REEL_SOUND_OFFER_MS}ms`}>
                <span>${ICON.soundOffer}</span>${this.unmuteLabel ? html`<b>${this.unmuteLabel}</b>` : nothing}
              </div>`
            : nothing}
          ${on && this.hint === 'swipe' ? this.renderHint('swipe') : nothing}
        </div>
        <div class="shade-top" aria-hidden="true"></div>
        <div class="blur-top" aria-hidden="true"></div>
        <div class="top">
          ${this.renderHead(whose, video)}
          <div class="controls" data-no-swipe>
            ${!failed
              ? html`<button
                  class="ctrl sound"
                  type="button"
                  data-vio-cta=${this.muted ? 'reel_sound_on' : 'reel_sound_off'}
                  @click=${() => this.toggleMute()}
                  aria-label=${this.muted ? 'Slå på lyd' : 'Slå av lyd'}
                  aria-pressed=${this.muted ? 'false' : 'true'}
                >
                  ${this.muted ? ICON.soundOff : ICON.soundOn}
                </button>`
              : nothing}
            ${this.noShell
              ? nothing
              : html`<button
                  class="ctrl cart"
                  type="button"
                  data-vio-cta="reel_cart"
                  data-vio-cta-label="Åpne handlekurven"
                  @click=${() => this.openCart()}
                  aria-label=${`Åpne handlekurven (${this.cartCount} ${this.cartCount === 1 ? 'vare' : 'varer'})`}
                >
                  ${ICON.bag}
                  ${this.cartCount > 0 ? html`<span class="count" aria-hidden="true">${this.cartCount > 99 ? '99+' : this.cartCount}</span>` : nothing}
                </button>`}
            ${this.fullscreenAllowed
              ? html`<button
                  class="ctrl expand"
                  type="button"
                  data-vio-cta=${this.expanded ? 'reel_close' : 'reel_expand'}
                  @click=${() => (this.expanded = !this.expanded)}
                  aria-label=${this.expanded ? 'Lukk fullskjerm' : 'Åpne i fullskjerm'}
                >
                  ${this.expanded ? ICON.close : ICON.expand}
                </button>`
              : nothing}
          </div>
        </div>
        ${this.renderOffers(video, on, offer)}
        ${many
          ? html`<div class="nav" data-no-swipe>
              <button class="ctrl prev" type="button" data-vio-cta="reel_prev" @click=${() => this.go(-1)} aria-label="Forrige video">${ICON.up}</button>
              <span class="pos" aria-live="polite"><span class="sr">Video </span>${Math.max(0, order.indexOf(index)) + 1}/${order.length}</span>
              <button class="ctrl next" type="button" data-vio-cta="reel_next" @click=${() => this.go(1)} aria-label="Neste video">${ICON.down}</button>
            </div>`
          : nothing}
        <div class="bottom ${cards.length ? '' : 'bare'}">
          ${cards.length ? html`<div class="blur-bottom" aria-hidden="true"></div>${this.renderCarousel(video, cards, on, offer)}` : nothing}
          ${on && this.landed && this.media === 'ready' && this.duration > 0
            ? html`<div class="coming-bar seek-under" aria-hidden="true">${reelBarShapes}</div>`
            : nothing}
          ${on && this.media === 'ready' && this.duration > 0
            ? html`<div class="seek" data-no-swipe>
                <span aria-hidden="true">${formatReelTime(this.time)}</span>
                <div class="bar" style=${`--_at:${(Math.min(this.time, this.duration) / this.duration).toFixed(4)}`}>
                  <div class="line" aria-hidden="true"></div>
                  <div class="marks" aria-hidden="true">
                    ${this.marksOf(video, cards).map((at) => html`<i data-at=${at} style=${`--_m:${(at / this.duration).toFixed(4)}`}></i>`)}
                  </div>
                  <input
                    type="range"
                    min="0"
                    max=${this.duration}
                    step="0.1"
                    .value=${String(Math.min(this.time, this.duration))}
                    aria-label="Tidslinje for video"
                    aria-valuetext=${`${formatReelTime(this.time)} av ${formatReelTime(this.duration)}`}
                    @pointerdown=${() => (this.scrubbing = true)}
                    @pointerup=${() => (this.scrubbing = false)}
                    @pointercancel=${() => (this.scrubbing = false)}
                    @blur=${() => (this.scrubbing = false)}
                    @input=${(ev: Event) => this.onSeek(ev)}
                    @change=${(ev: Event) => this.onSeekDone(ev)}
                  />
                </div>
                <span aria-hidden="true">${formatReelTime(this.duration)}</span>
              </div>`
            : html`<div class="seek-space" aria-hidden="true">
                ${waiting || (on && this.media === 'loading' && (this.handover || this.landed)) ? reelBarShapes : nothing}
              </div>`}
        </div>
        ${this.slides ? this.renderComing() : nothing}
      </div>
    `
  }

  /**
   * The videos slide past one another, under the frame: the feed. Only there
   * is a change of video something to see — in the article the video just
   * changes, and one below the other nothing takes anything's place.
   */
  private get slides(): boolean {
    return this.advances && !this.stacked
  }

  /**
   * What video `index` has around it, as far as its shape goes: the same
   * conditions `renderHead` and `renderCarousel` draw by. `from`: the video
   * whose parts the shapes take the place of (or, at a landing, took it of).
   */
  private shapeOf(index: number, from: number): ReelSlideShape {
    const video = this.videoAt(index)!
    const doc = this.docOf(video)!
    const shown = this.brandOf(doc, video)
    const whose = !!shown.name
    const cards = this.cardsOf(video)
    // What `activate` marks when the reader gets there: the product the video shows at its start.
    const first = activeProductAt(video, 0)
    // The reel has one heading for every row: where both videos have a row it stays as it is.
    const before = this.videoAt(from)
    const had = before ? this.cardsOf(before).length : 0
    const stays = had > 0
    return {
      logo: whose || (!!shown.logoUrl && !this.failedLogos.has(shown.logoUrl)),
      whose,
      title: (video.title || doc.title || '').trim(),
      // The sound and the close, and the bag where the reel has its own.
      controls: this.noShell ? 2 : 3,
      label: !!this.labelOf('products', video) && !stays,
      left: cards.length === 0 && had > 0 ? { head: !!this.labelOf('products', before) || had > 1 } : null,
      cards: cards.length,
      current: first === null ? -1 : cards.findIndex((ref) => ref.productId === first),
    }
  }

  /**
   * The shapes of what the video before and the video after have around them
   * (./reel-skeleton.ts, «From one video to the next»), over the frame: while
   * the strip moves one way or the other, that neighbour's shapes stand where
   * the parts of the video on screen stood. With two videos the other one is
   * both. They are drawn with the surface and stay as they are — which set
   * shows is said by hand (`frameMoves`), and no render of a gesture touches
   * them. After a landing, the shapes of the video that has just come to rest
   * go out over it; drawn anew for each landing.
   */
  private renderComing() {
    const at = this.active
    return html`${reelComing(-1, this.shapeOf(this.step(at, -1), at))}${reelComing(1, this.shapeOf(this.step(at, 1), at))}${this.landed
      ? keyed(this.arrival, reelComing(0, this.shapeOf(at, this.landedFrom)))
      : nothing}`
  }

  /**
   * One video of the strip: the one on screen at rest, its neighbours a screen
   * above and below it. `alone`: one below the other, each video fills its own
   * block. In the feed it does not repeat: its end hands over (`onEnded`).
   */
  private renderMedia(video: ExperienceVideo, i: number, label: string, alone = false) {
    const isActive = i === this.active
    const at = alone ? 0 : this.ringOffset(i)
    return html`
      <video
        class="media"
        data-index=${i}
        data-slot=${isActive ? 'active' : alone ? 'rest' : at < 0 ? 'prev' : 'next'}
        style=${`top:${at * 100}%`}
        playsinline
        ?loop=${!this.advances}
        disablepictureinpicture
        controlslist="nofullscreen nodownload noremoteplayback"
        tabindex="-1"
        .muted=${isActive ? this.muted : true}
        preload=${isActive ? 'auto' : 'metadata'}
        poster=${ifDefined(video.media.posterUrl ?? undefined)}
        aria-label=${ifDefined(isActive || alone ? label : undefined)}
        aria-hidden=${ifDefined(isActive || alone ? undefined : 'true')}
        @ended=${(ev: Event) => this.onEnded(i, ev)}
        @timeupdate=${(ev: Event) => this.onTimeUpdate(i, ev)}
        @play=${(ev: Event) => this.onPlay(i, ev)}
        @pause=${() => this.onPause(i)}
        @playing=${(ev: Event) => this.onPlaying(i, ev)}
        @loadeddata=${(ev: Event) => this.onLoaded(i, ev)}
        @canplay=${(ev: Event) => this.onLoaded(i, ev)}
        @loadedmetadata=${(ev: Event) => this.onMeta(i, ev)}
        @durationchange=${(ev: Event) => this.onMeta(i, ev)}
        @error=${(ev: Event) => this.onMediaError(i, ev)}
      ></video>
    `
  }

  /**
   * One of the reel's texts: what Vio says for this reel (`''` = not shown),
   * else the page's attribute, else the reel's own.
   */
  private labelOf(key: keyof ExperienceLabels, video?: ExperienceVideo | null): string {
    // A video of another tag's in the page's player keeps its own reel's texts — and that tag's, where Vio says none.
    const host = this.hostOf(video)
    if (host !== this) return host.labelOf(key)
    const fromVio = this.doc?.labels?.[key]
    if (typeof fromVio === 'string') return fromVio.trim()
    const own = { products: this.productsLabel, cue: this.cueLabel, sale: this.saleLabel, freeShipping: this.freeShippingLabel }[key]
    return (own ?? '').trim()
  }

  /**
   * Whose video it is: what the video says in Vio, else what the reel says,
   * else the brand's own name and avatar in Vio (its profile, with the
   * bootstrap) — so the brand's logo is the reel's avatar without anyone
   * setting it, and a reel of several brands names each one.
   */
  private brandOf(doc: Experience, video: ExperienceVideo | null | undefined) {
    return brandShown(doc, video, resolveSponsorIdentity(doc.sponsorId))
  }

  /** The brand's live promotion on a product (ADR-0044) and its prices, when the catalogue gave the product a price. */
  private promotionOf(doc: Experience, productId: number, p: Product | undefined) {
    const unit = Number(p?.price?.amount_incl_taxes ?? p?.price?.amount)
    if (!p || !(unit > 0)) return null
    const compareAt = Number(p.price?.compare_at_incl_taxes ?? p.price?.compare_at)
    try {
      return productPromotionView({
        sponsorId: doc.sponsorId,
        productId,
        unitPrice: unit,
        compareAt: compareAt > 0 ? compareAt : null,
        ...(p.price?.currency_code ? { currency: p.price.currency_code } : {}),
        campaignId: [doc.campaignId, ...this.slotRegistration.campaignHint],
      })
    } catch {
      return null
    }
  }

  /** The cards are drawn again when one of the brand's promotions starts or ends, so a page left open is never a price behind. */
  private watchPromotions(): void {
    this.stopPromotions()
    const doc = this.doc
    const facade = Vio as unknown as { sponsorPromotions?: typeof Vio.sponsorPromotions }
    if (!doc || typeof facade.sponsorPromotions !== 'function') return
    let ms: number | null = null
    try {
      ms = msUntilAnyPromotionChange(facade.sponsorPromotions.call(Vio, doc.sponsorId, { campaignId: [doc.campaignId, ...this.slotRegistration.campaignHint] }))
    } catch {
      return
    }
    if (ms === null) return
    // A little after the instant itself, so the check on render sees it passed.
    this.promotionsTimer = setTimeout(() => {
      this.promotionsTimer = undefined
      this.requestUpdate()
      this.watchPromotions()
    }, ms + 50)
  }

  private stopPromotions(): void {
    if (this.promotionsTimer !== undefined) clearTimeout(this.promotionsTimer)
    this.promotionsTimer = undefined
  }

  /** A product's prices as its card shows them: the brand's live promotion (its price and the one before), else today's price and, when it is higher, the catalogue's price before. */
  private pricesOf(doc: Experience | null, productId: number, p: Product | undefined) {
    const promo = doc ? this.promotionOf(doc, productId, p) : null
    const amount = Number(p?.price?.amount_incl_taxes ?? p?.price?.amount)
    const before = Number(p?.price?.compare_at_incl_taxes ?? p?.price?.compare_at)
    const reduced = !promo && !!p && Number.isFinite(amount) && Number.isFinite(before) && before > amount
    return { promo, amount, before, reduced }
  }

  /**
   * What the page's campaign offers the brand of a reel before its cart has a
   * line (core/campaign-offer.ts): a gift, a free delivery, and when it ends.
   * Null before the bootstrap, or for a brand no campaign of the page has.
   * Tolerates a `Vio` facade from an older bundle. Never throws.
   */
  private offerOf(doc: Experience | null): CampaignOffer | null {
    try {
      const facade = Vio as unknown as { campaignOffer?: typeof Vio.campaignOffer }
      return doc && typeof facade.campaignOffer === 'function' ? facade.campaignOffer.call(Vio, doc.sponsorId) : null
    } catch {
      return null
    }
  }

  /**
   * What the campaign offers, over the video under the buttons (design
   * «Player – mobil», 2026-12-11; ./offer-badges.ts). The labels speak of the
   * product the video shows now — the card marked «I videoen nå»: how much
   * lower its price is, as its card has it; and the campaign's gift. Then
   * the countdown to the campaign's end. A video that shows no product says
   * only what is the campaign's. One below the other, only the video that
   * plays has a product it shows now.
   *
   * «Gratis frakt» — by a code of the campaign or by the product's own rates —
   * is the cards' to say (Angelo, 2026-12-12: the label over the video said
   * again what the card under it says). It stands over the video only when no
   * card of this video says it: a video without cards, a reel whose text for
   * it is off (`free-shipping-label=""`, or `''` from Vio).
   */
  private renderOffers(video: ExperienceVideo, on: boolean, offer: CampaignOffer | null) {
    const host = this.hostOf(video)
    const id = on ? this.cueProductId : null
    const p = id === null || !video.products.some((ref) => ref.productId === id) ? undefined : host.products.get(id)
    const { promo, amount, before, reduced } = this.pricesOf(this.docOf(video), id ?? 0, p)
    const free = offer?.freeShipping === true || (!!p && host.shipsFree.has(id!))
    // The cards that say it (./renderCard): every card of a free campaign, the card of a product delivered for free.
    // Cards still loading count — they say it once they are there — so the label does not come and go as they load.
    const onCards = !!this.labelOf('freeShipping', video) && this.cardsOf(video).length > 0
    const badges = renderOfferBadges({
      percent: promo ? percentOff(promo.price, promo.before) : reduced ? percentOff(amount, before) : null,
      freeShipping: free && !onCards,
      gift: offer?.gift === true,
      giftProduct: this.giftOf(video, offer),
    })
    // Every surface drawn at once is of one brand (one below the other, the reel's own): one end for the clock.
    this.offerClock.end = offer?.endsAt ?? null
    const countdown = renderCountdown(this.offerClock.left, 'light')
    return badges === nothing && countdown === nothing ? nothing : html`<div class="offers">${badges}${countdown}</div>`
  }

  /**
   * The product the campaign's gift is, under the gift's label (design
   * «Player – variant gave med produkt», Angelo 2026-12-12): its photo, its
   * name, what it costs — struck — and «Gratis». Only when Commerce names the
   * product (`CampaignOffer.giftProductId`) and Vio has not turned it off for
   * the reel (`player.giftProduct`, the page's first reel's in the page's
   * player); otherwise the label alone, as before.
   *
   * The product is the reel's own when one of its videos sells it; else it is
   * asked for once, and the label stands alone until it arrives — and for
   * good when it does not.
   */
  private giftOf(video: ExperienceVideo, offer: CampaignOffer | null): OfferGiftProduct | null {
    const id = offer?.gift === true ? (offer.giftProductId ?? null) : null
    const doc = this.docOf(video)
    if (!id || !doc || !reelShowsGiftProduct(this.doc)) return null
    const key = `${doc.sponsorId}|${doc.campaignId}|${this.currency}|${id}`
    const host = this.hostOf(video)
    const p = host.products.get(id) ?? this.gifts.get(key)
    if (!p) {
      // The reel's own products first: they may bring it, and the cards come before the gift's photo.
      if (!host.productsReady) return null
      if (!this.gifts.has(key)) {
        this.gifts.set(key, null)
        // Asked for after this drawing, not in it.
        queueMicrotask(() => void this.askGift(doc, id, key))
      }
      return null
    }
    const name = (p.title ?? '').trim()
    if (!name) return null
    const amount = Number(p.price?.amount_incl_taxes ?? p.price?.amount)
    return {
      name,
      imageUrl: primaryImageUrl(p) ?? null,
      price: Number.isFinite(amount) && amount > 0 ? formatPrice(amount, p.price.currency_code) : null,
    }
  }

  /** Asks the brand's catalogue for the product a gift is — once for the page, whichever tag gets there first. */
  private async askGift(doc: Experience, id: number, key: string): Promise<void> {
    try {
      const ask = () =>
        Vio.commerceFor(doc.sponsorId, { campaignId: doc.campaignId }).channel.product.getByIds({ product_ids: [id], currency: this.currency, image_size: 'large' })
      const shared = this.quiet || doc.preview === true ? '' : this.reelKey(`gift|${key}`, null)
      let list: Product[]
      if (shared) {
        const asked = oncePerPage(shared, ask)
        // It did not load: the next tag to draw the label asks again.
        asked.catch(() => forgetOnPage(shared, asked))
        list = await asked
      } else list = await ask()
      const product = list.find((p) => Number(p.id) === id)
      if (!product) return
      this.gifts.set(key, product)
      if (this.isConnected) this.requestUpdate()
    } catch (err) {
      // The label says the gift without showing it.
      this.warn('the product of the campaign’s gift could not be loaded —', err)
    }
  }

  /** Whose video it is — the avatar, else the name's first letters — and what it is called. */
  private renderHead(doc: Experience, video: ExperienceVideo) {
    const shown = this.brandOf(doc, video)
    const brand = shown.name ?? ''
    const title = video.title || doc.title
    const logo = shown.logoUrl && !this.failedLogos.has(shown.logoUrl) ? shown.logoUrl : ''
    const failed = () => {
      this.failedLogos.add(logo)
      this.requestUpdate()
    }
    if (!brand && !logo && !title) return html`<span></span>`
    return html`
      <div class="head">
        ${logo
          ? html`<span class="logo ${shown.logoKind === 'avatar' ? 'avatar' : ''}"
              >${keyed(logo, html`<img src=${logo} alt=${brand || 'Merke'} @error=${failed} ${elementRef(photoIn)} />`)}</span
            >`
          : brand
            ? html`<span class="logo initials" aria-hidden="true">${brandInitials(brand)}</span>`
            : nothing}
        <div class="names">
          ${brand ? html`<span class="brand-name">${brand}</span>` : nothing}
          ${title ? html`<span class="title">${title}</span>` : nothing}
        </div>
      </div>
    `
  }

  /**
   * Where the bar is marked: the seconds the cues name, for the products that
   * have a card (Angelo, 2026-12-09: «faltan las marcas donde salen los
   * stamp»). Not the very start — the bar begins there — nor past the end of
   * the video.
   */
  private marksOf(video: ExperienceVideo, cards: ExperienceProduct[]): number[] {
    const shown = new Set(cards.map((ref) => ref.productId))
    const marks = video.cues.filter((cue) => shown.has(cue.productId) && cue.at > 0 && cue.at < this.duration).map((cue) => cue.at)
    return Array.from(new Set(marks))
  }

  /** The products of a video that have a card: all of them while the catalogue answers, then the ones it knows (a product that did not load has nothing to show or to open). */
  private cardsOf(video: ExperienceVideo): ExperienceProduct[] {
    // The tag that places the video is the one that asked for its products.
    const host = this.hostOf(video)
    return host.productsReady ? video.products.filter((ref) => host.products.has(ref.productId)) : video.products
  }

  private renderCarousel(video: ExperienceVideo, cards: ExperienceProduct[], on = true, offer: CampaignOffer | null = null) {
    const count = cards.length
    const heading = this.labelOf('products', video)
    const host = this.hostOf(video)
    return html`
      <div class="carousel">
        ${heading || count > 1
          ? html`<div class="carousel-head">
              <span class="label ${this.rowIsNew(on) ? 'new' : ''}">${heading}</span>
              ${count > 1
                ? html`<div class="arrows">
                    <span class="how-many">${count} produkter</span>
                    <button class="arrow" type="button" data-vio-cta="reel_products_prev" aria-label="Forrige produkt" @click=${(ev: Event) => this.scrollCards(ev, -1)}>
                      ${ICON.left}
                    </button>
                    <button class="arrow" type="button" data-vio-cta="reel_products_next" aria-label="Neste produkt" @click=${(ev: Event) => this.scrollCards(ev, 1)}>
                      ${ICON.right}
                    </button>
                  </div>`
                : nothing}
            </div>`
          : nothing}
        <div
          class="rail"
          role="group"
          aria-label="Produkter i videoen"
          aria-busy=${ifDefined(!host.productsReady && cards.some((ref) => !host.products.has(ref.productId)) ? 'true' : undefined)}
          @scroll=${this.onRailScroll}
          @touchstart=${this.onRailTouch}
          @touchend=${this.onRailRelease}
          @touchcancel=${this.onRailRelease}
          @wheel=${this.onRailWheel}
        >
          ${cards.map((ref) => this.renderCard(video, ref, on, offer))}
        </div>
        ${on && this.hint === 'row' ? this.renderHint('row') : nothing}
      </div>
    `
  }

  /** The video that has just come to rest in the feed has a row, and the one the strip came from had none: its heading is new too. */
  private rowIsNew(on: boolean): boolean {
    const from = on && this.landed ? this.videoAt(this.landedFrom) : undefined
    return !!from && this.cardsOf(from).length === 0
  }

  /**
   * The whole card opens the product: its image shown whole, the brand, the
   * name, the price — and «I videoen nå» on the one the video shows. A price
   * lowered has a ribbon across the card's corner; a delivery that is free —
   * by the product's rates, or by a code of the page's campaign (`offer`) —
   * its tag under the price.
   */
  private renderCard(video: ExperienceVideo, ref: ExperienceProduct, on = true, offer: CampaignOffer | null = null) {
    const host = this.hostOf(video)
    const p = host.products.get(ref.productId)
    const img = this.imageOf(ref, p)
    // One `<img>` per photo: a card never shows the product that was there before while its own downloads.
    const photo = img ? this.cardImageSrc(ref, p) : ''
    const current = on && this.cueProductId === ref.productId
    const hinted = on && this.hint === 'product' && this.hintCard === ref.productId
    const focal = ref.focal ? `object-position:${Math.round(ref.focal.x * 100)}% ${Math.round(ref.focal.y * 100)}%` : ''
    const doc = this.docOf(video)
    const brand = p?.brand?.trim() || (p && doc ? (this.brandOf(doc, video).name ?? '') : '')
    // The line above the name already says the brand: the name does not say it again, and what the product is fits.
    const name = titleWithoutBrand(p?.title, brand)
    // The brand's promotion in Vio, live now: its title is the tag and its price the price.
    // Else the price before, when the catalogue has one above today's.
    const { promo, amount, before, reduced } = this.pricesOf(doc, ref.productId, p)
    // The lowered price's word goes on the ribbon — how much lower is said over the video. A text too long for a
    // ribbon stays a tag under the price, whole.
    const saleLabel = reduced ? this.labelOf('sale', video) : ''
    const ribbon = saleRibbonText(saleLabel)
    const sale = ribbon || !saleLabel ? '' : saleTagText(saleLabel, amount, before)
    const label = this.labelOf('freeShipping', video)
    const free = !!p && !!label && (host.shipsFree.has(ref.productId) || offer?.freeShipping === true)
    const cue = this.labelOf('cue', video)
    // The catalogue has not answered for it yet: the card is its shape (./reel-skeleton.ts) — nothing to tap or to read.
    const loading = !p && !host.productsReady
    // A card drawn as its shape keeps the shape under its text when the product arrives: one goes as the other comes.
    if (loading) this.shaped.add(ref.productId)
    // So does one that stands where its slide's shape stood (`landed`).
    const shapes = loading || this.landed || this.shaped.has(ref.productId)
    return html`
      <button
        class="card ${current ? 'current' : ''} ${loading ? 'loading' : ''}"
        type="button"
        ?disabled=${loading}
        data-product=${ref.productId}
        data-vio-cta="reel_product"
        data-vio-cta-label=""
        aria-current=${ifDefined(current ? 'true' : undefined)}
        aria-hidden=${ifDefined(loading ? 'true' : undefined)}
        aria-label=${ifDefined(loading ? undefined : p ? `${brand} ${name}`.trim() : `Produkt ${ref.productId}`)}
        @pointerenter=${() => this.readyProductPage(video, ref)}
        @pointerdown=${() => this.readyProductPage(video, ref)}
        @click=${() => this.onCardTap(video, ref)}
      >
        <span class="img ${img || loading ? '' : 'none'}">${img ? keyed(photo, html`<img loading="lazy" src=${photo} alt="" style=${focal} ${elementRef(photoIn)} />`) : nothing}</span>
        ${ribbon ? html`<span class="ribbon"><b>${ribbon}</b></span>` : nothing}
        ${hinted ? this.renderHint('product') : nothing}
        <span class="txt">
          ${shapes ? reelCardShapes : nothing}
          ${brand ? html`<span class="b">${brand}</span>` : nothing}
          ${loading ? nothing : html`<span class="n"><span>${name}</span></span>`}
          ${!p
            ? nothing
            : promo
              ? html`<span class="prices">
                  <span class="p reduced"><span class="promo-vh">${DISCOUNT_TEXT.promotionPrice} </span>${formatPrice(promo.price, p.price.currency_code)}</span>
                  <span class="was"><span class="promo-vh">${DISCOUNT_TEXT.listPrice} </span>${formatPrice(promo.before, p.price.currency_code)}</span>
                </span>`
              : html`<span class="prices">
                  <span class="p ${reduced ? 'reduced' : ''}">${displayPrice(p)}</span>
                  ${reduced ? html`<span class="was">${formatPrice(before, p.price.currency_code)}</span>` : nothing}
                </span>`}
          ${promo || sale || free
            ? html`<span class="tags">
                ${promo
                  ? html`<span class="sale promo" data-promotion=${promo.promotion.id ?? ''} style=${badgeStyle(promo.promotion.badge)}
                      ><span class="promo-vh">${DISCOUNT_TEXT.promotionBadge} </span>${promo.promotion.title}</span
                    >`
                  : sale
                    ? html`<span class="sale">${sale}</span>`
                    : nothing}
                ${free ? html`<span class="free">${label}</span>` : nothing}
              </span>`
            : nothing}
          ${current && cue && !loading ? html`<span class="now"><i aria-hidden="true"></i>${cue}</span>` : nothing}
        </span>
      </button>
    `
  }
}
