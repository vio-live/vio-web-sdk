// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  REEL_ARRIVE_MS,
  REEL_WARM_MAX,
  hideBroken,
  nextArrival,
  photoIn,
  productsAtHand,
  reelArriveStyles,
  resetWarmPhotos,
  warmPhotos,
  warmedPhotos,
} from './reel-arrive.js'
import type { Product } from '../../core/types.js'

/**
 * What sits around a reel's video arrives with it (Angelo, 2026-12-10): the
 * pieces of ./reel-arrive.ts on their own. What the reel does with them is in
 * ./vio-reel.arrive.dom.test.ts.
 */

/** A browser's `Image`, as far as the warm-up uses it: every one made is kept, to see what was asked for. */
class FakeImage extends EventTarget {
  static made: FakeImage[] = []
  static decode: () => Promise<void> = () => Promise.resolve()
  decoding = ''
  src = ''
  constructor() {
    super()
    FakeImage.made.push(this)
  }
  decode(): Promise<void> {
    return FakeImage.decode()
  }
}

beforeEach(() => {
  resetWarmPhotos()
  FakeImage.made = []
  FakeImage.decode = () => Promise.resolve()
  vi.stubGlobal('Image', FakeImage)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('reel-arrive — photos ahead', () => {
  it('asks for each photo once, decoded off the screen, and holds it', () => {
    warmPhotos(['https://cdn.test/a.webp', 'https://cdn.test/b.webp', null, undefined, ''])
    expect(FakeImage.made.map((i) => i.src)).toEqual(['https://cdn.test/a.webp', 'https://cdn.test/b.webp'])
    expect(FakeImage.made.every((i) => i.decoding === 'async')).toBe(true)
    expect(warmedPhotos()).toEqual(['https://cdn.test/a.webp', 'https://cdn.test/b.webp'])

    // Wanted again: nothing is asked for a second time.
    warmPhotos(['https://cdn.test/a.webp', 'https://cdn.test/c.webp'])
    expect(FakeImage.made.map((i) => i.src)).toEqual(['https://cdn.test/a.webp', 'https://cdn.test/b.webp', 'https://cdn.test/c.webp'])
  })

  it('holds a bounded number: past it the ones not wanted for longest are let go', () => {
    const url = (i: number) => `https://cdn.test/${i}.webp`
    warmPhotos(Array.from({ length: REEL_WARM_MAX }, (_, i) => url(i)))
    expect(warmedPhotos()).toHaveLength(REEL_WARM_MAX)
    // The first is wanted again, then two more come: the second and the third go, not the first.
    warmPhotos([url(0), url(1000), url(1001)])
    const held = warmedPhotos()
    expect(held).toHaveLength(REEL_WARM_MAX)
    expect(held).toContain(url(0))
    expect(held).not.toContain(url(1))
    expect(held).not.toContain(url(2))
    expect(held.slice(-2)).toEqual([url(1000), url(1001)])
  })

  it('a photo that does not load is forgotten, and one that does not decode is nobody’s error', async () => {
    FakeImage.decode = () => Promise.reject(new Error('EncodingError'))
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    try {
      warmPhotos(['https://cdn.test/gone.webp'])
      await new Promise((r) => setTimeout(r, 0))
      expect(warmedPhotos()).toEqual(['https://cdn.test/gone.webp'])
      FakeImage.made[0]!.dispatchEvent(new Event('error'))
      expect(warmedPhotos()).toEqual([])
      // It may be asked for again.
      warmPhotos(['https://cdn.test/gone.webp'])
      expect(FakeImage.made).toHaveLength(2)
      await new Promise((r) => setTimeout(r, 0))
      expect(unhandled).not.toHaveBeenCalled()
    } finally {
      process.off('unhandledRejection', unhandled)
    }
  })

  it('never throws: without an `Image`, or with one that cannot be made, nothing happens', () => {
    vi.stubGlobal('Image', undefined)
    expect(() => warmPhotos(['https://cdn.test/a.webp'])).not.toThrow()
    expect(warmedPhotos()).toEqual([])
    vi.stubGlobal(
      'Image',
      class {
        constructor() {
          throw new Error('no images here')
        }
      },
    )
    expect(() => warmPhotos(['https://cdn.test/a.webp'])).not.toThrow()
    expect(warmedPhotos()).toEqual([])
  })
})

describe('reel-arrive — a photo comes in', () => {
  const img = (loaded: boolean) => {
    const el = document.createElement('img')
    Object.defineProperty(el, 'complete', { configurable: true, get: () => loaded })
    Object.defineProperty(el, 'naturalWidth', { configurable: true, get: () => (loaded ? 120 : 0) })
    return el
  }

  it('one the browser already has is there at once, with whatever holds it', () => {
    const el = img(true)
    photoIn(el)
    expect(el.dataset.in).toBe('now')
  })

  it('one still on its way stays clear until it lands, and comes in then', () => {
    const el = img(false)
    photoIn(el)
    expect(el.hasAttribute('data-in')).toBe(false)
    el.dispatchEvent(new Event('load'))
    expect(el.dataset.in).toBe('')
    // Told again about the same `<img>` (every render): it is left as it is.
    photoIn(el)
    expect(el.dataset.in).toBe('')
  })

  it('takes no element (the `<img>` was taken away)', () => {
    expect(() => photoIn(undefined)).not.toThrow()
  })

  it('a poster that does not load is not shown at all', () => {
    const el = document.createElement('img')
    el.addEventListener('error', hideBroken)
    el.dispatchEvent(new Event('error'))
    expect(el.style.display).toBe('none')
  })
})

describe('reel-arrive — the products the page already has', () => {
  const product = (id: number, price: Record<string, unknown> | null, over: Record<string, unknown> = {}) => ({ id, title: `P${id}`, price, ...over }) as unknown as Product
  const nok = (amount: number) => ({ amount, currency_code: 'NOK' })

  it('keeps the reel’s own, with a price in the reel’s currency', () => {
    const known = [
      product(1, nok(100)),
      product(2, nok(200)),
      product(3, { amount: 30, currency_code: 'SEK' }),
      product(4, nok(0)),
      product(5, null),
      product(6, { amount: 0, amount_incl_taxes: 125, currency_code: 'nok' }),
      product(9, nok(900)),
    ]
    const at = productsAtHand(known, [1, 3, 4, 5, 6, 7], 'NOK')
    // 2 and 9 are not the reel's; 3 is another currency's; 4 and 5 have no price; 7 the page does not have.
    expect([...at.keys()]).toEqual([1, 6])
    expect(at.get(1)).toBe(known[0])
  })

  it('without a currency to hold them to, any price will do; the first of two with one id is kept', () => {
    const known = [product(3, { amount: 30, currency_code: 'SEK' }), product(3, nok(31))]
    const at = productsAtHand(known, [3], '')
    expect(at.get(3)).toBe(known[0])
  })

  it('nothing at hand, or something that is not a list: no cards from the page, never an error', () => {
    expect(productsAtHand([], [1], 'NOK').size).toBe(0)
    expect(productsAtHand(null, [1], 'NOK').size).toBe(0)
    expect(productsAtHand(undefined, [1], 'NOK').size).toBe(0)
    expect(productsAtHand({ length: 1 } as unknown as Product[], [1], 'NOK').size).toBe(0)
    expect(productsAtHand([null as unknown as Product, product(1, nok(10))], [1], 'NOK').size).toBeLessThanOrEqual(1)
  })
})

describe('reel-arrive — the parts come in', () => {
  const cssText = reelArriveStyles.cssText
  const [always, moving = ''] = cssText.split('@media (prefers-reduced-motion: no-preference)')

  it('the fade starts again by changing its name: `a`, `b`, `a`…', () => {
    expect(nextArrival('a')).toBe('b')
    expect(nextArrival('b')).toBe('a')
    for (const name of ['vio-reel-in-a', 'vio-reel-in-b', 'vio-reel-rise-a', 'vio-reel-rise-b']) expect(cssText).toContain(`@keyframes ${name}`)
    expect(moving).toContain('.surface[data-arrive="b"] .head')
    expect(moving).toContain('.surface[data-arrive="b"] .carousel')
  })

  it('a reader who asked for less motion gets none: every fade is under «no preference»', () => {
    expect(cssText.split('@media').length - 1).toBe(1)
    expect(always).not.toMatch(/animation(-name)?\s*:/)
    expect(always).not.toMatch(/transition\s*:/)
    expect(moving).toMatch(/animation\s*:/)
    expect(moving).toMatch(/transition\s*:/)
    // One length for all of it, and it is short.
    const lengths = [...moving.matchAll(/(\d+)ms/g)].map((m) => Number(m[1]))
    expect(lengths.length).toBeGreaterThan(0)
    expect(new Set(lengths)).toEqual(new Set([REEL_ARRIVE_MS]))
    expect(REEL_ARRIVE_MS).toBeGreaterThanOrEqual(150)
    expect(REEL_ARRIVE_MS).toBeLessThanOrEqual(300)
  })

  it('without the fade the parts are simply there: a photo that landed is opaque, the poster that went is clear', () => {
    expect(always).toContain('.card .img img[data-in], .logo img[data-in] { opacity: 1; }')
    expect(always).toContain('.veil.gone { opacity: 0; }')
  })

  it('only opacity and a few pixels’ rise: nothing in it takes a touch, and each part fades by itself', () => {
    // The keyframes: opacity, and a small rise for the cards.
    const frames = [...cssText.matchAll(/@keyframes [\w-]+ \{ from \{([^}]*)\}/g)].map((m) => m[1]!.trim())
    expect(frames).toHaveLength(4)
    for (const f of frames) expect(f).toMatch(/^opacity: 0;( transform: translateY\(\d+px\);)?$/)
    // `backwards`: clear before it starts, and nothing held after it ends (no transform left on the row).
    for (const rule of moving.match(/animation: [^;]+;/g) ?? []) expect(rule).toMatch(/ backwards;$/)
    // What is over the video and blurs it is never faded through a parent (that would take its blur away).
    expect(moving).not.toMatch(/(^|[\s,}])\.(top|bottom|track|surface)\s*\{/)
    expect(cssText).not.toMatch(/pointer-events:\s*(auto|all)/)
  })

  it('the bar keeps its room while it is not there', () => {
    expect(always).toContain('.seek-space { height: calc(24px + max(14px, env(safe-area-inset-bottom))); pointer-events: none; }')
  })
})
