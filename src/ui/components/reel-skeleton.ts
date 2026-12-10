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
 *     one before, the two tags — as many cards as the video has products;
 *   · a card's photo, and the avatar, until the image has landed: a block
 *     under it (styles only — the image brings its own ground with it);
 *   · the bar, while the video the reader waits for has no frame yet
 *     (`reelBarShapes`), in the room the bar keeps;
 *   · in the feed, the video the reader is sliding to (`reelComing`) — see
 *     «From one video to the next» below.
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
 * A card's parts while its product is not here: brand, name, the price and
 * the one before, the two tags. They lie over the place of the card's text,
 * so a card that was drawn as its shape can keep them a moment longer: the
 * shapes go as the text comes in, one through the other.
 */
export const reelCardShapes = html`<span class="sk-set" aria-hidden="true"
  ><i class="sk sk-brand"></i><i class="sk sk-name"></i
  ><span class="sk-row sk-prices"><i class="sk sk-price"></i><i class="sk sk-was"></i></span
  ><span class="sk-row sk-tags"><i class="sk sk-tag"></i><i class="sk sk-tag sk-end"></i></span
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
// (Angelo, 2026-12-10, after trying the shapes on his phone: «el skeleton
// también es para la transición de videos».) In the feed everything around a
// video is drawn once, for the one on screen: it leaves with it when the
// reader slides on, and the video that comes in came in bare — its parts only
// appeared, with their fade, once the strip had come to rest. Now the slide
// above and the slide below carry the shape of what their video will have
// around it — whose it is, the row with as many cards as that video has, the
// bar — over the video's poster or its first frame, in the boxes the real
// parts take. When the strip comes to rest the real parts take those places:
// the cards stand where their shapes stood (the row does not come in again),
// and on each card, and over the video, one goes as the other comes.
//
// The shapes are the slide's, not the video element's: they are drawn beside
// the strip's players and none of those is touched. They are still — nothing
// of theirs moves or changes while the strip does, so a finger that drags
// costs what it cost before: the strip's own transform. Nothing in them takes
// a touch, is read, or is counted.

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
  /** The frame's own buttons, top right (the sound, the bag, the close). */
  controls: number
  /** The row of cards has a heading. */
  label: boolean
  /** How many cards the video has (none: no row, only the bar). */
  cards: number
  /**
   * Which of them the video shows at its start (-1: none): it carries the
   * mark from the first frame, and the row stands on it, as the real row
   * will when the reader gets there.
   */
  current: number
}

const comingCard = (current: boolean) =>
  html`<span class="coming-card ${current ? 'current' : ''}"><span class="coming-img"></span><span class="coming-txt">${reelCardShapes}</span></span>`

/**
 * The shape of what is around one video of the feed, on its slide: `at` -1 a
 * screen above the one playing, 1 a screen below. `at` 0 is the slide that
 * has just come to rest: its shapes over the video go out as the real parts
 * come in. Not its cards — the real ones stand there already — nor its bar,
 * which the surface keeps in the bar's room until the bar is there.
 */
export const reelComing = (at: -1 | 0 | 1, shape: ReelSlideShape) => html`
  <div class="coming ${at === 0 ? 'gone' : ''}" data-at=${at} aria-hidden="true" style=${`top:${at * 100}%`}>
    <div class="coming-shade"></div>
    <div class="coming-top">
      ${shape.logo || shape.whose || shape.title
        ? html`<div class="coming-head">
            ${shape.logo ? html`<span class="coming-logo"></span>` : nothing}
            <div class="coming-names">
              ${shape.whose ? html`<i class="sk sk-dark sk-whose"></i>` : nothing}
              ${shape.title ? html`<span class="coming-title">${shape.title}<i class="sk sk-dark"></i><i class="sk sk-dark"></i></span>` : nothing}
            </div>
          </div>`
        : html`<span></span>`}
      <div class="coming-controls">${Array.from({ length: shape.controls }, () => html`<i class="coming-ctrl"></i>`)}</div>
    </div>
    <div class="coming-nav"><i class="coming-ctrl"></i><i class="sk sk-dark sk-pos"></i><i class="coming-ctrl"></i></div>
    <div class="coming-bottom ${shape.cards ? '' : 'bare'}">
      ${shape.cards
        ? html`<div class="coming-band"></div>
            <div class="coming-carousel">
              ${shape.label || shape.cards > 1
                ? html`<div class="coming-label">
                    ${shape.label ? html`<i class="sk sk-dark sk-label"></i>` : html`<i></i>`}${shape.cards > 1 ? html`<i class="sk sk-dark sk-count"></i>` : nothing}
                  </div>`
                : nothing}
              <div class="coming-rail" style=${shape.current > 0 ? `--_k:${shape.current};--_n:${shape.cards}` : ''}>
                ${at === 0 ? nothing : Array.from({ length: shape.cards }, (_card, i) => comingCard(i === shape.current))}
              </div>
            </div>`
        : nothing}
      <div class="coming-bar">${at === 0 ? nothing : reelBarShapes}</div>
    </div>
  </div>
`

/**
 * The shapes. Sizes are the real parts' (measured on the reel, 2026-12-10):
 * a shape and the part that takes its place fill the same box.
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
  .sk-set { position: absolute; inset: 8px; display: flex; flex-direction: column; pointer-events: none; }
  /* The product is here: its shapes go, as its text comes in over the same places. */
  .card:not(.loading) .sk-set { opacity: 0; }
  .sk-brand { width: 38%; height: 8px; margin: 2.3px 0; }
  .sk-name { width: 86%; height: 10px; margin: 3.25px 0; }
  .sk-row { display: flex; align-items: center; gap: 6px; min-width: 0; }
  /* In a narrow card the blocks of a row give way, like the words they stand for. */
  .sk-row .sk { flex: 0 1 auto; min-width: 0; }
  .sk-prices { height: 22.4px; margin-top: 2px; }
  .sk-price { width: 57px; height: 14px; }
  .sk-was { width: 34px; height: 9px; }
  .sk-tags { height: 22px; margin-top: 4px; }
  .sk-tag { width: 44px; height: 22px; border-radius: 0; }
  .sk-end { width: 72px; margin-left: auto; }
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
  .seek-space { display: flex; align-items: center; gap: 8px; padding: 0 16px; padding-bottom: max(8px, env(safe-area-inset-bottom)); }
  .sk-time { width: 22px; height: 8px; }
  .sk-line { flex: 1 1 auto; height: 3px; border-radius: 2px; }

  /* ── The reel before its document ──────────────────────────────────── */
  .pending .skeleton { position: absolute; inset: 0; opacity: 0; }
  .pending[data-sk] .skeleton { opacity: 1; }
  /* Shapes do not come in the way real parts do, move, or take a finger. */
  .pending .head, .pending .carousel { animation: none; }
  .pending .rail { overflow: hidden; }
  .pending .skeleton, .pending .skeleton * { pointer-events: none; }
  .pending .logo { box-shadow: none; }
  /* A column, so the two lines keep their margins apart (as two lines of text keep their own height). */
  .pending .names { display: flex; flex-direction: column; align-items: flex-start; }
  .sk-whose { width: 72px; height: 8px; margin: 3px 0; }
  .sk-title { width: 150px; max-width: 100%; height: 12px; margin: 3.4px 0; }
  .sk-label { width: 84px; height: 8px; }

  /* The first surface took the place of the reel's own shapes, where they were: its row of cards was already
     there and does not come in again (data-carried) — what is new in the row does. */
  .surface[data-carried] .carousel { animation: none; }

  /* ── From one video to the next: a slide of the feed that is not on screen ──
     One box per slide, a screen above or below the one playing, on the strip itself: it moves with the strip and
     nothing in it changes while it does. Each part sits where the real one will (the same numbers as the reel's own
     .top, .head, .logo, .bottom, .carousel, .carousel-head, .rail, .card and the bar's room — the tests hold the two
     together). No blur here: what the real frame blurs is shaded instead, so a slide on its way costs no more than
     its video. */
  .coming { position: absolute; left: 0; width: 100%; height: 100%; z-index: 2; pointer-events: none; contain: layout paint style; }
  /* Seen only while the strip moves: no wait before they show, and nothing of theirs is timed. */
  .coming .sk { opacity: 1; transition: none; }
  .coming-shade {
    position: absolute; left: 0; right: 0; top: 0; height: 144px;
    background:
      radial-gradient(120% 100% at 0 0, rgba(0,0,0,.28) 30%, transparent 72%) 0 0 / 85% 100% no-repeat,
      linear-gradient(to bottom, rgba(0,0,0,.5), rgba(0,0,0,.2) 50%, transparent);
  }
  .coming-top {
    position: absolute; left: 0; right: 0; top: 0; display: flex; align-items: flex-start; justify-content: space-between; gap: 8px;
    padding: 12px; padding-top: max(12px, env(safe-area-inset-top));
  }
  .coming-head { min-width: 0; flex: 1; display: flex; align-items: center; gap: 10px; padding-top: 2px; }
  .coming-logo { flex: 0 0 auto; width: 36px; height: 36px; border-radius: 50%; background: rgba(255,255,255,.2); }
  .coming-names { min-width: 0; flex: 1; display: flex; flex-direction: column; align-items: flex-start; }
  /* The title's own words, set as the title is and never shown: they take its one line or its two, and the shape
     has a line for each (the second is cut off where there is none). */
  .coming-title {
    position: relative; visibility: hidden; max-width: 100%;
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
    font-family: var(--vio-font-serif, Georgia, 'Times New Roman', serif); font-size: 15px; line-height: 1.25;
    -webkit-user-select: none; user-select: none;
  }
  .coming-title .sk { position: absolute; left: 0; top: 3.4px; width: 150px; max-width: 100%; height: 12px; visibility: visible; }
  .coming-title .sk + .sk { top: 22.15px; width: 108px; }
  /* The frame's own buttons: their discs, where they will be. */
  .coming-controls { display: flex; gap: 4px; flex: 0 0 auto; }
  .coming-ctrl { display: block; flex: 0 0 auto; width: 40px; height: 40px; border-radius: 50%; background: rgba(20,20,20,.55); }
  .coming-nav {
    position: absolute; right: 8px; top: 50%; transform: translateY(-50%);
    display: flex; flex-direction: column; align-items: center; gap: 6px;
  }
  .sk-pos { width: 18px; height: 8px; margin: 3px 0; }
  .coming-bottom { position: absolute; left: 0; right: 0; bottom: 0; }
  .coming-bottom.bare { padding-top: 24px; background: linear-gradient(to top, rgba(0,0,0,.55), transparent); }
  .coming-band {
    position: absolute; left: 0; right: 0; bottom: 0; top: -40px;
    background: linear-gradient(to top, rgba(0,0,0,.28) 55%, rgba(0,0,0,.168) 78%, transparent);
  }
  /* Where the browser has no blur the real bands are darker instead (the reel's own rule): so are these. */
  @supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
    .coming-shade {
      background:
        radial-gradient(120% 100% at 0 0, rgba(0,0,0,.4) 30%, transparent 72%) 0 0 / 85% 100% no-repeat,
        linear-gradient(to bottom, rgba(0,0,0,.5), rgba(0,0,0,.2) 50%, transparent);
    }
    .coming-band { background: linear-gradient(to top, rgba(0,0,0,.62) 55%, rgba(0,0,0,.372) 78%, transparent); }
  }
  .coming-carousel { position: relative; padding: 12px 0; }
  .coming-label { display: flex; height: 36px; align-items: center; justify-content: space-between; padding: 0 16px; margin-bottom: 8px; }
  .sk-count { width: 76px; height: 8px; margin-right: 76px; }
  .coming-rail { display: flex; gap: 10px; height: 132px; padding: 0 16px; overflow: hidden; }
  .coming-card {
    position: relative; flex: 0 0 auto; width: var(--vio-reel-card-width, 78%); max-width: 300px; height: 132px;
    display: flex; padding: 0 0 0 8px; overflow: hidden;
    background: var(--vio-color-surface, #fff); border-radius: var(--_card-radius);
  }
  /* The product the video shows at its start: its mark, as on the real card… */
  .coming-card.current::after { content: ''; position: absolute; inset: 0; pointer-events: none; border: 2px solid var(--_mark); border-radius: inherit; opacity: .85; }
  /* …and the row stands on that card, as far as the real row can go (the last ones cannot get to its start). */
  .coming-card:first-child {
    --_w: min(var(--vio-reel-card-width, 78%), 300px);
    margin-left: calc(-1 * min(var(--_k, 0) * (var(--_w) + 10px), max(0px, var(--_n, 1) * var(--_w) + (var(--_n, 1) - 1) * 10px - 100%)));
  }
  .coming-img { flex: 0 0 auto; align-self: center; width: 96px; height: 96px; background: var(--_sk); }
  .coming-txt { position: relative; min-width: 0; flex: 1; padding: 8px; }
  .coming-bar {
    display: flex; align-items: center; gap: 8px; height: calc(24px + max(8px, env(safe-area-inset-bottom)));
    padding: 0 16px; padding-bottom: max(8px, env(safe-area-inset-bottom));
  }

  /* The strip has come to rest on a slide that came in as its shapes (data-landed). What was over the video — the
     shade, whose it is, the row's heading, the bar — goes out as the real ones come in; with no motion it is gone. */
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
    /* A landing. The slide's shapes over the video go out, and the bar's under the bar (each drawn anew when its
       time comes, so it starts by itself)… */
    .coming.gone, .seek-under { animation: vio-reel-out-a 220ms ease-out backwards; }
    /* …the row does not come in again, only what is new in it: its heading, and on each card the text and the photo,
       through the shapes that go. Under the two names of ./reel-arrive.ts, so a card that stays for the next video
       starts again. */
    .surface[data-landed] .carousel { animation: none; }
    .surface[data-landed] .carousel-head,
    .surface[data-landed] .card .b, .surface[data-landed] .card .prices, .surface[data-landed] .card .sale,
    .surface[data-landed] .card .free, .surface[data-landed] .card .now, .surface[data-landed] .card:not(.loading) .n,
    .surface[data-landed] .card .img img[data-in] {
      animation: vio-reel-in-a 220ms ease-out backwards;
    }
    .surface[data-landed][data-arrive="b"] .carousel-head,
    .surface[data-landed][data-arrive="b"] .card .b, .surface[data-landed][data-arrive="b"] .card .prices,
    .surface[data-landed][data-arrive="b"] .card .sale, .surface[data-landed][data-arrive="b"] .card .free,
    .surface[data-landed][data-arrive="b"] .card .now, .surface[data-landed][data-arrive="b"] .card:not(.loading) .n,
    .surface[data-landed][data-arrive="b"] .card .img img[data-in] {
      animation-name: vio-reel-in-b;
    }
    .surface[data-landed] .card:not(.loading) .sk-set { animation: vio-reel-out-a 220ms ease-out backwards; }
    .surface[data-landed][data-arrive="b"] .card:not(.loading) .sk-set { animation-name: vio-reel-out-b; }
  }
`
