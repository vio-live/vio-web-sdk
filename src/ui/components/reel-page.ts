/**
 * What the `<vio-reel>` tags of one page share — «every reel of the page is
 * one player» (Angelo, 2026-12-11: «si hacemos full screen todos los reels se
 * muestran juntos, todos los que estén en el artículo»). An article places a
 * tag for each reel, with its own text between them. To the reader they are
 * one thing:
 *
 *   · one player over the screen: whichever tag opens it, it has the videos
 *     of every tag of the page, in the page's order (`pageMembers`,
 *     `pageChanged`: `<vio-reel>` reads the ring from its fellow tags);
 *   · one set of settings (`pageLeader`): the page's first reel says whether
 *     there is a full screen, when it opens, the first-time hints and the A/B
 *     test — one half and one exposure for the page;
 *   · asked for once (`oncePerPage`): a reel's document, its products and
 *     their shipping rates, however many tags show it;
 *   · one video at a time (`joinPage`, `settleTurn`, `hasTurn`, `takeTurn`):
 *     the tag the reader sees most of plays, the others rest — what a reel
 *     with its videos one below the other does between its own blocks;
 *   · one count per video (`trackerOnPage`): a video started in one tag's
 *     full screen and seen again in its own tag started once.
 *
 * A page view is the time the page has a `<vio-reel>` on it, at one address:
 * when the last one leaves, nothing of this is kept (a tag that mounts again
 * starts as on a page just loaded), and a route change of a single-page site
 * is another page view (as core/experiment.ts). What a tag does with all of
 * it is said in `<vio-reel>`.
 */

import { ReelTracker, type ReelEmit, type ReelTrackerOptions } from './reel-tracker.js'

/** `parts` as one key of this page view. */
export function pageKey(...parts: Array<string | number | null | undefined>): string {
  let path = ''
  try {
    path = typeof location !== 'undefined' ? location.pathname : ''
  } catch {
    /* no location: one page */
  }
  return [path, ...parts.map((p) => String(p ?? ''))].join('|')
}

const kept = new Map<string, unknown>()

/** What `make` answered the first time it was asked for `key` (see `pageKey`) in this page view. */
export function oncePerPage<T>(key: string, make: () => T): T {
  if (kept.has(key)) return kept.get(key) as T
  const made = make()
  kept.set(key, made)
  return made
}

/** `value` is what `key` answers from now on — only while it still answers `was`, when one is given. */
export function keepOnPage<T>(key: string, value: T, was?: unknown): void {
  if (was !== undefined && kept.get(key) !== was) return
  kept.set(key, value)
}

/** `key` is asked for anew the next time — only while it still answers `value`, when one is given. */
export function forgetOnPage(key: string, value?: unknown): void {
  if (value !== undefined && kept.get(key) !== value) return
  kept.delete(key)
}

// ── The tags of the page ────────────────────────────────────────────────────

const members = new Set<Element>()
let ordered: Element[] | null = null
let version = 0
const listeners = new Set<() => void>()

function byDocument(a: Element, b: Element): number {
  if (a === b) return 0
  try {
    const rel = a.compareDocumentPosition(b)
    if (rel & 4 /* Node.DOCUMENT_POSITION_FOLLOWING */) return -1
    if (rel & 2 /* Node.DOCUMENT_POSITION_PRECEDING */) return 1
  } catch {
    /* as they came */
  }
  return 0
}

/** A `<vio-reel>` is on the page from now on. */
export function enterPage(el: Element): void {
  if (members.has(el)) return
  members.add(el)
  ordered = null
  pageChanged()
}

/** It left. With the last one, the page view is over: nothing of it is kept. */
export function exitPage(el: Element): void {
  if (!members.delete(el)) return
  ordered = null
  if (!members.size) {
    forgetPage()
    return
  }
  pageChanged()
}

/** The `<vio-reel>` tags on the page, in the order of the document. */
export function pageMembers(): Element[] {
  ordered ??= Array.from(members).sort(byDocument)
  return ordered
}

/** Changes with everything one tag may have to tell the others (`pageChanged`). */
export function pageVersion(): number {
  return version
}

/**
 * Something the other tags go by is different now: a tag came, left, got its
 * reel or came to rest without one, its products arrived, the page's settings
 * were decided. Every tag that listens is told.
 */
export function pageChanged(): void {
  version++
  for (const listener of Array.from(listeners)) {
    try {
      listener()
    } catch {
      /* one tag never stops the others */
    }
  }
}

/** `listener` is told of every `pageChanged` until the function this returns is called. */
export function onPageChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

// ── The page's settings are its first reel's ────────────────────────────────

/** The tag that leads the page and what it decided (`<vio-reel>` says what that is), or null: nobody yet. */
export function pageLeader<T>(): T | null {
  return (kept.get(pageKey('reels', 'leader')) as T | undefined) ?? null
}

export function leadPage<T>(leader: T): void {
  kept.set(pageKey('reels', 'leader'), leader)
}

// ── One video at a time ─────────────────────────────────────────────────────

/** A tag, as far as taking turns goes. */
export interface PageTag {
  /** Enough of it is on the page's screen to play. */
  inView(): boolean
  /** How much of it is on the page's screen, 0–1. */
  seen(): number
  /** Its player covers the screen: nothing behind it plays. */
  covers(): boolean
  /** The turn changed hands, to it or from it: it plays or rests for what is true now. */
  turn(): void
}

/** The tag that plays keeps its turn until another one shows this much more of itself (the rule of a reel's own blocks). */
export const TURN_MARGIN = 0.05

const tags = new Set<PageTag>()
let holder: PageTag | null = null

/** The tags that take turns on this page, in the order they came. */
export function pageTags(): PageTag[] {
  return Array.from(tags)
}

/** `tag` takes turns from now on. It goes on by what is true of it (it is not told); the tags it changes the turn for are. */
export function joinPage(tag: PageTag): void {
  if (tags.has(tag)) return
  tags.add(tag)
  settleTurn(tag)
}

export function leavePage(tag: PageTag): void {
  if (!tags.delete(tag)) return
  if (holder === tag) holder = null
  settleTurn()
}

/** It is this tag's turn to play: the page says so — or it is the only one, and there are no turns to take. */
export function hasTurn(tag: PageTag): boolean {
  return holder === tag || (tags.size < 2 && tags.has(tag))
}

/** The reader chose this tag (a tap on its video): it plays, and the one that did rests — until the page's scroll says otherwise. */
export function takeTurn(tag: PageTag): void {
  if (!tags.has(tag) || holder === tag) return
  const before = holder
  holder = tag
  if (before && tags.has(before)) before.turn()
}

/**
 * Whose turn it is now: the tag whose player covers the screen; else the one
 * in view the reader sees most of — the one that had the turn keeps it while
 * it is in view, until another shows clearly more, so two tags that are both
 * in view do not take turns. Nobody's when none is in view. The tags it
 * changes for are told — except `teller`, the one that is saying what changed
 * about itself and goes on by what is true now anyway.
 */
export function settleTurn(teller?: PageTag): void {
  const before = holder
  let next: PageTag | null = null
  for (const tag of tags) {
    if (tag.covers()) {
      next = tag
      break
    }
  }
  if (!next) {
    const keeper = before && tags.has(before) && before.inView() ? before : null
    next = keeper
    let most = keeper ? keeper.seen() + TURN_MARGIN : 0
    for (const tag of tags) {
      if (tag === keeper || !tag.inView()) continue
      const ratio = tag.seen()
      if (ratio > most) {
        next = tag
        most = ratio
      }
    }
  }
  if (next === before) return
  holder = next
  if (before && before !== teller && tags.has(before)) before.turn()
  if (next && next !== teller) next.turn()
}

// ── One count per video ─────────────────────────────────────────────────────

/** What `<vio-reel>` tells its tracker. */
export type ReelTracking = Pick<ReelTracker, 'play' | 'time' | 'pause' | 'unmute' | 'flush'>

interface SharedTracker {
  tracker: ReelTracker
  /** The tag whose player the tracker is following: what it reports goes out through that tag. */
  emit: ReelEmit | null
}

/**
 * The tracker of a reel for this page view (`key`: see `pageKey`), as one tag
 * uses it. Every tag that plays a video of the reel gets the same one, so
 * «once per video» is once for the page: a video the reader started in one
 * tag's full screen does not start again in its own tag, and its seconds add
 * up in one place. What it reports goes out through the tag that plays
 * (`emit`); a tag that does not play says nothing to it.
 */
export function trackerOnPage(key: string, emit: ReelEmit, options: ReelTrackerOptions = {}): ReelTracking {
  const shared = oncePerPage<SharedTracker>(key, () => {
    const entry: SharedTracker = { tracker: undefined as unknown as ReelTracker, emit: null }
    entry.tracker = new ReelTracker((name, video, fields) => entry.emit?.(name, video, fields), options)
    return entry
  })
  /** This tag is the one that plays from here on: what the last one still owed goes out as its own first. */
  const mine = () => {
    if (shared.emit === emit) return
    if (shared.emit) shared.tracker.flush()
    shared.emit = emit
  }
  return {
    play: (video, opts) => {
      mine()
      shared.tracker.play(video, opts)
    },
    time: (video, currentTime, duration) => {
      if (shared.emit === emit) shared.tracker.time(video, currentTime, duration)
    },
    pause: (video) => {
      if (shared.emit === emit) shared.tracker.pause(video)
    },
    unmute: (video) => {
      mine()
      shared.tracker.unmute(video)
    },
    flush: () => {
      if (shared.emit === emit) shared.tracker.flush()
    },
  }
}

/** The page view is over: what it kept, whose turn it was and who led it are forgotten. */
function forgetPage(): void {
  kept.clear()
  tags.clear()
  holder = null
  version++
}

/** Tests only: a page just loaded, whatever tags a test left behind. */
export function resetReelPage(): void {
  members.clear()
  ordered = null
  listeners.clear()
  forgetPage()
}
