// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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
  pageKey,
  pageLeader,
  pageMembers,
  pageVersion,
  resetReelPage,
  settleTurn,
  takeTurn,
  trackerOnPage,
  type PageTag,
} from './reel-page.js'

/** What the `<vio-reel>` tags of a page share (./reel-page.ts); what a tag does with it is in ./vio-reel.page.dom.test.ts. */

beforeEach(() => resetReelPage())
afterEach(() => {
  document.body.innerHTML = ''
  resetReelPage()
})

const el = () => document.body.appendChild(document.createElement('div'))

/** A tag as far as turns go, and how many times it was told the turn changed. */
function tag(over: Partial<Record<'inView' | 'covers', boolean> & { seen: number }> = {}) {
  const state = { inView: true, covers: false, seen: 1, told: 0, ...over }
  const it: PageTag = { inView: () => state.inView, seen: () => state.seen, covers: () => state.covers, turn: () => void state.told++ }
  return { it, state }
}

describe('reel-page — a page view', () => {
  it('keeps what was asked for once, until told otherwise', () => {
    const make = vi.fn(() => ({}))
    const first = oncePerPage(pageKey('reel', 'doc', 7), make)
    expect(oncePerPage(pageKey('reel', 'doc', 7), make)).toBe(first)
    expect(oncePerPage(pageKey('reel', 'doc', 8), make)).not.toBe(first)
    expect(make).toHaveBeenCalledTimes(2)
    // Replaced or forgotten only while it is still what the caller thinks it is.
    keepOnPage(pageKey('reel', 'doc', 7), 'other', {})
    expect(oncePerPage(pageKey('reel', 'doc', 7), make)).toBe(first)
    forgetOnPage(pageKey('reel', 'doc', 7), 'not it')
    expect(oncePerPage(pageKey('reel', 'doc', 7), make)).toBe(first)
    forgetOnPage(pageKey('reel', 'doc', 7), first)
    expect(oncePerPage(pageKey('reel', 'doc', 7), make)).not.toBe(first)
  })

  it('has its tags in the order of the document, whatever order they came in, and tells them of every change', () => {
    const a = el()
    const b = el()
    const heard = vi.fn()
    const stop = onPageChange(heard)
    enterPage(b)
    enterPage(a)
    expect(pageMembers()).toEqual([a, b])
    expect(heard).toHaveBeenCalledTimes(2)
    const before = pageVersion()
    exitPage(a)
    expect(pageMembers()).toEqual([b])
    expect(pageVersion()).toBeGreaterThan(before)
    expect(heard).toHaveBeenCalledTimes(3)
    stop()
    enterPage(a)
    expect(heard).toHaveBeenCalledTimes(3)
  })

  it('is over when its last tag leaves: nothing of it is kept, nor who led it', () => {
    const a = el()
    const b = el()
    enterPage(a)
    enterPage(b)
    const kept = oncePerPage('k', () => ({}))
    leadPage({ host: a })
    exitPage(a)
    expect(oncePerPage('k', () => ({}))).toBe(kept)
    expect(pageLeader()).toEqual({ host: a })
    exitPage(b)
    expect(oncePerPage('k', () => ({}))).not.toBe(kept)
    expect(pageLeader()).toBeNull()
  })
})

describe('reel-page — one video at a time', () => {
  it('a tag alone on the page always has the turn', () => {
    const one = tag({ inView: false })
    joinPage(one.it)
    expect(hasTurn(one.it)).toBe(true)
    leavePage(one.it)
    expect(hasTurn(one.it)).toBe(false)
  })

  it('among several, the one in view the reader sees most of; it keeps the turn until another shows clearly more', () => {
    const a = tag({ seen: 0.7 })
    const b = tag({ seen: 0.7 })
    joinPage(a.it)
    joinPage(b.it)
    expect([hasTurn(a.it), hasTurn(b.it)]).toEqual([true, false])
    b.state.seen = 0.74
    settleTurn()
    expect([hasTurn(a.it), hasTurn(b.it)]).toEqual([true, false])
    b.state.seen = 0.9
    settleTurn()
    expect([hasTurn(a.it), hasTurn(b.it)]).toEqual([false, true])
    // Both were told the turn changed hands.
    expect([a.state.told, b.state.told]).toEqual([1, 1])
    // Nobody in view: nobody's turn.
    a.state.inView = false
    b.state.inView = false
    settleTurn()
    expect([hasTurn(a.it), hasTurn(b.it)]).toEqual([false, false])
  })

  it('the tag whose player covers the screen has it, whatever shows behind; the one that says what changed about itself is not told', () => {
    const a = tag({ seen: 1 })
    const b = tag({ inView: false, seen: 0 })
    joinPage(a.it)
    joinPage(b.it)
    b.state.covers = true
    settleTurn(b.it)
    expect([hasTurn(a.it), hasTurn(b.it)]).toEqual([false, true])
    expect([a.state.told, b.state.told]).toEqual([1, 0])
    b.state.covers = false
    settleTurn(b.it)
    expect([hasTurn(a.it), hasTurn(b.it)]).toEqual([true, false])
    expect([a.state.told, b.state.told]).toEqual([2, 0])
  })

  it('the reader’s tap gives a tag the turn, and the one that had it is told', () => {
    const a = tag({ seen: 0.8 })
    const b = tag({ seen: 0.7 })
    joinPage(a.it)
    joinPage(b.it)
    takeTurn(b.it)
    expect([hasTurn(a.it), hasTurn(b.it)]).toEqual([false, true])
    expect(a.state.told).toBe(1)
  })
})

describe('reel-page — one count per video', () => {
  it('two tags that play the same reel tell one tracker: a video started in one does not start again in the other, and each says its own part', () => {
    const fromA = vi.fn()
    const fromB = vi.fn()
    const a = trackerOnPage('reel|7', fromA)
    const b = trackerOnPage('reel|7', fromB)
    const video = { id: 'v1', index: 0 }
    a.play(video, { autoplay: true })
    a.time(video, 2, 10)
    expect(fromA.mock.calls.map((c) => c[0])).toEqual(['video_start'])
    // The other tag takes over: what the first one owed goes out as the first one's, and no second start.
    b.play(video, { autoplay: true })
    b.time(video, 4, 10)
    b.flush()
    expect(fromA.mock.calls.map((c) => c[0]).filter((n) => n === 'video_start')).toHaveLength(1)
    expect(fromB.mock.calls.map((c) => c[0])).not.toContain('video_start')
    expect(fromB).toHaveBeenCalled()
    // A tag that is not the one playing says nothing to it.
    const before = fromA.mock.calls.length + fromB.mock.calls.length
    a.time(video, 9, 10)
    a.flush()
    expect(fromA.mock.calls.length + fromB.mock.calls.length).toBe(before)
  })
})
