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
 *     downloaded ahead. Vio can turn this off for an experience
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
import { Vio } from '../../core/client.js'
import { ReelTracker, type ReelEventFields, type ReelVideoEvent, type ReelVideoRef } from './reel-tracker.js'
import type { AnalyticsCommerce } from '../../core/analytics/analytics-manager.js'
import {
  activeProductAt,
  brandInitials,
  brandShown,
  productStartAt,
  saleTagText,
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
import { displayPrice, formatPrice, getGlobalCountryCode, primaryImageUrl, type Product } from '../../core/types.js'
import { imageSources, primaryImage } from '../../core/images.js'
import { SlotRegistration } from '../slot-registration.js'
import { resolveSponsorIdentity } from '../sponsor-identity.js'
import { badgeStyle, productPromotionView, promotionPriceStyles } from '../promotion-price.js'
import { DISCOUNT_TEXT } from '../discount-texts.js'
import { emitCta, trackCtaClicks, type CtaContextFn } from '../cta.js'
import type { CtaInput } from '../../core/analytics/cta.js'
import { msUntilAnyPromotionChange } from '../../core/promotions.js'
import { attachSource, HLS_JS_URL, isHlsUrl, loadHls, prefetchHlsStart, wantsHlsJs, type AttachedSource } from '../hls.js'
import { holdConnection, whenConnectionFree } from '../../core/connection.js'
import { campaignFreeShippingAppliesIn } from '../../core/campaign-free-shipping.js'
import { shippingPickedAtCheckout } from '../../core/shipping-at-checkout.js'
import { productShipsFree } from '../../core/ships-free.js'
import type { ProductShippingRate } from '../../core/api/commerce.js'
import { preconnect } from '../../core/preload.js'
import { ENVIRONMENT_URLS } from '../../core/environments.js'
import { ensureCommerceShell, openCommerceCart } from '../commerce-shell.js'
import { lockPageScroll, unlockPageScroll } from '../page-scroll-lock.js'
import { REEL_AXIS_LOCK_PX, REEL_SETTLE_MS, reelDragOffset, reelSettle } from '../reel-swipe.js'

/** A row of cards the reader moved is at rest when it has not scrolled for this long. */
const RAIL_REST_MS = 160
/** How long a row the reel itself moves may take to get there: what scrolls meanwhile is not the reader. */
const RAIL_GLIDE_MS = 900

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
  bag: html`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8h12l-1 12H7L6 8z" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></svg>`,
  expand: html`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V4h5" /><path d="M20 9V4h-5" /><path d="M4 15v5h5" /><path d="M20 15v5h-5" /></svg>`,
  close: html`<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12" /><path d="M18 6L6 18" /></svg>`,
  up: html`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6" /></svg>`,
  down: html`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>`,
  left: html`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>`,
  right: html`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>`,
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
    padding: 12px; padding-top: max(12px, env(safe-area-inset-top));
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
    font-family: var(--vio-font-serif, Georgia, 'Times New Roman', serif); font-size: 15px; line-height: 1.25; color: #fff;
  }
  .controls { display: flex; gap: 4px; flex: 0 0 auto; }
  .ctrl {
    position: relative; pointer-events: auto; display: inline-flex; align-items: center; justify-content: center;
    width: 40px; height: 40px; border-radius: 50%; border: 0; padding: 0; margin: 0; cursor: pointer;
    background: rgba(20,20,20,.55); color: #fff; -webkit-backdrop-filter: blur(4px); backdrop-filter: blur(4px);
    transition: background-color .15s;
  }
  .ctrl:hover { background: rgba(20,20,20,.75); }
  .ctrl:focus-visible, .arrow:focus-visible, .retry:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
  .ctrl:disabled { opacity: .3; cursor: default; }
  .ctrl .count {
    position: absolute; top: -2px; right: -2px; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 999px;
    background: #fff; color: #1a1a1a; font-size: 10px; line-height: 18px; font-weight: 700; text-align: center;
  }
  .nav { position: absolute; right: 8px; top: 50%; transform: translateY(-50%); z-index: 5; display: flex; flex-direction: column; align-items: center; gap: 6px; }
  .pos { font-size: 10px; font-variant-numeric: tabular-nums; font-weight: 600; letter-spacing: .05em; text-shadow: 0 1px 4px rgba(0,0,0,.6); }

  /* Bottom: the cards over a blurred band, and the bar to move through the video. */
  .bottom { position: absolute; left: 0; right: 0; bottom: 0; z-index: 4; }
  .bottom.bare { padding-top: 24px; background: linear-gradient(to top, rgba(0,0,0,.55), transparent); }
  .carousel { position: relative; padding: 12px 0; }
  .carousel-head { display: flex; height: 36px; align-items: center; justify-content: space-between; padding: 0 16px; margin-bottom: 8px; }
  .label, .how-many { font-size: 9px; letter-spacing: .18em; text-transform: uppercase; }
  .label { font-weight: 600; color: rgba(255,255,255,.85); }
  .how-many { color: rgba(255,255,255,.7); }
  .arrows { display: flex; align-items: center; gap: 4px; }
  .arrow { display: inline-flex; border: 0; padding: 8px; margin: 0; background: transparent; color: #fff; cursor: pointer; }
  .rail {
    position: relative; display: flex; gap: 10px; overflow-x: auto; padding: 0 16px; scroll-padding: 0 16px;
    scroll-snap-type: x mandatory; scrollbar-width: none; overscroll-behavior-x: contain; touch-action: pan-x pan-y;
  }
  .rail::-webkit-scrollbar { display: none; }
  .card {
    position: relative; flex: 0 0 auto; width: var(--vio-reel-card-width, 78%); max-width: 300px; height: 132px;
    display: flex; padding: 0 0 0 8px; margin: 0; border: 0; cursor: pointer; text-align: left; scroll-snap-align: start;
    background: var(--vio-color-surface, #fff); color: var(--vio-color-text, #1a1a1a); border-radius: var(--_card-radius);
  }
  .card:focus-visible { outline: 2px solid var(--vio-color-text, #1a1a1a); outline-offset: -2px; }
  /* An overlay, so the cards keep their size as the mark moves from one to the next. */
  .card.current::after { content: ''; position: absolute; inset: 0; pointer-events: none; border: 2px solid var(--_mark); border-radius: inherit; opacity: .85; }
  .card .img { flex: 0 0 auto; align-self: center; width: 96px; height: 96px; overflow: hidden; background: var(--vio-color-surface, #fff); }
  .card .img img { display: block; width: 100%; height: 100%; object-fit: contain; }
  .card .img.none { background: var(--vio-color-surface-muted, #f2f2f2); }
  .card .txt { min-width: 0; flex: 1; display: flex; flex-direction: column; padding: 8px; }
  .card .b {
    overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
    font-size: 9px; letter-spacing: .15em; text-transform: uppercase; font-weight: 600; color: var(--vio-color-text-secondary, #737373);
  }
  .card .n { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: 12px; line-height: 1.375; }
  .card .prices { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; min-width: 0; margin-top: 2px; }
  .card .p { font-family: var(--vio-font-serif, Georgia, 'Times New Roman', serif); font-weight: 600; font-size: 16px; }
  .card .p.reduced { color: var(--_mark); }
  .card .was { font-size: 11px; text-decoration: line-through; color: var(--vio-color-text-secondary, #737373); }
  .card .tags { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-top: 4px; }
  .card .sale, .card .free { padding: 4px 8px; font-size: 10px; letter-spacing: .05em; text-transform: uppercase; font-weight: 600; white-space: nowrap; }
  .card .sale { background: var(--_mark); color: #fff; }
  /* The brand's promotion: its title, in the brand's badge colours when it has them. */
  .card .sale.promo { max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
  /* A free delivery: the soft green of «Gratis frakt» on the product page, at the far end of the row. */
  .card .free { margin-left: auto; background: var(--vio-discount-bg, #edf4ea); color: var(--vio-discount-color, #29462c); }
  .card .now { margin-top: auto; align-self: flex-end; padding-top: 4px; display: inline-flex; align-items: center; gap: 6px; font-size: 9px; letter-spacing: .15em; text-transform: uppercase; font-weight: 600; }
  .card .now i { width: 6px; height: 6px; border-radius: 50%; background: var(--_mark); }
  /* The products are on their way: the card keeps its place. */
  .card.loading { --_ph: var(--vio-color-surface-muted, #f2f2f2); }
  .card.loading .n {
    height: 34px;
    background: linear-gradient(var(--_ph), var(--_ph)) 0 4px / 78% 10px no-repeat, linear-gradient(var(--_ph), var(--_ph)) 0 22px / 48% 10px no-repeat;
  }
  .seek {
    display: flex; align-items: center; gap: 8px; padding: 0 16px; padding-bottom: max(8px, env(safe-area-inset-bottom));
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

  .skeleton { height: 100%; background: linear-gradient(90deg, #1a1a1a 25%, #262626 37%, #1a1a1a 63%); background-size: 400% 100%; }
  @keyframes vio-reel-shimmer { 0% { background-position: 100% 0; } 100% { background-position: 0 0; } }
  @keyframes vio-reel-spin { to { transform: rotate(360deg); } }
  @keyframes vio-reel-mark { 0%, 100% { opacity: .35; } 50% { opacity: 1; } }
  @keyframes vio-reel-dot { 0%, 100% { box-shadow: 0 0 0 0 transparent; } 50% { box-shadow: 0 0 0 4px color-mix(in srgb, var(--_mark) 24%, transparent); } }
  @media (prefers-reduced-motion: no-preference) {
    .skeleton { animation: vio-reel-shimmer 1.4s ease infinite; }
    .wait i { animation: vio-reel-spin 2s linear infinite; }
    .card.current::after { animation: vio-reel-mark 2.4s ease-in-out infinite; }
    .card .now i { animation: vio-reel-dot 2.4s ease-in-out infinite; }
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
  /** On the card of a product whose price is lowered. `{percent}` becomes the discount. */
  @property({ type: String, attribute: 'sale-label' }) saleLabel = 'Salg'
  /**
   * On the card of a product that has a free delivery for the page's country.
   * Empty: no card says it, and the reel does not ask for the products'
   * shipping rates.
   */
  @property({ type: String, attribute: 'free-shipping-label' }) freeShippingLabel = 'Fri frakt'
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
  @state() private products = new Map<number, Product>()
  /** The products' answer is in (whatever it brought); until then the cards are placeholders. */
  @state() private productsReady = false
  /** The products delivered for free here: their cards say so (`free-shipping-label`). */
  @state() private shipsFree: ReadonlySet<number> = new Set()
  @state() private status: Status = 'idle'
  @state() private active = 0
  @state() private muted = true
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
  private untrackTaps: (() => void) | null = null

  /** The reel's view: in the element's shadow root, or on `document.body` while the reel covers the screen. */
  private stage: HTMLDivElement | null = null
  /** The video elements that have a source, by position — and which element it was put in. */
  private attached = new Map<number, Attachment>()
  private observer: IntersectionObserver | null = null
  private unobserveImpression: (() => void) | null = null
  private listTracked = new Set<string>()
  /** The video events of the experience on screen (null before it is ready). */
  private tracker: ReelTracker | null = null
  /** The next `play` of the active video comes from the reel (autoplay), not from a tap. */
  private autoplayIntent = false
  /** The reader paused: nothing starts the video again but them, or another video. */
  private userPaused = false
  /** The reader pressed play: the video plays where the reel alone would not have started it. */
  private userPlayed = false
  /** The browser refused to start the video by itself: the reel does not insist. */
  private autoplayBlocked = false
  /** How many times in a row the browser cut a video's start short (see `tryPlay`). */
  private cutShort = new WeakMap<HTMLVideoElement, number>()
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
      this.tracker?.flush()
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

  static override styles = [promotionPriceStyles, reelStyles]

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
    void this.load()
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.untrackTaps?.()
    this.untrackTaps = null
    this.loadToken++
    this.teardownPlayback()
    this.freeConnection()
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
    this.slotRegistration.clear()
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

  /** In the feed a video that ends hands over to the next one; anywhere else it repeats. */
  private get advances(): boolean {
    return this.expanded && (this.doc?.videos.length ?? 0) > 1
  }

  override willUpdate(changed: Map<string, unknown>): void {
    // Full screen is off for this experience: the reel stays in the article, whoever asked for it.
    if (this.expanded && !this.fullscreenAllowed) this.expanded = false
    // Open once — by itself, by the reader or by the page: from then on only the button opens it.
    if (changed.has('expanded') && this.expanded) {
      this.openedOnce = true
      this.stopSelfOpen()
    }
  }

  override updated(changed: Map<string, unknown>): void {
    if (!this.preview) this.slotRegistration.sync(this.slotAttributes())
    // A new experience (id or object) after the first load: load again. The
    // first render also reports these as changed; `loadedFor` tells them apart.
    if ((changed.has('experienceId') || changed.has('experience')) && this.loadKey() !== this.loadedFor) void this.load()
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
    if (changed.has('freeShippingLabel')) this.askShipping()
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
    if (!replacement) {
      this.touched = false
      this.newer.clear()
      this.gone.clear()
    }
    // The impression not sent yet is of what is on screen when it is sent, not of what this load replaces.
    this.unobserveImpression?.()
    this.unobserveImpression = null
    this.teardownPlayback()
    this.tracker = null
    this.doc = null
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
    this.watchPromotions()
    this.askShipping()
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
    const cached = readCachedExperience(key)
    const refresh = async (): Promise<Experience | null> => {
      // With a revision in hand the question is «is there another one?»: the service answers it, not the browser's cache.
      const res = await Vio.api.experience(id, { ifNoneMatch: cached?.etag ?? null, revalidate: !!cached })
      if (res.status === 304) return cached?.experience ?? null
      const fresh = parseExperience(res.body)
      if (fresh && fresh.revision !== null) writeCachedExperience(key, { etag: res.etag, experience: fresh, savedAt: Date.now() })
      return fresh
    }
    if (cached) {
      // Show the known revision now; learn about a new one meanwhile.
      void refresh().then(
        (fresh) => {
          if (fresh && fresh.revision !== cached.experience.revision) this.offerNewer(fresh, token)
        },
        (err) => {
          // Gone is not the network failing: the next visit must not show it either.
          if ((err as { status?: unknown } | null)?.status !== 404) return
          removeCachedExperience(key)
          this.offerGone(id, token)
        },
      )
      return cached.experience
    }
    try {
      return await refresh()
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
    this.tracker = null
    this.doc = null
    this.rest('error')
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

  /** The reel has been within a screen of the reader: what only its cards need is worth asking for. */
  private nearSeen = false
  /** The load whose cards already asked for their shipping rates. */
  private shippingAskedFor = 0

  /**
   * «Fri frakt» on the cards: which products of the experience have a free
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
      const rates = await catalogue.getShippingRatesByIds([...products.keys()], { currency: this.currency })
      if (token !== this.loadToken) return
      const campaign = Vio.campaignFreeShipping(experience.sponsorId, ctx)
      const here = campaign && campaignFreeShippingAppliesIn(campaign, getGlobalCountryCode()) ? campaign : null
      const free = new Set<number>()
      for (const [id, p] of products) {
        if (productShipsFree(rates.get(id), { currency: p.price?.currency_code ?? this.currency, campaign: here })) free.add(id)
      }
      this.shipsFree = free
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
   * The videos of a reel are a ring: after the last comes the first, and
   * before the first the last — by the finger, the arrows, the keys, or a
   * video that ends (Angelo, 2026-12-09: «después del 10 que vuelva a
   * empezar, aunque siga escroleando»).
   */
  private ringIndex(index: number, count = this.doc?.videos.length ?? 0): number {
    return count > 0 ? ((index % count) + count) % count : 0
  }

  /**
   * Where video `i` is drawn for the one on screen: 0 on it, 1 a screen below
   * (the next), -1 a screen above (the previous). With two videos the other
   * one is both: it is drawn below, and `placeNeighbour` moves it above for a
   * gesture that goes back.
   */
  private ringOffset(i: number, count: number): -1 | 0 | 1 {
    if (i === this.active) return 0
    return i === this.ringIndex(this.active + 1, count) ? 1 : -1
  }

  /**
   * The positions drawn for `doc` with `active` on screen. Always in the
   * order of the reel, wherever each is drawn: a video that stays is never
   * moved in the document (a moved video element can lose its playback).
   */
  private mountedIndexes(doc: Experience): number[] {
    const count = doc.videos.length
    if (this.stacked) return doc.videos.map((_video, i) => i)
    if (!(this.expanded && count > 1)) return [Math.max(0, Math.min(count - 1, this.active))]
    const drawn = new Set([this.ringIndex(this.active - 1, count), this.active, this.ringIndex(this.active + 1, count)])
    return Array.from(drawn).sort((a, b) => a - b)
  }

  /**
   * With two videos the other one is the next and the previous: before the
   * strip moves it is put on the side the gesture goes to. By hand, like the
   * strip itself — a render in the middle of a gesture would touch the video
   * that is playing.
   */
  private placeNeighbour(direction: 1 | -1): void {
    const count = this.doc?.videos.length ?? 0
    if (count !== 2) return
    const other = this.videoEl(this.ringIndex(this.active + 1, count))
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
  private heldStart: { video: ReelVideoRef; fields: ReelEventFields } | null = null

  /** The reader can see the reel: it covers the screen, or it is on the page's screen. */
  private get shown(): boolean {
    return this.expanded || this.visible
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
    if (typeof IntersectionObserver !== 'undefined') {
      if (this.stacked) this.observeStack()
      else {
        this.observer = new IntersectionObserver(
          (entries) => {
            for (const e of entries) {
              this.visible = e.isIntersecting && e.intersectionRatio >= ACTIVE_RATIO
              if (!this.observerSpoke && !this.visible) this.seenFromStart = false
              this.observerSpoke = true
              if (this.shown) void this.activate(this.active)
              else this.pauseAll()
              this.watchForSelfOpen()
            }
          },
          { threshold: [0, ACTIVE_RATIO] },
        )
        this.observer.observe(this)
      }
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
    try {
      return !Array.from(document.querySelectorAll(`[${REEL_STAGE_ATTR}][data-expanded]`)).some((stage) => stage !== this.stage)
    } catch {
      return true
    }
  }

  /** `player.opens` is `load`: the reel takes the screen as soon as it has what to show, wherever it sits in the article. */
  private openOnLoad(): void {
    if (this.status !== 'ready' || !this.isConnected || this.doc?.player.opens !== 'load' || !this.opensByItself) return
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
      this.openingByItself = true
      this.expanded = true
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
        if (this.visible) void this.activate(best)
        else this.pauseAll()
      },
      { threshold: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1] },
    )
    for (const block of Array.from(this.renderRoot.querySelectorAll<HTMLElement>('.surface[data-index]'))) this.observer.observe(block)
  }

  private teardownPlayback(): void {
    this.stopPromotions()
    this.releaseHeldStart()
    this.tracker?.flush()
    this.observer?.disconnect()
    this.observer = null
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
    for (const [, a] of this.attached) void Promise.resolve(a.source).then((s) => s.detach()).catch(() => undefined)
    this.attached.clear()
  }

  private pauseAll(): void {
    // Unconditional: pausing a paused video is free, and `paused` lies in some environments.
    for (const v of this.videoEls().values()) v.pause?.()
    this.playing = false
    this.waiting = false
    this.clearLoadTimer()
    // The reel left the screen: what the active video played is reported now.
    this.tracker?.flush()
  }

  /** Make `index` THE video: draw it (and its neighbours in the feed), wire it, play it, pause the rest, unload what is gone. */
  private async activate(index: number): Promise<void> {
    const doc = this.doc
    if (!doc || !doc.videos[index]) return
    this.activatedOnce = true
    this.nearSeen = true
    this.askShipping()
    const changed = this.active !== index
    if (changed) {
      const previous = this.videoRef(this.active)
      if (previous) this.tracker?.pause(previous)
      // A row the reader had just moved belonged to the video that leaves: it asks nothing of the next one.
      this.forgetRail()
      this.active = index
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
    this.cueProductId = activeProductAt(doc.videos[index]!, changed ? 0 : this.time)
    await this.updateComplete
    if (this.active !== index || this.doc !== doc) return
    // The new video is drawn where the last one was: the strip is back at rest in the same frame.
    if (changed) this.setTrack(0)
    this.pruneAttached()
    // One below the other every video stays drawn: the ones more than a block away let their stream go.
    if (this.stacked) for (const i of Array.from(this.attached.keys())) if (Math.abs(i - index) > 1) this.detach(i)
    const video = this.videoEl(index)
    if (!video) return
    for (const [i, v] of this.videoEls()) {
      if (i === index) continue
      v.muted = true
      if (!v.paused) v.pause()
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
    // Only the next neighbour is downloaded ahead (ADR-0042 point 3), and only where the reader
    // goes on to it: in the feed, and one below the other, where it is the next block down.
    if (this.stacked) void this.ensureAttached(index + 1)?.catch(() => undefined)
    else if (this.expanded && doc.videos.length > 1) void this.ensureAttached(this.ringIndex(index + 1, doc.videos.length))?.catch(() => undefined)
    if (changed) this.scrollCardIntoView(this.cueProductId, false)
    this.syncPlayback()
    if (this.shown) this.trackVideoList(index)
  }

  private ensureAttached(index: number): Promise<AttachedSource> | undefined {
    const video = this.videoEl(index)
    const existing = this.attached.get(index)
    if (existing && existing.el === video) return Promise.resolve(existing.source)
    if (existing) this.detach(index)
    const src = this.doc?.videos[index]?.media.playbackUrl
    if (!video || !src) return undefined
    const pending = attachSource(video, src)
    const entry: Attachment = { el: video, source: pending }
    this.attached.set(index, entry)
    pending
      .then((s) => {
        if (this.attached.get(index) === entry) entry.source = s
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
    void Promise.resolve(a.source).then((s) => s.detach()).catch(() => undefined)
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
    else if (!this.duration) this.duration = Number(this.doc?.videos[index]?.media.durationSeconds) || 0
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

  /** A tap on a video: the one on screen pauses or plays; another one of the stack becomes THE video — the reader chose it. */
  private tapVideo(index: number): void {
    if (index === this.active) {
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
    this.go(1)
  }

  private toggleMute(): void {
    this.muted = !this.muted
    const video = this.videoEl(this.active)
    if (video) video.muted = this.muted
    const current = this.videoRef(this.active)
    if (!this.muted && current) this.tracker?.unmute(current)
  }

  /** The id and position of the video at `index`, or null. */
  private videoRef(index: number): ReelVideoRef | null {
    const video = this.doc?.videos[index]
    return video ? { id: video.id, index } : null
  }

  private onPlay(index: number, ev: Event): void {
    // A neighbour never plays: one video, one sound.
    if (index !== this.active) {
      ;(ev.currentTarget as HTMLVideoElement | null)?.pause?.()
      return
    }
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
    const video = ev.currentTarget as HTMLVideoElement | null
    this.markReady(index, video)
    if (this.framesShown.has(index)) return
    this.framesShown.add(index)
    const held = this.heldStart
    if (!held || held.video.index !== index) return
    const wanted = this.wantedAt.get(index)
    const height = Number(video?.videoHeight) || 0
    this.releaseHeldStart({
      ...(wanted !== undefined ? { startupMs: Math.max(0, Math.round(nowMs() - wanted)) } : {}),
      ...(height > 0 ? { height } : {}),
    })
  }

  private onLoaded(index: number, ev: Event): void {
    this.freeConnection()
    this.markReady(index, ev.currentTarget as HTMLVideoElement | null)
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
    if (index !== this.active || !this.doc) return
    const video = ev.currentTarget as HTMLVideoElement
    const d = video.duration
    if (Number.isFinite(d) && d > 0 && d !== this.duration) this.duration = d
    if (!this.scrubbing) this.time = video.currentTime
    const ref = this.videoRef(index)
    if (ref) this.tracker?.time(ref, video.currentTime, d)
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
    const video = this.doc?.videos[index]
    if (!video) return
    const cue = activeProductAt(video, seconds)
    if (cue === this.cueProductId) return
    this.cueProductId = cue
    this.scrollCardIntoView(cue)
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
    rail.scrollTo({ left: Math.max(0, card.offsetLeft - 16), behavior: gliding ? 'smooth' : 'auto' })
  }

  /** The arrows over a row of cards move that row (one below the other, every video has its own). */
  private scrollCards(ev: Event, direction: 1 | -1): void {
    const rail = (ev.currentTarget as HTMLElement | null)?.closest?.('.carousel')?.querySelector<HTMLElement>('.rail')
    const card = rail?.querySelector<HTMLElement>('.card')
    if (!rail || !card || typeof rail.scrollBy !== 'function') return
    // An arrow is the reader moving the row.
    this.railOursUntil = 0
    rail.scrollBy({ left: direction * (card.getBoundingClientRect().width + 10), behavior: this.reducedMotion() ? 'auto' : 'smooth' })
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

  private readonly onRailTouch = {
    handleEvent: (): void => {
      this.railHeld = true
      this.railOursUntil = 0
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
    },
    passive: true,
  }

  private readonly onRailScroll = {
    handleEvent: (ev: Event): void => {
      const rail = ev.currentTarget as HTMLElement | null
      if (!rail || nowMs() < this.railOursUntil) return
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
    const start = rail.scrollLeft + 16
    return cards.reduce((best, card) => (Math.abs(card.offsetLeft - start) < Math.abs(best.offsetLeft - start) ? card : best))
  }

  private railCameToRest(rail: HTMLElement): void {
    const doc = this.doc
    const index = Number(rail.closest<HTMLElement>('.surface')?.dataset.index)
    // One below the other, only the video that is playing answers to its row — and not one that is
    // on its way out, or whose bar the reader has in hand.
    if (!doc || index !== this.active || !rail.isConnected || this.scrubbing || this.settling) return
    const video = doc.videos[index]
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
  private settleTimer: ReturnType<typeof setTimeout> | null = null

  /** The finger moves the videos only in the feed: in the article a vertical gesture is the page's scroll. */
  private canSwipe(): boolean {
    return this.expanded && (this.doc?.videos.length ?? 0) > 1
  }

  /** The strip the videos are drawn on is moved by hand, not by a render: a render in the middle of a gesture would touch the video that is playing. */
  private setTrack(offset: number, ms = 0): void {
    const el = this.activeSurface()?.querySelector<HTMLElement>('.track')
    if (!el) return
    el.style.transition = ms ? `transform ${ms}ms cubic-bezier(.2,.8,.2,1)` : 'none'
    el.style.transform = offset ? `translate3d(0,${offset}px,0)` : ''
  }

  private surfaceHeight(): number {
    const h = this.activeSurface()?.getBoundingClientRect().height
    return h || (typeof window !== 'undefined' ? window.innerHeight : 0) || 800
  }

  private readonly onPointerDown = (e: PointerEvent): void => {
    this.suppressClick = false
    const target = e.target as HTMLElement | null
    if (!this.canSwipe() || this.settling || e.button > 0 || e.isPrimary === false || target?.closest?.('[data-no-swipe],input,textarea')) {
      this.drag = null
      return
    }
    this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, axis: null, dy: 0, lastY: e.clientY, lastT: nowMs(), v: 0, h: this.surfaceHeight() }
  }

  private readonly onPointerMove = (e: PointerEvent): void => {
    const d = this.drag
    const count = this.doc?.videos.length ?? 0
    if (!d || e.pointerId !== d.id) return
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    if (!d.axis) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < REEL_AXIS_LOCK_PX) return
      d.axis = Math.abs(dy) > Math.abs(dx) ? 'y' : 'x'
      if (d.axis === 'x') return
      this.suppressClick = true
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
    if (dy) this.placeNeighbour(dy > 0 ? -1 : 1)
    this.setTrack(reelDragOffset(dy, d.h, count > 1, count > 1))
  }

  private readonly onPointerUp = (): void => this.endDrag(false)
  private readonly onPointerCancel = (): void => this.endDrag(true)

  private endDrag(cancelled: boolean): void {
    const d = this.drag
    this.drag = null
    const count = this.doc?.videos.length ?? 0
    if (!d || d.axis !== 'y') return
    const reduced = this.reducedMotion()
    // A finger that stopped before letting go is not a flick, however fast it came.
    const speed = nowMs() - d.lastT > 80 ? 0 : d.v
    const result = cancelled ? 'cancel' : reelSettle(d.dy, speed, d.h, count > 1, count > 1)
    if (result === 'cancel') {
      this.setTrack(0, reduced ? 0 : REEL_SETTLE_MS * 0.8)
      return
    }
    const target = this.ringIndex(this.active + (result === 'next' ? 1 : -1), count)
    this.reportTap(result === 'next' ? 'reel_swipe_next' : 'reel_swipe_prev')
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
  private go(delta: 1 | -1): void {
    const count = this.doc?.videos.length ?? 0
    if (this.settling || count < 2) return
    const target = this.ringIndex(this.active + delta, count)
    if (!this.expanded || this.reducedMotion()) {
      void this.activate(target)
      return
    }
    this.placeNeighbour(delta)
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
    return !this.settling && (this.doc?.videos.length ?? 0) > 1
  }

  // ── What the reader taps (README «Button tracking») ───────────────────────

  /**
   * What every tap in the reel says besides its button: the reel and the
   * revision the reader got, the video the button is in (the one on screen;
   * one below the other, its own), the product of a card, and who gets the
   * credit. Nothing in a preview.
   */
  private readonly tapContext: CtaContextFn = (_cta, button) => {
    const doc = this.doc
    if (!doc || this.quiet) return null
    const at = Number((button?.closest?.('.surface') as HTMLElement | null)?.dataset.index)
    const index = Number.isInteger(at) && doc.videos[at] ? at : this.active
    const productId = Number((button?.closest?.('[data-product]') as HTMLElement | null)?.dataset.product)
    let campaignId: unknown
    try {
      campaignId = (this.attribution(doc) as { campaignId?: unknown }).campaignId
    } catch {
      /* the experience's own */
    }
    return {
      sponsorId: doc.sponsorId,
      campaignId: typeof campaignId === 'number' ? campaignId : doc.campaignId,
      ...(this.effectiveSlot ? { slot: this.effectiveSlot } : {}),
      componentTemplateId: REEL_TEMPLATE_ID,
      ...(this.vioContentId ? { contentId: this.vioContentId } : {}),
      ...(this.vioContentTitle ? { contentTitle: this.vioContentTitle } : {}),
      experienceId: doc.id,
      experienceRevision: doc.revision,
      videoId: doc.videos[index]?.id,
      videoIndex: index,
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
    const video = this.videoEl(this.active)
    if (video && !video.paused) {
      this.userPaused = true
      video.pause()
      this.playing = false
    }
    openCommerceCart(this.themeTokens())
  }

  /** Same event a `<vio-product>` emits: `<vio-product-detail>` opens — over the reel, also when it covers the screen — and the analytics listener records `select_item`. The video keeps playing. */
  private openProduct(video: ExperienceVideo, ref: ExperienceProduct): void {
    const doc = this.doc
    const product = this.products.get(ref.productId)
    if (!doc) return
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
  private readyProductPage(ref: ExperienceProduct): void {
    if (this.readied.has(ref.productId)) return
    this.readied.add(ref.productId)
    const photo = imageSources(primaryImage(this.products.get(ref.productId)), 'detail')?.src
    if (photo && typeof Image === 'function') new Image().src = photo
    const sponsorId = this.doc?.sponsorId
    if (sponsorId) void Vio.checkout.getAvailablePaymentMethods(sponsorId).catch(() => undefined)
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
      // One below the other, the reel is taller than the screen: it has been seen when its first video has.
      const seen = this.stacked ? (this.renderRoot.querySelector<HTMLElement>('.surface') ?? this) : this
      this.unobserveImpression = Vio.analytics.observeImpression(seen, { ...this.attribution(doc), ...this.experienceContext(doc) }, {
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
    if (this.status === 'loading' || !this.doc) return html`<div class="surface" aria-busy="true"><div class="skeleton"></div></div>`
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
    return this.renderSurface(doc, Math.max(0, Math.min(doc.videos.length - 1, this.active)))
  }

  /**
   * One video with everything around it: whose it is, the controls, its
   * products, the bar. `index` is THE video — except one below the other,
   * where every video has its own block and the reel's state (playing,
   * waiting, the second it is at, the product it names) belongs to `active`:
   * the others rest on their poster with a play mark until the reader gets to
   * them, or taps them.
   */
  private renderSurface(doc: Experience, index: number) {
    const stacked = this.stacked
    const video = doc.videos[index]!
    const on = !stacked || index === this.active
    const many = doc.videos.length > 1 && !stacked
    const label = video.title || doc.title || 'Video'
    const playing = on && this.playing
    const failed = on && this.media === 'error'
    const waiting = on && this.media === 'loading' && this.waiting
    const cards = this.cardsOf(video)
    return html`
      <div
        class="surface ${many ? 'many' : ''}"
        part="reel"
        role="region"
        tabindex="-1"
        aria-label=${stacked ? label : doc.title || label}
        data-index=${index}
        data-status=${on ? this.media : 'idle'}
        data-playing=${playing ? 'true' : 'false'}
        @pointerdown=${this.onPointerDown}
        @pointermove=${this.onPointerMove}
        @pointerup=${this.onPointerUp}
        @pointercancel=${this.onPointerCancel}
        @keydown=${this.onKeyDown}
      >
        <div class="track">
          ${stacked
            ? this.renderMedia(video, index, label, true)
            : repeat(
                this.mountedIndexes(doc),
                (i) => doc.videos[i]!.id,
                (i) => this.renderMedia(doc.videos[i]!, i, label),
              )}
          ${!failed
            ? html`<button
                class="tap"
                type="button"
                data-vio-cta=${playing ? 'reel_pause' : 'reel_play'}
                aria-label=${playing ? 'Pause video' : 'Spill av video'}
                @click=${() => this.tapVideo(index)}
              ></button>`
            : html`<div class="failed" role="alert" data-no-swipe>
                ${video.media.posterUrl ? html`<img src=${video.media.posterUrl} alt="" />` : nothing}
                ${ICON.alert}
                <p>Videoen kunne ikke lastes.</p>
                <button class="retry" type="button" data-vio-cta="reel_retry" @click=${() => this.retry()}>${ICON.retry} Prøv igjen</button>
              </div>`}
          ${waiting ? html`<div class="wait" role="status" aria-label="Laster video"><i></i></div>` : nothing}
          ${!failed && !playing && !waiting ? html`<div class="play-hint" aria-hidden="true"><span>${ICON.play}</span></div>` : nothing}
          <div class="shade-top" aria-hidden="true"></div>
          <div class="blur-top" aria-hidden="true"></div>
          <div class="top">
            ${this.renderHead(doc, video)}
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
          ${many
            ? html`<div class="nav" data-no-swipe>
                <button class="ctrl prev" type="button" data-vio-cta="reel_prev" @click=${() => this.go(-1)} aria-label="Forrige video">${ICON.up}</button>
                <span class="pos" aria-live="polite"><span class="sr">Video </span>${index + 1}/${doc.videos.length}</span>
                <button class="ctrl next" type="button" data-vio-cta="reel_next" @click=${() => this.go(1)} aria-label="Neste video">${ICON.down}</button>
              </div>`
            : nothing}
          <div class="bottom ${cards.length ? '' : 'bare'}">
            ${cards.length ? html`<div class="blur-bottom" aria-hidden="true"></div>${this.renderCarousel(video, cards, on)}` : nothing}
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
              : nothing}
          </div>
        </div>
      </div>
    `
  }

  /**
   * One video of the strip: the one on screen at rest, its neighbours a screen
   * above and below it. `alone`: one below the other, each video fills its own
   * block. In the feed it does not repeat: its end hands over (`onEnded`).
   */
  private renderMedia(video: ExperienceVideo, i: number, label: string, alone = false) {
    const isActive = i === this.active
    const at = alone ? 0 : this.ringOffset(i, this.doc?.videos.length ?? 0)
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
  private labelOf(key: keyof ExperienceLabels): string {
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
          ? html`<span class="logo ${shown.logoKind === 'avatar' ? 'avatar' : ''}"><img src=${logo} alt=${brand || 'Merke'} @error=${failed} /></span>`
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
    return this.productsReady ? video.products.filter((ref) => this.products.has(ref.productId)) : video.products
  }

  private renderCarousel(video: ExperienceVideo, cards: ExperienceProduct[], on = true) {
    const count = cards.length
    const heading = this.labelOf('products')
    return html`
      <div class="carousel" data-no-swipe>
        ${heading || count > 1
          ? html`<div class="carousel-head">
              <span class="label">${heading}</span>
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
          @scroll=${this.onRailScroll}
          @touchstart=${this.onRailTouch}
          @touchend=${this.onRailRelease}
          @touchcancel=${this.onRailRelease}
          @wheel=${this.onRailWheel}
        >
          ${cards.map((ref) => this.renderCard(video, ref, on))}
        </div>
      </div>
    `
  }

  /** The whole card opens the product: its image shown whole, the brand, the name, the price — and «I videoen nå» on the one the video shows. */
  private renderCard(video: ExperienceVideo, ref: ExperienceProduct, on = true) {
    const p = this.products.get(ref.productId)
    const img = this.imageOf(ref, p)
    const current = on && this.cueProductId === ref.productId
    const focal = ref.focal ? `object-position:${Math.round(ref.focal.x * 100)}% ${Math.round(ref.focal.y * 100)}%` : ''
    const doc = this.doc
    const brand = p?.brand?.trim() || (p && doc ? (this.brandOf(doc, video).name ?? '') : '')
    // The brand's promotion in Vio, live now: its title is the tag and its price the price.
    const promo = doc ? this.promotionOf(doc, ref.productId, p) : null
    // Else the price before, when the catalogue has one above today's.
    const amount = Number(p?.price?.amount_incl_taxes ?? p?.price?.amount)
    const before = Number(p?.price?.compare_at_incl_taxes ?? p?.price?.compare_at)
    const reduced = !promo && !!p && Number.isFinite(amount) && Number.isFinite(before) && before > amount
    const sale = reduced ? saleTagText(this.labelOf('sale'), amount, before) : ''
    const label = this.labelOf('freeShipping')
    const free = !!p && !!label && this.shipsFree.has(ref.productId)
    const cue = this.labelOf('cue')
    return html`
      <button
        class="card ${current ? 'current' : ''} ${!p && !this.productsReady ? 'loading' : ''}"
        type="button"
        data-product=${ref.productId}
        data-vio-cta="reel_product"
        data-vio-cta-label=""
        aria-current=${ifDefined(current ? 'true' : undefined)}
        aria-label=${p ? `${brand} ${p.title ?? ''}`.trim() : `Produkt ${ref.productId}`}
        @pointerenter=${() => this.readyProductPage(ref)}
        @pointerdown=${() => this.readyProductPage(ref)}
        @click=${() => this.openProduct(video, ref)}
      >
        <span class="img ${img ? '' : 'none'}">${img ? html`<img loading="lazy" src=${this.cardImageSrc(ref, p)} alt="" style=${focal} />` : nothing}</span>
        <span class="txt">
          ${brand ? html`<span class="b">${brand}</span>` : nothing}
          <span class="n">${p?.title ?? ''}</span>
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
          ${current && cue ? html`<span class="now"><i aria-hidden="true"></i>${cue}</span>` : nothing}
        </span>
      </button>
    `
  }
}
