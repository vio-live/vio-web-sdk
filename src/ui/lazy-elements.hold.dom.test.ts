// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CONNECTION_HOLD_MAX_MS, holdConnection, resetConnection } from '../core/connection.js'
import { loadHeavyElements, registerHeavyElementsLazily, resetLazyElements, type HeavyElementClasses } from './lazy-elements.js'

/**
 * A reel about to show its first frame asks the idle download of the detail,
 * the cart and the checkout to wait (core/connection.ts → holdConnection).
 * The loader here never answers, so nothing gets defined and every case starts clean.
 */

let loader: ReturnType<typeof vi.fn>

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  resetLazyElements()
  resetConnection()
  loader = vi.fn(() => new Promise<HeavyElementClasses>(() => {}))
})
afterEach(() => {
  resetLazyElements()
  resetConnection()
  vi.useRealTimers()
})

describe('holding the idle download', () => {
  it('without a hold it starts at the idle moment', () => {
    registerHeavyElementsLazily(loader)
    expect(loader).not.toHaveBeenCalled()
    vi.advanceTimersByTime(250)
    expect(loader).toHaveBeenCalledTimes(1)
  })

  it('held, it waits until the last hold lets go', () => {
    const first = holdConnection()
    const second = holdConnection()
    registerHeavyElementsLazily(loader)
    vi.advanceTimersByTime(250)
    expect(loader).not.toHaveBeenCalled()
    first()
    first() // letting go twice counts once
    expect(loader).not.toHaveBeenCalled()
    second()
    expect(loader).toHaveBeenCalledTimes(1)
  })

  it('a hold let go before the idle moment changes nothing', () => {
    const release = holdConnection()
    registerHeavyElementsLazily(loader)
    release()
    expect(loader).not.toHaveBeenCalled()
    vi.advanceTimersByTime(250)
    expect(loader).toHaveBeenCalledTimes(1)
  })

  it('a hold nobody lets go ends by itself', () => {
    holdConnection()
    registerHeavyElementsLazily(loader)
    vi.advanceTimersByTime(CONNECTION_HOLD_MAX_MS - 1)
    expect(loader).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(loader).toHaveBeenCalledTimes(1)
  })

  it('a need never waits: asking for the elements loads them at once', () => {
    holdConnection()
    registerHeavyElementsLazily(loader)
    void loadHeavyElements().catch(() => undefined)
    expect(loader).toHaveBeenCalledTimes(1)
  })
})
