/**
 * A/B tests of the reel's player: which half a reader gets and how it is
 * kept — once per browser and test, in `localStorage` when the page may
 * write there, in the page's memory when it may not or cannot.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExperienceExperiment, ExperiencePlayer } from './experience.js'
import {
  EXPERIMENT_STORAGE_PREFIX,
  experimentStorageKey,
  firstExposure,
  forgetStoredVariants,
  forgetVariant,
  pickVariant,
  placeReader,
  rememberedVariant,
  resetExperiments,
} from './experiment.js'
import { resetStorageMemory } from './safe-storage.js'

function memoryStorage(): Storage & { map: Map<string, string> } {
  const map = new Map<string, string>()
  return {
    map,
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => void map.set(k, String(v)),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    get length() {
      return map.size
    },
  } as Storage & { map: Map<string, string> }
}

const ON_LOAD: ExperiencePlayer = { fullscreen: true, opens: 'load' }
const OFF: ExperiencePlayer = { fullscreen: false, opens: 'load' }
const WHEN_REACHED: ExperiencePlayer = { fullscreen: true, opens: 'view' }

const test = (id = 'fullscreen-2026-12', a = 50, b = 50): ExperienceExperiment => ({
  id,
  variants: [
    { id: 'a', weight: a, player: ON_LOAD },
    { id: 'b', weight: b, player: OFF },
  ],
})

let storage: ReturnType<typeof memoryStorage>
/** What a new page of the same browser starts with: what was stored, nothing in memory. */
const newPage = () => resetExperiments()

beforeEach(() => {
  storage = memoryStorage()
  vi.stubGlobal('localStorage', storage)
  resetExperiments()
  resetStorageMemory()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('pickVariant — each half takes its weight’s share, in the order the test lists them', () => {
  it('50/50: below the middle the first, from it on the second', () => {
    expect(pickVariant(test(), 0).id).toBe('a')
    expect(pickVariant(test(), 0.4999).id).toBe('a')
    expect(pickVariant(test(), 0.5).id).toBe('b')
    expect(pickVariant(test(), 0.9999).id).toBe('b')
  })

  it('70/30, and a number that is not in [0, 1) still gives a half', () => {
    const uneven = test('t', 70, 30)
    expect(pickVariant(uneven, 0.69).id).toBe('a')
    expect(pickVariant(uneven, 0.7).id).toBe('b')
    expect(pickVariant(uneven, 1).id).toBe('b')
    expect(pickVariant(uneven, -3).id).toBe('a')
    expect(pickVariant(uneven, Number.NaN).id).toBe('a')
  })

  it('over many readers the split is the weights', () => {
    const count = (experiment: ExperienceExperiment) => {
      let a = 0
      const n = 10_000
      for (let i = 0; i < n; i++) if (pickVariant(experiment, (i + 0.5) / n).id === 'a') a++
      return a / n
    }
    expect(count(test())).toBeCloseTo(0.5, 3)
    expect(count(test('t', 70, 30))).toBeCloseTo(0.7, 3)
    expect(count(test('t', 1, 99))).toBeCloseTo(0.01, 3)
  })
})

describe('placeReader — one fixed player, or a half of the split', () => {
  it('an experience without a test: the document’s own player, nothing said, nothing stored', () => {
    for (const none of [null, undefined]) {
      expect(placeReader(none, WHEN_REACHED, { random: () => 0.9 })).toEqual({ player: WHEN_REACHED, assignment: null })
    }
    expect(storage.map.size).toBe(0)
  })

  it('a reader of a test gets their half’s player instead of the document’s, and the test and the half to say', () => {
    expect(placeReader(test(), WHEN_REACHED, { random: () => 0.2 })).toEqual({
      player: ON_LOAD,
      assignment: { experimentId: 'fullscreen-2026-12', variantId: 'a' },
    })
    newPage()
    storage.map.clear()
    expect(placeReader(test(), WHEN_REACHED, { random: () => 0.8 })).toEqual({
      player: OFF,
      assignment: { experimentId: 'fullscreen-2026-12', variantId: 'b' },
    })
  })

  it('the first-time hints: turned off for the reel, they are off in both halves; a half turns them off only for itself', () => {
    // The document says «no hints»: a half says how the reel uses the screen, not that.
    const quiet: ExperiencePlayer = { ...WHEN_REACHED, hints: false }
    expect(placeReader(test(), quiet, { random: () => 0.2 }).player).toEqual({ ...ON_LOAD, hints: false })
    newPage()
    storage.map.clear()
    expect(placeReader(test(), quiet, { random: () => 0.8 }).player).toEqual({ ...OFF, hints: false })
    // The test's own players are not touched by it.
    expect(test().variants.map((v) => 'hints' in v.player)).toEqual([false, false])

    // A test OF the hints: one half without them, the other as the document has it.
    const ofHints: ExperienceExperiment = {
      id: 'hints-2026-12',
      variants: [
        { id: 'a', weight: 50, player: ON_LOAD },
        { id: 'b', weight: 50, player: { ...ON_LOAD, hints: false } },
      ],
    }
    newPage()
    storage.map.clear()
    expect(placeReader(ofHints, WHEN_REACHED, { random: () => 0.2 }).player).toEqual(ON_LOAD)
    newPage()
    storage.map.clear()
    expect(placeReader(ofHints, WHEN_REACHED, { random: () => 0.8 }).player).toEqual({ ...ON_LOAD, hints: false })
    // And a reel without a test: its own player, as it is.
    expect(placeReader(null, quiet).player).toBe(quiet)
  })

  it('chosen once per browser and test: kept under `vio.ab.<test id>`, the same on the next page and the next visit', () => {
    const random = vi.fn(() => 0.8)
    expect(placeReader(test(), ON_LOAD, { random }).assignment?.variantId).toBe('b')
    expect(storage.map.get('vio.ab.fullscreen-2026-12')).toBe('b')
    expect(experimentStorageKey('fullscreen-2026-12')).toBe(`${EXPERIMENT_STORAGE_PREFIX}fullscreen-2026-12`)
    // The same page again (a newer revision of the same test), then other pages: never drawn again.
    const other = vi.fn(() => 0.1)
    expect(placeReader(test(), ON_LOAD, { random: other }).assignment?.variantId).toBe('b')
    newPage()
    expect(placeReader(test(), ON_LOAD, { random: other })).toEqual({ player: OFF, assignment: { experimentId: 'fullscreen-2026-12', variantId: 'b' } })
    // Nor when the split changes under the same id: a reader does not change half mid-test.
    newPage()
    expect(placeReader(test('fullscreen-2026-12', 99, 1), ON_LOAD, { random: other }).assignment?.variantId).toBe('b')
    expect(other).not.toHaveBeenCalled()
    expect(random).toHaveBeenCalledTimes(1)
  })

  it('a new test is a new draw, kept apart: two tests never share a half', () => {
    expect(placeReader(test('first'), ON_LOAD, { random: () => 0.8 }).assignment).toEqual({ experimentId: 'first', variantId: 'b' })
    expect(placeReader(test('second'), ON_LOAD, { random: () => 0.1 }).assignment).toEqual({ experimentId: 'second', variantId: 'a' })
    expect(Object.fromEntries(storage.map)).toEqual({ 'vio.ab.first': 'b', 'vio.ab.second': 'a' })
    newPage()
    expect(rememberedVariant(test('first'))?.id).toBe('b')
    expect(rememberedVariant(test('second'))?.id).toBe('a')
    expect(rememberedVariant(test('third'))).toBeNull()
  })

  it('a stored half the test no longer has is drawn again', () => {
    storage.map.set('vio.ab.fullscreen-2026-12', 'c')
    expect(rememberedVariant(test())).toBeNull()
    expect(placeReader(test(), ON_LOAD, { random: () => 0.1 }).assignment?.variantId).toBe('a')
    expect(storage.map.get('vio.ab.fullscreen-2026-12')).toBe('a')
  })

  it('forgetVariant: the next reader of that test in this browser is placed again', () => {
    placeReader(test(), ON_LOAD, { random: () => 0.8 })
    forgetVariant('fullscreen-2026-12')
    expect(storage.map.has('vio.ab.fullscreen-2026-12')).toBe(false)
    expect(placeReader(test(), ON_LOAD, { random: () => 0.1 }).assignment?.variantId).toBe('a')
  })
})

describe('placeReader — where nothing can or may be stored', () => {
  it('no consent yet (`persist: false`): nothing is written; the half holds for the page view and the next page draws again', () => {
    expect(placeReader(test(), ON_LOAD, { random: () => 0.8, persist: false }).assignment?.variantId).toBe('b')
    expect(storage.map.size).toBe(0)
    // The same page view: a newer revision of the same test does not move the reader.
    expect(placeReader(test(), ON_LOAD, { random: () => 0.1, persist: false }).assignment?.variantId).toBe('b')
    newPage()
    expect(placeReader(test(), ON_LOAD, { random: () => 0.1, persist: false }).assignment?.variantId).toBe('a')
    expect(storage.map.size).toBe(0)
  })

  it('consent given on the page: the half it already has is the one stored', () => {
    expect(placeReader(test(), ON_LOAD, { random: () => 0.8, persist: false }).assignment?.variantId).toBe('b')
    expect(placeReader(test(), ON_LOAD, { random: () => 0.1 }).assignment?.variantId).toBe('b')
    expect(storage.map.get('vio.ab.fullscreen-2026-12')).toBe('b')
  })

  it.each(['throws', 'null', 'write-fails'] as const)('a browser whose storage %s: the half holds for the page view, never an error', (mode) => {
    if (mode === 'throws') {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        get() {
          throw new Error('SecurityError: The operation is insecure.')
        },
      })
    } else if (mode === 'null') {
      vi.stubGlobal('localStorage', null)
    } else {
      vi.stubGlobal('localStorage', {
        ...storage,
        setItem: () => {
          throw new Error('QuotaExceededError')
        },
      })
    }
    try {
      expect(placeReader(test(), ON_LOAD, { random: () => 0.8 }).assignment?.variantId).toBe('b')
      expect(placeReader(test(), ON_LOAD, { random: () => 0.1 }).assignment?.variantId).toBe('b')
      expect(() => forgetStoredVariants()).not.toThrow()
      newPage()
      expect(placeReader(test(), ON_LOAD, { random: () => 0.1 }).assignment?.variantId).toBe('a')
    } finally {
      // The throwing getter is a real property: it would outlive `unstubAllGlobals`.
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: undefined })
    }
  })

  it('consent withdrawn: every stored half goes, and nothing else of the page’s storage', () => {
    placeReader(test('first'), ON_LOAD, { random: () => 0.8 })
    placeReader(test('second'), ON_LOAD, { random: () => 0.1 })
    storage.map.set('vio.reel.abc.7', '{}')
    storage.map.set('cms.theme', 'dark')
    forgetStoredVariants()
    expect(Object.fromEntries(storage.map)).toEqual({ 'vio.reel.abc.7': '{}', 'cms.theme': 'dark' })
  })
})

describe('firstExposure — one per page view, experience and test', () => {
  afterEach(() => {
    delete (globalThis as Record<string, unknown>).location
  })

  it('the first time only; another test or another experience is another exposure', () => {
    expect(firstExposure(7, 'first')).toBe(true)
    // A newer revision of the same test, the reel mounted again.
    expect(firstExposure(7, 'first')).toBe(false)
    expect(firstExposure(7, 'second')).toBe(true)
    expect(firstExposure(8, 'first')).toBe(true)
    expect(firstExposure(8, 'first')).toBe(false)
  })

  it('another page of a single-page site is another page view; the same one, with another query, is not', () => {
    const g = globalThis as Record<string, unknown>
    g.location = { pathname: '/artikkel/1', search: '' }
    expect(firstExposure(7, 'first')).toBe(true)
    g.location = { pathname: '/artikkel/1', search: '?utm_source=nyhetsbrev' }
    expect(firstExposure(7, 'first')).toBe(false)
    g.location = { pathname: '/artikkel/2', search: '' }
    expect(firstExposure(7, 'first')).toBe(true)
  })
})
