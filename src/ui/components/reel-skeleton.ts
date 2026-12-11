/**
 * The shape of what is on its way (Angelo, 2026-12-10, after the fade of
 * ./reel-arrive.ts: «algo que sería bueno, skeleton»). While something of the
 * reel is not there yet the reader sees its shape — at the size and in the
 * place the real part will have — instead of an empty box, a bare white card
 * or nothing:
 *   · the reel itself, before its document is here (`reelSkeleton`): whose it
 *     is (a disc and two lines), a row of cards, the bar;
 *   · a card whose product the catalogue has not answered yet
 *     (`reelCardShapes`): the photo, the brand, the name, the price and the
 *     one before, the tag — as many cards as the video has products;
 *   · a card's photo, and the avatar, until the image has landed: a block
 *     under it (styles only — the image brings its own ground with it);
 *   · the bar, while the video the reader waits for has no frame yet
 *     (`reelBarShapes`), in the room the bar keeps;
 *   · in the feed, what belongs to the video — whose it is, its cards, its
 *     bar — while the videos slide under the frame (`reelComing`): see «From
 *     one video to the next» below.
 *
 * None of it flashes for something that arrives at once: the shapes show only
 * after something has been on its way for `REEL_SKELETON_DELAY_MS` — the reel
 * says so with `data-sk` on its surface — and from then on every shape drawn
 * while the wait goes on is there at once, so one shape hands over to the next
 * (the reel's own to its first surface's) without a blink. A real part takes
 * its shape's place with the fade of ./reel-arrive.ts: same size, no jump.
 *
 * One quiet highlight moves across a card that waits; a reader who asked for
 * less motion gets still blocks. The blocks of a card are the theme's own
 * (`--vio-color-surface-muted`, `--vio-color-text`, `--vio-color-surface`);
 * the ones over the video are the reel's own frame, like its buttons.
 *
 * Nothing here is content: no text, nothing to tap, nothing a screen reader
 * reads (`aria-hidden`; what waits says `aria-busy`). No event is sent.
 */

import { css, html, nothing } from 'lit'

/** How long something must be on its way before its shape shows (ms): what arrives at once never flashes one. */
export const REEL_SKELETON_DELAY_MS = 100

/**
 * How long the first surface keeps the wait going after it took the shapes'
 * place (ms): its video is asked for a moment after it is drawn, and the bar's
 * shape stays through that moment instead of going and coming back.
 */
export const REEL_SKELETON_HANDOVER_MS = 400

/**
 * A card's parts while its product is not here: brand, the name's two lines, the price and
 * the one before, the tag under them. They lie over the place of the card's text,
 * so a card that was drawn as its shape can keep them a moment longer: the
 * shapes go as the text comes in, one through the other.
 */
export const reelCardShapes = html`<span class="sk-set" aria-hidden="true"
  ><i class="sk sk-brand"></i><i class="sk sk-name"></i><i class="sk sk-name sk-name-2"></i
  ><span class="sk-row sk-prices"><i class="sk sk-price"></i><i class="sk sk-was"></i></span
  ><span class="sk-row sk-tags"><i class="sk sk-tag"></i></span
></span>`

/** The bar in its room while the video has no frame yet: the two times and the line between them. */
export const reelBarShapes = html`<i class="sk sk-dark sk-time"></i><i class="sk sk-dark sk-line"></i><i class="sk sk-dark sk-time"></i>`

const cardShape = html`<span class="card loading"><span class="img"></span><span class="txt">${reelCardShapes}</span></span>`

/**
 * The reel before its document is here: the same frame its first surface
 * will have (the same classes, so the same places), with shapes where its
 * parts will be. `up`: the wait has been long enough for the shapes to show.
 */
export const reelSkeleton = (up: boolean) => html`
  <div class="surface pending" aria-busy="true" ?data-sk=${up}>
    <div class="skeleton" aria-hidden="true">
      <div class="top">
        <div class="head">
          <span class="logo"></span>
          <div class="names"><i class="sk sk-dark sk-whose"></i><i class="sk sk-dark sk-title"></i></div>
        </div>
      </div>
      <div class="bottom">
        <div class="carousel">
          <div class="carousel-head"><i class="sk sk-dark sk-label"></i></div>
          <div class="rail">${cardShape}${cardShape}</div>
        </div>
        <div class="seek-space">${reelBarShapes}</div>
      </div>
    </div>
  </div>
`

// ── From one video to the next ──────────────────────────────────────────────
//
// (Angelo, 2026-12-10. First: «el skeleton también es para la transición de
// videos» — the slide that came in carried the shape of what its video has
// around it. Then, having tried that on his phone: «no me convence, no podemos
// hacer que lo del skeleton se quede sobre el vídeo?» … «lo que quiero es que
// sea súper smooth».) In the feed the frame does not travel any more: whose
// video it is, the buttons, the cards and the bar stay where they are on the
// screen, and only the videos move beneath them. While they move, what is the
// video's own — its brand and title, its cards and their count, its bar —
// gives way to shapes in the same boxes: the shapes of the video the strip is
// going to (as many cards as it has, its title's one line or two). What is
// not the video's — the sound, the bag, the close, the arrows — stays as it
// is, and works. When the strip comes to rest the new video's parts take the
// shapes' places: the cards stand where their shapes stood, and on each card,
// and over the video, one goes as the other comes. A gesture that goes back to
// the same video gets its own parts back, as they were.
//
// Smooth above all: the shapes of both neighbours are drawn with the surface
// and stay as they are; the reel shows one set or the other by hand — one
// attribute on the surface (`data-moving`), no render — as it moves the strip
// by hand. While the strip moves nothing changes but opacity, and the blur
// behind the frame gives way to a plain shade (a blur over a picture that
// moves is worked out again for every frame). Nothing here takes a touch, is
// read, or is counted.

/** What a video has around it, as far as its shape goes. */
export interface ReelSlideShape {
  /** Whose it is shows a mark (the avatar, or the name's first letters)… */
  logo: boolean
  /** …a name… */
  whose: boolean
  /**
   * …and what the video is called ('' = nothing). Its own words, never shown:
   * they only give the shape the one line or the two the title will take, so
   * the mark beside it stands where it will stand.
   */
  title: string
  /** The frame's own buttons, top right (the sound, the bag, the close): they stay, and the title wraps before them. */
  controls: number
  /**
   * The row's heading shows as a shape. Not when the heading on screen stays
   * for this video too (the reel has one heading for all its rows): then it
   * is not the video's, and it stays as it is.
   */
  label: boolean
  /**
   * Only for a video that has just come to rest: it has no row, and the one
   * the strip came from had one (`head`: with its heading line). The shade
   * behind that row goes out with the shapes, in the box that row had.
   */
  left: { head: boolean } | null
  /** How many cards the video has (none: no row, only the bar). */
  cards: number
  /**
   * Which of them the video shows at its start (-1: none): it carries the
   * mark from the first frame, and the row stands on it, as the real row
   * will when the reader gets there.
   */
  current: number
}

const comingCard = (current: boolean, front: boolean) =>
  html`<span class="coming-card ${current ? 'current' : ''} ${front ? 'front' : ''}"><span class="coming-img"></span><span class="coming-txt">${reelCardShapes}</span></span>`

/**
 * The shape of what one video of the feed has around it, over the frame:
 * `at` -1 the video before the one playing, 1 the one after — shown while the
 * strip moves that way. `at` 0 is the video that has just come to rest: its
 * shapes over the video go out as the real parts come in. Not its cards — the
 * real ones stand there already — nor its bar, which the surface keeps in the
 * bar's room until the bar is there.
 */
export const reelComing = (at: -1 | 0 | 1, shape: ReelSlideShape) => html`
  <div class="coming ${at === 0 ? 'gone' : ''}" data-at=${at} aria-hidden="true">
    <div class="coming-top">
      ${shape.logo || shape.whose || shape.title
        ? html`<div class="coming-head">
            ${shape.logo ? html`<span class="coming-logo"></span>` : nothing}
            <div class="coming-names">
              ${shape.whose ? html`<i class="sk sk-dark sk-whose"></i>` : nothing}
              ${shape.title
                ? html`<span class="coming-title"><span class="coming-words">${shape.title}</span><i class="sk sk-dark"></i><i class="sk sk-dark"></i></span>`
                : nothing}
            </div>
          </div>`
        : html`<span></span>`}
      <span class="coming-room" style=${`--_c:${shape.controls}`}></span>
    </div>
    ${at === 0 && shape.left
      ? html`<div class="coming-bottom">
          <div class="coming-band"></div>
          <div class="coming-carousel">${shape.left.head ? html`<div class="coming-label"></div>` : nothing}<div class="coming-rail"></div></div>
          <div class="coming-bar"></div>
        </div>`
      : nothing}
    <div class="coming-bottom ${shape.cards ? '' : 'bare'}">
      ${shape.cards
        ? html`<div class="coming-carousel">
            ${shape.label || shape.cards > 1
              ? html`<div class="coming-label">
                  ${shape.label ? html`<i class="sk sk-dark sk-label"></i>` : html`<i></i>`}${shape.cards > 1 ? html`<i class="sk sk-dark sk-count"></i>` : nothing}
                </div>`
              : nothing}
            <div class="coming-rail" style=${shape.current > 0 ? `--_k:${shape.current};--_n:${shape.cards}` : ''}>
              ${at === 0 ? nothing : Array.from({ length: shape.cards }, (_card, i) => comingCard(i === shape.current, i === Math.max(0, shape.current)))}
            </div>
          </div>`
        : nothing}
      <div class="coming-bar">${at === 0 ? nothing : reelBarShapes}</div>
    </div>
  </div>
`

/**
 * The shapes. Sizes are the real parts' (measured on the reel, 2026-12-10):
 * a shape and the part that takes its place fill the same box — in the reel's
 * own units (`--_u`, `--_title`: the row of cards and the title follow the
 * frame's width), so they still do in a narrow frame.
 */
export const reelSkeletonStyles = css`
  /* A card's blocks are the theme's: its muted ground, a little nearer its text; the highlight is the card's own ground. */
  .card, .coming-card { --_sk: var(--vio-color-surface-muted, #f2f2f2); --_sk-hi: rgba(255,255,255,.72); }
  @supports (color: color-mix(in srgb, red 50%, blue)) {
    .card, .coming-card {
      --_sk: color-mix(in srgb, var(--vio-color-text, #1a1a1a) 7%, var(--vio-color-surface-muted, #f2f2f2));
      --_sk-hi: color-mix(in srgb, var(--vio-color-surface, #fff) 72%, transparent);
    }
  }

  /* A shape: not there until the wait has been long enough (data-sk on the surface). */
  .sk { display: block; flex: 0 0 auto; border-radius: 3px; background: var(--_sk); opacity: 0; }
  .surface[data-sk] .sk { opacity: 1; }
  /* Over the video: the reel's own frame. */
  .sk-dark { background: rgba(255,255,255,.2); }

  /* ── A card that waits for its product ─────────────────────────────── */
  .card.loading { overflow: hidden; cursor: default; }
  /* The shapes lie over the text's place (the same box: the text's own padding), out of its flow. */
  .card .txt { position: relative; }
  .sk-set { position: absolute; inset: calc(8 * var(--_u)) calc(8 * var(--_u)) calc(8 * var(--_u)) 0; display: flex; flex-direction: column; pointer-events: none; }
  /* The product is here: its shapes go, as its text comes in over the same places. */
  .card:not(.loading) .sk-set { opacity: 0; }
  .sk-brand { width: 38%; height: calc(8 * var(--_u)); margin: calc(2.3 * var(--_u)) 0; }
  .sk-name { width: 86%; height: calc(10 * var(--_u)); margin: calc(3.25 * var(--_u)) 0; }
  .sk-name-2 { width: 54%; }
  .sk-row { display: flex; align-items: center; gap: calc(6 * var(--_u)); min-width: 0; }
  /* In a narrow card the blocks of a row give way, like the words they stand for. */
  .sk-row .sk { flex: 0 1 auto; min-width: 0; }
  .sk-prices { height: calc(26.6 * var(--_u)); margin-top: calc(2 * var(--_u)); }
  .sk-price { width: calc(62 * var(--_u)); height: calc(17 * var(--_u)); }
  .sk-was { width: calc(34 * var(--_u)); height: calc(9 * var(--_u)); }
  .sk-tags { height: calc(20.6 * var(--_u)); margin-top: calc(4 * var(--_u)); }
  .sk-tag { width: calc(90 * var(--_u)); height: calc(20.6 * var(--_u)); border-radius: 0; }
  /* The one highlight: a band of the card's own ground crossing it, so every block lights as it passes. */
  .card.loading::before {
    content: ''; position: absolute; inset: 0; z-index: 1; pointer-events: none; opacity: 0;
    background: linear-gradient(100deg, transparent 30%, var(--_sk-hi) 50%, transparent 70%);
    transform: translateX(-100%);
  }
  .surface[data-sk] .card.loading::before { opacity: 1; }

  /* ── A photo's place until the photo is in it ──────────────────────── */
  /* The block is under the image; the image comes in over it with the card's own ground (a photo with no ground of
     its own shows no block through it). A photo that lands at once never shows its block: the block waits a moment
     after its card is drawn or gets its product — a step for a reader who asked for less motion, eased otherwise.
     (It starts from the card's ground where the browser knows @starting-style; elsewhere it is there at once.) */
  .card .img { background: var(--_sk); transition: background-color 0s linear 120ms; }
  .card .img img { background: var(--vio-color-surface, #fff); }
  .card .img.none { transition: none; }
  /* In a card that waits for its product the block is a shape like the others: not before the wait is long enough,
     and with them when it is. */
  .card.loading .img { background: var(--vio-color-surface, #fff); transition-delay: 0s; }
  .surface[data-sk] .card.loading .img { background: var(--_sk); }
  /* Drawn while the shapes are up (the wait has lasted already), a block is there from its first frame. */
  @starting-style {
    .surface:not([data-sk]):not([data-landed]) .card .img { background-color: var(--vio-color-surface, #fff); }
  }
  /* The avatar: a dim disc until its image is in it. */
  .logo { background: rgba(255,255,255,.2); }
  .logo img { background: rgba(255,255,255,.95); }

  /* ── The bar's shape, in the room the bar keeps ────────────────────── */
  .seek-space { display: flex; align-items: center; gap: 10px; padding: 0 14px; padding-bottom: max(14px, env(safe-area-inset-bottom)); }
  .sk-time { width: 22px; height: 8px; }
  .sk-line { flex: 1 1 auto; height: 3px; border-radius: 2px; }

  /* ── The reel before its document ──────────────────────────────────── */
  .pending .skeleton { position: absolute; inset: 0; opacity: 0; }
  .pending[data-sk] .skeleton { opacity: 1; }
  /* Shapes do not come in the way real parts do, move, or take a finger. */
  .pending .head, .pending .carousel { animation: none; }
  .pending .rail { overflow: hidden; }
  /* The second card only peeks, dimmed, as the real one will. */
  .pending .card + .card { opacity: .4; }
  .pending .skeleton, .pending .skeleton * { pointer-events: none; }
  .pending .logo { box-shadow: none; }
  /* A column, so the two lines keep their margins apart (as two lines of text keep their own height). */
  .pending .names { display: flex; flex-direction: column; align-items: flex-start; }
  .sk-whose { width: 72px; height: 8px; margin: 3px 0; }
  /* A line of the title: its block is .8 of the letter's size, in the middle of the line (1.25). */
  .sk-title { width: 150px; max-width: 100%; font-size: var(--_title); height: .8em; margin: .225em 0; }
  .sk-label { width: calc(98 * var(--_u)); height: calc(9 * var(--_u)); }

  /* The first surface took the place of the reel's own shapes, where they were: its row of cards was already
     there and does not come in again (data-carried) — what is new in the row does. */
  .surface[data-carried] .carousel { animation: none; }

  /* ── From one video to the next: the frame stays, the videos move beneath ──
     One box per neighbour, over the frame, there only while the strip moves its way (data-moving on the surface,
     set by hand). Each part sits where the real one is (the same numbers as the reel's own .top, .head, .logo,
     .bottom, .carousel, .carousel-head, .rail, .card and the bar's room — the tests hold the two together). */
  .coming {
    position: absolute; inset: 0; z-index: 6; pointer-events: none; contain: layout paint style;
    opacity: 0; visibility: hidden;
  }
  .surface[data-moving="next"] .coming[data-at="1"], .surface[data-moving="prev"] .coming[data-at="-1"] { opacity: 1; visibility: visible; }
  /* No wait before they show: the reader's own finger asked for them. */
  .coming .sk { opacity: 1; transition: none; }
  /* What is the video's own gives way while the strip moves: whose it is, the cards and how many, the bar. The
     heading of the row only when the video the strip goes to has no row. The frame's buttons are not touched. */
  .surface[data-moving] .head, .surface[data-moving] .offers, .surface[data-moving] .arrows, .surface[data-moving] .rail,
  .surface[data-moving] .seek, .surface[data-moving] .seek-space,
  .surface[data-moving-bare] .label { opacity: 0; }
  /* Nor does a drawing that shows how the row slides stay over a row that is not there. */
  .surface[data-moving] .hint.row { opacity: 0; }
  /* The blur behind the frame is worked out again for every frame of a picture that moves under it: while the strip
     moves it gives way to a plain shade of the same tint, and comes back when the strip is at rest. Where the
     browser has no blur the bands are plain already, and stay. (The buttons keep their own small blur: measured
     2026-12-10 with the picture put together by the processor, the two bands cost 2.7 ms of every frame and the
     five buttons 0.4 — not worth a change in how the buttons look at each end of a swipe.) */
  .shade-top::after {
    content: ''; position: absolute; inset: 0; opacity: 0;
    background: radial-gradient(120% 100% at 0 0, rgba(0,0,0,.28) 30%, transparent 72%) 0 0 / 85% 100% no-repeat;
  }
  .bottom:not(.bare)::before {
    content: ''; position: absolute; left: 0; right: 0; bottom: 0; top: -40px; z-index: -1; opacity: 0; pointer-events: none;
    background: linear-gradient(to top, rgba(0,0,0,.28) 55%, rgba(0,0,0,.168) 78%, transparent);
  }
  @supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
    .surface[data-moving] .blur-top, .surface[data-moving] .blur-bottom { opacity: 0; visibility: hidden; }
    .surface[data-moving] .shade-top::after, .surface[data-moving] .bottom::before { opacity: 1; }
  }
  .coming-top {
    position: absolute; left: 0; right: 0; top: 0; display: flex; align-items: flex-start; justify-content: space-between; gap: 8px;
    padding: 12px 10px; padding-top: max(12px, env(safe-area-inset-top));
  }
  .coming-head { min-width: 0; flex: 1; display: flex; align-items: center; gap: 10px; padding-top: 2px; }
  .coming-logo { flex: 0 0 auto; width: 36px; height: 36px; border-radius: 50%; background: rgba(255,255,255,.2); }
  .coming-names { min-width: 0; flex: 1; display: flex; flex-direction: column; align-items: flex-start; }
  /* The title's own words, set as the title is and never shown: they take its one line or its two, and the shape
     has a line for each (the second is cut off where there is none). */
  .coming-title {
    position: relative; max-width: 100%;
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
    font-family: var(--vio-font-serif, Georgia, 'Times New Roman', serif); font-size: var(--_title); line-height: 1.25;
    -webkit-user-select: none; user-select: none;
  }
  .coming-words { visibility: hidden; }
  .coming-title .sk { position: absolute; left: 0; top: .225em; width: 150px; max-width: 100%; height: .8em; }
  .coming-title .sk + .sk { top: 1.475em; width: 108px; }
  /* The room the frame's own buttons take, top right (they stay as they are): the title wraps before them. */
  .coming-room { flex: 0 0 auto; height: 36px; width: calc(var(--_c, 2) * 36px + (var(--_c, 2) - 1) * 4px); }
  .coming-bottom { position: absolute; left: 0; right: 0; bottom: 0; }
  .coming-bottom.bare { padding-top: 24px; }
  /* The shade behind a row that the video now on screen does not have: the plain one the strip moved under. */
  .coming-band {
    position: absolute; left: 0; right: 0; bottom: 0; top: -40px;
    background: linear-gradient(to top, rgba(0,0,0,.28) 55%, rgba(0,0,0,.168) 78%, transparent);
  }
  @supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
    .coming-band { background: linear-gradient(to top, rgba(0,0,0,.62) 55%, rgba(0,0,0,.372) 78%, transparent); }
  }
  .coming-carousel { position: relative; padding: calc(12 * var(--_u)) 0; }
  .coming-label { display: flex; height: 44px; align-items: center; justify-content: space-between; padding: 0 4px 0 calc(14 * var(--_u)); margin-bottom: 0; }
  .sk-count { width: calc(94 * var(--_u)); height: calc(9 * var(--_u)); margin-right: 76px; }
  .coming-rail { display: flex; gap: calc(9 * var(--_u)); height: calc(132 * var(--_u)); padding: 0 calc(14 * var(--_u)); overflow: hidden; }
  .coming-card {
    position: relative; flex: 0 0 auto; width: var(--vio-reel-card-width, 95.3%); max-width: 384px; height: calc(132 * var(--_u));
    display: flex; padding: 0; overflow: hidden; opacity: .4;
    background: var(--vio-color-surface, #fff); border-radius: var(--_card-radius);
  }
  /* The card the row will stand on is at full strength; the others dimmed, as the real ones will be. */
  .coming-card.front { opacity: 1; }
  /* The product the video shows at its start: its mark, as on the real card… */
  .coming-card.current::after { content: ''; position: absolute; inset: 0; pointer-events: none; border: 2px solid var(--_mark); border-radius: inherit; opacity: .85; }
  /* …and the row stands on that card, as far as the real row can go (the last ones cannot get to its start). */
  .coming-card:first-child {
    --_w: min(var(--vio-reel-card-width, 95.3%), 384px);
    --_g: calc(9 * var(--_u));
    margin-left: calc(-1 * min(var(--_k, 0) * (var(--_w) + var(--_g)), max(0px, var(--_n, 1) * var(--_w) + (var(--_n, 1) - 1) * var(--_g) - 100%)));
  }
  .coming-img { flex: 0 0 auto; align-self: center; width: calc(72 * var(--_u)); height: calc(96 * var(--_u)); margin: 0 calc(10 * var(--_u)); background: var(--_sk); }
  .coming-txt { position: relative; min-width: 0; flex: 1; padding: calc(8 * var(--_u)) calc(8 * var(--_u)) calc(8 * var(--_u)) 0; }
  .coming-bar {
    display: flex; align-items: center; gap: 10px; height: calc(24px + max(14px, env(safe-area-inset-bottom)));
    padding: 0 14px; padding-bottom: max(14px, env(safe-area-inset-bottom));
  }

  /* The strip has come to rest on a video whose shapes were up (data-landed). What was over the video — whose it
     is, how many cards — goes out as the real ones come in; with no motion it is gone. */
  .coming.gone { opacity: 0; visibility: hidden; }
  /* The row of cards was there as shapes, in the same boxes: the cards stand, each with its shapes under its text
     and its block under its photo from the first frame — a card whose product is not here yet goes on as its shape. */
  .surface[data-landed] .card .sk-set .sk { opacity: 1; }
  .surface[data-landed] .card.loading .img { background: var(--_sk); }
  /* The bar's shape goes on in the bar's room, there at once, for as long as the video has no frame (one that was
     not readied ahead); when the bar is drawn the shape is under it (.seek-under, drawn with it), and goes out. */
  .surface[data-landed] .seek-space .sk { opacity: 1; }
  .seek-under { position: absolute; left: 0; right: 0; bottom: 0; pointer-events: none; opacity: 0; visibility: hidden; }
  .seek-under .sk { opacity: 1; transition: none; }

  @keyframes vio-reel-sweep { to { transform: translateX(100%); } }
  @keyframes vio-reel-out-a { from { opacity: 1; visibility: visible; } }
  @keyframes vio-reel-out-b { from { opacity: 1; visibility: visible; } }
  @media (prefers-reduced-motion: no-preference) {
    .sk, .surface[data-sk] .card.loading::before, .pending[data-sk] .skeleton { transition: opacity 160ms ease-out; }
    .card:not(.loading) .sk-set { transition: opacity 220ms ease-out; }
    .card .img { transition: background-color 160ms ease-out 120ms; }
    .card.loading::before { animation: vio-reel-sweep 1.6s ease-in-out infinite; }
    .surface[data-carried] .carousel-head { animation: vio-reel-in-a 220ms ease-out backwards; }
    /* The strip starts to move, or a gesture is taken back to the same video (data-ease, by hand): what goes and
       what comes are eased, briefly — a flick is over in a third of a second. Not a landing: there the parts come in
       by themselves (below, and ./reel-arrive.ts), and an easing of this kind would fight theirs. */
    .surface[data-ease] .head, .surface[data-ease] .offers, .surface[data-ease] .arrows, .surface[data-ease] .label,
    .surface[data-ease] .seek, .surface[data-ease] .seek-space { transition: opacity 120ms ease-out; }
    .surface[data-ease] .coming { transition: opacity 120ms ease-out, visibility 0s linear 120ms; }
    .surface[data-ease][data-moving="next"] .coming[data-at="1"],
    .surface[data-ease][data-moving="prev"] .coming[data-at="-1"] { transition: opacity 120ms ease-out, visibility 0s; }
    /* The cards are boxes, one set over the other: the shapes come in over the row, which goes once they are there;
       taken back, the row is there at once under the shapes that go. Two boxes fading through each other would let
       the video show through both. */
    .surface[data-ease][data-moving] .rail { transition: opacity 0s linear 120ms; }
    /* The blur and the plain shade, one through the other — whenever the strip starts or stops. */
    .blur-top, .blur-bottom { transition: opacity 120ms ease-out, visibility 0s; }
    .surface[data-moving] .blur-top, .surface[data-moving] .blur-bottom { transition: opacity 120ms ease-out, visibility 0s linear 120ms; }
    .shade-top::after, .bottom::before { transition: opacity 120ms ease-out; }
    /* A landing. The shapes over the video go out, and the bar's under the bar (each drawn anew when its time comes,
       so it starts by itself)… */
    .coming.gone, .seek-under { animation: vio-reel-out-a 220ms ease-out backwards; }
    /* …the row does not come in again, only what is new in it: how many cards it has (and its heading, where the
       last video had no row), and on each card the text and the photo, through the shapes that go. Under the two names of ./reel-arrive.ts, so a card that stays for the
       next video starts again. */
    .surface[data-landed] .carousel { animation: none; }
    .surface[data-landed] .arrows, .surface[data-landed] .label.new,
    .surface[data-landed] .card .b, .surface[data-landed] .card .prices, .surface[data-landed] .card .sale,
    .surface[data-landed] .card .free, .surface[data-landed] .card .now, .surface[data-landed] .card:not(.loading) .n,
    .surface[data-landed] .card .ribbon, .surface[data-landed] .card .img img[data-in] {
      animation: vio-reel-in-a 220ms ease-out backwards;
    }
    .surface[data-landed][data-arrive="b"] .arrows, .surface[data-landed][data-arrive="b"] .label.new,
    .surface[data-landed][data-arrive="b"] .card .b, .surface[data-landed][data-arrive="b"] .card .prices,
    .surface[data-landed][data-arrive="b"] .card .sale, .surface[data-landed][data-arrive="b"] .card .free,
    .surface[data-landed][data-arrive="b"] .card .now, .surface[data-landed][data-arrive="b"] .card:not(.loading) .n,
    .surface[data-landed][data-arrive="b"] .card .ribbon, .surface[data-landed][data-arrive="b"] .card .img img[data-in] {
      animation-name: vio-reel-in-b;
    }
    .surface[data-landed] .card:not(.loading) .sk-set { animation: vio-reel-out-a 220ms ease-out backwards; }
    .surface[data-landed][data-arrive="b"] .card:not(.loading) .sk-set { animation-name: vio-reel-out-b; }
  }
`
